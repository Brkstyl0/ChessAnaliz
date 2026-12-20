import { useEffect, useState } from 'react';
import type { ProfileReport } from '../analysis/profile';
import { IconClose, IconExternal } from './Icons';

const CLASS_TR: Record<string, string> = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', daily: 'Günlük' };

type Tab = 'overview' | 'performance' | 'openings';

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
  const [tab, setTab] = useState<Tab>('overview');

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
        className="pa-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`${user} Profil Analizi`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Başlık */}
        <div className="pa-head">
          <div>
            <h3>{user}</h3>
            <span className="muted small">
              {monthLabel} · {report.sampleSize} maç
            </span>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Kapat" title="Kapat (Esc)">
            <IconClose size={16} />
          </button>
        </div>

        {/* Sekmeler */}
        <div className="segmented pa-tabs" role="tablist" aria-label="Profil analiz sekmeleri">
          <button role="tab" aria-selected={tab === 'overview'} className={tab === 'overview' ? 'on' : ''} onClick={() => setTab('overview')}>
            Özet
          </button>
          <button
            role="tab"
            aria-selected={tab === 'performance'}
            className={tab === 'performance' ? 'on' : ''}
            onClick={() => setTab('performance')}
          >
            Performans
          </button>
          <button role="tab" aria-selected={tab === 'openings'} className={tab === 'openings' ? 'on' : ''} onClick={() => setTab('openings')}>
            Açılışlar
          </button>
        </div>

        <div className="pa-body">
          {tab === 'overview' && (
            <>
              {/* Oyuncu Rolü */}
              <div
                className="pa-role"
                style={{ '--arch-color': archetype.color, '--arch-bg': archetype.accent } as React.CSSProperties}
              >
                <div className="pa-role-top">
                  <span className="archetype-badge">{archetype.title}</span>
                  {report.secondaryTrait && <span className="pa-role-sec">{report.secondaryTrait}</span>}
                </div>
                <p className="pa-role-desc">{archetype.summary}</p>
              </div>

              {/* 4 Temel Metrik */}
              <div className="pa-stats">
                <div className="pa-stat">
                  <span className="pa-stat-label">Kazanma</span>
                  <strong className="pa-stat-val">%{report.winRate}</strong>
                  <span className="pa-stat-sub">
                    {report.wins}G · {report.draws}B · {report.losses}M
                  </span>
                </div>
                <div className="pa-stat">
                  <span className="pa-stat-label">Doğruluk</span>
                  <strong className="pa-stat-val">
                    {report.avgAccuracy !== undefined ? `%${report.avgAccuracy.toFixed(1)}` : '—'}
                  </strong>
                </div>
                <div className="pa-stat">
                  <span className="pa-stat-label">En İyi Seri</span>
                  <strong className="pa-stat-val">{report.bestStreak}</strong>
                </div>
                <div className="pa-stat">
                  <span className="pa-stat-label">Ort. Hamle</span>
                  <strong className="pa-stat-val">{report.avgMoves || '—'}</strong>
                </div>
              </div>

              {/* Oyun Tarzı Profili */}
              <div className="pa-section">
                <div className="pa-section-title">Oyun Tarzı</div>
                <div className="trait-list">
                  {report.traits.map((t) => (
                    <div key={t.key} className="trait-row" title={t.hint}>
                      <span className="trait-name">{t.label}</span>
                      <div className="trait-bar">
                        <div
                          className="trait-fill"
                          style={{
                            width: `${t.value}%`,
                            background: t.value === maxTrait ? archetype.color : 'var(--accent)',
                          }}
                        />
                      </div>
                      <span className="trait-val">{t.value}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Kısa Öne Çıkanlar */}
              {report.insights.length > 0 && (
                <div className="pa-highlights">
                  {report.insights.slice(0, 2).map((line, i) => (
                    <div key={i} className="pa-highlight">
                      {line}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {tab === 'performance' && (
            <>
              {/* Zaman Sınıfı & Rating */}
              {report.classDeltas.length > 0 && (
                <div className="pa-section">
                  <div className="pa-section-title">Zaman Sınıfı</div>
                  <div className="pa-table">
                    {report.classDeltas.map((d) => (
                      <div key={d.cls} className="pa-trow">
                        <div className="pa-tcol-main">
                          <strong>{CLASS_TR[d.cls] ?? d.cls}</strong>
                          <span className="muted small">{d.count} maç</span>
                        </div>
                        <span className="pa-tnum">%{d.winRate}</span>
                        <span className="pa-tnum muted">{d.avgAccuracy !== undefined ? `%${d.avgAccuracy.toFixed(1)}` : '—'}</span>
                        <div className="pa-tcol-end">
                          {d.ratingEnd !== undefined && <span className="pa-tnum">{d.ratingEnd}</span>}
                          {d.delta !== undefined && (
                            <span className={`delta-pill ${d.delta > 0 ? 'pos' : d.delta < 0 ? 'neg' : 'flat'}`}>
                              {d.delta > 0 ? `+${d.delta}` : d.delta}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Beyaz vs Siyah */}
              <div className="pa-section">
                <div className="pa-section-title">Renk Dengesi</div>
                <div className="pa-colors">
                  <div className="pa-color-item">
                    <div className="pa-color-head">
                      <span className="side-dot w" />
                      <span>Beyaz</span>
                      <span className="muted small">{report.white.total} maç</span>
                      <strong>%{report.white.winRate}</strong>
                    </div>
                    <div className="trait-bar">
                      <div className="trait-fill" style={{ width: `${report.white.winRate}%` }} />
                    </div>
                  </div>
                  <div className="pa-color-item">
                    <div className="pa-color-head">
                      <span className="side-dot b" />
                      <span>Siyah</span>
                      <span className="muted small">{report.black.total} maç</span>
                      <strong>%{report.black.winRate}</strong>
                    </div>
                    <div className="trait-bar">
                      <div className="trait-fill" style={{ width: `${report.black.winRate}%` }} />
                    </div>
                  </div>
                </div>
              </div>

              {/* Saat Dilimi */}
              <div className="pa-section">
                <div className="pa-section-title">Saat Dilimi · Kazanma oranı</div>
                <div className="pa-hours">
                  {report.hourBuckets.map((h) => (
                    <div
                      key={h.key}
                      className={`pa-hour ${report.bestHour?.key === h.key ? 'best' : ''}`}
                      title={h.total ? `${h.label}: ${h.wins}/${h.total} galibiyet (%${h.winRate})` : `${h.label}: maç yok`}
                    >
                      <span className="pa-hour-label">{h.label.split(' ')[0]}</span>
                      <div className="pa-hour-track">
                        <div
                          className="pa-hour-fill"
                          style={{ height: h.total ? `${Math.max(4, h.winRate)}%` : '0%' }}
                        />
                      </div>
                      <strong className="pa-hour-val">{h.total ? `%${h.winRate}` : '—'}</strong>
                      <span className="muted small">
                        {h.total ? `${h.total} maç · ${h.wins}G` : '0 maç'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Sonuç Şekli */}
              <div className="pa-split">
                <div className="pa-method-card">
                  <div className="pa-section-title">Galibiyet Şekli</div>
                  <div className="pa-method-line"><span>Mat</span><strong>{report.winMethods.checkmate}</strong></div>
                  <div className="pa-method-line"><span>Terk</span><strong>{report.winMethods.resign}</strong></div>
                  <div className="pa-method-line"><span>Süre</span><strong>{report.winMethods.timeout}</strong></div>
                </div>
                <div className="pa-method-card">
                  <div className="pa-section-title">Mağlubiyet Şekli</div>
                  <div className="pa-method-line"><span>Mat</span><strong>{report.lossMethods.checkmate}</strong></div>
                  <div className="pa-method-line"><span>Terk</span><strong>{report.lossMethods.resign}</strong></div>
                  <div className="pa-method-line"><span>Süre</span><strong>{report.lossMethods.timeout}</strong></div>
                </div>
              </div>

              {/* En Büyük Zafer */}
              {report.biggestWin && (
                <button
                  className="pa-biggest"
                  onClick={() => {
                    onOpenGame(report.biggestWin!.gameId);
                    onClose();
                  }}
                >
                  <div>
                    <div className="muted small">En Büyük Zafer</div>
                    <strong>
                      {report.biggestWin.opponent} · {report.biggestWin.oppRating}
                    </strong>
                    <div className="muted small">{report.biggestWin.opening}</div>
                  </div>
                  <IconExternal size={15} />
                </button>
              )}
            </>
          )}

          {tab === 'openings' && (
            <>
              {report.bestOpenings.length === 0 && report.worstOpenings.length === 0 ? (
                <div className="pa-empty muted small">En az 2 kez oynanan açılış bulunamadı.</div>
              ) : (
                <div className="pa-openings-wrap">
                  {report.bestOpenings.length > 0 && (
                    <div className="pa-section">
                      <div className="pa-section-title">Güçlü Açılışlar</div>
                      <div className="pa-op-list">
                        {report.bestOpenings.map((op) => (
                          <button
                            key={`best-${op.name}`}
                            className="pa-op-item good"
                            onClick={() => {
                              onSelectOpening(op.name);
                              onClose();
                            }}
                          >
                            <div className="pa-op-top">
                              <span className="pa-op-name">{op.name}</span>
                              <strong>%{op.winRate}</strong>
                            </div>
                            <div className="pa-op-bar">
                              <div className="trait-bar">
                                <div className="trait-fill win" style={{ width: `${op.winRate}%` }} />
                              </div>
                              <span className="muted small">{op.total} maç</span>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {report.worstOpenings.length > 0 && (
                    <div className="pa-section">
                      <div className="pa-section-title">Geliştirilecek Açılışlar</div>
                      <div className="pa-op-list">
                        {report.worstOpenings.map((op) => (
                          <button
                            key={`worst-${op.name}`}
                            className="pa-op-item bad"
                            onClick={() => {
                              onSelectOpening(op.name);
                              onClose();
                            }}
                          >
                            <div className="pa-op-top">
                              <span className="pa-op-name">{op.name}</span>
                              <strong>%{op.winRate}</strong>
                            </div>
                            <div className="pa-op-bar">
                              <div className="trait-bar">
                                <div className="trait-fill loss" style={{ width: `${op.winRate}%` }} />
                              </div>
                              <span className="muted small">{op.total} maç</span>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
