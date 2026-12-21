import { useState } from 'react';
import { useArchive } from '../lib/archive';
import { focusOf, lessons, puzzleKey, type Attempt, type Report } from '../analysis/study';

const average = (nums: (number | undefined)[]) => {
  const values = nums.filter((n): n is number => n !== undefined);
  return values.length
    ? (values.reduce((a, b) => a + b, 0) / values.length).toLocaleString('tr-TR', { maximumFractionDigits: 1 })
    : '—';
};
const blunders = (r: Report) => r.moments.filter((m) => m.blunder).length;
export function Growth({ reports, tries }: { reports: Report[]; tries: Record<string, Attempt> }) {
  const group = reports.filter((r) => r.accuracy !== undefined).slice(0, 30);
  if (!group.length)
    return <p className="muted">İlk analiz tamamlandığında kişisel çalışma önerilerin burada görünecek.</p>;
  const focus = focusOf(group);
  const puzzles = group.flatMap((r) =>
    r.moments
      .filter((m) => m.puzzle)
      .map((m) => ({
        href: '#/train/' + r.key + '/' + m.index,
        due: tries[puzzleKey(r.key, m.index)]?.due ?? 0,
        tags: m.tags,
      })),
  );
  const due = puzzles
    .filter((p) => p.due <= Date.now())
    .sort((a, b) => Number(b.tags.includes(focus?.[0])) - Number(a.tags.includes(focus?.[0])) || a.due - b.due);
  const half = Math.floor(group.length / 2);
  return (
    <section className="lesson">
      <small>Son {group.length} analiz · Bu cihaz</small>
      <h2>{focus ? focus[0] : 'Oyun özeti'}</h2>
      {focus && (
        <p>
          {focus[1]} hamlede görüldü. {lessons[focus[0]]}
        </p>
      )}
      {due.length > 0 ? (
        <a className="action" href={due[0].href}>
          Çalışmaya başla · {due.length} konum
        </a>
      ) : puzzles.length > 0 ? (
        <p>Sonraki tekrar {new Date(Math.min(...puzzles.map((p) => p.due))).toLocaleString('tr-TR')}</p>
      ) : (
        <p>Tekrar bekleyen konum yok.</p>
      )}
      <details>
        <summary>Gelişim ayrıntıları</summary>
        <p>Oyun başına büyük hata · {average(group.map(blunders))}</p>
        {half >= 2 && (
          <p>
            Önceki {half} oyun → son {half} oyun · {average(group.slice(half, half * 2).map(blunders))} →{' '}
            {average(group.slice(0, half).map(blunders))}
          </p>
        )}
        {['Açılış', 'Orta oyun', 'Oyun sonu'].map((s, i) => (
          <p key={s}>
            {s} doğruluğu · {average(group.map((r) => r.phases[i]))} / 100
          </p>
        ))}
        <p>30 saniye altında oyun başına hata · {average(group.map((r) => r.clockErrors))}</p>
        <p>Kaçırılan fırsat · {group.flatMap((r) => r.moments).filter((m) => m.missed).length}</p>
        <p>Kaçan mat · {group.flatMap((r) => r.moments).filter((m) => m.tags.includes('Kaçan mat')).length}</p>
        <p>
          Kaçan çatal veya açmaz ·{' '}
          {
            group
              .flatMap((r) => r.moments)
              .filter((m) => m.tags.includes('Kaçan çatal') || m.tags.includes('Kaçan açmaz')).length
          }
        </p>
        <p>Çok iyi veya harika hamle · {group.flatMap((r) => r.strong).length}</p>
        <small>Analiz sırasına göre. Süre veya evre bilgisi eksik oyunlar ilgili ortalamaya katılmaz.</small>
      </details>
    </section>
  );
}
export function LibraryPage() {
  const { reports, bookmarks, tries, ready } = useArchive();
  const [tab, setTab] = useState('Geçmiş');
  const [user, setUser] = useState('');
  const users = [...new Set(reports.map((r) => r.user))];
  const active = user || users.find((u) => u !== 'örnek') || users[0];
  return (
    <div className="study-page">
      <h1>Çalışmalarım</h1>
      <div className="quick">
        {['Geçmiş', 'Gelişimim', 'Favoriler', 'Notlar', 'Repertuvar'].map((t) => (
          <button key={t} className={'chip ' + (tab === t ? 'on' : '')} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab === 'Gelişimim' ? (
        <>
          {!!users.length && (
            <select aria-label="Oyuncu" value={active} onChange={(e) => setUser(e.target.value)}>
              {users.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
          )}
          <Growth reports={reports.filter((r) => r.user === active)} tries={tries} />
        </>
      ) : (
        <div className="shelf">
          {tab === 'Geçmiş'
            ? reports.map((r) => (
                <a key={r.key} href={'#/study/' + r.key}>
                  <span>
                    {r.title}
                    <small>
                      {r.user} · {new Date(r.date).toLocaleDateString('tr-TR')}
                    </small>
                  </span>
                  {r.accuracy === undefined ? 'İncele' : '%' + r.accuracy.toFixed(1)}
                </a>
              ))
            : bookmarks
                .filter((b) => (tab === 'Favoriler' ? b.favorite : tab === 'Notlar' ? b.text : b.opening))
                .map((b) => (
                  <a key={puzzleKey(b.key, b.index)} href={'#/study/' + b.key + '/' + b.index}>
                    <span>
                      {b.title}
                      <small>{tab === 'Repertuvar' ? b.opening : b.text}</small>
                    </span>{' '}
                    →
                  </a>
                ))}
          {ready && (
            <p className="empty-shelf muted">Burada henüz bir kayıt yok. Analiz ekranında bir konum kaydedebilirsin.</p>
          )}
        </div>
      )}
    </div>
  );
}
