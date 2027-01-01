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
const articleHeader = document.getElementById('articleHeader');
const articleStatus = document.getElementById('articleStatus');
const detailCover = document.getElementById('detailCover');
const commentsPanel = document.getElementById('commentsPanel');
const submitComment = commentForm.querySelector('button');
const relatedSection = document.getElementById('relatedToolsSection');
const outline = document.getElementById('articleOutline');
const outlineItems = document.getElementById('outlineItems');
const wideReader = matchMedia('(min-width: 60rem)');
const readerSearch = document.getElementById('readerSearch');
const canonical = document.querySelector('link[rel="canonical"]');
const blogUrl = canonical.href;
const blogTitle = document.title;

let activePostSlug = '';
let articleRequest = 0;
let commentRequest = 0;
let previousLink;
let listScroll = 0;
let headings = [];
let access = 'public';

function safeMarkdownUrl(url = '') {
    const value = String(url).trim();
    if (/^(https?:)?\/\//i.test(value) || value.startsWith('/') || value.startsWith('../') || value.startsWith('./')) {
        return value;
    }
    return '';
}

function markdownToHtml(markdown = '') {
    if (typeof marked !== 'undefined') {
        return marked.parse(markdown, { gfm: true, breaks: true });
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

async function copyText(text, message) {
    try {
        await navigator.clipboard.writeText(text);
        showToast(message);
    } catch {
        window.prompt('浏览器未允许自动复制，请手动复制', text);
    }
}

function prepareCode(block) {
    const pre = block.parentElement;
    const code = block.textContent;
    const language = [...block.classList].find(name => name.startsWith('language-'));
    const wrapper = document.createElement('div');
    wrapper.className = 'code-block';
    wrapper.innerHTML = `
        <div class="code-toolbar">
            <span>${escapeHtml(language?.slice(9) || '代码')}</span>
            <button type="button" aria-label="复制代码">
                <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
                    <rect x="8" y="8" width="13" height="13" rx="3"/>
                    <path d="M4 16q-1 0-1-2V6q0-3 3-3h8q2 0 2 1"/>
                </svg>复制
            </button>
        </div>`;
    wrapper.querySelector('button').addEventListener('click', () => copyText(code, '代码已复制'));
    pre.before(wrapper);
    wrapper.append(pre);
    window.hljs?.highlightElement(block);
}

function jumpToSection(section) {
    section.focus({ preventScroll: true });
    section.scrollIntoView({ block: 'start' });
}

function updateCurrentHeading() {
    if (!outline.open || !headings.length) return;
    const top = parseFloat(getComputedStyle(headings[0]).scrollMarginTop) + 8;
    let index = headings.findLastIndex(heading => heading.getBoundingClientRect().top <= top);
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 1) index = headings.length - 1;
    const active = outlineItems.children[index];
    const previous = outlineItems.querySelector('[aria-current]');
    if (active === previous) return;
    previous?.removeAttribute('aria-current');
    active?.setAttribute('aria-current', 'location');
}

function renderOutline() {
    headings = [...detailBody.querySelectorAll('h1, h2, h3')].filter(h => h.textContent.trim());
    if (headings.length < 2) return;
    const hasSections = headings.some(h => h.matches('h1, h2'));
    headings.forEach(heading => {
        heading.tabIndex = -1;
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = heading.textContent;
        if (hasSections && heading.matches('h3')) button.className = 'subheading';
        button.addEventListener('click', () => {
            if (!wideReader.matches) outline.open = false;
            jumpToSection(heading);
        });
        outlineItems.append(button);
    });
    outline.parentElement.hidden = false;
    outline.open = wideReader.matches;
    updateCurrentHeading();
}

wideReader.addEventListener('change', () => { outline.open = wideReader.matches; });
outline.addEventListener('toggle', updateCurrentHeading);
window.addEventListener('scroll', updateCurrentHeading, { passive: true });

function renderBody(post, content) {
    const template = document.createElement('template');
    template.innerHTML = markdownToHtml(content || post.summary || '这篇文章暂时没有正文。');
    const body = template.content;
    // Keep authored HTML media and links local to the article, without document-wide styles.
    body.querySelectorAll('script, style, link, base, meta').forEach(el => el.remove());
    body.querySelectorAll('*').forEach(el => {
        for (const name of el.getAttributeNames()) {
            if (/^on|^srcdoc$/i.test(name) || (/^(href|src|xlink:href)$/i.test(name) &&
                /^javascript:/i.test(el.getAttribute(name).replace(/\s/g, '')))) el.removeAttribute(name);
        }
    });
    body.querySelectorAll('a[href]').forEach(link => {
        if (!link.target && !link.getAttribute('href').startsWith('#')) link.target = '_blank';
        if (link.target === '_blank') link.relList.add('noopener', 'noreferrer');
    });
    body.querySelectorAll('iframe').forEach(frame => {
        if (!frame.title) frame.title = post.title + ' · 嵌入内容';
    });
    body.querySelectorAll('video').forEach(video => { video.playsInline = true; });

    // Some Markdown posts repeat the title with an English translation.
    const first = body.firstElementChild;
    const subtitle = document.getElementById('detailSubtitle');
    subtitle.hidden = true;
    if (first?.matches('h1') && !first.childElementCount && first.textContent.trim().startsWith(post.title)) {
        const suffix = first.textContent.trim().slice(post.title.length).trim();
        const translation = suffix.match(/^[（(](.+)[)）]$/);
        if (!suffix || translation) first.remove();
        if (translation) {
            subtitle.textContent = translation[1];
            subtitle.hidden = false;
        }
    }
    detailBody.replaceChildren(body);
    if (post.locked) {
        const login = document.createElement('button');
        login.className = 'btn btn-primary';
        login.textContent = '登录后阅读';
        login.addEventListener('click', () => loginBtn.click());
        detailBody.append(login);
    }
    detailBody.querySelectorAll('pre > code').forEach(prepareCode);
    renderOutline();
}

function updateCommentCount(count) {
    document.getElementById('detailCount').textContent = count + ' 评论';
    document.getElementById('commentsCount').textContent = count;
}

function renderArticle(data) {
    const post = normalizePost(data);
    access = post.locked ? 'locked' : post.visibility;
    const url = new URL(blogUrl);
    url.searchParams.set('post', post.slug);
    document.title = post.title + ' · ' + blogTitle;
    updatePageMeta(url, access === 'public' ? post.summary : '', 'article');
    detailTitle.textContent = post.title;
    detailMeta.innerHTML = `
        ${post.category ? `<strong>${escapeHtml(post.category)}</strong>` : ''}
        <span>${escapeHtml(formatDate(post.publishedAt))}</span>`;
    document.getElementById('detailAuthor').textContent = formatAuthor(post);
    document.getElementById('detailViews').textContent = post.viewCount + ' 阅读';
    updateCommentCount(post.commentCount);
    if (data.coverUrl) {
        detailCover.classList.remove('compact-cover');
        detailCover.hidden = false;
        detailCover.src = data.coverUrl;
    }
    articleHeader.hidden = false;
    articleStatus.replaceChildren();
    renderBody(post, data.content);
    commentsPanel.hidden = false;
}

detailCover.addEventListener('load', () => {
    detailCover.classList.toggle('compact-cover', detailCover.naturalWidth < detailCover.naturalHeight * 1.42);
});
detailCover.addEventListener('error', () => { detailCover.hidden = true; });
document.getElementById('shareBtn').addEventListener('click', () => copyText(canonical.href, '文章链接已复制'));
document.getElementById('jumpToComments').addEventListener('click', () => {
    jumpToSection(document.getElementById('commentsTitle'));
});
commentLoginTip.addEventListener('click', () => loginBtn.click());

function renderRelatedTools(tools) {
    const grid = document.getElementById('relatedToolsGrid');
    grid.replaceChildren();
    for (const tool of tools) {
        const card = document.createElement('a');
        card.className = 'tool-link-card';
        card.href = `/tools/?tool=${encodeURIComponent(tool.slug)}`;
        card.innerHTML = `
            <div>
                <div class="tool-link-title">${escapeHtml(tool.title)}</div>
                <div class="tool-link-desc">${escapeHtml(tool.description || '查看工具详情')}</div>
            </div>
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>`;
        grid.append(card);
    }
    relatedSection.hidden = !grid.childElementCount;
}

async function loadRelatedTools(slug, requestId, related = []) {
    const tools = new Map(related.map(tool => [tool.slug, tool]));
    renderRelatedTools(tools.values());
    const data = await apiFetch('/tools?pageSize=100').catch(() => null);
    if (requestId !== articleRequest || !data?.list) return;
    for (const tool of data.list) {
        if (tool.relatedBlogs?.some(blog => blog.slug === slug) && !tools.has(tool.slug)) {
            tools.set(tool.slug, tool);
        }
    }
    if (tools.size !== related.length) renderRelatedTools(tools.values());
}

function resetArticle() {
    articleRequest++;
    commentRequest++;
    access = 'public';
    headings = [];
    outlineItems.replaceChildren();
    outline.parentElement.hidden = true;
    articleHeader.hidden = true;
    detailCover.hidden = true;
    detailCover.removeAttribute('src');
    detailBody.replaceChildren();
    relatedSection.hidden = true;
    commentsPanel.hidden = true;
    commentList.replaceChildren();
    commentContent.value = '';
    commentMsg.textContent = '';
    submitComment.disabled = false;
    document.title = blogTitle;
    updatePageMeta();
    toggleReaderSearch(false);
}

async function openPost(slug, updateUrl = true) {
    if (updateUrl) {
        listScroll = window.scrollY;
        const url = new URL(location.href);
        url.searchParams.set('post', slug);
        history.pushState(null, '', url);
    }
    resetArticle();
    const requestId = articleRequest;
    access = 'loading';
    activePostSlug = slug;
    root.classList.add('reading');
    results.hidden = true;
    detailPanel.hidden = false;
    articleStatus.innerHTML = '<span class="sr-only">正在读取文章</span><span class="article-loading"></span>';
    window.scrollTo(0, 0);
    if (updateUrl) backButton.focus({ preventScroll: true });
    try {
        const response = await fetch(`${API_BASE}/blog/detail/${encodeURIComponent(slug)}`, {
            credentials: 'include',
            headers: authHeaders()
        });
        const json = await readApiJson(response);
        if (requestId !== articleRequest) return;
        if (!response.ok || json.code !== 200 || !json.data) {
            access = [401, 403].includes(json.code) ? 'locked' : 'error';
            throw new Error(json.message || '读取失败');
        }
        renderArticle(json.data);
        loadComments(slug);
        loadRelatedTools(slug, requestId, json.data.relatedTools || []);
    } catch (error) {
        if (requestId !== articleRequest) return;
        console.warn(error);
        const message = access === 'locked' ? '当前账号没有阅读权限。' : '请稍后重试，或返回列表查看其他文章。';
        articleStatus.innerHTML = `<h1>文章读取失败</h1><p>${message}</p><button type="button" class="btn">重试</button>`;
        articleStatus.querySelector('button').addEventListener('click', () => openPost(slug, false));
    }
}

async function loadComments(slug) {
    const id = ++commentRequest;
    if (!commentList.childElementCount) commentList.innerHTML = '<p class="state">正在读取评论…</p>';
    try {
        const response = await fetch(`${API_BASE}/blog/comment/${encodeURIComponent(slug)}`, {
            headers: authHeaders()
        });
        const json = await readApiJson(response);
        if (!response.ok || json.code !== 200) {
            throw new Error(json.message || '评论读取失败');
        }
        if (id !== commentRequest) return;
        const comments = json.data || [];
        updateCommentCount(comments.length);
        if (!comments.length) {
            commentList.innerHTML = '<p class="state">还没有评论。</p>';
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
        if (id !== commentRequest) return;
        commentList.innerHTML = '<p class="state">评论暂时读取失败。</p><button type="button" class="btn">重试</button>';
        commentList.querySelector('button').addEventListener('click', () => {
            commentList.replaceChildren();
            loadComments(slug);
        });
    }
}

commentForm.addEventListener('submit', async event => {
    event.preventDefault();
    const content = commentContent.value.trim();
    if (!activePostSlug || submitComment.disabled || !currentUser) return;
    if (!content) {
        commentMsg.textContent = '请先填写评论';
        commentContent.focus();
        return;
    }
    const requestId = articleRequest;
    submitComment.disabled = true;
    commentMsg.textContent = '发表中…';
    try {
        const response = await fetch(`${API_BASE}/blog/comment/${encodeURIComponent(activePostSlug)}`, {
            method: 'POST',
            credentials: 'include',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ content })
        });
        const json = await readApiJson(response);
        if (requestId !== articleRequest) return;
        if (!response.ok || json.code !== 200) {
            throw new Error(json.message || '发表失败');
        }
        if (commentContent.value.trim() === content) commentContent.value = '';
        commentMsg.textContent = '已发表';
        showToast('评论发表成功！');
        await loadComments(activePostSlug);
    } catch (error) {
        if (requestId !== articleRequest) return;
        commentMsg.textContent = error.message || '发表失败，请重新登录后再试';
        showToast(commentMsg.textContent, true);
    } finally {
        if (requestId === articleRequest) submitComment.disabled = false;
    }
});

function toggleReaderSearch(open) {
    root.classList.toggle('reader-search-open', open);
    readerSearch.setAttribute('aria-expanded', String(open));
    if (open) searchInput.focus();
}

readerSearch.addEventListener('click', () => toggleReaderSearch(!root.classList.contains('reader-search-open')));
document.getElementById('blogBrowse').addEventListener('keydown', event => {
    if (event.key === 'Escape' && activePostSlug && !searchInput.value) {
        toggleReaderSearch(false);
        readerSearch.focus();
    }
});
document.addEventListener('blogsessionchange', () => {
    if (!currentUser) commentContent.value = '';
    if (!activePostSlug) return;
    const refresh = currentUser ? access === 'locked' : !['public', 'locked', 'error'].includes(access);
    if (refresh) openPost(activePostSlug, false);
});

function returnToList(updateUrl = true, restoreFocus = true) {
    if (updateUrl) {
        const url = new URL(location.href);
        url.searchParams.delete('post');
        history.pushState(null, '', url);
    }
    resetArticle();
    activePostSlug = '';
    root.classList.remove('reading');
    detailPanel.hidden = true;
    results.hidden = false;
    const fromCard = restoreFocus && previousLink?.isConnected;
    window.scrollTo(0, fromCard ? listScroll : 0);
    if (restoreFocus) (fromCard ? previousLink : searchInput).focus({ preventScroll: true });
}

articleList.addEventListener('click', event => {
    const link = event.target.closest('a[data-slug]');
    if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    clearTimeout(searchTimer);
    previousLink = link;
    openPost(link.dataset.slug);
});
backButton.addEventListener('click', () => returnToList());
window.addEventListener('popstate', () => {
    const slug = new URLSearchParams(location.search).get('post');
    if (slug === activePostSlug) return;
    if (slug) openPost(slug, false);
    else returnToList(false);
});
const initialSlug = new URLSearchParams(location.search).get('post');
if (initialSlug) blogSessionReady.then(() => {
    if (new URLSearchParams(location.search).get('post') === initialSlug && !activePostSlug) openPost(initialSlug, false);
});
