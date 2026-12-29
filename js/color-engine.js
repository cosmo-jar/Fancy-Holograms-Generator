// Color & formatting engine matching FancyHolograms v2 (PaperColor / ChatColorHandler 8.1.1).
// Supports:
//   - &#RRGGBB (shorthand hex used by ChatColorHandler / HexParser)
//   - <#RRGGBB> (MiniMessage hex)
//   - <gradient:#a:#b:...></gradient> (multi-stop RGB interpolation)
//   - <rainbow></rainbow>
//   - Legacy &0-&f colors, &l bold, &o italic, &n underline, &m strike, &k obfuscated, &r reset
//   - MiniMessage tags: <b>/<bold>, <i>/<italic>, <u>/<underlined>, <st>/<strikethrough>, <obf>/<obfuscated>, <reset>, named colors
//   - PlaceholderAPI token highlighting or mock substitution

import { LEGACY_COLORS, NAMED_COLOR_MAP, PLACEHOLDERS } from './presets.js';

const LEGACY_MAP = Object.fromEntries(LEGACY_COLORS.map((c) => [c.code, c.hex]));
const PAPI_MOCK = Object.fromEntries(PLACEHOLDERS.map((p) => [p.token, p.mock]));

const SMALL_CAPS_MAP = {
  a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ꜰ', g: 'ɢ', h: 'ʜ', i: 'ɪ',
  j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ',
  s: 'ꜱ', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ',
};

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function normalizeHex(hex) {
  if (!hex) return '#ffffff';
  let h = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(h)) {
    h = h.split('').map((c) => c + c).join('');
  }
  if (/^[0-9a-fA-F]{6}$/.test(h)) {
    return '#' + h.toLowerCase();
  }
  return '#ffffff';
}

export function hexToRgb(hex) {
  const n = normalizeHex(hex).slice(1);
  return {
    r: parseInt(n.slice(0, 2), 16),
    g: parseInt(n.slice(2, 4), 16),
    b: parseInt(n.slice(4, 6), 16),
  };
}

export function rgbToHex(r, g, b) {
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

export function sampleGradient(stops, t) {
  const clean = (stops && stops.length ? stops : ['#ffffff']).map(normalizeHex);
  if (clean.length === 1) return clean[0];
  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (clean.length - 1);
  const idx = Math.min(clean.length - 2, Math.floor(scaled));
  const localT = scaled - idx;
  const a = hexToRgb(clean[idx]);
  const b = hexToRgb(clean[idx + 1]);
  return rgbToHex(
    a.r + (b.r - a.r) * localT,
    a.g + (b.g - a.g) * localT,
    a.b + (b.b - a.b) * localT
  );
}

export function hslToHex(h, s, l) {
  const hue = ((h % 360) + 360) % 360;
  const sat = s / 100;
  const lig = l / 100;
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;
  let r = 0, g = 0, b = 0;
  if (hue < 60) { r = c; g = x; }
  else if (hue < 120) { r = x; g = c; }
  else if (hue < 180) { g = c; b = x; }
  else if (hue < 240) { g = x; b = c; }
  else if (hue < 300) { r = x; b = c; }
  else { r = c; b = x; }
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

export function stripFormatting(input) {
  return String(input || '')
    .replace(/&#[0-9a-fA-F]{6}/g, '')
    .replace(/&x(&[0-9a-fA-F]){6}/gi, '')
    .replace(/&[0-9a-fk-or]/gi, '')
    .replace(/<\/?(gradient|rainbow|color|c|bold|b|italic|i|em|underlined|u|strikethrough|st|obfuscated|obf|reset|black|dark_blue|dark_green|dark_aqua|dark_red|dark_purple|gold|gray|dark_gray|blue|green|aqua|red|light_purple|yellow|white)(?::[^>]*)?>/gi, '')
    .replace(/<\/?#[0-9a-fA-F]{6}>/gi, '');
}

export function toSmallCaps(input) {
  // Preserve formatting tokens & placeholders while converting plain Latin text
  const tokenRegex = /(&#[0-9a-fA-F]{6}|&[0-9a-fk-or]|<[^>]+>|%[^%\s]+%)/g;
  return String(input || '')
    .split(tokenRegex)
    .map((part, idx) => {
      if (idx % 2 === 1) return part;
      return [...part].map((ch) => SMALL_CAPS_MAP[ch.toLowerCase()] || ch).join('');
    })
    .join('');
}

export function extractLeadingStyleCodes(line) {
  const styles = [];
  if (/&l|<(b|bold)>/i.test(line)) styles.push('l');
  if (/&o|<(i|em|italic)>/i.test(line)) styles.push('o');
  if (/&n|<(u|underlined)>/i.test(line)) styles.push('n');
  if (/&m|<(st|strikethrough)>/i.test(line)) styles.push('m');
  if (/&k|<(obf|obfuscated)>/i.test(line)) styles.push('k');
  return styles;
}

export function applySolidColor(line, hex, format = 'legacy_hex', preserveDecorations = true) {
  const cleanHex = normalizeHex(hex);
  const plain = stripFormatting(line);
  const styles = preserveDecorations ? extractLeadingStyleCodes(line) : [];
  if (format === 'minimessage') {
    const mmMap = { l: 'b', o: 'i', n: 'u', m: 'st', k: 'obf' };
    const open = styles.map((s) => `<${mmMap[s]}>`).join('');
    return `<${cleanHex}>${open}${plain}`;
  }
  const stylePrefix = styles.map((s) => `&${s}`).join('');
  return `&${cleanHex}${stylePrefix}${plain}`;
}

export function applyGradientToLine(line, stops, format = 'legacy_hex', preserveDecorations = true) {
  const cleanStops = (stops && stops.length ? stops : ['#ffffff']).map(normalizeHex);
  const plain = stripFormatting(line);
  const styles = preserveDecorations ? extractLeadingStyleCodes(line) : [];

  if (!plain.trim()) return line;
  if (cleanStops.length === 1) {
    return applySolidColor(line, cleanStops[0], format, preserveDecorations);
  }

  if (format === 'minimessage') {
    const mmMap = { l: 'b', o: 'i', n: 'u', m: 'st', k: 'obf' };
    const open = styles.map((s) => `<${mmMap[s]}>`).join('');
    const close = [...styles].reverse().map((s) => `</${mmMap[s]}>`).join('');
    return `<gradient:${cleanStops.join(':')}>${open}${plain}${close}</gradient>`;
  }

  // Legacy shorthand &#RRGGBB per visible character (keeps spaces/formatting clean)
  const chars = [...plain];
  const stylePrefix = styles.map((s) => `&${s}`).join('');
  const nonSpacePositions = chars
    .map((ch, idx) => (/\s/.test(ch) ? -1 : idx))
    .filter((idx) => idx !== -1);
  const total = Math.max(1, nonSpacePositions.length - 1);
  let visibleIdx = 0;

  let out = '';
  for (const ch of chars) {
    if (/\s/.test(ch)) {
      out += ch;
      continue;
    }
    const t = nonSpacePositions.length <= 1 ? 0 : visibleIdx / total;
    const hex = sampleGradient(cleanStops, t);
    out += `&${hex}${stylePrefix}${ch}`;
    visibleIdx++;
  }
  return out;
}

export function applyGradientAcrossLines(lines, stops, format = 'legacy_hex') {
  const count = Math.max(1, lines.length - 1);
  return lines.map((line, idx) => {
    const plain = stripFormatting(line).trim();
    if (!plain) return line;
    const t = lines.length <= 1 ? 0 : idx / count;
    const hex = sampleGradient(stops, t);
    return applySolidColor(line, hex, format, true);
  });
}

// Detect existing gradient / solid / legacy color + decorations on a line
// so double-click clean-text editing can seamlessly re-style new words!
export function detectLineStyle(rawLine) {
  const s = String(rawLine || '');
  const styles = extractLeadingStyleCodes(s);

  // MiniMessage <gradient:#a:#b:...>...
  const mmGrad = s.match(/<gradient:([^>]+)>/i);
  if (mmGrad) {
    const stops = mmGrad[1]
      .split(':')
      .map((p) => {
        const low = p.trim().toLowerCase();
        if (NAMED_COLOR_MAP[low]) return NAMED_COLOR_MAP[low];
        if (/^#?[0-9a-fA-F]{6}$/.test(low)) return normalizeHex(low);
        return null;
      })
      .filter(Boolean);
    if (stops.length >= 2) {
      return { kind: 'gradient', format: 'minimessage', stops, styles };
    }
  }

  // MiniMessage <rainbow>
  if (/<rainbow/i.test(s)) {
    return { kind: 'rainbow', format: 'minimessage', stops: [], styles };
  }

  // Multiple &#RRGGBB codes (likely per-character gradient!)
  const legacyHexMatches = [...s.matchAll(/&#([0-9a-fA-F]{6})/g)].map((m) => '#' + m[1].toLowerCase());
  if (legacyHexMatches.length >= 2) {
    const unique = [...new Set(legacyHexMatches)];
    if (unique.length >= 2) {
      // Sample up to 3 evenly spaced stops (start, mid, end) for a clean smooth gradient
      const stops = unique.length === 2
        ? [legacyHexMatches[0], legacyHexMatches[legacyHexMatches.length - 1]]
        : [
            legacyHexMatches[0],
            legacyHexMatches[Math.floor((legacyHexMatches.length - 1) / 2)],
            legacyHexMatches[legacyHexMatches.length - 1],
          ];
      return { kind: 'gradient', format: 'legacy_hex', stops, styles };
    }
  }

  // Single &#RRGGBB
  if (legacyHexMatches.length === 1) {
    return { kind: 'solid', format: 'legacy_hex', color: legacyHexMatches[0], styles };
  }

  // Single MiniMessage <#RRGGBB>
  const mmHex = s.match(/<#([0-9a-fA-F]{6})>/);
  if (mmHex) {
    return { kind: 'solid', format: 'minimessage', color: '#' + mmHex[1].toLowerCase(), styles };
  }

  // Leading legacy &0-&f color
  const legacyCol = s.match(/&([0-9a-fA-F])/);
  if (legacyCol && LEGACY_MAP[legacyCol[1].toLowerCase()]) {
    return { kind: 'legacy', format: 'legacy_hex', code: legacyCol[1].toLowerCase(), styles };
  }

  return { kind: 'none', format: 'legacy_hex', styles };
}

export function reapplyLineStyle(newPlainText, styleInfo, fallbackFormat = 'legacy_hex') {
  const plain = String(newPlainText ?? '');
  if (!plain.length) return '';
  if (!styleInfo || styleInfo.kind === 'none') {
    const stylePrefix = (styleInfo?.styles || []).map((c) => `&${c}`).join('');
    return stylePrefix + plain;
  }

  const fmt = styleInfo.format || fallbackFormat;
  const styles = styleInfo.styles || [];
  const mmMap = { l: 'b', o: 'i', n: 'u', m: 'st', k: 'obf' };

  if (styleInfo.kind === 'rainbow') {
    const open = styles.map((c) => `<${mmMap[c]}>`).join('');
    const close = [...styles].reverse().map((c) => `</${mmMap[c]}>`).join('');
    return `<rainbow>${open}${plain}${close}</rainbow>`;
  }

  if (styleInfo.kind === 'gradient' && styleInfo.stops?.length >= 2) {
    const base = applyGradientToLine(plain, styleInfo.stops, fmt, false);
    if (fmt === 'minimessage') {
      const open = styles.map((c) => `<${mmMap[c]}>`).join('');
      const close = [...styles].reverse().map((c) => `</${mmMap[c]}>`).join('');
      return open ? base.replace(/(<gradient:[^>]+>)/i, `$1${open}`).replace(/<\/gradient>/i, `${close}</gradient>`) : base;
    }
    const stylePrefix = styles.map((c) => `&${c}`).join('');
    return stylePrefix ? base.replace(/(&#[0-9a-fA-F]{6})/g, `$1${stylePrefix}`) : base;
  }

  if (styleInfo.kind === 'solid' && styleInfo.color) {
    if (fmt === 'minimessage') {
      const open = styles.map((c) => `<${mmMap[c]}>`).join('');
      return `<${styleInfo.color}>${open}${plain}`;
    }
    const stylePrefix = styles.map((c) => `&${c}`).join('');
    return `&${styleInfo.color}${stylePrefix}${plain}`;
  }

  if (styleInfo.kind === 'legacy' && styleInfo.code) {
    const stylePrefix = styles.map((c) => `&${c}`).join('');
    return `&${styleInfo.code}${stylePrefix}${plain}`;
  }

  return plain;
}

// Parse a single line into styled HTML spans matching PaperColor.handler().translate()
export function renderLineToHtml(rawLine, { mockPapi = false, textShadow = false } = {}) {
  let text = String(rawLine ?? '');
  if (mockPapi) {
    text = text.replace(/%[a-zA-Z0-9_]+%/g, (m) => PAPI_MOCK[m] ?? m);
  }

  // Normalize &x&R&R&G&G&B&B into &#RRGGBB
  text = text.replace(/&x(&[0-9a-fA-F]){6}/gi, (m) => {
    return '&#' + m.slice(2).replace(/&/g, '');
  });

  // Expand <gradient:...>...</gradient> and <rainbow>...</rainbow> into span-safe tokens
  // First tokenize linearly keeping a gradient stack
  const tokens = [];
  const tokenRe = /(&#[0-9a-fA-F]{6}|&[0-9a-fk-or]|<\/?gradient(?::[^>]+)?>|<\/?rainbow(?::[^>]+)?>|<\/?color(?::[^>]+)?>|<\/?c(?::[^>]+)?>|<\/?#[0-9a-fA-F]{6}>|<\/?(?:bold|b|italic|i|em|underlined|u|strikethrough|st|obfuscated|obf|reset|black|dark_blue|dark_green|dark_aqua|dark_red|dark_purple|gold|gray|dark_gray|blue|green|aqua|red|light_purple|yellow|white)>|%[a-zA-Z0-9_]+%)/gi;

  let last = 0;
  let m;
  while ((m = tokenRe.exec(text)) !== null) {
    if (m.index > last) {
      tokens.push({ kind: 'text', value: text.slice(last, m.index) });
    }
    tokens.push({ kind: 'tok', value: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) {
    tokens.push({ kind: 'text', value: text.slice(last) });
  }

  // First pass: resolve gradient/rainbow ranges over plain char indices
  const state = {
    color: '#ffffff',
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    obf: false,
  };

  // Helper to precompute gradient length for any opening gradient token
  function countCharsUntilClose(startIdx, tagName) {
    let len = 0;
    for (let i = startIdx + 1; i < tokens.length; i++) {
      const tk = tokens[i];
      if (tk.kind === 'tok' && tk.value.toLowerCase() === `</${tagName}>`) break;
      if (tk.kind === 'text') len += [...tk.value].length;
      if (tk.kind === 'tok' && tk.value.startsWith('%') && tk.value.endsWith('%')) {
        len += [...tk.value].length;
      }
    }
    return len;
  }

  let activeGrad = null; // { type, stops, total, pos }
  let html = '';

  function styleAttr(colorOverride) {
    const col = colorOverride || state.color;
    const dec = [];
    if (state.underline) dec.push('underline');
    if (state.strike) dec.push('line-through');
    const classes = ['mc-seg'];
    if (state.bold) classes.push('mc-bold');
    if (state.italic) classes.push('mc-italic');
    if (state.obf) classes.push('mc-obf');
    const styleParts = [`color:${col}`];
    if (dec.length) styleParts.push(`text-decoration:${dec.join(' ')}`);
    if (textShadow) styleParts.push(`text-shadow:0.085em 0.085em 0 rgba(0,0,0,0.68)`);
    return { cls: classes.join(' '), style: styleParts.join(';') };
  }

  function emitPlain(str, isPapi = false) {
    if (!str) return;
    if (activeGrad) {
      for (const ch of [...str]) {
        const t = activeGrad.total <= 1 ? 0 : activeGrad.pos / (activeGrad.total - 1);
        const col =
          activeGrad.type === 'rainbow'
            ? hslToHex(t * 320, 90, 62)
            : sampleGradient(activeGrad.stops, t);
        const { cls, style } = styleAttr(col);
        const extraCls = isPapi ? `${cls} mc-papi` : cls;
        html += `<span class="${extraCls}" style="${style}" data-orig="${escapeHtml(ch)}">${escapeHtml(ch)}</span>`;
        activeGrad.pos++;
      }
    } else {
      const { cls, style } = styleAttr();
      const extraCls = isPapi ? `${cls} mc-papi` : cls;
      html += `<span class="${extraCls}" style="${style}" data-orig="${escapeHtml(str)}">${escapeHtml(str)}</span>`;
    }
  }

  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    if (tk.kind === 'text') {
      emitPlain(tk.value, false);
      continue;
    }

    const raw = tk.value;
    const low = raw.toLowerCase();

    if (raw.startsWith('%') && raw.endsWith('%')) {
      emitPlain(raw, !mockPapi);
      continue;
    }

    // Legacy hex &#RRGGBB
    if (/^&#[0-9a-fA-F]{6}$/.test(raw)) {
      state.color = '#' + raw.slice(2).toLowerCase();
      state.bold = state.italic = state.underline = state.strike = state.obf = false;
      continue;
    }

    // Legacy &code
    if (/^&[0-9a-fk-or]$/i.test(raw)) {
      const c = raw[1].toLowerCase();
      if (LEGACY_MAP[c]) {
        state.color = LEGACY_MAP[c];
        state.bold = state.italic = state.underline = state.strike = state.obf = false;
      } else if (c === 'l') state.bold = true;
      else if (c === 'o') state.italic = true;
      else if (c === 'n') state.underline = true;
      else if (c === 'm') state.strike = true;
      else if (c === 'k') state.obf = true;
      else if (c === 'r') {
        state.color = '#ffffff';
        state.bold = state.italic = state.underline = state.strike = state.obf = false;
      }
      continue;
    }

    // MiniMessage hex <#RRGGBB>
    if (/^<#[0-9a-fA-F]{6}>$/.test(raw)) {
      state.color = raw.slice(1, -1).toLowerCase();
      continue;
    }
    if (/^<\/#[0-9a-fA-F]{6}>$/.test(raw)) {
      state.color = '#ffffff';
      continue;
    }

    // Gradient open/close
    if (low.startsWith('<gradient:')) {
      const inner = raw.slice(10, -1);
      const stops = inner.split(':').map((s) => {
        const sl = s.toLowerCase();
        if (NAMED_COLOR_MAP[sl]) return NAMED_COLOR_MAP[sl];
        if (/^#?[0-9a-fA-F]{6}$/.test(sl)) return normalizeHex(sl);
        return null;
      }).filter(Boolean);
      activeGrad = {
        type: 'gradient',
        stops: stops.length ? stops : ['#60a5fa', '#e879f9'],
        total: Math.max(1, countCharsUntilClose(i, 'gradient')),
        pos: 0,
      };
      continue;
    }
    if (low === '</gradient>') {
      activeGrad = null;
      continue;
    }

    // Rainbow open/close
    if (low.startsWith('<rainbow')) {
      activeGrad = {
        type: 'rainbow',
        stops: [],
        total: Math.max(1, countCharsUntilClose(i, 'rainbow')),
        pos: 0,
      };
      continue;
    }
    if (low === '</rainbow>') {
      activeGrad = null;
      continue;
    }

    // <color:...>
    if (low.startsWith('<color:') || low.startsWith('<c:')) {
      const val = raw.slice(raw.indexOf(':') + 1, -1).trim().toLowerCase();
      if (NAMED_COLOR_MAP[val]) state.color = NAMED_COLOR_MAP[val];
      else if (/^#?[0-9a-fA-F]{6}$/.test(val)) state.color = normalizeHex(val);
      continue;
    }
    if (low === '</color>' || low === '</c>') {
      state.color = '#ffffff';
      continue;
    }

    // MiniMessage named colors
    const tagBare = low.replace(/^<\/?/, '').replace(/>$/, '');
    const isClose = low.startsWith('</');

    if (NAMED_COLOR_MAP[tagBare]) {
      state.color = isClose ? '#ffffff' : NAMED_COLOR_MAP[tagBare];
      continue;
    }

    // MiniMessage styles
    if (tagBare === 'b' || tagBare === 'bold') state.bold = !isClose;
    else if (tagBare === 'i' || tagBare === 'em' || tagBare === 'italic') state.italic = !isClose;
    else if (tagBare === 'u' || tagBare === 'underlined') state.underline = !isClose;
    else if (tagBare === 'st' || tagBare === 'strikethrough') state.strike = !isClose;
    else if (tagBare === 'obf' || tagBare === 'obfuscated') state.obf = !isClose;
    else if (tagBare === 'reset') {
      state.color = '#ffffff';
      state.bold = state.italic = state.underline = state.strike = state.obf = false;
      activeGrad = null;
    }
  }

  return html || '&nbsp;';
}
