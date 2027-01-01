// Run with node --test .github/tests/site.test.cjs. No browser profile or live API.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const vm = require('node:vm');
const read = file => readFileSync(resolve(__dirname, '../..', file), 'utf8');
const pages = { home: '/', blog: '/blog/', tools: '/tools/', chat: '/chat/', template: '/template/', client: '/chat/' };
const api = 'https://mail.example.test/api';
const account = { email: 'user@example.test' };
const ok = { code: 200, data: account };

function session(initial, ...replies) {
    const calls = [];
    const storage = new Map([['token', initial]]);
    const env = {
        window: {}, localStorage: { getItem: k => storage.get(k) || null, removeItem: k => storage.delete(k) },
        async fetch(url, options) {
            assert.equal(url, api + '/my/loginUserInfo');
            assert.equal(options.method, 'GET');
            assert.equal(options.credentials, 'include');
            calls.push(options.headers.Authorization);
            const result = replies.shift();
            if (result instanceof Error) throw result;
            const status = result.status || 200;
            return { status, ok: status === 200, json: async () => result };
        }
    };
    vm.runInNewContext(read('assets/site-session.js'), env);
    return { calls, storage, run: () => env.window.siteSession.read(api) };
}

test('only explicit 401 retries once with the shared cookie', async () => {
    for (const expired of [{ status: 401 }, { code: 401 }]) {
        const result = session('expired', expired, ok);
        assert.equal(await result.run(), account);
        assert.deepEqual(result.calls, ['expired', undefined]);
        assert.equal(result.storage.has('token'), false);
    }
    const guest = session(null, { code: 401 });
    assert.equal(await guest.run(), null);
    assert.equal(guest.calls.length, 1);
    const valid = session('local', ok);
    assert.equal(await valid.run(), account);
    assert.equal(valid.storage.get('token'), 'local');
    const invalid = session('expired', { code: 401 }, { code: 401 });
    assert.equal(await invalid.run(), null);
    assert.equal(invalid.calls.length, 2);
});

test('a network failure, a permission denial or a concurrent login cannot clear credentials', async () => {
    for (const failure of [new Error('offline'), { status: 503 }, { code: 403 }, { status: 403, code: 401 }]) {
        const result = session('valid', failure);
        await assert.rejects(result.run());
        assert.equal(result.storage.get('token'), 'valid');
        assert.equal(result.calls.length, 1);
    }
    const result = session('older', { code: 401 });
    const pending = result.run();
    result.storage.set('token', 'newer');
    assert.equal(await pending, undefined);
    assert.equal(result.storage.get('token'), 'newer');
});

function tab(page, version, store, pathname, draft = false) {
    const events = {}, result = {};
    const on = (type, handler) => { events[type] = handler; };
    const button = { style: {}, append() {}, addEventListener: on };
    const location = { href: 'https://site.example.test' + pathname + '?post=one&conv=42#anchor',
        replace(href) { result.url = new URL(href); } };
    const doc = {
        currentScript: { dataset: { page, version } }, documentElement: { dataset: {} },
        addEventListener: on, dispatchEvent() {}, createElement: () => button,
        querySelector: selector => selector.includes('dialog') ? draft : { append() {}, before() {}, after() {} },
        querySelectorAll: () => []
    };
    vm.runInNewContext(read('assets/site-version.js'), {
        document: doc, window: { addEventListener: on }, location, URL, CustomEvent: class {},
        localStorage: { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) }
    });
    events.DOMContentLoaded?.();
    return { events, result };
}

for (const [page, dir] of Object.entries(pages)) {
    const modern = page === 'client' ? dir + 'app-login.html' : dir;
    const legacy = dir + (page === 'client' ? 'app-login-legacy.html' : 'legacy.html');
    test(page + ' shares both switch directions, including detail queries and hash', () => {
        const store = new Map();
        for (const [version, path, target] of [['modern', modern, legacy], ['legacy', legacy, modern]]) {
            const file = path.slice(1) + (path.endsWith('/') ? 'index.html' : '');
            const html = read(file);
            assert.ok(html.includes('src="/assets/site-version.js" data-page="' + page + '" data-version="' + version + '"'));
            assert.ok(html.includes('/assets/site-session.js'));
            const current = tab(page, version, store, path);
            current.events.click();
            assert.equal(current.result.url.pathname, target);
            assert.equal(current.result.url.search + current.result.url.hash, '?post=one&conv=42#anchor');
            assert.equal(tab(page, version, store, path).result.url.pathname, target);
        }
    });
}

test('other sections, history and open tabs follow the site selection except unsaved edits', () => {
    const store = new Map();
    const blog = tab('blog', 'modern', store, '/blog/');
    const draft = tab('chat', 'modern', store, '/chat/', true);
    tab('home', 'modern', store, '/').events.click();
    for (const entry of [blog, draft]) entry.events.storage({ key: 'crazychaos.site.version' });
    assert.equal(blog.result.url.pathname, '/blog/legacy.html');
    assert.equal(draft.result.url, undefined);
    const tool = tab('tools', 'modern', store, '/tools/a%20b/').result.url;
    assert.equal(tool.pathname, '/tools/legacy.html');
    assert.equal(tool.searchParams.get('tool'), 'a b');
    const history = tab('home', 'legacy', store, '/legacy.html');
    tab('template', 'legacy', store, '/template/legacy.html').events.click();
    history.events.pageshow({ persisted: true });
    assert.equal(history.result.url.pathname, '/');
    assert.equal(tab('blog', 'modern', store, '/blog/').result.url, undefined);
});
