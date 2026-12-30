// 模态框节点
const toolModal = document.getElementById('toolModal');
const addToolBtn = document.getElementById('addToolBtn');
const closeToolModal = document.getElementById('closeToolModal');
const cancelToolModal = document.getElementById('cancelToolModal');
const toolForm = document.getElementById('toolForm');

const metaModal = document.getElementById('metaModal');
const manageMetaBtn = document.getElementById('manageMetaBtn');
const closeMetaModal = document.getElementById('closeMetaModal');
const categoryForm = document.getElementById('categoryForm');
const tagForm = document.getElementById('tagForm');
const adminCategoryList = document.getElementById('adminCategoryList');
const adminTagList = document.getElementById('adminTagList');

// 上传按纽和事件
const uploadCoverBtn = document.getElementById('uploadCoverBtn');
const uploadFileBtn = document.getElementById('uploadFileBtn');
const coverUploadIndicator = document.getElementById('coverUploadIndicator');
const fileUploadIndicator = document.getElementById('fileUploadIndicator');

const metaTabs = metaModal.querySelectorAll('.meta-switch button');
metaTabs.forEach(tab => {
    tab.addEventListener('click', () => {
        metaTabs.forEach(item => {
            item.setAttribute('aria-pressed', item === tab);
            document.getElementById(item.getAttribute('aria-controls')).hidden = item !== tab;
        });
    });
});

function renderAdminMetaList(categories, tags) {
    document.getElementById('categoryCount').textContent = categories.length;
    document.getElementById('tagCount').textContent = tags.length;
    const select = document.getElementById('formCategory');
    const previous = select.value;
    select.replaceChildren(new Option('请选择分类', ''));
    categories.forEach(cat => select.add(new Option(cat.name, cat.id)));
    if (previous && categories.some(cat => String(cat.id) === previous)) select.value = previous;

    function rows(parent, entries, remove) {
        parent.replaceChildren();
        if (!entries.length) {
            const empty = document.createElement('p');
            empty.textContent = parent === adminCategoryList ? '暂无分类' : '暂无标签';
            parent.append(empty);
        }
        for (const item of entries) {
            const row = document.createElement('div');
            const name = document.createElement('span');
            const button = document.createElement('button');
            name.textContent = [item.icon, item.name].filter(Boolean).join(' ');
            button.type = 'button';
            button.textContent = '删除';
            button.setAttribute('aria-label', '删除' + item.name);
            button.addEventListener('click', () => remove(item.id));
            row.append(name);
            if (parent === adminCategoryList && item.sort_order != null) {
                const weight = document.createElement('span');
                weight.textContent = '权重 ' + item.sort_order;
                row.append(weight);
            }
            row.append(button);
            parent.append(row);
        }
    }
    rows(adminCategoryList, categories, deleteCategory);
    rows(adminTagList, tags, deleteTag);
}

function fileToBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = () => resolve(reader.result);
        reader.onerror = error => reject(error);
    });
}

async function uploadR2File(file, indicatorElement, progressBarElement, progressContainerElement) {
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
            xhr.open('POST', `${API_BASE}/admin/tools/upload`, true);

            // Add auth headers
            const headers = authHeaders({
                'Content-Type': 'application/json'
            });
            for (const [key, val] of Object.entries(headers)) {
                xhr.setRequestHeader(key, val);
            }

            // Credentials
            xhr.withCredentials = true;

            // Track upload progress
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
                        alert('文件上传失败: ' + err.message);
                        reject(err);
                    }
                } else {
                    indicatorElement.textContent = '上传失败 ✕';
                    if (progressContainerElement) progressContainerElement.style.display = 'none';
                    alert('文件上传失败: 状态码 ' + xhr.status);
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
        alert('读取文件失败: ' + err.message);
        throw err;
    }
}

// 封面上传触发
uploadCoverBtn.addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = async () => {
        if (input.files && input.files[0]) {
            const key = await uploadR2File(
                input.files[0],
                coverUploadIndicator,
                document.getElementById('coverProgressBar'),
                document.getElementById('coverProgressContainer')
            ).catch(() => null);
            if (!key) return;
            document.getElementById('formCoverUrl').value = key;
        }
    };
    input.click();
});

// 资源文件上传触发
uploadFileBtn.addEventListener('click', () => {
    const input = document.createElement('input');
    input.type = 'file';

    // 根据类型选择接收文件后缀
    const type = document.getElementById('formType').value;
    if (type === 'html') {
        input.accept = 'text/html';
    } else if (type === 'software') {
        input.accept = '.zip,.exe,.dmg,.apk,.appimage';
    }

    input.onchange = async () => {
        if (input.files && input.files[0]) {
            const key = await uploadR2File(
                input.files[0],
                fileUploadIndicator,
                document.getElementById('fileProgressBar'),
                document.getElementById('fileProgressContainer')
            ).catch(() => null);
            if (!key) return;
            document.getElementById('formDownloadUrl').value = key;
        }
    };
    input.click();
});

// 表单交互：改变类型时切换文案提示
document.getElementById('formType').addEventListener('change', (e) => {
    const val = e.target.value;
    const label = document.getElementById('downloadUrlLabel');
    const input = document.getElementById('formDownloadUrl');

    if (val === 'html') {
        label.textContent = '网页 HTML 文件 *';
        input.placeholder = '请上传 .html 网页资源';
    } else if (val === 'link') {
        label.textContent = '外部跳转 URL *';
        input.placeholder = '输入第三方网页链接，例如：https://github.com/Crazy-chaos/...';
    } else if (val === 'software') {
        label.textContent = '客户端安装包 *';
        input.placeholder = '输入下载链接或上传安装包';
    } else {
        label.textContent = '通用资源文件 *';
        input.placeholder = '输入下载链接或上传资源包';
    }
});

// 资源表单提交
toolForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('formId').value;

    const payload = {
        title: document.getElementById('formTitle').value,
        slug: document.getElementById('formSlug').value,
        type: document.getElementById('formType').value,
        description: document.getElementById('formDescription').value,
        categoryId: document.getElementById('formCategory').value || null,
        tags: document.getElementById('formTags').value.split(',').map(t => t.trim()).filter(Boolean),
        visibility: document.getElementById('formVisibility').value,
        requiredRole: document.getElementById('formRequiredRole').value,
        version: document.getElementById('formVersion').value,
        status: document.getElementById('formStatus').value,
        changelog: document.getElementById('formChangelog').value,
        coverUrl: document.getElementById('formCoverUrl').value,
        downloadUrl: document.getElementById('formDownloadUrl').value,
        blog_ids: document.getElementById('formBlogLinks').value.split(',').map(b => b.trim()).filter(Boolean),
        isPinned: document.getElementById('formIsPinned').checked,
        isFeatured: document.getElementById('formIsFeatured').checked
    };

    const method = id ? 'PUT' : 'POST';
    const path = id ? `/admin/tools/${id}` : '/admin/tools';

    try {
        const result = await apiFetch(path, {
            method: method,
            body: JSON.stringify(payload)
        });
        closeModal(toolModal);
        showToast('保存成功');
        loadMeta();
        if (method === 'PUT') {
            navigateToTool(result?.slug || payload.slug, true);
        } else {
            returnToList(true);
        }
    } catch (err) {
        alert('保存失败: ' + err.message);
    }
});

// 删除资源
deleteToolBtn.addEventListener('click', async () => {
    if (!activeTool) return;
    if (!confirm(`确定要永久删除资源【${activeTool.title}】吗？此操作无法恢复，且会同步删除其在 R2 的存储文件。`)) return;

    try {
        await apiFetch(`/admin/tools/${activeTool.id}`, { method: 'DELETE' });
        showToast('删除成功');
        returnToList(true);
    } catch (err) {
        alert('删除失败: ' + err.message);
    }
});

// 按钮及弹窗开闭控制
addToolBtn.addEventListener('click', () => {
    toolForm.reset();
    document.getElementById('formType').dispatchEvent(new Event('change'));
    document.getElementById('formId').value = '';
    document.getElementById('toolModalTitle').textContent = '添加新资源';
    document.getElementById('formStatus').value = 'draft'; // 默认状态为草稿
    coverUploadIndicator.textContent = '';
    fileUploadIndicator.textContent = '';
    openModal(toolModal);
});

editToolBtn.addEventListener('click', () => {
    if (!activeTool) return;
    document.getElementById('formId').value = activeTool.id;
    document.getElementById('toolModalTitle').textContent = '编辑资源';
    document.getElementById('formTitle').value = activeTool.title;
    document.getElementById('formSlug').value = activeTool.slug;
    document.getElementById('formType').value = activeTool.type;
    document.getElementById('formDescription').value = activeTool.description || '';
    document.getElementById('formCategory').value = activeTool.categoryId || '';
    document.getElementById('formTags').value = (activeTool.tags || []).join(', ');
    document.getElementById('formVisibility').value = activeTool.visibility;
    document.getElementById('formRequiredRole').value = activeTool.requiredRole || '';
    document.getElementById('formVersion').value = activeTool.version || '';
    document.getElementById('formStatus').value = activeTool.status;
    document.getElementById('formChangelog').value = activeTool.changelog || '';
    document.getElementById('formCoverUrl').value = activeTool.coverKey || '';
    document.getElementById('formDownloadUrl').value = activeTool.downloadKey || activeTool.contentKey || '';
    document.getElementById('formBlogLinks').value = (activeTool.relatedBlogs || []).map(b => b.slug).join(', ');
    document.getElementById('formIsPinned').checked = activeTool.isPinned;
    document.getElementById('formIsFeatured').checked = activeTool.isFeatured;
    coverUploadIndicator.textContent = '';
    fileUploadIndicator.textContent = '';

    // 触发一次 type change 文案更新
    const event = new Event('change');
    document.getElementById('formType').dispatchEvent(event);

    openModal(toolModal);
});

closeToolModal.addEventListener('click', () => closeModal(toolModal));
cancelToolModal.addEventListener('click', () => closeModal(toolModal));
// 移除点击背景自动关闭，防止误触导致输入内容丢失

manageMetaBtn.addEventListener('click', () => {
    openModal(metaModal);
});
closeMetaModal.addEventListener('click', () => closeModal(metaModal));
metaModal.addEventListener('click', (e) => { if (e.target === metaModal) closeModal(metaModal); });

// 分类和标签管理方法
categoryForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
        await apiFetch('/admin/categories', {
            method: 'POST',
            body: JSON.stringify({
                name: document.getElementById('catName').value,
                icon: document.getElementById('catIcon').value,
                sort_order: Number(document.getElementById('catSort').value)
            })
        });
        document.getElementById('catName').value = '';
        document.getElementById('catIcon').value = '';
        loadMeta();
    } catch (err) {
        alert('添加分类失败: ' + err.message);
    }
});

async function deleteCategory(id) {
    if (!confirm('确定删除该分类吗？如果是，该分类将不能关联到资源。')) return;
    try {
        await apiFetch(`/admin/categories/${id}`, { method: 'DELETE' });
        loadMeta();
    } catch (err) {
        alert('删除失败: ' + err.message);
    }
}

tagForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
        await apiFetch('/admin/tags', {
            method: 'POST',
            body: JSON.stringify({
                name: document.getElementById('addTagName').value
            })
        });
        document.getElementById('addTagName').value = '';
        loadMeta();
    } catch (err) {
        alert('添加标签失败: ' + err.message);
    }
});

async function deleteTag(id) {
    if (!confirm('确定删除该标签吗？')) return;
    try {
        await apiFetch(`/admin/tags/${id}`, { method: 'DELETE' });
        loadMeta();
    } catch (err) {
        alert('删除失败: ' + err.message);
    }
}
