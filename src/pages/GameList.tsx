import { useEffect, useMemo, useState } from 'react';
import {
  addRecentUser,
  gameId,
  getArchives,
  getMonthGames,
  isSupported,
  outcomeFor,
  type CCGame,
  type MonthRef,
} from '../lib/chesscom';
import { navigate } from '../App';

const MONTHS_TR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const CLASS_TR: Record<string, string> = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', daily: 'Günlük' };
const OUTCOME_TR = { win: 'Kazandı', loss: 'Kaybetti', draw: 'Berabere' };

function tcLabel(tc: string) {
  if (tc.includes('/')) return `${Math.round(+tc.split('/')[1] / 86400)} gün`;
  const [base, inc] = tc.split('+');
  const min = +base / 60;
  return `${min < 1 ? +base + 'sn' : min + ' dk'}${inc ? ` +${inc}` : ''}`;
}

export function GameListPage({ user, year, month }: { user: string; year?: number; month?: number }) {
  const [months, setMonths] = useState<MonthRef[] | null>(null);
  const [games, setGames] = useState<CCGame[] | null>(null);
  const [error, setError] = useState<string>();
  const [filter, setFilter] = useState<string>('all');

  useEffect(() => {
    let alive = true;
    setMonths(null);
    setError(undefined);
    getArchives(user)
      .then((m) => {
        if (!alive) return;
        if (!m.length) throw new Error('Bu kullanıcının arşivlenmiş oyunu yok.');
        addRecentUser(user);
        setMonths(m);
      })
      .catch((e) => alive && setError(e.message));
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
    if (!selected) return;
    let alive = true;
    setGames(null);
    getMonthGames(user, selected.year, selected.month)
      .then((g) => alive && setGames(g))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [user, selected]);

  const shown = games?.filter((g) => filter === 'all' || g.time_class === filter) ?? [];
  const classes = [...new Set(games?.map((g) => g.time_class) ?? [])];
  const goMonth = (m: MonthRef) => navigate(`/u/${encodeURIComponent(user)}/${m.year}/${m.month}`);

  return (
    <div className="list-page">
      <div className="list-head">
        <h2>{user}</h2>
        {selected && months && (
          <div className="month-nav">
            <button className="icon-btn" disabled={selIdx >= months.length - 1} onClick={() => goMonth(months[selIdx + 1])}>
              ‹
            </button>
            <span>
              {MONTHS_TR[selected.month - 1]} {selected.year}
            </span>
            <button className="icon-btn" disabled={selIdx <= 0} onClick={() => goMonth(months[selIdx - 1])}>
              ›
            </button>
          </div>
        )}
      </div>

      {classes.length > 1 && (
        <div className="chips">
          {['all', ...classes].map((c) => (
            <button key={c} className={`chip ${filter === c ? 'on' : ''}`} onClick={() => setFilter(c)}>
              {c === 'all' ? 'Tümü' : (CLASS_TR[c] ?? c)}
            </button>
          ))}
        </div>
      )}

      {error && <div className="error">{error}</div>}
      {!error && (!months || !games) && <div className="muted pad">Yükleniyor…</div>}

      {games && (
        <ul className="game-list">
          {shown.length === 0 && <li className="muted pad">Bu ayda oyun yok.</li>}
          {shown.map((g) => {
            const meWhite = g.white.username.toLowerCase() === user.toLowerCase();
            const opp = meWhite ? g.black : g.white;
            const me = meWhite ? g.white : g.black;
            const out = outcomeFor(g, user);
            const acc = g.accuracies?.[meWhite ? 'white' : 'black'];
            const ok = isSupported(g);
            return (
              <li key={g.url}>
                <button
                  className={`game-row ${out}`}
                  disabled={!ok}
                  title={ok ? '' : 'Bu varyant desteklenmiyor'}
                  onClick={() => navigate(`/g/${encodeURIComponent(user)}/${selected!.year}/${selected!.month}/${gameId(g)}`)}
                >
                  <span className={`side-dot ${meWhite ? 'w' : 'b'}`} />
                  <span className="opp">
                    {opp.username} <span className="muted">({opp.rating})</span>
                  </span>
                  <span className="meta">
                    {CLASS_TR[g.time_class] ?? g.time_class} · {tcLabel(g.time_control)}
                    {g.rules === 'chess960' ? ' · 960' : ''}
                  </span>
                  <span className="meta">{acc !== undefined ? `%${acc.toFixed(1)}` : ''}</span>
                  <span className={`result ${out}`}>
                    {OUTCOME_TR[out]} <span className="muted">{me.rating}</span>
                  </span>
                  <span className="meta date">{new Date(g.end_time * 1000).toLocaleDateString('tr-TR')}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
