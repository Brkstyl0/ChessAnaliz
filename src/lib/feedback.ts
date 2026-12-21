import type { MoveClass } from '../analysis/review';

// Kısa, tok bir vuruş ve giderek yükselen, yumuşak notalar.
const notes = {
  excellent: [392],
  best: [392, 587.33],
  great: [440, 554.37, 659.25],
  brilliant: [392, 587.33, 783.99, 987.77],
  blunder: [196],
};
export type Cue = keyof typeof notes;

export function cueFor(cls: MoveClass, own: boolean): Cue | undefined {
  if (cls === 'blunder') return cls;
  if (own && (cls === 'excellent' || cls === 'best' || cls === 'great' || cls === 'brilliant')) return cls;
}

export function renderCue(cue: Cue, rate: number) {
  const pitches = notes[cue];
  const gap = cue === 'great' ? 0.095 : 0.078;
  const tail = pitches.length === 1 ? 0.24 : 0.38;
  const samples = new Float32Array(Math.ceil(rate * (tail + gap * (pitches.length - 1))));
  pitches.forEach((hz, index) => {
    const start = Math.round(rate * gap * index);
    const level = (cue === 'excellent' || cue === 'blunder' ? 0.055 : 0.085) * (1 - 0.09 * index);
    for (let i = start; i < samples.length; i++) {
      const t = (i - start) / rate;
      const phase = 2 * Math.PI * hz * t;
      const envelope = (1 - Math.exp(-330 * t)) * Math.exp((-7 * t) / tail);
      const overtone = 0.24 * Math.sin(2.01 * phase) * Math.exp(-32 * t);
      samples[i] += level * envelope * (Math.sin(phase) + overtone);
    }
  });
  return samples;
}
