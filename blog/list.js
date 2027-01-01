const FALLBACK_COVER = '../123/emoji_1.webp';
const articleList = document.getElementById('articleList');
const tagCloud = document.getElementById('tagCloud');
const results = document.getElementById('results');
const searchInput = document.getElementById('searchInput');
const moreTags = document.getElementById('moreTags');
const extraTags = document.getElementById('extraTags');
const loadMoreButton = document.getElementById('loadMoreButton');
const resultInfo = document.getElementById('resultInfo');
const listStatus = document.getElementById('listStatus');
const listError = document.getElementById('listError');
const PAGE_SIZE = 10;
// Keep navigation stable even when the first page lacks a category.
const PRIMARY_TAGS = ['视频', '工具', '教程', '文章'];
const categories = new Set(['路由器', '投资理财']);
const tags = new Set();
let currentQuery = '';
let currentTag = '';
let filterKey = 'tag';
let nextPage = 1;
let loaded = 0;
let pending;
let searchTimer;

async function readApiJson(response, fallbackMessage = '请求失败') {
    const text = await response.text();
    const body = text.trim();
    const candidates = [body];
    if (body.startsWith('null')) {
        const rest = body.slice(4).trim();
        if (rest.startsWith('{') || rest.startsWith('[')) candidates.push(rest);
    }
    for (const candidate of candidates) {
        if (!candidate) return { code: response.status, message: fallbackMessage };
        try {
            return JSON.parse(candidate);
        } catch {
            // try next candidate
        }
    }
    return { code: response.status, message: fallbackMessage };
}

function escapeHtml(value = '') {
    return String(value)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#039;');
}

function normalizePost(post) {
    return {
        slug: post.slug,
        title: post.title || '未命名文章',
        summary: post.summary || '',
        category: post.category || '',
        tags: Array.isArray(post.tags) ? post.tags : [],
        coverUrl: post.coverUrl || FALLBACK_COVER,
        publishedAt: post.publishedAt || post.createdAt || '',
        viewCount: post.viewCount || 0,
        commentCount: post.commentCount || 0,
        visibility: post.visibility || 'public',
        author: post.author || {},
        locked: Boolean(post.locked)
    };
}

function formatDate(value) {
    if (!value) return '未发布';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

function formatAuthor(post) {
    const email = post.author?.email || '';
    const nickname = post.author?.nickname || (email ? email.split('@')[0] : 'CrazyChaos');
    return email ? `${nickname} · ${email}` : nickname;
}

// Keep the discovered filters available when the next response is a subset.
function renderTags() {
    const previous = document.activeElement?.dataset.tag;
    const buttonFor = tag => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.tag = tag;
        button.setAttribute('aria-pressed', String(currentTag === tag));
        button.textContent = tag || '全部';
        return button;
    };
    const extra = [...new Set([...categories, ...tags])].filter(name => !PRIMARY_TAGS.includes(name));
    tagCloud.replaceChildren(...['', ...PRIMARY_TAGS].map(buttonFor));
    extraTags.replaceChildren(...extra.map(buttonFor));
    moreTags.hidden = !extra.length;
    if (extra.includes(currentTag)) toggleExtras(true);
    if (previous !== undefined) {
        [...document.querySelectorAll('[data-tag]')].find(el => el.dataset.tag === previous)?.focus({ preventScroll: true });
    }
}

function toggleExtras(open) {
    moreTags.setAttribute('aria-expanded', String(open));
    extraTags.hidden = !open;
}

function postCard(post, first) {
    const card = document.createElement('article');
    card.className = first ? 'lead-post' : 'post';
    const link = document.createElement('a');
    const url = new URL(location.href);
    url.searchParams.set('post', post.slug);
    link.href = url;
    link.dataset.slug = post.slug;
    link.className = 'post-card';
    const image = document.createElement('img');
    image.className = 'post-cover';
    image.alt = '';
    image.loading = first ? 'eager' : 'lazy';
    if (first) image.fetchPriority = 'high';
    // Square software icons need their full outline, unlike landscape photography.
    image.addEventListener('load', () => {
        image.classList.toggle('compact-cover', image.naturalWidth < image.naturalHeight * 1.42);
    });
    image.addEventListener('error', () => {
        image.classList.add('fallback');
        image.src = FALLBACK_COVER;
    }, { once: true });
    if (post.coverUrl === FALLBACK_COVER) image.classList.add('fallback');
    image.src = post.coverUrl;
    const info = document.createElement('div');
    info.className = 'post-copy';
    info.innerHTML = `
        <div class="post-meta">
            ${post.category ? `<span class="category">${escapeHtml(post.category)}</span>` : ''}
            <span>${escapeHtml(formatDate(post.publishedAt))}</span>
            ${post.locked ? '<span>需登录</span>' : ''}
        </div>
        <h2>${escapeHtml(post.title)}</h2>
        <p class="post-summary">${escapeHtml(post.summary || '点开看看这篇写了什么。')}</p>
        <div class="post-stats">
            <span class="byline">${escapeHtml(formatAuthor(post))}</span>
            <span title="阅读量"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>
                ${escapeHtml(post.viewCount)}<span class="sr-only"> 阅读</span></span>
            <span title="评论数"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5c0 4.6-4 8-9 8-1.3 0-2.4-.2-3.5-.6L3 21l1.4-5.2A7.3 7.3 0 0 1 3 11.5c0-4.5 4-8 9-8s9 3.5 9 8Z"/></svg>
                ${escapeHtml(post.commentCount)}<span class="sr-only"> 评论</span></span>
        </div>`;
    const media = document.createElement('div');
    media.className = 'post-media';
    media.append(image);
    link.append(media, info);
    card.append(link);
    return card;
}

function showSkeleton() {
    const skeleton = document.createElement('div');
    skeleton.className = 'placeholder';
    skeleton.setAttribute('aria-hidden', 'true');
    skeleton.innerHTML = '<div></div><div><i></i><i></i><i></i></div>';
    articleList.replaceChildren(skeleton);
}

async function loadPosts(reset = true) {
    if (reset) {
        pending?.abort();
        loaded = 0;
        nextPage = 1;
        resultInfo.hidden = true;
        loadMoreButton.hidden = true;
        showSkeleton();
    } else if (pending) return;

    const request = new AbortController();
    pending = request;
    listError.hidden = true;
    articleList.setAttribute('aria-busy', 'true');
    listStatus.textContent = '正在读取文章';
    loadMoreButton.disabled = true;
    loadMoreButton.textContent = '正在读取…';
    try {
        const query = new URLSearchParams({ page: String(nextPage), pageSize: String(PAGE_SIZE) });
        if (currentQuery) query.set('q', currentQuery);
        if (currentTag) query.set(filterKey, currentTag);
        const response = await fetch(`${API_BASE}/blog/list?${query}`, {
            credentials: 'include',
            headers: authHeaders(),
            signal: request.signal
        });
        const json = await readApiJson(response);
        if (pending !== request) return;
        if (!response.ok || json.code !== 200 || !json.data) throw new Error('读取失败');
        const posts = (json.data.list || []).map(normalizePost);
        const filtered = Boolean(currentQuery || currentTag);
        const total = Number(json.data.total ?? (loaded + posts.length));
        if (reset) articleList.replaceChildren();
        const cards = document.createDocumentFragment();
        for (const post of posts) {
            if (post.category) categories.add(post.category);
            for (const tag of post.tags) if (tag) tags.add(tag);
            cards.append(postCard(post, !filtered && loaded === 0));
            loaded++;
        }
        articleList.append(cards);
        renderTags();
        nextPage++;
        resultInfo.hidden = !filtered;
        document.getElementById('resultCount').textContent = [currentTag, `找到 ${total} 篇文章`].filter(Boolean).join(' · ');
        listStatus.textContent = `已显示 ${loaded} 篇，共 ${total} 篇`;
        if (!loaded) {
            const empty = document.createElement('p');
            empty.className = 'state';
            empty.textContent = filtered ? '没有找到符合条件的文章，试试其他关键词或分类。' : '还没有发布文章。';
            articleList.append(empty);
        }
        if (!reset && posts.length) articleList.querySelectorAll('a')[loaded - posts.length].focus({ preventScroll: true });
        loadMoreButton.hidden = !posts.length || loaded >= total;
        loadMoreButton.textContent = '加载更多';
    } catch (error) {
        if (pending !== request) return;
        if (reset) articleList.replaceChildren();
        listStatus.textContent = '';
        listError.textContent = loaded ? '暂时无法加载更多文章。' : '暂时无法读取文章，请稍后重试。';
        listError.hidden = false;
        loadMoreButton.hidden = false;
        loadMoreButton.textContent = '重试';
    } finally {
        if (pending === request) {
            pending = null;
            articleList.setAttribute('aria-busy', 'false');
            loadMoreButton.disabled = false;
        }
    }
}

function runSearch() {
    clearTimeout(searchTimer);
    currentQuery = searchInput.value.trim();
    if (results.hidden && typeof returnToList === 'function') returnToList(true, false);
    loadPosts();
}
document.getElementById('blogSearch').addEventListener('submit', event => {
    event.preventDefault();
    runSearch();
});
searchInput.addEventListener('input', event => {
    clearTimeout(searchTimer);
    if (!event.isComposing && !results.hidden) searchTimer = setTimeout(runSearch, 350);
});
document.querySelector('.browse').addEventListener('click', event => {
    const button = event.target.closest('[data-tag]');
    if (!button) return;
    currentTag = button.dataset.tag;
    // Category-only entries have no matching tag. Keep the same filter across pages.
    filterKey = categories.has(currentTag) && !tags.has(currentTag) ? 'category' : 'tag';
    if (tagCloud.contains(button)) toggleExtras(false);
    renderTags();
    runSearch();
});
moreTags.addEventListener('click', () => toggleExtras(extraTags.hidden));
document.querySelector('.reset-search').addEventListener('click', () => {
    currentTag = searchInput.value = '';
    toggleExtras(false);
    renderTags();
    searchInput.focus();
    runSearch();
});
loadMoreButton.addEventListener('click', () => loadPosts(!loaded));
results.hidden = Boolean(new URLSearchParams(location.search).get('post'));
renderTags();
blogSessionReady.then(() => loadPosts());
