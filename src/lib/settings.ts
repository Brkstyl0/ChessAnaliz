import { useSyncExternalStore } from 'react';

export type DepthLevel = 'fast' | 'normal' | 'deep';
export type Theme = 'system' | 'light' | 'dark';

export interface Settings {
  depth: DepthLevel;
  theme: Theme;
  sound: boolean;
  cues: boolean;
}

export const DEPTHS: Record<DepthLevel, { label: string; depth: number; movetime: number }> = {
  fast: { label: 'Hızlı', depth: 14, movetime: 450 },
  normal: { label: 'Normal', depth: 17, movetime: 1000 },
  deep: { label: 'Derin', depth: 20, movetime: 2400 },
};

const KEY = 'settings:v1';
const defaults: Settings = { depth: 'normal', theme: 'system', sound: true, cues: true };

let current: Settings = (() => {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return defaults;
  }
})();
const listeners = new Set<() => void>();

const mq = typeof matchMedia !== 'undefined' ? matchMedia('(prefers-color-scheme: dark)') : null;

export function resolvedTheme(t: Theme = current.theme): 'light' | 'dark' {
  if (t === 'system') return mq?.matches ? 'dark' : 'light';
  return t;
}

function applyTheme() {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = resolvedTheme();
  }
}

applyTheme();
mq?.addEventListener('change', () => {
  if (current.theme === 'system') {
    applyTheme();
    listeners.forEach((l) => l());
  }
});

export function updateSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch };
  localStorage.setItem(KEY, JSON.stringify(current));
  applyTheme();
  listeners.forEach((l) => l());
}

export function toggleTheme() {
  updateSettings({ theme: resolvedTheme() === 'dark' ? 'light' : 'dark' });
}

export function toggleSound() {
  updateSettings({ sound: !current.sound });
}

export function useSettings(): Settings {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
}
