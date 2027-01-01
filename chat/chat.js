/* =========================================================================
   聊天组前端
   - 身份：复用站点邮箱登录（mail.crazychaos.top），token 存 localStorage
   - 版本隔离：页面状态和会话缓存独立，沿用站点账号与原有消息接口。
   ========================================================================= */
(function () {
    'use strict';
    if (document.documentElement.dataset.switching) return;

    /* 后端跑在 cloud-mail 的 Cloudflare Worker 里（D1 + KV + R2）。
       浏览器直接访问时不注入配置，走下面的线上地址；
       桌面/手机壳会在页面加载前写入 window.__TAFFY_CFG__：
         { apiOrigin: 'https://mail.crazychaos.top',
           assetBase: 'https://www.crazychaos.top',
           shell: true }
       assetBase 用来把 /123、/assets 这类站内绝对路径拼成完整地址，
       否则在壳里会指向 tauri://localhost 而 404。 */
    var CFG = (typeof window !== 'undefined' && window.__TAFFY_CFG__) || {};
    var CHAT_ORIGIN = String(CFG.apiOrigin || 'https://mail.crazychaos.top').replace(/\/+$/, '');
    var CHAT_API = CHAT_ORIGIN + '/api';
    var ASSET_BASE = String(CFG.assetBase || '').replace(/\/+$/, '');
    var LOGIN_REQUIRED = '登录后才能发言';

    function assetUrl(p) {
        var v = String(p == null ? '' : p);
        if (!v) return '';
        if (/^https?:\/\//i.test(v)) return v;
        if (v.indexOf('/api/chat/avatar/') === 0) return CHAT_ORIGIN + v;
        if (!ASSET_BASE) return v;
        return ASSET_BASE + (v.charAt(0) === '/' ? v : '/' + v);
    }

    var $ = function (id) { return document.getElementById(id); };
    var esc = function (s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    };

    document.addEventListener('siteversionswitch', function (event) {
        if (state.activeId) event.detail.searchParams.set('conv', state.activeId);
    });

    var state = {
        me: null,
        isAdmin: false,
        convs: [],
        activeId: null,
        active: null,
        members: [],
        messages: [],
        discover: [],
        gkCache: new Map(),
        pubCache: new Map(),
        reportTarget: null,
        bots: [],
        avatarTarget: 'user',
        avatarPick: '',
        imgCache: new Map(),
        keyModalMode: null
    };

    /* ------------------------------------------------------------ 本地缓存（离线优先） */
    /* 点开会话先画本机存的历史，网络请求在后台跑。
       只缓存文本消息与元数据；图片仍按需从服务器取（不占本地空间）。 */
    var CACHE_VER = 'modern-v1';
    var CACHE_MAX_CONVS = 30;
    var CACHE_MAX_MSGS = 40;

    function cachePrefix() {
        return 'chatcache:' + CACHE_VER + ':' + (state.me ? state.me.id : 'guest') + ':';
    }

    function cacheGet(name) {
        try {
            var raw = localStorage.getItem(cachePrefix() + name);
            return raw ? JSON.parse(raw) : null;
        } catch (e) { return null; }
    }

    function cacheSet(name, value) {
        try {
            localStorage.setItem(cachePrefix() + name, JSON.stringify(value));
            return true;
        } catch (e) {
            // 配额满了：丢掉一半会话的缓存再试一次，还不行就放弃（不影响使用）
            cacheTrimMsgs(Math.floor(CACHE_MAX_CONVS / 2));
            try {
                localStorage.setItem(cachePrefix() + name, JSON.stringify(value));
                return true;
            } catch (e2) { return false; }
        }
    }

    function cacheMsgIndex() {
        var idx = cacheGet('msgsIndex');
        return Array.isArray(idx) ? idx : [];
    }

    function cacheTrimMsgs(keep) {
        var idx = cacheMsgIndex();
        while (idx.length > keep) {
            var drop = idx.pop();
            try { localStorage.removeItem(cachePrefix() + 'msgs:' + drop.id); } catch (e) { }
        }
        try { localStorage.setItem(cachePrefix() + 'msgsIndex', JSON.stringify(idx)); } catch (e) { }
    }

    function cacheTouchMsgs(convId) {
        var idx = cacheMsgIndex().filter(function (x) { return x.id !== convId; });
        idx.unshift({ id: convId, t: Date.now() });
        while (idx.length > CACHE_MAX_CONVS) {
            var drop = idx.pop();
            try { localStorage.removeItem(cachePrefix() + 'msgs:' + drop.id); } catch (e) { }
        }
        try { localStorage.setItem(cachePrefix() + 'msgsIndex', JSON.stringify(idx)); } catch (e) { }
    }

    var cacheSaveTimer = null;
    function saveMessagesCache() {
        if (!state.activeId || !state.messages.length) return;
        // 立刻做快照：延迟的这 700ms 里用户可能已经切到别的会话
        var owner = cachePrefix();
        var convId = state.activeId;
        var tail = state.messages.slice(-CACHE_MAX_MSGS).map(function (m) {
            return {
                id: m.id, senderId: m.senderId, senderName: m.senderName,
                senderAvatar: m.senderAvatar, senderEmail: m.senderEmail,
                kind: m.kind, body: m.body, createdAt: m.createdAt
            };
        });
        clearTimeout(cacheSaveTimer);
        cacheSaveTimer = setTimeout(function () {
            if (owner === cachePrefix() && cacheSet('msgs:' + convId, tail)) cacheTouchMsgs(convId);
        }, 700);
    }

    /* 同步中：顶部一条细进度条；结束延时 400ms 再收起，避免秒回时闪一下 */
    var syncBarTimer = null;
    function showSyncBar(on) {
        var bar = $('syncBar');
        if (!bar) return;
        clearTimeout(syncBarTimer);
        if (on) {
            bar.classList.add('on');
        } else {
            syncBarTimer = setTimeout(function () { bar.classList.remove('on'); }, 400);
        }
    }

    function skeletonHTML() {
        var row = '<div class="sk-row"><div class="sk-av"></div><div class="sk-lines">' +
            '<div class="sk-line w28"></div><div class="sk-line w68"></div></div></div>' +
            '<div class="sk-row"><div class="sk-av"></div><div class="sk-lines">' +
            '<div class="sk-line w42"></div><div class="sk-line w55"></div></div></div>';
        return '<div class="msg-skeleton">' + row + row + '</div>';
    }

    /* ------------------------------------------------------------ 基础请求 */
    async function capi(path, opts) {
        opts = opts || {};
        var tk = opts.token !== undefined ? opts.token : localStorage.getItem('token');
        var res = await fetch(CHAT_API + path, {
            method: opts.method || 'GET',
            credentials: 'include',
            headers: Object.assign(
                {},
                tk ? { Authorization: tk } : {},
                opts.body ? { 'Content-Type': 'application/json' } : {}
            ),
            body: opts.body ? JSON.stringify(opts.body) : undefined
        });
        var text = await res.text();
        var data = null;
        try { data = JSON.parse(text); } catch (e) { /* ignore */ }
        if (!res.ok || !data || Number(data.code) !== 200) {
            var err = new Error((data && data.message) || ('请求失败 ' + res.status));
            err.status = res.status;
            err.code = data && data.code;
            throw err;
        }
        return data.data;
    }

    function toast(msg, isError) {
        if (typeof showToast === 'function') showToast(msg, Boolean(isError));
        else console.log('[chat]', msg);
    }

    function openLogin(reason) {
        openChatLogin(reason);
    }

    /* ------------------------------------------------------------ 存储 */
    var IDB = {
        _db: null,
        open: function () {
            if (this._db) return Promise.resolve(this._db);
            var self = this;
            return new Promise(function (resolve, reject) {
                var req = indexedDB.open('taffy-chat', 1);
                req.onupgradeneeded = function () {
                    if (!req.result.objectStoreNames.contains('kv')) req.result.createObjectStore('kv');
                };
                req.onsuccess = function () { self._db = req.result; resolve(req.result); };
                req.onerror = function () { reject(req.error); };
            });
        },
        get: function (k) {
            return this.open().then(function (db) {
                return new Promise(function (resolve, reject) {
                    var rq = db.transaction('kv', 'readonly').objectStore('kv').get(k);
                    rq.onsuccess = function () { resolve(rq.result); };
                    rq.onerror = function () { reject(rq.error); };
                });
            });
        },
        set: function (k, v) {
            return this.open().then(function (db) {
                return new Promise(function (resolve, reject) {
                    var tx = db.transaction('kv', 'readwrite');
                    tx.objectStore('kv').put(v, k);
                    tx.oncomplete = function () { resolve(true); };
                    tx.onerror = function () { reject(tx.error); };
                });
            });
        }
    };

    /* ------------------------------------------------------------ 密码学 */
    var TE = new TextEncoder();
    var TD = new TextDecoder();
    var B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

    function b64(buf) {
        var bytes = new Uint8Array(buf);
        var s = '';
        for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
        return btoa(s);
    }
    function unb64(s) {
        var bin = atob(s);
        var out = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    }
    function bytesToB32(bytes) {
        var bits = 0, val = 0, out = '';
        for (var i = 0; i < bytes.length; i++) {
            val = (val << 8) | bytes[i];
            bits += 8;
            while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; }
        }
        if (bits > 0) out += B32[(val << (5 - bits)) & 31];
        return out;
    }
    function genRecoveryCode() {
        return bytesToB32(crypto.getRandomValues(new Uint8Array(20)));
    }
    function formatCode(code) {
        return String(code).replace(/(.{4})/g, '$1-').replace(/-$/, '');
    }
    function normalizeCode(input) {
        return String(input || '').toUpperCase().replace(/[^A-Z2-9]/g, '').replace(/0/g, 'O').replace(/1/g, 'I');
    }

    async function generateIdentity() {
        var kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
        var pub = await crypto.subtle.exportKey('spki', kp.publicKey);
        var priv = await crypto.subtle.exportKey('pkcs8', kp.privateKey);
        return { pubB64: b64(pub), privB64: b64(priv) };
    }
    function importPub(b) {
        return crypto.subtle.importKey('spki', unb64(b), { name: 'ECDH', namedCurve: 'P-256' }, true, []);
    }
    function importPriv(b) {
        return crypto.subtle.importKey('pkcs8', unb64(b), { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    }

    async function kekFromCode(code) {
        var ikm = TE.encode('taffy-recovery-v1|' + code);
        var base = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveKey']);
        return crypto.subtle.deriveKey(
            { name: 'HKDF', hash: 'SHA-256', salt: TE.encode('taffy-recovery-salt'), info: TE.encode('identity') },
            base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
        );
    }
    async function wrapPrivForBackup(privB64, code) {
        var kek = await kekFromCode(code);
        var iv = crypto.getRandomValues(new Uint8Array(12));
        var ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, kek, unb64(privB64));
        return JSON.stringify({ v: 1, iv: b64(iv), ct: b64(ct) });
    }
    async function unwrapPrivFromBackup(json, code) {
        var o = JSON.parse(json);
        var kek = await kekFromCode(code);
        var pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, kek, unb64(o.ct));
        return b64(new Uint8Array(pt));
    }

    async function ecdhBits(privKey, peerPub) {
        return crypto.subtle.deriveBits({ name: 'ECDH', public: peerPub }, privKey, 256);
    }
    async function deriveAes(privKey, peerPub, info) {
        var bits = await ecdhBits(privKey, peerPub);
        var hk = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
        return crypto.subtle.deriveKey(
            { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: TE.encode(info) },
            hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
        );
    }
    async function deriveKw(privKey, peerPub, info) {
        var bits = await ecdhBits(privKey, peerPub);
        var hk = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
        return crypto.subtle.deriveKey(
            { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: TE.encode(info) },
            hk, { name: 'AES-KW', length: 256 }, false, ['wrapKey', 'unwrapKey']
        );
    }

    var identity = { priv: null, pubB64: null, id: null };

    async function getPubKey(userId) {
        if (userId === identity.id && identity.pubB64) return importPub(identity.pubB64);
        if (state.pubCache.has(userId)) return state.pubCache.get(userId);
        var member = state.members.filter(function (m) { return m.id === userId; })[0];
        var pubB64 = member && member.pubKey;
        if (!pubB64) {
            var r = await capi('/chat/users/' + encodeURIComponent(userId) + '/pubkey');
            pubB64 = r.pubKey;
        }
        if (!pubB64) throw new Error('对方还没有生成端到端密钥');
        var key = await importPub(pubB64);
        state.pubCache.set(userId, key);
        return key;
    }

    async function encryptText(key, text) {
        var iv = crypto.getRandomValues(new Uint8Array(12));
        var ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, TE.encode(text));
        return { iv: b64(iv), ct: b64(ct) };
    }
    async function decryptText(key, body) {
        try {
            var pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(body.iv) }, key, unb64(body.ct));
            return TD.decode(pt);
        } catch (e) {
            return '[无法解密：密钥不匹配]';
        }
    }

    /* 私聊密钥：双方 ECDH 派生，与群组无关 */
    async function dmKeyFor(peerId) {
        var info = 'taffy-dm|' + [identity.id, peerId].sort().join('|');
        return deriveAes(identity.priv, await getPubKey(peerId), info);
    }

    async function wrapGroupKeyFor(targetId, gk, convId) {
        var kw = await deriveKw(identity.priv, await getPubKey(targetId), 'taffy-wrap|' + convId + '|' + targetId);
        var d = await crypto.subtle.wrapKey('raw', gk, kw, 'AES-KW');
        return JSON.stringify({ by: identity.id, d: b64(d) });
    }
    async function unwrapGroupKey(wrappedStr, convId) {
        var o = JSON.parse(wrappedStr);
        var kw = await deriveKw(identity.priv, await getPubKey(o.by), 'taffy-wrap|' + convId + '|' + identity.id);
        return crypto.subtle.unwrapKey('raw', unb64(o.d), kw, 'AES-KW', { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
    }

    /* ------------------------------------------------------------ 身份初始化 */
    function identityStorageKey() {
        return 'identity:' + (state.me ? state.me.id : 'anon');
    }

    async function initIdentity() {
        if (!state.me) return false;
        var local = await IDB.get(identityStorageKey()).catch(function () { return null; });
        if (local && local.privB64) {
            identity.id = state.me.id;
            identity.pubB64 = local.pubB64;
            identity.priv = await importPriv(local.privB64);
            // 本机有私钥但服务器上没有公钥：静默补传一次，
            // 否则别人拿不到你的公钥，就发不了端到端加密消息。
            if (!state.hasKey && local.pubB64) {
                capi('/chat/me/keys', { method: 'POST', body: { pubKey: local.pubB64 } })
                    .then(function () { state.hasKey = true; })
                    .catch(function () { });
            }
            return true;
        }
        if (!state.hasKey) return await createIdentity();
        return await showRecoverPrompt();
    }

    async function createIdentity() {
        if (!state.me) return false;
        var pair = await generateIdentity();
        var code = genRecoveryCode();
        var backup = await wrapPrivForBackup(pair.privB64, code);
        // 先写服务器：写不进去就不落本地，否则本机会有一把服务器不认的钥匙
        await capi('/chat/me/keys', { method: 'POST', body: { pubKey: pair.pubB64, keyBackup: backup } });
        await IDB.set(identityStorageKey(), { privB64: pair.privB64, pubB64: pair.pubB64, createdAt: Date.now() });
        identity.id = state.me.id;
        identity.pubB64 = pair.pubB64;
        identity.priv = await importPriv(pair.privB64);
        state.hasKey = true;
        showRecoveryCode(code, '这是你的端到端恢复码，只显示这一次');
        return true;
    }

    async function showRecoverPrompt() {
        var body = $('keyModalBody');
        body.innerHTML =
            '<p class="field-hint" style="text-align:center;">这台设备上没有你的消息密钥。' +
            '输入之前保存的恢复码就能继续读私聊和私密群；没有恢复码则只能重新生成（旧消息无法解密）。</p>' +
            '<label for="recoverInput">恢复码</label>' +
            '<input id="recoverInput" type="text" placeholder="XXXX-XXXX-XXXX-XXXX-…" autocomplete="off">' +
            '<div class="auth-actions" style="margin-top:14px;">' +
            '<button type="button" id="recoverGo">用恢复码恢复</button>' +
            '<button type="button" id="recoverFresh">重新生成密钥</button>' +
            '</div>';
        openModal($('keyModal'));
        $('recoverGo').onclick = async function () {
            var code = normalizeCode($('recoverInput').value);
            if (code.length < 16) return setKeyMsg('恢复码格式不正确', true);
            try {
                var r = await capi('/chat/me/keybackup');
                if (!r.keyBackup) throw new Error('服务器上没有你的密钥备份');
                var privB64 = await unwrapPrivFromBackup(r.keyBackup, code);
                await IDB.set(identityStorageKey(), { privB64: privB64, pubB64: state.me.pubKey, createdAt: Date.now() });
                identity.id = state.me.id;
                identity.pubB64 = state.me.pubKey;
                identity.priv = await importPriv(privB64);
                setKeyMsg('恢复成功');
                setTimeout(function () { closeModal($('keyModal')); refreshActiveMessages(); }, 700);
            } catch (e) {
                setKeyMsg(e.message === '服务器上没有你的密钥备份' ? e.message : '恢复码不对，无法解密备份', true);
            }
        };
        $('recoverFresh').onclick = async function () {
            if (!confirm('重新生成后，之前的私聊和私密群消息将永久无法解密，确定继续？')) return;
            setKeyMsg('正在生成密钥…');
            try {
                var ok = await createIdentity();
                if (!ok) setKeyMsg('生成失败：请确认已登录后重试', true);
            } catch (e) {
                setKeyMsg('生成失败：' + (e && e.message ? e.message : '未知错误') + '（本次没有改动你的旧密钥）', true);
            }
        };
        return false;
    }

    function setKeyMsg(msg, isErr) {
        var el = $('keyMsg');
        if (!el) return;
        el.textContent = msg || '';
        el.className = 'modal-msg' + (isErr ? ' error' : '');
    }

    function showRecoveryCode(code, title) {
        var body = $('keyModalBody');
        body.innerHTML =
            '<p class="field-hint" style="text-align:center;">' + esc(title || '') + '</p>' +
            '<div class="recovery-box" id="recoveryText">' + esc(formatCode(code)) + '</div>' +
            '<p class="field-hint">抄下来或者存进密码管理器。没有它，换设备、清缓存之后就再也解不开历史私聊。' +
            '服务器上只有用它加密过的备份，没有它等于没有钥匙。</p>' +
            '<div class="auth-actions" style="margin-top:14px;">' +
            '<button type="button" id="recoveryCopy">复制恢复码</button>' +
            '<button type="button" id="recoveryDownload">导出密钥文件</button>' +
            '</div>';
        openModal($('keyModal'));
        $('recoveryCopy').onclick = function () {
            navigator.clipboard.writeText(formatCode(code)).then(function () { setKeyMsg('已复制'); });
        };
        $('recoveryDownload').onclick = async function () {
            var backup = await capi('/chat/me/keybackup');
            var blob = new Blob([JSON.stringify({
                type: 'taffy-chat-identity',
                userId: state.me.id,
                recoveryCode: formatCode(code),
                pubKey: identity.pubB64,
                keyBackup: backup.keyBackup,
                exportedAt: new Date().toISOString()
            }, null, 2)], { type: 'application/json' });
            var a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'taffy-chat-key-' + state.me.id.split('@')[0] + '.json';
            a.click();
            setTimeout(function () { URL.revokeObjectURL(a.href); }, 3000);
        };
    }

    /* ------------------------------------------------------------ 群密钥 */
    async function ensureGroupKey(conv) {
        if (!conv || conv.encMode !== 'e2ee' || conv.type !== 'group') return null;
        if (state.gkCache.has(conv.id)) return state.gkCache.get(conv.id);
        var mine = await capi('/chat/conversations/' + conv.id + '/keys/me');
        if (!mine.wrapped) {
            if (conv.myRole === 'owner') {
                var gk = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
                state.gkCache.set(conv.id, gk);
                var w = await wrapGroupKeyFor(identity.id, gk, conv.id);
                await capi('/chat/conversations/' + conv.id + '/keys', { method: 'POST', body: { userId: identity.id, wrapped: w } });
                await distributeKeys(conv, gk);
                return gk;
            }
            return null;
        }
        var key = await unwrapGroupKey(mine.wrapped, conv.id);
        state.gkCache.set(conv.id, key);
        if (conv.myRole === 'owner' || conv.myRole === 'admin') await distributeKeys(conv, key);
        return key;
    }

    async function distributeKeys(conv, gk) {
        try {
            var list = await capi('/chat/conversations/' + conv.id + '/keys/members');
            var missing = list.filter(function (x) { return !x.hasKey && x.pubKey && x.userId !== identity.id; });
            for (var i = 0; i < missing.length; i++) {
                try {
                    var wrapped = await wrapGroupKeyFor(missing[i].userId, gk, conv.id);
                    await capi('/chat/conversations/' + conv.id + '/keys', { method: 'POST', body: { userId: missing[i].userId, wrapped: wrapped } });
                } catch (e) { console.warn('分发失败', missing[i].userId, e.message); }
            }
            if (missing.length) toast('已为 ' + missing.length + ' 位成员分发群密钥');
        } catch (e) { console.warn(e); }
    }

    async function keyForConversation(conv) {
        if (conv.encMode !== 'e2ee') return null;
        if (conv.type === 'dm') {
            var peer = state.members.filter(function (m) { return m.id !== identity.id; })[0];
            if (!peer) return null;
            if (!state.gkCache.has(conv.id)) state.gkCache.set(conv.id, await dmKeyFor(peer.id));
            return state.gkCache.get(conv.id);
        }
        return ensureGroupKey(conv);
    }

    /* ------------------------------------------------------------ 会话列表 */
    function avatarOf(name, seed) {
        var ch = Array.from((name || '?').trim().toUpperCase())[0] || '?';
        var hue = 0;
        var s = String(seed || name || '');
        for (var i = 0; i < s.length; i++) hue = (hue * 31 + s.charCodeAt(i)) % 360;
        return { ch: ch, bg: 'hsl(' + hue + ', 46%, 32%)' };
    }

    var AVATARS = (function () {
        var webp = [1, 2, 3, 7, 8, 10, 11, 12, 13, 14, 15, 16, 21];
        var avif = [4, 5, 6, 9, 17, 18, 19, 20, 22, 23, 24];
        var all = [];
        webp.forEach(function (i) { all.push({ n: i, src: assetUrl('/123/emoji_' + i + '.webp') }); });
        avif.forEach(function (i) { all.push({ n: i, src: assetUrl('/123/emoji_' + i + '.avif') }); });
        all.sort(function (a, b) { return a.n - b.n; });
        return all.map(function (x) { return x.src; });
    })();

    function avatarSrc(v) {
        var s2 = (typeof v === 'string' ? v : (v && v.avatar)) || '';
        if (!s2) return '';
        if (s2.indexOf('http://') === 0 || s2.indexOf('https://') === 0) return s2;
        s2 = s2.replace(/^(\.\.\/)+/, '').replace(/^\.\//, '');
        return assetUrl(s2.charAt(0) === '/' ? s2 : '/' + s2);
    }

    function avatarHTML(src, name, seed, cls) {
        var url = avatarSrc(src);
        var av = avatarOf(name || '', seed || name || '');
        if (url) return '<span class="' + cls + '"><img src="' + esc(url) + '" alt="" referrerpolicy="no-referrer"></span>';
        return '<span class="' + cls + '" style="background:' + av.bg + '">' + esc(av.ch) + '</span>';
    }

    // 只改聊天自己的头像位；站长「个人简介」卡与顶部个人简介按钮由站点配置控制，一律不碰
    function applyAvatar(src) {
        var url = avatarSrc(src);
        if (!url) url = assetUrl('/123/emoji_23.avif');
        document.querySelector('#userPill img').src = url;
        ['chatMeAvatar', 'modalAvatarImg'].forEach(function (id) {
            var el = $(id);
            if (el) el.src = url;
        });
    }

    function timeLabel(ts) {
        if (!ts) return '';
        var d = new Date(ts);
        var now = new Date();
        var sameDay = d.toDateString() === now.toDateString();
        if (sameDay) return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
        var diff = (now - d) / 86400000;
        if (diff < 7) return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
        return (d.getMonth() + 1) + '/' + d.getDate();
    }

    /* 收不到系统通知时，至少让切到别的标签页也能看见有新消息 */
    function updateTitleUnread() {
        var total = (state.convs || []).reduce(function (n2, c) {
            // 免打扰的会话不计进标签页红点
            return c.muted ? n2 : n2 + (Number(c.unread) || 0);
        }, 0);
        document.title = total > 0
            ? '(' + (total > 99 ? '99+' : total) + ') 聊天组'
            : '聊天组';
    }

    function renderConvList() {
        updateTitleUnread();
        var list = $('convList');
        var kw = ($('convSearch').value || '').trim().toLowerCase();
        var rows = state.convs.filter(function (c) {
            return !kw || (c.name || '').toLowerCase().indexOf(kw) >= 0;
        });
        if (!state.me) {
            list.innerHTML = '<div class="side-empty">登录后查看我的会话<br><span>也可以先浏览公开群组</span><br><button class="btn-sm primary" id="sideLoginBtn">登录</button></div>';
            var b = $('sideLoginBtn');
            if (b) b.onclick = function () { openLogin(''); };
            return;
        }
        if (!rows.length) {
            list.innerHTML = '<div class="side-empty">' + (kw ? '没有匹配的会话' : '还没有会话<br><span>去发现群组，或创建自己的群组</span>') + '</div>';
            return;
        }
        list.innerHTML = rows.map(function (c) {
            var badges = '';
            if (c.muted) badges += '<span class="tag-mute" title="免打扰">免打扰</span>';
            if (c.encMode === 'e2ee') badges += '<span class="tag-lock">加密</span>';
            if (c.visibility === 'private') badges += '<span class="tag-lock">私密</span>';
            if (c.myStatus === 'pending') badges += '<span class="tag-lock">待审批</span>';
            var preview = c.lastMessage ? (c.lastMessage.preview || '') : '还没有消息';
            var cAvatar = c.type === 'dm' && c.peer ? (c.peer.avatar || '') : (c.avatar || '');
            var cSeed = c.type === 'dm' && c.peer ? c.peer.id : c.id;
            return '<button type="button" class="conv-item' + (c.id === state.activeId ? ' active' : '') + '" data-id="' + esc(c.id) + '">' +
                avatarHTML(cAvatar, c.name, cSeed, 'conv-avatar') +
                '<span class="conv-body"><span class="conv-name">' + esc(c.name) + badges + '</span>' +
                '<span class="conv-preview">' + esc(preview) + '</span></span>' +
                '<span class="conv-meta"><span class="conv-time">' + esc(timeLabel(c.lastMessage && c.lastMessage.createdAt)) + '</span>' +
                (c.unread ? '<span class="unread-dot">' + (c.unread > 99 ? '99+' : c.unread) + '</span>' : '') +
                '</span></button>';
        }).join('');
    }

    function renderDiscover() {
        var list = $('discoverList');
        if (!state.discover.length) {
            list.innerHTML = '<div class="side-empty">' + ($('discoverSearch').value.trim() ? '没有匹配的群组' : '暂时没有公开群组') + '</div>';
            return;
        }
        list.innerHTML = state.discover.map(function (c) {
            var mine = c.myStatus === 'active';
            var priv = c.visibility === 'private';
            var meta = priv
                ? '私密群 · 需要邀请码'
                : ((c.description || '公开群组') + ' · ' + c.memberCount + '人');
            var tags = priv ? '<span class="tag-lock">私密</span>' : '';
            return '<button type="button" class="conv-item' + (c.id === state.activeId ? ' active' : '') + '" data-id="' + esc(c.id) + '">' +
                avatarHTML(c.avatar, c.name, c.id, 'conv-avatar') +
                '<span class="conv-body"><span class="conv-name">' + esc(c.name) + tags + '</span>' +
                '<span class="conv-preview">' + esc(meta) + '</span></span>' +
                '<span class="conv-meta">' + (mine ? '<span class="tag-lock">已加入</span>' : '<span class="tag-lock">进入</span>') + '</span>' +
                '</button>';
        }).join('');
    }

    /* ------------------------------------------------------------ 消息 */
    function msgText(m) {
        if (m.body && typeof m.body.text === 'string') return m.body.text;
        return '';
    }

    async function decryptMessages(conv, list) {
        var key = null;
        if (conv.encMode === 'e2ee') {
            try { key = await keyForConversation(conv); } catch (e) { key = null; }
        }
        for (var i = 0; i < list.length; i++) {
            var m = list[i];
            if (m.kind === 'image') {
                m._text = '';
            } else if (m.kind === 'text' && m.body && typeof m.body.ct === 'string') {
                m._text = key ? await decryptText(key, m.body) : '[加密消息 · 缺少密钥]';
            } else {
                m._text = msgText(m);
            }
        }
        return list;
    }

    function renderMessages(scrollToBottom) {
        var box = $('chatMsgs');
        if (!state.active) {
            box.replaceChildren($('chatWelcome').content.cloneNode(true));
            var welcome = $('chatEmpty');
            var start = welcome.querySelector('button');
            welcome.querySelector('p').textContent = state.me
                ? '从列表选择一个会话，或发起新的私聊。'
                : '浏览公开群聊，或登录后发起私聊、加入群组。';
            start.textContent = state.me ? '发起私聊' : '登录聊天组';
            start.onclick = function () { state.me ? $('dmOpenBtn').click() : openLogin(''); };
            return;
        }
        if (!state.messages.length) {
            box.innerHTML = '<div class="chat-empty">还没有消息，' +
                (state.me ? '来打个招呼吧' : '登录后即可发言') + '</div>';
            return;
        }
        var html = '';
        var lastDay = '';
        state.messages.forEach(function (m) {
            var day = new Date(m.createdAt).toDateString();
            if (day !== lastDay) {
                lastDay = day;
                html += '<div class="chat-day">' + esc(new Date(m.createdAt).toLocaleDateString('zh-CN')) + '</div>';
            }
            var mine = state.me && (m.senderId === state.me.uid || m.senderEmail === state.me.id);
            html += '<div class="msg-row' + (mine ? ' mine' : '') + '" data-mid="' + esc(m.id) + '">' +
                avatarHTML(m.senderAvatar, m.senderName, m.senderId, 'msg-avatar') +
                '<div class="msg-stack">' +
                '<div class="msg-head"><span class="msg-sender">' + esc(m.senderName) + '</span>' +
                '<span>' + esc(timeLabel(m.createdAt)) + '</span></div>' +
                (m.kind === 'image' ? imageBubble(m) : '<div class="msg-bubble">' + esc(m._text || '') + '</div>') +
                (state.me && !mine ? '<div class="msg-actions"><button type="button" data-report="' + esc(m.id) + '" title="举报消息" aria-label="举报消息">' +
                    '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V4c5-4 9 4 15 0v10c-6 4-10-4-15 0"/></svg></button></div>' : '') +
                '</div></div>';
        });
        box.innerHTML = html;
        if (scrollToBottom !== false) box.scrollTop = box.scrollHeight;
        hydrateImages();
    }

    function imageBubble(m) {
        var b = m.body || {};
        var cached = state.imgCache.get(m.id);
        var inner = cached
            ? '<img src="' + cached + '" alt="图片" loading="lazy">'
            : '<span class="msg-image-ph">图片加载中…</span>';
        var ratio = (b.w && b.h) ? ('aspect-ratio:' + b.w + '/' + b.h + ';') : '';
        return '<button type="button" class="msg-image-wrap" aria-label="查看图片" data-img="' + esc(m.id) + '" style="' + esc(ratio) + '">' + inner + '</button>';
    }

    async function loadImageBlob(m) {
        var b = m.body || {};
        var tk = localStorage.getItem('token');
        var path = b.key.split('/').map(encodeURIComponent).join('/');
        var res = await fetch(CHAT_API + '/chat/blob/' + path, {
            credentials: 'include',
            headers: tk ? { Authorization: tk } : {}
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        var buf = await res.arrayBuffer();
        if (b.enc) {
            var key = await keyForConversation(state.active);
            if (!key) throw new Error('缺少密钥');
            var pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(b.iv) }, key, buf);
            return URL.createObjectURL(new Blob([pt], { type: 'image/jpeg' }));
        }
        var type = res.headers.get('content-type') || 'image/jpeg';
        return URL.createObjectURL(new Blob([buf], { type: type }));
    }

    async function hydrateImages() {
        var nodes = document.querySelectorAll('[data-img]');
        for (var i = 0; i < nodes.length; i++) {
            var el = nodes[i];
            var id = Number(el.getAttribute('data-img'));
            if (state.imgCache.has(id) || el.getAttribute('data-loading') === '1') continue;
            el.setAttribute('data-loading', '1');
            var msg = state.messages.filter(function (x) { return x.id === id; })[0];
            if (!msg) continue;
            try {
                var url = await loadImageBlob(msg);
                if (!el.isConnected) { URL.revokeObjectURL(url); continue; }
                state.imgCache.set(id, url);
                el.innerHTML = '<img src="' + url + '" alt="图片" loading="lazy">';
            } catch (e) {
                el.innerHTML = '<span class="msg-image-ph">图片打不开<br>' + esc(e.message) + '</span>';
            }
        }
    }

    function renderHeader() {
        var conv = state.active;
        var titleEl = $('chatTitle');
        var subEl = $('chatSub');
        var badgesEl = $('chatBadges');
        var headAv = $('chatHeadAvatar');
        $('conversationHeader').hidden = !conv;
        $('infoTitle').textContent = conv && conv.type === 'dm' ? '私聊资料' : '群资料';
        if (!conv) {
            titleEl.textContent = '聊天组';
            subEl.textContent = '';
            badgesEl.innerHTML = '';
            headAv.replaceChildren();
            return;
        }
        if (headAv) {
            var hsrc = avatarSrc(conv.type === 'dm' && conv.peer ? conv.peer.avatar : conv.avatar);
            var hav = avatarOf(conv.name || '聊天组', conv.id);
            headAv.style.background = hsrc ? 'transparent' : hav.bg;
            headAv.innerHTML = hsrc ? '<img src="' + esc(hsrc) + '" alt="">' : esc(hav.ch);
        }
        titleEl.textContent = conv.name || (conv.type === 'dm' ? '私聊' : '未命名群组');
        var sub = [];
        if (conv.type === 'dm') sub.push('私聊');
        else if (joinRequired(conv)) sub.push('需要邀请码');
        else sub.push(conv.memberCount + ' 位成员');
        if (conv.visibility === 'private') sub.push('私密');
        if (conv.myStatus === 'pending') sub.push('待审批');
        subEl.textContent = sub.join(' · ');

        var chips = '';
        if (conv.encMode === 'e2ee') chips += '<span class="badge-chip e2ee">加密会话</span>';
        else chips += '<span class="badge-chip plain">明文</span>';
        if (conv.type === 'group') chips += '<span class="badge-chip">' + (conv.visibility === 'public' ? '公开' : '私密') + '</span>';
        badgesEl.innerHTML = chips;
    }

    function renderComposer() {
        var conv = state.active;
        var composer = $('composer');
        var locked = $('composerLocked');
        var notice = $('guestNotice');

        if (!conv) {
            composer.style.display = 'none';
            locked.classList.remove('show');
            notice.classList.remove('show');
            return;
        }
        var canPost = state.me && conv.myStatus === 'active';
        composer.style.display = canPost ? 'flex' : 'none';
        locked.classList.toggle('show', !canPost);

        if (!state.me) {
            $('lockedText').textContent = conv.visibility === 'private' ? '登录后可申请加入' : '游客只能浏览 · 登录后即可发言';
            $('lockedBtn').textContent = '登录';
            $('lockedBtn').onclick = function () { openLogin(conv.visibility === 'private' ? '登录后可申请加入' : LOGIN_REQUIRED); };
            notice.classList.toggle('show', Boolean(conv.encMode === 'plain' && conv.visibility === 'public'));
        } else if (conv.myStatus === 'pending') {
            $('lockedText').textContent = '入群申请已提交，等待群主审批通过后即可发言';
            $('lockedBtn').textContent = '知道了';
            $('lockedBtn').onclick = function () { toast('请耐心等待群主审批'); };
            notice.classList.remove('show');
        } else if (conv.myStatus !== 'active' && conv.type === 'group') {
            $('lockedText').textContent = conv.joinMode === 'invite' ? '这个群需要邀请码才能进入' : '你还不是这个群的成员';
            $('lockedBtn').textContent = '加入';
            $('lockedBtn').onclick = function () { joinCurrent(); };
            notice.classList.remove('show');
        } else {
            notice.classList.remove('show');
        }
    }

    /* ------------------------------------------------------------ 打开会话 */
    function joinRequired(conv) {
        return conv.type === 'group' && conv.visibility === 'private' && (!state.me || conv.myStatus !== 'active');
    }

    function renderPrivateGroup() {
        state.messages = [];
        $('chatMsgs').innerHTML = '<div class="chat-empty"><h2>私密群组</h2><p>' +
            (state.active.myStatus === 'pending' ? '申请已提交，等待群主审批。' : '凭邀请码加入并通过审批后，即可查看消息。') +
            '</p></div>';
    }

    async function openConversation(id) {
        var previous = state.activeId;
        if (previous !== id) setInfoOpen(false);
        $('chatApp').classList.remove('mobile-list');
        $('chatApp').classList.add('mobile-chat');
        state.activeId = id;
        state.members = [];
        state.messages = [];
        state.imgCache.forEach(function (url) { try { URL.revokeObjectURL(url); } catch (e) { } });
        state.imgCache = new Map();
        renderConvList();

        // 先用会话列表里的摘要占位，这样缓存消息能立刻渲染（不必等网络）
        var known = state.convs.concat(state.discover).find(function (c) { return c.id === id; });
        state.active = known || {
            id: id, type: 'group', name: '', description: '', avatar: '',
            visibility: 'public', joinMode: 'open', encMode: 'plain',
            myRole: null, myStatus: null, memberCount: 0
        };
        renderHeader();
        renderComposer();
        if (!known) {
            $('chatTitle').textContent = '加载中…';
            $('chatSub').textContent = '';
            $('chatBadges').replaceChildren();
            $('composerLocked').classList.remove('show');
            $('guestNotice').classList.remove('show');
        }
        if (!$('discoverPane').classList.contains('hidden')) renderDiscover();
        if (previous !== id && $('chatBack').offsetWidth && !document.querySelector('dialog[open]')) {
            $('chatBack').focus({ preventScroll: true });
        }

        var box = $('chatMsgs');
        if (known && !state.me && joinRequired(known)) {
            renderPrivateGroup();
            showSyncBar(false);
            return;
        }
        var cached = known && !joinRequired(known) && cacheGet('msgs:' + id);
        if (Array.isArray(cached) && cached.length) {
            cached.forEach(function (m) { m._text = msgText(m); });
            state.messages = cached;
            renderMessages(true);
        } else {
            box.innerHTML = skeletonHTML();
        }
        showSyncBar(true);

        try {
            var info = await capi('/chat/conversations/' + id);
            if (state.activeId !== id) return;
            state.active = info.conversation;
            state.members = info.members || [];
            state.pubCache.clear();
            renderHeader();
            renderComposer();
            renderInfo();
            if (joinRequired(state.active)) {
                renderPrivateGroup();
                return;
            }

            try {
                await loadMessages();
            } catch (err) {
                if (state.activeId !== id) return;
                if (state.messages.length) toast('网络不太好，先显示本地记录', true);
                else showConversationError(err, id);
            }
            if (state.activeId !== id) return;
            connectStream();
            if (state.me) {
                var last = state.messages[state.messages.length - 1];
                if (last) capi('/chat/conversations/' + id + '/read', { method: 'POST', body: { id: last.id } }).catch(function () { });
            }
        } catch (e) {
            if (state.activeId !== id) return;
            // 网络失败：本地有记录就继续显示，只是提示一下；完全没缓存才报错
            if (state.messages.length) {
                toast('网络不太好，先显示本地记录', true);
            } else {
                if (known && joinRequired(known)) renderPrivateGroup();
                else showConversationError(e, id);
            }
        } finally {
            if (state.activeId === id) showSyncBar(false);
        }
    }

    function showConversationError(error, id) {
        var box = $('chatMsgs');
        box.innerHTML = '<div class="chat-empty"><p>' + esc(error.message) +
            '</p><button type="button" class="btn-sm">重新加载</button></div>';
        box.querySelector('button').onclick = function () { openConversation(id); };
    }

    /* 有本地缓存时用 after 只拉增量；没有缓存才整段拉最近 60 条 */
    async function loadMessages() {
        if (!state.active) return;
        var lastId = state.messages.length ? state.messages[state.messages.length - 1].id : 0;
        var conversation = state.active;
        var res = await capi('/chat/conversations/' + conversation.id + '/messages?limit=60'
            + (lastId ? '&after=' + lastId : ''));
        if (conversation !== state.active) return;
        var list = res.messages || [];
        list.forEach(function (m) { m._text = msgText(m); });

        if (!lastId) {
            state.messages = list;
        } else if (list.length) {
            var have = {};
            state.messages.forEach(function (m) { have[m.id] = 1; });
            list.forEach(function (m) { if (!have[m.id]) state.messages.push(m); });
            state.messages.sort(function (a, b) { return a.id - b.id; });
            if (state.messages.length > 200) state.messages = state.messages.slice(-200);
        }
        renderMessages(true);
        saveMessagesCache();
    }

    async function refreshActiveMessages() {
        if (!state.active) return;
        try { await loadMessages(); } catch (e) { console.warn(e); }
    }

    /* ------------------------------------------------------------ 发送 */
    async function sendMessage() {
        var input = $('msgInput');
        var text = (input.value || '').trim();
        if (!text || !state.active) return;
        var conv = state.active;
        if (!state.me) { openLogin(LOGIN_REQUIRED); return; }
        if (conv.myStatus !== 'active') { toast('你还不能在这个群发言', true); return; }

        var btn = $('sendBtn');
        btn.disabled = true;
        try {
            var msg = await capi('/chat/conversations/' + conv.id + '/messages', { method: 'POST', body: { kind: 'text', body: { text: text } } });
            msg._text = text;
            if (conv.id !== state.activeId) return;
            if (!state.messages.some(function (m) { return m.id === msg.id; })) {
                state.messages.push(msg);
                renderMessages(true);
            }
            input.value = '';
            input.style.height = 'auto';
            saveMessagesCache();
            loadConversations();
        } catch (e) {
            toast(e.message, true);
        } finally {
            btn.disabled = false;
            input.focus();
        }
    }

    async function prepareImage(file) {
        if (file.type === 'image/gif') return { blob: file, w: 0, h: 0 };
        if (file.size > 12 * 1024 * 1024) throw new Error('原图超过 12MB，先压缩一下再发');
        var bmp = null;
        try { bmp = await createImageBitmap(file); } catch (e) { bmp = null; }
        if (!bmp) return { blob: file, w: 0, h: 0 };
        var max = 1600;
        var scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
        var w = Math.max(1, Math.round(bmp.width * scale));
        var h = Math.max(1, Math.round(bmp.height * scale));
        var canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(bmp, 0, 0, w, h);
        var blob = await new Promise(function (resolve) { canvas.toBlob(resolve, 'image/jpeg', 0.82); });
        if (!blob) throw new Error('图片处理失败');
        return { blob: blob, w: w, h: h };
    }

    async function sendImage(file) {
        var conv = state.active;
        if (!state.me) return openLogin('登录后才能发图片');
        if (!conv) return;
        if (conv.myStatus !== 'active') return toast('你还不能在这个群发言', true);
        if (!file.type || file.type.indexOf('image/') !== 0) return toast('请选择图片文件', true);

        var btn = $('imgBtn');
        btn.disabled = true;
        try {
            var packed = await prepareImage(file);
            var ctype = packed.blob.type || 'image/jpeg';
            var body = packed.blob;
            var iv = '';
            var up = await fetch(CHAT_API + '/chat/upload?conv=' + encodeURIComponent(conv.id), {
                method: 'POST',
                credentials: 'include',
                headers: {
                    Authorization: localStorage.getItem('token') || '',
                    'Content-Type': ctype
                },
                body: body
            });
            var upData = await up.json();
            if (!up.ok || Number(upData.code) !== 200) throw new Error((upData && upData.message) || '上传失败');
            var msg = await capi('/chat/conversations/' + conv.id + '/messages', {
                method: 'POST',
                body: { kind: 'image', body: { key: upData.data.key, iv: iv, w: packed.w, h: packed.h } }
            });
            msg._text = '';
            if (conv.id !== state.activeId) return;
            if (!state.messages.some(function (m) { return m.id === msg.id; })) {
                state.messages.push(msg);
                renderMessages(true);
            }
            saveMessagesCache();
            loadConversations();
        } catch (e) {
            toast(e.message, true);
        } finally {
            btn.disabled = false;
            $('imgInput').value = '';
        }
    }

    async function setMuted(muted) {
        if (!state.active) return;
        try {
            var r = await capi('/chat/conversations/' + state.active.id + '/mute', { method: 'POST', body: { muted: muted } });
            state.active.muted = r.muted;
            (state.convs || []).forEach(function (c) { if (c.id === state.active.id) c.muted = r.muted; });
            renderConvList();
            toast(r.muted ? '已开启免打扰，不会再发提醒' : '已关闭免打扰');
        } catch (e) {
            toast(e.message, true);
            renderInfo();
        }
    }

    /* ------------------------------------------------------------ 右侧信息 */
    function renderInfo() {
        var box = $('chatInfoBody');
        var conv = state.active;
        if (!conv) { box.innerHTML = '<div class="side-empty">选一个会话查看详情</div>'; return; }
        var isOwner = conv.myRole === 'owner';
        var isAdminRole = conv.myRole === 'admin' || isOwner || state.isAdmin;
        var av = avatarOf(conv.name || '私聊', conv.id);
        var convAvatar = conv.avatar ? '<img src="' + esc(avatarSrc(conv.avatar)) + '" alt="">' : esc(av.ch);
        var html = '';

        html += '<div class="info-section">' +
            '<div class="info-head">' +
            '<div class="info-avatar" style="background:' + (conv.avatar ? 'transparent' : av.bg) + '">' + convAvatar + '</div>' +
            '<div style="min-width:0;flex:1;">' +
            '<div class="info-name">' + esc(conv.name || '私聊') + '</div>' +
            '<div class="info-uid">' + (conv.type === 'dm' && conv.peer
                ? 'UID ' + esc(String(conv.peer.uid || '-'))
                : joinRequired(conv) ? '私密群组' : esc(conv.memberCount) + ' 位成员') + '</div>' +
            '</div>' +
            (isOwner && conv.type === 'group' ? '<button class="btn-sm" data-act="avatar">换头像</button>' : '') +
            '</div>' +
            '<div class="info-desc">' + esc(conv.description || (conv.type === 'dm' ? '私聊' : '还没有简介')) + '</div>' +
            (conv.type === 'group' ? kv('可见性', conv.visibility === 'public' ? '公开' : '私密') +
                kv('加入方式', { open: '自由加入', approval: '需要审批', invite: '邀请码' }[conv.joinMode] || '-') : '') +
            kv('消息模式', conv.encMode === 'e2ee' ? '加密' : '明文') +
            '</div>';

        if (conv.myStatus === 'active') {
            html += '<div class="info-section"><h3>通知</h3>' +
                '<label class="mute-row"><input type="checkbox" id="muteToggle"' + (conv.muted ? ' checked' : '') + '>' +
                '<span>消息免打扰</span></label>' +
                '<div class="field-hint">开启后，这个会话的 QQ 提醒和浏览器通知都不会再发给你，未读数照常统计，也不进标签页红点。</div>' +
                '</div>';
        }

        if (conv.type === 'group') {
            html += '<div class="info-section"><h3>操作</h3><div class="btn-row">';
            if (conv.myStatus !== 'active') {
                html += '<button class="btn-sm primary" data-act="join">' +
                    (conv.joinMode === 'invite' ? '输入邀请码加入' : '加入群组') + '</button>';
            }
            if (isAdminRole) {
                html += '<button class="btn-sm" data-act="addMember">添加成员</button>';
                html += '<button class="btn-sm" data-act="invite">生成邀请码</button>';
                if (conv.pendingCount) html += '<button class="btn-sm" data-act="pending">待审批 ' + conv.pendingCount + '</button>';
            }
            if (isOwner) html += '<button class="btn-sm danger" data-act="archive">解散群组</button>';
            else if (conv.myStatus === 'active') html += '<button class="btn-sm" data-act="leave">退出群组</button>';
            html += '</div><div id="infoInviteBox" style="margin-top:10px;"></div></div>';
        }

        html += '<div class="info-section"><h3>成员' + (joinRequired(conv) ? '' : ' ' + esc(conv.memberCount || state.members.length)) + '</h3>';
        if (!state.members.length) html += '<div class="field-hint">加入后才能看到成员名单</div>';
        state.members.filter(function (m) { return m.status === 'active'; }).forEach(function (m) {
            var roleTxt = m.role === 'owner' ? '群主' : (m.role === 'admin' ? '管理' : '');
            html += '<div class="member-row">' + avatarHTML(m.avatar, m.nickname, m.id, 'msg-avatar') +
                '<span class="member-name">' + esc(m.nickname) + (state.me && m.id === state.me.id ? '（我）' : '') +
                '<span class="member-uid">UID ' + esc(String(m.uid || '-')) + '</span></span>' +
                (roleTxt ? '<span class="m-role">' + roleTxt + '</span>' : '') +
                (isAdminRole && m.role !== 'owner' && !(state.me && m.id === state.me.id) ? '<button class="btn-sm" data-kick="' + esc(m.id) + '" style="padding:2px 7px;">移出</button>' : '') +
                '</div>';
        });
        html += '</div>';

        box.innerHTML = html;

        box.querySelectorAll('[data-act]').forEach(function (btn) {
            btn.onclick = function () { handleInfoAction(btn.getAttribute('data-act')); };
        });
        var muteEl = $('muteToggle');
        if (muteEl) muteEl.onchange = function () { setMuted(muteEl.checked); };
        box.querySelectorAll('[data-kick]').forEach(function (btn) {
            btn.onclick = function () { kick(btn.getAttribute('data-kick')); };
        });
    }

    function kv(k, v) {
        return '<div class="info-kv"><span>' + esc(k) + '</span><b>' + esc(v) + '</b></div>';
    }

    async function handleInfoAction(act) {
        var conv = state.active;
        if (!conv) return;
        if (act === 'join') { joinCurrent(); return; }
        if (act === 'avatar') { openAvatarPicker('group'); return; }
        if (act === 'addMember') { openAddMember(); return; }
        if (act === 'invite') { await createInvite(conv); return; }
        if (act === 'pending') { await showPending(conv); return; }
        if (act === 'leave') {
            if (!confirm('确定退出这个群？')) return;
            await capi('/chat/conversations/' + conv.id + '/leave', { method: 'POST', body: {} });
            closeConversation();
            loadConversations();
            return;
        }
        if (act === 'archive') {
            if (!confirm('解散后所有成员都无法再访问，确定？')) return;
            await capi('/chat/conversations/' + conv.id, { method: 'DELETE' });
            closeConversation();
            loadConversations();
        }
    }

    async function joinCurrent() {
        var conv = state.active;
        if (!conv) return;
        if (!state.me) return openLogin('登录后才能加入群组');
        if (conv.joinMode === 'invite') {
            $('jcMsg').textContent = '';
            $('jcCode').value = '';
            openModal($('joinCodeModal'));
            $('jcCode').focus();
            return;
        }
        try {
            var r = await capi('/chat/conversations/' + conv.id + '/join', { method: 'POST', body: {} });
            if (r.status === 'pending') toast('申请已提交，等待群主审批');
            else toast('已加入');
            openConversation(conv.id);
            loadConversations();
        } catch (e) { toast(e.message, true); }
    }

    async function createInvite(conv) {
        try {
            var r = await capi('/chat/conversations/' + conv.id + '/invites', { method: 'POST', body: { ttlHours: 168, maxUses: 0 } });
            var box = $('infoInviteBox');
            if (box) {
                box.innerHTML = '<div class="field-hint">邀请码（7 天有效，次数不限，点击复制）</div>' +
                    '<button type="button" class="code-pill" id="inviteCodePill">' + esc(r.code) + '</button>' +
                    (conv.visibility === 'private' ? '<div class="field-hint">私密群：对方填码后仍需你审批。</div>' : '');
                var pill = $('inviteCodePill');
                pill.onclick = function () { navigator.clipboard.writeText(r.code); toast('邀请码已复制'); };
            }
        } catch (e) { toast(e.message, true); }
    }

    async function showPending(conv) {
        try {
            var rows = await capi('/chat/conversations/' + conv.id + '/requests');
            var box = $('infoInviteBox');
            if (!rows.length) { box.innerHTML = '<div class="field-hint">没有待审批的申请</div>'; return; }
            box.innerHTML = '<div class="field-hint">待审批</div>' + rows.map(function (r) {
                return '<div class="pending-row"><span class="p-name">' + esc(r.nickname) + '</span>' +
                    '<button class="btn-sm primary" data-approve="' + esc(r.id) + '">通过</button>' +
                    '<button class="btn-sm" data-reject="' + esc(r.id) + '">拒绝</button></div>';
            }).join('');
            box.querySelectorAll('[data-approve]').forEach(function (b) {
                b.onclick = function () { decide(b.getAttribute('data-approve'), 'approve'); };
            });
            box.querySelectorAll('[data-reject]').forEach(function (b) {
                b.onclick = function () { decide(b.getAttribute('data-reject'), 'reject'); };
            });
        } catch (e) { toast(e.message, true); }
    }

    async function decide(userId, action) {
        try {
            await capi('/chat/conversations/' + state.active.id + '/requests', { method: 'POST', body: { userId: userId, action: action } });
            toast(action === 'approve' ? '已通过' : '已拒绝');
            openConversation(state.active.id);
        } catch (e) { toast(e.message, true); }
    }

    async function kick(userId) {
        if (!confirm('把这个成员移出群组？')) return;
        try {
            await capi('/chat/conversations/' + state.active.id + '/kick', { method: 'POST', body: { userId: userId } });
            toast('已移出');
            openConversation(state.active.id);
        } catch (e) { toast(e.message, true); }
    }

    function closeConversation() {
        setInfoOpen(false);
        showSyncBar(false);
        state.activeId = null;
        state.active = null;
        state.messages = [];
        state.members = [];
        $('chatApp').classList.remove('mobile-chat', 'info-open');
        $('chatApp').classList.add('mobile-list');
        renderHeader();
        renderComposer();
        renderMessages();
        renderConvList();
        renderDiscover();
    }

    /* ------------------------------------------------------------ 数据加载 */
    async function loadMe() {
        var token = localStorage.getItem('token');
        // 即使本机没有 token 也要试一次：cloud-mail 写的是 .crazychaos.top 域 cookie，
        // 带上凭据请求就能直接认出来，避免“主站登录了、聊天还要再登一次”。
        try {
            var r = await capi('/chat/me');
            state.me = r.user;
            state.isAdmin = r.isAdmin;
            $('chatMeName').textContent = r.user.nickname || r.user.id.split('@')[0];
            $('chatMeSub').textContent = 'UID ' + (r.user.uid || '-') + (r.isAdmin ? ' · 管理员' : '');
            var adminBtn = $('adminOpenBtn');
            if (adminBtn) adminBtn.style.display = r.isAdmin ? 'inline-flex' : 'none';
            addAvatarEntryToProfileModal();
            applyAvatar(r.user.avatar);
        } catch (e) {
            // 不在这里删 token：可能只是校验服务临时不可用，删了会把主站也一起登出
            state.me = null;
            state.isAdmin = false;
            $('adminOpenBtn').style.display = 'none';
            $('modalAvatarBtn').hidden = true;
            applyAvatar('');
            var st = e.status || 0;
            if (!token && (st === 401 || e.code === 401)) {
                $('chatMeName').textContent = '游客';
                $('chatMeSub').textContent = '登录后即可发言';
                return;
            }
            var why = st === 401 ? '登录已失效（HTTP 401）'
                : st === 503 ? '校验服务暂时不可用（HTTP 503）'
                    : st ? ('校验失败（HTTP ' + st + '）') : '网络异常';
            $('chatMeSub').textContent = why + ' · 点此重试';
            $('chatMeName').textContent = '未登录';
            toast('聊天身份校验失败：' + why, true);
            if (st === 503) setTimeout(function () { syncAuthIfChanged(true); }, 6000);
        }
    }

    var lastSeenToken = localStorage.getItem('token');
    async function syncAuthIfChanged(force) {
        var token = localStorage.getItem('token');
        if (!force && token === lastSeenToken) return;
        if (token !== lastSeenToken) {
            lastSeenToken = token;
            clearChatSession();
            await loadLoginUser();
        }
        await refreshChat();
    }

    function clearChatSession() {
        stopPolling();
        clearTimeout(cacheSaveTimer);
        state.me = null;
        state.isAdmin = false;
        state.convs = [];
        state.discover = [];
        state.pubCache.clear();
        state.gkCache.clear();
        identity = { priv: null, pubB64: null, id: null };
        $('adminOpenBtn').style.display = 'none';
        $('modalAvatarBtn').hidden = true;
        $('chatMeName').textContent = '游客';
        $('chatMeSub').textContent = '登录后即可发言';
        document.querySelectorAll('dialog.chat-modal[open], #profileModal[open], #profileEditModal[open]').forEach(closeModal);
        $('msgInput').value = '';
        $('chatInfoBody').replaceChildren();
        ['adminUserList', 'adminGroupList', 'adminBotList', 'pane-reports', 'pane-audit', 'pane-overview', 'dmResults', 'amResults', 'botMsg'].forEach(function (id) {
            $(id).replaceChildren();
        });
        document.querySelectorAll('.chat-modal input:not([type="checkbox"]), .chat-modal textarea').forEach(function (el) { el.value = ''; });
        applyAvatar('');
        closeConversation();
    }

    async function refreshChat() {
        var previous = state.me;
        await loadMe();
        if (previous && (!state.me || previous.id !== state.me.id)) {
            var nextUser = state.me;
            clearChatSession();
            if (nextUser) await loadMe();
        }
        await loadConversations();
        if (!state.activeId) renderMessages();
        if (state.me) {
            if (!previous) selectChatTab('mine');
            if (state.activeId && $('chatApp').classList.contains('mobile-chat')) await openConversation(state.activeId);
            connectStream();
        } else {
            selectChatTab('discover');
        }
    }

    async function loadConversations() {
        if (!state.me) { state.convs = []; renderConvList(); return; }
        // 先拿缓存铺一遍，避免列表空白
        if (!state.convs.length) {
            var cachedConvs = cacheGet('convs');
            if (Array.isArray(cachedConvs) && cachedConvs.length) {
                state.convs = cachedConvs;
                renderConvList();
            }
        }
        try {
            var owner = state.me.id;
            var items = await capi('/chat/conversations');
            if (!state.me || owner !== state.me.id) return;
            state.convs = items;
            cacheSet('convs', state.convs);
            renderConvList();
        } catch (e) {
            if (!state.convs.length) toast('会话加载失败，请点击左下角的账号重试', true);
        }
    }

    var searchRequest = 0;
    async function loadDiscover() {
        var request = ++searchRequest;
        var list = $('discoverList');
        list.innerHTML = '<div class="side-empty">正在加载群组…</div>';
        try {
            var groups = await capi('/chat/public/groups?limit=40' + (($('discoverSearch').value || '').trim()
                ? '&q=' + encodeURIComponent($('discoverSearch').value.trim()) : ''));
            if (request !== searchRequest) return;
            state.discover = groups;
            renderDiscover();
        } catch (e) {
            if (request !== searchRequest) return;
            list.innerHTML = '<div class="side-empty">群组加载失败<br><button type="button" class="btn-sm">重新加载</button></div>';
            list.querySelector('button').onclick = loadDiscover;
        }
    }

    /* ------------------------------------------------------------ 实时（轮询） */
    /* Cloudflare Workers 没有长连接，SSE 用不了，改成 4 秒一次的增量拉取：
       只取上次最大 id 之后的新消息，正常情况每次只回 0~几条，开销很小。 */
    var pollTimer = null;
    var listTimer = null;
    var lastListAt = 0;

    function stopPolling() {
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        if (listTimer) { clearInterval(listTimer); listTimer = null; }
    }

    /* 会话列表故意刷得很稀：D1 免费额度是按“扫描行数”算的，
       列表查询会扫所有会话，15 秒一次在群多的时候一天能烧掉几百万行。
       真正需要“及时”的只有当前会话，靠 pollActive 拉增量；有新消息时再顺带刷列表。 */
    function refreshListSoon() {
        if (Date.now() - lastListAt < 10000) return;
        lastListAt = Date.now();
        loadConversations();
    }

    function connectStream() {
        stopPolling();
        pollTimer = setInterval(pollActive, 6000);
        listTimer = setInterval(function () {
            if (document.hidden || !state.me) return;
            refreshListSoon();
        }, 60000);
        // 切回页面时立刻拉一次，避免回来后要等一个完整周期
        if (!connectStream._wired) {
            connectStream._wired = true;
            document.addEventListener('visibilitychange', function () {
                if (!document.hidden && state.active) pollActive();
            });
        }
    }

    async function pollActive() {
        if (document.hidden || !state.active || joinRequired(state.active)) return;
        var conv = state.active;
        var lastId = state.messages.length ? state.messages[state.messages.length - 1].id : 0;
        try {
            var res = await capi('/chat/conversations/' + conv.id + '/messages?limit=60'
                + (lastId ? '&after=' + lastId : ''));
            var list = (res && res.messages) || [];
            if (conv !== state.active || !list.length) return;

            list.forEach(function (m) { m._text = msgText(m); });

            var added = 0;
            list.forEach(function (m) {
                if (state.messages.some(function (x) { return x.id === m.id; })) return;
                state.messages.push(m);
                added++;
            });
            if (!added) return;

            renderMessages(true);
            saveMessagesCache();
            refreshListSoon();
            if (state.me) {
                var last = state.messages[state.messages.length - 1];
                if (last) capi('/chat/conversations/' + conv.id + '/read', { method: 'POST', body: { id: last.id } }).catch(function () { });
            }
        } catch (e) { /* 轮询失败静默重试 */ }
    }

    /* ------------------------------------------------------------ 弹窗：建群 */
    function wireCreateGroup() {
        $('newGroupBtn').onclick = function () {
            if (!state.me) return openLogin('登录后才能创建群组');
            $('cgMsg').textContent = '';
            $('cgVisibility').value = 'public';
            $('cgJoinMode').disabled = false;
            $('cgJoinMode').value = 'approval';
            openModal($('createGroupModal'));
        };
        $('cgCancel').onclick = function () { closeModal($('createGroupModal')); };
        $('cgVisibility').onchange = function () {
            var priv = $('cgVisibility').value === 'private';
            if (priv) {
                $('cgJoinMode').value = 'invite';
                $('cgJoinMode').disabled = true;
            } else {
                $('cgJoinMode').disabled = false;
            }
        };
        $('createGroupForm').onsubmit = async function (ev) {
            ev.preventDefault();
            var msg = $('cgMsg');
            msg.textContent = '创建中…';
            msg.className = 'modal-msg';
            try {
                var conv = await capi('/chat/conversations', {
                    method: 'POST',
                    body: {
                        type: 'group',
                        name: $('cgName').value.trim(),
                        description: $('cgDesc').value.trim(),
                        visibility: $('cgVisibility').value,
                        joinMode: $('cgVisibility').value === 'private' ? 'invite' : $('cgJoinMode').value,
                        encMode: 'plain'
                    }
                });
                closeModal($('createGroupModal'));
                $('cgName').value = '';
                $('cgDesc').value = '';
                toast('群组已创建');
                await loadConversations();
                openConversation(conv.id);
            } catch (e) {
                msg.textContent = e.message;
                msg.className = 'modal-msg error';
            }
        };
    }

    function wireJoinCode() {
        $('jcCancel').onclick = function () { closeModal($('joinCodeModal')); };
        $('joinCodeForm').onsubmit = async function (ev) {
            ev.preventDefault();
            var msg = $('jcMsg');
            msg.textContent = '验证中…';
            msg.className = 'modal-msg';
            try {
                var r = await capi('/chat/conversations/' + state.active.id + '/join', {
                    method: 'POST', body: { code: $('jcCode').value.trim().toUpperCase() }
                });
                closeModal($('joinCodeModal'));
                if (r.status === 'pending') toast('邀请码正确，等待群主审批');
                else toast('已加入群组');
                openConversation(state.active.id);
                loadConversations();
            } catch (e) {
                msg.textContent = e.message;
                msg.className = 'modal-msg error';
            }
        };
    }

    function wireDM() {
        var timer = null;
        $('dmCancel').onclick = function () { closeModal($('newDMModal')); };
        $('dmSearch').oninput = function () {
            clearTimeout(timer);
            var kw = $('dmSearch').value.trim();
            if (!kw) { $('dmResults').innerHTML = ''; return; }
            if (kw.length < 2 && !/^\d+$/.test(kw)) {
                $('dmResults').innerHTML = '<div class="field-hint">输入 UID 或邮箱 / 昵称</div>';
                return;
            }
            timer = setTimeout(async function () {
                try {
                    var rows = await capi('/chat/users/search?q=' + encodeURIComponent(kw));
                    $('dmResults').innerHTML = rows.length ? rows.map(function (u) {
                        return '<button type="button" class="result-row" data-dm="' + esc(u.id) + '">' +
                            avatarHTML(u.avatar, u.nickname, u.id, 'msg-avatar') +
                            '<span style="flex:1;min-width:0;"><span class="r-name">' + esc(u.nickname) + '</span>' +
                            '<span class="r-sub">UID ' + esc(String(u.uid || '-')) + ' · ' + esc(u.id) + '</span></span></button>';
                    }).join('') : '<div class="field-hint">没找到这个人。可以试试对方的 UID 或完整邮箱。</div>';
                    $('dmResults').querySelectorAll('[data-dm]').forEach(function (row) {
                        row.onclick = function () { startDM(row.getAttribute('data-dm')); };
                    });
                } catch (e) { $('dmResults').innerHTML = '<div class="field-hint">' + esc(e.message) + '</div>'; }
            }, 320);
        };
    }

    async function startDM(userId) {
        try {
            var conv = await capi('/chat/dm', { method: 'POST', body: { userId: userId } });
            closeModal($('newDMModal'));
            $('dmSearch').value = '';
            $('dmResults').innerHTML = '';
            await loadConversations();
            openConversation(conv.id);
        } catch (e) { $('dmMsg').textContent = e.message; }
    }

    function wireReport() {
        $('rpCancel').onclick = function () { closeModal($('reportModal')); };
        $('reportForm').onsubmit = async function (ev) {
            ev.preventDefault();
            try {
                await capi('/chat/reports', {
                    method: 'POST',
                    body: { convId: state.active.id, msgId: state.reportTarget, reason: $('rpReason').value.trim() }
                });
                closeModal($('reportModal'));
                $('rpReason').value = '';
                toast('举报已提交，管理员会处理');
            } catch (e) { $('rpMsg').textContent = e.message; }
        };
    }

    function wireKeyModal() {
        if (!$('keyModal')) return;
        $('keyClose').onclick = function () { closeModal($('keyModal')); };
        $('keyBtn').onclick = async function () {
            if (!state.me) return openLogin('登录后才能管理加密密钥');
            var body = $('keyModalBody');
            if (!identity.priv) return showRecoverPrompt();
            var backup = null;
            try { backup = (await capi('/chat/me/keybackup')).keyBackup; } catch (e) { /* ignore */ }
            body.innerHTML =
                '<p class="field-hint" style="text-align:center;">本机已持有私钥，服务器上只有公钥和一段加密备份。</p>' +
                '<div class="info-kv"><span>我的标识</span><b>' + esc(state.me.id) + '</b></div>' +
                '<div class="info-kv"><span>公钥指纹</span><b>' + esc((identity.pubB64 || '').slice(-16)) + '</b></div>' +
                '<div class="info-kv"><span>服务器备份</span><b>' + (backup ? '已上传' : '无') + '</b></div>' +
                '<div class="auth-actions" style="margin-top:16px;">' +
                '<button type="button" id="keyExport">导出密钥文件</button>' +
                '<button type="button" id="keyViewCode">查看恢复码</button>' +
                '</div>' +
                '<p class="field-hint" style="margin-top:12px;">「查看恢复码」需要重新输入一次恢复码来验证，' +
                '因此如果你忘了它，就只能重新生成密钥（旧消息会打不开）。</p>';
            openModal($('keyModal'));
            $('keyExport').onclick = async function () {
                var b = backup || (await capi('/chat/me/keybackup')).keyBackup;
                var blob = new Blob([JSON.stringify({
                    type: 'taffy-chat-identity-public',
                    userId: state.me.id,
                    pubKey: identity.pubB64,
                    keyBackup: b,
                    note: '恢复码不在这个文件里，请另外单独保存',
                    exportedAt: new Date().toISOString()
                }, null, 2)], { type: 'application/json' });
                var a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = 'taffy-chat-key-' + state.me.id.split('@')[0] + '.json';
                a.click();
                setTimeout(function () { URL.revokeObjectURL(a.href); }, 3000);
            };
            $('keyViewCode').onclick = function () { showRecoverPrompt(); };
        };
    }

    /* ------------------------------------------------------------ 头像 / 加人 / 通知 */
    function setAvatarMsg(msg, isErr) {
        var el = $('avatarMsg');
        if (!el) return;
        el.textContent = msg || '';
        el.className = 'modal-msg' + (isErr ? ' error' : '');
    }

    function openAvatarPicker(kind) {
        if (kind === 'group' && !state.active) return;
        state.avatarTarget = kind;
        var current = kind === 'group' ? ((state.active && state.active.avatar) || '') : ((state.me && state.me.avatar) || '');
        state.avatarPick = AVATARS.indexOf(current) >= 0 ? current : '';
        $('avatarTitle').textContent = kind === 'group' ? '群头像' : '我的头像';
        $('avatarHint').textContent = kind === 'group'
            ? '群头像和站点头像库共用一套；也可以填 https 图片地址。'
            : '挑一个头像，所有设备都会同步；也可以填 https 图片地址。';
        $('avatarGrid').innerHTML = AVATARS.map(function (src, i) {
            return '<button type="button" class="avatar-pick' + (src === current ? ' active' : '') +
                '" aria-label="头像 ' + (i + 1) + '" aria-pressed="' + (src === current) + '" data-src="' + esc(src) + '"><img src="' + esc(src) + '" alt=""></button>';
        }).join('');
        $('avatarUrl').value = /^https?:\/\//.test(current) ? current : '';
        setAvatarMsg('');
        openModal($('avatarModal'));
        $('avatarGrid').querySelectorAll('[data-src]').forEach(function (b) {
            b.onclick = function () {
                state.avatarPick = b.getAttribute('data-src');
                $('avatarUrl').value = '';
                $('avatarGrid').querySelectorAll('.avatar-pick').forEach(function (x) { x.classList.remove('active'); x.setAttribute('aria-pressed', 'false'); });
                b.classList.add('active');
                b.setAttribute('aria-pressed', 'true');
            };
        });
    }

    async function saveAvatar() {
        var url = ($('avatarUrl').value || '').trim();
        if (url && url.indexOf('https://') !== 0) return setAvatarMsg('自定义头像必须是 https 地址', true);
        var val = url || state.avatarPick || '';
        try {
            if (state.avatarTarget === 'group') {
                await capi('/chat/conversations/' + state.active.id, { method: 'PATCH', body: { avatar: val } });
                closeModal($('avatarModal'));
                toast('群头像已更新');
                await openConversation(state.active.id);
                loadConversations();
            } else {
                var r = await capi('/chat/me/avatar', { method: 'POST', body: { avatar: val } });
                state.me.avatar = r.avatar;
                applyAvatar(r.avatar);
                closeModal($('avatarModal'));
                toast('头像已更新');
                loadConversations();
                renderConvList();
            }
        } catch (e) {
            setAvatarMsg(e.message, true);
        }
    }

    function openAddMember() {
        if (!state.me) return openLogin('登录后才能添加成员');
        if (!state.active || state.active.type !== 'group') return;
        $('amSearch').value = '';
        $('amResults').innerHTML = '<div class="field-hint">输入 UID 或邮箱搜索</div>';
        $('amMsg').textContent = '';
        openModal($('addMemberModal'));
        $('amSearch').focus();
    }

    function renderMemberResults(rows) {
        var box = $('amResults');
        if (!rows.length) {
            box.innerHTML = '<div class="field-hint">没找到人。对方需要先在聊天组登录过一次。</div>';
            return;
        }
        box.innerHTML = rows.map(function (u) {
            return '<div class="result-row" data-add="' + esc(u.id) + '">' +
                avatarHTML(u.avatar, u.nickname, u.id, 'msg-avatar') +
                '<div style="flex:1;min-width:0;"><div class="r-name">' + esc(u.nickname) + '</div>' +
                '<div class="r-sub">UID ' + esc(String(u.uid || '-')) + ' · ' + esc(u.id) + '</div></div>' +
                '<button class="btn-sm primary" type="button">添加</button></div>';
        }).join('');
        box.querySelectorAll('[data-add]').forEach(function (row) {
            row.onclick = function () { addMember(row.getAttribute('data-add')); };
        });
    }

    async function addMember(userId) {
        try {
            var r = await capi('/chat/conversations/' + state.active.id + '/members', { method: 'POST', body: { userId: userId } });
            $('amMsg').textContent = '已添加 ' + (r.nickname || userId);
            var convId = state.active.id;
            await openConversation(convId);
            loadConversations();
            if (r.needKeys) {
                var gk = state.gkCache.get(convId);
                if (gk) await distributeKeys(state.active, gk);
            }
        } catch (e) {
            $('amMsg').textContent = e.message;
        }
    }

    /* ------------------------------------------------------------ 新消息提醒（Web Push / QQ） */
    var swReg = null;

    function setNotifyMsg(msg, isErr) {
        var el = $('notifyMsg');
        if (!el) return;
        el.textContent = msg || '';
        el.className = 'modal-msg' + (isErr ? ' error' : '');
    }

    function bytesToB64u(bytes) {
        var s2 = '';
        for (var i = 0; i < bytes.length; i++) s2 += String.fromCharCode(bytes[i]);
        return btoa(s2).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }

    function b64uToBytes(str) {
        var s2 = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
        var bin = atob(s2 + '='.repeat((4 - s2.length % 4) % 4));
        var out = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
    }

    async function ensureSW() {
        if (!('serviceWorker' in navigator)) throw new Error('这个浏览器不支持 Service Worker');
        if (!('PushManager' in window)) throw new Error('这个浏览器不支持系统通知');
        if (swReg) return swReg;
        swReg = await navigator.serviceWorker.register('/chat/sw.js', { scope: '/chat/' });
        await navigator.serviceWorker.ready;
        return swReg;
    }

    function setPushState(text, cls) {
        var el = $('pushState');
        if (!el) return;
        el.textContent = text;
        el.className = 'notify-state' + (cls ? ' ' + cls : '');
    }

    async function refreshPushState() {
        if (!('Notification' in window) || !('serviceWorker' in navigator)) {
            setPushState('不支持', 'off');
            return;
        }
        if (Notification.permission === 'denied') {
            setPushState('已被浏览器拒绝', 'off');
            return;
        }
        try {
            var reg = await navigator.serviceWorker.getRegistration('/chat/');
            var sub = reg ? await reg.pushManager.getSubscription() : null;
            if (!sub && !reg && Notification.permission === 'granted') {
                reg = await ensureSW();
                sub = await reg.pushManager.getSubscription();
            }
            setPushState(sub ? '已开启' : '未开启', sub ? 'on' : 'off');
        } catch (e) {
            setPushState('未开启', 'off');
        }
    }

    /* 浏览器订阅推送时连的是厂商的推送服务器：
       Chrome → Google FCM（国内基本连不上），Edge → WNS，Safari → APNs。
       所以 "push service error" 是网络侧的，不是站点的问题。 */
    function pushErrorHint(e) {
        var msg = String((e && e.message) || e || '');
        if (/push service|Registration failed/i.test(msg)) {
            return '这个浏览器连不上推送服务。Chrome 走的是 Google 通道，国内通常被挡；'
                + '可以换成 Edge 试试，或者不开通知——标签页标题会显示未读数。';
        }
        if (/denied|permission/i.test(msg)) {
            return '通知权限被拒绝了，点地址栏左边的小锁可以改回来。';
        }
        if (/not supported|ServiceWorker|PushManager/i.test(msg)) {
            return '这个浏览器不支持系统通知；iOS 需要先「添加到主屏幕」再打开。';
        }
        return msg || '开启失败，稍后再试';
    }

    async function enablePush() {
        try {
            setNotifyMsg('正在申请通知权限…');
            var perm = Notification.permission === 'granted'
                ? 'granted' : await Notification.requestPermission();
            if (perm !== 'granted') throw new Error('你拒绝了通知权限，可以在浏览器地址栏左侧改回来');
            var cfg = await capi('/chat/push/config');
            var reg = await ensureSW();
            var sub = await reg.pushManager.getSubscription();
            if (sub) {
                // 服务器换过 VAPID 密钥（旧订阅绑定的是旧公钥），推送会被拒，
                // 这种情况必须退订重来，否则永远收不到通知。
                var usedKey = sub.options && sub.options.applicationServerKey;
                if (usedKey) {
                    var usedB64 = bytesToB64u(new Uint8Array(usedKey));
                    if (usedB64 !== cfg.publicKey) {
                        await sub.unsubscribe().catch(function () { });
                        sub = null;
                    }
                }
            }
            if (!sub) {
                sub = await reg.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: b64uToBytes(cfg.publicKey)
                });
            }
            await capi('/chat/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } });
            setPushState('已开启', 'on');
            setNotifyMsg('已开启，可以点「发条测试」验证一下');
        } catch (e) {
            setPushState('未开启', 'off');
            setNotifyMsg(pushErrorHint(e), true);
        }
    }

    async function disablePush() {
        try {
            var reg = await navigator.serviceWorker.getRegistration('/chat/');
            var sub = reg ? await reg.pushManager.getSubscription() : null;
            if (sub) {
                await capi('/chat/push/subscribe', { method: 'DELETE', body: { endpoint: sub.endpoint } }).catch(function () { });
                await sub.unsubscribe();
            }
            setPushState('未开启', 'off');
            setNotifyMsg('已关闭浏览器通知');
        } catch (e) {
            setNotifyMsg(e.message, true);
        }
    }

    async function testPush() {
        try {
            var r = await capi('/chat/push/test', { method: 'POST', body: {} });
            setNotifyMsg('已发送 ' + r.sent + ' 条，成功 ' + r.ok + ' 条');
        } catch (e) {
            setNotifyMsg(e.message, true);
        }
    }

    var NOTIFY_CHANNELS = {
        bark: ['key'],
        ntfy: ['topic'],
        telegram: [],
        feishu: ['webhookUrl', 'secret']
    };
    var notifyState = {};

    function renderNotifyChannels() {
        Object.keys(NOTIFY_CHANNELS).forEach(function (ch) {
            var st = notifyState[ch] || {};
            var badge = $('notifyState-' + ch);
            if (badge) {
                badge.textContent = st.bound ? (st.enabled ? '已绑定' : '已绑定 · 已停用') : '未绑定';
                badge.className = 'notify-state ' + (st.bound && st.enabled ? 'on' : 'off');
            }
            var sw = $('notifyEnabled-' + ch);
            if (sw) sw.checked = st.enabled !== false;
            NOTIFY_CHANNELS[ch].forEach(function (f) {
                var input = $('notify-' + ch + '-' + f);
                if (input && st.config && st.config[f]) input.placeholder = '已保存 ' + st.config[f] + '（留空不改）';
            });
        });
    }

    async function refreshNotifyChannels() {
        try {
            var r = await capi('/chat/me/notify');
            notifyState = (r && r.channels) || {};
        } catch (e) {
            notifyState = {};
        }
        renderNotifyChannels();
    }

    async function saveNotifyChannel(ch) {
        if (!state.me) return openLogin('登录后才能绑定');
        try {
            var config = {};
            NOTIFY_CHANNELS[ch].forEach(function (f) {
                var input = $('notify-' + ch + '-' + f);
                config[f] = input ? input.value.trim() : '';
            });
            var sw = $('notifyEnabled-' + ch);
            var r = await capi('/chat/me/notify', {
                method: 'POST',
                body: { channel: ch, enabled: sw ? sw.checked : true, config: config }
            });
            notifyState = (r && r.channels) || notifyState;
            NOTIFY_CHANNELS[ch].forEach(function (f) {
                var input = $('notify-' + ch + '-' + f);
                if (input) input.value = '';
            });
            renderNotifyChannels();
            setNotifyMsg('已保存，有人在群里或私聊发消息会推到这个渠道');
        } catch (e) {
            setNotifyMsg(e.message, true);
        }
    }

    async function testNotifyChannel(ch) {
        if (!state.me) return openLogin('登录后才能测试');
        try {
            await capi('/chat/me/notify/test', { method: 'POST', body: { channel: ch } });
            setNotifyMsg('已发送，去看看有没有收到');
        } catch (e) {
            setNotifyMsg(e.message, true);
        }
    }

    async function bindTelegram() {
        if (!state.me) return openLogin('登录后才能绑定');
        try {
            var r = await capi('/chat/me/notify/telegram/bind-code', { method: 'POST', body: {} });
            if (r && r.url) window.open(r.url, '_blank');
            setNotifyMsg('已打开 Telegram，点 Start 完成绑定，回来刷新一下状态');
            setTimeout(refreshNotifyChannels, 8000);
        } catch (e) {
            setNotifyMsg(e.message, true);
        }
    }

    async function unbindTelegram() {
        if (!state.me) return openLogin('登录后才能解绑');
        try {
            var r = await capi('/chat/me/notify', {
                method: 'POST',
                body: { channel: 'telegram', enabled: false, clear: true, config: {} }
            });
            notifyState = (r && r.channels) || notifyState;
            renderNotifyChannels();
            setNotifyMsg('Telegram 已解绑');
        } catch (e) {
            setNotifyMsg(e.message, true);
        }
    }

    function addAvatarEntryToProfileModal() {
        var change = $('modalAvatarBtn');
        change.hidden = false;
        change.onclick = function () {
            closeModal($('profileModal'));
            openAvatarPicker('user');
        };
    }

    /* ------------------------------------------------------------ 管理后台 */
    function wireAdmin() {
        $('adminClose').onclick = function () { closeModal($('adminModal')); };
        ['adminUser', 'adminGroup'].forEach(function (prefix) {
            $(prefix + 'Search').onkeydown = function (event) {
                if (event.key === 'Enter' && !event.isComposing) $(prefix + 'SearchBtn').click();
            };
        });
        $('adminTabs').querySelectorAll('.admin-tab').forEach(function (tab) {
            tab.setAttribute('aria-controls', 'pane-' + tab.dataset.pane);
            tab.onclick = function () {
                $('adminTabs').querySelectorAll('.admin-tab').forEach(function (t) {
                    t.classList.remove('active');
                    t.setAttribute('aria-pressed', t === tab);
                });
                document.querySelectorAll('.admin-pane').forEach(function (p) { p.classList.remove('active'); });
                tab.classList.add('active');
                var pane = $('pane-' + tab.getAttribute('data-pane'));
                pane.classList.add('active');
                pane.scrollTop = 0;
                loadAdminPane(tab.getAttribute('data-pane')).catch(function (e) {
                    toast(e.message, true);
                });
            };
        });
        $('adminUserSearchBtn').onclick = function () { loadAdminUsers($('adminUserSearch').value.trim()).catch(function (e) { toast(e.message, true); }); };
        $('adminGroupSearchBtn').onclick = function () { loadAdminGroups($('adminGroupSearch').value.trim()).catch(function (e) { toast(e.message, true); }); };
        $('botCreateBtn').onclick = async function () {
            try {
                var r = await capi('/chat/admin/bots', {
                    method: 'POST',
                    body: {
                        name: $('botName').value.trim(),
                        endpoint: $('botEndpoint').value.trim(),
                        token: $('botToken').value.trim(),
                        qqGroupId: $('botQQ').value.trim(),
                        convId: $('botConv').value
                    }
                });
                $('botMsg').textContent = '已创建，密钥：' + r.secret + '（用于 QQ → 站内 的回传接口）';
                $('botMsg').className = 'modal-msg';
                loadAdminBots();
            } catch (e) {
                $('botMsg').textContent = e.message;
                $('botMsg').className = 'modal-msg error';
            }
        };
    }

    async function openAdmin() {
        if (!state.isAdmin) return;
        openModal($('adminModal'));
        $('adminTabs').querySelector('button').click();
        await fillBotConvSelect();
    }

    async function loadAdminPane(pane) {
        if (pane === 'overview') {
            var s = await capi('/chat/admin/stats');
            $('pane-overview').innerHTML =
                '<h3>消息与用户</h3><div class="stat-grid">' +
                stat('当前在线', s.online) + stat('用户总数', s.users) +
                stat('24 小时消息', s.messages24h) + stat('消息总数', s.messages) +
                '</div><h3>群组</h3><div class="stat-grid">' +
                stat('全部群组', s.groups) + stat('公开群', s.publicGroups) + stat('加密群', s.e2eeGroups) +
                '</div><h3>管理记录</h3><div class="stat-grid">' +
                stat('待审批', s.pending) + stat('举报', s.reports) + stat('封禁', s.bans) +
                '</div>' +
                '<p class="field-hint">版本 ' + esc(s.version) + ' · 数据库 ' + (s.dbBytes / 1024).toFixed(0) + ' KB</p>';
        } else if (pane === 'users') await loadAdminUsers($('adminUserSearch').value.trim());
        else if (pane === 'groups') await loadAdminGroups($('adminGroupSearch').value.trim());
        else if (pane === 'reports') await loadAdminReports();
        else if (pane === 'bots') { await loadAdminBots(); fillBotConvSelect(); }
        else if (pane === 'audit') await loadAdminAudit();
    }

    function stat(label, value) {
        return '<div class="stat-card"><b>' + esc(String(value)) + '</b><span>' + esc(label) + '</span></div>';
    }

    async function loadAdminUsers(kw) {
        var rows = await capi('/chat/admin/users' + (kw ? '?q=' + encodeURIComponent(kw) : ''));
        $('adminUserList').innerHTML = rows.map(function (u) {
            return '<div class="admin-row"><span class="grow">' + esc(u.nickname) +
                ' <span class="muted">' + esc(u.id) + '</span></span>' +
                (u.banned ? '<span class="badge-chip">已封禁</span>' : '') +
                (u.hasKey ? '<span class="badge-chip">有密钥</span>' : '') +
                '<button class="btn-sm' + (u.banned ? '' : ' danger') + '" data-ban="' + esc(u.id) + '" data-v="' + (u.banned ? 0 : 1) + '">' +
                (u.banned ? '解禁' : '封禁') + '</button></div>';
        }).join('') || '<div class="field-hint">没有用户</div>';
        $('adminUserList').querySelectorAll('[data-ban]').forEach(function (b) {
            b.onclick = async function () {
                await capi('/chat/admin/users/' + encodeURIComponent(b.getAttribute('data-ban')), {
                    method: 'POST', body: { banned: b.getAttribute('data-v') === '1' }
                });
                loadAdminUsers(kw);
            };
        });
    }

    async function loadAdminGroups(kw) {
        var rows = await capi('/chat/admin/groups' + (kw ? '?q=' + encodeURIComponent(kw) : ''));
        $('adminGroupList').innerHTML = rows.map(function (g) {
            return '<div class="admin-row"><span class="grow">' + esc(g.name) +
                ' <span class="muted">' + esc(g.ownerId || '') + ' · ' + g.memberCount + '人 · ' +
                (g.visibility === 'public' ? '公开' : '私密') + '/' + (g.encMode === 'e2ee' ? '加密' : '明文') + '</span></span>' +
                (g.locked ? '<span class="badge-chip">已锁定</span>' : '') +
                (g.archived ? '<span class="badge-chip">已解散</span>' : '') +
                '<button class="btn-sm" data-lock="' + esc(g.id) + '" data-v="' + (g.locked ? 0 : 1) + '">' + (g.locked ? '解锁' : '锁定') + '</button>' +
                (g.archived ? '' : '<button class="btn-sm danger" data-arch="' + esc(g.id) + '">解散</button>') +
                '</div>';
        }).join('') || '<div class="field-hint">没有群组</div>';
        $('adminGroupList').querySelectorAll('[data-lock]').forEach(function (b) {
            b.onclick = async function () {
                await capi('/chat/admin/groups/' + b.getAttribute('data-lock'), {
                    method: 'POST', body: { locked: b.getAttribute('data-v') === '1' }
                });
                loadAdminGroups(kw);
            };
        });
        $('adminGroupList').querySelectorAll('[data-arch]').forEach(function (b) {
            b.onclick = async function () {
                if (!confirm('解散该群？')) return;
                await capi('/chat/admin/groups/' + b.getAttribute('data-arch'), { method: 'POST', body: { archived: true } });
                loadAdminGroups(kw);
            };
        });
    }

    async function loadAdminReports() {
        var rows = await capi('/chat/admin/reports');
        $('pane-reports').innerHTML = rows.map(function (r) {
            return '<div class="admin-row"><span class="grow">#' + r.id + ' ' + esc(r.reason) +
                ' <span class="muted">' + esc(r.reporter) + ' · ' + esc(r.messagePreview || '') + '</span></span>' +
                '<span class="badge-chip">' + esc(r.status) + '</span>' +
                '<button class="btn-sm" data-res="' + r.id + '" data-msg="' + (r.msgId || '') + '">处理并删除消息</button>' +
                '<button class="btn-sm" data-dismiss="' + r.id + '">忽略</button></div>';
        }).join('') || '<div class="field-hint">没有举报</div>';
        $('pane-reports').querySelectorAll('[data-res]').forEach(function (b) {
            b.onclick = async function () {
                await capi('/chat/admin/reports/' + b.getAttribute('data-res'), {
                    method: 'POST', body: { status: 'resolved', deleteMessage: true, msgId: Number(b.getAttribute('data-msg')) || 0 }
                });
                loadAdminReports();
            };
        });
        $('pane-reports').querySelectorAll('[data-dismiss]').forEach(function (b) {
            b.onclick = async function () {
                await capi('/chat/admin/reports/' + b.getAttribute('data-dismiss'), { method: 'POST', body: { status: 'dismissed' } });
                loadAdminReports();
            };
        });
    }

    async function loadAdminBots() {
        var rows = await capi('/chat/admin/bots');
        $('adminBotList').innerHTML = rows.map(function (b) {
            return '<div class="admin-row"><span class="grow">' + esc(b.name) +
                ' <span class="muted">' + esc(b.endpoint) + ' · QQ群 ' + esc(b.qqGroupId || '-') + '</span></span>' +
                '<span class="badge-chip">' + (b.enabled ? '启用' : '停用') + '</span>' +
                '<button class="btn-sm" data-test="' + esc(b.id) + '">测试</button>' +
                '<button class="btn-sm danger" data-del="' + esc(b.id) + '">删除</button></div>';
        }).join('') || '<div class="field-hint">还没有机器人</div>';
        $('adminBotList').querySelectorAll('[data-test]').forEach(function (b) {
            b.onclick = async function () {
                b.disabled = true;
                try {
                    var r = await capi('/chat/admin/bots/' + b.getAttribute('data-test') + '/test', { method: 'POST', body: {} });
                    toast(r.ok ? '测试消息已发出' : ('失败：' + (r.message || r.body || r.status)), !r.ok);
                } catch (e) { toast(e.message, true); }
                b.disabled = false;
            };
        });
        $('adminBotList').querySelectorAll('[data-del]').forEach(function (b) {
            b.onclick = async function () {
                if (!confirm('删除这个机器人？')) return;
                await capi('/chat/admin/bots/' + b.getAttribute('data-del'), { method: 'DELETE' });
                loadAdminBots();
            };
        });
    }

    async function fillBotConvSelect() {
        var sel = $('botConv');
        if (!sel) return;
        var rows = state.discover.length ? state.discover : await capi('/chat/public/groups?limit=50').catch(function () { return []; });
        sel.innerHTML = '<option value="">不订阅</option>' + rows.map(function (g) {
            return '<option value="' + esc(g.id) + '">' + esc(g.name) + '</option>';
        }).join('');
    }

    async function loadAdminAudit() {
        var rows = await capi('/chat/admin/audit');
        $('pane-audit').innerHTML = rows.map(function (r) {
            return '<div class="admin-row"><span class="grow">' + esc(r.action) + ' <span class="muted">' +
                esc(r.actor) + ' → ' + esc(r.target) + '</span></span>' +
                '<span class="muted">' + esc(new Date(r.created_at).toLocaleString('zh-CN')) + '</span></div>';
        }).join('') || '<div class="field-hint">没有记录</div>';
    }

    /* ------------------------------------------------------------ 事件绑定 */
    function setInfoOpen(open) {
        $('chatApp').classList.toggle('info-open', open);
        $('infoBtn').setAttribute('aria-expanded', open);
        if (open) {
            renderInfo();
            $('infoCloseBtn').focus();
        } else if ($('chatInfo').contains(document.activeElement)) {
            $('infoBtn').focus();
        }
    }

    // Initial auth can finish while the user is hovering a profile card.
    // Change the selected tab without dispatching an unrelated document click.
    function selectChatTab(name) {
        document.querySelectorAll('.chat-tab').forEach(function (tab) {
            var selected = tab.dataset.tab === name;
            tab.classList.toggle('active', selected);
            tab.setAttribute('aria-pressed', selected);
        });
        var mine = name === 'mine';
        $('minePane').classList.toggle('hidden', !mine);
        $('discoverPane').classList.toggle('hidden', mine);
        if (!mine) loadDiscover();
    }

    function wireBase() {
        document.addEventListener('error', function (event) {
            var img = event.target;
            if (img instanceof HTMLImageElement && img.closest('.conv-avatar, .msg-avatar, .chat-head-avatar, .info-avatar, .chat-me, .account-identity, #userPill') && img.getAttribute('src') !== '/123/emoji_23.avif') {
                img.src = '/123/emoji_23.avif';
            }
        }, true);
        $('chatBack').onclick = function () {
            setInfoOpen(false);
            $('chatApp').classList.remove('mobile-chat');
            $('chatApp').classList.add('mobile-list');
            document.querySelector('.chat-tab.active').focus();
        };
        $('infoBtn').onclick = function () { setInfoOpen(!$('chatApp').classList.contains('info-open')); };
        $('infoCloseBtn').onclick = function () { setInfoOpen(false); };
        document.addEventListener('keydown', function (event) {
            if (event.key === 'Escape' && !document.querySelector('dialog[open]')) setInfoOpen(false);
        });

        $('convList').addEventListener('click', function (ev) {
            var item = ev.target.closest('.conv-item');
            if (item) openConversation(item.getAttribute('data-id'));
        });
        $('discoverList').addEventListener('click', function (ev) {
            var item = ev.target.closest('.conv-item');
            if (item) { openConversation(item.getAttribute('data-id')); }
        });
        $('discoverBtn').onclick = loadDiscover;
        $('discoverSearch').addEventListener('keydown', function (ev) { if (ev.key === 'Enter' && !ev.isComposing) loadDiscover(); });
        $('convSearch').oninput = renderConvList;

        document.querySelectorAll('.chat-tab').forEach(function (tab) {
            tab.onclick = function () { selectChatTab(tab.dataset.tab); };
        });

        $('chatMsgs').addEventListener('click', function (ev) {
            var button = ev.target.closest('[data-img]');
            var img = button && button.querySelector('img');
            if (img) window.open(img.src, '_blank', 'noopener');
        });
        $('sendBtn').onclick = sendMessage;
        $('imgBtn').onclick = function () {
            if (!state.me) return openLogin('登录后才能发图片');
            $('imgInput').click();
        };
        $('imgInput').onchange = function () {
            var f = this.files && this.files[0];
            if (f) sendImage(f);
        };
        var input = $('msgInput');
        input.addEventListener('keydown', function (ev) {
            if (!ev.isComposing && ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); sendMessage(); }
        });
        input.addEventListener('input', function () {
            input.style.height = 'auto';
            input.style.height = Math.min(input.scrollHeight, 120) + 'px';
        });

        $('avatarCancel').onclick = function () { closeModal($('avatarModal')); };
        $('avatarSave').onclick = saveAvatar;
        $('avatarFile').onchange = async function () {
            var file = this.files && this.files[0];
            this.value = '';
            if (!file) return;
            if (file.size > 2 * 1024 * 1024) return setAvatarMsg('图片请控制在 2MB 以内', true);
            setAvatarMsg('上传中…');
            try {
                var res = await fetch(CHAT_API + '/chat/me/avatar/upload', {
                    method: 'POST',
                    credentials: 'include',
                    headers: {
                        Authorization: localStorage.getItem('token') || '',
                        'Content-Type': file.type || 'image/png'
                    },
                    body: file
                });
                var data = await res.json();
                if (!res.ok || Number(data.code) !== 200) throw new Error((data && data.message) || '上传失败');
                state.avatarPick = data.data.avatar;
                $('avatarUrl').value = '';
                setAvatarMsg('上传完成，正在应用…');
                await saveAvatar();
            } catch (e) {
                setAvatarMsg(e.message, true);
            }
        };
        $('amCancel').onclick = function () { closeModal($('addMemberModal')); };

        $('notifyClose').onclick = function () { closeModal($('notifyModal')); };
        $('notifyBtn').onclick = function () {
            if (!state.me) return openLogin('登录后才能设置提醒');
            setNotifyMsg('');
            openModal($('notifyModal'));
            refreshNotifyChannels();
            refreshPushState();
        };
        $('pushEnable').onclick = enablePush;
        $('pushDisable').onclick = disablePush;
        $('pushTest').onclick = testPush;
        document.querySelectorAll('[data-notify-save]').forEach(function (btn) {
            btn.onclick = function () { saveNotifyChannel(btn.getAttribute('data-notify-save')); };
        });
        document.querySelectorAll('[data-notify-test]').forEach(function (btn) {
            btn.onclick = function () { testNotifyChannel(btn.getAttribute('data-notify-test')); };
        });
        var tgBind = $('notifyTgBind');
        if (tgBind) tgBind.onclick = bindTelegram;
        var tgUnbind = $('notifyTgUnbind');
        if (tgUnbind) tgUnbind.onclick = unbindTelegram;
        document.querySelectorAll('.notify-channel-head').forEach(function (head) {
            head.onclick = function () {
                var card = head.parentElement;
                var wasOpen = card.classList.contains('open');
                document.querySelectorAll('.notify-channel.open').forEach(function (el) { el.classList.remove('open'); });
                if (!wasOpen) card.classList.add('open');
                document.querySelectorAll('.notify-channel-head').forEach(function (btn) {
                    btn.setAttribute('aria-expanded', btn.parentElement.classList.contains('open'));
                });
            };
        });

        // 扫码加机器人：缩略图点开看大图，手机上对不准时很方便
        if ($('qqQrOpen')) $('qqQrOpen').onclick = function () { openModal($('qqQrModal')); };
        if ($('qqQrClose')) $('qqQrClose').onclick = function () { closeModal($('qqQrModal')); };

        $('meStatus').onclick = function () {
            if (!state.me && !localStorage.getItem('token')) return openLogin('登录后即可发言');
            syncAuthIfChanged(true);
        };
        $('meAvatarBtn').onclick = function () {
            if (!state.me) return openLogin('登录后才能设置头像');
            openAvatarPicker('user');
        };

        var amTimer = null;
        $('amSearch').oninput = function () {
            clearTimeout(amTimer);
            var kw = ($('amSearch').value || '').trim();
            if (!kw) { $('amResults').innerHTML = '<div class="field-hint">输入 UID 或邮箱搜索</div>'; return; }
            amTimer = setTimeout(async function () {
                try {
                    var rows = await capi('/chat/users/search?q=' + encodeURIComponent(kw));
                    renderMemberResults(rows);
                } catch (e) {
                    $('amResults').innerHTML = '<div class="field-hint">' + esc(e.message) + '</div>';
                }
            }, 320);
        };

        var adminBtn = $('adminOpenBtn');
        if (adminBtn) adminBtn.onclick = function () { openAdmin(); };
        var dmBtn = $('dmOpenBtn');
        if (dmBtn) dmBtn.onclick = function () {
            if (!state.me) return openLogin('登录后才能私聊');
            $('dmMsg').textContent = '';
            openModal($('newDMModal'));
            $('dmSearch').focus();
        };
        $('guestLoginBtn').onclick = function () { openLogin(LOGIN_REQUIRED); };
        $('lockedBtn').onclick = function () { openLogin(LOGIN_REQUIRED); };

        document.addEventListener('click', function (ev) {
            var rep = ev.target.closest && ev.target.closest('[data-report]');
            if (rep) {
                if (!state.me) return openLogin('登录后才能举报');
                state.reportTarget = Number(rep.getAttribute('data-report'));
                $('rpMsg').textContent = '';
                openModal($('reportModal'));
            }
        });

        // 别的标签页登录/退出、或从主站切回来时自动同步
        window.addEventListener('storage', function (ev) { if (ev.key === 'token') syncAuthIfChanged(); });
        window.addEventListener('focus', function () { syncAuthIfChanged(); });
        document.addEventListener('visibilitychange', function () { if (!document.hidden) syncAuthIfChanged(); });

        document.addEventListener('accountchange', function () {
            lastSeenToken = localStorage.getItem('token');
            if (currentUser) refreshChat();
            else {
                clearChatSession();
                selectChatTab('discover');
            }
        });
    }

    /* ------------------------------------------------------------ 启动 */
    async function boot() {
        wireBase();
        wireCreateGroup();
        wireJoinCode();
        wireDM();
        wireReport();
        wireKeyModal();
        wireAdmin();

        renderMessages();
        await loadLoginUser();
        lastSeenToken = localStorage.getItem('token');
        await refreshChat();
        renderHeader();
        renderComposer();

        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.register('/chat/sw.js', { scope: '/chat/' }).catch(function () { });
        }
        var deepConv = new URLSearchParams(location.search).get('conv');
        if (deepConv && state.me) openConversation(deepConv);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
})();
