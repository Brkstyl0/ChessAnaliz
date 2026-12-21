import { renderCue, type Cue } from './feedback';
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

/** Tek kanala (tek kulağa) düşen veya dengesiz kayıtları her iki kulağa eşit (merkez) stereo buffer'a çevirir. */
function toCenteredStereo(c: AudioContext, buf: AudioBuffer): AudioBuffer {
  if (buf.numberOfChannels === 1) {
    const out = c.createBuffer(2, buf.length, buf.sampleRate);
    const mono = buf.getChannelData(0);
    out.copyToChannel(mono, 0);
    out.copyToChannel(mono, 1);
    return out;
  }
  const ch0 = buf.getChannelData(0);
  const ch1 = buf.getChannelData(1);
  let e0 = 0;
  let e1 = 0;
  for (let i = 0; i < buf.length; i += 8) {
    e0 += Math.abs(ch0[i]);
    e1 += Math.abs(ch1[i]);
  }
  // Kanallardan biri çok zayıfsa veya sessizse, aktif kanalları toplayıp iki kulağa eşit dağıt
  if (e0 === 0 || e1 === 0 || Math.min(e0, e1) / Math.max(e0, e1) < 0.35) {
    const out = c.createBuffer(2, buf.length, buf.sampleRate);
    const out0 = out.getChannelData(0);
    const out1 = out.getChannelData(1);
    const norm = e0 > 0 && e1 > 0 ? 0.5 : 1;
    for (let i = 0; i < buf.length; i++) {
      const s = (ch0[i] + ch1[i]) * norm;
      out0[i] = s;
      out1[i] = s;
    }
    return out;
  }
  return buf;
}

async function loadOne(c: AudioContext, key: 'move' | 'capture', file: string) {
  try {
    const res = await fetch(new URL(`sounds/${file}`, document.baseURI).href);
    if (!res.ok) return;
    const decoded = await c.decodeAudioData(await res.arrayBuffer());
    buffers[key] = toCenteredStereo(c, decoded);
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

function trigger(c: AudioContext, key: 'move' | 'capture', delaySec = 0, volume = 0.5) {
  const buf = buffers[key];
  if (!buf) return;
  const src = c.createBufferSource();
  src.buffer = buf;

  // Sert tiz tıklamaları yumuşatan alçak geçiren filtre
  const filter = c.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 3200;
  filter.Q.value = 0.5;

  const gain = c.createGain();
  gain.gain.value = volume;

  src.connect(filter).connect(gain).connect(c.destination);
  src.start(c.currentTime + delaySec);
}

export function playSound(kind: SoundKind, enabled: boolean) {
  const ticket = ++generation;
  stopCue();
  if (!enabled) return;
  const c = getCtx();
  if (!c) return;

  const run = () => {
    if (ticket !== generation) return;
    if (kind === 'capture') trigger(c, 'capture', 0, 0.55);
    else if (kind === 'castle') {
      trigger(c, 'move', 0, 0.45);
      trigger(c, 'move', 0.09, 0.5);
    } else {
      trigger(c, 'move', 0, 0.5);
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

const cueBuffers = new Map<Cue, AudioBuffer>();
let currentCue: GainNode | undefined;
let generation = 0;

export function cancelPendingSounds() {
  generation++;
  stopCue();
}

export function stopCue() {
  if (currentCue && ctx) {
    currentCue.gain.setTargetAtTime(0, ctx.currentTime, 0.008);
    currentCue = undefined;
  }
}

export function playClassCue(cue: Cue) {
  stopCue();
  const c = getCtx();
  if (!c) return;
  let buffer = cueBuffers.get(cue);
  if (!buffer) {
    const data = renderCue(cue, c.sampleRate);
    buffer = c.createBuffer(1, data.length, c.sampleRate);
    buffer.copyToChannel(data, 0);
    cueBuffers.set(cue, buffer);
  }
  const source = c.createBufferSource();
  source.buffer = buffer;
  currentCue = c.createGain();
  source.connect(currentCue).connect(c.destination);
  // Hızlı gezinirken sonraki taş sesi bu tonu başlamadan söndürür.
  source.start(c.currentTime + 0.14);
}
