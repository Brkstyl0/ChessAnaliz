import type { Color } from 'chessops/types';
import {
  CLASS_INFO,
  CLASS_ORDER,
  type DetailedStats,
  type GamePhase,
  type SideSummary,
} from '../analysis/review';
import type { LoadedGame } from '../lib/game';
import { figurine } from '../lib/chess';
import { describeMoveShort } from '../analysis/explain';

const PHASE_TR: Record<GamePhase, string> = {
  opening: 'Açılış',
  middlegame: 'Orta Oyun',
  endgame: 'Oyun Sonu',
};

export function StatsPanel({
  game,
  summary,
  stats,
  onJump,
}: {
  game: LoadedGame;
  summary: Record<Color, SideSummary>;
  stats: DetailedStats;
  onJump: (plyIndex: number) => void;
}) {
  const pct = (v?: number) => (v !== undefined ? `%${v.toFixed(1)}` : '—');
  const sec = (v: number) => (v < 10 ? `${v.toFixed(1)} sn` : `${Math.round(v)} sn`);

  return (
    <div className="stats-panel">
      {/* Doğruluk kartları */}
      <div className="stat-acc-grid">
        {(['white', 'black'] as Color[]).map((c) => {
          const p = c === 'white' ? game.white : game.black;
          const acc = summary[c].accuracy;
          return (
            <div className="stat-acc-card" key={c}>
              <div className="stat-acc-head">
                <span className={`side-dot ${c === 'white' ? 'w' : 'b'}`} />
                <span className="stat-acc-name">{p.name}</span>
              </div>
              <div className="stat-acc-val">{pct(acc)}</div>
              <div className="stat-bar">
                <div className="stat-bar-fill" style={{ width: `${acc ?? 0}%` }} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Hamle sınıflandırma tablosu */}
      <div className="stat-section">
        <div className="stat-title">Hamle Dağılımı</div>
        <div className="stat-table">
          {CLASS_ORDER.map((cls) => {
            const w = summary.white.counts[cls] ?? 0;
            const b = summary.black.counts[cls] ?? 0;
            if (cls === 'forced' && w === 0 && b === 0) return null;
            const info = CLASS_INFO[cls];
            return (
              <div className="stat-row" key={cls}>
                <span className="stat-num">{w}</span>
                <span className="stat-cls">
                  <span className="mv-badge" style={{ background: info.color }}>
                    {info.symbol}
                  </span>
                  {info.label}
                </span>
                <span className="stat-num right">{b}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Oyun fazı doğruluğu */}
      <div className="stat-section">
        <div className="stat-title">Faz Bazlı Doğruluk</div>
        <div className="stat-table">
          {(['opening', 'middlegame', 'endgame'] as GamePhase[]).map((ph) => (
            <div className="stat-row" key={ph}>
              <span className="stat-num">{pct(stats.phases[ph].white)}</span>
              <span className="stat-cls muted">{PHASE_TR[ph]}</span>
              <span className="stat-num right">{pct(stats.phases[ph].black)}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Süre istatistikleri */}
      {(stats.time.white || stats.time.black) && (
        <div className="stat-section">
          <div className="stat-title">Süre Kullanımı</div>
          <div className="stat-table">
            <div className="stat-row">
              <span className="stat-num">{stats.time.white ? sec(stats.time.white.avgSec) : '—'}</span>
              <span className="stat-cls muted">Ort. hamle süresi</span>
              <span className="stat-num right">{stats.time.black ? sec(stats.time.black.avgSec) : '—'}</span>
            </div>
            <div className="stat-row">
              <span className="stat-num">
                {stats.time.white?.maxPly ? (
                  <button className="link" onClick={() => onJump(stats.time.white!.maxPly!.index)}>
                    {sec(stats.time.white.maxSec)}
                  </button>
                ) : (
                  '—'
                )}
              </span>
              <span className="stat-cls muted">En uzun düşünme</span>
              <span className="stat-num right">
                {stats.time.black?.maxPly ? (
                  <button className="link" onClick={() => onJump(stats.time.black!.maxPly!.index)}>
                    {sec(stats.time.black.maxSec)}
                  </button>
                ) : (
                  '—'
                )}
              </span>
            </div>
            <div className="stat-row">
              <span className="stat-num">{stats.time.white?.lowTimeErrors ?? 0}</span>
              <span className="stat-cls muted">&lt;30 sn hata sayısı</span>
              <span className="stat-num right">{stats.time.black?.lowTimeErrors ?? 0}</span>
            </div>
          </div>
        </div>
      )}

      {/* Dönüm noktaları */}
      {stats.turningPoints.length > 0 && (
        <div className="stat-section">
          <div className="stat-title">Kritik Dönüm Noktaları</div>
          <div className="tp-list">
            {stats.turningPoints.map(({ ply, ev }) => {
              const info = CLASS_INFO[ev.cls];
              const detail = describeMoveShort(ply);
              return (
                <button key={ply.index} className="tp-row" onClick={() => onJump(ply.index)} title={`${info.label} · ${detail}`}>
                  <span className="mv-badge" style={{ background: info.color }}>
                    {info.symbol}
                  </span>
                  <span className={`side-dot tp-dot ${ply.color === 'white' ? 'w' : 'b'}`} aria-hidden="true" />
                  <span className="tp-main">
                    <span className="tp-move">
                      {ply.moveNumber}
                      {ply.color === 'white' ? '.' : '…'} {figurine(ply.san)}
                    </span>
                    <span className="tp-detail muted small">{detail}</span>
                  </span>
                  <span className="spacer" />
                  <span className="tp-drop">↓%{Math.round(ev.drop)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
