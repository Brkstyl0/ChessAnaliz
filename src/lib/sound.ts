// Gerçek ahşap satranç taşı ses kayıtları (public/sounds/Move.mp3 ve Capture.mp3).
// Web Audio AudioBuffer ile sıfır gecikmeli çalar (hızlı ok tuşu geçişlerinde takılmaz).

export type SoundKind = 'move' | 'capture' | 'castle';

let ctx: AudioContext | null = null;
const buffers: Partial<Record<'move' | 'capture', AudioBuffer>> = {};
let loading: Promise<void> | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!ctx) ctx = new AC();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

async function loadOne(c: AudioContext, key: 'move' | 'capture', file: string) {
  try {
    const res = await fetch(new URL(`sounds/${file}`, document.baseURI).href);
    if (!res.ok) return;
    buffers[key] = await c.decodeAudioData(await res.arrayBuffer());
  } catch {
    /* ses yüklenemezse sessizce geç */
  }
}

function ensureLoaded(c: AudioContext): Promise<void> {
  if (!loading) {
    loading = Promise.all([loadOne(c, 'move', 'Move.mp3'), loadOne(c, 'capture', 'Capture.mp3')]).then(() => undefined);
  }
  return loading;
}

function trigger(c: AudioContext, key: 'move' | 'capture', delaySec = 0, volume = 0.75) {
  const buf = buffers[key];
  if (!buf) return;
  const src = c.createBufferSource();
  src.buffer = buf;
  const gain = c.createGain();
  gain.gain.value = volume;
  src.connect(gain).connect(c.destination);
  src.start(c.currentTime + delaySec);
}

export function playSound(kind: SoundKind, enabled: boolean) {
  if (!enabled) return;
  const c = getCtx();
  if (!c) return;

  const run = () => {
    if (kind === 'capture') trigger(c, 'capture', 0, 0.85);
    else if (kind === 'castle') {
      trigger(c, 'move', 0, 0.7);
      trigger(c, 'move', 0.09, 0.75);
    } else {
      trigger(c, 'move', 0, 0.75);
    }
  };

  if (buffers.move && buffers.capture) run();
  else void ensureLoaded(c).then(run);
}

export function soundForSan(san: string): SoundKind {
  if (san.includes('x')) return 'capture';
  if (san.startsWith('O-O')) return 'castle';
  return 'move';
}
