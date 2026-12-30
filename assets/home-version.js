// Temporary home-page switch. Remove the script tag to retire the legacy version.
(() => {
    const old = document.currentScript.dataset.version === 'legacy';
    const key = 'crazychaos.home.version';
    function switchUrl() {
        const destination = new URL(old ? '/' : '/legacy.html', location.href);
        destination.search = location.search;
        destination.hash = location.hash;
        return destination.href;
    }

    // Do not initialize both players or both sets of account controls in one document.
    try {
        if (!old && localStorage.getItem(key) === 'legacy') {
            location.replace(switchUrl());
            return;
        }
    } catch {
        // Storage is optional for the switch itself.
    }

    document.addEventListener('DOMContentLoaded', () => {
        const button = document.createElement('button');
        button.id = 'versionSwitch';
        button.type = 'button';
        button.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"
            fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 8h17l-4-4M21 16H4l4 4"/>
        </svg>`;
        button.append(old ? '切换到新版' : '切换到旧版');
        if (old) {
            button.style.cssText = `
                position:relative; margin-bottom:calc(24px + env(safe-area-inset-bottom));
                z-index:10; display:flex; gap:8px; align-items:center; padding:8px 16px; min-height:44px;
                border:0; border-radius:999px; background:#fff; color:#713556; font:inherit;
                font-size:.9375rem; box-shadow:0 4px 16px #6f255618; cursor:pointer;`;
            document.querySelector('.glass-btn').after(button);
        } else {
            document.querySelector('.player-tools').append(button);
        }
        button.addEventListener('click', () => {
            try {
                if (old) localStorage.removeItem(key);
                else localStorage.setItem(key, 'legacy');
            } catch {
                // Navigation works even in private sessions without persistent storage.
            }
            location.replace(switchUrl());
        });
    }, { once: true });
})();
