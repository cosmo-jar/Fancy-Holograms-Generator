// Synthesized UI sound engine adapted from cabralorenzo/bencho (MIT License)
// Pure Web Audio API: zero external audio files, instant mobile response.

const SOUNDS = {
  // Subtle glint for tab/chip selection
  glint: [
    { hz: 2270, to: 2080, ms: 30, gain: 0.036, atk: 1, glide: 10 },
    { hz: 3370, to: 3100, ms: 26, gain: 0.026, atk: 1 },
    { hz: 4200, ms: 18, gain: 0.028, noise: 'bandpass', q: 1.2, atk: 1 },
  ],
  // Crisp soft pop for primary actions & adding lines
  plop: [
    { hz: 480, to: 300, glide: 18, ms: 23, gain: 0.06, atk: 1 },
    { hz: 600, to: 900, glide: 40, ms: 58, gain: 0.015, atk: 10 },
    { hz: 960, to: 600, glide: 18, ms: 18, gain: 0.014, atk: 1 },
  ],
  // Tactile mechanical double-click for lock/unlock toggles
  clack: [
    { hz: 2600, ms: 5, gain: 0.14, noise: 'bandpass', q: 0.6, atk: 0.5 },
    { hz: 95, to: 52, ms: 42, gain: 0.06, at: 2, atk: 2, glide: 12 },
  ],
  // Airy chime for copy success / share link / save
  paid: [
    { hz: 587, ms: 155, gain: 0.044, wave: 'sine', cut: 2600, atk: 5 },
    { hz: 880, ms: 380, gain: 0.038, wave: 'sine', cut: 2800, atk: 6, at: 85 },
    { hz: 1760, ms: 240, gain: 0.008, wave: 'sine', atk: 8, at: 90 },
  ],
  // Uplifting sparkle chord for randomize style
  landed: [
    { hz: 392, to: 587, ms: 110, gain: 0.022, wave: 'triangle', cut: 1600, atk: 20 },
    { hz: 784, ms: 115, gain: 0.032, wave: 'sine', cut: 2600, atk: 4, at: 60 },
    { hz: 1047, ms: 120, gain: 0.034, wave: 'sine', cut: 2800, atk: 4, at: 120 },
    { hz: 1319, ms: 400, gain: 0.036, wave: 'sine', cut: 3000, atk: 5, at: 175 },
  ],
  // Soft whoosh for theme switch & backdrop swap
  toss: [
    { hz: 1100, to: 520, ms: 145, gain: 0.026, q: 0.8, noise: 'bandpass', atk: 35, lin: true },
  ],
  // Subtle wisp for hover/minor switches
  wisp: [
    { hz: 660, to: 740, ms: 34, gain: 0.02, wave: 'sine' },
  ],
  // Gentle low bump for delete / warning / locked-all
  bump: [
    { hz: 208, to: 148, ms: 115, gain: 0.034, wave: 'sine', cut: 520, atk: 8 },
  ],
};

let ctx = null;
const noiseCache = new WeakMap();
let enabled = true;
try {
  const saved = localStorage.getItem('fhg_sound_v1');
  if (saved === '0') enabled = false;
} catch {}

function getNoise(c) {
  let b = noiseCache.get(c);
  if (!b) {
    b = c.createBuffer(1, Math.floor(c.sampleRate * 1.5), c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseCache.set(c, b);
  }
  return b;
}

export function isSoundEnabled() {
  return enabled;
}

export function setSoundEnabled(next) {
  enabled = Boolean(next);
  try {
    localStorage.setItem('fhg_sound_v1', enabled ? '1' : '0');
  } catch {}
  if (enabled) playSound('wisp', { volume: 0.9 });
}

export function playSound(name, { volume = 1, pitch = 1 } = {}) {
  if (!enabled || typeof window === 'undefined') return;
  const notes = SOUNDS[name];
  if (!notes) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    ctx ??= new AudioCtx();
    if (ctx.state === 'suspended') void ctx.resume();

    const now = ctx.currentTime + 0.005;
    for (const n of notes) {
      const t0 = now + (n.at ?? 0) / 1000;
      const t1 = t0 + n.ms / 1000;
      const tg = n.glide ? t0 + n.glide / 1000 : t1;

      let src;
      let head;
      if (n.noise) {
        const s = ctx.createBufferSource();
        s.buffer = getNoise(ctx);
        s.loop = true;
        const f = ctx.createBiquadFilter();
        f.type = n.noise;
        f.frequency.setValueAtTime(n.hz * pitch, t0);
        if (n.to) f.frequency.exponentialRampToValueAtTime(n.to * pitch, tg);
        if (n.q !== undefined) f.Q.value = n.q;
        s.connect(f);
        src = s;
        head = f;
      } else {
        const o = ctx.createOscillator();
        o.type = n.wave ?? 'sine';
        o.frequency.setValueAtTime(n.hz * pitch, t0);
        if (n.to) o.frequency.exponentialRampToValueAtTime(n.to * pitch, tg);
        src = o;
        head = o;
      }

      const g = ctx.createGain();
      const atk = Math.min((n.atk ?? 4) / 1000, (n.ms / 1000) * 0.6);
      const peak = Math.max(0.0002, (n.gain ?? 0.04) * volume);
      g.gain.setValueAtTime(0.0001, t0);
      if (n.lin) g.gain.linearRampToValueAtTime(peak, t0 + atk);
      else g.gain.exponentialRampToValueAtTime(peak, t0 + atk);
      g.gain.exponentialRampToValueAtTime(0.0001, t1);

      let tail = head;
      if (n.cut) {
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = n.cut;
        head.connect(f);
        tail = f;
      }
      tail.connect(g).connect(ctx.destination);
      if (n.noise) src.start(t0, Math.random() * 1.2);
      else src.start(t0);
      src.stop(t1 + 0.025);
    }
  } catch {
    // Ignore audio context errors silently
  }
}
