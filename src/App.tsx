import { useEffect, useState } from 'react';
import { PracticePage } from './pages/Practice';
import { LibraryPage } from './pages/Library';
import { HomePage } from './pages/Home';
import { GameListPage } from './pages/GameList';
import { AnalysisPage } from './pages/Analysis';
import { SettingsButton } from './components/Settings';
import { cancelPendingSounds } from './lib/sound';
import { IconMoon, IconSoundOff, IconSoundOn, IconSun } from './components/Icons';
import { resolvedTheme, toggleSound, toggleTheme, useSettings } from './lib/settings';

function useHash() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const f = () => setHash(location.hash);
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  return hash;
}

export const navigate = (path: string) => {
  location.hash = path;
};

export function App() {
  const hash = useHash();
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);

  let page: React.ReactNode;
  if (parts[0] === 'study' && parts[1]) {
    page = <AnalysisPage key={hash} id={parts[1]} start={Number(parts[2])||0} />;
  } else if (parts[0] === 'train' && parts[1]) {
    page = <PracticePage key={hash} id={parts[1]} index={Number(parts[2])} />;
  } else if (parts[0] === 'library') {
    page = <LibraryPage/>;
  } else if (parts[0] === 'u' && parts[1]) {
    page = <GameListPage key={parts[1]} user={parts[1]} year={parts[2] ? +parts[2] : undefined} month={parts[3] ? +parts[3] : undefined} />;
  } else if (parts[0] === 'g' && parts.length >= 5) {
    page = <AnalysisPage key={hash} user={parts[1]} year={+parts[2]} month={+parts[3]} id={parts[4]} />;
  } else {
    page = <HomePage />;
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-left">
          <a className="logo" href="#/">
            <span className="logo-mark">♞</span> ChessAnaliz
          </a>
          {parts[0] === 'g' && parts[1] && (
            <a
              className="back-link"
              href={`#/u/${encodeURIComponent(parts[1])}${parts[2] && parts[3] ? `/${parts[2]}/${parts[3]}` : ''}`}
              aria-label={`${parts[1]} maç geçmişine dön`}
            >
              ‹ {parts[1]}
            </a>
          )}
        </div>
        <div className="topbar-right">
          {parts.length > 0 && <HeaderSearch />}
          {parts.length>0&&parts[0]!=='library'&&<a className="back-link archive-link" href="#/library">Çalışmalarım</a>}
          <SoundToggle />
          <ThemeToggle />
          <SettingsButton />
        </div>
      </header>
      <main className="main">{page}</main>
    </div>
  );
}

function SoundToggle() {
  const s = useSettings();
  return (
    <button
      className="icon-btn"
      onClick={() => {
        if (s.sound) cancelPendingSounds();
        toggleSound();
      }}
      aria-label={s.sound ? 'Sesleri kapat' : 'Sesleri aç'}
      title={s.sound ? 'Sesleri kapat' : 'Sesleri aç'}
    >
      {s.sound ? <IconSoundOn size={17} /> : <IconSoundOff size={17} />}
    </button>
  );
}

function ThemeToggle() {
  const s = useSettings();
  const dark = resolvedTheme(s.theme) === 'dark';
  return (
    <button
      className="icon-btn"
      onClick={toggleTheme}
      aria-label={dark ? 'Açık moda geç' : 'Karanlık moda geç'}
      title={dark ? 'Açık moda geç' : 'Karanlık moda geç'}
    >
      {dark ? <IconSun size={17} /> : <IconMoon size={17} />}
    </button>
  );
}

function HeaderSearch() {
  const [v, setV] = useState('');
  return (
    <form
      className="header-search"
      onSubmit={(e) => {
        e.preventDefault();
        if (v.trim()) navigate(`/u/${encodeURIComponent(v.trim().toLowerCase())}`);
        setV('');
      }}
    >
      <input value={v} onChange={(e) => setV(e.target.value)} placeholder="Kullanıcı ara…" aria-label="Kullanıcı ara" />
    </form>
  );
}
