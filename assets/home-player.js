(() => {
    const video = document.getElementById('taffy-video');
    const cover = document.getElementById('startPlayback');
    const message = document.getElementById('playbackMessage');
    const toggle = document.getElementById('effectsToggle');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const effectsKey = 'crazychaos.apple.effects';
    let enabled = true;
    try { enabled = localStorage.getItem(effectsKey) !== 'off'; } catch { /* private browsing */ }

    // Keep the native player usable even if enhancement or playback fails.
    function showControls() {
        video.controls = true;
        cover.hidden = true;
    }
    function showError() {
        showControls();
        message.hidden = false;
    }
    video.addEventListener('error', showError);
    video.querySelector('source').addEventListener('error', showError);
    if (video.error || video.networkState === video.NETWORK_NO_SOURCE) {
        showError();
    } else if (video.paused && !video.currentTime) {
        video.controls = false;
        cover.hidden = false;
    }
    cover.addEventListener('click', () => {
        showControls();
        video.focus({ preventScroll: true });
        startAudio();
        video.play().catch(showError);
    });
    video.addEventListener('play', () => {
        showControls();
        message.hidden = true;
        startAudio();
    });

    // Only route sound through Web Audio once the context is actually running.
    let audio, analyser, levels;
    async function startAudio() {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (!Audio || (!audio && (!enabled || reduced.matches))) return;
        try {
            audio ||= new Audio();
            if (audio.state !== 'running') await audio.resume();
            if (analyser || audio.state !== 'running') return;
            const node = audio.createAnalyser();
            node.fftSize = 128;
            node.maxDecibels = -8;
            node.smoothingTimeConstant = 0.7;
            const source = audio.createMediaElementSource(video);
            source.connect(audio.destination);
            source.connect(node);
            analyser = node;
            levels = new Uint8Array(node.frequencyBinCount);
        } catch {
            // Native playback can continue without a spectrum.
        }
    }

    const background = document.getElementById('ambient');
    const wave = document.getElementById('visualizer');
    const scene = background.getContext('2d');
    const bars = wave.getContext('2d');
    const stickers = document.getElementById('stickers');
    const screen = document.querySelector('.screen');
    let points, gradient, frame, lastTime, bass = 0;

    function resizeCanvas(canvas, context) {
        const scale = Math.min(devicePixelRatio, 2);
        canvas.width = Math.round(canvas.clientWidth * scale);
        canvas.height = Math.round(canvas.clientHeight * scale);
        context.setTransform(scale, 0, 0, scale, 0, 0);
    }
    function sizeSpectrum() {
        resizeCanvas(wave, bars);
        gradient = bars.createLinearGradient(0, 0, wave.clientWidth, 0);
        gradient.addColorStop(0, '#ea568b');
        gradient.addColorStop(1, '#a669ef');
    }
    function layout() {
        resizeCanvas(background, scene);
        sizeSpectrum();
        points = Array.from({ length: innerWidth < 600 ? 30 : 60 }, () => ({
            x: Math.random() * innerWidth, y: Math.random() * innerHeight,
            size: 1 + Math.random() * 2, speed: 10 + Math.random() * 22
        }));
    }
    function draw(now) {
        frame = requestAnimationFrame(draw);
        const elapsed = Math.min(0.1, (now - lastTime) / 1000);
        if (elapsed < 1 / 30) return;
        lastTime = now;
        const w = wave.clientWidth, h = wave.clientHeight;
        bars.clearRect(0, 0, w, h);
        let low = 0;
        if (analyser && !video.paused && !video.ended) {
            analyser.getByteFrequencyData(levels);
            for (let i = 0; i < 5; i++) low += levels[i] / (5 * 255);
            const count = Math.min(44, Math.floor(w / 4));
            bars.strokeStyle = gradient;
            bars.lineCap = 'round';
            bars.lineWidth = Math.min(4, w / count * 0.6);
            bars.beginPath();
            for (let i = 0; i < count; i++) {
                const x = (i + 0.5) * w / count;
                const height = levels[Math.floor(i * 44 / count)] / 255 * (h / 2 - 3) + 0.5;
                bars.moveTo(x, h / 2 - height);
                bars.lineTo(x, h / 2 + height);
            }
            bars.stroke();
        }
        bass += (low - bass) * 0.2;
        scene.clearRect(0, 0, innerWidth, innerHeight);
        scene.fillStyle = '#ff91b7';
        scene.globalAlpha = 0.33 + bass * 0.45;
        for (const point of points) {
            point.y -= point.speed * elapsed;
            if (point.y < -6) point.y = innerHeight + 6;
            scene.beginPath();
            scene.arc(point.x, point.y, point.size + bass * 2, 0, 2 * Math.PI);
            scene.fill();
        }
    }

    const avif = new Set([4, 5, 6, 9, 17, 18, 19, 20, 22, 23, 24]);
    const colors = ['#ff679f', '#ffd078', '#b78bff', '#79c6ff', '#fe98af'];
    function pop(button) {
        const box = button.getBoundingClientRect();
        const origin = stickers.getBoundingClientRect();
        button.remove();
        for (let i = 0; i < 15; i++) {
            const dot = document.createElement('span');
            dot.className = 'particle';
            dot.style.left = box.left - origin.left + box.width / 2 + 'px';
            dot.style.top = box.top - origin.top + box.height / 2 + 'px';
            dot.style.background = colors[i % colors.length];
            stickers.append(dot);
            const angle = i * Math.PI * 2 / 15;
            const r = 36 + Math.random() * 48;
            const transform = `translate(${Math.cos(angle) * r}px, ${Math.sin(angle) * r}px) scale(.3)`;
            dot.animate([{ opacity: 1 }, { transform, opacity: 0 }], {
                duration: 350, easing: 'ease-out'
            }).onfinish = () => dot.remove();
        }
    }

    // Use the gutters on a wide screen, or the space below the controls on a phone.
    let right = false;
    function launch(progress = 0) {
        if (document.querySelector('dialog[open]') || stickers.childElementCount >= 6) return;
        const rect = screen.getBoundingClientRect();
        const side = !stickers.classList.contains('below');
        const size = side ? Math.min(80, rect.left - 32) : 56;
        const top = side ? 80 : 8;
        const width = side ? rect.left : stickers.clientWidth / 2;
        const x = 16 + Math.random() * (width - size - 32);
        const button = document.createElement('button');
        const img = document.createElement('img');
        const id = 1 + Math.floor(Math.random() * 24);
        img.src = `123/emoji_${id}.${avif.has(id) ? 'avif' : 'webp'}`;
        img.alt = '';
        img.draggable = false;
        button.type = 'button';
        button.className = 'emoji-firework';
        button.setAttribute('aria-label', '点爆塔菲表情');
        button.style.width = button.style.height = size + 'px';
        button.style.left = (right ? stickers.clientWidth - x - size : x) + 'px';
        right = !right;
        button.append(img);
        stickers.append(button);
        const duration = (side ? 12000 : 8500) + Math.random() * 2500;
        const drift = right ? 12 : -12;
        const flight = button.animate([
            { transform: `translateY(${stickers.clientHeight}px) rotate(-8deg)`, opacity: 0 },
            { opacity: 1, offset: .12 },
            { opacity: 1, offset: .82 },
            { transform: `translate(${drift}px, ${top}px) rotate(12deg)`, opacity: 0 }
        ], { duration, delay: -duration * progress });
        flight.onfinish = () => button.remove();
        button.addEventListener('focus', () => flight.pause());
        button.addEventListener('blur', () => flight.play());
        button.addEventListener('click', () => pop(button));
    }

    let timer;
    function syncEffects() {
        clearInterval(timer);
        cancelAnimationFrame(frame);
        stickers.replaceChildren();
        toggle.disabled = reduced.matches;
        toggle.title = reduced.matches ? '已按系统设置减少动态效果' : '';
        toggle.setAttribute('aria-checked', String(enabled && !reduced.matches));
        const running = enabled && !reduced.matches && !document.hidden;
        background.hidden = !running;
        wave.style.visibility = running ? 'visible' : 'hidden';
        stickers.classList.toggle('below', running && screen.getBoundingClientRect().left < 92);
        if (!running) return;
        layout();
        if (!video.paused) startAudio();
        lastTime = performance.now();
        frame = requestAnimationFrame(draw);
        launch(.64);
        launch(.36);
        timer = setInterval(() => launch(), 3000);
    }
    toggle.addEventListener('click', () => {
        enabled = !enabled;
        try { localStorage.setItem(effectsKey, enabled ? 'on' : 'off'); } catch { /* session only */ }
        syncEffects();
    });
    // The temporary version button and dynamic type both affect the available width.
    if ('ResizeObserver' in window) new ResizeObserver(sizeSpectrum).observe(wave);
    window.addEventListener('resize', syncEffects);
    document.addEventListener('visibilitychange', syncEffects);
    reduced.addEventListener('change', syncEffects);
    syncEffects();
})();
