const hamburgerBtn = document.getElementById('hamburgerBtn');
const sidebar = document.getElementById('sidebar');
const desktop = matchMedia('(min-width: 58rem)');

function setMenu(open) {
    sidebar.classList.toggle('open', open);
    hamburgerBtn.setAttribute('aria-expanded', String(open));
}
hamburgerBtn.addEventListener('click', () => {
    const open = !sidebar.classList.contains('open');
    setMenu(open);
    if (open) sidebar.querySelector('a').focus();
});
desktop.addEventListener('change', () => setMenu(false));
document.addEventListener('click', event => {
    if (!hamburgerBtn.contains(event.target)) setMenu(false);
});
document.addEventListener('focusin', event => {
    if (!sidebar.contains(event.target) && event.target !== hamburgerBtn) setMenu(false);
});
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && sidebar.classList.contains('open')) {
        setMenu(false);
        hamburgerBtn.focus();
    }
});

applyTheme();
const themeButton = document.getElementById('themeToggleBtn');
const themeMenu = document.getElementById('appearanceMenu');

function setThemeMenu(open) {
    themeButton.setAttribute('aria-expanded', String(open));
    themeMenu.hidden = !open;
    if (open) {
        setMenu(false);
        themeMenu.querySelector('[aria-pressed="true"]').focus();
    }
}
themeButton.addEventListener('click', () => setThemeMenu(themeMenu.hidden));
function closeOutsideTheme(event) {
    if (!themeButton.parentElement.contains(event.target)) setThemeMenu(false);
}
document.addEventListener('focusin', closeOutsideTheme);
document.addEventListener('click', closeOutsideTheme);
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !themeMenu.hidden) {
        setThemeMenu(false);
        themeButton.focus();
    }
});
document.querySelectorAll('[data-appearance]').forEach(button => {
    button.addEventListener('click', () => {
        const choice = button.dataset.appearance;
        if (choice === 'auto') localStorage.removeItem(appearanceKey);
        else localStorage.setItem(appearanceKey, choice);
        applyTheme();
        setThemeMenu(false);
        themeButton.focus();
    });
});

// ==========================================
// 1. 统一的身份验证与个人设置逻辑
// ==========================================
const API_BASE = 'https://mail.crazychaos.top/api';
const MAIL_URL = 'https://mail.crazychaos.top';
const mailNavLink = document.getElementById('mailNavLink');
const loginBtn = document.getElementById('loginBtn');
const quickLogoutBtn = document.getElementById('quickLogoutBtn');
const userPill = document.getElementById('userPill');
const userNickname = document.getElementById('userNickname');
const userEmail = document.getElementById('userEmail');
const loginModal = document.getElementById('loginModal');
const profileModal = document.getElementById('profileModal');
const loginForm = document.getElementById('loginForm');
const profileForm = document.getElementById('profileForm');
const loginMsg = document.getElementById('loginMsg');
const loginStatus = document.getElementById('loginStatus');
const profileMsg = document.getElementById('profileMsg');
const nicknameInput = document.getElementById('nicknameInput');
const DEFAULT_LOGIN_DOMAIN = '@crazychaos.top';

if (mailNavLink) {
    mailNavLink.addEventListener('click', (event) => {
        event.preventDefault();
        setMenu(false);
        window.location.assign(MAIL_URL);
    });
}

let currentUser = null;

function openModal(modal) {
    if (!modal.open) modal.showModal();
}

function closeModal(modal) {
    modal.close();
}

function setLoginStatus(status) {
    loginStatus.className = 'auth-status-strip';
    if (status) {
        requestAnimationFrame(() => {
            loginStatus.classList.add('active', status);
        });
    }
}

function getDisplayName(user) {
    if (!user) return '未登录';
    const fallback = user.email ? user.email.split('@')[0] : 'Taffy Fan';
    return user.nickname || user.name || fallback;
}

function setMessage(target, message, isError = false) {
    target.textContent = message;
    target.classList.toggle('error', isError);
}

function showToast(message, isError = false) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `toast-item ${isError ? 'error' : ''}`;
    toast.textContent = message;
    container.appendChild(toast);
    requestAnimationFrame(() => {
        toast.classList.add('show');
    });
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => {
            toast.remove();
        }, 300);
    }, 3000);
}

function authHeaders(extra = {}) {
    const token = localStorage.getItem('token');
    return {
        ...(token ? { Authorization: token } : {}),
        ...extra
    };
}

async function apiFetch(path, options = {}) {
    const response = await fetch(`${API_BASE}${path}`, {
        credentials: 'include',
        ...options,
        headers: {
            ...authHeaders({
                'Content-Type': 'application/json',
                ...(options.headers || {})
            })
        }
    });
    const data = await response.json().catch(() => ({ code: response.status, message: '请求失败' }));
    if (!response.ok || data.code !== 200) {
        const apiCode = Number(data.code);
        const error = new Error(data.message || '请求失败');
        error.status = !response.ok ? response.status : (apiCode >= 400 ? apiCode : response.status);
        error.code = data.code;
        throw error;
    }
    return data.data;
}

const LOGIN_REQUIRED_MESSAGE = '\u8bf7\u5148\u767b\u5f55\u540e\u518d\u8bbf\u95ee\u8be5\u5c0f\u5de5\u5177';
const PERMISSION_DENIED_MESSAGE = '\u6743\u9650\u4e0d\u8db3\uff0c\u65e0\u6cd5\u8bbf\u95ee\u8be5\u8d44\u6e90';
const LOGIN_TRIGGER_SELECTOR = [
    '[data-action="login"]',
    '[data-login]',
    '.login-btn',
    '.tool-login-btn',
    '.requires-login',
    '.locked-tool'
].join(',');

function openLoginFromTools(message = '') {
    setMessage(loginMsg, message || '');
    setLoginStatus('');
    openModal(loginModal);
    setTimeout(initTurnstileWidget, 320);
}

window.openLoginFromTools = openLoginFromTools;
window.showLoginModal = openLoginFromTools;
window.openLoginModal = openLoginFromTools;
window.openAuthModal = openLoginFromTools;

function getAuthErrorStatus(error) {
    const candidates = [error?.status, error?.code].map(Number);
    return candidates.find(status => status === 401 || status === 403) || 0;
}

function isProtectedTool(tool) {
    return tool && tool.visibility && tool.visibility !== 'public';
}

function markProtectedToolElement(element, tool) {
    if (!element || !tool) return element;
    element.classList.remove('requires-login', 'locked-tool');
    delete element.dataset.toolVisibility;
    element.dataset.toolVisibility = tool.visibility || 'public';
    if (isProtectedTool(tool)) {
        element.classList.add('requires-login');
        if (!currentUser) {
            element.classList.add('locked-tool');
        }
    }
    return element;
}

function handleProtectedToolError(error) {
    const status = getAuthErrorStatus(error);
    if (status === 401) {
        localStorage.removeItem('token');
        renderUser(null);
        // Never restore results from an expired session when leaving a detail page.
        cardsGrid.replaceChildren();
    }
    if (status === 401 || (status === 403 && !currentUser)) {
        openLoginFromTools(LOGIN_REQUIRED_MESSAGE);
        showToast(LOGIN_REQUIRED_MESSAGE, true);
        return true;
    }
    if (status === 403) {
        showToast(PERMISSION_DENIED_MESSAGE, true);
        return true;
    }
    return false;
}

document.addEventListener('click', (event) => {
    const clickTarget = event.target instanceof Element ? event.target : event.target?.parentElement;
    if (!clickTarget) return;

    const trigger = clickTarget.closest(LOGIN_TRIGGER_SELECTOR);
    if (!trigger || trigger.closest('#loginModal, #profileModal')) return;

    const toolCard = trigger.closest('[data-tool-visibility]');
    const protectedToolClick = toolCard && toolCard.dataset.toolVisibility !== 'public';
    const explicitLoginClick = trigger.matches('[data-action="login"], [data-login], .login-btn, .tool-login-btn');
    const protectedActionClick = trigger.matches('.requires-login, .locked-tool') || protectedToolClick;

    if (!explicitLoginClick && (!protectedActionClick || currentUser)) return;

    event.preventDefault();
    event.stopPropagation();
    openLoginFromTools(protectedActionClick && !currentUser ? LOGIN_REQUIRED_MESSAGE : '');
}, true);

function normalizeLoginEmail(email, domain = DEFAULT_LOGIN_DOMAIN) {
    const value = String(email || '').trim();
    if (!value) return '';
    return value.includes('@') ? value : `${value}${domain || DEFAULT_LOGIN_DOMAIN}`;
}

let turnstileWidgetId = null;
let turnstileWidgetSize = null;
let turnstileTheme;
let websiteConfigPromise = null;

async function loadWebsiteConfig() {
    if (!websiteConfigPromise) {
        websiteConfigPromise = apiFetch('/setting/websiteConfig')
            .then(config => {
                window.turnstileSiteKey = config.siteKey;
                if (config.profileData && window.renderProfile) {
                    window.renderProfile(config.profileData);
                }
                return config;
            })
            .catch(error => {
                websiteConfigPromise = null;
                throw error;
            });
    }
    return websiteConfigPromise;
}

function waitForTurnstile(retries = 30) {
    if (window.turnstile && typeof window.turnstile.render === 'function') {
        return Promise.resolve(window.turnstile);
    }
    if (retries <= 0) {
        return Promise.reject(new Error('Turnstile script is not ready'));
    }
    return new Promise((resolve, reject) => {
        setTimeout(() => {
            waitForTurnstile(retries - 1).then(resolve, reject);
        }, 100);
    });
}

function setTurnstileToken(token = '') {
    const tokenInput = document.getElementById('turnstileTokenInput');
    if (tokenInput) {
        tokenInput.value = token;
    }
}

function getTurnstileSize() {
    return window.matchMedia('(max-width: 380px)').matches ? 'compact' : 'flexible';
}

async function initTurnstileWidget() {
    try {
        const config = await loadWebsiteConfig();
        const siteKey = window.turnstileSiteKey || config.siteKey;
        const turnstile = await waitForTurnstile();
        const el = document.getElementById('loginTurnstile');
        if (!loginModal.open || !el || !siteKey) return;
        const nextSize = getTurnstileSize();

        setTurnstileToken('');
        el.classList.toggle('is-compact', nextSize === 'compact');

        if (turnstileWidgetId !== null) {
            if (turnstileWidgetSize === nextSize && turnstileTheme === root.dataset.theme) {
                turnstile.reset(turnstileWidgetId);
                return;
            }
            turnstile.remove(turnstileWidgetId);
            turnstileWidgetId = null;
        }

        el.innerHTML = '';
        turnstileWidgetId = turnstile.render(el, {
            sitekey: siteKey,
            theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
            size: nextSize,
            appearance: 'always',
            retry: 'auto',
            'refresh-expired': 'auto',
            'refresh-timeout': 'auto',
            callback: token => setTurnstileToken(token),
            'expired-callback': () => setTurnstileToken(''),
            'error-callback': () => setTurnstileToken('')
        });
        turnstileWidgetSize = nextSize;
        turnstileTheme = root.dataset.theme;
    } catch (error) {
        console.warn('Failed to load Turnstile config:', error);
        setMessage(loginMsg, '人机验证配置加载失败: ' + (error.message || '未知错误'), true);
    }
}

loginBtn.addEventListener('click', (event) => {
    event.preventDefault();
    openLoginFromTools();
});

userPill.addEventListener('click', () => {
    if (!currentUser) return;
    nicknameInput.value = currentUser.nickname || '';
    setMessage(profileMsg, '');
    openModal(profileModal);
});

document.getElementById('closeLoginBtn').addEventListener('click', () => closeModal(loginModal));
document.getElementById('closeProfileBtn').addEventListener('click', () => closeModal(profileModal));
document.getElementById('goMailBtn').addEventListener('click', () => {
    window.location.href = MAIL_URL;
});

loginModal.addEventListener('click', (event) => {
    if (event.target === loginModal) closeModal(loginModal);
});

profileModal.addEventListener('click', (event) => {
    if (event.target === profileModal) closeModal(profileModal);
});

loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    setMessage(loginMsg, '登录中...');
    setLoginStatus('loading');

    try {
        const form = new FormData(loginForm);
        const turnstileToken = form.get('cf-turnstile-response');
        if (!turnstileToken) {
            throw new Error('请先完成人机验证');
        }
        const data = await apiFetch('/login', {
            method: 'POST',
            body: JSON.stringify({
                email: normalizeLoginEmail(form.get('email'), form.get('domain')),
                password: form.get('password'),
                token: turnstileToken
            })
        });

        if (data?.token) {
            localStorage.setItem('token', data.token);
        }

        await loadLoginUser();
        loginForm.reset();
        setTurnstileToken('');
        if (turnstileWidgetId !== null) {
            window.turnstile?.reset(turnstileWidgetId);
        }
        setLoginStatus('success');
        setMessage(loginMsg, '登录成功');
        showToast('登录成功！');
        setTimeout(() => closeModal(loginModal), 720);
        checkRoute();
    } catch (error) {
        setTurnstileToken('');
        if (turnstileWidgetId !== null) {
            window.turnstile?.reset(turnstileWidgetId);
        }
        setLoginStatus('error');
        setMessage(loginMsg, error.message || '登录失败', true);
        showToast(error.message || '登录失败', true);
    }
});

profileForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    setMessage(profileMsg, '保存中...');

    try {
        const profile = await apiFetch('/my/profile', {
            method: 'PUT',
            body: JSON.stringify({ nickname: nicknameInput.value })
        });

        currentUser = {
            ...currentUser,
            nickname: profile.nickname
        };
        renderUser(currentUser);
        setMessage(profileMsg, '已保存');
    } catch (error) {
        setMessage(profileMsg, error.message || '保存失败', true);
    }
});

async function logoutCurrentUser(messageTarget = profileMsg) {
    setMessage(messageTarget, '退出中...');

    try {
        await apiFetch('/logout', { method: 'DELETE' });
    } catch (error) {
        console.warn(error);
    }

    localStorage.removeItem('token');
    renderUser(null);
    closeModal(profileModal);
    checkRoute();
}

document.getElementById('logoutBtn').addEventListener('click', () => logoutCurrentUser(profileMsg));
quickLogoutBtn.addEventListener('click', () => logoutCurrentUser(profileMsg));

async function loadLoginUser() {
    try {
        const user = await apiFetch('/my/loginUserInfo', { method: 'GET' });
        renderUser(user);
    } catch (error) {
        renderUser(null);
    }
}

function hasPermission(key) {
    return Array.isArray(currentUser?.permKeys) && currentUser.permKeys.includes(key);
}

function canManageAllTools() {
    return currentUser?.type === 0 || hasPermission('*') || hasPermission('tools:manage');
}

function renderUser(user) {
    currentUser = user;
    const isAdmin = canManageAllTools() || hasPermission('tools:manage_own');
    document.body.classList.toggle('authenticated', Boolean(user));
    document.getElementById('toolAdminControls').hidden = !isAdmin;

    const editTrigger = document.getElementById('profileEditTrigger');
    if (editTrigger) {
        editTrigger.style.display = isAdmin ? 'flex' : 'none';
    }

    document.getElementById('manageMetaBtn').hidden = !canManageAllTools();

    if (!user) {
        loginBtn.style.display = 'block';
        quickLogoutBtn.classList.remove('show');
        userPill.classList.remove('show');
        return;
    }
    loginBtn.style.display = 'none';
    quickLogoutBtn.classList.add('show');
    userNickname.textContent = getDisplayName(user);
    userEmail.textContent = user.email || '';
    userPill.classList.add('show');
}

// ==========================================
// 个人简介卡片与自定义逻辑
// ==========================================
(function() {
    const DEFAULT_PROFILE = {
        name: "疯狂混沌",
        bio: "欢迎访问我的主页！",
        avatar: "my/my.jpg",
        links: [
            { name: "Bilibili", url: "https://space.bilibili.com/1265680561" },
            { name: "GitHub", url: "https://github.com/CrazyChaos" },
            { name: "", url: "" },
            { name: "", url: "" },
            { name: "", url: "" }
        ]
    };
    let currentProfileData = DEFAULT_PROFILE;

    function getLinkIconSVG(name) {
        const lowercaseName = (name || '').toLowerCase();
        if (lowercaseName.includes('bilibili') || lowercaseName.includes('b站')) {
            return `<svg viewBox="0 0 24 24"><path d="M17.87 2.93a1 1 0 0 1 1.37.28 1 1 0 0 1-.28 1.37l-2.6 1.83H18a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-8a3 3 0 0 1 3-3h1.64l-2.6-1.83A1 1 0 0 1 4.76 3.2a1 1 0 0 1 1.37.28L9.27 7h5.46l3.14-4.07zM18 9H6a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1zm-8.5 3a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm5 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z"/></svg>`;
        }
        if (lowercaseName.includes('github')) {
            return `<svg viewBox="0 0 24 24"><path d="M12 2C6.477 2 2 6.477 2 12c0 4.42 2.865 8.166 6.839 9.489.5.092.682-.217.682-.483 0-.237-.008-.866-.013-1.7-2.782.603-3.369-1.34-3.369-1.34-.454-1.156-1.11-1.464-1.11-1.464-.908-.62.069-.608.069-.608 1.003.07 1.531 1.03 1.531 1.03.892 1.529 2.341 1.087 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.11-4.555-4.943 0-1.091.39-1.984 1.029-2.683-.103-.253-.446-1.27.098-2.647 0 0 .84-.269 2.75 1.025A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.294 2.747-1.025 2.747-1.025.546 1.377.203 2.394.1 2.647.64.699 1.028 1.592 1.028 2.683 0 3.842-2.339 4.687-4.566 4.935.359.309.678.919.678 1.852 0 1.336-.012 2.415-.012 2.743 0 .267.18.577.688.479C19.138 20.162 22 16.418 22 12c0-5.523-4.478-10-10-10z"/></svg>`;
        }
        return `<svg viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71a1 1 0 1 0 1.42 1.42l1.72-1.72a3 3 0 0 1 4.24 4.24l-3 3a3 3 0 0 1-4.24 0 1 1 0 0 0-1.42 1.42zM14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71a1 1 0 1 0-1.42-1.42l-1.71 1.71a3 3 0 0 1-4.24-4.24l3-3a3 3 0 0 1 4.24 0 1 1 0 0 0 1.42-1.42z"/></svg>`;
    }

    function loadProfileData() {
        const stored = localStorage.getItem('crazychaos.apple.profile');
        if (stored) {
            try {
                return JSON.parse(stored);
            } catch (e) {
                return DEFAULT_PROFILE;
            }
        }
        return DEFAULT_PROFILE;
    }

    function renderProfile(data) {
        if (!data) {
            data = loadProfileData();
        }
        currentProfileData = data;
        let resolvedAvatar = new URL(DEFAULT_PROFILE.avatar, location.origin).href;
        try {
            if (data.avatar) resolvedAvatar = new URL(data.avatar, location.origin).href;
        } catch { /* Leave the default avatar in place. */ }

        // 更新顶部头像
        const headerAvatarEl = document.getElementById('headerProfileAvatar');
        if (headerAvatarEl) headerAvatarEl.src = resolvedAvatar;

        // 更新悬浮窗头像与信息
        const cardAvatarEl = document.getElementById('profileCardAvatar');
        if (cardAvatarEl) cardAvatarEl.src = resolvedAvatar;

        const cardNameEl = document.getElementById('profileCardName');
        if (cardNameEl) cardNameEl.textContent = data.name || DEFAULT_PROFILE.name;

        const cardBioEl = document.getElementById('profileCardBio');
        if (cardBioEl) cardBioEl.textContent = data.bio || DEFAULT_PROFILE.bio;

        // 渲染社交链接列表
        const linksContainer = document.getElementById('profileCardLinks');
        if (linksContainer) {
            linksContainer.innerHTML = '';
            const activeLinks = (data.links || []).filter(link => link.name && link.url);
            activeLinks.forEach(link => {
                const a = document.createElement('a');
                a.className = 'profile-link-item';
                if (!/^https?:\/\//i.test(link.url)) return;
                a.href = link.url;
                a.rel = 'noopener noreferrer';
                a.target = '_blank';
                a.title = link.name;
                a.setAttribute('aria-label', link.name);
                a.innerHTML = getLinkIconSVG(link.name);
                linksContainer.appendChild(a);
            });
        }
    }

    const closeProfileForEdit = bindProfilePopover(desktop, setMenu);
    const editTrigger = document.getElementById('profileEditTrigger');

    const editModal = document.getElementById('profileEditModal');
    const editForm = document.getElementById('profileEditForm');
    const editMsg = document.getElementById('profileEditMsg');
    const closeEditBtn = document.getElementById('closeProfileEditBtn');
    const editLinksContainer = document.getElementById('editLinksContainer');

    editTrigger.addEventListener('click', () => {
        closeProfileForEdit();
        const data = currentProfileData;
        document.getElementById('editProfileName').value = data.name || '';
        document.getElementById('editProfileBio').value = data.bio || '';
        document.getElementById('editProfileAvatar').value = data.avatar || '';

        editLinksContainer.innerHTML = '';
        for (let i = 0; i < 5; i++) {
            const link = (data.links && data.links[i]) || { name: '', url: '' };
            const div = document.createElement('div');
            div.className = 'edit-link-row';
            div.innerHTML = `
                <label for="editLinkName_${i}">链接 ${i + 1}${i === 0 ? ' (默认B站)' : i === 1 ? ' (默认GitHub)' : ''}</label>
                <input type="text" id="editLinkName_${i}" placeholder="显示名称 (如: Bilibili)">
                <input type="url" id="editLinkUrl_${i}" aria-label="链接 ${i + 1} 地址" placeholder="链接地址 (https://...)">
            `;
            div.querySelector('input[type="text"]').value = link.name || '';
            div.querySelector('input[type="url"]').value = link.url || '';
            editLinksContainer.appendChild(div);
        }

        setMessage(editMsg, '');
        openModal(editModal);
    });

    function closeEditModal() {
        closeModal(editModal);
    }

    closeEditBtn.addEventListener('click', closeEditModal);

    editModal.addEventListener('click', (e) => {
        if (e.target === editModal) closeEditModal();
    });

    editForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('editProfileName').value.trim();
        const bio = document.getElementById('editProfileBio').value.trim();
        const avatar = document.getElementById('editProfileAvatar').value.trim();

        const links = [];
        for (let i = 0; i < 5; i++) {
            const linkName = document.getElementById(`editLinkName_${i}`).value.trim();
            const linkUrl = document.getElementById(`editLinkUrl_${i}`).value.trim();
            links.push({ name: linkName, url: linkUrl });
        }

        const updatedData = { name, bio, avatar, links };

        try {
            await apiFetch('/setting/saveProfile', {
                method: 'POST',
                body: JSON.stringify(updatedData)
            });
            localStorage.setItem('crazychaos.apple.profile', JSON.stringify(updatedData));
            renderProfile(updatedData);
            closeEditModal();
            showToast('个人简介已保存');
        } catch (err) {
            setMessage(editMsg, '保存失败，请重试。' + err.message, true);
        }
    });

    // 首次渲染简介
    renderProfile();
    window.renderProfile = renderProfile;
})();
