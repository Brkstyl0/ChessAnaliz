import { useEffect, useState } from 'react';
import { DEPTHS, updateSettings, useSettings, type DepthLevel, type Theme } from '../lib/settings';
import { multiThreaded } from '../engine/engine';
import { IconSettings } from './Icons';
import { playClassCue, playSound, stopCue } from '../lib/sound';

const THEMES: { id: Theme; label: string }[] = [
  { id: 'system', label: 'Sistem' },
  { id: 'light', label: 'Açık' },
  { id: 'dark', label: 'Koyu' },
];

export function SettingsButton() {
  const [open, setOpen] = useState(false);
  const s = useSettings();
  const [offline, setOffline] = useState('Çevrimdışı kullanım hazırlanıyor…');
  useEffect(() => {
    if (!import.meta.env.PROD) return;
    if (!('serviceWorker' in navigator)) {
      setOffline('Çevrimdışı kullanım desteklenmiyor.');
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      if (active) setOffline('Çevrimdışı kayıt bekleniyor. Bağlantını kontrol et.');
    }, 18000);
    void navigator.serviceWorker.ready.then(() => {
      clearTimeout(timer);
      if (active) setOffline('Çevrimdışı kullanıma hazır');
    });
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <div className="settings">
      <button
        className="icon-btn"
        onClick={() => setOpen((o) => !o)}
        aria-label="Ayarlar"
        aria-expanded={open}
        aria-haspopup="true"
        title="Ayarlar"
      >
        <IconSettings size={17} />
      </button>
      {open && (
        <>
          <div className="backdrop" onClick={() => setOpen(false)} />
          <div className="popover">
            <div className="popover-title">Tema</div>
            <div className="segmented">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  className={s.theme === t.id ? 'on' : ''}
                  onClick={() => updateSettings({ theme: t.id })}
                >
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
            <div className="popover-title" style={{ marginTop: 14 }}>
              Hamle sesleri
            </div>
            <div className="segmented">
              <button
                className={!s.cues ? 'on' : ''}
                aria-pressed={!s.cues}
                onClick={() => {
                  stopCue();
                  updateSettings({ cues: false });
                }}
              >
                Yalnız taş
              </button>
              <button
                className={s.cues ? 'on' : ''}
                aria-pressed={s.cues}
                onClick={() => updateSettings({ cues: true })}
              >
                Taş + ton
              </button>
            </div>
            {s.sound ? (
              <div className="cue-demo">
                {(['best', 'great', 'brilliant'] as const).map((cue, i) => (
                  <button
                    className="link"
                    key={cue}
                    onClick={() => {
                      playSound(s.cues ? 'move' : (['move', 'capture', 'castle'] as const)[i], true);
                      if (s.cues) playClassCue(cue);
                    }}
                  >
                    {s.cues ? ['★ En iyi', '! Çok iyi', '!! Harika'][i] : ['Hamle', 'Taş alma', 'Rok'][i]} ▶
                  </button>
                ))}
              </div>
            ) : (
              <p className="muted small">Ses kapalı</p>
            )}
            <p className="muted small" style={{ marginBottom: 0 }}>
              Motor: Stockfish 19 (WASM) · {multiThreaded ? 'çok çekirdekli' : 'tek çekirdekli'}
            </p>
            {import.meta.env.PROD && (
              <p className="small muted" role="status">
                {offline}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
