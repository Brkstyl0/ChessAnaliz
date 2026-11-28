import { useState } from 'react';
import { DEPTHS, updateSettings, useSettings, type DepthLevel, type Theme } from '../lib/settings';
import { multiThreaded } from '../engine/engine';

const THEMES: { id: Theme; label: string }[] = [
  { id: 'system', label: 'Sistem' },
  { id: 'light', label: 'Açık' },
  { id: 'dark', label: 'Koyu' },
];

export function SettingsButton() {
  const [open, setOpen] = useState(false);
  const s = useSettings();
  return (
    <div className="settings">
      <button className="icon-btn" onClick={() => setOpen((o) => !o)} aria-label="Ayarlar" title="Ayarlar">
        ⚙
      </button>
      {open && (
        <>
          <div className="backdrop" onClick={() => setOpen(false)} />
          <div className="popover">
            <div className="popover-title">Tema</div>
            <div className="segmented">
              {THEMES.map((t) => (
                <button key={t.id} className={s.theme === t.id ? 'on' : ''} onClick={() => updateSettings({ theme: t.id })}>
                  {t.label}
                </button>
              ))}
            </div>
            <div className="popover-title" style={{ marginTop: 14 }}>
              Analiz derinliği
            </div>
            <div className="segmented">
              {(Object.keys(DEPTHS) as DepthLevel[]).map((k) => (
                <button key={k} className={s.depth === k ? 'on' : ''} onClick={() => updateSettings({ depth: k })}>
                  {DEPTHS[k].label}
                </button>
              ))}
            </div>
            <p className="muted small" style={{ marginBottom: 0 }}>
              Motor: Stockfish 19 (WASM) · {multiThreaded ? 'çok çekirdekli' : 'tek çekirdekli'}
            </p>
          </div>
        </>
      )}
    </div>
  );
}
