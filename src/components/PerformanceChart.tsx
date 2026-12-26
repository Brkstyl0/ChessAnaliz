import { useEffect, useRef, useState } from 'react';
import { getMonthGames, gameId, isSupported, type CCGame, type MonthRef } from '../lib/chesscom';
import { fromChessCom } from '../lib/game';
import { idbGet, idbSet } from '../lib/idb';
import { DEPTHS, useSettings, type DepthLevel } from '../lib/settings';
import { getReviewPool } from '../engine/engine';
import { reviewGame, type PosAnalysis } from '../analysis/review';
import { reviewKey } from '../analysis/study';
import { performance, recentGames, period, trend, trendChange } from '../analysis/performance';

const labels: Record<string,string> = { all:'Tümü', blitz:'Blitz', rapid:'Rapid', bullet:'Bullet', daily:'Günlük' };
type Props = { games: CCGame[]; user: string; month: MonthRef };
type Result = ReturnType<typeof performance> & { quick?: boolean };

export function PerformanceChart({games,user,month,months}: Props & {months:MonthRef[]}) {
  const {depth} = useSettings();
  const [rows,setRows] = useState<CCGame[]>();
  const [failed,setFailed] = useState(false);
  useEffect(()=>{
    let alive = true;
    const now = Date.now()/1000;
    const start = new Date((now-period)*1000);
    const refs = months.filter(m=>Date.UTC(m.year,m.month,1)>start.getTime());
    Promise.all(refs.map(m=>m.year===month.year && m.month===month.month
      ? games : getMonthGames(user,m.year,m.month))).then(parts=>{
        if (alive) {
          setRows(recentGames(parts.flat(),'all',now));
          setFailed(false);
        }
      }).catch(()=>{if(alive) setFailed(true);});
    return ()=>{alive=false;};
  },[games,months,user,month]);
  if(failed) return <p role="alert">Son 30 gün yüklenemedi. Maçları yenile.</p>;
  if (!rows) return <p className="muted">Son 30 gün yükleniyor…</p>;
  if (!rows.length) return <p className="muted">Son 30 günde tamamlanmış maç yok.</p>;
  return <Series key={user+depth} games={rows} user={user} depth={depth}/>;
}

function Series({games,user,depth}: Omit<Props,'month'> & {depth:DepthLevel}) {
  const [category,setCategory] = useState('all');
  const types = ['all',...new Set(games.map(g=>g.time_class))];
  const current = types.includes(category) ? category : 'all';
  const shown = games.filter(g=>current==='all'||g.time_class===current);
  const [results,setResults] = useState<Record<string,Result>>({});
  const [active,setActive] = useState('');
  const [status,setStatus] = useState('');
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const job = useRef<{task:AbortController; analyze:boolean} | null>(null);
  const available = shown.filter(isSupported);
  const missing = available.filter(g=>!results[gameId(g)]);
  const completed = available.length - missing.length;
  const color = (g:CCGame) => g.white.username.toLowerCase()===user.toLowerCase() ? 'white' : 'black';
  const opponent = (g:CCGame) => g[color(g)==='white'?'black':'white'].username;

  async function run(analyze:boolean, full=false) {
    const task = new AbortController();
    job.current = {task,analyze};
    const cancelled = () => task.signal.aborted;
    setBusy(analyze);
    setStatus('');
    let failures = 0, unsaved = false;
    try {
      const {markOpenings} = await import('../analysis/openings');
      const queue = [...(full ? available.filter(g=>results[gameId(g)]?.quick) : analyze ? missing : games.filter(isSupported))].reverse();
      for (const [i,g] of queue.entries()) {
        if (cancelled()) return;
        const id = gameId(g), key = reviewKey(id,depth);
        try {
          const saved = await idbGet<PosAnalysis[]>(key) ??
            (g.uuid && g.uuid !== id ? await idbGet<PosAnalysis[]>(reviewKey(g.uuid,depth)) : undefined);
          if (cancelled()) return;
          const quickKey = 'trend:v1:'+ (g.uuid || id) + ':' + color(g);
          if (!saved && !full) {
            const quick = await idbGet<Result>(quickKey);
            if (cancelled()) return;
            if (quick) setResults(prev=>({...prev,[id]:quick}));
            if (quick || !analyze) continue;
          }
          const game = fromChessCom(g,id);
          markOpenings(game);
          const size = game.plies.length+1;
          const valid = (p:PosAnalysis[]) => p.length===size && p.every(x=>x?.lines[0]);
          let positions = saved;
          if (!positions || !valid(positions)) {
            if (!analyze) continue;
            setStatus(`${full?'Tam analiz':'Hızlı tarama'} · ${i+1}/${queue.length} · ${opponent(g)}`);
            const acc:PosAnalysis[] = Array(size).fill(undefined);
            const budget = full ? DEPTHS[depth] : {depth:10,nodes:6000,preview:true};
            await reviewGame(getReviewPool(),game,budget,(idx,p)=>{ acc[idx]=p; },cancelled);
            if (cancelled()) return;
            if (!full) {
              const quick = {...performance(game,color(g),acc),quick:true};
              if (!await idbSet(quickKey,quick)) unsaved = true;
              if (!cancelled()) setResults(prev=>({...prev,[id]:quick}));
              continue;
            }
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

  const played = shown.filter(g=>results[gameId(g)]?.elo != null);
  const quickCount = available.filter(g=>results[gameId(g)]?.quick).length;
  const scores = played.map(g=>results[gameId(g)].elo!);
  const values = trend(scores);
  const comparison = trendChange(scores);
  const last = values.length-1;
  const delta = comparison?.delta ?? null;
  const idx = played.findIndex(g=>gameId(g)===active);
  const index = idx<0 ? last : idx;
  const selected = played[index];
  const date = (g:CCGame) => new Date(g.end_time*1000).toLocaleDateString('tr-TR',{day:'numeric',month:'short'});
  const stamp = selected && new Date(selected.end_time*1000);
  const bottom = Math.max(0,Math.floor((Math.min(...values)-50)/100)*100);
  const top = Math.ceil((Math.max(...values)+50)/100)*100;
  const x = (i:number)=>last>0 ? 100*i/last : 50;
  const y = (v:number)=>100*(top-v)/(top-bottom);
  const points = values.map((v,i)=>x(i)+','+y(v)).join(' ');
  const change = delta===null ? '—' : delta>0 ? '↑ +'+delta : delta<0 ? '↓ '+delta : '0';
  return <section className="lesson performance">
    <div className="perf-head">
      <h2>Son 30 gün</h2>
      <div className="segmented" aria-label="Oyun türü">
        {types.map(t=><button key={t} aria-pressed={current===t} className={current===t?'on':''}
          onClick={()=>{setCategory(t);setActive('');}}>{labels[t] ?? t}</button>)}
      </div>
    </div>
    <div className="perf-numbers">
      <div>Oynanan maç<strong>{shown.length}</strong></div>
      <div>Tahmini Elo<strong>{values[last] ?? '—'}</strong></div>
      <div>Değişim<strong style={{color:delta ? delta>0?'var(--accent)':'#d86a56':undefined}}>{change}</strong></div>
    </div>
    <small>{completed} maç incelendi · {played.length} maç puanlandı{completed>played.length && ` · ${completed-played.length} kısa maç`}</small>
    {comparison && <small>{comparison.size===1 ? 'Değişim ilk ve son puanlı maçı karşılaştırır.' : `Değişim ilk ${comparison.size} ve son ${comparison.size} puanlı maçın ortalamalarını karşılaştırır.`}</small>}
    {quickCount>0 && <small>{quickCount} maç hızlı tarandı. Tam analizde puanlar değişebilir.</small>}
    {loading && <small>Kayıtlar okunuyor…</small>}
    {status && <small role="status">{status}</small>}
    {busy ? <button className="link" onClick={()=>{ stop(); setBusy(false); setStatus(''); }}>Durdur</button>
      : !loading && missing.length>0 && <button className="action" onClick={()=>void run(true)}>Kalan {missing.length} maçı hızlı tara</button>}
    {!busy && !loading && quickCount>0 && <button className="link" onClick={()=>void run(true,true)}>Tam analiz yap · {quickCount} maç</button>}
    {available.length<shown.length && <small>{shown.length-available.length} maç motor analizine uygun değil.</small>}
    {last>0 && <>
      <div className="perf-caption">Elo eğilimi <small>Son {Math.min(5,played.length)} puanlı maçın ortalaması · Ayrıntılar için çizgiye dokun.</small></div>
      <div className="perf-plot">
        {[top,(top+bottom)/2,bottom].map(v=><div className="perf-grid" key={v} style={{top:y(v)+'%'}}><span>{v}</span></div>)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polygon points={'0,100 '+points+' 100,100'} fill="currentColor" opacity=".09"/>
          <polyline points={points} stroke="currentColor" strokeWidth="2.5" vectorEffect="non-scaling-stroke" fill="none" strokeLinejoin="round"/>
        </svg>
        {values.map((v,i)=><i key={i} className={index===i?'selected':''} style={{left:x(i)+'%',top:y(v)+'%'}}/>)}
        <input type="range" min={0} max={last} value={index} aria-label="Grafikte maç seç"
          aria-valuetext={date(selected)+' · '+opponent(selected)+' · '+values[index]}
          onChange={e=>setActive(gameId(played[Number(e.target.value)]))}/>
      </div>
      <div className="perf-axis"><span>{date(played[0])} · {values[0]}</span><span>{date(played[last])} · {values[last]}</span></div>
    </>}
    {selected && stamp && <div aria-live="polite" className="perf-detail">
      <a href={`#/g/${encodeURIComponent(user)}/${stamp.getUTCFullYear()}/${stamp.getUTCMonth()+1}/${gameId(selected)}`}>{date(selected)} · {opponent(selected)} ↗</a>
      <span>Maç {results[gameId(selected)].elo} · Ortalama {values[index]}</span>
    </div>}
    {last<1 && !loading && !busy && <p>Yükseliş veya düşüşü görmek için en az iki puanlı maç gerekiyor.</p>}
    <details><summary>Stockfish · {DEPTHS[depth].label} · Tahmin nasıl hesaplanıyor?</summary>
      <p>Deneysel Elo, son 5 puanlı maçın ortalamasıdır. İlk 5 maçta mevcut puanlar kullanılır. Her nokta bir puanlı maçı temsil eder. Hızlı tarama daha az konum inceler. Tam analiz yapıldığında o maçın puanı güncellenir.</p>
      <p>Kitap ve zorunlu hamleler, kazanma şansının %10’un altında kaldığı konumlar ve %90 üzerindeki üstünlüğü koruyan hamleler sayılmaz. En az 6 karar gerekir.</p>
      <p>Maç puanı, 0–1 arası ortalama hamle doğruluğunun dördüncü kuvvetinin 2800 ile çarpılmasıyla bulunur. En yakın 10’a yuvarlanır ve en az 100 gösterilir. Bu ölçek gerçek Elo ile kalibre edilmedi. Chess.com puanları kullanılmaz.</p>
    </details>
  </section>;
}
