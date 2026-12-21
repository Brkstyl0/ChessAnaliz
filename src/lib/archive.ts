import { useEffect, useState } from 'react';
import { idbGet, idbSet, listByPrefix } from './idb';
import { studyKey, type Study, type Report, type Attempt, type Bookmark } from '../analysis/study';
import { loadPgn } from './game';
import { fenOf, posFromFen } from './chess';
import { parsePgn, makePgn } from 'chessops/pgn';

export const sample = `[White "Sen"]
[Black "Deniz"]
[Result "1-0"]

1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. d3 d6 5. Qxf7# 1-0`;

export async function saveStudy(s: Study) {
  const key = studyKey(s);
  if (!(await idbSet('study:' + key, s)))
    throw new Error('Oyun kaydedilemedi. Tarayıcının depolama iznini ve boş alanını kontrol et.');
  return key;
}

export function importGame(raw: string, mode: 'PGN' | 'FEN' | 'Örnek', color: 'white' | 'black'): Study {
  const value = raw.trim();
  if (!value) throw new Error('Bir oyun veya konum gir.');
  let pgn = value;
  if (mode === 'FEN') {
    const pos = posFromFen(value);
    color = pos.turn;
    pgn = '[SetUp "1"]\n[FEN "' + fenOf(pos) + '"]\n\n*';
  } else if (parsePgn(value).length !== 1) throw new Error('Tek bir oyun seç.');
  const game = loadPgn(pgn, mode === 'Örnek' ? 'sample-v1' : 'local-' + crypto.randomUUID(), true);
  if (!game.plies.length && mode !== 'FEN') throw new Error('Geçerli bir hamle bulunamadı.');
  if (game.white.name === '?') game.white.name = 'Beyaz';
  if (game.black.name === '?') game.black.name = 'Siyah';
  return { game, user: mode === 'Örnek' ? 'örnek' : 'yerel', source: mode, color };
}

export async function lichessGames(name: string) {
  const user = name.trim().toLowerCase();
  if (!/^[a-z0-9_-]{2,30}$/.test(user)) throw new Error('Lichess kullanıcı adını kontrol et.');
  const response = await fetch(
    'https://lichess.org/api/games/user/' +
      encodeURIComponent(user) +
      '?max=30&clocks=true&pgnInJson=true&opening=true&evals=false',
    { headers: { Accept: 'application/x-ndjson' } },
  );
  if (!response.ok)
    throw new Error(response.status === 429 ? 'Biraz bekleyip tekrar dene.' : 'Lichess oyunları alınamadı.');
  const text = await response.text();
  return readLichess(text, user);
}

export function readLichess(text: string, user: string) {
  const games: Study[] = [];
  if (text.trim().startsWith('<')) throw new Error('Lichess oyun verisi döndürmedi. PGN içe aktarabilirsin.');
  const list = text.trim().startsWith('[')
    ? parsePgn(text).map((p) => ({ pgn: makePgn(p), id: '', variant: '' }))
    : text
        .trim()
        .split(/\r?\n/)
        .filter(Boolean)
        .map((row) => JSON.parse(row) as { pgn?: string; id?: string; variant?: string });
  for (const item of list) {
    if (!item.pgn || (item.variant && !['standard', 'chess960', 'fromPosition'].includes(item.variant))) continue;
    const p = parsePgn(item.pgn)[0];
    if (!p) continue;
    const url = p.headers.get('Site') ?? '';
    const id = item.id || url.match(/^https:\/\/lichess\.org\/([\w-]{8})/)?.[1];
    if (!id || !/^[\w-]{8}$/.test(id) || p.headers.get('Result') === '*') continue;
    const game = loadPgn(item.pgn, 'li-' + id, true);
    if (!game.plies.length) continue;
    game.url = 'https://lichess.org/' + id;
    games.push({
      game,
      color: game.white.name.toLowerCase() === user ? 'white' : 'black',
      user: 'lichess:' + user,
      source: 'Lichess',
    });
  }
  if (!games.length) throw new Error('Desteklenen bir oyun bulunamadı. Kullanıcı adını kontrol et veya PGN içe aktar.');
  return games;
}

export function useArchive() {
  const [reports, setReports] = useState<Report[]>([]);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [tries, setTries] = useState<Record<string, Attempt>>({});
  const [last, setLast] = useState<{ key: string; title: string; index: number }>();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    Promise.all([
      listByPrefix<Report>('report:'),
      listByPrefix<Bookmark>('bookmark:'),
      listByPrefix<Attempt & { id: string }>('attempt:'),
      idbGet<typeof last>('last'),
    ]).then(([r, b, t, l]) => {
      if (!alive) return;
      setReports(r.sort((a, b) => b.date - a.date));
      setBookmarks(b);
      setTries(Object.fromEntries(t.map((a) => [a.id, a])));
      setLast(l);
      setReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);
  return { reports, bookmarks, tries, last, ready };
}
