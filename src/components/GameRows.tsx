import { gameId, isSupported, outcomeFor, type CCGame, type CCProfile, type MonthRef } from '../lib/chesscom';
import { navigate } from '../App';
import type { analyzeProfileGames } from '../analysis/profile';
import { IconChart } from './Icons';
export const MONTHS_TR = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık',
];
export const CLASS_TR: Record<string, string> = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', daily: 'Günlük' };
export const CLASS_ICON: Record<string, string> = { bullet: '🚀', blitz: '⚡', rapid: '⏱', daily: '☀' };
export const CLASS_ORDER = ['blitz', 'rapid', 'bullet', 'daily'];
export const OUTCOME_TR = { win: 'Kazandı', loss: 'Kaybetti', draw: 'Berabere' };

function tcLabel(tc: string) {
  if (tc.includes('/')) return `${Math.round(+tc.split('/')[1] / 86400)} gün`;
  const [base, inc] = tc.split('+');
  const min = +base / 60;
  return `${min < 1 ? +base + 'sn' : min + ' dk'}${inc ? ` +${inc}` : ''}`;
}

export function parseOpening(g: CCGame): { name: string; eco?: string } {
  const pgn = g.pgn ?? '';
  const eco = pgn.match(/\[ECO "([^"]+)"\]/)?.[1];
  const ecoUrl = pgn.match(/\[ECOUrl "([^"]+)"\]/)?.[1];
  if (ecoUrl) {
    const slug = ecoUrl.split('/openings/')[1];
    if (slug) {
      const cleaned = slug
        .replace(/-\d+\.{1,3}.*$/, '')
        .replace(/-/g, ' ')
        .trim();
      if (cleaned) return { name: cleaned, eco };
    }
  }
  const opening = pgn.match(/\[Opening "([^"]+)"\]/)?.[1];
  if (opening && opening !== '?') return { name: opening, eco };
  if (g.rules === 'chess960') return { name: 'Chess960', eco };
  return { name: eco ? `Açılış (${eco})` : 'Diğer', eco };
}

export function GameRows({
  shown,
  user,
  ratingsByGame,
  selected,
}: {
  shown: CCGame[];
  user: string;
  ratingsByGame: Map<string, number | undefined>;
  selected: MonthRef;
}) {
  return (
    <ul className="game-list">
      {shown.length === 0 && <li className="muted pad">Bu filtreye uygun oyun bulunamadı.</li>}
      {shown.map((g) => {
        const meWhite = g.white.username.toLowerCase() === user.toLowerCase();
        const opp = meWhite ? g.black : g.white;
        const me = meWhite ? g.white : g.black;
        const out = outcomeFor(g, user);
        const acc = ratingsByGame.get(gameId(g)) ?? g.accuracies?.[meWhite ? 'white' : 'black'];
        const ok = isSupported(g);
        const op = parseOpening(g);
        return (
          <li key={g.url}>
            <button
              className={`game-row ${out}`}
              disabled={!ok}
              title={ok ? '' : 'Bu varyant desteklenmiyor'}
              onClick={() =>
                navigate(`/g/${encodeURIComponent(user)}/${selected!.year}/${selected!.month}/${gameId(g)}`)
              }
            >
              <span className={`side-dot ${meWhite ? 'w' : 'b'}`} />
              <div className="opp-col">
                <span className="opp">
                  {opp.username} <span className="muted">({opp.rating})</span>
                </span>
                <span className="muted small opp-opening">{op.name}</span>
                <span className="muted small opp-meta-mobile">
                  {CLASS_TR[g.time_class] ?? g.time_class} · {tcLabel(g.time_control)}
                  {acc !== undefined ? ` · %${acc.toFixed(1)}` : ''} ·{' '}
                  {new Date(g.end_time * 1000).toLocaleDateString('tr-TR')}
                </span>
              </div>
              <span className="meta">
                {CLASS_ICON[g.time_class] ?? ''} {CLASS_TR[g.time_class] ?? g.time_class} · {tcLabel(g.time_control)}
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
  );
}

export function ProfileHeader({
  user,
  profile,
  profileReport,
  ratings,
  selected,
  months,
  selIdx,
  goMonth,
  setAnalysisOpen,
  onRefresh,
  refreshing,
}: {
  user: string;
  profile: CCProfile | null;
  profileReport: ReturnType<typeof analyzeProfileGames> | null;
  ratings: { key: string; label: string; val?: number }[];
  selected?: MonthRef;
  months: MonthRef[] | null;
  selIdx: number;
  goMonth: (m: MonthRef) => void;
  setAnalysisOpen: (open: boolean) => void;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  return (
    <section className="profile-card">
      <div className="profile-main">
        {profile?.avatar ? (
          <img className="profile-avatar" src={profile.avatar} alt={user} />
        ) : (
          <div className="profile-avatar placeholder">{user.slice(0, 1).toUpperCase()}</div>
        )}
        <div className="profile-info">
          <div className="profile-title-row">
            {profile?.title && <span className="gm-badge">{profile.title}</span>}
            <h2>{profile?.username ?? user}</h2>
            {profile?.name && <span className="muted small">· {profile.name}</span>}
            {profileReport && (
              <button
                type="button"
                className="role-pill"
                style={{ '--role-color': profileReport.archetype.color } as React.CSSProperties}
                onClick={() => setAnalysisOpen(true)}
                title={`${profileReport.archetype.subtitle} — Profil analizini aç`}
              >
                {profileReport.archetype.title}
              </button>
            )}
          </div>
          {ratings.length > 0 && (
            <div className="profile-ratings">
              {ratings.map((r) => (
                <span key={r.key} className="rating-pill">
                  <span>{CLASS_ICON[r.key]}</span>
                  <span className="muted">{r.label}</span>
                  <strong>{r.val}</strong>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {selected && months && (
        <div className="profile-actions">
          {profileReport && (
            <button type="button" className="analyze-profile-btn" onClick={() => setAnalysisOpen(true)}>
              <IconChart size={15} />
              Profil Analizi
            </button>
          )}
          <div className="month-nav">
            <button
              className="icon-btn"
              disabled={selIdx >= months.length - 1}
              onClick={() => goMonth(months[selIdx + 1])}
              aria-label="Önceki ay"
              title="Önceki ay"
            >
              ‹
            </button>
            <span>
              {MONTHS_TR[selected.month - 1]} {selected.year}
            </span>
            <button
              className="icon-btn"
              disabled={selIdx <= 0}
              onClick={() => goMonth(months[selIdx - 1])}
              aria-label="Sonraki ay"
              title="Sonraki ay"
            >
              ›
            </button>
          </div>
          <button
            type="button"
            className={`icon-btn ${refreshing ? 'spinning' : ''}`}
            disabled={refreshing}
            onClick={onRefresh}
            aria-label="Son maçları yenile"
            title="Son maçları yenile"
          >
            ↻
          </button>
        </div>
      )}
    </section>
  );
}
