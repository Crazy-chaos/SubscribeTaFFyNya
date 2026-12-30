// Shared by the modern template, home and blog. Account and edit actions stay on each page.
function bindProfilePopover(desktop, setMenu) {
    const container = document.getElementById('profileContainer');
    const button = document.getElementById('headerProfileBtn');
    const card = document.getElementById('profilePopover');
    const hover = matchMedia('(hover: hover)');
    let timer;

    function show() {
        clearTimeout(timer);
        if (card.open) return;
        setMenu(false);
        card.open = true;
        button.setAttribute('aria-expanded', 'true');
    }

    function hide() {
        clearTimeout(timer);
        if (card.matches(':modal')) return;
        card.open = false;
        button.setAttribute('aria-expanded', 'false');
    }

    function preview() {
        hide();
        setMenu(false);
        card.showModal();
    }

    container.addEventListener('mouseenter', () => {
        // Re-entry must cancel a pending close immediately, even if the card is already open.
        clearTimeout(timer);
        if (!card.open && hover.matches && desktop.matches) timer = setTimeout(show, 180);
    });
    container.addEventListener('mouseleave', () => {
        clearTimeout(timer);
        if (!card.open || card.matches(':modal')) return;
        timer = setTimeout(() => {
            if (!container.matches(':hover') && !card.contains(document.activeElement)) hide();
        }, 300);
    });
    button.addEventListener('click', () => {
        if (!desktop.matches) preview();
        else if (card.open) hide();
        else show();
    });
    document.getElementById('previewProfile')?.addEventListener('click', preview);
    document.getElementById('closePreview').addEventListener('click', () => card.close());
    card.addEventListener('click', event => {
        if (event.target === card && card.matches(':modal')) card.close();
    });
    for (const action of ['click', 'focusin']) {
        document.addEventListener(action, event => {
            if (!container.contains(event.target)) hide();
        });
    }
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && card.open && !card.matches(':modal')) {
            hide();
            button.focus();
        }
    });
    desktop.addEventListener('change', hide);

    return function closeForEdit() {
        if (card.matches(':modal')) card.close();
        else {
            hide();
            button.focus();
        }
    };
}
