// Exact command & YAML generator verified against FancyHolograms v2.13.1 source code.
// Checked against:
//   - HologramCMD.java
//   - CreateCMD.java, SetLineCMD.java, AddLineCMD.java, InsertBeforeCMD.java, InsertAfterCMD.java, RemoveLineCMD.java
//   - BackgroundCMD.java, BillboardCMD.java, ScaleCMD.java, TranslateCommand.java
//   - BrightnessCMD.java, ShadowRadiusCMD.java, ShadowStrengthCMD.java
//   - TextAlignmentCMD.java, TextShadowCMD.java, SeeThroughCMD.java, UpdateTextIntervalCMD.java
//   - MoveToCMD.java, MoveHereCMD.java, CenterCMD.java, RotateCMD.java, RotatePitchCMD.java
//   - VisibilityCMD.java, VisibilityDistanceCMD.java, LinkWithNpcCMD.java
//   - BlockCMD.java, ItemCMD.java, FlatFileHologramStorage.java

import { NAMED_COLOR_MAP } from './presets.js';
import { normalizeHex } from './color-engine.js';

function fmtFloat(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0';
  return Number(n.toFixed(3)).toString();
}

export function sanitizeId(raw) {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/\./g, '_');
}

export function formatBackgroundValue(state) {
  switch (state.backgroundMode) {
    case 'default':
      return null; // plugin default (semi-transparent black)
    case 'transparent':
      return 'transparent';
    case 'named':
      return state.backgroundNamed || 'black';
    case 'hex':
      return normalizeHex(state.backgroundColor).toLowerCase();
    case 'argb': {
      const a = Math.max(0, Math.min(255, Math.round(state.backgroundAlpha ?? 160)));
      const ah = a.toString(16).padStart(2, '0');
      const rgb = normalizeHex(state.backgroundColor).slice(1).toLowerCase();
      return `#${ah}${rgb}`;
    }
    default:
      return null;
  }
}

export function getBackgroundCss(state) {
  switch (state.backgroundMode) {
    case 'default':
      return 'rgba(0, 0, 0, 0.25)'; // Vanilla TextDisplay default
    case 'transparent':
      return 'transparent';
    case 'named': {
      const hex = NAMED_COLOR_MAP[state.backgroundNamed] || '#000000';
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      // FancyHolograms BackgroundCMD applies | 0xC8000000 (200/255 = 0.784)
      return `rgba(${r}, ${g}, ${b}, 0.784)`;
    }
    case 'hex':
      return normalizeHex(state.backgroundColor);
    case 'argb': {
      const hex = normalizeHex(state.backgroundColor);
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      const a = Math.max(0, Math.min(255, Number(state.backgroundAlpha ?? 160))) / 255;
      return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
    }
    default:
      return 'rgba(0, 0, 0, 0.25)';
  }
}

export function generateCommands(state, { mode = 'full', includeSlash = true, selectedLine = 0, lineOp = 'setLine' } = {}) {
  const p = includeSlash ? '/' : '';
  const cmd = state.cmdPrefix || 'holo';
  const id = sanitizeId(state.name) || 'my_hologram';
  const type = (state.type || 'TEXT').toUpperCase();
  const lines = [];

  if (mode === 'line') {
    if (type !== 'TEXT') {
      lines.push(`${p}${cmd} edit ${id} ${type === 'BLOCK' ? 'block ' + (state.blockMaterial || 'GRASS_BLOCK').toUpperCase() : 'item'}`);
      return lines;
    }
    const idx = Math.max(0, Math.min(state.lines.length - 1, selectedLine));
    const n = idx + 1;
    const text = state.lines[idx] ?? '';
    switch (lineOp) {
      case 'addLine':
        lines.push(`${p}${cmd} edit ${id} addLine ${text}`);
        break;
      case 'insertBefore':
        lines.push(`${p}${cmd} edit ${id} insertBefore ${n} ${text}`);
        break;
      case 'insertAfter':
        lines.push(`${p}${cmd} edit ${id} insertAfter ${n} ${text}`);
        break;
      case 'removeLine':
        lines.push(`${p}${cmd} edit ${id} removeLine ${n}`);
        break;
      default:
        lines.push(`${p}${cmd} edit ${id} setLine ${n} ${text}`);
    }
    return lines;
  }

  // Create command (only in full mode)
  if (mode === 'full') {
    lines.push(`${p}${cmd} create ${type.toLowerCase()} ${id}`);
  }

  // Position & rotation
  if (state.posMode === 'coords') {
    const yawPart = Number(state.yaw) !== 0 || Number(state.pitch) !== 0 ? ` ${fmtFloat(state.yaw)}` : '';
    const pitchPart = Number(state.pitch) !== 0 ? ` ${fmtFloat(state.pitch)}` : '';
    lines.push(`${p}${cmd} edit ${id} moveTo ${fmtFloat(state.posX)} ${fmtFloat(state.posY)} ${fmtFloat(state.posZ)}${yawPart}${pitchPart}`);
  } else {
    if (state.centerOnBlock) {
      lines.push(`${p}${cmd} edit ${id} center`);
    }
    if (Number(state.yaw) !== 0) {
      lines.push(`${p}${cmd} edit ${id} rotate ${fmtFloat(state.yaw)}`);
    }
    if (Number(state.pitch) !== 0) {
      lines.push(`${p}${cmd} edit ${id} rotatepitch ${fmtFloat(state.pitch)}`);
    }
  }

  // Type-specific commands
  if (type === 'TEXT') {
    if (state.lines.length > 0) {
      // FancyHolograms creates new text holo with 1 placeholder line -> setLine 1, then addLine for rest
      lines.push(`${p}${cmd} edit ${id} setLine 1 ${state.lines[0]}`);
      for (let i = 1; i < state.lines.length; i++) {
        lines.push(`${p}${cmd} edit ${id} addLine ${state.lines[i]}`);
      }
    }

    const bg = formatBackgroundValue(state);
    if (bg !== null) {
      lines.push(`${p}${cmd} edit ${id} background ${bg}`);
    } else if (mode === 'edit') {
      lines.push(`${p}${cmd} edit ${id} background default`);
    }

    if (state.textAlignment !== 'CENTER' || mode === 'edit') {
      lines.push(`${p}${cmd} edit ${id} textAlignment ${state.textAlignment}`);
    }
    if (state.textShadow || mode === 'edit') {
      lines.push(`${p}${cmd} edit ${id} textShadow ${state.textShadow}`);
    }
    if (state.seeThrough || mode === 'edit') {
      lines.push(`${p}${cmd} edit ${id} seeThrough ${state.seeThrough}`);
    }
    if (state.updateTextInterval && state.updateTextInterval !== 'never' && state.updateTextInterval !== '-1') {
      lines.push(`${p}${cmd} edit ${id} updateTextInterval ${state.updateTextInterval}`);
    }
  } else if (type === 'ITEM') {
    lines.push(`${p}${cmd} edit ${id} item`);
  } else if (type === 'BLOCK') {
    lines.push(`${p}${cmd} edit ${id} block ${(state.blockMaterial || 'GRASS_BLOCK').toUpperCase()}`);
  }

  // Display properties (default billboard: CENTER for TEXT, FIXED for ITEM/BLOCK)
  const defaultBillboard = type === 'TEXT' ? 'CENTER' : 'FIXED';
  if (state.billboard !== defaultBillboard) {
    lines.push(`${p}${cmd} edit ${id} billboard ${state.billboard}`);
  }

  const sx = Number(state.scaleX ?? 1);
  const sy = Number(state.scaleY ?? 1);
  const sz = Number(state.scaleZ ?? 1);
  if (sx !== 1 || sy !== 1 || sz !== 1) {
    if (sx === sy && sy === sz) {
      lines.push(`${p}${cmd} edit ${id} scale ${fmtFloat(sx)}`);
    } else {
      lines.push(`${p}${cmd} edit ${id} scale ${fmtFloat(sx)} ${fmtFloat(sy)} ${fmtFloat(sz)}`);
    }
  }

  const tx = Number(state.translateX ?? 0);
  const ty = Number(state.translateY ?? 0);
  const tz = Number(state.translateZ ?? 0);
  if (tx !== 0 || ty !== 0 || tz !== 0) {
    if (tx === ty && ty === tz) {
      lines.push(`${p}${cmd} edit ${id} translate ${fmtFloat(tx)}`);
    } else {
      lines.push(`${p}${cmd} edit ${id} translate ${fmtFloat(tx)} ${fmtFloat(ty)} ${fmtFloat(tz)}`);
    }
  }

  if (Number(state.shadowRadius ?? 0) !== 0) {
    lines.push(`${p}${cmd} edit ${id} shadowRadius ${fmtFloat(state.shadowRadius)}`);
  }
  if (Number(state.shadowStrength ?? 1) !== 1) {
    lines.push(`${p}${cmd} edit ${id} shadowStrength ${fmtFloat(state.shadowStrength)}`);
  }

  if (state.brightnessOverride) {
    lines.push(`${p}${cmd} edit ${id} brightness block ${Math.max(0, Math.min(15, Math.round(state.brightnessBlock ?? 15)))}`);
    lines.push(`${p}${cmd} edit ${id} brightness sky ${Math.max(0, Math.min(15, Math.round(state.brightnessSky ?? 15)))}`);
  }

  // Visibility
  if (state.visibility && state.visibility !== 'ALL') {
    lines.push(`${p}${cmd} edit ${id} visibility ${state.visibility}`);
  }
  if (Number(state.visibilityDistance ?? -1) > 0) {
    lines.push(`${p}${cmd} edit ${id} visibilityDistance ${Math.round(state.visibilityDistance)}`);
  }

  // Optional FancyNpcs link
  if (state.linkedNpc && state.linkedNpc.trim()) {
    lines.push(`${p}${cmd} edit ${id} linkWithNpc ${state.linkedNpc.trim()}`);
  }

  return lines;
}

function yamlStr(val) {
  const s = String(val ?? '');
  return `'${s.replace(/'/g, "''")}'`;
}

export function generateYaml(state) {
  const id = sanitizeId(state.name) || 'my_hologram';
  const type = (state.type || 'TEXT').toUpperCase();
  const bg = formatBackgroundValue(state);
  const out = [];

  out.push(`version: 2 # DO NOT CHANGE`);
  out.push(`holograms:`);
  out.push(`  ${id}:`);
  out.push(`    type: ${type}`);
  out.push(`    location:`);
  out.push(`      world: ${state.world || 'world'}`);
  out.push(`      x: ${fmtFloat(state.posX ?? 0)}`);
  out.push(`      y: ${fmtFloat(state.posY ?? 64)}`);
  out.push(`      z: ${fmtFloat(state.posZ ?? 0)}`);
  out.push(`      yaw: ${fmtFloat(state.yaw ?? 0)}`);
  out.push(`      pitch: ${fmtFloat(state.pitch ?? 0)}`);
  out.push(`    visibility_distance: ${Number(state.visibilityDistance ?? -1) > 0 ? Math.round(state.visibilityDistance) : -1}`);
  out.push(`    visibility: ${state.visibility || 'ALL'}`);
  out.push(`    persistent: true`);
  if (state.linkedNpc && state.linkedNpc.trim()) {
    out.push(`    linkedNpc: ${yamlStr(state.linkedNpc.trim())}`);
  }
  out.push(`    scale_x: ${fmtFloat(state.scaleX ?? 1)}`);
  out.push(`    scale_y: ${fmtFloat(state.scaleY ?? 1)}`);
  out.push(`    scale_z: ${fmtFloat(state.scaleZ ?? 1)}`);
  out.push(`    translation_x: ${fmtFloat(state.translateX ?? 0)}`);
  out.push(`    translation_y: ${fmtFloat(state.translateY ?? 0)}`);
  out.push(`    translation_z: ${fmtFloat(state.translateZ ?? 0)}`);
  out.push(`    shadow_radius: ${fmtFloat(state.shadowRadius ?? 0)}`);
  out.push(`    shadow_strength: ${fmtFloat(state.shadowStrength ?? 1)}`);
  if (state.brightnessOverride) {
    out.push(`    block_brightness: ${Math.max(0, Math.min(15, Math.round(state.brightnessBlock ?? 15)))}`);
    out.push(`    sky_brightness: ${Math.max(0, Math.min(15, Math.round(state.brightnessSky ?? 15)))}`);
  }
  if (state.billboard && state.billboard !== 'CENTER') {
    out.push(`    billboard: ${state.billboard.toLowerCase()}`);
  }

  if (type === 'TEXT') {
    out.push(`    text:`);
    for (const line of state.lines) {
      out.push(`    - ${yamlStr(line)}`);
    }
    out.push(`    text_shadow: ${Boolean(state.textShadow)}`);
    out.push(`    see_through: ${Boolean(state.seeThrough)}`);
    out.push(`    text_alignment: ${(state.textAlignment || 'CENTER').toLowerCase()}`);
    out.push(`    update_text_interval: ${parseIntervalToMs(state.updateTextInterval)}`);
    if (bg !== null) {
      out.push(`    background: ${yamlStr(bg)}`);
    }
  } else if (type === 'BLOCK') {
    out.push(`    block: ${(state.blockMaterial || 'GRASS_BLOCK').toUpperCase()}`);
  } else if (type === 'ITEM') {
    out.push(`    # Assign held item in-game with: /holo edit ${id} item`);
    out.push(`    item:`);
    out.push(`      ==: org.bukkit.inventory.ItemStack`);
    out.push(`      type: ${(state.itemMaterial || 'APPLE').toUpperCase()}`);
  }

  return out.join('\n');
}

function parseIntervalToMs(val) {
  const s = String(val || 'never').trim().toLowerCase();
  if (!s || s === 'never' || s === 'off' || s === 'none' || s === '-1') return -1;
  if (s.endsWith('ms')) {
    const n = parseInt(s.slice(0, -2), 10);
    return Number.isFinite(n) ? Math.max(-1, n) : -1;
  }
  if (s.endsWith('m')) {
    const n = parseInt(s.slice(0, -1), 10);
    return Number.isFinite(n) ? Math.max(-1, n * 60000) : -1;
  }
  if (s.endsWith('s')) {
    const n = parseInt(s.slice(0, -1), 10);
    return Number.isFinite(n) ? Math.max(-1, n * 1000) : -1;
  }
  const n = parseInt(s, 10);
  return Number.isFinite(n) ? Math.max(-1, n) : -1;
}

// URL hash sharing (pure static, no server needed!)
export function encodeStateToHash(state) {
  try {
    const json = JSON.stringify(state);
    const bytes = new TextEncoder().encode(json);
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return '#cfg=' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch {
    return '';
  }
}

export function decodeStateFromHash(hash) {
  try {
    if (!hash || !hash.startsWith('#cfg=')) return null;
    let b64 = hash.slice(5).replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}
