// Modern pages load this synchronously before binding their own authentication handlers.
// The page owns API calls, Turnstile, permissions and post-login navigation.
(() => {
    const script = document.currentScript;
    const explicit = script.hasAttribute('data-explicit');
    const chat = script.hasAttribute('data-chat');
    const close = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    const template = document.createElement('template');
    template.innerHTML = `
    <dialog class="auth-modal account-sheet" id="loginModal" aria-labelledby="loginModalTitle">
        <form class="auth-card" id="loginForm">
            <button class="sheet-close" type="button" id="closeLoginBtn" aria-label="取消登录">${close}</button>
            <img src="/my/my.jpg" width="68" height="68" alt="" class="account-portrait">
            <h2 id="loginModalTitle">登录 CrazyChaos</h2>
            <p class="account-note">使用本站邮箱账号登录</p>
            <label for="loginEmail">邮箱</label>
            <div class="auth-email-row">
                <input id="loginEmail" name="email" type="text" inputmode="email" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="邮箱名" required autofocus>
                <select id="loginDomain" name="domain" aria-label="邮箱域名">
                    <option value="@crazychaos.top" selected>@crazychaos.top</option>
                </select>
            </div>
            <label for="loginPassword">密码</label>
            <div class="password-field">
                <input id="loginPassword" name="password" type="password" autocomplete="current-password" placeholder="输入邮箱密码" required>
                <button type="button" id="showPassword" aria-label="显示密码" aria-controls="loginPassword">
                    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>
                        <path class="eye-slash" d="M3 3l18 18"/>
                    </svg>
                </button>
            </div>
            <div class="auth-turnstile" id="loginTurnstile"></div>
            ${explicit ? '<input type="hidden" name="cf-turnstile-response" id="turnstileTokenInput">' : ''}
            <div class="auth-msg" id="loginMsg" role="status"></div>
            <div class="auth-actions"><button type="submit">登录</button></div>
            <div class="auth-status-strip" id="loginStatus" aria-hidden="true"></div>
        </form>
    </dialog>
    <dialog class="auth-modal account-sheet" id="profileModal" aria-labelledby="profileModalTitle">
        <form class="auth-card" id="profileForm">
            <header class="sheet-heading">
                <h2 id="profileModalTitle">个人设置</h2>
                <button class="sheet-close" type="button" id="closeProfileBtn" aria-label="关闭个人设置">${close}</button>
            </header>
            <div class="account-identity">
                <img class="account-portrait" width="56" height="56" id="modalAvatarImg" src="/123/emoji_23.avif" alt="">
                <div><strong id="accountName"></strong><span class="account-note" id="accountEmail"></span></div>
                ${chat ? '<button type="button" id="modalAvatarBtn" hidden>修改头像</button>' : ''}
            </div>
            <label for="nicknameInput">昵称</label>
            <input id="nicknameInput" name="nickname" type="text" maxlength="24" autocomplete="nickname" placeholder="给自己起个名字">
            <div class="auth-msg" id="profileMsg" role="status"></div>
            <div class="auth-actions"><button type="submit">保存昵称</button></div>
            <div class="account-links">
                <button type="button" id="goMailBtn">
                    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="m3 7 9 6 9-6"/></svg>
                    进入邮箱
                </button>
                <button type="button" id="logoutBtn">退出登录</button>
            </div>
        </form>
    </dialog>
    <dialog class="auth-modal account-sheet" id="profileEditModal" aria-labelledby="profileEditModalTitle">
        <form class="auth-card" id="profileEditForm">
            <header class="sheet-heading">
                <h2 id="profileEditModalTitle">编辑个人简介</h2>
                <button type="button" id="closeProfileEditBtn" class="sheet-close" aria-label="取消编辑">${close}</button>
            </header>
            <div class="profile-fields">
                <label for="editProfileName">昵称 / ID</label>
                <input id="editProfileName" type="text" maxlength="20" placeholder="公开显示的名字" required>
                <label for="editProfileBio">一句话简介</label>
                <input id="editProfileBio" type="text" maxlength="60" placeholder="写一句自我介绍">
                <label for="editProfileAvatar">头像路径或网址</label>
                <input id="editProfileAvatar" type="text" placeholder="my/my.jpg">
                <h3>社交链接</h3>
                <div id="editLinksContainer"></div>
            </div>
            <div class="auth-msg" id="profileEditMsg" role="status"></div>
            <div class="auth-actions"><button type="submit">保存简介</button></div>
        </form>
    </dialog>`;
    script.before(template.content);

    const password = document.getElementById('loginPassword');
    const reveal = document.getElementById('showPassword');
    function maskPassword(masked) {
        password.type = masked ? 'password' : 'text';
        reveal.setAttribute('aria-label', masked ? '显示密码' : '隐藏密码');
    }
    reveal.addEventListener('click', () => maskPassword(password.type === 'text'));
    document.getElementById('loginModal').addEventListener('close', () => {
        maskPassword(true);
        password.value = '';
    });

    // Bind only to the visible account labels. Never read or duplicate session credentials.
    const profile = document.getElementById('profileModal');
    function syncProfile() {
        if (!profile.open) return;
        document.getElementById('accountName').textContent = document.getElementById('userNickname').textContent;
        document.getElementById('accountEmail').textContent = document.getElementById('userEmail').textContent;
        if (!chat) document.getElementById('modalAvatarImg').src = document.querySelector('#userPill img').src;
    }
    const observer = new MutationObserver(syncProfile);
    observer.observe(profile, { attributes: true, attributeFilter: ['open'] });
    observer.observe(document.getElementById('userPill'), { childList: true, subtree: true });
})();
