// Keep the existing article, comments and related tools inside the modern document.
const detailPanel = document.getElementById('detailPanel');
const detailTitle = document.getElementById('detailTitle');
const detailMeta = document.getElementById('detailMeta');
const detailBody = document.getElementById('detailBody');
const commentList = document.getElementById('commentList');
const commentLoginTip = document.getElementById('commentLoginTip');
const commentForm = document.getElementById('commentForm');
const commentContent = document.getElementById('commentContent');
const commentMsg = document.getElementById('commentMsg');
const backButton = document.getElementById('backButton');
let activePostSlug = '';
let articleRequest = 0;
let previousLink;

function renderDetailSkeleton() {
    detailTitle.textContent = '';
    detailMeta.innerHTML = '';
    detailBody.innerHTML = `
        <div class="skeleton-detail">
            <div class="skeleton skeleton-detail-title"></div>
            <div class="skeleton skeleton-detail-meta"></div>
            <div class="skeleton skeleton-detail-line"></div>
            <div class="skeleton skeleton-detail-line"></div>
            <div class="skeleton skeleton-detail-line"></div>
            <div class="skeleton skeleton-detail-line short"></div>
        </div>
    `;
}
function safeMarkdownUrl(url = '') {
    const value = String(url).trim();
    if (/^(https?:)?\/\//i.test(value) || value.startsWith('/') || value.startsWith('../') || value.startsWith('./')) {
        return value;
    }
    return '';
}

function markdownToHtml(markdown = '') {
    if (typeof marked !== 'undefined') {
        const renderer = new marked.Renderer();
        renderer.link = function(href, title, text) {
            let linkHref = href;
            let linkTitle = title;
            let linkText = text;
            if (href && typeof href === 'object') {
                linkHref = href.href;
                linkTitle = href.title;
                linkText = href.text;
            }
            const titleAttr = linkTitle ? ` title="${linkTitle}"` : '';
            return `<a href="${linkHref}"${titleAttr} target="_blank" rel="noopener noreferrer">${linkText}</a>`;
        };
        marked.setOptions({
            renderer: renderer,
            gfm: true,
            breaks: true
        });
        return marked.parse(markdown);
    }
    const escaped = escapeHtml(markdown);
    return escaped
        .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (match, alt, url) => {
            const safeUrl = safeMarkdownUrl(url);
            return safeUrl ? `<img src="${safeUrl}" alt="${alt}">` : match;
        })
        .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, text, url) => {
            const safeUrl = safeMarkdownUrl(url);
            return safeUrl ? `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer">${text}</a>` : match;
        })
        .replace(/^### (.*)$/gm, '<h3>$1</h3>')
        .replace(/^## (.*)$/gm, '<h2>$1</h2>')
        .replace(/^# (.*)$/gm, '<h1>$1</h1>')
        .replace(/```([\s\S]*?)```/g, '<pre><code>$1</code></pre>')
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\n{2,}/g, '</p><p>')
        .replace(/\n/g, '<br>');
}

async function openPost(slug, updateUrl = true) {
    if (updateUrl) {
        const url = new URL(window.location.href);
        url.searchParams.set('post', slug);
        history.pushState(null, '', url);
    }
    const requestId = ++articleRequest;
    results.hidden = true;
    detailPanel.hidden = false;
    document.getElementById('relatedToolsSection').hidden = true;
    renderDetailSkeleton();
    commentList.innerHTML = '<div class="state">正在读取评论...</div>';
    commentMsg.textContent = '';
    activePostSlug = slug;
    if (updateUrl) {
        backButton.focus({ preventScroll: true });
        detailPanel.scrollIntoView({ block: 'start' });
    }
    try {
        const response = await fetch(`${API_BASE}/blog/detail/${encodeURIComponent(slug)}`, {
            credentials: 'include',
            headers: authHeaders()
        });
        const json = await readApiJson(response);
        if (!response.ok || json.code !== 200) {
            throw new Error(json.message || '读取失败');
        }
        if (requestId !== articleRequest) return;
        const post = normalizePost(json.data);
        detailTitle.textContent = post.title;
        detailMeta.innerHTML = `
            <span>${escapeHtml(formatDate(post.publishedAt))}</span>
            ${post.category ? `<span>${escapeHtml(post.category)}</span>` : ''}
            <span>${escapeHtml(formatAuthor(post))}</span>
            <span>${post.viewCount} 阅读</span>
            <span>${post.commentCount || 0} 评论</span>
            <button class="share-btn" type="button" id="shareBtn" title="复制文章链接">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"></path>
                    <polyline points="16 6 12 2 8 6"></polyline>
                    <line x1="12" y1="2" x2="12" y2="15"></line>
                </svg>
                分享
            </button>
        `;

        // 绑定分享按钮点击事件
        const shareBtn = document.getElementById('shareBtn');
        if (shareBtn) {
            shareBtn.addEventListener('click', () => {
                const url = new URL(window.location.href);
                url.pathname = '/blog/';
                url.searchParams.set('post', post.slug);
                navigator.clipboard.writeText(url.toString())
                    .then(() => showToast('文章链接已复制到剪贴板！'))
                    .catch(() => showToast('复制链接失败，请手动复制网址', true));
            });
        }

        detailBody.innerHTML = markdownToHtml(json.data.content || post.summary || '这篇文章暂时没有正文。');

        // 代码高亮
        document.querySelectorAll('#detailBody pre code').forEach((block) => {
            window.hljs?.highlightElement(block);
        });

        renderCommentForm();
        loadComments(slug);

        // 联动相关工具推荐
        const relatedToolsSection = document.getElementById('relatedToolsSection');
        const relatedToolsGrid = document.getElementById('relatedToolsGrid');
        if (relatedToolsSection && relatedToolsGrid) {
            relatedToolsSection.hidden = true;
            relatedToolsGrid.innerHTML = '';
            try {
                const toolsData = await apiFetch('/tools?pageSize=100').catch(() => null);
                if (requestId === articleRequest && toolsData?.list) {
                    const matchedTools = toolsData.list.filter(tool => {
                        return (tool.relatedBlogs || []).some(blog => blog.slug === slug);
                    });

                    if (matchedTools.length > 0) {
                        relatedToolsSection.hidden = false;
                        matchedTools.forEach(tool => {
                            const card = document.createElement('a');
                            card.className = 'tool-link-card';
                            card.href = `/tools/?tool=${encodeURIComponent(tool.slug)}`;
                            card.innerHTML = `
                                <div class="tool-link-title">${escapeHtml(tool.title)}</div>
                                <div class="tool-link-desc">${escapeHtml(tool.description || '查看工具详情 ↗')}</div>
                            `;
                            relatedToolsGrid.appendChild(card);
                        });
                    }
                }
            } catch (err) {
                console.warn('Failed to load related tools:', err);
            }
        }
    } catch (error) {
        console.warn(error);
        if (requestId !== articleRequest) return;
        detailTitle.textContent = '文章读取失败';
        detailBody.innerHTML = '<p>请稍后重试，或返回列表查看其他文章。</p>';
        commentList.innerHTML = '';
    }
}

function renderCommentForm() {
    const loggedIn = Boolean(currentUser);
    commentLoginTip.hidden = loggedIn;
    commentForm.hidden = !loggedIn;
}

async function loadComments(slug) {
    try {
        const response = await fetch(`${API_BASE}/blog/comment/${encodeURIComponent(slug)}`, {
            headers: authHeaders()
        });
        const json = await readApiJson(response);
        if (!response.ok || json.code !== 200) {
            throw new Error(json.message || '评论读取失败');
        }
        if (slug !== activePostSlug) return;
        const comments = json.data || [];
        if (!comments.length) {
            commentList.innerHTML = '<div class="state">还没有评论。</div>';
            return;
        }
        commentList.innerHTML = comments.map(comment => `
            <article class="comment-item">
                <div class="comment-head">
                    <span class="comment-author">${escapeHtml(comment.nickname || comment.email)}</span>
                    <span>${escapeHtml(formatDate(comment.createdAt))}</span>
                </div>
                <p>${escapeHtml(comment.content)}</p>
            </article>
        `).join('');
    } catch (error) {
        console.warn(error);
        if (slug !== activePostSlug) return;
        commentList.innerHTML = '<div class="state">评论暂时读取失败。</div>';
    }
}

commentForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const content = commentContent.value.trim();
    if (!activePostSlug || !content) {
        commentMsg.textContent = content ? '' : '请先填写评论';
        return;
    }
    commentMsg.textContent = '发表中...';
    try {
        const response = await fetch(`${API_BASE}/blog/comment/${encodeURIComponent(activePostSlug)}`, {
            method: 'POST',
            credentials: 'include',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ content })
        });
        const json = await readApiJson(response);
        if (!response.ok || json.code !== 200) {
            throw new Error(json.message || '发表失败');
        }
        commentContent.value = '';
        commentMsg.textContent = '已发表';
        showToast('评论发表成功！');
        await loadComments(activePostSlug);
    } catch (error) {
        commentMsg.textContent = error.message || '发表失败，请重新登录后再试';
        showToast(error.message || '发表失败，请重新登录后再试', true);
    }
});

function returnToList(updateUrl = true, restoreFocus = true) {
    if (updateUrl) {
        const url = new URL(location.href);
        url.searchParams.delete('post');
        history.pushState(null, '', url);
    }
    articleRequest++;
    activePostSlug = '';
    detailPanel.hidden = true;
    detailBody.replaceChildren();
    results.hidden = false;
    if (!restoreFocus) return;
    if (previousLink?.isConnected) previousLink.focus();
    else searchInput.focus({ preventScroll: true });
}

articleList.addEventListener('click', event => {
    const link = event.target.closest('a[data-slug]');
    if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    previousLink = link;
    openPost(link.dataset.slug);
});
backButton.addEventListener('click', () => returnToList());
window.addEventListener('popstate', () => {
    const slug = new URLSearchParams(location.search).get('post');
    if (slug) openPost(slug, false);
    else returnToList(false);
});
const initialSlug = new URLSearchParams(location.search).get('post');
if (initialSlug) openPost(initialSlug, false);
