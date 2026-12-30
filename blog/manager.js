// ==========================================
// 博客管理面板与 EasyMDE 编辑器集成 (Blog Management & EasyMDE Integration)
// ==========================================
let currentBlogPage = 1;
let currentBlogStatus = '';
let currentBlogQuery = '';
let totalBlogPages = 1;
const BLOG_PAGE_SIZE = 15;
let easyMDEInstance = null;

function openBlogManager() {
    openModal(document.getElementById('blogManagerModal'));
    currentBlogPage = 1;
    currentBlogStatus = '';
    currentBlogQuery = '';
    document.getElementById('blogSearchInput').value = '';
    document.getElementById('blogStatusFilter').value = '';
    loadBlogList();
}

async function loadBlogList() {
    const tableBody = document.getElementById('blogManagerTableBody');
    tableBody.innerHTML = '<tr><td colspan="8">正在读取文章…</td></tr>';

    try {
        const query = new URLSearchParams({
            page: currentBlogPage,
            pageSize: BLOG_PAGE_SIZE
        });
        if (currentBlogStatus) query.set('status', currentBlogStatus);
        if (currentBlogQuery) query.set('q', currentBlogQuery);

        const data = await apiFetch(`/blog/admin/list?${query.toString()}`);

        tableBody.innerHTML = '';
        if (!data.list || data.list.length === 0) {
            tableBody.innerHTML = '<tr><td colspan="8">没有找到文章</td></tr>';
            document.getElementById('blogPaginationRow').style.display = 'none';
            return;
        }

        data.list.forEach(post => {
            const tr = document.createElement('tr');

            // Cover column
            const coverUrl = post.coverUrl || '../123/emoji_1.webp';
            const coverTd = `<td><img src="${escapeHtml(coverUrl)}" class="blog-post-cover-thumb" alt=""></td>`;

            // Title & Slug
            const titleTd = `<td>
                <div>${escapeHtml(post.title)}</div>
                <div>${escapeHtml(post.slug)}</div>
            </td>`;

            // Category
            const categoryTd = `<td><span class="badge">${escapeHtml(post.category || '未分类')}</span></td>`;

            // Visibility
            let visBadge = '';
            if (post.visibility === 'public') {
                visBadge = '<span class="badge visibility-public">公开</span>';
            } else if (post.visibility === 'logged_in') {
                visBadge = '<span class="badge visibility-login">仅登录</span>';
            } else {
                visBadge = '<span class="badge visibility-role">仅自己</span>';
            }
            const visibilityTd = `<td>${visBadge}</td>`;

            // Status
            let statusBadge = '';
            if (post.status === 'published') {
                statusBadge = '<span class="badge">已发布</span>';
            } else {
                statusBadge = '<span class="badge">草稿</span>';
            }
            const statusTd = `<td>${statusBadge}</td>`;

            // Author
            const authorName = post.authorNickname || post.authorEmail?.split('@')[0] || post.createdBy || '未知';
            const authorTd = `<td>
                <div>${escapeHtml(authorName)}</div>
                <div>${escapeHtml(post.authorEmail || '')}</div>
            </td>`;

            // Date
            const pubDate = post.publishedAt || post.createdAt;
            const dateStr = pubDate ? new Date(pubDate).toLocaleDateString() : '-';
            const dateTd = `<td>${dateStr}</td>`;

            // Actions
            const actionsTd = `<td>
                <button type="button" class="edit-post">编辑</button>
                <button type="button" class="delete-post">删除</button>
            </td>`;
            tr.innerHTML = coverTd + titleTd + categoryTd + visibilityTd + statusTd + authorTd + dateTd + actionsTd;
            tr.querySelector('.edit-post').addEventListener('click', () => editBlogPost(post.slug));
            tr.querySelector('.delete-post').addEventListener('click', () => deleteBlogPost(post.slug, post.title));
            tableBody.appendChild(tr);
        });

        totalBlogPages = Math.ceil(data.total / BLOG_PAGE_SIZE) || 1;
        document.getElementById('blogPageIndicator').textContent = `第 ${currentBlogPage} / ${totalBlogPages} 页`;
        document.getElementById('prevBlogPageBtn').disabled = currentBlogPage === 1;
        document.getElementById('nextBlogPageBtn').disabled = currentBlogPage === totalBlogPages;
        document.getElementById('blogPaginationRow').style.display = totalBlogPages > 1 ? 'flex' : 'none';

    } catch (err) {
        tableBody.innerHTML = `<tr><td colspan="8">加载失败，${escapeHtml(err.message)}</td></tr>`;
        document.getElementById('blogPaginationRow').style.display = 'none';
    }
}

async function editBlogPost(slug) {
    try {
        const post = await apiFetch(`/blog/post/${encodeURIComponent(slug)}`);

        document.getElementById('blogFormId').value = post.postId || post.id || '';
        document.getElementById('blogFormTitle').value = post.title || '';
        document.getElementById('blogFormSlug').value = post.slug || '';
        document.getElementById('blogFormCategory').value = post.category || '';
        document.getElementById('blogFormDescription').value = post.summary || '';
        document.getElementById('blogFormVisibility').value = post.visibility || 'public';
        document.getElementById('blogFormStatus').value = post.status || 'draft';
        document.getElementById('blogFormTags').value = (post.tags || []).join(', ');
        document.getElementById('blogFormCoverUrl').value = post.coverKey || '';
        document.getElementById('blogCoverUploadIndicator').textContent = '';

        document.getElementById('blogEditorTitle').textContent = '编辑文章';

        initEasyMDE(post.content || '');
        openModal(document.getElementById('blogEditorModal'));
    } catch (err) {
        alert('获取文章详情失败: ' + err.message);
    }
};

async function deleteBlogPost(slug, title) {
    if (!confirm(`确定要永久删除文章【${title}】吗？此操作无法恢复，且会同步删除其在 R2 的正文与封面文件。`)) return;

    try {
        await apiFetch(`/blog/post/${encodeURIComponent(slug)}`, { method: 'DELETE' });
        showToast('删除文章成功！');
        loadBlogList();
        loadPosts(true);
    } catch (err) {
        alert('删除文章失败: ' + err.message);
    }
};

function extractBvid(urlOrId) {
    if (!urlOrId) return null;
    const match = urlOrId.match(/(BV[a-zA-Z0-9]{10})/i);
    return match ? match[1] : null;
}

function makeBilibiliIframe(bvid) {
    return `<iframe src="https://player.bilibili.com/player.html?bvid=${bvid}" scrolling="no" border="0" frameborder="no" framespacing="0" allowfullscreen="true"></iframe>`;
}

function insertBilibiliVideo(editor) {
    const urlOrId = prompt("请输入 B 站视频链接或 BV 号：\n例如：https://www.bilibili.com/video/BV1GPGR6GEa6");
    if (!urlOrId) return;
    const bvid = extractBvid(urlOrId);
    if (!bvid) {
        alert("未识别到有效的 B 站 BV 号，请检查输入的链接！");
        return;
    }
    const iframe = makeBilibiliIframe(bvid);
    const cm = editor.codemirror;
    const doc = cm.getDoc();
    const cursor = doc.getCursor();
    doc.replaceRange(iframe, cursor);
}

function initEasyMDE(initialValue = '') {
    if (easyMDEInstance) {
        easyMDEInstance.value(initialValue);
        setTimeout(() => {
            easyMDEInstance.codemirror.refresh();
        }, 100);
        return;
    }

    easyMDEInstance = new EasyMDE({
        element: document.getElementById('blogEditorTextarea'),
        initialValue: initialValue,
        autoDownloadFontAwesome: true,
        spellChecker: false,
        autosave: {
            enabled: true,
            uniqueId: "CrazyChaosAppleBlogEditor",
            delay: 10000,
        },
        renderingConfig: {
            codeSyntaxHighlighting: true
        },
        syncSideBySidePreviewScroll: false,
        toolbar: [
            { name: "bold", action: EasyMDE.toggleBold, className: "fa fa-bold", title: "加粗 (Ctrl-B)" },
            { name: "italic", action: EasyMDE.toggleItalic, className: "fa fa-italic", title: "斜体 (Ctrl-I)" },
            { name: "heading", action: EasyMDE.toggleHeadingSmaller, className: "fa fa-header", title: "标题 (Ctrl-H)" },
            "|",
            { name: "quote", action: EasyMDE.toggleBlockquote, className: "fa fa-quote-left", title: "引用 (Ctrl-')" },
            { name: "unordered-list", action: EasyMDE.toggleUnorderedList, className: "fa fa-list-ul", title: "无序列表 (Ctrl-L)" },
            { name: "ordered-list", action: EasyMDE.toggleOrderedList, className: "fa fa-list-ol", title: "有序列表 (Ctrl-Alt-L)" },
            "|",
            { name: "link", action: EasyMDE.drawLink, className: "fa fa-link", title: "插入链接 (Ctrl-K)" },
            { name: "image", action: EasyMDE.drawImage, className: "fa fa-picture-o", title: "插入图片 (Ctrl-Alt-I)" },
            { name: "table", action: EasyMDE.drawTable, className: "fa fa-table", title: "插入表格" },
            { name: "bilibili", action: insertBilibiliVideo, className: "fa fa-play-circle", title: "插入B站视频" },
            "|",
            { name: "preview", action: EasyMDE.togglePreview, className: "fa fa-eye no-disable", title: "预览 (Ctrl-P)" },
            { name: "side-by-side", action: EasyMDE.toggleSideBySide, className: "fa fa-columns no-disable no-mobile", title: "分栏预览 (F9)" },
            { name: "fullscreen", action: EasyMDE.toggleFullScreen, className: "fa fa-arrows-alt no-disable no-mobile", title: "全屏 (F11)" },
            "|",
            { name: "guide", action: () => window.open("https://www.markdownguide.org/basic-syntax/", "_blank"), className: "fa fa-question-circle", title: "Markdown 使用指南" }
        ]
    });

    easyMDEInstance.codemirror.on('paste', (cm, e) => {
        const text = e.clipboardData?.getData('text/plain');
        if (text) {
            const bvid = extractBvid(text);
            if (bvid && (text.includes('bilibili.com') || text.startsWith('BV'))) {
                e.preventDefault();
                const iframe = makeBilibiliIframe(bvid);
                const doc = cm.getDoc();
                const cursor = doc.getCursor();
                doc.replaceRange(iframe, cursor);
            }
        }
    });

    setTimeout(() => {
        easyMDEInstance.codemirror.refresh();
    }, 150);
}

function fileToBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = () => {
            const base64 = reader.result.split(',')[1];
            resolve(base64);
        };
        reader.onerror = (error) => reject(error);
    });
}

async function uploadBlogCover(file, indicatorElement, progressBarElement, progressContainerElement) {
    indicatorElement.textContent = '准备上传...';
    if (progressContainerElement) {
        progressContainerElement.style.display = 'block';
    }
    if (progressBarElement) {
        progressBarElement.style.width = '0%';
    }
    try {
        const content = await fileToBase64(file);
        const payload = JSON.stringify({
            content: content,
            filename: file.name,
            contentType: file.type
        });

        return new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('POST', `${API_BASE}/blog/upload`, true);

            const headers = authHeaders({
                'Content-Type': 'application/json'
            });
            for (const [key, val] of Object.entries(headers)) {
                xhr.setRequestHeader(key, val);
            }

            xhr.withCredentials = true;

            xhr.upload.onprogress = (e) => {
                if (e.lengthComputable) {
                    const percent = Math.round((e.loaded / e.total) * 100);
                    if (progressBarElement) {
                        progressBarElement.style.width = `${percent}%`;
                    }
                    indicatorElement.textContent = `正在上传 ${percent}%...`;
                }
            };

            xhr.onload = () => {
                if (xhr.status >= 200 && xhr.status < 300) {
                    try {
                        const response = JSON.parse(xhr.responseText);
                        if (response.code === 200 && response.data) {
                            indicatorElement.textContent = '上传成功 ✓';
                            if (progressBarElement) {
                                progressBarElement.style.width = '100%';
                            }
                            setTimeout(() => {
                                if (progressContainerElement) {
                                    progressContainerElement.style.display = 'none';
                                }
                            }, 2000);
                            resolve(response.data.key);
                        } else {
                            throw new Error(response.message || '请求失败');
                        }
                    } catch (err) {
                        indicatorElement.textContent = '上传失败 ✕';
                        if (progressContainerElement) progressContainerElement.style.display = 'none';
                        alert('图片上传失败: ' + err.message);
                        reject(err);
                    }
                } else {
                    indicatorElement.textContent = '上传失败 ✕';
                    if (progressContainerElement) progressContainerElement.style.display = 'none';
                    alert('图片上传失败: 状态码 ' + xhr.status);
                    reject(new Error('上传失败'));
                }
            };

            xhr.onerror = (err) => {
                indicatorElement.textContent = '上传失败 ✕';
                if (progressContainerElement) progressContainerElement.style.display = 'none';
                alert('网络上传错误');
                reject(err);
            };

            xhr.send(payload);
        });
    } catch (err) {
        indicatorElement.textContent = '上传失败 ✕';
        if (progressContainerElement) progressContainerElement.style.display = 'none';
        alert('读取图片失败: ' + err.message);
        throw err;
    }
}

// 博客事件监听器绑定 (Event Listeners Binding)
document.getElementById('manageBlogBtn').addEventListener('click', openBlogManager);

function createBlogPost() {
    document.getElementById('blogForm').reset();
    document.getElementById('blogFormId').value = '';
    document.getElementById('blogFormStatus').value = 'draft';
    document.getElementById('blogFormVisibility').value = 'public';
    document.getElementById('blogCoverUploadIndicator').textContent = '';
    document.getElementById('blogEditorTitle').textContent = '撰写新文章';

    initEasyMDE('');
    openModal(document.getElementById('blogEditorModal'));
}
document.getElementById('publishBlogBtn').addEventListener('click', createBlogPost);

document.getElementById('closeBlogManagerBtn').addEventListener('click', () => {
    closeModal(document.getElementById('blogManagerModal'));
});
document.getElementById('closeBlogEditorBtn').addEventListener('click', () => {
    closeModal(document.getElementById('blogEditorModal'));
});
document.getElementById('cancelBlogEditorBtn').addEventListener('click', () => {
    closeModal(document.getElementById('blogEditorModal'));
});

document.getElementById('createPostBtn').addEventListener('click', createBlogPost);

document.getElementById('uploadBlogCoverBtn').addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = async () => {
        if (input.files && input.files[0]) {
            const key = await uploadBlogCover(
                input.files[0],
                document.getElementById('blogCoverUploadIndicator'),
                document.getElementById('blogCoverProgressBar'),
                document.getElementById('blogCoverProgressContainer')
            );
            document.getElementById('blogFormCoverUrl').value = key;
        }
    };
    input.click();
});

document.getElementById('blogSearchBtn').addEventListener('click', () => {
    currentBlogQuery = document.getElementById('blogSearchInput').value.trim();
    currentBlogStatus = document.getElementById('blogStatusFilter').value;
    currentBlogPage = 1;
    loadBlogList();
});
document.getElementById('blogSearchInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        currentBlogQuery = document.getElementById('blogSearchInput').value.trim();
        currentBlogStatus = document.getElementById('blogStatusFilter').value;
        currentBlogPage = 1;
        loadBlogList();
    }
});

document.getElementById('prevBlogPageBtn').addEventListener('click', () => {
    if (currentBlogPage > 1) {
        currentBlogPage -= 1;
        loadBlogList();
    }
});
document.getElementById('nextBlogPageBtn').addEventListener('click', () => {
    if (currentBlogPage < totalBlogPages) {
        currentBlogPage += 1;
        loadBlogList();
    }
});

document.getElementById('blogForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('blogFormId').value;

    const content = easyMDEInstance ? easyMDEInstance.value() : '';
    if (!content.trim()) {
        alert('文章正文不能为空！');
        return;
    }

    const payload = {
        title: document.getElementById('blogFormTitle').value.trim(),
        slug: document.getElementById('blogFormSlug').value.trim(),
        summary: document.getElementById('blogFormDescription').value.trim(),
        category: document.getElementById('blogFormCategory').value.trim(),
        tags: document.getElementById('blogFormTags').value.split(',').map(t => t.trim()).filter(Boolean),
        visibility: document.getElementById('blogFormVisibility').value,
        status: document.getElementById('blogFormStatus').value,
        coverKey: document.getElementById('blogFormCoverUrl').value.trim(),
        content: content
    };
    if (id) {
        payload.id = id;
    }

    try {
        await apiFetch('/blog/post', {
            method: 'POST',
            body: JSON.stringify(payload)
        });

        if (easyMDEInstance) {
            easyMDEInstance.clearAutosavedValue();
        }

        closeModal(document.getElementById('blogEditorModal'));
        showToast('文章保存成功！');

        // If we are currently viewing the management table, reload it
        const managerModal = document.getElementById('blogManagerModal');
        if (managerModal.open) {
            loadBlogList();
        }

        // Reload posts listing in the background
        loadPosts(true);
    } catch (err) {
        alert('保存文章失败: ' + err.message);
    }
});
