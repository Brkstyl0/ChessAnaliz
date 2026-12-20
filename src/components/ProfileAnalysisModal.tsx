import { useEffect } from 'react';
import type { ProfileReport } from '../analysis/profile';
import { IconClose, IconExternal } from './Icons';

const CLASS_TR: Record<string, string> = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', daily: 'Günlük' };

export function ProfileAnalysisModal({
  user,
  monthLabel,
  report,
  onClose,
  onSelectOpening,
  onOpenGame,
}: {
  user: string;
  monthLabel: string;
  report: ProfileReport;
  onClose: () => void;
  onSelectOpening: (name: string) => void;
  onOpenGame: (id: string) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onClose]);

  const { archetype } = report;
  const maxTrait = Math.max(...report.traits.map((x) => x.value));

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="profile-analysis-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`${user} Profil Analizi`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="section-head">
          <div>
            <h3>Profil Analizi · {user}</h3>
            <span className="muted small">
              {monthLabel} · {report.sampleSize} maç üzerinden hesaplandı
            </span>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Kapat" title="Kapat (Esc)">
            <IconClose size={16} />
          </button>
        </div>

        {/* Oyuncu Rolü / Arketip Kartı */}
        <div
          className="archetype-card"
          style={{ '--arch-color': archetype.color, '--arch-bg': archetype.accent } as React.CSSProperties}
        >
          <div className="archetype-head">
            <span className="archetype-badge">{archetype.title}</span>
            {report.secondaryTrait && <span className="muted small">İkincil eğilim: {report.secondaryTrait}</span>}
          </div>
          <div className="archetype-sub">{archetype.subtitle}</div>
          <p className="archetype-desc">{archetype.summary}</p>
          <ul className="archetype-insights">
            {report.insights.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>

        {/* Oyun Tarzı Metrikleri & Aylık Özet */}
        <div className="pa-grid-2">
          <section className="pa-card">
            <div className="stat-title">Oyun Tarzı Profili</div>
            <div className="trait-list">
              {report.traits.map((t) => (
                <div key={t.key} className="trait-row" title={t.hint}>
                  <div className="trait-top">
                    <span className="trait-name">{t.label}</span>
                    <span className="trait-val">{t.value}</span>
                  </div>
                  <div className="stat-bar">
                    <div
                      className="stat-bar-fill"
                      style={{
                        width: `${t.value}%`,
                        background: t.value === maxTrait ? archetype.color : 'var(--accent)',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="pa-card">
            <div className="stat-title">Aylık Özet</div>
            <div className="pa-kpi-grid">
              <div className="pa-kpi">
                <span className="muted small">Kazanma</span>
                <strong>%{report.winRate}</strong>
                <span className="muted small">
                  {report.wins}G · {report.draws}B · {report.losses}M
                </span>
              </div>
              <div className="pa-kpi">
                <span className="muted small">Ort. Doğruluk</span>
                <strong>{report.avgAccuracy !== undefined ? `%${report.avgAccuracy.toFixed(1)}` : '—'}</strong>
                <span className="muted small">Chess.com verisi</span>
              </div>
              <div className="pa-kpi">
                <span className="muted small">En İyi Seri</span>
                <strong>{report.bestStreak} maç</strong>
                <span className="muted small">Üst üste galibiyet</span>
              </div>
              <div className="pa-kpi">
                <span className="muted small">Ort. Uzunluk</span>
                <strong>{report.avgMoves || '—'} hamle</strong>
                <span className="muted small">Maç başına</span>
              </div>
            </div>

            <div className="pa-color-row">
              <div className="pa-color-box">
                <span className="side-dot w" />
                <span>Beyaz</span>
                <strong>%{report.white.winRate}</strong>
                <span className="muted small">({report.white.total})</span>
              </div>
              <div className="pa-color-box">
                <span className="side-dot b" />
                <span>Siyah</span>
                <strong>%{report.black.winRate}</strong>
                <span className="muted small">({report.black.total})</span>
              </div>
            </div>
          </section>
        </div>

        {/* Sınıf Bazlı Rating Değişimi */}
        {report.classDeltas.length > 0 && (
          <section className="pa-card">
            <div className="stat-title">Zaman Sınıfı & Rating Değişimi</div>
            <div className="pa-delta-list">
              {report.classDeltas.map((d) => (
                <div key={d.cls} className="pa-delta-row">
                  <div className="pa-delta-cls">
                    <strong>{CLASS_TR[d.cls] ?? d.cls}</strong>
                    <span className="muted small">{d.count} maç</span>
                  </div>
                  <div className="pa-delta-mid">
                    <span className="small">%{d.winRate} kazanma</span>
                    {d.avgAccuracy !== undefined && <span className="muted small">· %{d.avgAccuracy.toFixed(1)} doğruluk</span>}
                  </div>
                  <div className="pa-delta-right">
                    {d.ratingEnd !== undefined && <span className="muted small">{d.ratingEnd}</span>}
                    {d.delta !== undefined && (
                      <span className={`delta-pill ${d.delta > 0 ? 'pos' : d.delta < 0 ? 'neg' : 'flat'}`}>
                        {d.delta > 0 ? `+${d.delta}` : d.delta}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Açılışlar + Sonuç Dağılımı & En Büyük Zafer */}
        <div className="pa-grid-2">
          <section className="pa-card">
            <div className="stat-title">Açılış Performansı</div>
            {report.bestOpenings.length === 0 && report.worstOpenings.length === 0 ? (
              <p className="muted small" style={{ margin: 0 }}>
                Karşılaştırma için aynı açılışla en az 2 maç gerekli.
              </p>
            ) : (
              <div className="pa-openings">
                {report.bestOpenings.map((op) => (
                  <button
                    key={`best-${op.name}`}
                    className="pa-op-row good"
                    onClick={() => {
                      onSelectOpening(op.name);
                      onClose();
                    }}
                  >
                    <span className="pa-op-name">{op.name}</span>
                    <span className="pa-op-stat">
                      %{op.winRate} <span className="muted">({op.total})</span>
                    </span>
                  </button>
                ))}
                {report.worstOpenings.map((op) => (
                  <button
                    key={`worst-${op.name}`}
                    className="pa-op-row bad"
                    onClick={() => {
                      onSelectOpening(op.name);
                      onClose();
                    }}
                  >
                    <span className="pa-op-name">{op.name}</span>
                    <span className="pa-op-stat">
                      %{op.winRate} <span className="muted">({op.total})</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="pa-card">
            <div className="stat-title">Sonuç Dağılımı & En Büyük Zafer</div>
            <div className="pa-methods">
              <div className="pa-method-col">
                <span className="muted small">Galibiyetler</span>
                <span className="small">Mat: <strong>{report.winMethods.checkmate}</strong></span>
                <span className="small">Terk: <strong>{report.winMethods.resign}</strong></span>
                <span className="small">Süre: <strong>{report.winMethods.timeout}</strong></span>
              </div>
              <div className="pa-method-col">
                <span className="muted small">Mağlubiyetler</span>
                <span className="small">Mat: <strong>{report.lossMethods.checkmate}</strong></span>
                <span className="small">Terk: <strong>{report.lossMethods.resign}</strong></span>
                <span className="small">Süre: <strong>{report.lossMethods.timeout}</strong></span>
              </div>
            </div>

            {report.biggestWin && (
              <button
                className="pa-biggest-win"
                onClick={() => {
                  onOpenGame(report.biggestWin!.gameId);
                  onClose();
                }}
              >
                <div>
                  <div className="muted small">En Büyük Zafer</div>
                  <strong>
                    {report.biggestWin.opponent} ({report.biggestWin.oppRating})
                  </strong>
                  <div className="muted small">{report.biggestWin.opening}</div>
                </div>
                <IconExternal size={15} />
              </button>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
