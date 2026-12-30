const listView = document.getElementById('listView');
const cardsGrid = document.getElementById('cardsGrid');
const categoryTabs = document.getElementById('categoryTabs');
const tagCloud = document.getElementById('tagCloud');
const moreTags = document.getElementById('moreTags');
const searchInput = document.getElementById('searchInput');
const sortSelect = document.getElementById('sortSelect');
const paginationRow = document.getElementById('paginationRow');
const pageIndicator = document.getElementById('pageIndicator');
const prevPageBtn = document.getElementById('prevPageBtn');
const nextPageBtn = document.getElementById('nextPageBtn');
const listMessage = document.getElementById('listMessage');
const listNotice = document.getElementById('listNotice');
const listStatus = document.getElementById('listStatus');
const filterInfo = document.getElementById('filterInfo');
const metaError = document.getElementById('metaError');

const PAGE_SIZE = 12;
let currentPage = 1;
let currentCategory = '';
let currentTag = '';
let currentQuery = '';
let totalPages = 1;
let listRequest;
let metaRequest = 0;
let searchTimer;
let previousCard;
let listScroll = 0;

function visibilityLabel(tool, includeRole = false) {
    if (tool.visibility === 'login') return '登录可见';
    if (!isProtectedTool(tool)) return '公开';
    return includeRole && tool.requiredRole ? '指定身份 · ' + tool.requiredRole : '指定身份';
}

function statusLabel(tool) {
    return { draft: '草稿', hidden: '隐藏', archived: '归档' }[tool.status] || '';
}

function setTagsOpen(open) {
    tagCloud.hidden = !open;
    moreTags.setAttribute('aria-expanded', String(open));
}

function updateFilters() {
    for (const tab of categoryTabs.children) tab.setAttribute('aria-pressed', String(tab.dataset.category === currentCategory));
    for (const tag of tagCloud.children) tag.setAttribute('aria-pressed', String(tag.dataset.tag === currentTag));
}

function filterButton(key, id, label) {
    const button = document.createElement('button');
    button.className = key === 'tag' ? 'tag-btn' : 'tab-btn';
    button.type = 'button';
    button.dataset[key] = id;
    button.textContent = label;
    return button;
}

async function loadMeta() {
    const request = ++metaRequest;
    metaError.hidden = true;
    try {
        const { categories, tags } = await apiFetch('/tools/meta');
        if (request !== metaRequest) return;
        categoryTabs.replaceChildren(filterButton('category', '', '全部'),
            ...categories.map(cat => filterButton('category', cat.id, cat.name)));
        tagCloud.replaceChildren(...tags.map(tag => filterButton('tag', tag.id, tag.name)));
        moreTags.hidden = !tags.length;
        if (!tags.length) setTagsOpen(false);
        renderAdminMetaList(categories, tags);
        const invalidCategory = currentCategory && !categories.some(cat => String(cat.id) === currentCategory);
        const invalidTag = currentTag && !tags.some(tag => String(tag.id) === currentTag);
        if (invalidCategory) currentCategory = '';
        if (invalidTag) currentTag = '';
        updateFilters();
        if ((invalidCategory || invalidTag) && !listView.hidden) applyFilters();
    } catch (error) {
        if (request === metaRequest) metaError.hidden = false;
    }
}

const toolKinds = {
    html: ['网页工具', '打开网页工具'],
    software: ['软件资源', '下载客户端'],
    file: ['下载资源', '查看详情'],
    link: ['外链资源', '访问外链']
};

function toolUrl(slug) {
    const url = new URL(location.href);
    if (url.pathname !== '/tools.html') url.pathname = '/tools/';
    if (slug) url.searchParams.set('tool', slug);
    else url.searchParams.delete('tool');
    return url;
}

function toolCard(tool, index) {
    const [kind, action] = toolKinds[tool.type] || ['资源', '查看详情'];
    const card = document.createElement('article');
    card.className = 'tool-card';
    const link = document.createElement('a');
    link.className = 'tool-link';
    link.href = toolUrl(tool.slug);
    link.dataset.slug = tool.slug;
    markProtectedToolElement(link, tool);
    link.innerHTML = `
        <div class="card-art"><img class="card-cover" alt=""></div>
        <div class="card-body">
            <div class="card-meta">
                <span class="card-category"></span>
                <span class="visibility"></span>
                <span class="resource-status"></span>
                ${tool.isPinned ? `<span class="pinned">
                    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="m15 3 6 6m-5-5-6 5-4 1-1 1 8 8 1-1 1-4 5-6M9 15l-6 6"/>
                    </svg>置顶</span>` : ''}
            </div>
            <h2 class="card-title"></h2>
            <p class="card-desc"></p>
            <div class="card-footer">
                <div class="card-stats">
                    <span title="浏览量">
                        <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>
                        </svg><span class="sr-only">浏览量</span><span class="views"></span>
                    </span>
                    <span title="下载或访问次数">
                        <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
                            ${tool.type === 'link' || tool.type === 'html'
                                ? '<path d="M14 4h6v6m0-6L9 15m1-10H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5"/>'
                                : '<path d="M12 3v12m-5-5 5 5 5-5M4 15v3q0 2 2 2h12q2 0 2-2v-3"/>'}
                        </svg><span class="sr-only">下载或访问</span><span class="downloads"></span>
                    </span>
                </div>
                <span class="action-btn"></span>
            </div>
        </div>`;
    const image = link.querySelector('img');
    image.loading = index < 3 ? 'eager' : 'lazy';
    image.addEventListener('load', () => {
        const ratio = image.naturalWidth / image.naturalHeight;
        image.parentElement.classList.toggle('landscape', ratio >= 1.75 && ratio <= 2.05);
        image.parentElement.classList.toggle('square', ratio >= .9 && ratio < 1.1);
    });
    image.addEventListener('error', () => { image.src = '/123/emoji_1.webp'; }, { once: true });
    image.src = tool.coverUrl || '/123/emoji_1.webp';
    link.querySelector('.card-category').textContent = tool.category?.name || kind;
    link.querySelector('.visibility').textContent = visibilityLabel(tool);
    link.querySelector('.resource-status').textContent = statusLabel(tool);
    link.querySelector('.card-title').textContent = tool.title;
    link.querySelector('.card-desc').textContent = (tool.description || '暂无介绍').replace(/\\n/g, ' ');
    link.querySelector('.views').textContent = tool.viewCount ?? 0;
    link.querySelector('.downloads').textContent = tool.downloadCount ?? 0;
    link.querySelector('.action-btn').textContent = tool.status === 'archived' ? '查看详情' : action;
    card.append(link);
    return card;
}

function showLoading() {
    cardsGrid.setAttribute('aria-busy', 'true');
    listStatus.textContent = '正在加载工具…';
    listMessage.hidden = true;
    filterInfo.hidden = true;
    paginationRow.hidden = true;
    cardsGrid.replaceChildren(...Array.from({ length: 3 }, () => {
        const placeholder = document.createElement('div');
        placeholder.className = 'tool-placeholder';
        placeholder.setAttribute('aria-hidden', 'true');
        return placeholder;
    }));
}

async function loadTools(focusFirst = false) {
    listRequest?.abort();
    const request = new AbortController();
    listRequest = request;
    showLoading();
    try {
        const query = new URLSearchParams({ page: currentPage, pageSize: PAGE_SIZE, sort: sortSelect.value });
        if (currentCategory) query.set('category_id', currentCategory);
        if (currentTag) query.set('tag_id', currentTag);
        if (currentQuery) query.set('q', currentQuery);
        const data = await apiFetch(`/tools?${query}`, { signal: request.signal });
        if (request !== listRequest) return;
        const list = data.list || [];
        totalPages = Math.ceil(data.total / PAGE_SIZE) || 1;
        if (currentPage > totalPages) {
            currentPage = totalPages;
            return loadTools(focusFirst);
        }
        const filtered = Boolean(currentCategory || currentTag || currentQuery);
        const category = categoryTabs.querySelector('[aria-pressed="true"]')?.textContent;
        const tag = tagCloud.querySelector('[aria-pressed="true"]')?.textContent;
        const summary = [currentCategory && category, tag && '#' + tag, currentQuery && '“' + currentQuery + '”',
            `共 ${data.total ?? list.length} 项`].filter(Boolean).join(' · ');
        document.getElementById('resultCount').textContent = summary;
        filterInfo.hidden = !filtered;
        cardsGrid.replaceChildren(...list.map(toolCard));
        pageIndicator.textContent = `第 ${currentPage} / ${totalPages} 页`;
        listStatus.textContent = summary + '，' + pageIndicator.textContent;
        prevPageBtn.disabled = currentPage <= 1;
        nextPageBtn.disabled = currentPage >= totalPages;
        paginationRow.hidden = totalPages <= 1;
        if (!list.length) {
            listNotice.textContent = filtered ? '没有找到匹配的工具，试试其他关键词或分类。' : '暂时没有可用的工具。';
            document.getElementById('retryList').hidden = filtered;
            listMessage.hidden = false;
        } else if (focusFirst) {
            cardsGrid.querySelector('a').focus({ preventScroll: true });
            cardsGrid.scrollIntoView({ block: 'start' });
        }
    } catch (error) {
        if (request !== listRequest) return;
        cardsGrid.replaceChildren();
        listStatus.textContent = '';
        filterInfo.hidden = !(currentCategory || currentTag || currentQuery);
        document.getElementById('resultCount').textContent = '';
        listNotice.textContent = handleProtectedToolError(error)
            ? (currentUser ? PERMISSION_DENIED_MESSAGE : LOGIN_REQUIRED_MESSAGE)
            : '工具列表加载失败，请稍后重试。';
        listMessage.hidden = false;
        document.getElementById('retryList').hidden = false;
    } finally {
        if (request === listRequest) {
            cardsGrid.setAttribute('aria-busy', 'false');
            listRequest = null;
        }
    }
}

function applyFilters() {
    clearTimeout(searchTimer);
    currentQuery = searchInput.value.trim();
    currentPage = 1;
    updateFilters();
    loadTools();
}

document.getElementById('toolSearch').addEventListener('submit', event => {
    event.preventDefault();
    applyFilters();
});
searchInput.addEventListener('input', event => {
    clearTimeout(searchTimer);
    if (!event.isComposing) searchTimer = setTimeout(applyFilters, 350);
});
categoryTabs.addEventListener('click', event => {
    const button = event.target.closest('[data-category]');
    if (!button) return;
    currentCategory = button.dataset.category;
    applyFilters();
});
moreTags.addEventListener('click', () => setTagsOpen(tagCloud.hidden));
tagCloud.addEventListener('click', event => {
    const button = event.target.closest('[data-tag]');
    if (!button) return;
    currentTag = currentTag === button.dataset.tag ? '' : button.dataset.tag;
    applyFilters();
});
sortSelect.addEventListener('change', applyFilters);
document.getElementById('resetFilters').addEventListener('click', () => {
    currentCategory = currentTag = searchInput.value = '';
    setTagsOpen(false);
    searchInput.focus();
    applyFilters();
});
document.getElementById('retryMeta').addEventListener('click', loadMeta);
document.getElementById('retryList').addEventListener('click', () => loadTools(true));
prevPageBtn.addEventListener('click', () => {
    if (currentPage <= 1) return;
    currentPage--;
    loadTools(true);
});
nextPageBtn.addEventListener('click', () => {
    if (currentPage >= totalPages) return;
    currentPage++;
    loadTools(true);
});

function currentSlug() {
    const match = location.pathname.match(/^\/tools(?:\.html)?\/([^/]+)\/?$/);
    if (match && match[1] !== 'index.html') {
        try { return decodeURIComponent(match[1]); }
        catch { return match[1]; }
    }
    return new URLSearchParams(location.search).get('tool') || '';
}

function checkRoute(restore = false) {
    clearTimeout(searchTimer);
    const slug = currentSlug();
    if (slug) {
        listRequest?.abort();
        listRequest = null;
        if (!restore) cardsGrid.replaceChildren();
        loadDetail(slug);
        return;
    }
    clearDetail();
    root.classList.remove('tool-open');
    listView.hidden = false;
    if (restore && previousCard?.isConnected) {
        window.scrollTo(0, listScroll);
        previousCard.focus({ preventScroll: true });
    } else {
        loadTools();
        window.scrollTo(0, 0);
        if (restore) searchInput.focus({ preventScroll: true });
    }
}

function navigateToTool(slug, replace = false) {
    if (replace) history.replaceState(null, '', toolUrl(slug));
    else history.pushState(null, '', toolUrl(slug));
    checkRoute(!replace);
}

function returnToList(refresh = false) {
    if (currentSlug()) history.pushState(null, '', toolUrl(''));
    checkRoute(!refresh);
}

cardsGrid.addEventListener('click', event => {
    const link = event.target.closest('a[data-slug]');
    if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    previousCard = link;
    listScroll = window.scrollY;
    navigateToTool(link.dataset.slug);
});
backToListBtn.addEventListener('click', () => returnToList());
window.addEventListener('popstate', () => checkRoute(true));

loadWebsiteConfig().catch(() => renderProfile(null));
loadMeta();
if (currentSlug()) {
    root.classList.add('tool-open');
    listView.hidden = true;
} else showLoading();
loadLoginUser().then(() => checkRoute());
