// Smart hologram style randomizer with independent parameter group locking.
// Groups: text, colors, textStyle, background, transform, display

import { COLOR_PRESETS, DECORATIONS, DIVIDERS, BLOCK_MATERIALS, ITEM_MATERIALS } from './presets.js';
import {
  stripFormatting,
  applyGradientToLine,
  applySolidColor,
  sampleGradient,
  toSmallCaps,
} from './color-engine.js';

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const randRange = (min, max) => min + Math.random() * (max - min);
const round2 = (n) => Math.round(n * 100) / 100;

const SAMPLE_COPY = {
  ru: [
    ['ДОБРО ПОЖАЛОВАТЬ', 'Привет, %player_name%!', 'Онлайн: %server_online%/%server_max_players%', 'Приятной игры на сервере'],
    ['МАГАЗИН СЕРВЕРА', 'Уникальные ранги и ключи', 'Скидка 20% по выходным', 'shop.example.com'],
    ['ЗОНА ВЫЖИВАНИЯ', 'Строй, исследуй, торгуй', 'Используй /rtp для старта'],
    ['ТОП ИГРОКОВ', '1. cosmo-jar — $950k', '2. Uzbek Prince — $640k', '3. Gandonio — $412k'],
    ['ПОРТАЛ НА АРЕНУ', 'Свободное PvP 1.21+', 'Готов к битве?'],
  ],
  en: [
    ['WELCOME ABOARD', 'Hey, %player_name%!', 'Online: %server_online%/%server_max_players%', 'Enjoy your stay'],
    ['SERVER STORE', 'Custom ranks & crates', '20% weekend sale active', 'shop.example.com'],
    ['SURVIVAL REALM', 'Build, explore, trade', 'Run /rtp to begin'],
    ['TOP PLAYERS', '1. cosmo-jar — $950k', '2. Uzbek Prince — $640k', '3. Gandonio — $412k'],
    ['ARENA PORTAL', 'Open PvP 1.21+', 'Ready to fight?'],
  ],
};

function pickPaletteForMode(mode) {
  let pool = COLOR_PRESETS;
  if (mode === 'neon') pool = COLOR_PRESETS.filter((p) => p.category === 'neon' || p.category === 'cool');
  else if (mode === 'minimal') pool = COLOR_PRESETS.filter((p) => p.category === 'mono' || p.category === 'cool');
  else if (mode === 'pastel') pool = COLOR_PRESETS.filter((p) => p.category === 'pastel');
  else if (mode === 'boldTitle') pool = COLOR_PRESETS.filter((p) => p.category === 'warm' || p.category === 'neon');
  if (!pool.length) pool = COLOR_PRESETS;
  const chosen = pick(pool);
  return Math.random() > 0.35 ? [...chosen.stops] : [...chosen.stops].reverse();
}

export function randomizeState(current, locks, mode = 'balanced', lang = 'ru') {
  const anyUnlocked = Object.values(locks).some((locked) => !locked);
  if (!anyUnlocked) return { changed: false, state: current };

  const next = JSON.parse(JSON.stringify(current));

  // 1. Colors / palette
  let palette = next.gradientStops?.length ? [...next.gradientStops] : ['#38bdf8', '#6366f1', '#e879f9'];
  if (!locks.colors) {
    palette = pickPaletteForMode(mode);
    next.gradientStops = palette;
    if (next.type === 'BLOCK') {
      next.blockMaterial = pick(BLOCK_MATERIALS).id;
    } else if (next.type === 'ITEM') {
      next.itemMaterial = pick(ITEM_MATERIALS).id;
    }
  }

  // 2. Text content (when unlocked!)
  if (!locks.text && next.type === 'TEXT') {
    const sample = pick(SAMPLE_COPY[lang] || SAMPLE_COPY.ru);
    next.lines = [...sample];
    if (mode === 'boldTitle' && next.lines.length >= 2 && Math.random() > 0.3) {
      next.lines.splice(1, 0, pick(DIVIDERS));
    }
  }

  // 3. Re-style lines respecting locks.text, locks.colors, locks.textStyle
  if (next.type === 'TEXT' && (!locks.colors || !locks.textStyle || !locks.text)) {
    const fmt = next.colorFormat || 'legacy_hex';
    const deco = !locks.textStyle && (mode === 'boldTitle' || mode === 'neon' || mode === 'chaos' || (mode === 'balanced' && Math.random() > 0.4))
      ? pick(DECORATIONS)
      : { left: '', right: '' };
    const useSmallCaps = !locks.textStyle && !locks.text && (mode === 'minimal' || (mode === 'balanced' && Math.random() > 0.65));

    // Decide alignment & text shadow if textStyle is unlocked
    if (!locks.textStyle) {
      next.textShadow = mode === 'minimal' ? Math.random() > 0.6 : mode === 'chaos' ? Math.random() > 0.3 : true;
      next.textAlignment = mode === 'minimal' ? pick(['CENTER', 'LEFT']) : mode === 'chaos' ? pick(['LEFT', 'CENTER', 'RIGHT']) : 'CENTER';
    }

    next.lines = next.lines.map((rawLine, idx) => {
      const isDivider = /^[&§87]?[━▬⎯•·┄\s-]+$/.test(stripFormatting(rawLine).trim());
      if (isDivider && stripFormatting(rawLine).trim().length > 0) {
        return rawLine;
      }

      let plain = stripFormatting(rawLine);
      if (locks.text) {
        // Keep exact words — never add/remove prefix glyphs or small-caps!
        plain = stripFormatting(rawLine);
      } else {
        // Strip previous decorative edges before adding new ones so they don't stack
        if (idx === 0) {
          plain = plain.replace(/^[✦»▎◆★\[▸♛⚡\s]+/, '').replace(/[✦«◆★\]◂♛⚡\s]+$/, '').trim();
          plain = `${deco.left}${plain}${deco.right}`;
        }
        if (useSmallCaps && idx > 0) {
          plain = toSmallCaps(plain);
        }
      }

      const activePalette = locks.colors
        ? (next.gradientStops || palette)
        : palette;

      if (locks.colors && locks.textStyle) {
        return rawLine;
      }

      // First line = hero title
      if (idx === 0) {
        const makeBold = !locks.textStyle
          ? (mode === 'minimal' ? false : true)
          : /(&l|<b>|<bold>)/i.test(rawLine);
        const makeItalic = !locks.textStyle && mode === 'chaos' && Math.random() > 0.65;
        const prefixStyle = (makeBold ? (fmt === 'minimessage' ? '<b>' : '&l') : '') + (makeItalic ? (fmt === 'minimessage' ? '<i>' : '&o') : '');

        if (!locks.colors) {
          const styled = applyGradientToLine(plain, activePalette, fmt, false);
          if (fmt === 'minimessage') {
            return prefixStyle ? `${prefixStyle}${styled}` : styled;
          }
          // Insert bold/italic right after each &#RRGGBB in gradient output
          return prefixStyle
            ? styled.replace(/(&#[0-9a-fA-F]{6})/g, `$1${prefixStyle}`)
            : styled;
        }
        return prefixStyle ? `${prefixStyle}${plain}` : plain;
      }

      // Secondary lines
      if (!locks.colors) {
        if (mode === 'minimal') {
          const tone = idx === 1 ? '#e2e8f0' : '#94a3b8';
          return applySolidColor(plain, tone, fmt, false);
        }
        if (mode === 'chaos') {
          return Math.random() > 0.45
            ? applyGradientToLine(plain, activePalette, fmt, false)
            : applySolidColor(plain, sampleGradient(activePalette, Math.random()), fmt, false);
        }
        if (idx === next.lines.length - 1 && Math.random() > 0.4) {
          return applySolidColor(plain, sampleGradient(activePalette, 0.8), fmt, false);
        }
        return applySolidColor(plain, idx === 1 ? '#f1f5f9' : '#cbd5e1', fmt, false);
      }

      return rawLine;
    });
  }

  // 4. Background
  if (!locks.background && next.type === 'TEXT') {
    if (mode === 'minimal') {
      next.backgroundMode = pick(['transparent', 'default']);
    } else if (mode === 'neon') {
      next.backgroundMode = pick(['argb', 'transparent']);
      next.backgroundColor = pick(['#090d16', '#0d111a', '#0f172a']);
      next.backgroundAlpha = Math.round(randRange(120, 200));
    } else if (mode === 'pastel') {
      next.backgroundMode = pick(['transparent', 'argb']);
      next.backgroundColor = '#1e1b2e';
      next.backgroundAlpha = Math.round(randRange(80, 150));
    } else if (mode === 'chaos') {
      next.backgroundMode = pick(['transparent', 'default', 'argb', 'hex']);
      next.backgroundColor = sampleGradient(palette, 0.15);
      next.backgroundAlpha = Math.round(randRange(60, 220));
    } else {
      next.backgroundMode = pick(['transparent', 'argb', 'default']);
      next.backgroundColor = '#0e1319';
      next.backgroundAlpha = Math.round(randRange(100, 185));
    }
  }

  // 5. Transform (scale, translate, yaw/pitch)
  if (!locks.transform) {
    const s =
      mode === 'boldTitle' ? round2(randRange(1.15, 1.55)) :
      mode === 'minimal' ? round2(randRange(0.85, 1.05)) :
      mode === 'chaos' ? round2(randRange(0.75, 1.8)) :
      round2(randRange(0.95, 1.35));
    next.scaleX = s;
    next.scaleY = mode === 'chaos' ? round2(randRange(0.75, 1.8)) : s;
    next.scaleZ = s;
    next.scaleUniform = next.scaleX === next.scaleY && next.scaleY === next.scaleZ;
    next.yaw = mode === 'chaos' ? Math.round(randRange(-30, 30)) : 0;
    next.pitch = mode === 'chaos' ? Math.round(randRange(-15, 15)) : 0;
  }

  // 6. Display properties
  if (!locks.display) {
    next.billboard = mode === 'minimal' ? pick(['CENTER', 'VERTICAL']) : pick(['CENTER', 'VERTICAL', 'FIXED']);
    next.seeThrough = mode === 'chaos' ? Math.random() > 0.65 : mode === 'neon' ? Math.random() > 0.75 : false;
    next.brightnessOverride = mode === 'neon' || mode === 'boldTitle' || Math.random() > 0.55;
    next.brightnessBlock = next.brightnessOverride ? Math.round(randRange(11, 15)) : 15;
    next.brightnessSky = next.brightnessOverride ? Math.round(randRange(12, 15)) : 15;
    next.shadowRadius = mode === 'boldTitle' || mode === 'neon' ? round2(randRange(0, 0.45)) : 0;
    next.shadowStrength = next.shadowRadius > 0 ? round2(randRange(0.4, 0.9)) : 1;
  }

  return { changed: true, state: next };
}
