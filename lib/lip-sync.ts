/**
 * Lip-sync engine for the live doctor avatar.
 *
 * `SpeechLipSync` turns the PCM we are about to play into mouth poses stamped with the moment each
 * sound is *heard* (AudioContext time), so the face can never drift from the voice.
 * `TextLipSync` covers browser SpeechSynthesis, which exposes no audio, by deriving poses from the
 * text and re-aligning on word-boundary events.
 */

export interface MouthPose {
  /** Jaw / lip opening, 0 (lips together) to 1 (wide "aa") */
  open: number;
  /** Lip shape: +1 rounded ("oo"), -1 spread ("ee") */
  round: number;
  /** Voice loudness 0..1 relative to the speaker's own recent peak (drives head emphasis) */
  energy: number;
}

interface PoseFrame extends MouthPose {
  t: number;
}

export const REST_POSE: Readonly<MouthPose> = Object.freeze({ open: 0, round: 0, energy: 0 });

const clamp = (v: number, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);

const HOP_SECONDS = 0.01;
const WINDOW_SECONDS = 0.025;
/** Half-width of the smoothing kernel: blends neighbouring sounds (coarticulation) without adding lag */
const BLEND_SECONDS = 0.035;

const LPC_RATE = 8000;
const LPC_ORDER = 10;
/** Resonances wider than this are spectral tilt or noise, not formants */
const MAX_BANDWIDTH_HZ = 500;

const lowpassCache = new Map<number, Float64Array>();

/** Windowed-sinc low-pass so hiss above 4 kHz cannot alias onto the formants when decimating */
function lowpassFor(factor: number): Float64Array {
  let taps = lowpassCache.get(factor);
  if (!taps) {
    const half = factor * 6;
    const cutoff = 0.42 / factor;
    taps = Float64Array.from({ length: half * 2 + 1 }, (_, i) => {
      const m = i - half;
      const sinc = m === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * m) / (Math.PI * m);
      return sinc * (0.54 + 0.46 * Math.cos((Math.PI * m) / half));
    });
    lowpassCache.set(factor, taps);
  }
  return taps;
}

/** Roots of the monic polynomial z^n + c[1] z^(n-1) + ... + c[n] (Durand-Kerner) */
function polynomialRoots(c: Float64Array): { re: Float64Array; im: Float64Array } {
  const n = c.length - 1;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const angle = (2 * Math.PI * i) / n + 0.35;
    re[i] = 0.9 * Math.cos(angle);
    im[i] = 0.9 * Math.sin(angle);
  }
  for (let iter = 0; iter < 60; iter++) {
    let moved = 0;
    for (let i = 0; i < n; i++) {
      let pr = 1;
      let pi = 0;
      for (let k = 1; k <= n; k++) {
        const t = pr * re[i] - pi * im[i] + c[k];
        pi = pr * im[i] + pi * re[i];
        pr = t;
      }
      let dr = 1;
      let di = 0;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const xr = re[i] - re[j];
        const xi = im[i] - im[j];
        const t = dr * xr - di * xi;
        di = dr * xi + di * xr;
        dr = t;
      }
      const mag = dr * dr + di * di + 1e-30;
      const sr = (pr * dr + pi * di) / mag;
      const si = (pi * dr - pr * di) / mag;
      re[i] -= sr;
      im[i] -= si;
      moved = Math.max(moved, Math.abs(sr) + Math.abs(si));
    }
    if (moved < 1e-5) break;
  }
  return { re, im };
}

/** First two vocal-tract resonances: F1 tracks jaw opening, F2 tracks lip rounding vs. spreading */
export function estimateFormants(
  samples: Float32Array,
  sampleRate: number
): [number, number] | null {
  const factor = Math.max(1, Math.round(sampleRate / LPC_RATE));
  const rate = sampleRate / factor;
  const n = Math.floor(samples.length / factor);
  if (n < LPC_ORDER * 4) return null;

  // Decimate to ~8 kHz, pre-emphasise, window
  const taps = lowpassFor(factor);
  const half = (taps.length - 1) / 2;
  const x = new Float64Array(n);
  let prev = 0;
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (let k = 0; k < taps.length; k++) v += taps[k] * (samples[i * factor + k - half] ?? 0);
    x[i] = (v - 0.94 * prev) * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (n - 1)));
    prev = v;
  }

  // Autocorrelation + Levinson-Durbin
  const r = new Float64Array(LPC_ORDER + 1);
  for (let lag = 0; lag <= LPC_ORDER; lag++) {
    for (let i = lag; i < n; i++) r[lag] += x[i] * x[i - lag];
  }
  if (r[0] < 1e-9) return null;
  r[0] *= 1.0001;
  const a = new Float64Array(LPC_ORDER + 1);
  a[0] = 1;
  let err = r[0];
  for (let i = 1; i <= LPC_ORDER; i++) {
    let acc = r[i];
    for (let j = 1; j < i; j++) acc += a[j] * r[i - j];
    const k = -acc / err;
    for (let j = 1; j <= i >> 1; j++) {
      const lo = a[j];
      const hi = a[i - j];
      a[j] = lo + k * hi;
      a[i - j] = hi + k * lo;
    }
    a[i] = k;
    err *= 1 - k * k;
    if (err <= 0) return null;
  }

  const { re, im } = polynomialRoots(a);
  const formants: number[] = [];
  for (let i = 0; i < LPC_ORDER; i++) {
    if (im[i] <= 0) continue;
    const hz = (Math.atan2(im[i], re[i]) * rate) / (2 * Math.PI);
    const bandwidth = (-Math.log(Math.hypot(re[i], im[i])) * rate) / Math.PI;
    if (hz > 180 && hz < 3300 && bandwidth < MAX_BANDWIDTH_HZ) formants.push(hz);
  }
  formants.sort((p, q) => p - q);
  // Without a plausible F1 the frame is unvoiced or ambiguous: keep the previous mouth shape
  if (formants.length < 2 || formants[0] > 1000) return null;
  return [formants[0], formants[1]];
}

/** Time-ordered poses with zero-lag smoothing on read */
class PoseTimeline {
  private frames: PoseFrame[] = [];

  push(frame: PoseFrame) {
    this.frames.push(frame);
  }

  clear() {
    this.frames = [];
  }

  sample(t: number): MouthPose {
    let stale = 0;
    while (stale < this.frames.length && this.frames[stale].t < t - 0.5) stale++;
    if (stale > 100) {
      this.frames.splice(0, stale);
      stale = 0;
    }

    let open = 0;
    let round = 0;
    let energy = 0;
    let weight = 0;
    for (let i = stale; i < this.frames.length; i++) {
      const f = this.frames[i];
      if (f.t > t + BLEND_SECONDS) break;
      const w = 1 - Math.abs(f.t - t) / BLEND_SECONDS;
      if (w <= 0) continue;
      open += f.open * w;
      round += f.round * w;
      energy += f.energy * w;
      weight += w;
    }
    if (weight === 0) return REST_POSE;
    // Missing neighbours count as silence so the mouth eases shut at the end of a phrase
    const norm = Math.max(weight, BLEND_SECONDS / HOP_SECONDS);
    return { open: open / norm, round: round / norm, energy: energy / norm };
  }
}

export class SpeechLipSync {
  private timeline = new PoseTimeline();
  private pending = new Float32Array(0);
  private pendingStart = 0;
  private peakDb = -24;
  private lastF1 = 450;
  private lastF2 = 1400;

  /** Queue a mono chunk that is scheduled to start playing at `startTime` (seconds) */
  push(samples: Float32Array, sampleRate: number, startTime: number) {
    const expected = this.pendingStart + this.pending.length / sampleRate;
    if (this.pending.length === 0 || Math.abs(startTime - expected) > 0.002) {
      this.pending = samples.slice();
      this.pendingStart = startTime;
    } else {
      const joined = new Float32Array(this.pending.length + samples.length);
      joined.set(this.pending);
      joined.set(samples, this.pending.length);
      this.pending = joined;
    }

    const win = Math.round(WINDOW_SECONDS * sampleRate);
    const hop = Math.round(HOP_SECONDS * sampleRate);
    let offset = 0;
    while (offset + win <= this.pending.length) {
      const center = this.pendingStart + (offset + win / 2) / sampleRate;
      this.timeline.push({
        t: center,
        ...this.analyze(this.pending.subarray(offset, offset + win), sampleRate),
      });
      offset += hop;
    }
    this.pending = this.pending.slice(offset);
    this.pendingStart += offset / sampleRate;
  }

  /** Drop everything queued (barge-in / disconnect) */
  clear() {
    this.timeline.clear();
    this.pending = new Float32Array(0);
  }

  sample(time: number): MouthPose {
    return this.timeline.sample(time);
  }

  private analyze(frame: Float32Array, sampleRate: number): MouthPose {
    let sum = 0;
    let diff = 0;
    for (let i = 0; i < frame.length; i++) {
      sum += frame[i] * frame[i];
      if (i > 0) diff += (frame[i] - frame[i - 1]) ** 2;
    }
    const db = 10 * Math.log10(sum / frame.length + 1e-10);
    this.peakDb = Math.max(db, this.peakDb - 5 * HOP_SECONDS, -40);
    const energy = clamp((db - (this.peakDb - 26)) / 22);
    if (energy <= 0) return { open: 0, round: 0, energy: 0 };

    // Mean spectral frequency: hissy consonants (s, sh, f, t) keep the teeth nearly together
    const meanHz = (Math.sqrt(diff / (sum + 1e-10)) * sampleRate) / (2 * Math.PI);
    const hiss = clamp((meanHz - 2200) / 1500);

    const formants = hiss < 0.5 ? estimateFormants(frame, sampleRate) : null;
    if (formants) {
      this.lastF1 += (formants[0] - this.lastF1) * 0.6;
      // An open jaw cannot produce a very high F2; that reading is F3 with F2 missed
      if (formants[0] < 550 || formants[1] < 2100) {
        this.lastF2 += (formants[1] - this.lastF2) * 0.6;
      }
    }

    const jaw = clamp((this.lastF1 - 280) / 420);
    const spread = clamp((this.lastF2 - 1500) / 550) * (1 - 0.6 * jaw);
    const rounded = clamp((1250 - this.lastF2) / 400) * (1 - 0.75 * jaw);

    const vowelOpen = Math.pow(energy, 1.3) * (0.14 + 0.86 * jaw);
    return {
      open: vowelOpen * (1 - hiss) + 0.14 * hiss * energy,
      round: (rounded - spread * 0.8) * energy * (1 - hiss) - 0.35 * hiss * energy,
      energy,
    };
  }
}

type Sound = [open: number, round: number, seconds: number];

const LATIN_SOUNDS: [RegExp, Sound][] = [
  [/^(oo|ou|ow|ew|u|w)/, [0.3, 0.9, 0.1]],
  [/^(oa|au|aw|o)/, [0.55, 0.55, 0.11]],
  [/^(ee|ea|ie|i|y)/, [0.3, -0.7, 0.09]],
  [/^(ai|ay|ei|e)/, [0.42, -0.4, 0.09]],
  [/^(aa|a)/, [0.8, 0, 0.11]],
  [/^(mm|bb|pp|m|b|p)/, [0, 0, 0.075]],
  [/^(ff|ph|f|v)/, [0.07, -0.1, 0.07]],
  [/^(sh|ch|j)/, [0.16, 0.35, 0.08]],
  [/^(th|ss|s|z|x|c)/, [0.14, -0.3, 0.07]],
  [/^[\p{L}\p{M}]/u, [0.2, 0, 0.055]],
];

/**
 * Indic scripts share one layout (each Unicode block is a 0x80 shift of Devanagari), so a single
 * table covers Hindi, Bengali, Gujarati, Tamil, Telugu, Kannada, Malayalam, ...
 */
function indicSounds(code: number, nextCode: number): Sound[] | null {
  if (code < 0x0900 || code > 0x0d7f) return null;
  const c = (code - 0x0900) % 0x80;
  const next = nextCode >= 0x0900 && nextCode <= 0x0d7f ? (nextCode - 0x0900) % 0x80 : -1;
  if (c === 0x05 || c === 0x06 || c === 0x3e) return [[0.8, 0, 0.12]]; // a, aa
  if (c === 0x07 || c === 0x08 || c === 0x3f || c === 0x40) return [[0.3, -0.7, 0.1]]; // i
  if (c === 0x09 || c === 0x0a || c === 0x41 || c === 0x42) return [[0.3, 0.9, 0.1]]; // u
  if ((c >= 0x0d && c <= 0x10) || (c >= 0x45 && c <= 0x48)) return [[0.45, -0.4, 0.11]]; // e
  if ((c >= 0x11 && c <= 0x14) || (c >= 0x49 && c <= 0x4c)) return [[0.55, 0.6, 0.12]]; // o
  if (c >= 0x15 && c <= 0x39) {
    const consonant: Sound = c >= 0x2a && c <= 0x2e ? [0, 0, 0.075] : [0.18, 0, 0.055];
    const hasOwnVowel = next === 0x3c || (next >= 0x3e && next <= 0x4d);
    return hasOwnVowel ? [consonant] : [consonant, [0.45, 0, 0.07]]; // inherent schwa
  }
  return [];
}

export class TextLipSync {
  private sounds: { char: number; t: number; end: number; open: number; round: number }[] = [];
  private startedAt = 0;
  /** Real seconds per estimated second, learned from word boundaries */
  private stretch = 1;
  private anchor = { real: 0, est: 0 };
  private active = false;

  start(text: string, now: number) {
    this.sounds = [];
    let t = 0;
    const add = (char: number, [open, round, seconds]: Sound) => {
      this.sounds.push({ char, t, end: t + seconds, open, round });
      t += seconds;
    };

    const lower = text.toLowerCase();
    for (let i = 0; i < lower.length; ) {
      const ch = lower[i];
      const indic = indicSounds(lower.charCodeAt(i), lower.charCodeAt(i + 1));
      if (indic) {
        indic.forEach((s) => add(i, s));
        i++;
        continue;
      }
      if (/[.,!?;:।\n]/.test(ch)) {
        add(i++, [0, 0, 0.28]);
        continue;
      }
      if (/\d/.test(ch)) {
        add(i, [0.2, 0, 0.08]);
        add(i++, [0.5, 0, 0.2]);
        continue;
      }
      const rest = lower.slice(i, i + 2);
      const match = LATIN_SOUNDS.find(([re]) => re.test(rest));
      if (match) {
        add(i, match[1]);
        i += match[0].exec(rest)![0].length;
      } else {
        add(i++, [0.05, 0, 0.03]);
      }
    }

    this.startedAt = now;
    this.stretch = 1;
    this.anchor = { real: now, est: 0 };
    this.active = true;
  }

  /** Call from SpeechSynthesisUtterance.onboundary to snap back onto the real voice */
  boundary(charIndex: number, now: number) {
    const sound = this.sounds.find((s) => s.char >= charIndex);
    if (!this.active || !sound) return;
    if (sound.t > 0.4 && now - this.startedAt > 0.4) {
      this.stretch = clamp((now - this.startedAt) / sound.t, 0.5, 2);
    }
    this.anchor = { real: now, est: sound.t };
  }

  stop() {
    this.active = false;
  }

  sample(now: number): MouthPose {
    if (!this.active) return REST_POSE;
    const est = this.anchor.est + (now - this.anchor.real) / this.stretch;
    let open = 0;
    let round = 0;
    let weight = 0;
    for (const s of this.sounds) {
      if (s.end < est - 0.05) continue;
      if (s.t > est + 0.05) break;
      // Overlap of this sound with a 100 ms window centred on "now"
      const overlap = Math.min(s.end, est + 0.05) - Math.max(s.t, est - 0.05);
      if (overlap <= 0) continue;
      open += s.open * overlap;
      round += s.round * overlap;
      weight += overlap;
    }
    if (weight === 0) return REST_POSE;
    open /= 0.1;
    round /= 0.1;
    return { open, round, energy: clamp(open * 1.4) };
  }
}
