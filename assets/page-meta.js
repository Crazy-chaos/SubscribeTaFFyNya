// Metadata for public details. Keep non-public summaries out of link previews.
const updatePageMeta = (() => {
    const description = document.querySelector('meta[name="description"]');
    const canonical = document.querySelector('link[rel="canonical"]');
    const defaults = { description: description.content, url: canonical.href };
    return (url = defaults.url, summary = '', type = 'website') => {
        canonical.href = url;
        description.content = String(summary || '').replace(/\s+/g, ' ').trim().slice(0, 160) || defaults.description;
        for (const [key, value] of Object.entries({ title: document.title, description: description.content, type, url: canonical.href })) {
            document.querySelector(`meta[property="og:${key}"]`).content = value;
        }
    };
})();
