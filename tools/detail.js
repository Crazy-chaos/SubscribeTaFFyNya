// 详情视图节点
const backToListBtn = document.getElementById('backToListBtn');
const editToolBtn = document.getElementById('editToolBtn');
const deleteToolBtn = document.getElementById('deleteToolBtn');
const detailCover = document.getElementById('detailCover');
const detailBadges = document.getElementById('detailBadges');
const detailTitle = document.getElementById('detailTitle');
const detailCategory = document.getElementById('detailCategory');
const detailViews = document.getElementById('detailViews');
const detailDownloads = document.getElementById('detailDownloads');
const detailPublishDate = document.getElementById('detailPublishDate');
const detailCreator = document.getElementById('detailCreator');
const detailDescription = document.getElementById('detailDescription');
const detailActionBox = document.getElementById('detailActionBox');
const htmlPreviewBox = document.getElementById('htmlPreviewBox');
const htmlIframe = document.getElementById('htmlIframe');
const fullScreenBtn = document.getElementById('fullScreenBtn');
const softwareDetailBox = document.getElementById('softwareDetailBox');
const softwareVersion = document.getElementById('softwareVersion');
const softwareChangelog = document.getElementById('softwareChangelog');
const relatedBlogsSection = document.getElementById('relatedBlogsSection');
const relatedBlogsGrid = document.getElementById('relatedBlogsGrid');

// Keep tool actions in this document when navigating from the modern catalog.
const detailView = document.getElementById('detailView');
let activeTool = null;
let detailRequest = 0;

function clearDetail() {
    detailRequest++;
    activeTool = null;
    detailView.hidden = true;
    editToolBtn.hidden = deleteToolBtn.hidden = true;
    detailCover.removeAttribute('src');
    for (const node of [detailBadges, detailActionBox, detailTitle, detailDescription,
        detailCategory, detailViews, detailDownloads, detailPublishDate, detailCreator,
        softwareVersion, softwareChangelog, relatedBlogsGrid]) node.replaceChildren();
    htmlPreviewBox.hidden = softwareDetailBox.hidden = relatedBlogsSection.hidden = true;
    htmlIframe.removeAttribute('src');
    fullScreenBtn.removeAttribute('href');
}

async function loadDetail(slug) {
    clearDetail();
    const request = detailRequest;
    listView.hidden = true;
    root.classList.add('tool-open');
    detailView.hidden = false;
    detailTitle.textContent = '正在加载…';
    detailViews.closest('.detail-meta-row').hidden = true;
    detailCover.src = '/123/emoji_1.webp';
    backToListBtn.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    try {
        const tool = await apiFetch(`/tools/${encodeURIComponent(slug)}`);
        if (request !== detailRequest) return;
        activeTool = tool;
        renderDetail(tool);
    } catch (error) {
        if (request !== detailRequest) return;
        if (handleProtectedToolError(error)) {
            const denied = getAuthErrorStatus(error) === 403 && currentUser;
            detailTitle.textContent = denied ? '权限不足' : '需要登录';
            detailDescription.textContent = denied ? PERMISSION_DENIED_MESSAGE : LOGIN_REQUIRED_MESSAGE;
            if (!denied) {
                const login = document.createElement('button');
                login.type = 'button';
                login.className = 'btn btn-primary tool-login-btn';
                login.textContent = '登录';
                detailActionBox.append(login);
            }
            return;
        }
        detailTitle.textContent = '载入失败';
        detailDescription.textContent = error.message || '找不到该资源或您没有足够的权限查看。';
    }
}

detailCover.addEventListener('error', () => {
    if (!detailCover.src.endsWith('/123/emoji_1.webp')) detailCover.src = '/123/emoji_1.webp';
});

function renderDetail(tool) {
    detailTitle.textContent = tool.title;
    detailViews.closest('.detail-meta-row').hidden = false;
    detailDescription.textContent = (tool.description || '无详细介绍。').replace(/\\n/g, '\n');
    detailCover.src = tool.coverUrl || '/123/emoji_1.webp';
    detailCategory.textContent = `分类: ${tool.category ? tool.category.name : '未分类'}`;
    detailViews.textContent = tool.viewCount;
    detailDownloads.textContent = tool.downloadCount;

    const date = new Date(tool.createdAt);
    detailPublishDate.textContent = isNaN(date.getTime()) ? '未知日期' : `发布时间: ${date.toLocaleDateString()}`;

    if (tool.creator && tool.creator.email) {
        detailCreator.textContent = `发布人: ${tool.creator.nickname || tool.creator.email.split('@')[0]} (${tool.creator.email})`;
    } else if (tool.createdBy) {
        detailCreator.textContent = `发布人: ${tool.createdBy}`;
    } else {
        detailCreator.textContent = `发布人: 未知`;
    }

    function badge(text) {
        const span = document.createElement('span');
        span.className = 'badge';
        span.textContent = text;
        detailBadges.append(span);
    }
    badge(visibilityLabel(tool, true));
    if (statusLabel(tool)) badge(statusLabel(tool));
    for (const tag of tool.tags || []) badge('# ' + tag);

    // 根据资源类型渲染操作栏
    const downloadApiUrl = `${API_BASE}/tools/${tool.id}/download`;
    detailActionBox.innerHTML = '';

    if (tool.type === 'html') {
        htmlPreviewBox.hidden = false;
        htmlIframe.src = downloadApiUrl;
        fullScreenBtn.href = downloadApiUrl;
        markProtectedToolElement(fullScreenBtn, tool);

        const openBtn = document.createElement('a');
        openBtn.className = 'btn btn-primary';
        openBtn.href = downloadApiUrl;
        openBtn.target = '_blank';
        openBtn.rel = 'noopener noreferrer';
        openBtn.textContent = '新窗口中打开网页工具';
        markProtectedToolElement(openBtn, tool);
        detailActionBox.appendChild(openBtn);
    } else if (tool.type === 'software') {
        softwareDetailBox.hidden = false;
        softwareVersion.textContent = tool.version || 'v1.0.0';
        softwareChangelog.textContent = tool.changelog || '无更新日志。';

        if (tool.status !== 'archived') {
            const downloadBtn = document.createElement('a');
            downloadBtn.className = 'btn btn-primary';
            downloadBtn.href = downloadApiUrl;
            downloadBtn.textContent = `下载客户端 (${tool.version || '最新版'})`;
            markProtectedToolElement(downloadBtn, tool);
            downloadBtn.addEventListener('click', () => {
                if (activeTool === tool) detailDownloads.textContent = Number(detailDownloads.textContent) + 1;
            });
            detailActionBox.appendChild(downloadBtn);
        }
    } else if (tool.type === 'file') {
        if (tool.status !== 'archived') {
            const downloadBtn = document.createElement('a');
            downloadBtn.className = 'btn btn-primary';
            downloadBtn.href = downloadApiUrl;
            downloadBtn.textContent = '立即下载资源文件';
            markProtectedToolElement(downloadBtn, tool);
            downloadBtn.addEventListener('click', () => {
                if (activeTool === tool) detailDownloads.textContent = Number(detailDownloads.textContent) + 1;
            });
            detailActionBox.appendChild(downloadBtn);
        }
    } else if (tool.type === 'link') {
        const jumpBtn = document.createElement('a');
        jumpBtn.className = 'btn btn-primary';
        jumpBtn.href = downloadApiUrl;
        jumpBtn.target = '_blank';
        jumpBtn.rel = 'noopener noreferrer';
        jumpBtn.textContent = '立即访问外部链接';
        markProtectedToolElement(jumpBtn, tool);
        jumpBtn.addEventListener('click', () => {
            if (activeTool === tool) detailDownloads.textContent = Number(detailDownloads.textContent) + 1;
        });
        detailActionBox.appendChild(jumpBtn);
    }

    // 联动相关博客推荐
    if (tool.relatedBlogs && tool.relatedBlogs.length) {
        relatedBlogsSection.hidden = false;
        relatedBlogsGrid.innerHTML = '';
        tool.relatedBlogs.forEach(blog => {
            const card = document.createElement('a');
            card.className = 'blog-link-card';
            card.href = `/blog/?post=${encodeURIComponent(blog.slug)}`;
            card.textContent = blog.title;
            const action = document.createElement('span');
            action.textContent = '阅读教程';
            card.append(action);
            relatedBlogsGrid.appendChild(card);
        });
    }

    // 控制编辑与删除按钮的可见性（有 tools:manage / * 权限的管理员，或者有 tools:manage_own 且为发布者的作者）
    const isAuthor = tool.createdBy && tool.createdBy === currentUser?.email;
    editToolBtn.hidden = deleteToolBtn.hidden = !(canManageAllTools() || (hasPermission('tools:manage_own') && isAuthor));
}
