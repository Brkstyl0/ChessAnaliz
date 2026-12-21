import { useEffect, useRef, useState } from 'react';
import { chessgroundDests } from 'chessops/compat';
import { Board } from '../components/Board';
import { acceptable, lessons, puzzleKey, reviewKey, schedule, type Study, type Report } from '../analysis/study';
import { idbGet, idbSet } from '../lib/idb';
import { useArchive } from '../lib/archive';
import { useSettings } from '../lib/settings';
import { getLiveEngine } from '../engine/engine';
import { forColor, terminalAnalysis, toWhite, winPct, type PosAnalysis } from '../analysis/review';
import { playLine, posFromFen, toEngineUci, userMove, type LineStep } from '../lib/chess';
import { playClassCue, playSound, soundForSan, stopCue } from '../lib/sound';

interface Task {
  study: Study;
  report: Report;
  before: PosAnalysis;
  index: number;
}
export function PracticePage({ id, index }: { id: string; index: number }) {
  const [task, setTask] = useState<Task>();
  const [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    (async () => {
      const study = await idbGet<Study>('study:' + id);
      const report = await idbGet<Report>('report:' + id);
      const before = report && ((await idbGet<PosAnalysis[]>(reviewKey(report.gameId, report.depth))) ??
        (await idbGet<PosAnalysis[]>(`review:v3:${report.gameId}:${report.depth}`)) ??
        (await idbGet<PosAnalysis[]>(`review:v2:${report.gameId}:${report.depth}`)) ??
        (await idbGet<PosAnalysis[]>(`review:v1:${report.gameId}:${report.depth}`)))?.[index - 1];
      if (!alive) return;
      if (!study || !report?.moments.some((m) => m.index === index && m.puzzle) || !before?.lines[0]?.pv.length)
        setError(true);
      else setTask({ study, report, before, index });
    })();
    return () => {
      alive = false;
    };
  }, [id, index]);
  if (!task)
    return <p className="pad">{error ? 'Çalışma bulunamadı. Oyunu yeniden analiz et.' : 'Konum yükleniyor…'}</p>;
  return <Exercise {...task} />;
}

function Exercise({ study, report, before, index }: Task) {
  const { game, color } = study;
  const settings = useSettings();
  const { reports, tries, ready } = useArchive();
  const [hint, setHint] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<LineStep>();
  const [solved, setSolved] = useState(false);
  const [compare, setCompare] = useState(false);
  const [promotion, setPromotion] = useState('');
  const [saved, setSaved] = useState(true);
  const alive = useRef(true);
  const attempted = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      getLiveEngine().stop();
      stopCue();
    };
  }, []);
  const ply = game.plies[index - 1];
  const best = playLine(ply.fenBefore, before.lines[0].pv, 1)[0];
  const current = compare ? ply : answer;
  const fen = current?.fen ?? ply.fenBefore;
  const pos = posFromFen(fen);
  const id = puzzleKey(report.key, index);
  const next = reports
    .filter((r) => r.user === report.user)
    .flatMap((r) => r.moments.filter((m) => m.puzzle).map((m) => ({ key: r.key, index: m.index })))
    .find((p) => puzzleKey(p.key, p.index) !== id && (tries[puzzleKey(p.key, p.index)]?.due ?? 0) <= Date.now());
  const tag = report.moments.find((m) => m.index === index)?.tags[0];
  function finish(step: LineStep, ok: boolean) {
    setAnswer(step);
    setSolved(ok);
    setMessage('');
    playSound(soundForSan(step.san), settings.sound);
    if (ok && settings.sound && settings.cues) playClassCue('great');
    const result = schedule(tries[id], ok && !attempted.current && !hint);
    void idbSet('attempt:' + id, { ...result, id }).then(setSaved);
  }
  async function attempt(uci: string) {
    setPromotion('');
    const step = playLine(fen, [uci])[0];
    if (!step || busy || answer) return;
    if (acceptable(before, uci, color) && (!best.san.endsWith('#') || step.san.endsWith('#'))) return finish(step, true);
    setBusy(true);
    try {
      const after = posFromFen(step.fen);
      const terminal = terminalAnalysis(after);
      const score =
        terminal?.lines[0].score ??
        (
          await getLiveEngine().analyze(step.fen, {
            depth: Math.max(14, before.depth),
            movetime: 1400,
            multipv: 1,
            chess960: game.chess960,
            isStale: () => !alive.current,
          })
        ).map((l) => toWhite(l, after.turn))[0]?.score;
      if (!alive.current) return;
      if (!score) throw new Error();
      const loss = forColor(winPct(before.lines[0].score), color) - forColor(winPct(score), color);
      if (loss <= 2 && (best.san.endsWith('#') ? after.isCheckmate() : true)) finish(step, true);
      else {
        attempted.current = true;
        setMessage(step.san + ' denedin. Daha güçlü bir hamle ara.');
      }
    } catch {
      setMessage('Hamle değerlendirilemedi. Tekrar dene.');
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  return (
    <div className="analysis practice">
      <div className="board-wrap">
        <Board
          fen={fen}
          orientation={color}
          turnColor={pos.turn}
          lastMove={current?.lastMove}
          check={pos.isCheck()}
          dests={answer || busy || promotion || !ready ? new Map() : chessgroundDests(pos, { chess960: game.chess960 })}
          shapes={hint && !answer ? [{ orig: best.lastMove[0], brush: 'green' }] : []}
          pulseKey={solved && !compare ? id : undefined}
          pulseColor="#429865"
          onMove={(from, to) => {
            const m = userMove(pos, from, to);
            if (!m) return;
            if (m.promotion) setPromotion(from + to);
            else void attempt(toEngineUci(pos, m, game.chess960));
          }}
        />
      </div>
      <section className="panel">
        <div className="lesson" aria-live="polite">
          <small>
            {ply.moveNumber}. hamle · {color === 'white' ? 'Beyaz' : 'Siyah'} oynar
          </small>
          <h2>{answer ? (solved ? 'Güçlü hamleyi buldun!' : 'Çözüm') : 'Ne oynardın?'}</h2>
          {answer ? (
            <>
              <p>
                {answer.san === best.san
                  ? 'Motorun seçimi ' + best.san
                  : answer.san + ' da güçlü. Motorun ilk tercihi ' + best.san}
                .
              </p>
              {tag && <p>{lessons[tag]}</p>}
              <div className="segmented">
                <button className={compare ? 'on' : ''} onClick={() => setCompare(true)}>
                  Oyunda · {ply.san}
                </button>
                <button className={!compare ? 'on' : ''} onClick={() => setCompare(false)}>
                  {solved ? 'Çözümün' : 'Çözüm'} · {answer.san}
                </button>
              </div>
              {!saved && <p role="alert">Tekrar kaydedilemedi.</p>}
              {next && (
                <a className="action" href={'#/train/' + next.key + '/' + next.index}>
                  Sonraki konum →
                </a>
              )}
            </>
          ) : (
            <>
              <p>{busy ? 'Hamle kontrol ediliyor…' : message || 'Tahtada en güçlü hamleyi oyna.'}</p>
              {promotion ? (
                <div className="quick">
                  {['Vezir', 'Kale', 'Fil', 'At'].map((n, i) => (
                    <button className="chip" key={n} onClick={() => attempt(promotion + 'qrbn'[i])}>
                      {n}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="quick">
                  <button disabled={busy || hint} className="chip" onClick={() => setHint(true)}>
                    İpucu
                  </button>
                  <button disabled={busy || !ready} className="chip" onClick={() => finish(best, false)}>
                    Çözümü göster
                  </button>
                </div>
              )}
              {hint && <p>{best.lastMove[0]} karesindeki taşı düşün.</p>}
              {!promotion && (
                <details>
                  <summary>Klavyeyle oyna</summary>
                  <form className="entry" onSubmit={(e) => {
                    e.preventDefault();
                    const input = e.currentTarget.elements.namedItem('move') as HTMLInputElement;
                    const uci = input.value.trim().toLowerCase();
                    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci) || !playLine(fen, [uci]).length) {
                      setMessage('Başlangıç ve hedef karelerini kontrol et.');
                      return;
                    }
                    void attempt(uci);
                  }}>
                    <input name="move" placeholder="Ör. e2e4" aria-label="Başlangıç ve hedef karesi" maxLength={5}/>
                    <button className="chip" disabled={busy || !ready}>Oyna</button>
                  </form>
                </details>
              )}
            </>
          )}
        </div>
        <a className="library-link" href={'#/study/' + report.key + '/' + index}>
          Oyuna dön
        </a>
      </section>
    </div>
  );
}
