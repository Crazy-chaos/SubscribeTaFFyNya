// Temporary migration bridge. Remove its script tag to run the new page on its own.
(() => {
    const legacy = document.currentScript.dataset.version === 'legacy';
    const key = 'crazychaos.template.version';
    function switchUrl() {
        const target = new URL(legacy ? './' : './legacy.html', location.href);
        target.search = location.search;
        target.hash = location.hash;
        return target.href;
    }

    // Resolve a saved choice before the current page initializes any controls.
    try {
        if (!legacy && localStorage.getItem(key) === 'legacy') {
            location.replace(switchUrl());
            return;
        }
    } catch {
        // A private browser may disallow persistence. Direct navigation still works.
    }

    document.addEventListener('DOMContentLoaded', () => {
        const button = document.createElement('button');
        button.id = 'versionSwitch';
        button.type = 'button';
        button.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"
            fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 8h17l-4-4M21 16H4l4 4"/>
        </svg>`;
        button.append(legacy ? '切换到新版' : '切换到旧版');
        button.style.cssText = `
            display:flex; align-items:center; gap:8px; width:fit-content; min-height:44px;
            margin:24px auto 0; padding:8px 16px; font:inherit; font-size:.9375rem;
            border:0; border-radius:999px; cursor:pointer;
            background:${legacy ? 'rgba(255,255,255,.9)' : 'var(--bg-cell)'};
            color:${legacy ? '#713556' : 'var(--accent-text)'};
            box-shadow:${legacy ? '0 4px 16px #6f255618' : 'var(--shadow)'};`;
        button.addEventListener('click', () => {
            try {
                if (legacy) localStorage.removeItem(key);
                else localStorage.setItem(key, 'legacy');
            } catch {
                // Do not modify authentication or appearance preferences.
            }
            location.replace(switchUrl());
        });
        document.querySelector('main').append(button);
    }, { once: true });
})();
