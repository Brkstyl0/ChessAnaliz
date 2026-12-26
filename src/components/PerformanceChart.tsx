import { useEffect, useRef, useState } from 'react';
import { gameId, isSupported, type CCGame, type MonthRef } from '../lib/chesscom';
import { fromChessCom } from '../lib/game';
import { idbGet, idbSet } from '../lib/idb';
import { DEPTHS, useSettings, type DepthLevel } from '../lib/settings';
import { getReviewPool } from '../engine/engine';
import { reviewGame, type PosAnalysis } from '../analysis/review';
import { reviewKey } from '../analysis/study';
import { performance, recentGames } from '../analysis/performance';

const labels: Record<string,string> = { blitz:'Blitz', rapid:'Rapid', bullet:'Bullet', daily:'Günlük' };
type Props = { games: CCGame[]; user: string; month: MonthRef };
type Result = ReturnType<typeof performance>;

export function PerformanceChart({games,user,month}: Props) {
  const {depth} = useSettings();
  const [selected,setSelected] = useState('');
  const types = [...new Set(games.filter(isSupported).map(g=>g.time_class))];
  const category = types.includes(selected) ? selected : types[0];
  if (!category) return null;
  const rows = recentGames(games, category);
  return <section className="lesson performance">
    <div className="perf-head">
      <h2>Tahmini Elo <small>Deneysel · Hamle kalitesine göre</small></h2>
      <div className="segmented" aria-label="Oyun türü">
        {types.map(t=><button key={t} aria-pressed={category===t} className={category===t?'on':''}
          onClick={()=>setSelected(t)}>{labels[t] ?? t}</button>)}
      </div>
    </div>
    <Series key={[user,depth,category,...rows.map(gameId)].join(':')} games={rows} user={user} month={month} depth={depth}/>
    <details><summary>Nasıl hesaplanıyor?</summary>
      <p>Seçili ayda bu türdeki son 10 maç değerlendirilir. Stockfish analizinde kitap hamleleri, zorunlu hamleler ve kazanma şansının %10’un altında olduğu konumlar dışarıda kalır. %90 üzerindeki üstünlüğü koruyan hamleler de sayılmaz.</p>
      <p>En az 6 karar gerekir. Ortalama hamle doğruluğunu 100’e bölüp dördüncü kuvvetini 2800 ile çarpıyoruz. Sonuç en yakın 10’a yuvarlanır ve en az 100 gösterilir.</p>
      <p>Bu deneysel ölçek oyuncu verileriyle kalibre edilmedi. Gerçek Elo ölçmez. Chess.com puanları ve doğrulukları kullanılmaz.</p>
    </details>
  </section>;
}

function Series({games,user,month,depth}: Props & {depth:DepthLevel}) {
  const [results,setResults] = useState<Record<string,Result>>({});
  const [active,setActive] = useState('');
  const [status,setStatus] = useState('');
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const job = useRef<{task:AbortController; analyze:boolean} | null>(null);
  const missing = games.filter(g=>!results[gameId(g)]);
  const color = (g:CCGame) => g.white.username.toLowerCase()===user.toLowerCase() ? 'white' : 'black';
  const opponent = (g:CCGame) => g[color(g)==='white'?'black':'white'].username;

  async function run(analyze:boolean) {
    const task = new AbortController();
    job.current = {task,analyze};
    const cancelled = () => task.signal.aborted;
    setBusy(analyze);
    let failures = 0, unsaved = false;
    try {
      const {markOpenings} = await import('../analysis/openings');
      const queue = [...missing].reverse();
      for (const [i,g] of queue.entries()) {
        if (cancelled()) return;
        const id = gameId(g), key = reviewKey(id,depth);
        try {
          const saved = await idbGet<PosAnalysis[]>(key);
          if (cancelled()) return;
          if (!saved && !analyze) continue;
          const game = fromChessCom(g,id);
          markOpenings(game);
          const size = game.plies.length+1;
          const valid = (p:PosAnalysis[]) => p.length===size && p.every(x=>x?.lines[0]);
          let positions = saved;
          if (!positions || !valid(positions)) {
            if (!analyze) continue;
            setStatus(`Analiz ediliyor · ${i+1}/${queue.length} · ${opponent(g)}`);
            const acc:PosAnalysis[] = Array(size).fill(undefined);
            await reviewGame(getReviewPool(),game,DEPTHS[depth],(idx,p)=>{ acc[idx]=p; },cancelled);
            if (cancelled()) return;
            if (!valid(acc)) throw Error('Eksik analiz');
            positions = acc;
            if (!await idbSet(key,positions)) unsaved = true;
          }
          if (cancelled()) return;
          const value = performance(game,color(g),positions);
          setResults(prev=>({...prev,[id]:value}));
        } catch { failures++; }
      }
    } catch { failures++; }
    finally {
      if (!cancelled()) {
        setStatus(failures ? 'Bazı analizler yüklenemedi. Tekrar deneyebilirsin.' : unsaved ? 'Sonuçlar bu cihaza kaydedilemedi.' : '');
        setBusy(false);
        setLoading(false);
        job.current = null;
      }
    }
  }
  function stop() {
    job.current?.task.abort();
    if (job.current?.analyze) getReviewPool().stopAll();
    job.current = null;
  }
  useEffect(()=>{
    void run(false);
    return stop;
  },[]);

  const played = games.filter(g=>results[gameId(g)]?.elo != null);
  const selected = games.find(g=>gameId(g)===active) ?? played.at(-1);
  const avg = played.length ? Math.round(played.reduce((sum,g)=>sum+results[gameId(g)].elo!,0)/played.length) : null;
  const max = Math.max(500,...played.map(g=>results[gameId(g)].elo!));
  const date = (g:CCGame) => new Date(g.end_time*1000).toLocaleDateString('tr-TR',{day:'numeric',month:'short'});
  return <>
    <small>Stockfish · {DEPTHS[depth].label} · {played.length}/{games.length} maç puanlandı{avg!==null && ` · Ortalama ${avg}`}</small>
    {played.length>0 && <div className="perf-bars">
      {games.map((g,i)=>{
        const id=gameId(g), r=results[id], label=r?.elo ?? (r?'Kısa':'—');
        return <button key={id} aria-pressed={g===selected} onClick={()=>setActive(id)}
          aria-label={`${i+1}. maç, ${opponent(g)}, ${date(g)}, ${r?.elo ?? (r?'Yetersiz karar':'Analiz bekliyor')}`}>
          <b>{label}</b><span style={{height:r?.elo ? 110*r.elo/max : 2}}/><small>{i+1}</small>
        </button>;
      })}
    </div>}
    {selected && <div aria-live="polite" className="perf-detail">
      <a href={`#/g/${encodeURIComponent(user)}/${month.year}/${month.month}/${gameId(selected)}`}>{date(selected)} · {opponent(selected)} ↗</a>
      <span>{results[gameId(selected)]?.elo ?? (results[gameId(selected)]?'6 karardan az':'Analiz bekliyor')}</span>
    </div>}
    {loading && <small>Kayıtlar okunuyor…</small>}
    {!played.length && !status && !loading && <p>{missing.length ? 'Maçlarını analiz ederek grafiği oluştur.' : 'Bu maçlarda puanlama için yeterli karar yok.'}</p>}
    {status && <small role="status">{status}</small>}
    {busy ? <button className="link" onClick={()=>{ stop(); setBusy(false); setStatus(''); }}>Durdur</button>
      : !loading && missing.length>0 && <button className="link" onClick={()=>void run(true)}>{missing.length} maçı analiz et</button>}
  </>;
}
