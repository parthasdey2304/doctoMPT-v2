import { describe, expect, test } from 'bun:test';
import { MouthPose, SpeechLipSync, TextLipSync } from '../lib/lip-sync';

const RATE = 24000;

/** Tiny formant synthesiser: 120 Hz pulse train through resonators at the vowel's formants */
function vowel(formants: number[], seconds: number, gain = 0.3): Float32Array {
  let x = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < x.length; i += RATE / 120) x[Math.floor(i)] = 1;
  for (const f of [...formants, 2900]) {
    const r = Math.exp((-Math.PI * 90) / RATE);
    const b1 = 2 * r * Math.cos((2 * Math.PI * f) / RATE);
    const b2 = -r * r;
    const y = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) {
      y[i] = x[i] + b1 * (y[i - 1] ?? 0) + b2 * (y[i - 2] ?? 0);
    }
    x = y;
  }
  // Glottal pulse (-12 dB/octave) plus lip radiation (+6 dB/octave)
  for (let i = 1; i < x.length; i++) x[i] += 0.95 * x[i - 1];
  const peak = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return x.map((v) => (v / peak) * gain);
}

function poseOf(samples: Float32Array): MouthPose {
  const sync = new SpeechLipSync();
  sync.push(samples, RATE, 0);
  return sync.sample(samples.length / RATE / 2);
}

describe('SpeechLipSync', () => {
  const aa = poseOf(vowel([730, 1150], 0.4));
  const ee = poseOf(vowel([280, 2250], 0.4));
  const oo = poseOf(vowel([310, 870], 0.4));

  test('"aa" opens the jaw far more than "ee" or "oo"', () => {
    expect(aa.open).toBeGreaterThan(0.6);
    expect(ee.open).toBeLessThan(aa.open * 0.6);
    expect(oo.open).toBeLessThan(aa.open * 0.6);
  });

  test('"oo" rounds the lips and "ee" spreads them', () => {
    expect(oo.round).toBeGreaterThan(0.3);
    expect(ee.round).toBeLessThan(-0.3);
  });

  test('mouth is shut before, between and after sounds', () => {
    const sync = new SpeechLipSync();
    const a = vowel([730, 1150], 0.3);
    const clip = new Float32Array(RATE);
    clip.set(a, 0);
    clip.set(a, Math.round(0.6 * RATE));
    sync.push(clip, RATE, 10);
    expect(sync.sample(9.5).open).toBe(0);
    expect(sync.sample(10.15).open).toBeGreaterThan(0.5);
    expect(sync.sample(10.45).open).toBeLessThan(0.05);
    expect(sync.sample(10.75).open).toBeGreaterThan(0.5);
    expect(sync.sample(11.5).open).toBe(0);
  });

  test('result does not depend on how the network slices the audio', () => {
    const clip = vowel([730, 1150], 0.5);
    const whole = new SpeechLipSync();
    whole.push(clip, RATE, 0);
    const sliced = new SpeechLipSync();
    for (let i = 0; i < clip.length; i += 431) {
      sliced.push(clip.subarray(i, i + 431), RATE, i / RATE);
    }
    for (const t of [0.1, 0.2, 0.3, 0.4]) {
      expect(sliced.sample(t).open).toBeCloseTo(whole.sample(t).open, 3);
    }
  });

  test('clear() shuts the mouth immediately on barge-in', () => {
    const sync = new SpeechLipSync();
    sync.push(vowel([730, 1150], 0.5), RATE, 0);
    sync.clear();
    expect(sync.sample(0.25).open).toBe(0);
  });
});

describe('TextLipSync', () => {
  const run = (text: string) => {
    const sync = new TextLipSync();
    sync.start(text, 0);
    return Array.from({ length: 60 }, (_, i) => sync.sample(i * 0.02));
  };

  test('vowels open and bilabials close', () => {
    const poses = run('mama papa');
    expect(Math.max(...poses.map((p) => p.open))).toBeGreaterThan(0.5);
    expect(poses[0].open).toBeLessThan(0.1);
  });

  test('handles Devanagari', () => {
    expect(Math.max(...run('नमस्ते').map((p) => p.open))).toBeGreaterThan(0.2);
    expect(Math.max(...run('तू').map((p) => p.round))).toBeGreaterThan(0.4);
  });

  test('word boundaries re-align the timeline', () => {
    const sync = new TextLipSync();
    sync.start('mmmmmmmm aaaa', 0);
    sync.boundary(9, 0.05);
    expect(sync.sample(0.15).open).toBeGreaterThan(0.6);
  });
});
