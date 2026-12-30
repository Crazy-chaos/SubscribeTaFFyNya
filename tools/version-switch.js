// Temporary bridge. Neither version imports the other version's application code.
(() => {
    const legacy = document.currentScript.dataset.version === 'legacy';
    const key = 'crazychaos.tools.version';
    function destination() {
        const url = new URL(location.href);
        // Normalize path-style detail links to the same query on both entry points.
        const match = url.pathname.match(/^\/tools(?:\.html)?\/([^/]+)\/?$/);
        if (match && !['index.html', 'legacy.html'].includes(match[1])) {
            let slug = match[1];
            try { slug = decodeURIComponent(slug); } catch { /* Preserve an unescaped percent sign. */ }
            url.searchParams.set('tool', slug);
        }
        url.pathname = legacy ? '/tools/' : '/tools/legacy.html';
        return url;
    }
    try {
        if (!legacy && localStorage.getItem(key) === 'legacy') {
            location.replace(destination());
            return;
        }
    } catch { /* A direct navigation still works without storage. */ }

    document.addEventListener('DOMContentLoaded', () => {
        const button = document.createElement('button');
        button.type = 'button';
        button.id = 'versionSwitch';
        button.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"
            aria-hidden="true"><path d="M3 8h17l-4-4M21 16H4l4 4"/></svg>`;
        button.append(legacy ? '切换到新版' : '切换到旧版');
        if (legacy) {
            button.style.cssText = `display:inline-flex; align-items:center; gap:8px; min-height:44px;
                margin-top:12px; padding:8px 16px; background:white; color:#713556;
                border:none; border-radius:999px; font:inherit; font-size:15px; cursor:pointer`;
            document.querySelector('.hero > div').append(button);
        } else {
            document.querySelector('.catalog-actions').append(button);
        }
        button.addEventListener('click', () => {
            try {
                if (legacy) localStorage.removeItem(key);
                else localStorage.setItem(key, 'legacy');
            } catch { /* Keep the button available in private browsing. */ }
            location.replace(destination());
        });
    }, { once: true });
})();
