// The mail Worker prefers Authorization over the shared HttpOnly cookie.
// Only the read-only identity check may retry without an expired local token.
window.siteSession = (() => {
    function localToken() {
        try { return localStorage.getItem('token'); } catch { return null; }
    }

    async function identity(base, token) {
        const response = await fetch(base + '/my/loginUserInfo', {
            method: 'GET',
            credentials: 'include',
            headers: token ? { Authorization: token } : {}
        });
        if (response.status === 401) return null;
        if (!response.ok) throw new Error('身份查询失败');
        const result = await response.json();
        if (Number(result.code) === 401) return null;
        if (result.code !== 200 || !result.data?.email) throw new Error('身份查询失败');
        return result.data;
    }

    async function read(base) {
        const token = localToken();
        const user = await identity(base, token);
        // A later login must win over a delayed response for a previous account.
        const now = localToken();
        if (user || !token) return now === token ? user : undefined;
        if (now && now !== token) return undefined;
        // A different tab may have discarded the same expired token first.
        if (now === token) localStorage.removeItem('token');
        const shared = await identity(base, null);
        return localToken() ? undefined : shared;
    }

    let watching = false;
    let pending = 0;
    function watch(base, current) {
        if (watching) return;
        watching = true;
        let timer;
        function check() {
            clearTimeout(timer);
            timer = setTimeout(async () => {
                if (document.documentElement.dataset.switching) return;
                if (pending) return check();
                const before = current()?.email;
                try {
                    const user = await read(base);
                    // Drop private page state on account changes, never replay the previous action.
                    if (user !== undefined && before === current()?.email && before !== user?.email) {
                        location.reload();
                    }
                } catch { /* Temporary network errors do not sign the user out. */ }
            }, 150);
        }
        window.addEventListener('storage', event => { if (event.key === 'token') check(); });
        window.addEventListener('pageshow', event => { if (event.persisted) check(); });
        window.addEventListener('focus', check);
        document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    }

    async function load(base, render, current) {
        if (document.documentElement.dataset.switching) return;
        watch(base, current);
        pending++;
        try {
            const user = await read(base);
            if (user !== undefined) render(user);
        } catch {
            if (!current()) render(null);
        } finally {
            pending--;
        }
    }

    return { load, read };
})();
