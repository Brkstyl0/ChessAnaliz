// Chess.com Published-Data API istemcisi.
// - İstekler sırayla atılır (chess.com sıralı erişimde limit uygulamıyor).
// - Geçmiş aylar değişmediği için kalıcı cache'lenir; içinde bulunulan ay kısa süreli.
import { idbGet, idbSet } from './idb';

export interface CCPlayer {
  username: string;
  rating?: number;
  result: string;
}

export interface CCGame {
  uuid?: string;
  supplemental?: boolean;
  url: string;
  pgn?: string;
  time_control: string;
  time_class: string;
  rules: string;
  end_time: number;
  rated?: boolean;
  accuracies?: { white: number; black: number };
  initial_setup?: string;
  fen: string;
  white: CCPlayer;
  black: CCPlayer;
}

export interface MonthRef {
  year: number;
  month: number;
}

export interface CCProfile {
  username: string;
  name?: string;
  title?: string;
  avatar?: string;
  url?: string;
}

export interface CCStats {
  chess_rapid?: { last?: { rating?: number } };
  chess_blitz?: { last?: { rating?: number } };
  chess_bullet?: { last?: { rating?: number } };
  chess_daily?: { last?: { rating?: number } };
}

const BASE = 'https://api.chess.com/pub';
const SHORT_TTL = 2 * 60 * 1000;
const CURRENT_MONTH_TTL = 15 * 1000;

let chain: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const p = chain.then(fn, fn);
  chain = p.catch(() => undefined);
  return p;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson<T>(url: string, noStore = false): Promise<T> {
  return serial(async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      let res: Response;
      try {
        res = await fetch(url, {
          headers: { Accept: 'application/json' },
          ...(noStore ? { cache: 'no-store' as RequestCache } : {}),
        });
      } catch {
        throw new Error('Chess.com’a ulaşılamadı. İnternet bağlantını kontrol et.');
      }
      if (res.status === 429) {
        await sleep(1500 * (attempt + 1));
        continue;
      }
      if (res.status === 404) throw new Error('Kullanıcı bulunamadı.');
      if (!res.ok) throw new Error(`Chess.com hatası (${res.status}).`);
      return (await res.json()) as T;
    }
    throw new Error('Chess.com çok fazla istek nedeniyle yanıt vermiyor, biraz sonra tekrar dene.');
  });
}

interface Cached<T> {
  at: number;
  data: T;
}

async function cached<T>(key: string, ttl: number | null, load: () => Promise<T>): Promise<T> {
  const hit = await idbGet<Cached<T>>(key);
  if (hit && (ttl === null || Date.now() - hit.at < ttl || !navigator.onLine)) return hit.data;
  const data = await load();
  await idbSet(key, { at: Date.now(), data });
  return data;
}

const norm = (u: string) => u.trim().toLowerCase();

export async function getPlayerProfile(username: string): Promise<CCProfile | null> {
  const u = norm(username);
  try {
    return await cached(`cc:profile:${u}`, SHORT_TTL * 5, () =>
      getJson<CCProfile>(`${BASE}/player/${encodeURIComponent(u)}`),
    );
  } catch {
    return null;
  }
}

export async function getPlayerStats(username: string, fresh = false): Promise<CCStats | null> {
  const u = norm(username);
  try {
    return await cached(`cc:stats:${u}`, fresh ? 0 : SHORT_TTL * 2, () =>
      getJson<CCStats>(`${BASE}/player/${encodeURIComponent(u)}/stats`, fresh),
    );
  } catch {
    return null;
  }
}

export async function getArchives(username: string, fresh = false): Promise<MonthRef[]> {
  const u = norm(username);
  const data = await cached(`cc:archives:${u}`, fresh ? 0 : CURRENT_MONTH_TTL, () =>
    getJson<{ archives: string[] }>(`${BASE}/player/${encodeURIComponent(u)}/games/archives`, true),
  );
  return data.archives
    .map((url) => {
      const m = url.match(/\/(\d{4})\/(\d{2})$/);
      return m ? { year: +m[1], month: +m[2] } : null;
    })
    .filter((x): x is MonthRef => x !== null)
    .reverse(); // en yeni ay başta
}

function isPastMonth(year: number, month: number) {
  const now = new Date();
  const cy = now.getUTCFullYear();
  const cm = now.getUTCMonth() + 1;
  return year < cy || (year === cy && month < cm);
}

export async function getMonthGames(username: string, year: number, month: number, fresh = false): Promise<CCGame[]> {
  const u = norm(username);
  const mm = String(month).padStart(2, '0');
  const ttl = fresh ? 0 : isPastMonth(year, month) ? null : CURRENT_MONTH_TTL;
  const url = `${BASE}/player/${encodeURIComponent(u)}/games/${year}/${mm}`;
  const key = `cc:games:${u}:${year}-${mm}`;
  const data = await cached(key, ttl, async () => {
    const current = !isPastMonth(year, month);
    const archive = await getJson<{ games: CCGame[] }>(url, current || fresh);
    if (!current && !fresh) return archive;
    // Chess.com'un JSON ve PGN arşivleri farklı zamanlarda güncellenebiliyor.
    const previous = await idbGet<Cached<{games: CCGame[]}>>(key);
    const pgn = await serial(async () => {
      const res = await fetch(url + '/pgn', { cache: 'no-store', signal: AbortSignal.timeout(6000) });
      return res.ok ? res.text() : '';
    }).catch(() => '');
    return { games: mergeArchive(archive.games, pgn, previous?.data.games) };
  });
  return [...data.games].sort((a, b) => b.end_time - a.end_time);
}

export function mergeArchive(games: CCGame[], pgn: string, previous: CCGame[] = []) {
  const result = [...games];
  const seen = new Set(games.flatMap(g => [g.uuid, gameId(g)]));
  for (const g of previous) {
    if (g.supplemental && g.uuid && !seen.has(g.uuid)) {
      result.push(g);
      seen.add(g.uuid);
    }
  }
  for (const raw of pgn.split(/(?=^\[Event ")/m)) {
    const h = Object.fromEntries([...raw.matchAll(/^\[(\w+) "([^"]*)"\]/gm)].map(m => [m[1],m[2]]));
    const uuid = h.Link?.match(/^https:\/\/www\.chess\.com\/game\/(?:live|daily)\/([\da-f-]+)$/i)?.[1];
    if (!uuid || seen.has(uuid) || !h.White || !h.Black || !['1-0','0-1','1/2-1/2'].includes(h.Result)) continue;
    const end = Date.parse((h.EndDate || h.UTCDate || '').replaceAll('.', '-') + 'T' + h.EndTime + 'Z');
    if (!Number.isFinite(end) || !/\n\s*\d+\./.test(raw)) continue;
    const player = (side: string, win: string) => ({
      username: h[side], rating: Number(h[side+'Elo']) || undefined,
      result: h.Result === win ? 'win' : h.Result === '1/2-1/2' ? 'agreed' : 'loss',
    });
    const [base, inc] = (h.TimeControl || '').split('+').map(Number);
    const seconds = base + 40 * (inc || 0);
    result.push({
      uuid, supplemental: true, url: h.Link, pgn: raw.trim(), end_time: end / 1000,
      white: player('White','1-0'), black: player('Black','0-1'),
      fen: h.CurrentPosition || '', time_control: h.TimeControl || '',
      rules: h.Variant?.toLowerCase() || 'chess',
      time_class: h.Link.includes('/daily/') ? 'daily' : seconds < 180 ? 'bullet' : seconds < 600 ? 'blitz' : 'rapid',
    });
    seen.add(uuid);
  }
  return result;
}

export const gameId = (g: CCGame) => g.url.split('/').pop() ?? g.url;

const DRAWS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);
export type Outcome = 'win' | 'loss' | 'draw';
export function outcomeFor(g: CCGame, username: string): Outcome {
  const me = g.white.username.toLowerCase() === norm(username) ? g.white : g.black;
  if (me.result === 'win') return 'win';
  if (DRAWS.has(me.result)) return 'draw';
  return 'loss';
}

export const isSupported = (g: CCGame) => !!g.pgn && (g.rules === 'chess' || g.rules === 'chess960');

// Son aranan kullanıcı adları
const RECENT_KEY = 'recentUsers';
export function getRecentUsers(): string[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
  } catch {
    return [];
  }
}
export function addRecentUser(u: string) {
  const list = [norm(u), ...getRecentUsers().filter((x) => x !== norm(u))].slice(0, 6);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list));
}
