import { APP_META } from './version.js';
import { I18N } from './i18n.js';
import {
  PREVIEW_BACKDROPS,
  LEGACY_COLORS,
  COLOR_PRESETS,
  PLACEHOLDERS,
  BLOCK_MATERIALS,
  ITEM_MATERIALS,
  HOLOGRAM_TEMPLATES,
} from './presets.js';
import { playSound, isSoundEnabled, setSoundEnabled } from './sounds.js';
import {
  escapeHtml,
  normalizeHex,
  stripFormatting,
  toSmallCaps,
  applySolidColor,
  applyGradientToLine,
  applyGradientAcrossLines,
  detectLineStyle,
  reapplyLineStyle,
  renderLineToHtml,
} from './color-engine.js';
import {
  sanitizeId,
  getBackgroundCss,
  generateCommands,
  generateYaml,
  encodeStateToHash,
  decodeStateFromHash,
} from './command-gen.js';
import { randomizeState } from './randomizer.js';
import { initBackgroundCanvas } from './bg-canvas.js';

const STORAGE_SLOT_KEY = 'fhg_saved_v1';
const STORAGE_RECENT_KEY = 'fhg_recent_colors_v1';
const STORAGE_THEME_KEY = 'fhg_theme_v2';
const STORAGE_LANG_KEY = 'fhg_lang_v1';

const DEFAULT_STATE = () => ({
  name: 'spawn_welcome',
  type: 'TEXT',
  cmdPrefix: 'holo',
  colorFormat: 'legacy_hex',
  lines: [
    '&#38bdf8&l✦ ДОБРО ПОЖАЛОВАТЬ ✦',
    '&7Привет, &#d9f99d%player_name%&7!',
    '&8━━━━━━━━━━━━━━━━━━━━━━',
    '&fОнлайн: &#67e8f9%server_online%&8/&#94a3b8%server_max_players%',
    '&fБаланс: &#fbbf24$%vault_eco_balance%',
    '&8▸ &7Используй &#60a5fa/menu &7для навигации',
  ],
  itemMaterial: 'NETHER_STAR',
  blockMaterial: 'DIAMOND_BLOCK',
  gradientStops: ['#38bdf8', '#6366f1', '#e879f9'],
  singleHex: '#f89d6a',
  billboard: 'CENTER',
  textAlignment: 'CENTER',
  textShadow: true,
  seeThrough: false,
  backgroundMode: 'argb',
  backgroundNamed: 'black',
  backgroundColor: '#0e1319',
  backgroundAlpha: 145,
  updateTextInterval: '5s',
  scaleUniform: true,
  scaleX: 1.15,
  scaleY: 1.15,
  scaleZ: 1.15,
  translateX: 0,
  translateY: 0,
  translateZ: 0,
  shadowRadius: 0,
  shadowStrength: 1,
  brightnessOverride: false,
  brightnessBlock: 15,
  brightnessSky: 15,
  posMode: 'here',
  centerOnBlock: false,
  world: 'world',
  posX: 0,
  posY: 64,
  posZ: 0,
  yaw: 0,
  pitch: 0,
  visibility: 'ALL',
  visibilityDistance: -1,
  linkedNpc: '',
});

const LOCK_DEFS = [
  { key: 'text', labelKey: 'lockText' },
  { key: 'colors', labelKey: 'lockColors' },
  { key: 'textStyle', labelKey: 'lockTextStyle' },
  { key: 'background', labelKey: 'lockBackground' },
  { key: 'transform', labelKey: 'lockTransform' },
  { key: 'display', labelKey: 'lockDisplay' },
];

const OBF_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789@#$%&*';

const app = {
  state: DEFAULT_STATE(),
  lang: localStorage.getItem(STORAGE_LANG_KEY) === 'en' ? 'en' : 'ru',
  theme: localStorage.getItem(STORAGE_THEME_KEY) === 'light' ? 'light' : 'dark',
  selectedLine: 0,
  inlineEditIdx: -1,
  inlineEditStyle: null,
  outputMode: 'full',
  lineOp: 'setLine',
  includeSlash: true,
  fontMode: 'mc',
  mockPapi: false,
  backdrop: 'rainbow', // Default: 2026-11-03_15.00.32.png
  randMode: 'balanced',
  presetCat: 'all',
  locks: {
    text: true, // Default: lock user's text so rolling style feels intuitive immediately!
    colors: false,
    textStyle: false,
    background: false,
    transform: false,
    display: false,
  },
  recentColors: [],
  history: [],
  future: [],
  tilt: { rx: 0, ry: 0 },
  toastTimer: null,
  bgController: null,
};

const $ = (id) => document.getElementById(id);
const t = (key) => (I18N[app.lang] && I18N[app.lang][key]) || I18N.ru[key] || key;

function showToast(msg) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('is-visible');
  clearTimeout(app.toastTimer);
  app.toastTimer = setTimeout(() => el.classList.remove('is-visible'), 2200);
}

async function copyText(text, toastMsg) {
  try {
    await navigator.clipboard.writeText(text);
    playSound('paid');
    showToast(toastMsg || t('copiedToast'));
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    playSound('paid');
    showToast(toastMsg || t('copiedToast'));
  }
}

function pushHistory() {
  app.history.push(JSON.stringify(app.state));
  if (app.history.length > 40) app.history.shift();
  app.future = [];
  updateUndoRedoButtons();
}

function undo() {
  if (!app.history.length) return;
  app.future.push(JSON.stringify(app.state));
  app.state = JSON.parse(app.history.pop());
  syncAllUI();
}

function redo() {
  if (!app.future.length) return;
  app.history.push(JSON.stringify(app.state));
  app.state = JSON.parse(app.future.pop());
  syncAllUI();
}

function updateUndoRedoButtons() {
  $('undoBtn').disabled = app.history.length === 0;
  $('redoBtn').disabled = app.future.length === 0;
}

function loadRecentColors() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_RECENT_KEY) || '[]');
    if (Array.isArray(saved)) app.recentColors = saved.slice(0, 10);
  } catch {
    app.recentColors = [];
  }
}

function rememberColor(hex) {
  const n = normalizeHex(hex);
  app.recentColors = [n, ...app.recentColors.filter((c) => c !== n)].slice(0, 10);
  try {
    localStorage.setItem(STORAGE_RECENT_KEY, JSON.stringify(app.recentColors));
  } catch {}
  renderRecentColors();
}

function applyTheme(next) {
  app.theme = next === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = app.theme;
  const isLight = app.theme === 'light';
  $('themeToggleLabel').textContent = isLight ? t('themeLight') : t('themeDark');
  const btn = $('themeToggle');
  btn.querySelector('.ico-moon').hidden = isLight;
  btn.querySelector('.ico-sun').hidden = !isLight;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', isLight ? '#eaf2fb' : '#070814');
  try { localStorage.setItem(STORAGE_THEME_KEY, app.theme); } catch {}
  if (app.bgController) app.bgController.setTheme(app.theme);
}

function syncSoundToggle() {
  const on = isSoundEnabled();
  const btn = $('soundToggle');
  btn.setAttribute('aria-pressed', String(on));
  btn.title = on ? t('soundOn') : t('soundOff');
  btn.querySelector('.snd-on').hidden = !on;
  btn.querySelector('.snd-off').hidden = on;
}

function applyLang(next) {
  app.lang = next === 'en' ? 'en' : 'ru';
  document.documentElement.lang = app.lang;
  $('langToggle').textContent = app.lang.toUpperCase();
  try { localStorage.setItem(STORAGE_LANG_KEY, app.lang); } catch {}

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    el.textContent = t(key);
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    el.setAttribute('placeholder', t(key));
  });
  $('themeToggleLabel').textContent = app.theme === 'light' ? t('themeLight') : t('themeDark');
  syncSoundToggle();

  renderBackdrops();
  renderTemplates();
  renderLocks();
  renderPresets();
  renderOutput();
  validateName();
}

function renderBackdrops() {
  const bar = $('backdropBar');
  if (!bar) return;
  bar.innerHTML = '';
  for (const bg of PREVIEW_BACKDROPS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `bg-thumb${bg.id === 'wall' ? ' bg-thumb--wall' : ''}${bg.id === 'grid' ? ' bg-thumb--grid' : ''}${app.backdrop === bg.id ? ' is-active' : ''}`;
    if (bg.src) {
      btn.style.backgroundImage = `url('${bg.src}')`;
    }
    const label = app.lang === 'en' ? bg.labelEn : bg.labelRu;
    btn.title = label;
    btn.innerHTML = `<span class="bg-thumb__label">${escapeHtml(label)}</span>`;
    btn.addEventListener('click', () => {
      app.backdrop = bg.id;
      playSound('glint', { pitch: 1.04 });
      renderBackdrops();
      renderPreview();
    });
    bar.appendChild(btn);
  }
}

// Renderers
function renderTemplates() {
  const wrap = $('templateStrip');
  wrap.innerHTML = '';
  for (const tpl of HOLOGRAM_TEMPLATES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tpl-chip';
    const pal = tpl.data.palette;
    const swBg = pal ? `linear-gradient(90deg, ${pal.join(', ')})` : 'var(--accent)';
    btn.innerHTML = `<span class="tpl-swatch" style="background:${swBg}"></span><span>${escapeHtml(app.lang === 'en' ? tpl.nameEn : tpl.nameRu)}</span>`;
    btn.addEventListener('click', () => {
      pushHistory();
      const base = DEFAULT_STATE();
      app.state = { ...base, ...JSON.parse(JSON.stringify(tpl.data)) };
      if (tpl.data.palette) app.state.gradientStops = [...tpl.data.palette];
      app.selectedLine = 0;
      syncAllUI();
    });
    wrap.appendChild(btn);
  }
}

function renderLocks() {
  const grid = $('lockGrid');
  grid.innerHTML = '';
  for (const def of LOCK_DEFS) {
    const locked = Boolean(app.locks[def.key]);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `lock-card${locked ? ' is-locked' : ''}`;
    btn.setAttribute('aria-pressed', String(locked));
    btn.innerHTML = `
      <span class="lock-card__label">
        <span class="lock-card__title">${escapeHtml(t(def.labelKey))}</span>
        <span class="lock-card__state">${escapeHtml(locked ? t('locked') : t('unlocked'))}</span>
      </span>
      <span class="lock-icon" aria-hidden="true">
        ${locked
          ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/></svg>'
          : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 017.5-1.8"/></svg>'
        }
      </span>
    `;
    btn.addEventListener('click', () => {
      app.locks[def.key] = !app.locks[def.key];
      playSound('clack', { pitch: app.locks[def.key] ? 0.92 : 1.15 });
      renderLocks();
    });
    grid.appendChild(btn);
  }
}

function renderLegacySwatches() {
  const wrap = $('legacySwatches');
  wrap.innerHTML = '';
  for (const c of LEGACY_COLORS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mc-swatch';
    btn.style.background = c.hex;
    btn.title = `${c.name} (&${c.code} / <${c.mm}>)`;
    btn.addEventListener('click', () => {
      const token = app.state.colorFormat === 'minimessage' ? `<${c.mm}>` : `&${c.code}`;
      insertAtCursor(token);
    });
    wrap.appendChild(btn);
  }
}

function renderPapiChips() {
  const wrap = $('papiChips');
  wrap.innerHTML = '';
  for (const p of PLACEHOLDERS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'papi-chip';
    btn.textContent = p.token;
    btn.title = p.labelRu;
    btn.addEventListener('click', () => insertAtCursor(p.token));
    wrap.appendChild(btn);
  }
}

function renderMaterialGrids() {
  const bGrid = $('blockMaterialGrid');
  bGrid.innerHTML = '';
  for (const m of BLOCK_MATERIALS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `mat-card${app.state.blockMaterial === m.id ? ' is-active' : ''}`;
    btn.innerHTML = `<span class="mat-swatch" style="background:linear-gradient(135deg, ${m.colorTop}, ${m.colorLeft})"></span><span>${escapeHtml(m.label)}</span>`;
    btn.addEventListener('click', () => {
      pushHistory();
      app.state.blockMaterial = m.id;
      $('blockMaterialInput').value = m.id;
      renderMaterialGrids();
      renderPreview();
      renderOutput();
    });
    bGrid.appendChild(btn);
  }

  const iGrid = $('itemMaterialGrid');
  iGrid.innerHTML = '';
  for (const m of ITEM_MATERIALS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `mat-card${app.state.itemMaterial === m.id ? ' is-active' : ''}`;
    btn.innerHTML = `<span class="mat-swatch" style="display:grid;place-items:center;background:#111827;color:${m.tint};font-size:0.85rem">${m.glyph}</span><span>${escapeHtml(m.label)}</span>`;
    btn.addEventListener('click', () => {
      pushHistory();
      app.state.itemMaterial = m.id;
      renderMaterialGrids();
      renderPreview();
      renderOutput();
    });
    iGrid.appendChild(btn);
  }
}

function renderNamedBgOptions() {
  const sel = $('bgNamedSelect');
  sel.innerHTML = '';
  for (const c of LEGACY_COLORS) {
    const opt = document.createElement('option');
    opt.value = c.mm;
    opt.textContent = `${c.mm} (${c.hex})`;
    sel.appendChild(opt);
  }
}

function renderRecentColors() {
  const wrap = $('recentColorsWrap');
  const row = $('recentColorsRow');
  if (!app.recentColors.length) {
    wrap.hidden = true;
    return;
  }
  wrap.hidden = false;
  row.innerHTML = '';
  for (const hex of app.recentColors) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'recent-dot';
    btn.style.background = hex;
    btn.title = `&${hex}`;
    btn.addEventListener('click', () => setSingleHex(hex));
    row.appendChild(btn);
  }
}

function renderGradBuilder() {
  const stops = app.state.gradientStops;
  $('gradPreviewBar').style.background = stops.length === 1
    ? stops[0]
    : `linear-gradient(90deg, ${stops.join(', ')})`;

  const wrap = $('gradStops');
  wrap.innerHTML = '';
  stops.forEach((hex, idx) => {
    const item = document.createElement('div');
    item.className = 'grad-stop-item';

    const col = document.createElement('input');
    col.type = 'color';
    col.value = normalizeHex(hex);
    col.addEventListener('input', () => {
      app.state.gradientStops[idx] = col.value;
      txt.value = col.value;
      $('gradPreviewBar').style.background = `linear-gradient(90deg, ${app.state.gradientStops.join(', ')})`;
    });

    const txt = document.createElement('input');
    txt.type = 'text';
    txt.value = normalizeHex(hex);
    txt.maxLength = 7;
    txt.addEventListener('input', () => {
      if (/^#?[0-9a-fA-F]{6}$/.test(txt.value.trim())) {
        const n = normalizeHex(txt.value);
        app.state.gradientStops[idx] = n;
        col.value = n;
        $('gradPreviewBar').style.background = `linear-gradient(90deg, ${app.state.gradientStops.join(', ')})`;
      }
    });

    item.append(col, txt);
    if (stops.length > 2) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'icon-btn is-danger';
      del.textContent = '×';
      del.addEventListener('click', () => {
        app.state.gradientStops.splice(idx, 1);
        renderGradBuilder();
      });
      item.appendChild(del);
    }
    wrap.appendChild(item);
  });
}

function renderPresets() {
  const grid = $('presetGrid');
  grid.innerHTML = '';
  const filtered = app.presetCat === 'all'
    ? COLOR_PRESETS
    : COLOR_PRESETS.filter((p) => p.category === app.presetCat);

  for (const preset of filtered) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-card';
    btn.title = preset.stops.map((s) => `&${s}`).join(' → ');
    btn.innerHTML = `
      <span class="preset-bar" style="background:linear-gradient(90deg, ${preset.stops.join(', ')})"></span>
      <span class="preset-name">${escapeHtml(app.lang === 'en' ? preset.name : preset.nameRu)}</span>
    `;
    btn.addEventListener('click', () => {
      pushHistory();
      app.state.gradientStops = [...preset.stops];
      setSingleHex(preset.stops[0]);
      renderGradBuilder();
      if (app.state.type === 'TEXT' && app.state.lines[app.selectedLine] !== undefined) {
        app.state.lines[app.selectedLine] = applyGradientToLine(
          app.state.lines[app.selectedLine],
          preset.stops,
          app.state.colorFormat,
          true
        );
        renderLines();
        renderPreview();
        renderOutput();
      }
    });
    grid.appendChild(btn);
  }
}

function renderLines() {
  const list = $('linesList');
  const lines = app.state.lines;
  if (app.selectedLine >= lines.length) app.selectedLine = Math.max(0, lines.length - 1);
  $('linesCountBadge').textContent = String(lines.length);
  list.innerHTML = '';

  lines.forEach((raw, idx) => {
    const row = document.createElement('div');
    row.className = `line-row${idx === app.selectedLine ? ' is-selected' : ''}`;

    if (app.inlineEditIdx === idx) {
      const idxSpan = document.createElement('span');
      idxSpan.className = 'line-idx';
      idxSpan.textContent = String(idx + 1);

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'line-inline-input';
      input.value = stripFormatting(raw);
      input.spellcheck = false;

      const originalRaw = raw;
      let finished = false;
      const commitLive = () => {
        if (finished || !app.inlineEditStyle) return;
        const styled = reapplyLineStyle(input.value, app.inlineEditStyle, app.state.colorFormat);
        app.state.lines[idx] = styled;
        $('activeLineInput').value = styled;
        renderPreview();
        renderOutput();
      };

      const finish = (save = true) => {
        if (finished) return;
        if (save) {
          commitLive();
        } else {
          app.state.lines[idx] = originalRaw;
          $('activeLineInput').value = originalRaw;
          renderPreview();
          renderOutput();
        }
        finished = true;
        app.inlineEditIdx = -1;
        app.inlineEditStyle = null;
        renderLines();
      };

      input.addEventListener('input', commitLive);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          finish(true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          finish(false);
        }
      });
      input.addEventListener('blur', () => finish(true));

      row.append(idxSpan, input);
      list.appendChild(row);
      requestAnimationFrame(() => {
        input.focus();
        input.select();
      });
      return;
    }

    row.innerHTML = `
      <span class="line-idx">${idx + 1}</span>
      <span class="line-preview">${renderLineToHtml(raw, { mockPapi: app.mockPapi, textShadow: app.state.textShadow })}</span>
      <span class="line-actions">
        <button type="button" class="icon-btn" data-act="up" title="Up">↑</button>
        <button type="button" class="icon-btn" data-act="down" title="Down">↓</button>
        <button type="button" class="icon-btn" data-act="dup" title="Duplicate">⧉</button>
        <button type="button" class="icon-btn is-danger" data-act="del" title="Delete">×</button>
      </span>
    `;
    row.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]');
      if (btn) {
        e.stopPropagation();
        handleLineAction(btn.dataset.act, idx);
        return;
      }
      app.selectedLine = idx;
      renderLines();
      renderOutput();
    });
    row.addEventListener('dblclick', (e) => {
      if (e.target.closest('button[data-act]')) return;
      e.preventDefault();
      pushHistory();
      app.selectedLine = idx;
      app.inlineEditIdx = idx;
      app.inlineEditStyle = detectLineStyle(raw);
      playSound('glint', { pitch: 1.12 });
      renderLines();
      renderOutput();
    });
    list.appendChild(row);
  });

  $('activeLineNum').textContent = `#${app.selectedLine + 1}`;
  const ta = $('activeLineInput');
  const curVal = lines[app.selectedLine] ?? '';
  if (ta.value !== curVal) ta.value = curVal;
}

function handleLineAction(act, idx) {
  pushHistory();
  const lines = app.state.lines;
  if (act === 'up' && idx > 0) {
    [lines[idx - 1], lines[idx]] = [lines[idx], lines[idx - 1]];
    app.selectedLine = idx - 1;
  } else if (act === 'down' && idx < lines.length - 1) {
    [lines[idx + 1], lines[idx]] = [lines[idx], lines[idx + 1]];
    app.selectedLine = idx + 1;
  } else if (act === 'dup') {
    lines.splice(idx + 1, 0, lines[idx]);
    app.selectedLine = idx + 1;
  } else if (act === 'del' && lines.length > 1) {
    lines.splice(idx, 1);
    app.selectedLine = Math.max(0, Math.min(app.selectedLine, lines.length - 1));
  }
  renderLines();
  renderPreview();
  renderOutput();
}

function renderPreview() {
  const s = app.state;
  const stage = $('previewStage');
  const holo = $('previewHolo');
  const floorShadow = $('previewFloorShadow');

  const bgObj = PREVIEW_BACKDROPS.find((b) => b.id === app.backdrop) || PREVIEW_BACKDROPS[0];
  stage.className = `preview-stage${bgObj.id === 'wall' ? ' bg-wall' : ''}${bgObj.id === 'grid' ? ' bg-grid' : ''}`;
  if (bgObj.src) {
    stage.style.backgroundImage = `url('${bgObj.src}')`;
  } else {
    stage.style.backgroundImage = '';
  }
  holo.classList.toggle('is-clean-font', app.fontMode === 'clean');
  holo.classList.toggle('is-seethrough', Boolean(s.seeThrough));

  // Brightness simulation (dim slightly only when custom override is very low)
  if (s.brightnessOverride) {
    const level = Math.max(s.brightnessBlock, s.brightnessSky);
    const bright = 0.5 + (level / 15) * 0.62;
    holo.style.filter = `brightness(${bright.toFixed(2)})`;
  } else {
    holo.style.filter = '';
  }

  // Transform: scale + gentle translation + yaw/pitch + pointer drag tilt
  // Cap visual CSS scale gently so extreme values stay legible inside the preview viewport
  const rawSx = Number(s.scaleX || 1);
  const rawSy = Number(s.scaleY || 1);
  const sx = Math.max(0.45, Math.min(1.55, 1 + (rawSx - 1) * 0.62));
  const sy = Math.max(0.45, Math.min(1.55, 1 + (rawSy - 1) * 0.62));
  const tx = Number(s.translateX || 0) * 18;
  const ty = -Number(s.translateY || 0) * 18;
  const ry = Math.max(-45, Math.min(45, Number(s.yaw || 0) * 0.35 + app.tilt.ry));
  const rx = Math.max(-35, Math.min(35, -Number(s.pitch || 0) * 0.35 + app.tilt.rx));
  holo.style.transform = `translate(${tx}px, ${ty}px) rotateX(${rx}deg) rotateY(${ry}deg) scale(${sx}, ${sy})`;

  // Floor shadow
  const sr = Number(s.shadowRadius || 0);
  const ss = Number(s.shadowStrength ?? 1);
  if (sr > 0 && ss > 0) {
    floorShadow.style.opacity = String(Math.min(0.9, ss * 0.65));
    floorShadow.style.width = `${80 + sr * 48}px`;
  } else {
    floorShadow.style.opacity = '0';
  }

  if (s.type === 'TEXT') {
    holo.style.background = getBackgroundCss(s);
    holo.style.textAlign = (s.textAlignment || 'CENTER').toLowerCase();
    holo.innerHTML = s.lines
      .map((line) => `<div class="mc-line">${renderLineToHtml(line, { mockPapi: app.mockPapi, textShadow: s.textShadow })}</div>`)
      .join('');
  } else if (s.type === 'BLOCK') {
    holo.style.background = 'transparent';
    const mat = BLOCK_MATERIALS.find((m) => m.id === s.blockMaterial) || BLOCK_MATERIALS[0];
    holo.innerHTML = `
      <div class="iso-cube-wrap">
        <div class="iso-cube" style="transform: rotateX(${-24 + app.tilt.rx}deg) rotateY(${38 + app.tilt.ry}deg)">
          <div class="iso-face iso-top" style="background:${mat.colorTop}"></div>
          <div class="iso-face iso-front" style="background:${mat.colorLeft}"></div>
          <div class="iso-face iso-right" style="background:${mat.colorRight}"></div>
          <div class="iso-face iso-back" style="background:${mat.colorRight}"></div>
          <div class="iso-face iso-left" style="background:${mat.colorLeft}"></div>
          <div class="iso-face iso-bottom" style="background:${mat.colorRight}"></div>
        </div>
        <span class="item-label" style="margin-top:1.15rem">${escapeHtml(s.blockMaterial || 'GRASS_BLOCK')}</span>
      </div>
    `;
  } else {
    holo.style.background = 'transparent';
    const mat = ITEM_MATERIALS.find((m) => m.id === s.itemMaterial) || ITEM_MATERIALS[0];
    holo.innerHTML = `
      <div class="item-showcase">
        <div class="item-glyph" style="color:${mat.tint}">${mat.glyph}</div>
        <span class="item-label">${escapeHtml(s.itemMaterial || 'NETHER_STAR')}</span>
      </div>
    `;
  }

  $('previewMetaLeft').textContent = `${s.type} · ${s.billboard} · ${Number(s.scaleX).toFixed(2)}×`;
}

function renderOutput() {
  const box = $('outputContainer');
  const warn = $('chatLimitWarn');
  const isYaml = app.outputMode === 'yaml';
  $('slashOptionWrap').hidden = isYaml;
  $('lineOpWrap').hidden = app.outputMode !== 'line';

  if (isYaml) {
    const yaml = generateYaml(app.state);
    box.innerHTML = `<pre class="yaml-pre">${escapeHtml(yaml)}</pre>`;
    $('outputCount').textContent = `YAML v2`;
    warn.hidden = true;
    return;
  }

  const cmds = generateCommands(app.state, {
    mode: app.outputMode,
    includeSlash: app.includeSlash,
    selectedLine: app.selectedLine,
    lineOp: app.lineOp,
  });

  $('outputCount').textContent = `${cmds.length} ${t('commandsCount')}`;

  let tooLongCount = 0;
  box.innerHTML = '';
  cmds.forEach((cmd) => {
    const over = cmd.length > 256;
    if (over) tooLongCount++;
    const row = document.createElement('div');
    row.className = `cmd-row${over ? ' is-too-long' : ''}`;
    const firstSpace = cmd.indexOf(' ');
    const head = firstSpace === -1 ? cmd : cmd.slice(0, firstSpace);
    const rest = firstSpace === -1 ? '' : cmd.slice(firstSpace);

    row.innerHTML = `
      <span class="cmd-text"><span class="tok-cmd">${escapeHtml(head)}</span>${escapeHtml(rest)}</span>
      <button type="button" class="cmd-copy" title="Copy">copy</button>
    `;
    row.querySelector('.cmd-copy').addEventListener('click', () => copyText(cmd));
    box.appendChild(row);
  });

  if (tooLongCount > 0) {
    warn.hidden = false;
    warn.textContent = `⚠ ${tooLongCount} ${t('chatLimitWarn')}`;
  } else {
    warn.hidden = true;
  }
}

function validateName() {
  const val = $('holoNameInput').value;
  const err = $('nameError');
  const txt = $('nameErrorText');
  const hint = $('nameHint');

  if (val.includes('.')) {
    err.hidden = false;
    hint.hidden = true;
    txt.textContent = t('nameInvalidDot');
  } else if (/\s/.test(val)) {
    err.hidden = false;
    hint.hidden = true;
    txt.textContent = t('nameInvalidSpace');
  } else {
    err.hidden = true;
    hint.hidden = false;
  }

  const clean = sanitizeId(val) || 'my_hologram';
  const perm = $('permHint');
  if (app.state.visibility === 'PERMISSION_REQUIRED') {
    perm.hidden = false;
    perm.textContent = `Permission: fancyholograms.viewhologram.${clean}`;
  } else {
    perm.hidden = true;
  }
}

function setSingleHex(hex) {
  const n = normalizeHex(hex);
  app.state.singleHex = n;
  $('singleColorPicker').value = n;
  $('singleColorHex').value = n;
  $('copyHexBtn').textContent = `&${n}`;
}

function insertAtCursor(token) {
  if (app.state.type !== 'TEXT') return;
  const ta = $('activeLineInput');
  const start = ta.selectionStart ?? ta.value.length;
  const end = ta.selectionEnd ?? ta.value.length;
  pushHistory();
  const next = ta.value.slice(0, start) + token + ta.value.slice(end);
  ta.value = next;
  app.state.lines[app.selectedLine] = next;
  ta.focus();
  ta.setSelectionRange(start + token.length, start + token.length);
  renderLines();
  renderPreview();
  renderOutput();
}

function syncAllUI() {
  const s = app.state;
  $('holoNameInput').value = s.name;
  $('cmdPrefixSelect').value = s.cmdPrefix;
  $('blockMaterialInput').value = s.blockMaterial || 'GRASS_BLOCK';

  // Type toggle
  document.querySelectorAll('#typeSelector .seg-item').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.type === s.type);
  });
  const isText = s.type === 'TEXT';
  $('linesSection').hidden = !isText;
  $('colorsSection').hidden = !isText;
  $('itemSection').hidden = s.type !== 'ITEM';
  $('blockSection').hidden = s.type !== 'BLOCK';

  // Color format
  document.querySelectorAll('#colorFormatTray .seg-item').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.cfmt === s.colorFormat);
  });
  setSingleHex(s.singleHex || '#f89d6a');
  renderGradBuilder();

  // Text params
  document.querySelectorAll('#alignmentTray .seg-item').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.align === s.textAlignment);
  });
  $('textShadowChk').checked = Boolean(s.textShadow);
  $('seeThroughChk').checked = Boolean(s.seeThrough);
  $('updateIntervalInput').value = s.updateTextInterval || 'never';

  // Background
  document.querySelectorAll('#bgModeTray .seg-item').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.bgmode === s.backgroundMode);
  });
  $('bgNamedWrap').hidden = s.backgroundMode !== 'named';
  $('bgColorWrap').hidden = s.backgroundMode !== 'hex' && s.backgroundMode !== 'argb';
  $('bgAlphaWrap').hidden = s.backgroundMode !== 'argb';
  $('bgNamedSelect').value = s.backgroundNamed || 'black';
  $('bgColorPicker').value = normalizeHex(s.backgroundColor);
  $('bgColorHexInput').value = normalizeHex(s.backgroundColor);
  $('bgAlphaRange').value = String(s.backgroundAlpha ?? 145);
  $('bgAlphaVal').textContent = `${s.backgroundAlpha ?? 145} / 255 (${Math.round(((s.backgroundAlpha ?? 145) / 255) * 100)}%)`;

  // Display params
  document.querySelectorAll('#billboardTray .seg-item').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.bb === s.billboard);
  });
  $('scaleUniformChk').checked = Boolean(s.scaleUniform);
  ['X', 'Y', 'Z'].forEach((axis) => {
    $(`scale${axis}Range`).value = String(s[`scale${axis}`]);
    $(`scale${axis}Num`).value = String(s[`scale${axis}`]);
    $(`trans${axis}Range`).value = String(s[`translate${axis}`]);
    $(`trans${axis}Num`).value = String(s[`translate${axis}`]);
  });
  $('shadowRadiusRange').value = String(s.shadowRadius);
  $('shadowRadiusVal').textContent = String(s.shadowRadius);
  $('shadowStrengthRange').value = String(s.shadowStrength);
  $('shadowStrengthVal').textContent = String(s.shadowStrength);
  $('brightnessOverrideChk').checked = Boolean(s.brightnessOverride);
  $('brightnessSliders').hidden = !s.brightnessOverride;
  $('brightBlockRange').value = String(s.brightnessBlock);
  $('brightBlockVal').textContent = String(s.brightnessBlock);
  $('brightSkyRange').value = String(s.brightnessSky);
  $('brightSkyVal').textContent = String(s.brightnessSky);

  // Position & Visibility
  document.querySelectorAll('#posModeTray .seg-item').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.pos === s.posMode);
  });
  $('posHereOpts').hidden = s.posMode !== 'here';
  $('posCoordsOpts').hidden = s.posMode !== 'coords';
  $('centerBlockChk').checked = Boolean(s.centerOnBlock);
  $('posWorldInput').value = s.world || 'world';
  $('posXInput').value = String(s.posX ?? 0);
  $('posYInput').value = String(s.posY ?? 64);
  $('posZInput').value = String(s.posZ ?? 0);
  $('yawRange').value = String(s.yaw ?? 0);
  $('yawVal').textContent = `${s.yaw ?? 0}°`;
  $('pitchRange').value = String(s.pitch ?? 0);
  $('pitchVal').textContent = `${s.pitch ?? 0}°`;

  document.querySelectorAll('#visibilityTray .seg-item').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.vis === s.visibility);
  });
  $('visDistInput').value = String(s.visibilityDistance ?? -1);
  $('linkedNpcInput').value = s.linkedNpc || '';

  validateName();
  renderLines();
  renderMaterialGrids();
  renderPreview();
  renderOutput();
  updateUndoRedoButtons();
}

function triggerRandomize() {
  const result = randomizeState(app.state, app.locks, app.randMode, app.lang);
  if (!result.changed) {
    playSound('bump');
    showToast(t('allLockedToast'));
    return;
  }
  pushHistory();
  app.state = result.state;
  playSound('wisp', { volume: 0.9 });
  syncAllUI();
  showToast(t('randomizedToast'));
}

function downloadFile(content, filename, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Polite GitHub stars fetch (non-blocking, silent fallback)
async function fetchGitHubStars() {
  try {
    const res = await fetch(`https://api.github.com/repos/${APP_META.repoOwner}/${APP_META.repoName}`);
    if (!res.ok) return;
    const data = await res.json();
    if (typeof data.stargazers_count === 'number') {
      const badge = $('starCount');
      badge.textContent = String(data.stargazers_count);
      badge.hidden = false;
    }
  } catch {
    // Ignore offline / rate-limit silently
  }
}

// Subtle obfuscated (&k) animation inside preview
function startObfuscatedLoop() {
  setInterval(() => {
    const nodes = document.querySelectorAll('.preview-holo .mc-obf');
    if (!nodes.length || document.hidden) return;
    nodes.forEach((el) => {
      const orig = el.dataset.orig || el.textContent;
      el.textContent = [...orig]
        .map((ch) => (ch === ' ' ? ' ' : OBF_CHARS[Math.floor(Math.random() * OBF_CHARS.length)]))
        .join('');
    });
  }, 95);
}

// Drag-to-tilt preview stage
function initPreviewTilt() {
  const stage = $('previewStage');
  let dragging = false;
  let startX = 0;
  let startY = 0;

  stage.addEventListener('pointerdown', (e) => {
    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    stage.setPointerCapture(e.pointerId);
  });

  stage.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    app.tilt.ry = Math.max(-28, Math.min(28, (e.clientX - startX) * 0.22));
    app.tilt.rx = Math.max(-20, Math.min(20, -(e.clientY - startY) * 0.2));
    renderPreview();
  });

  const end = () => {
    if (!dragging) return;
    dragging = false;
    app.tilt.rx = 0;
    app.tilt.ry = 0;
    renderPreview();
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
}

// 3D scroll-linked hero -> topbar title choreography + subtle card reveals
function initScrollChoreography() {
  const topbar = $('topbar');
  let ticking = false;

  const updateScroll = () => {
    const y = window.scrollY || window.pageYOffset || 0;
    const p = Math.max(0, Math.min(1, y / 220));
    document.documentElement.style.setProperty('--scroll-p', p.toFixed(4));
    if (topbar) topbar.classList.toggle('is-scrolled', y > 24);
    ticking = false;
  };

  window.addEventListener('scroll', () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(updateScroll);
    }
  }, { passive: true });
  updateScroll();

  // Gentle scroll reveal on cards
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.remove('is-pre');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.06, rootMargin: '0px 0px -24px 0px' });

    document.querySelectorAll('.reveal').forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.top > window.innerHeight * 0.95) {
        el.classList.add('is-pre');
        observer.observe(el);
      }
    });
  }
}

function bindEvents() {
  // Header
  $('themeToggle').addEventListener('click', () => {
    applyTheme(app.theme === 'light' ? 'dark' : 'light');
    playSound('toss');
  });
  $('langToggle').addEventListener('click', () => {
    applyLang(app.lang === 'ru' ? 'en' : 'ru');
    playSound('glint');
  });
  $('soundToggle').addEventListener('click', () => {
    setSoundEnabled(!isSoundEnabled());
    syncSoundToggle();
  });

  // Hero & tools
  $('heroRandomizeBtn').addEventListener('click', triggerRandomize);
  $('undoBtn').addEventListener('click', undo);
  $('redoBtn').addEventListener('click', redo);
  $('resetBtn').addEventListener('click', () => {
    pushHistory();
    app.state = DEFAULT_STATE();
    app.selectedLine = 0;
    syncAllUI();
  });
  $('shareBtn').addEventListener('click', () => {
    const hash = encodeStateToHash(app.state);
    const url = `${location.origin}${location.pathname}${hash}`;
    history.replaceState(null, '', hash);
    copyText(url, t('linkCopied'));
  });
  $('saveSlotBtn').addEventListener('click', () => {
    try {
      localStorage.setItem(STORAGE_SLOT_KEY, JSON.stringify(app.state));
      showToast(t('savedToast'));
    } catch {}
  });
  $('loadSlotBtn').addEventListener('click', () => {
    try {
      const raw = localStorage.getItem(STORAGE_SLOT_KEY);
      if (!raw) return showToast(t('noSlotToast'));
      pushHistory();
      app.state = { ...DEFAULT_STATE(), ...JSON.parse(raw) };
      syncAllUI();
      showToast(t('restoredToast'));
    } catch {}
  });

  // Preview controls
  $('fontMcBtn').addEventListener('click', () => {
    app.fontMode = 'mc';
    $('fontMcBtn').classList.add('is-active');
    $('fontCleanBtn').classList.remove('is-active');
    renderPreview();
  });
  $('fontCleanBtn').addEventListener('click', () => {
    app.fontMode = 'clean';
    $('fontCleanBtn').classList.add('is-active');
    $('fontMcBtn').classList.remove('is-active');
    renderPreview();
  });
  $('mockPapiBtn').addEventListener('click', () => {
    app.mockPapi = !app.mockPapi;
    $('mockPapiBtn').classList.toggle('is-active', app.mockPapi);
    playSound('glint');
    renderLines();
    renderPreview();
  });

  // Identity
  $('holoNameInput').addEventListener('input', (e) => {
    app.state.name = e.target.value;
    validateName();
    renderOutput();
  });
  $('fixNameBtn').addEventListener('click', () => {
    app.state.name = sanitizeId(app.state.name);
    $('holoNameInput').value = app.state.name;
    validateName();
    renderOutput();
  });
  document.querySelectorAll('#typeSelector .seg-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      pushHistory();
      app.state.type = btn.dataset.type;
      // Match FancyHolograms CreateCMD.java default billboard per type!
      app.state.billboard = app.state.type === 'TEXT' ? 'CENTER' : 'FIXED';
      syncAllUI();
    });
  });
  $('cmdPrefixSelect').addEventListener('change', (e) => {
    app.state.cmdPrefix = e.target.value;
    renderOutput();
  });

  // Randomizer mode
  document.querySelectorAll('#randModeTray .seg-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      app.randMode = btn.dataset.mode;
      document.querySelectorAll('#randModeTray .seg-item').forEach((b) => b.classList.toggle('is-active', b === btn));
    });
  });

  // Lines
  $('addLineBtn').addEventListener('click', () => {
    pushHistory();
    app.state.lines.push(`&#${normalizeHex(app.state.singleHex).slice(1)}New line`);
    app.selectedLine = app.state.lines.length - 1;
    renderLines();
    renderPreview();
    renderOutput();
  });
  $('activeLineInput').addEventListener('input', (e) => {
    app.state.lines[app.selectedLine] = e.target.value;
    renderLines();
    renderPreview();
    renderOutput();
  });
  $('smallCapsBtn').addEventListener('click', () => {
    pushHistory();
    app.state.lines[app.selectedLine] = toSmallCaps(app.state.lines[app.selectedLine]);
    renderLines();
    renderPreview();
    renderOutput();
  });
  $('stripTagsBtn').addEventListener('click', () => {
    pushHistory();
    app.state.lines[app.selectedLine] = stripFormatting(app.state.lines[app.selectedLine]);
    renderLines();
    renderPreview();
    renderOutput();
  });
  document.querySelectorAll('.fmt-key').forEach((btn) => {
    btn.addEventListener('click', () => {
      const isMM = app.state.colorFormat === 'minimessage';
      const map = {
        bold: isMM ? '<b>' : '&l',
        italic: isMM ? '<i>' : '&o',
        underline: isMM ? '<u>' : '&n',
        strike: isMM ? '<st>' : '&m',
        obf: isMM ? '<obf>' : '&k',
        reset: isMM ? '<reset>' : '&r',
      };
      insertAtCursor(map[btn.dataset.fmt] || '');
    });
  });

  // Block input
  $('blockMaterialInput').addEventListener('input', (e) => {
    app.state.blockMaterial = e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '');
    renderMaterialGrids();
    renderPreview();
    renderOutput();
  });

  // Colors
  document.querySelectorAll('#colorFormatTray .seg-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      app.state.colorFormat = btn.dataset.cfmt;
      document.querySelectorAll('#colorFormatTray .seg-item').forEach((b) => b.classList.toggle('is-active', b === btn));
    });
  });
  $('singleColorPicker').addEventListener('input', (e) => setSingleHex(e.target.value));
  $('singleColorHex').addEventListener('input', (e) => {
    const raw = e.target.value.replace(/^&/, '');
    if (/^#?[0-9a-fA-F]{6}$/.test(raw)) {
      const n = normalizeHex(raw);
      app.state.singleHex = n;
      $('singleColorPicker').value = n;
      $('copyHexBtn').textContent = `&${n}`;
    }
  });
  $('copyHexBtn').addEventListener('click', () => {
    const code = app.state.colorFormat === 'minimessage' ? `<${app.state.singleHex}>` : `&${app.state.singleHex}`;
    rememberColor(app.state.singleHex);
    copyText(code);
  });
  $('insertHexBtn').addEventListener('click', () => {
    const code = app.state.colorFormat === 'minimessage' ? `<${app.state.singleHex}>` : `&${app.state.singleHex}`;
    rememberColor(app.state.singleHex);
    insertAtCursor(code);
  });
  $('applySolidLineBtn').addEventListener('click', () => {
    pushHistory();
    rememberColor(app.state.singleHex);
    app.state.lines[app.selectedLine] = applySolidColor(
      app.state.lines[app.selectedLine],
      app.state.singleHex,
      app.state.colorFormat,
      true
    );
    renderLines();
    renderPreview();
    renderOutput();
  });
  $('addGradStopBtn').addEventListener('click', () => {
    if (app.state.gradientStops.length >= 5) return;
    app.state.gradientStops.push('#f89d6a');
    renderGradBuilder();
  });
  $('reverseGradBtn').addEventListener('click', () => {
    app.state.gradientStops.reverse();
    renderGradBuilder();
  });
  $('applyGradLineBtn').addEventListener('click', () => {
    pushHistory();
    app.state.lines[app.selectedLine] = applyGradientToLine(
      app.state.lines[app.selectedLine],
      app.state.gradientStops,
      app.state.colorFormat,
      true
    );
    renderLines();
    renderPreview();
    renderOutput();
  });
  $('applyGradAllBtn').addEventListener('click', () => {
    pushHistory();
    app.state.lines = applyGradientAcrossLines(app.state.lines, app.state.gradientStops, app.state.colorFormat);
    renderLines();
    renderPreview();
    renderOutput();
  });
  $('rollPaletteBtn').addEventListener('click', () => {
    const p = COLOR_PRESETS[Math.floor(Math.random() * COLOR_PRESETS.length)];
    pushHistory();
    app.state.gradientStops = [...p.stops];
    setSingleHex(p.stops[0]);
    renderGradBuilder();
    if (app.state.type === 'TEXT') {
      app.state.lines[app.selectedLine] = applyGradientToLine(
        app.state.lines[app.selectedLine],
        p.stops,
        app.state.colorFormat,
        true
      );
      renderLines();
      renderPreview();
      renderOutput();
    }
  });
  document.querySelectorAll('#presetCatFilter .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      app.presetCat = btn.dataset.cat;
      document.querySelectorAll('#presetCatFilter .chip-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderPresets();
    });
  });

  // Params tabs
  document.querySelectorAll('#paramTabs .tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.ptab;
      document.querySelectorAll('#paramTabs .tab-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
      ['text', 'display', 'position'].forEach((k) => {
        $(`ptab-${k}`).hidden = k !== id;
      });
    });
  });

  // Text params
  document.querySelectorAll('#alignmentTray .seg-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      app.state.textAlignment = btn.dataset.align;
      document.querySelectorAll('#alignmentTray .seg-item').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderPreview();
      renderOutput();
    });
  });
  $('textShadowChk').addEventListener('change', (e) => {
    app.state.textShadow = e.target.checked;
    renderLines();
    renderPreview();
    renderOutput();
  });
  $('seeThroughChk').addEventListener('change', (e) => {
    app.state.seeThrough = e.target.checked;
    renderPreview();
    renderOutput();
  });
  $('updateIntervalInput').addEventListener('input', (e) => {
    app.state.updateTextInterval = e.target.value.trim();
    renderOutput();
  });
  document.querySelectorAll('.interval-chips .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      app.state.updateTextInterval = btn.dataset.iv;
      $('updateIntervalInput').value = btn.dataset.iv;
      renderOutput();
    });
  });

  // Background
  document.querySelectorAll('#bgModeTray .seg-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      app.state.backgroundMode = btn.dataset.bgmode;
      syncAllUI();
    });
  });
  $('bgNamedSelect').addEventListener('change', (e) => {
    app.state.backgroundNamed = e.target.value;
    renderPreview();
    renderOutput();
  });
  $('bgColorPicker').addEventListener('input', (e) => {
    app.state.backgroundColor = e.target.value;
    $('bgColorHexInput').value = e.target.value;
    renderPreview();
    renderOutput();
  });
  $('bgColorHexInput').addEventListener('input', (e) => {
    if (/^#?[0-9a-fA-F]{6}$/.test(e.target.value.trim())) {
      const n = normalizeHex(e.target.value);
      app.state.backgroundColor = n;
      $('bgColorPicker').value = n;
      renderPreview();
      renderOutput();
    }
  });
  $('bgAlphaRange').addEventListener('input', (e) => {
    const a = Number(e.target.value);
    app.state.backgroundAlpha = a;
    $('bgAlphaVal').textContent = `${a} / 255 (${Math.round((a / 255) * 100)}%)`;
    renderPreview();
    renderOutput();
  });

  // Display params
  document.querySelectorAll('#billboardTray .seg-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      app.state.billboard = btn.dataset.bb;
      document.querySelectorAll('#billboardTray .seg-item').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderPreview();
      renderOutput();
    });
  });
  $('scaleUniformChk').addEventListener('change', (e) => {
    app.state.scaleUniform = e.target.checked;
    if (app.state.scaleUniform) {
      app.state.scaleY = app.state.scaleX;
      app.state.scaleZ = app.state.scaleX;
      syncAllUI();
    }
  });
  ['X', 'Y', 'Z'].forEach((axis) => {
    const updateScale = (val) => {
      const n = Math.max(0.1, Math.min(10, Number(val) || 1));
      if (app.state.scaleUniform) {
        app.state.scaleX = app.state.scaleY = app.state.scaleZ = n;
        ['X', 'Y', 'Z'].forEach((a) => {
          $(`scale${a}Range`).value = String(n);
          $(`scale${a}Num`).value = String(n);
        });
      } else {
        app.state[`scale${axis}`] = n;
        $(`scale${axis}Range`).value = String(n);
        $(`scale${axis}Num`).value = String(n);
      }
      renderPreview();
      renderOutput();
    };
    $(`scale${axis}Range`).addEventListener('input', (e) => updateScale(e.target.value));
    $(`scale${axis}Num`).addEventListener('input', (e) => updateScale(e.target.value));

    const updateTrans = (val) => {
      const n = Math.max(-20, Math.min(20, Number(val) || 0));
      app.state[`translate${axis}`] = n;
      $(`trans${axis}Range`).value = String(n);
      $(`trans${axis}Num`).value = String(n);
      renderPreview();
      renderOutput();
    };
    $(`trans${axis}Range`).addEventListener('input', (e) => updateTrans(e.target.value));
    $(`trans${axis}Num`).addEventListener('input', (e) => updateTrans(e.target.value));
  });

  $('shadowRadiusRange').addEventListener('input', (e) => {
    app.state.shadowRadius = Number(e.target.value);
    $('shadowRadiusVal').textContent = e.target.value;
    renderPreview();
    renderOutput();
  });
  $('shadowStrengthRange').addEventListener('input', (e) => {
    app.state.shadowStrength = Number(e.target.value);
    $('shadowStrengthVal').textContent = e.target.value;
    renderPreview();
    renderOutput();
  });
  $('brightnessOverrideChk').addEventListener('change', (e) => {
    app.state.brightnessOverride = e.target.checked;
    $('brightnessSliders').hidden = !e.target.checked;
    renderPreview();
    renderOutput();
  });
  $('brightBlockRange').addEventListener('input', (e) => {
    app.state.brightnessBlock = Number(e.target.value);
    $('brightBlockVal').textContent = e.target.value;
    renderPreview();
    renderOutput();
  });
  $('brightSkyRange').addEventListener('input', (e) => {
    app.state.brightnessSky = Number(e.target.value);
    $('brightSkyVal').textContent = e.target.value;
    renderPreview();
    renderOutput();
  });

  // Position & Visibility
  document.querySelectorAll('#posModeTray .seg-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      app.state.posMode = btn.dataset.pos;
      $('posHereOpts').hidden = app.state.posMode !== 'here';
      $('posCoordsOpts').hidden = app.state.posMode !== 'coords';
      document.querySelectorAll('#posModeTray .seg-item').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderOutput();
    });
  });
  $('centerBlockChk').addEventListener('change', (e) => {
    app.state.centerOnBlock = e.target.checked;
    renderOutput();
  });
  $('posWorldInput').addEventListener('input', (e) => {
    app.state.world = e.target.value.trim() || 'world';
    renderOutput();
  });
  ['X', 'Y', 'Z'].forEach((a) => {
    $(`pos${a}Input`).addEventListener('input', (e) => {
      app.state[`pos${a}`] = Number(e.target.value) || 0;
      renderOutput();
    });
  });
  $('yawRange').addEventListener('input', (e) => {
    app.state.yaw = Number(e.target.value);
    $('yawVal').textContent = `${e.target.value}°`;
    renderPreview();
    renderOutput();
  });
  $('pitchRange').addEventListener('input', (e) => {
    app.state.pitch = Number(e.target.value);
    $('pitchVal').textContent = `${e.target.value}°`;
    renderPreview();
    renderOutput();
  });
  document.querySelectorAll('#visibilityTray .seg-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      app.state.visibility = btn.dataset.vis;
      document.querySelectorAll('#visibilityTray .seg-item').forEach((b) => b.classList.toggle('is-active', b === btn));
      validateName();
      renderOutput();
    });
  });
  $('visDistInput').addEventListener('input', (e) => {
    app.state.visibilityDistance = Number(e.target.value);
    renderOutput();
  });
  $('linkedNpcInput').addEventListener('input', (e) => {
    app.state.linkedNpc = e.target.value;
    renderOutput();
  });

  // Output panel
  document.querySelectorAll('.output-panel .tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      app.outputMode = btn.dataset.out;
      document.querySelectorAll('.output-panel .tab-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
      renderOutput();
    });
  });
  $('includeSlashChk').addEventListener('change', (e) => {
    app.includeSlash = e.target.checked;
    renderOutput();
  });
  $('lineOpSelect').addEventListener('change', (e) => {
    app.lineOp = e.target.value;
    renderOutput();
  });
  $('copyAllBtn').addEventListener('click', () => {
    if (app.outputMode === 'yaml') {
      copyText(generateYaml(app.state));
    } else {
      const cmds = generateCommands(app.state, {
        mode: app.outputMode,
        includeSlash: app.includeSlash,
        selectedLine: app.selectedLine,
        lineOp: app.lineOp,
      });
      copyText(cmds.join('\n'));
    }
  });
  $('downloadTxtBtn').addEventListener('click', () => {
    const id = sanitizeId(app.state.name) || 'hologram';
    const cmds = generateCommands(app.state, {
      mode: app.outputMode === 'yaml' ? 'full' : app.outputMode,
      includeSlash: app.includeSlash,
      selectedLine: app.selectedLine,
      lineOp: app.lineOp,
    });
    downloadFile(cmds.join('\n') + '\n', `${id}_commands.txt`);
  });
  $('downloadYamlBtn').addEventListener('click', () => {
    const id = sanitizeId(app.state.name) || 'hologram';
    downloadFile(generateYaml(app.state) + '\n', `${id}.yml`, 'text/yaml;charset=utf-8');
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      e.preventDefault();
      undo();
    } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
      e.preventDefault();
      redo();
    }
  });
}

function init() {
  // Stamp version strictly in footer
  $('footerVersion').textContent = `v${APP_META.version}`;

  // Restore URL hash state if shared
  const shared = decodeStateFromHash(location.hash);
  if (shared) {
    app.state = { ...DEFAULT_STATE(), ...shared };
  }

  loadRecentColors();
  renderLegacySwatches();
  renderPapiChips();
  renderNamedBgOptions();
  renderRecentColors();

  // Initialize breathing embers + ASCII glitch canvas
  app.bgController = initBackgroundCanvas($('bgCanvas'));

  applyTheme(app.theme);
  applyLang(app.lang);
  bindEvents();
  initPreviewTilt();
  initScrollChoreography();
  syncAllUI();
  startObfuscatedLoop();
  fetchGitHubStars();

  if (shared) {
    showToast(t('restoredToast'));
  }
}

init();
