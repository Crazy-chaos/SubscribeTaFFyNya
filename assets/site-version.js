// Loaded before the page scripts. Only the selected document owns the UI.
(() => {
    const { page, version } = document.currentScript.dataset;
    const legacy = version === 'legacy';
    const key = 'crazychaos.site.version';
    const base = page === 'home' ? '/' : page === 'client' ? '/chat/' :
        page === 'template' ? new URL('./', location.href).pathname : `/${page}/`;

    function selected() {
        try {
            const saved = localStorage.getItem(key);
            if (saved === 'legacy' || saved === 'modern') return saved;
            // Migrate an existing device once. Never mix per-section preferences again.
            const oldKeys = ['home', 'blog', 'tools', 'chat', 'template'];
            if (oldKeys.some(name => localStorage.getItem(`crazychaos.${name}.version`) === 'legacy')) {
                localStorage.setItem(key, 'legacy');
                return 'legacy';
            }
        } catch { /* Direct navigation still works when storage is blocked. */ }
        return null;
    }

    function navigate(target) {
        if (!target || target === version || document.documentElement.dataset.switching) return;
        const url = new URL(location.href);
        if (page === 'tools') {
            const match = url.pathname.match(/^\/tools(?:\.html)?\/([^/]+)\/?$/);
            if (match && !['index.html', 'legacy.html'].includes(match[1])) {
                let slug = match[1];
                try { slug = decodeURIComponent(slug); } catch { /* Preserve raw slug. */ }
                url.searchParams.set('tool', slug);
            }
        }
        url.pathname = base + (page === 'client'
            ? (target === 'legacy' ? 'app-login-legacy.html' : 'app-login.html')
            : (target === 'legacy' ? 'legacy.html' : ''));
        document.dispatchEvent(new CustomEvent('siteversionswitch', { detail: url }));
        document.documentElement.dataset.switching = 'true';
        location.replace(url.href);
    }

    navigate(selected());
    if (document.documentElement.dataset.switching) return;

    // Keep other tabs and back/forward cache entries in sync without discarding edits.
    function hasDraft() {
        return !!document.querySelector('dialog[open], .modal.open, .auth-modal.open, .modal.show, .modal.active') ||
            Array.from(document.querySelectorAll('textarea:not([readonly]), input[type=file]'))
                .some(el => el.value && el.getClientRects().length);
    }
    function sync() {
        if (!hasDraft()) navigate(selected());
    }
    window.addEventListener('storage', event => { if (event.key === key) sync(); });
    window.addEventListener('focus', sync);
    window.addEventListener('pageshow', event => {
        if (event.persisted) {
            delete document.documentElement.dataset.switching;
            sync();
        }
    });
    document.addEventListener('close', sync, true);

    document.addEventListener('DOMContentLoaded', () => {
        const button = document.createElement('button');
        button.id = 'versionSwitch';
        button.type = 'button';
        button.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"
            aria-hidden="true"><path d="M3 8h17l-4-4M21 16H4l4 4"/></svg>`;
        button.append(legacy ? '全站切换到新版' : '全站切换到旧版');
        button.title = legacy ? '将主站所有页面切换到新版' : '将主站所有页面切换到旧版';
        if (legacy || page === 'template') {
            button.style.cssText = `display:inline-flex; align-items:center; gap:8px; min-height:44px;
                margin-top:12px; padding:8px 16px; background:white; color:#713556;
                border:0; border-radius:999px; font:inherit; font-size:15px; cursor:pointer`;
        }
        if (page === 'template') {
            button.style.cssText += 'display:flex;width:fit-content;margin:24px auto;';
            if (!legacy) button.style.cssText += 'background:var(--bg-cell);color:var(--accent-text);box-shadow:var(--shadow);';
            document.querySelector('main').append(button);
        } else if (legacy && page === 'home') {
            button.style.cssText += 'position:relative;z-index:10;display:flex;margin:0 0 calc(24px + env(safe-area-inset-bottom));box-shadow:0 4px 16px #6f255618;';
            document.querySelector('.glass-btn').after(button);
        } else if (legacy && page === 'chat') {
            button.style.cssText += 'display:flex;margin:0 0 8px auto;';
            document.querySelector('#chatApp').before(button);
        } else if (legacy && page === 'client') {
            button.style.cssText += 'display:flex;margin:16px auto 0;';
            document.querySelector('.card').append(button);
        } else {
            const slots = { home: '.player-tools', blog: '.blog-actions', tools: '.catalog-actions',
                chat: '#versionSlot', client: '#versionSlot' };
            document.querySelector(legacy ? '.hero > div' : slots[page]).append(button);
        }
        button.addEventListener('click', () => {
            if (hasDraft() && !confirm('切换全站版本会重新打开当前页面，尚未提交的内容可能丢失。继续切换？')) return;
            const next = legacy ? 'modern' : 'legacy';
            try { localStorage.setItem(key, next); } catch { /* Use the destination URL only. */ }
            navigate(next);
        });
    }, { once: true });
})();
