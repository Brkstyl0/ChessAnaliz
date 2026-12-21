import { useState } from 'react';
import { navigate } from '../App';
import { getRecentUsers, getArchives, getMonthGames, gameId, isSupported } from '../lib/chesscom';
import { importGame, lichessGames, sample, saveStudy, useArchive } from '../lib/archive';
import { titleOf, type Study } from '../analysis/study';

export function HomePage() {
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'Chess.com' | 'Lichess' | 'PGN' | 'FEN'>('Chess.com');
  const [raw, setRaw] = useState('');
  const [color, setColor] = useState<'white' | 'black'>('white');
  const [choices, setChoices] = useState<Study[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const recent = getRecentUsers();
  const { last, reports, bookmarks } = useArchive();
  const local = mode === 'PGN' || mode === 'FEN';
  async function run(fn: () => Promise<void>) {
    const hash = location.hash;
    setError('');
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      if (location.hash === hash)
        setError(
          e instanceof Error && /[çğışöüİ]/i.test(e.message)
            ? e.message
            : 'Veri okunamadı. Biçimi veya bağlantını kontrol et.',
        );
    } finally {
      setBusy(false);
    }
  }
  async function open(s: Study) {
    const hash = location.hash;
    const key = await saveStudy(s);
    if (location.hash === hash) navigate('/study/' + key);
  }
  async function latest(user: string) {
    const hash = location.hash;
    for (const m of await getArchives(user, true)) {
      const game = (await getMonthGames(user, m.year, m.month, true)).find(isSupported);
      if (location.hash !== hash) return;
      if (game) {
        navigate('/g/' + encodeURIComponent(user) + '/' + m.year + '/' + m.month + '/' + gameId(game));
        return;
      }
    }
    throw new Error('Desteklenen bir oyun bulunamadı.');
  }
  async function submit() {
    if (local) return open(importGame(raw, mode, color));
    if (!name.trim()) throw new Error('Kullanıcı adını gir.');
    if (mode === 'Lichess') setChoices(await lichessGames(name));
    else navigate('/u/' + encodeURIComponent(name.trim().toLowerCase()));
  }
  return (
    <div className="home">
      <h1>Her oyundan bir şey öğren.</h1>
      <p className="muted">
        {local ? 'Kendi konumunu tahtada incele.' : mode + ' kullanıcı adını gir, oyunlarını birlikte inceleyelim.'}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(submit);
        }}
      >
        <div className="entry">
          <select
            aria-label="Oyun kaynağı"
            value={mode}
            onChange={(e) => {
              setMode(e.target.value as typeof mode);
              setChoices([]);
              setRaw('');
              setError('');
            }}
          >
            {['Chess.com', 'Lichess', 'PGN', 'FEN'].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
          {!local && (
            <input
              autoComplete="off"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setChoices([]);
              }}
              placeholder="Kullanıcı adı"
              aria-label={mode + ' kullanıcı adı'}
            />
          )}
          {mode === 'PGN' && (
            <select
              value={color}
              aria-label="Oynadığın renk"
              onChange={(e) => setColor(e.target.value as typeof color)}
            >
              <option value="white">Beyazım</option>
              <option value="black">Siyahım</option>
            </select>
          )}
          <button className="primary" disabled={busy}>
            {busy ? 'Yükleniyor…' : local ? 'İncele' : 'Oyunlarımı getir'}
          </button>
        </div>
        {local && (
          <textarea
            rows={mode === 'PGN' ? 5 : 2}
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            placeholder={mode + ' buraya yapıştır'}
            aria-label={mode}
          />
        )}
        {mode === 'PGN' && (
          <label className="import-file">
            PGN dosyası seç{' '}
            <input
              type="file"
              accept=".pgn,.txt"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void run(async () => setRaw(await file.text()));
              }}
            />
          </label>
        )}
      </form>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {choices.length > 0 ? (
        <div className="shelf">
          <h3>Son {choices.length} oyun</h3>
          {choices.map((s) => (
            <button key={s.game.id} onClick={() => run(() => open(s))}>
              {titleOf(s.game)} · {s.game.result} <small>{s.game.date}</small>
            </button>
          ))}
        </div>
      ) : (
        <>
          {mode === 'Chess.com' && recent.length > 0 && (
            <div className="chips">
              {recent.map((u) => (
                <button key={u} className="chip" onClick={() => navigate('/u/' + encodeURIComponent(u))}>
                  {u}
                </button>
              ))}
            </div>
          )}
          <div className="quick">
            {mode === 'Chess.com' && recent[0] && (
              <button disabled={busy} className="link" onClick={() => run(() => latest(recent[0]))}>
                Son maçımı analiz et · {recent[0]}
              </button>
            )}
            <button
              disabled={busy}
              className="link"
              onClick={() => run(() => open(importGame(sample, 'Örnek', 'white')))}
            >
              Örnek oyun incele
            </button>
          </div>
          {last && (
            <div className="shelf">
              <button onClick={() => navigate('/study/' + last.key + '/' + last.index)}>
                <span>
                  <small>Kaldığın yerden devam et</small>
                  {last.title}
                </span>{' '}
                →
              </button>
            </div>
          )}
          {(reports.length > 0 || bookmarks.length > 0) && (
            <a className="library-link" href="#/library">
              Çalışmalarım →
            </a>
          )}
        </>
      )}
    </div>
  );
}
