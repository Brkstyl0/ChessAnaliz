import { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chessops/chess';
import { parsePgn } from 'chessops/pgn';
import { parseSan } from 'chessops/san';
import { isNormal } from 'chessops/types';
import { lastMoveKeys } from '../lib/chess';
import {
  addRecentUser,
  getArchives,
  getMonthGames,
  getPlayerProfile,
  getPlayerStats,
  outcomeFor,
  type CCGame,
  type CCProfile,
  type CCStats,
  type MonthRef,
} from '../lib/chesscom';
import { navigate } from '../App';
import { analyzeProfileGames } from '../analysis/profile';
import { ProfileAnalysisModal } from '../components/ProfileAnalysisModal';
import { Growth } from './Library';
import { PerformanceChart } from '../components/PerformanceChart';
import { useArchive } from '../lib/archive';

import {
  GameRows,
  ProfileHeader,
  parseOpening,
  MONTHS_TR,
  CLASS_ICON,
  CLASS_TR,
  CLASS_ORDER,
  OUTCOME_TR,
} from '../components/GameRows';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

/** Kareyi (a1..h8) verilen bakış açısına göre 0..7 (col, row) ızgara koordinatına çevirir. */
function sqToGrid(sq: string, perspective: 'white' | 'black'): { col: number; row: number } {
  const f = FILES.indexOf(sq[0]);
  const r = RANKS.indexOf(sq[1]);
  return perspective === 'white' ? { col: f, row: r } : { col: 7 - f, row: 7 - r };
}

const openingCache = new WeakMap<
  CCGame,
  { white: { sq: string; san: string }[]; black: { sq: string; san: string }[] }
>();

/** Standart başlangıç pozisyonundan oyuncunun ilk 3 yasal hamlesinin hedef karelerini çıkarır. */
function openingSquares(g: CCGame, isWhite: boolean): { sq: string; san: string }[] {
  if (!g.pgn || g.rules !== 'chess') return [];
  let cached = openingCache.get(g);
  if (!cached) {
    cached = { white: [], black: [] };
    try {
      const parsed = parsePgn(g.pgn)[0];
      if (parsed && !parsed.headers.has('FEN') && !parsed.headers.has('SetUp')) {
        const pos = Chess.default();
        let ply = 0;
        for (const node of parsed.moves.mainline()) {
          if (ply >= 6) break;
          const move = parseSan(pos, node.san);
          if (!move || !isNormal(move)) break;
          const [, dest] = lastMoveKeys(pos, move);
          if (pos.turn === 'white') cached.white.push({ sq: dest, san: node.san });
          else cached.black.push({ sq: dest, san: node.san });
          pos.play(move);
          ply++;
        }
      }
    } catch {
      // geçersiz PGN yoksayılır
    }
    openingCache.set(g, cached);
  }
  return isWhite ? cached.white : cached.black;
}

interface BucketStats {
  total: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
}

function calcStats(list: CCGame[], user: string): BucketStats {
  let wins = 0;
  let draws = 0;
  let losses = 0;
  for (const g of list) {
    const o = outcomeFor(g, user);
    if (o === 'win') wins++;
    else if (o === 'draw') draws++;
    else losses++;
  }
  const total = list.length;
  return { total, wins, draws, losses, winRate: total ? Math.round((wins / total) * 100) : 0 };
}

export function GameListPage({ user, year, month }: { user: string; year?: number; month?: number }) {
  const [tab, setTab] = useState('Oyunlarım');
  const { reports, tries, bookmarks } = useArchive();
  const mine = reports.filter((r) => r.user === user.toLowerCase());
  const ratingsByGame = new Map(mine.map((r) => [r.gameId, r.accuracy]));
  const [months, setMonths] = useState<MonthRef[] | null>(null);
  const [games, setGames] = useState<CCGame[] | null>(null);
  const [prevGames, setPrevGames] = useState<CCGame[]>([]);
  const [profile, setProfile] = useState<CCProfile | null>(null);
  const [ccStats, setCcStats] = useState<CCStats | null>(null);
  const [error, setError] = useState<string>();
  const [filter, setFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [openingFilter, setOpeningFilter] = useState<string | null>(null);
  const [squareFilter, setSquareFilter] = useState<string | null>(null);
  const [heatmapOpen, setHeatmapOpen] = useState(false);
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const [heatmapColor, setHeatmapColor] = useState<'all' | 'white' | 'black'>('all');
  const [boardFlipped, setBoardFlipped] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!heatmapOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHeatmapOpen(false);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [heatmapOpen]);

  useEffect(() => {
    let alive = true;
    setMonths(null);
    setProfile(null);
    setCcStats(null);
    setError(undefined);
    setFilter('all');
    setSearch('');
    setOpeningFilter(null);
    setSquareFilter(null);
    setHeatmapOpen(false);
    setAnalysisOpen(false);

    getArchives(user)
      .then((m) => {
        if (!alive) return;
        if (!m.length) throw new Error('Bu kullanıcının arşivlenmiş oyunu yok.');
        addRecentUser(user);
        setMonths(m);
      })
      .catch((e) => alive && setError(e.message));

    getPlayerProfile(user).then((p) => alive && setProfile(p));
    getPlayerStats(user).then((s) => alive && setCcStats(s));

    return () => {
      alive = false;
    };
  }, [user]);

  const selected = useMemo(() => {
    if (!months) return undefined;
    return months.find((m) => m.year === year && m.month === month) ?? months[0];
  }, [months, year, month]);
  const selIdx = selected && months ? months.indexOf(selected) : -1;

  useEffect(() => {
    if (!selected || !months) return;
    let alive = true;
    setGames(null);
    setPrevGames([]);
    setOpeningFilter(null);
    setSquareFilter(null);
    getMonthGames(user, selected.year, selected.month)
      .then((g) => {
        if (!alive) return;
        setGames(g);
        if (g.length < 30 && selIdx >= 0 && selIdx < months.length - 1) {
          const prev = months[selIdx + 1];
          getMonthGames(user, prev.year, prev.month)
            .then((pg) => alive && setPrevGames(pg))
            .catch(() => undefined);
        }
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [user, selected, months, selIdx]);

  useEffect(() => {
    if (!selected || selIdx !== 0 || refreshing) return;
    let alive = true;
    let loading = false;
    const sync = async () => {
      if (loading || document.hidden || !navigator.onLine) return;
      loading = true;
      try {
        const latest = await getArchives(user);
        if (!alive || !latest.length) return;
        if (latest[0].year !== selected.year || latest[0].month !== selected.month) {
          setMonths(latest);
          return;
        }
        const rows = await getMonthGames(user, selected.year, selected.month);
        if (alive) setGames(rows);
      } catch {
        // Arka plandaki bağlantı hatasında mevcut listeyi koru.
      } finally {
        loading = false;
      }
    };
    const timer = window.setInterval(sync, 60000);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('online', sync);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('online', sync);
    };
  }, [user, selected, selIdx, refreshing]);

  const recentPool = useMemo(() => {
    if (!games) return [];
    return [...games, ...prevGames];
  }, [games, prevGames]);

  // Son 10 maç kazanma oranları (genel + türlere göre)
  const winRateCards = useMemo(() => {
    if (!recentPool.length)
      return { overall: null as BucketStats | null, byClass: [] as { cls: string; stats: BucketStats }[] };
    const overall = calcStats(recentPool.slice(0, 10), user);
    const present = new Set(recentPool.map((g) => g.time_class));
    const ordered = [
      ...CLASS_ORDER.filter((c) => present.has(c)),
      ...[...present].filter((c) => !CLASS_ORDER.includes(c)),
    ];
    const byClass = ordered.map((cls) => ({
      cls,
      stats: calcStats(recentPool.filter((g) => g.time_class === cls).slice(0, 10), user),
    }));
    return { overall, byClass };
  }, [recentPool, user]);

  // Açılış ısı haritası (son 60 maça göre)
  const openingHeatmap = useMemo(() => {
    const sample = recentPool.slice(0, 60).filter((g) => {
      if (heatmapColor === 'all') return true;
      const meWhite = g.white.username.toLowerCase() === user.toLowerCase();
      return heatmapColor === 'white' ? meWhite : !meWhite;
    });
    const map = new Map<
      string,
      { name: string; eco?: string; count: number; wins: number; draws: number; losses: number }
    >();
    for (const g of sample) {
      const { name, eco } = parseOpening(g);
      const out = outcomeFor(g, user);
      const cur = map.get(name) ?? { name, eco, count: 0, wins: 0, draws: 0, losses: 0 };
      if (!cur.eco && eco) cur.eco = eco;
      cur.count++;
      if (out === 'win') cur.wins++;
      else if (out === 'draw') cur.draws++;
      else cur.losses++;
      map.set(name, cur);
    }
    const items = [...map.values()].sort((a, b) => b.count - a.count).slice(0, 12);
    const maxCount = items[0]?.count ?? 1;

    // 8x8 tahta kare yoğunluğu (ilk 3 yasal hamle, oyun başına kare tekil sayılır)
    const cellMap = new Map<string, { count: number; topSan: Map<string, number> }>();
    let validGames = 0;
    for (const g of sample) {
      const meWhite = g.white.username.toLowerCase() === user.toLowerCase();
      const moves = openingSquares(g, meWhite);
      if (!moves.length) continue;
      validGames++;
      const persp: 'white' | 'black' = heatmapColor === 'all' ? (meWhite ? 'white' : 'black') : heatmapColor;
      const seen = new Set<string>();
      for (const { sq, san } of moves) {
        const { col, row } = sqToGrid(sq, persp);
        const key = `${col},${row}`;
        const cur = cellMap.get(key) ?? { count: 0, topSan: new Map<string, number>() };
        if (!seen.has(key)) {
          cur.count++;
          seen.add(key);
        }
        cur.topSan.set(san, (cur.topSan.get(san) ?? 0) + 1);
        cellMap.set(key, cur);
      }
    }
    let maxSq = 1;
    for (const v of cellMap.values()) if (v.count > maxSq) maxSq = v.count;

    return { items, maxCount, sampleSize: sample.length, validGames, cellMap, maxSq };
  }, [recentPool, heatmapColor, user]);

  const shown = useMemo(() => {
    if (!games) return [];
    const q = search.trim().toLowerCase();
    return games.filter((g) => {
      if (filter !== 'all' && g.time_class !== filter) return false;
      const opName = parseOpening(g).name;
      if (openingFilter && opName !== openingFilter) return false;
      if (q) {
        const meWhite = g.white.username.toLowerCase() === user.toLowerCase();
        const opp = (meWhite ? g.black.username : g.white.username).toLowerCase();
        if (!opp.includes(q) && !opName.toLowerCase().includes(q)) return false;
      }
      if (squareFilter) {
        const meWhite = g.white.username.toLowerCase() === user.toLowerCase();
        const persp: 'white' | 'black' = heatmapColor === 'all' ? (meWhite ? 'white' : 'black') : heatmapColor;
        const match = openingSquares(g, meWhite).some((x) => {
          const { col, row } = sqToGrid(x.sq, persp);
          return `${col},${row}` === squareFilter;
        });
        if (!match) return false;
      }
      return true;
    });
  }, [games, filter, search, openingFilter, squareFilter, heatmapColor, user]);

  const classes = [...new Set(games?.map((g) => g.time_class) ?? [])];
  const goMonth = (m: MonthRef) => navigate(`/u/${encodeURIComponent(user)}/${m.year}/${m.month}`);

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setError(undefined);
    try {
      const m = await getArchives(user, true);
      if (m.length) {
        const target = m.find((x) => x.year === year && x.month === month) ?? m[0];
        const [g, s] = await Promise.all([
          getMonthGames(user, target.year, target.month, true),
          getPlayerStats(user, true),
        ]);
        const sameMonths =
          months &&
          months.length === m.length &&
          months[0]?.year === m[0]?.year &&
          months[0]?.month === m[0]?.month;
        if (!sameMonths) setMonths(m);
        setGames(g);
        if (s) setCcStats(s);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  };

  const ratings = [
    { key: 'rapid', label: 'Rapid', val: ccStats?.chess_rapid?.last?.rating },
    { key: 'blitz', label: 'Blitz', val: ccStats?.chess_blitz?.last?.rating },
    { key: 'bullet', label: 'Bullet', val: ccStats?.chess_bullet?.last?.rating },
  ].filter((r) => r.val !== undefined);

  const profileReport = useMemo(() => {
    if (tab !== 'Gelişimim' || !games || !games.length) return null;
    return analyzeProfileGames(games, user);
  }, [games, user, tab]);

  return (
    <div className="list-page">
      {/* Profil kartı */}
      <ProfileHeader
        user={user}
        profile={profile}
        profileReport={profileReport}
        ratings={ratings}
        selected={selected}
        months={months}
        selIdx={selIdx}
        goMonth={goMonth}
        setAnalysisOpen={setAnalysisOpen}
        onRefresh={handleRefresh}
        refreshing={refreshing}
      />

      <div className="segmented profile-nav">
        {['Oyunlarım', 'Gelişimim', 'Açılışlarım'].map((t) => (
          <button key={t} className={tab === t ? 'on' : ''} aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab === 'Gelişimim' && games && selected && months && <PerformanceChart key={user} months={months} games={games} user={user} month={selected}/>}
      {tab === 'Gelişimim' && mine.length > 0 && <Growth reports={mine} tries={tries} />}
      {tab === 'Açılışlarım' && (
        <div className="shelf">
          {bookmarks
            .filter((b) => b.opening && mine.some((r) => r.key === b.key))
            .map((b) => (
              <a key={b.key + b.index} href={'#/study/' + b.key + '/' + b.index}>
                <span>
                  {b.title}
                  <small>{b.opening}</small>
                </span>{' '}
                →
              </a>
            ))}
        </div>
      )}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {!error && (!months || !games) && (
        <div className="skeleton-stack" aria-label="Yükleniyor">
          <div className="skeleton-row" />
          <div className="skeleton-row" />
          <div className="skeleton-row" />
        </div>
      )}

      {games && winRateCards.overall && (
        <div className="profile-body single">
          {tab !== 'Açılışlarım' && (
            <div className="profile-main-col">
              {/* Son 10 Maç Kazanma Oranı */}
              {tab === 'Gelişimim' && (
                <section className="profile-section">
                  <div className="section-head">
                    <h3>Son 10 Maç · Kazanma Oranı</h3>
                    <div className="form-summary">
                      <div className="form-dots" aria-label="Son 10 maç sonuçları">
                        {recentPool.slice(0, 10).map((g) => {
                          const o = outcomeFor(g, user);
                          return <span key={g.url} className={`form-dot ${o}`} title={OUTCOME_TR[o]} />;
                        })}
                      </div>
                      <span className="muted small">
                        Genel: %{winRateCards.overall.winRate} ({winRateCards.overall.wins}G ·{' '}
                        {winRateCards.overall.draws}B · {winRateCards.overall.losses}M)
                      </span>
                    </div>
                  </div>
                  <div className="winrate-grid">
                    {winRateCards.byClass.map(({ cls, stats }) => {
                      const active = filter === cls;
                      const wPct = (stats.wins / stats.total) * 100;
                      const dPct = (stats.draws / stats.total) * 100;
                      const lPct = (stats.losses / stats.total) * 100;
                      return (
                        <button
                          key={cls}
                          className={`winrate-card ${active ? 'on' : ''}`}
                          onClick={() => {
                            setFilter(active ? 'all' : cls);
                            setTab('Oyunlarım');
                          }}
                          title={`${CLASS_TR[cls] ?? cls} — Son ${stats.total} maç: ${stats.wins}G · ${stats.draws}B · ${stats.losses}M (%${stats.winRate})`}
                        >
                          <div className="winrate-row">
                            <span className="winrate-cls">
                              <span>{CLASS_ICON[cls] ?? '♟'}</span>
                              {CLASS_TR[cls] ?? cls}
                            </span>
                            <span className="winrate-meta muted small">
                              {stats.wins}G {stats.draws}B {stats.losses}M
                            </span>
                            <strong className="winrate-val">%{stats.winRate}</strong>
                          </div>
                          <div className="wdl-bar" aria-hidden="true">
                            {wPct > 0 && <span className="wdl-w" style={{ width: `${wPct}%` }} />}
                            {dPct > 0 && <span className="wdl-d" style={{ width: `${dPct}%` }} />}
                            {lPct > 0 && <span className="wdl-l" style={{ width: `${lPct}%` }} />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {tab === 'Oyunlarım' && (
                <section className="profile-section">
                  <div className="section-head">
                    <h3>Maç Geçmişi ({shown.length})</h3>
                    {(openingFilter || squareFilter || filter !== 'all' || search.trim()) && (
                      <div className="active-filters">
                        {openingFilter && (
                          <button className="chip on" onClick={() => setOpeningFilter(null)}>
                            Açılış: {openingFilter} ✕
                          </button>
                        )}
                        {squareFilter && (
                          <button className="chip on" onClick={() => setSquareFilter(null)}>
                            Kare filtresi ✕
                          </button>
                        )}
                        <button
                          className="link"
                          onClick={() => {
                            setFilter('all');
                            setSearch('');
                            setOpeningFilter(null);
                            setSquareFilter(null);
                          }}
                        >
                          Tümünü temizle
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="match-toolbar">
                    {classes.length > 1 && (
                      <div className="chips">
                        {['all', ...classes].map((c) => (
                          <button key={c} className={`chip ${filter === c ? 'on' : ''}`} onClick={() => setFilter(c)}>
                            {c === 'all' ? 'Tümü' : (CLASS_TR[c] ?? c)}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="match-search">
                      <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Rakip veya açılış ara…"
                        aria-label="Rakip veya açılış ara"
                      />
                      {search && (
                        <button
                          type="button"
                          className="match-search-clear"
                          onClick={() => setSearch('')}
                          aria-label="Aramayı temizle"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>

                  {selected && <GameRows shown={shown} user={user} ratingsByGame={ratingsByGame} selected={selected} />}
                </section>
              )}
            </div>
          )}

          {/* Sağ Bilgi Kartı: Açılış Isı Haritası Önizlemesi */}
          {tab === 'Açılışlarım' && openingHeatmap.items.length > 0 && (
            <aside className="profile-aside">
              <button
                type="button"
                className="heatmap-info-card"
                onClick={() => setHeatmapOpen(true)}
                aria-label="Açılış ısı haritasını detaylı aç"
              >
                <div className="hic-head">
                  <div>
                    <h3>Açılış Isı Haritası</h3>
                    <span className="muted small">Son {openingHeatmap.sampleSize} maç</span>
                  </div>
                  <span className="hic-open">Detay ↗</span>
                </div>

                <div className="heatboard mini" aria-hidden="true">
                  {Array.from({ length: 8 }, (_, row) =>
                    Array.from({ length: 8 }, (_, col) => {
                      const key = `${col},${row}`;
                      const dark = (row + col) % 2 === 1;
                      const count = openingHeatmap.cellMap.get(key)?.count ?? 0;
                      const intensity = count ? Math.round(20 + (count / openingHeatmap.maxSq) * 72) : 0;
                      return (
                        <span
                          key={key}
                          className={`hbsq ${dark ? 'dark' : 'light'} ${count > 0 ? 'hot' : ''}`}
                          style={count ? ({ '--sq-heat': `${intensity}%` } as React.CSSProperties) : undefined}
                        />
                      );
                    }),
                  )}
                </div>

                <div className="hic-list">
                  {openingHeatmap.items.slice(0, 3).map((op) => (
                    <div key={op.name} className="hic-row">
                      <span className="hic-name">{op.name}</span>
                      <span className="muted small">{op.count}</span>
                    </div>
                  ))}
                </div>
              </button>
            </aside>
          )}
        </div>
      )}

      {/* Detaylı Açılış Isı Haritası Modalı */}
      {heatmapOpen && openingHeatmap.items.length > 0 && (
        <div className="modal-backdrop" onClick={() => setHeatmapOpen(false)}>
          <div
            className="heatmap-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Açılış Isı Haritası"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="section-head">
              <div>
                <h3>Açılış Isı Haritası</h3>
                <span className="muted small">Son {openingHeatmap.sampleSize} maç · İlk 3 hamle</span>
              </div>
              <div className="heatmap-controls">
                <div className="segmented small-seg">
                  {(['all', 'white', 'black'] as const).map((c) => (
                    <button
                      key={c}
                      className={heatmapColor === c ? 'on' : ''}
                      onClick={() => {
                        setHeatmapColor(c);
                        setSquareFilter(null);
                      }}
                    >
                      {c === 'all' ? 'Tümü' : c === 'white' ? 'Beyaz' : 'Siyah'}
                    </button>
                  ))}
                </div>
                <button
                  className={`icon-btn ${boardFlipped ? 'on' : ''}`}
                  onClick={() => setBoardFlipped((f) => !f)}
                  aria-label="Tahtayı çevir"
                  title="Tahtayı çevir"
                >
                  ⇅
                </button>
                <button
                  className="icon-btn"
                  onClick={() => setHeatmapOpen(false)}
                  aria-label="Kapat"
                  title="Kapat (Esc)"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="heatmap-layout">
              <div className="heatboard-card">
                <div className="heatboard" role="grid" aria-label="Açılış kare yoğunluğu tahtası">
                  {Array.from({ length: 8 }, (_, vr) =>
                    Array.from({ length: 8 }, (_, vc) => {
                      const row = boardFlipped ? 7 - vr : vr;
                      const col = boardFlipped ? 7 - vc : vc;
                      const key = `${col},${row}`;
                      const dark = (row + col) % 2 === 1;
                      const data = openingHeatmap.cellMap.get(key);
                      const count = data?.count ?? 0;
                      const pct = openingHeatmap.validGames ? Math.round((count / openingHeatmap.validGames) * 100) : 0;
                      const intensity = count ? Math.round(18 + (count / openingHeatmap.maxSq) * 72) : 0;
                      const topMoves = data
                        ? [...data.topSan.entries()]
                            .sort((a, b) => b[1] - a[1])
                            .slice(0, 2)
                            .map(([m]) => m)
                            .join(', ')
                        : '';
                      const coordLabel =
                        heatmapColor === 'all'
                          ? undefined
                          : heatmapColor === 'white'
                            ? `${FILES[col]}${RANKS[row]}`
                            : `${FILES[7 - col]}${RANKS[7 - row]}`;
                      const rankCoord =
                        heatmapColor === 'all' ? undefined : heatmapColor === 'white' ? RANKS[row] : RANKS[7 - row];
                      const fileCoord =
                        heatmapColor === 'all' ? undefined : heatmapColor === 'white' ? FILES[col] : FILES[7 - col];
                      const active = squareFilter === key;
                      const tip = count
                        ? `${coordLabel ? `${coordLabel} · ` : ''}${count} maç (%${pct})${topMoves ? ` · ${topMoves}` : ''}`
                        : coordLabel;
                      return (
                        <button
                          key={key}
                          type="button"
                          className={`hbsq ${dark ? 'dark' : 'light'} ${count > 0 ? 'hot' : ''} ${active ? 'on' : ''}`}
                          style={count ? ({ '--sq-heat': `${intensity}%` } as React.CSSProperties) : undefined}
                          disabled={count === 0}
                          onClick={() => {
                            setSquareFilter(active ? null : key);
                            setTab('Oyunlarım');
                            setHeatmapOpen(false);
                          }}
                          title={tip}
                        >
                          {vc === 0 && rankCoord && <span className="hb-rank">{rankCoord}</span>}
                          {vr === 7 && fileCoord && <span className="hb-file">{fileCoord}</span>}
                          {pct >= 6 && <span className="hb-pct">%{pct}</span>}
                        </button>
                      );
                    }),
                  )}
                </div>
                <div className="heatboard-foot muted small">
                  <span>İlk 3 hamle yoğunluğu</span>
                  <span className="heat-legend">
                    Az <i className="hl-1" />
                    <i className="hl-2" />
                    <i className="hl-3" /> Çok
                  </span>
                </div>
              </div>

              <div className="heatmap-grid">
                {openingHeatmap.items.map((op) => {
                  const ratio = op.count / openingHeatmap.maxCount;
                  const heatPct = Math.round(10 + ratio * 38);
                  const winPct = Math.round((op.wins / op.count) * 100);
                  const active = openingFilter === op.name;
                  return (
                    <button
                      key={op.name}
                      className={`heat-tile ${active ? 'on' : ''}`}
                      style={{ '--heat': `${heatPct}%` } as React.CSSProperties}
                      onClick={() => {
                        setOpeningFilter(active ? null : op.name);
                        setTab('Oyunlarım');
                        setHeatmapOpen(false);
                      }}
                      title={`${op.name} — ${op.count} maç (%${winPct} kazanma)`}
                    >
                      <div className="heat-top">
                        {op.eco && <span className="heat-eco">{op.eco}</span>}
                        <span className="heat-count">{op.count} maç</span>
                      </div>
                      <div className="heat-name">{op.name}</div>
                      <div className="heat-foot">
                        <span className="muted small">%{winPct} kazanma</span>
                        <div className="wdl-bar mini">
                          <span className="wdl-w" style={{ width: `${(op.wins / op.count) * 100}%` }} />
                          <span className="wdl-d" style={{ width: `${(op.draws / op.count) * 100}%` }} />
                          <span className="wdl-l" style={{ width: `${(op.losses / op.count) * 100}%` }} />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Profil Analizi Modalı */}
      {analysisOpen && profileReport && selected && (
        <ProfileAnalysisModal
          user={profile?.username ?? user}
          monthLabel={`${MONTHS_TR[selected.month - 1]} ${selected.year}`}
          report={profileReport}
          onClose={() => setAnalysisOpen(false)}
          onSelectOpening={(name) => {
            setOpeningFilter(name);
            setTab('Oyunlarım');
          }}
          onOpenGame={(id) => navigate(`/g/${encodeURIComponent(user)}/${selected.year}/${selected.month}/${id}`)}
        />
      )}
    </div>
  );
}
