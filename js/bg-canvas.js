// Living breathing background canvas:
//   1. Soft drifting ambient embers / lantern sparks / amethyst spores (semi-gaming vibe)
//   2. Nearly continuous shimmering ASCII symbol waves rippling gently with staggered timeouts
//   3. Periodic gentle ASCII glitch appearances across the background for ~2.5 seconds:
//      renders either "cosmo-jar", "Kenig Craft", or pixel-inspired ASCII art icons
//      (diamond, crown, sword, star, cube). Kept deliberately faint so it never distracts.
// Pure 2D Canvas, zero dependencies, mobile-friendly (~28 fps cap), pauses offscreen.

const SHIMMER_CHARS = '·:+*#%~=/<>•◦◊✦';

const ASCII_ART = [
  {
    type: 'text',
    lines: [
      '  ___ ___  ___ _ __ ___   ___        _  __ _ _ __ ',
      ' / __/ _ \\/ __| \'_ ` _ \\ / _ \\ _____| |/ _` | \'__|',
      '| (_| (_) \\__ \\ | | | | | (_) |_____| | (_| | |   ',
      ' \\___\\___/|___/_| |_| |_|\\___/     _/ |\\__,_|_|   ',
      '                                  |__/            ',
    ],
  },
  {
    type: 'text',
    lines: [
      ' _  __          _         ____            __ _   ',
      '| |/ /___ _ __ (_) __ _  / ___|_ __ __ _ / _| |_ ',
      '| \' // _ \\ \'_ \\| |/ _` || |   | \'__/ _` | |_| __|',
      '| . \\  __/ | | | | (_| || |___| | | (_| |  _| |_ ',
      '|_|\\_\\___|_| |_|_|\\__, | \\____|_|  \\__,_|_|  \\__|',
      '                  |___/                          ',
    ],
  },
  {
    type: 'art',
    lines: [
      '       .::###::.       ',
      '    .:###########:.    ',
      '  .#####  ###  #####.  ',
      '   *###  #####  ###*   ',
      '     *###########*     ',
      '       *#######*       ',
      '         *###*         ',
      '           *           ',
    ],
  },
  {
    type: 'art',
    lines: [
      '   /\\     /\\     /\\   ',
      '  /  \\   /  \\   /  \\  ',
      ' /    \\_/    \\_/    \\ ',
      ' |  *     *     *   | ',
      ' |__________________| ',
      '  \\________________/  ',
    ],
  },
  {
    type: 'art',
    lines: [
      '          +###+        ',
      '        +#######+      ',
      '      +###+ +###+      ',
      '    +###+ +###+        ',
      '  +###+ +###+          ',
      ' ## +#####+            ',
      '#####  +               ',
      ' ##  ##                ',
    ],
  },
  {
    type: 'art',
    lines: [
      '      .---------.      ',
      '     /         /|      ',
      '    /_________/ |      ',
      '    |         | |      ',
      '    |   <*>   | /      ',
      '    |_________|/       ',
    ],
  },
];

export function initBackgroundCanvas(canvas) {
  if (!canvas) return { setTheme: () => {}, destroy: () => {} };
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return { setTheme: () => {}, destroy: () => {} };

  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let theme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  let w = 0;
  let h = 0;
  let dpr = 1;
  let rafId = 0;
  let lastFrame = 0;
  let running = true;

  const isMobile = () => window.innerWidth < 768;

  // Floating embers / spores
  let motes = [];
  function buildMotes() {
    const count = isMobile() ? 22 : 44;
    motes = Array.from({ length: count }, (_, i) => ({
      x: Math.random() * w,
      y: Math.random() * h,
      vx: (Math.random() - 0.5) * 0.22,
      vy: -(0.12 + Math.random() * 0.34),
      size: 1.4 + Math.random() * 2.8,
      phase: Math.random() * Math.PI * 2,
      huePick: i % 3, // 0: cyan, 1: violet, 2: amber
    }));
  }

  // Periodic ASCII glitch state
  let artIndex = 0;
  let glitch = {
    active: false,
    start: performance.now() + 2600,
    duration: 2600,
    nextAt: performance.now() + 2600,
    item: ASCII_ART[0],
    x: 0.5,
    y: 0.42,
    tilt: 0,
  };

  function triggerNextGlitch(now) {
    const item = ASCII_ART[artIndex % ASCII_ART.length];
    artIndex++;
    glitch = {
      active: true,
      start: now,
      duration: 2400 + Math.random() * 900,
      nextAt: now + 6800 + Math.random() * 4500,
      item,
      x: item.type === 'text' ? 0.5 : 0.16 + Math.random() * 0.68,
      y: 0.18 + Math.random() * 0.52,
      tilt: (Math.random() - 0.5) * 0.04,
    };
  }

  // Almost-continuous shimmering ASCII symbol nodes with staggered timeouts
  let shimmerCells = [];
  function buildShimmerCells() {
    const count = isMobile() ? 40 : 90;
    shimmerCells = Array.from({ length: count }, (_, i) => ({
      x: Math.random() * w,
      y: Math.random() * h,
      char: SHIMMER_CHARS[Math.floor(Math.random() * SHIMMER_CHARS.length)],
      phase: Math.random() * Math.PI * 2,
      speed: 0.45 + Math.random() * 0.9,
      swapAt: performance.now() + 250 + Math.random() * 2000,
      huePick: i % 3,
      size: isMobile() ? 10 : (10 + (i % 3) * 2),
    }));
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    buildMotes();
    buildShimmerCells();
  }

  function renderShimmerAscii(now, t) {
    const isLight = theme === 'light';
    const colorsDark = ['103,212,255', '167,139,250', '255,191,105'];
    const colorsLight = ['37,99,235', '124,58,237', '217,119,6'];
    const palette = isLight ? colorsLight : colorsDark;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const cell of shimmerCells) {
      if (now >= cell.swapAt) {
        cell.char = SHIMMER_CHARS[Math.floor(Math.random() * SHIMMER_CHARS.length)];
        cell.swapAt = now + 700 + Math.random() * 1900;
        if (Math.random() > 0.7) {
          cell.x = Math.random() * w;
          cell.y = Math.random() * h;
        }
      }

      const wave = Math.sin(t * cell.speed + cell.phase) * 0.5 + 0.5;
      const alpha = (isLight ? 0.11 : 0.18) * wave * wave;
      if (alpha < 0.015) continue;

      ctx.font = `400 ${cell.size}px "JetBrains Mono", monospace`;
      ctx.fillStyle = `rgba(${palette[cell.huePick]}, ${alpha.toFixed(3)})`;
      ctx.fillText(cell.char, cell.x, cell.y);
    }
  }

  function renderMotes(t) {
    const isLight = theme === 'light';
    const colorsDark = [
      [103, 212, 255],
      [167, 139, 250],
      [255, 191, 105],
    ];
    const colorsLight = [
      [37, 99, 235],
      [124, 58, 237],
      [217, 119, 6],
    ];
    const palette = isLight ? colorsLight : colorsDark;

    for (const m of motes) {
      m.x += m.vx + Math.sin(t * 0.7 + m.phase) * 0.12;
      m.y += m.vy;
      if (m.y < -20) {
        m.y = h + 15;
        m.x = Math.random() * w;
      }
      if (m.x < -20) m.x = w + 15;
      if (m.x > w + 20) m.x = -15;

      const pulse = 0.45 + 0.55 * Math.sin(t * 1.4 + m.phase);
      const [r, g, b] = palette[m.huePick];
      const alpha = (isLight ? 0.18 : 0.34) * pulse;

      // Soft halo dot (fast circle, no expensive blur!)
      const grad = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, m.size * 3.4);
      grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alpha})`);
      grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.size * 3.4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${Math.min(0.65, alpha * 1.8)})`;
      ctx.fillRect(m.x - m.size * 0.4, m.y - m.size * 0.4, m.size * 0.8, m.size * 0.8);
    }
  }

  function renderGlitch(now) {
    if (!glitch.active && now >= glitch.nextAt) {
      triggerNextGlitch(now);
    }
    if (!glitch.active) return;

    const elapsed = now - glitch.start;
    if (elapsed >= glitch.duration) {
      glitch.active = false;
      return;
    }

    const p = elapsed / glitch.duration;
    // Smooth fade-in (15%), steady breath (65%), fade-out (20%)
    let envelope = 1;
    if (p < 0.18) envelope = p / 0.18;
    else if (p > 0.78) envelope = (1 - p) / 0.22;

    // Occasional crisp micro-flicker
    const glitchBurst = p < 0.16 || p > 0.82 || (Math.sin(now * 0.037) > 0.94);
    const isLight = theme === 'light';
    const baseAlpha = (isLight ? 0.085 : 0.115) * envelope * (glitchBurst ? 1.25 : 0.95);

    const lines = glitch.item.lines;
    const isText = glitch.item.type === 'text';
    const fontSize = isMobile()
      ? (isText ? Math.max(7, Math.floor(w / 54)) : 11)
      : (isText ? Math.min(18, Math.max(11, Math.floor(w / 72))) : 15);
    const lineH = fontSize * 1.22;

    ctx.save();
    ctx.translate(w * glitch.x, h * glitch.y);
    ctx.rotate(glitch.tilt);
    ctx.font = `500 ${fontSize}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const totalH = lines.length * lineH;
    const glitchChars = '#%*/+=~^';

    lines.forEach((line, i) => {
      const y = -totalH * 0.5 + i * lineH + lineH * 0.5;
      const sliceJitter = glitchBurst ? (Math.sin(now * 0.09 + i * 2.1) * 9) : 0;

      // Subtle character corruption during burst frames
      let drawn = line;
      if (glitchBurst && Math.random() > 0.58) {
        drawn = [...line]
          .map((ch) => (ch !== ' ' && Math.random() > 0.9 ? glitchChars[Math.floor(Math.random() * glitchChars.length)] : ch))
          .join('');
      }

      // Chromatic cyan/violet offset echo on glitch burst
      if (glitchBurst) {
        ctx.fillStyle = isLight
          ? `rgba(37, 99, 235, ${baseAlpha * 0.7})`
          : `rgba(103, 212, 255, ${baseAlpha * 0.85})`;
        ctx.fillText(drawn, sliceJitter - 2.5, y);
        ctx.fillStyle = isLight
          ? `rgba(168, 85, 247, ${baseAlpha * 0.55})`
          : `rgba(192, 132, 252, ${baseAlpha * 0.7})`;
        ctx.fillText(drawn, sliceJitter + 2.5, y);
      }

      ctx.fillStyle = isLight
        ? `rgba(30, 41, 78, ${baseAlpha})`
        : `rgba(226, 232, 255, ${baseAlpha})`;
      ctx.fillText(drawn, sliceJitter, y);
    });

    ctx.restore();
  }

  function render(now) {
    const t = now * 0.001;
    ctx.clearRect(0, 0, w, h);
    renderShimmerAscii(now, t);
    renderMotes(t);
    if (!reducedMotion) {
      renderGlitch(now);
    }
  }

  function tick(now) {
    if (!running) return;
    rafId = requestAnimationFrame(tick);
    if (now - lastFrame < 34) return;
    lastFrame = now;
    render(now);
  }

  function onVisibility() {
    if (document.hidden) {
      running = false;
      cancelAnimationFrame(rafId);
    } else if (!reducedMotion) {
      running = true;
      lastFrame = 0;
      rafId = requestAnimationFrame(tick);
    }
  }

  window.addEventListener('resize', resize, { passive: true });
  document.addEventListener('visibilitychange', onVisibility);

  resize();
  if (reducedMotion) {
    render(performance.now());
  } else {
    rafId = requestAnimationFrame(tick);
  }

  return {
    setTheme(nextTheme) {
      theme = nextTheme === 'light' ? 'light' : 'dark';
      render(performance.now());
    },
    destroy() {
      running = false;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
