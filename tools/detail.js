// The modern detail view shares routes and authentication with the catalog.
const backToListBtn = document.getElementById('backToListBtn');
const editToolBtn = document.getElementById('editToolBtn');
const deleteToolBtn = document.getElementById('deleteToolBtn');
const detailView = document.getElementById('detailView');
const detailCover = document.getElementById('detailCover');
const detailTitle = document.getElementById('detailTitle');
const detailProblem = document.getElementById('detailProblem');
const detailTags = document.getElementById('detailTags');
const detailDownloads = document.getElementById('detailDownloads');
const detailDescription = document.getElementById('detailDescription');
const detailActionBox = document.getElementById('detailActionBox');
const htmlPreviewBox = document.getElementById('htmlPreviewBox');
const htmlIframe = document.getElementById('htmlIframe');
const fullScreenBtn = document.getElementById('fullScreenBtn');
const softwareDetailBox = document.getElementById('softwareDetailBox');
const softwareChangelog = document.getElementById('softwareChangelog');
const relatedBlogsSection = document.getElementById('relatedBlogsSection');
const relatedBlogsGrid = document.getElementById('relatedBlogsGrid');

const catalogTitle = document.title;
const catalogUrl = document.querySelector('link[rel="canonical"]').href;
const downloadPath = 'M12 3v12m-5-5 5 5 5-5M4 15v3q0 2 2 2h12q2 0 2-2v-3';
const externalPath = 'M14 4h6v6m0-6L9 15m1-10H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5';
const fallbackCover = '/123/emoji_1.webp';
let activeTool = null;
let detailRequest = 0;

function clearDetail() {
    detailRequest++;
    activeTool = null;
    document.title = catalogTitle;
    updatePageMeta();
    detailView.hidden = true;
    editToolBtn.hidden = deleteToolBtn.hidden = true;
    detailProblem.hidden = htmlPreviewBox.hidden = softwareDetailBox.hidden = relatedBlogsSection.hidden = true;
    htmlIframe.removeAttribute('src');
    htmlIframe.title = '网页工具预览';
    fullScreenBtn.removeAttribute('href');
    detailCover.removeAttribute('src');
    detailView.removeAttribute('data-art');
    for (const node of detailView.querySelectorAll('.detail-labels span, .detail-facts dd, #detailCreator, #detailEmail')) {
        node.textContent = '';
    }
    for (const node of [detailActionBox, detailTitle, detailProblem, detailDescription, detailTags,
        softwareChangelog, relatedBlogsGrid]) node.replaceChildren();
}

async function loadDetail(slug) {
    // Keep keyboard focus in the new view without taking it on direct page loads.
    const moveFocus = listView.contains(document.activeElement) || detailView.contains(document.activeElement);
    clearDetail();
    const request = detailRequest;
    listView.hidden = true;
    root.classList.add('tool-open');
    detailView.dataset.state = 'loading';
    detailView.hidden = false;
    detailTitle.textContent = '正在加载…';
    if (moveFocus) backToListBtn.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    try {
        const tool = await apiFetch(`/tools/${encodeURIComponent(slug)}`);
        if (request !== detailRequest) return;
        renderDetail(tool);
        activeTool = tool;
        detailView.dataset.state = 'ready';
        document.title = `${tool.title} · ${catalogTitle}`;
        const url = new URL(catalogUrl);
        url.searchParams.set('tool', tool.slug || slug);
        updatePageMeta(url, tool.visibility === 'public' && tool.status === 'published' ? tool.description : '');
    } catch (error) {
        if (request !== detailRequest) return;
        detailView.dataset.state = 'error';
        detailProblem.hidden = false;
        const action = document.createElement('button');
        action.type = 'button';
        action.className = 'btn btn-primary';
        if (handleProtectedToolError(error)) {
            const denied = getAuthErrorStatus(error) === 403 && currentUser;
            detailTitle.textContent = denied ? '权限不足' : '需要登录';
            detailProblem.textContent = denied ? PERMISSION_DENIED_MESSAGE : LOGIN_REQUIRED_MESSAGE;
            if (denied) return;
            action.classList.add('tool-login-btn');
            action.textContent = '登录';
        } else {
            const missing = error.status === 404;
            detailTitle.textContent = missing ? '找不到这个工具' : '工具加载失败';
            detailProblem.textContent = missing ? '工具可能已下架，请返回列表查看其他工具。'
                : '请检查网络连接，或稍后重试。';
            if (missing) return;
            action.textContent = '重新加载';
            action.addEventListener('click', () => loadDetail(slug));
        }
        detailActionBox.replaceChildren(action);
    }
}

detailCover.addEventListener('load', () => {
    const ratio = detailCover.naturalWidth / detailCover.naturalHeight;
    detailView.dataset.art = ratio >= 1.45 ? 'banner' : ratio >= .9 && ratio <= 1.1 ? 'icon' : 'image';
});
detailCover.addEventListener('error', () => {
    if (detailCover.hasAttribute('src') && !detailCover.src.endsWith(fallbackCover)) detailCover.src = fallbackCover;
});

function detailIcon(path) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const shape = document.createElementNS(ns, 'path');
    shape.setAttribute('d', path);
    svg.append(shape);
    return svg;
}

function renderToolAction(tool) {
    const external = tool.type === 'html' || tool.type === 'link';
    const path = external ? externalPath : downloadPath;
    const downloadApiUrl = `${API_BASE}/tools/${tool.id}/download`;
    document.getElementById('detailCountIcon').setAttribute('d', path);
    document.getElementById('detailCountLabel').textContent = external ? '访问量' : '下载量';
    if (tool.type === 'html') {
        htmlPreviewBox.hidden = false;
        htmlIframe.title = tool.title + ' · 网页工具预览';
        htmlIframe.src = downloadApiUrl;
        fullScreenBtn.href = downloadApiUrl;
        markProtectedToolElement(fullScreenBtn, tool);
    }

    const labels = { html: '在新窗口打开', software: '下载客户端', file: '下载资源文件', link: '访问外部链接' };
    if (!external && tool.status === 'archived') {
        detailActionBox.textContent = '已归档，暂不提供下载';
        return;
    }
    if (!labels[tool.type]) return;
    const action = document.createElement('a');
    action.className = 'btn btn-primary';
    action.href = downloadApiUrl;
    action.append(detailIcon(path), labels[tool.type]);
    if (external) {
        action.target = '_blank';
        action.rel = 'noopener noreferrer';
    }
    markProtectedToolElement(action, tool);
    if (tool.type !== 'html') {
        action.addEventListener('click', () => {
            if (activeTool === tool) detailDownloads.textContent = Number(detailDownloads.textContent) + 1;
        });
    }
    detailActionBox.append(action);
}

function renderTutorials(blogs) {
    relatedBlogsSection.hidden = !blogs?.length;
    for (const blog of blogs || []) {
        const link = document.createElement('a');
        link.className = 'blog-link-card';
        link.href = `/blog/?post=${encodeURIComponent(blog.slug)}`;
        const title = document.createElement('span');
        title.textContent = blog.title;
        link.append(detailIcon('M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14'), title,
            detailIcon('m9 5 7 7-7 7'));
        relatedBlogsGrid.append(link);
    }
}

// Logs are plain text. Recognize simple headings and dash lists without accepting HTML.
function renderChangelog(value) {
    const lines = (value || '暂无更新日志。').replace(/\\n/g, '\n').trim().split(/\r?\n/);
    const bullet = /^[-*] +/;
    let group;
    lines.forEach((line, i) => {
        if (bullet.test(line)) {
            if (group?.tagName !== 'UL') {
                group = document.createElement('ul');
                softwareChangelog.append(group);
            }
            const entry = document.createElement('li');
            entry.textContent = line.replace(bullet, '');
            group.append(entry);
        } else if (!line.trim()) {
            group = null;
        } else if (!group && bullet.test(lines[i + 1])) {
            const heading = document.createElement('h3');
            heading.textContent = line;
            softwareChangelog.append(heading);
        } else {
            if (group?.tagName !== 'P') {
                group = document.createElement('p');
                softwareChangelog.append(group);
            }
            group.append((group.childNodes.length ? '\n' : '') + line);
        }
    });
}

function renderDetail(tool) {
    detailTitle.textContent = tool.title;
    detailCover.src = tool.coverUrl || fallbackCover;
    document.getElementById('detailCategory').textContent = tool.category?.name || '未分类';
    document.getElementById('detailVisibility').textContent = visibilityLabel(tool, true);
    const status = document.getElementById('detailStatus');
    status.textContent = statusLabel(tool);
    status.hidden = !status.textContent;
    const email = tool.creator?.email || tool.createdBy || '';
    const author = tool.creator?.nickname || email.split('@')[0] || '未知作者';
    document.getElementById('detailCreator').textContent = author;
    document.getElementById('detailEmail').textContent = email === author ? '' : email;

    const date = new Date(tool.createdAt ?? NaN);
    document.getElementById('detailPublishDate').textContent = isNaN(date.getTime()) ? '未知日期'
        : date.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
    document.getElementById('detailViews').textContent = tool.viewCount ?? 0;
    detailDownloads.textContent = tool.downloadCount ?? 0;
    document.getElementById('detailVersion').hidden = !tool.version && tool.type !== 'software';
    document.getElementById('softwareVersion').textContent = tool.version || '未标注';

    detailDescription.textContent = (tool.description || '暂无详细介绍。').replace(/\\n/g, '\n');
    detailTags.hidden = !tool.tags?.length;
    for (const tag of tool.tags || []) {
        const label = document.createElement('li');
        label.textContent = '#' + tag;
        detailTags.append(label);
    }
    if (tool.type === 'software') {
        softwareDetailBox.hidden = false;
        renderChangelog(tool.changelog);
    }
    renderTutorials(tool.relatedBlogs);
    renderToolAction(tool);

    const isAuthor = tool.createdBy && tool.createdBy === currentUser?.email;
    editToolBtn.hidden = deleteToolBtn.hidden = !(canManageAllTools() || (hasPermission('tools:manage_own') && isAuthor));
}
