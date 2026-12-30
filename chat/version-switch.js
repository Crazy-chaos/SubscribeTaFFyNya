// This is the only script shared by the two versions.
(() => {
    const legacy = document.currentScript.dataset.version === 'legacy';
    const client = document.currentScript.hasAttribute('data-client');
    const key = 'crazychaos.chat.version';
    function switchUrl() {
        const destination = new URL(location.href);
        destination.pathname = client
            ? (legacy ? '/chat/app-login.html' : '/chat/app-login-legacy.html')
            : (legacy ? '/chat/' : '/chat/legacy.html');
        return destination.href;
    }
    try {
        if (!legacy && localStorage.getItem(key) === 'legacy') {
            document.documentElement.dataset.switching = 'true';
            location.replace(switchUrl());
            return;
        }
    } catch { /* Direct navigation works without saving the preference. */ }

    document.addEventListener('DOMContentLoaded', () => {
        const button = document.createElement('button');
        button.type = 'button';
        button.id = 'versionSwitch';
        button.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"
            aria-hidden="true"><path d="M3 8h17l-4-4M21 16H4l4 4"/></svg>`;
        button.append(legacy ? '切换到新版' : '切换到旧版');
        if (legacy) {
            button.style.cssText = `display:flex; align-items:center; gap:8px; min-height:44px;
                margin:${client ? '16px auto 0' : '0 0 8px auto'}; padding:8px 16px;
                background:white; color:#713556; border:0; border-radius:999px; font:inherit;
                font-size:15px; cursor:pointer`;
            if (client) document.querySelector('.card').append(button);
            else document.querySelector('#chatApp').before(button);
        } else {
            document.getElementById('versionSlot').append(button);
        }
        button.addEventListener('click', () => {
            try {
                if (legacy) localStorage.removeItem(key);
                else localStorage.setItem(key, 'legacy');
            } catch { /* Continue in this tab. */ }
            location.replace(switchUrl());
        });
    }, { once: true });
})();
