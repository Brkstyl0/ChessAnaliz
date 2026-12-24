import { swipeStep } from '../lib/swipe';
import { MoveBadge } from '../components/MoveBadge';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Color } from 'chessops/types';
import { opposite } from 'chessops/util';
import { chessgroundDests } from 'chessops/compat';
import type { DrawShape } from 'chessground/draw';
import type { Key as CgKey } from 'chessground/types';
import { getMonthGames, gameId, isSupported } from '../lib/chesscom';
import { fromChessCom, formatClock } from '../lib/game';
import { posFromFen, playLine, toEngineUci, userMove, figurine, type LineStep } from '../lib/chess';
import { idbGet, idbSet } from '../lib/idb';
import { useSettings } from '../lib/settings';
import { playClassCue, playSound, soundForSan, stopCue } from '../lib/sound';
import { cueFor } from '../lib/feedback';
import { fenKey, getLiveEngine } from '../engine/engine';
import {
  BAD_CLASSES,
  CLASS_INFO,
  classifyPly,
  computeDetailedStats,
  formatScore,
  summarize,
  toWhite,
  winPct,
  type Line,
  type MoveClass,
  type MoveEval,
  type PosAnalysis,
} from '../analysis/review';
import { explainPly, type Chain } from '../analysis/explain';
import { Board } from '../components/Board';
import { EvalBar, EvalGraph } from '../components/Eval';
import { MoveList } from '../components/MoveList';
import { ChainView } from '../components/ChainView';
import { StatsPanel } from '../components/StatsPanel';
import {
  IconClose,
  IconExternal,
  IconFirst,
  IconFlip,
  IconLast,
  IconNext,
  IconPause,
  IconPlay,
  IconPrev,
  IconRestart,
} from '../components/Icons';

import { buildReport, studyKey, titleOf, type Study } from '../analysis/study';
import { useReview } from '../analysis/useReview';
import { saveStudy } from '../lib/archive';
import { StudyTools } from '../components/StudyTools';

export function AnalysisPage({
  user,
  year,
  month,
  id,
  start = 0,
}: {
  user?: string;
  year?: number;
  month?: number;
  id: string;
  start?: number;
}) {
  const [study, setStudy] = useState<Study>();
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    (async () => {
      let s: Study | undefined;
      if (user && year && month) {
        const g = (await getMonthGames(user, year, month)).find((x) => gameId(x) === id || x.uuid === id);
        if (!g || !isSupported(g)) throw new Error('Oyun bulunamadı veya desteklenmiyor.');
        s = {
          game: fromChessCom(g, id),
          user: user.toLowerCase(),
          source: 'Chess.com',
          color: g.black.username.toLowerCase() === user.toLowerCase() ? 'black' : 'white',
          profile: '/u/' + encodeURIComponent(user) + '/' + year + '/' + month,
        };
      } else s = await idbGet<Study>('study:' + id);
      if (!s) throw new Error('Bu cihazda kayıt bulunamadı.');
      if (s.game.plies.length) {
        const { markOpenings } = await import('../analysis/openings');
        markOpenings(s.game);
      }
      if (alive) setStudy(s);
    })().catch((e) => {
      if (alive) setError(e.message);
    });
    return () => {
      alive = false;
    };
  }, [id, user, year, month]);
  if (error)
    return (
      <p className="error pad" role="alert">
        {error}
      </p>
    );
  if (!study) return <p className="muted pad">Oyun yükleniyor…</p>;
  return <AnalysisView study={study} start={start} />;
}

interface Explore {
  base: number;
  steps: (LineStep & { matched?: boolean })[];
}
interface Preview {
  title: string;
  fromFen: string;
  steps: LineStep[];
  idx: number; // 0 = başlangıç pozisyonu
  playing: boolean;
}

const MARK_CLASSES = new Set<MoveClass>([...BAD_CLASSES, 'great', 'brilliant']);

const arrow = (uci: string, brush: string, label?: string): DrawShape => ({
  orig: uci.slice(0, 2) as CgKey,
  dest: uci.slice(2, 4) as CgKey,
  brush,
  ...(label ? { label: { text: label } } : {}),
});

function useIsMobile() {
  const [mobile, setMobile] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 900px)').matches : false,
  );
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 900px)');
    const onChange = () => setMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return mobile;
}

function AnalysisView({ study, start }: { study: Study; start: number }) {
  const { game, color: myColor } = study;
  const key = studyKey(study);
  const [storageError, setStorageError] = useState('');
  const N = game.plies.length;
  const settings = useSettings();
  const isMobile = useIsMobile();
  const [cur, setCur] = useState(Number.isInteger(start) && start >= 0 && start <= N ? start : 0);
  const [tab, setTab] = useState<'moves' | 'stats'>('moves');
  const { analyses, reviewing, reviewError, complete } = useReview(game);
  const [explore, setExplore] = useState<Explore | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [hoverArrow, setHoverArrow] = useState<{ uci: string; brush: string } | null>(null);
  const [live, setLive] = useState<{ fen: string; depth: number; lines: Line[] } | null>(null);

  const [orientation, setOrientation] = useState<Color>(myColor);
  const pending = useRef<{ index: number; time: number } | null>(null);
  const [advancing, setAdvancing] = useState(false);
  const [, setTick] = useState(0);

  const evals = useMemo<(MoveEval | undefined)[]>(
    () =>
      game.plies.map((p, i) => {
        const b = analyses[i];
        const a = analyses[i + 1];
          return b && a ? classifyPly(p, b, a, analyses[i - 1]) : undefined;
      }),
    [analyses, game],
  );
  const summary = useMemo(() => summarize(game, evals), [game, evals]);
  const detailedStats = useMemo(() => computeDetailedStats(game, evals), [game, evals]);
  const done = analyses.filter(Boolean).length;
  const report = useMemo(
    () =>
      complete
        ? buildReport(study, settings.depth, analyses as PosAnalysis[], evals, detailedStats, summary[myColor].accuracy)
        : null,
    [complete, study, settings.depth, analyses, evals, detailedStats, summary, myColor],
  );
  useEffect(() => {
    void saveStudy(study).catch((e) => setStorageError(e.message));
  }, [study]);
  useEffect(() => {
    void idbSet('last', { key, index: cur, title: titleOf(game) });
  }, [cur, key, game]);
  useEffect(() => {
    if (!report) return;
    void (async () => {
      const previous = await idbGet<typeof report>('report:' + key);
      if (!(await idbSet('report:' + key, { ...report, date: previous?.date ?? report.date })))
        setStorageError('Özet kaydedilemedi.');
    })();
  }, [report, key]);

  // ---------- Gösterilen pozisyon ----------
  const exploring = !!explore?.steps.length;
  const view = useMemo(() => {
    if (preview) {
      const s = preview.idx > 0 ? preview.steps[preview.idx - 1] : undefined;
      return { fen: s ? s.fen : preview.fromFen, lastMove: s?.lastMove };
    }
    if (explore && explore.steps.length) {
      const s = explore.steps[explore.steps.length - 1];
      return { fen: s.fen, lastMove: s.lastMove };
    }
    const ply = cur > 0 ? game.plies[cur - 1] : undefined;
    return { fen: ply ? ply.fen : game.initialFen, lastMove: ply?.lastMove };
  }, [preview, explore, cur, game]);

  const pos = useMemo(() => posFromFen(view.fen), [view.fen]);
  const dests = useMemo(
    () => (preview ? new Map() : (chessgroundDests(pos, { chess960: game.chess960 }) as Map<CgKey, CgKey[]>)),
    [pos, preview, game.chess960],
  );

  // ---------- Canlı analiz (keşif veya henüz incelenmemiş pozisyon) ----------
  const stored = !exploring && !preview ? analyses[cur] : undefined;
  const needLive = !preview && !stored && (exploring || !reviewing);
  const liveToken = useRef(0);
  const liveCache = useRef(new Map<string, { depth: number; lines: Line[] }>());

  useEffect(() => {
    const token = ++liveToken.current;
    const eng = getLiveEngine();
    eng.stop();
    if (!needLive || pos.isEnd()) return;
    const fen = view.fen;
    const fk = fenKey(fen);
    const cached = liveCache.current.get(fk);
    if (cached) {
      setLive({ fen, ...cached });
      if (cached.depth >= 20) return;
    }
    const turn = pos.turn;
    const t = setTimeout(() => {
      eng
        .analyze(fen, {
          depth: 20,
          movetime: 3000,
          multipv: 3,
          chess960: game.chess960,
          isStale: () => token !== liveToken.current,
          onUpdate: (raw) => {
            if (token === liveToken.current && raw.length) {
              const entry = { depth: raw[0].depth, lines: raw.map((r) => toWhite(r, turn)) };
              liveCache.current.set(fk, entry);
              setLive({ fen, ...entry });
            }
          },
        })
        .catch(() => undefined);
    }, 25);
    return () => clearTimeout(t);
  }, [view.fen, needLive, pos, game.chess960]);
  useEffect(() => () => getLiveEngine().stop(), []);

  const liveHere = live && live.fen === view.fen ? live : null;
  const lines: Line[] = stored?.lines ?? liveHere?.lines ?? [];
  const depthShown = stored?.depth ?? liveHere?.depth;
  const barScore = preview ? undefined : lines[0]?.score;

  // ---------- Gezinme ----------
  const activeEv = !preview && !exploring && cur > 0 ? evals[cur - 1] : undefined;
  const own = game.plies[cur - 1]?.color === myColor;
  const cue = activeEv && cueFor(activeEv.cls, own);
  useEffect(() => {
    if (preview || !settings.sound || !settings.cues) {
      pending.current = null;
      stopCue();
      return;
    }
    if (exploring) return;
    if (pending.current?.index !== cur || !activeEv) return;
    if (cue && performance.now() - pending.current.time < 1200) playClassCue(cue);
    pending.current = null;
  }, [cur, activeEv, cue, preview, exploring, settings.sound, settings.cues]);
  useEffect(() => stopCue, []);

  const go = useCallback(
    (i: number) => {
      const next = Math.max(0, Math.min(N, i));
      if (next !== cur) {
        setAdvancing(next > cur);
        pending.current = next > cur ? { index: next, time: performance.now() } : null;
        if (!next) stopCue();
      }
      if (next !== cur && next > 0) {
        playSound(soundForSan(game.plies[next - 1].san), settings.sound);
      }
      setHoverArrow(null);
      setPreview(null);
      setExplore(null);
      setCur(next);
    },
    [N, cur, game.plies, settings.sound],
  );

  const jumpBad = useCallback(
    (dir: -1 | 1) => {
      for (let i = cur + dir; i >= 1 && i <= N; i += dir) {
        const ev = evals[i - 1];
        if (ev && BAD_CLASSES.has(ev.cls) && game.plies[i - 1].color === myColor) {
          go(i);
          setTab('moves');
          return;
        }
      }
    },
    [cur, N, evals, go, game.plies, myColor],
  );

  const startChain = useCallback((c: { title: string; fromFen: string; steps: LineStep[] }, idx = 1) => {
    setPreview({ title: c.title, fromFen: c.fromFen, steps: c.steps, idx, playing: false });
  }, []);

  const back = useCallback(() => {
    if (preview) {
      if (preview.idx === 0) setPreview(null);
      else setPreview({ ...preview, idx: preview.idx - 1, playing: false });
    } else if (explore && explore.steps.length) {
      const steps = explore.steps.slice(0, -1);
      setExplore(steps.length ? { ...explore, steps } : null);
    } else go(cur - 1);
  }, [preview, explore, cur, go]);

  const forward = useCallback(() => {
    if (preview) {
      if (preview.idx < preview.steps.length) {
        playSound(soundForSan(preview.steps[preview.idx].san), settings.sound);
        setPreview({ ...preview, idx: preview.idx + 1 });
      }
    } else if (!exploring) go(cur + 1);
  }, [preview, exploring, cur, go, settings.sound]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (
        el &&
        (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
      )
        return;
      if (e.key === 'ArrowLeft' && e.shiftKey) jumpBad(-1);
      else if (e.key === 'ArrowRight' && e.shiftKey) jumpBad(1);
      else if (e.key === 'ArrowLeft') back();
      else if (e.key === 'ArrowRight') forward();
      else if (e.key === 'Home') go(0);
      else if (e.key === 'End') go(N);
      else if (e.key === 'Escape') {
        if (preview) setPreview(null);
        else if (explore) setExplore(null);
      } else if (e.key === 'f' || e.key === 'F') setOrientation((o) => opposite(o));
      else if (e.key === ' ' && preview) setPreview({ ...preview, playing: !preview.playing });
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [back, forward, go, jumpBad, N, preview, explore]);

  // Zincir otomatik oynatma
  useEffect(() => {
    if (!preview?.playing) return;
    if (preview.idx >= preview.steps.length) {
      setPreview({ ...preview, playing: false });
      return;
    }
    const t = setTimeout(() => {
      playSound(soundForSan(preview.steps[preview.idx].san), settings.sound);
      setPreview((p) => (p ? { ...p, idx: p.idx + 1 } : p));
    }, 850);
    return () => clearTimeout(t);
  }, [preview, settings.sound]);

  const onMove = (orig: CgKey, dest: CgKey) => {
    const move = userMove(pos, orig, dest);
    if (!move) {
      setTick((t) => t + 1);
      return;
    }
    const uci = toEngineUci(pos, move, game.chess960);
    if (!exploring && cur < N && game.plies[cur].uci === uci) {
      go(cur + 1);
      return;
    }
    const step = playLine(view.fen, [uci]);
    if (!step[0]) return;
    pending.current = null;
    const matched =
      pos.turn === myColor &&
      (dests.size > 1 || (dests.get(orig)?.length ?? 0) > 1) &&
      (depthShown ?? 0) >= 12 &&
      lines[0]?.pv[0] === uci;
    playSound(soundForSan(step[0].san), settings.sound);
    if (matched && settings.sound && settings.cues) playClassCue('best');
    setExplore((e) => ({ base: e?.base ?? cur, steps: [...(e?.steps ?? []), { ...step[0], matched }] }));
  };

  // ---------- Tahta şekilleri ----------
  const matched = !preview && explore?.steps.at(-1)?.matched;
  const shapes = useMemo(() => {
    const s: DrawShape[] = [];
    if (preview) return s;
    if (!exploring && cur > 0) {
      const ev = evals[cur - 1];
      if (hoverArrow) {
        s.push(arrow(hoverArrow.uci, hoverArrow.brush));
      } else if (ev && BAD_CLASSES.has(ev.cls)) {
        const reply = analyses[cur]?.lines[0]?.pv[0];
        if (reply) s.push(arrow(reply, 'red'));
        const best = analyses[cur - 1]?.lines[0]?.pv[0];
        if (best && (!reply || best.slice(0, 4) !== reply.slice(0, 4))) {
          s.push(arrow(best, 'green'));
        }
      }
    } else if (lines[0]?.pv[0] && (exploring || (cur === 0 && tab === 'moves'))) {
      s.push(arrow(lines[0].pv[0], 'blue'));
    }
    return s;
  }, [preview, exploring, cur, evals, analyses, lines, game, hoverArrow, matched, view.lastMove, tab]);
  const positive = matched ? 'best' : cue && cue !== 'blunder' ? cue : undefined;
  const lastMoveColor = matched ? CLASS_INFO.best.color : activeEv ? CLASS_INFO[activeEv.cls].color : undefined;
  const pulseColor = matched || (advancing && cue) ? lastMoveColor : undefined;
  const pulseKey = pulseColor ? `${cur}-${explore?.steps.length ?? 0}` : undefined;

  // ---------- Açıklama ----------
  const explanation = useMemo(() => {
    if (exploring || cur === 0) return null;
    const ev = evals[cur - 1];
    const b = analyses[cur - 1];
    const a = analyses[cur];
    return ev && b && a ? explainPly(game, cur, b, a, ev) : null;
  }, [exploring, cur, evals, analyses, game]);

  const wins = useMemo(() => analyses.map((a) => (a ? winPct(a.lines[0]?.score) : undefined)), [analyses]);
  const scores = useMemo(() => analyses.map((a) => a?.lines[0]?.score), [analyses]);
  const graphLabels = useMemo(
    () => [
      'Başlangıç',
      ...game.plies.map((p) => `${p.moveNumber}${p.color === 'white' ? '.' : '…'} ${figurine(p.san)}`),
    ],
    [game.plies],
  );
  const marks = useMemo(
    () => evals.flatMap((e, i) => (e && MARK_CLASSES.has(e.cls) ? [{ i: i + 1, cls: e.cls }] : [])),
    [evals],
  );

  const clockFor = (c: Color) => {
    for (let i = cur; i >= 1; i--) {
      const p = game.plies[i - 1];
      if (p.color === c && p.clock !== undefined) return p.clock;
    }
    const base = game.timeControl?.split('+')[0];
    return base && /^\d+$/.test(base) ? +base : undefined;
  };

  const top = opposite(orientation);
  const player = (c: Color) => {
    const p = c === 'white' ? game.white : game.black;
    const sm = summary[c];
    const toMove = !preview && !exploring && pos.turn === c;
    return (
      <div className={`player ${toMove ? 'to-move' : ''}`}>
        <span className={`side-dot ${c === 'white' ? 'w' : 'b'}`} />
        <span className="pname">{p.name}</span>
        {p.rating && <span className="muted">{p.rating}</span>}
        <span className="spacer" />
        {c === myColor && positive && (
          <span className="decision" role="status">
            <MoveBadge cls={positive} size={16}/> {matched ? 'Motorun seçimi' : CLASS_INFO[positive].label}
          </span>
        )}
        {sm.accuracy !== undefined && (
          <span className="acc" title="Doğruluk">
            %{sm.accuracy.toFixed(1)}
          </span>
        )}
        {clockFor(c) !== undefined && <span className="clock">{formatClock(clockFor(c))}</span>}
      </div>
    );
  };

  const swipe = useRef<{x:number; y:number; id:number} | null>(null);
  const suppressClick = useRef(false);
  const gestures = isMobile ? {
    onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
      suppressClick.current = false;
      swipe.current = e.isPrimary ? {x:e.clientX, y:e.clientY, id:e.pointerId} : null;
      if (swipe.current) (e.target as Element).setPointerCapture(e.pointerId);
    },
    onPointerCancel() { swipe.current = null; },
    onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
      const start = swipe.current;
      swipe.current = null;
      if (!start || start.id !== e.pointerId) return;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      suppressClick.current = Math.hypot(dx,dy) > 12;
      const step = swipeStep(dx,dy);
      if (step === 1) forward();
      if (step === -1) back();
    },
    onClickCapture(e: React.MouseEvent) {
      if (suppressClick.current && e.detail) {
        e.preventDefault();
        e.stopPropagation();
      }
      suppressClick.current = false;
    },
  } : {};
  const controlsEl = (
    <div {...gestures} className={`controls ${isMobile ? 'mobile-controls' : ''}`}>
      <button className="icon-btn" onClick={() => go(0)} aria-label="Başlangıca git" title="Başa (Home)">
        <IconFirst size={16} />
      </button>
      <button className="icon-btn nav-main" onClick={back} aria-label="Önceki hamle" title="Geri (←)">
        <IconPrev size={18} />
      </button>
      <button className="icon-btn nav-main" onClick={forward} aria-label="Sonraki hamle" title="İleri (→)">
        <IconNext size={18} />
      </button>
      <button className="icon-btn" onClick={() => go(N)} aria-label="Sona git" title="Sona (End)">
        <IconLast size={16} />
      </button>
      <span className="ctrl-sep" />
      <button
        className="icon-btn"
        onClick={() => jumpBad(-1)}
        aria-label="Önceki hataya git"
        title="Önceki hata (Shift+←)"
      >
        ‹?
      </button>
      <button
        className="icon-btn"
        onClick={() => jumpBad(1)}
        aria-label="Sonraki hataya git"
        title="Sonraki hata (Shift+→)"
      >
        ?›
      </button>
      {!isMobile && <span className="spacer" />}
      <button
        className="icon-btn"
        onClick={() => setOrientation((o) => opposite(o))}
        aria-label="Tahtayı çevir"
        title="Tahtayı çevir (F)"
      >
        <IconFlip size={15} />
      </button>
      {game.url && (
        <a
          className="icon-btn"
          href={game.url}
          target="_blank"
          rel="noreferrer"
          aria-label="Kaynağında aç"
          title="Kaynağında aç"
        >
          <IconExternal size={15} />
        </a>
      )}
    </div>
  );

  return (
    <div className="analysis">
      <div className="board-col">
        <div {...gestures} className="player-row">{player(top)}</div>
        <div className="board-row">
          <EvalBar win={winPct(barScore)} score={barScore} orientation={orientation} />
          <div className="board-wrap">
            <Board
              fen={view.fen}
              orientation={orientation}
              turnColor={pos.turn}
              lastMove={view.lastMove}
              lastMoveColor={lastMoveColor}
              pulseKey={pulseKey}
              moveClass={matched ? 'best' : activeEv?.cls}
              pulseColor={pulseColor}
              check={pos.isCheck()}
              dests={dests}
              shapes={shapes}
              onMove={onMove}
            />
          </div>
        </div>
        <div {...gestures} className="player-row">{player(orientation)}</div>
        {isMobile && (!!N || exploring || preview) && controlsEl}
        {!!N && (
          <div className="graph-row">
            <EvalGraph wins={wins} scores={scores} labels={graphLabels} marks={marks} cur={cur} onSelect={go} />
          </div>
        )}
      </div>

      <aside className="panel">
        <div className="panel-tabs">
          <div className="segmented" role="tablist" aria-label="Analiz paneli sekmeleri">
            <button
              role="tab"
              aria-selected={tab === 'moves'}
              className={tab === 'moves' ? 'on' : ''}
              onClick={() => setTab('moves')}
            >
              Hamleler
            </button>
            {!!N && (
              <button
                role="tab"
                aria-selected={tab === 'stats'}
                className={tab === 'stats' ? 'on' : ''}
                onClick={() => setTab('stats')}
              >
                İstatistikler
              </button>
            )}
          </div>
        </div>

        {storageError && <div role="alert">{storageError}</div>}
        {reviewError && (
          <div className="error small" role="alert">
            {reviewError}
          </div>
        )}

        {reviewing && (
          <div
            className="progress"
            role="progressbar"
            aria-label="Oyun analiz ilerlemesi"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round((done / (N + 1)) * 100)}
          >
            <div className="progress-bar" style={{ width: `${(done / (N + 1)) * 100}%` }} />
            <span>
              Analiz ediliyor…{' '}
              {done === N + 1 ? '· kritik hamleler doğrulanıyor' : Math.round((done / (N + 1)) * 100) + '%'}
            </span>
          </div>
        )}

        {tab === 'stats' ? (
          <StatsPanel
            game={game}
            summary={summary}
            stats={detailedStats}
            onJump={(idx) => {
              go(idx);
              setTab('moves');
            }}
          />
        ) : (
          <>
            <div className="review-scroll" key={cur}>
              {exploring && (
                <div className="explore-bar">
                  <span className="muted small">Keşif</span>
                  <ChainView
                    steps={explore!.steps}
                    tone="neutral"
                    activeIdx={explore!.steps.length}
                    onPick={(i) => setExplore((ex) => (ex ? { ...ex, steps: ex.steps.slice(0, i) } : null))}
                  />
                  <button
                    className="icon-btn"
                    onClick={() => setExplore(null)}
                    aria-label="Keşif modundan çık"
                    title="Keşif modundan çık (Esc)"
                  >
                    <IconClose size={14} />
                  </button>
                </div>
              )}

              {preview ? (
                <div className="card preview-card">
                  <div className="card-head">
                    <strong>{preview.title}</strong>
                    <span className="spacer" />
                    <button
                      className="icon-btn"
                      onClick={() => setPreview({ ...preview, idx: 0, playing: true })}
                      aria-label="Baştan oynat"
                      title="Baştan oynat"
                    >
                      <IconRestart size={15} />
                    </button>
                    <button
                      className="icon-btn"
                      onClick={() =>
                        setPreview({
                          ...preview,
                          playing: !preview.playing,
                          idx: preview.idx >= preview.steps.length ? 0 : preview.idx,
                        })
                      }
                      aria-label={preview.playing ? 'Duraklat' : 'Oynat'}
                      title="Oynat / Duraklat (Boşluk)"
                    >
                      {preview.playing ? <IconPause size={14} /> : <IconPlay size={14} />}
                    </button>
                    <button
                      className="icon-btn"
                      onClick={() => setPreview(null)}
                      aria-label="Önizlemeyi kapat"
                      title="Kapat (Esc)"
                    >
                      <IconClose size={15} />
                    </button>
                  </div>
                  <ChainView
                    steps={preview.steps}
                    tone="neutral"
                    activeIdx={preview.idx}
                    onPick={(i) => setPreview({ ...preview, idx: i, playing: false })}
                  />
                </div>
              ) : explanation ? (
                <ExplainCard
                  explanation={explanation}
                  ev={evals[cur - 1]!}
                  onChain={startChain}
                  onHoverArrow={setHoverArrow}
                />
              ) : exploring || !N || cur > 0 ? (
                <div className="card explain explain-empty">
                  <div className="card-head">
                    <strong>
                      {game.white.name} – {game.black.name}
                    </strong>
                  </div>
                  <p className="muted small">
                    {exploring || !N
                      ? 'Tahtada bir hamle dene veya motorun önerisini incele.'
                      : 'Bu hamlenin analizi hazırlanıyor…'}
                  </p>
                </div>
              ) : null}

              {!exploring && !preview && (
                <>
                  {report?.moments.some((m) => m.index === cur && m.puzzle) && (
                    <a className="library-link" href={'#/train/' + report.key + '/' + cur}>
                      Tekrar dene
                    </a>
                  )}
                  <StudyTools key={cur} study={study} index={cur} orientation={orientation} ev={activeEv} />
                </>
              )}
            </div>
            {!!N && (
              <MoveList
                plies={game.plies}
                evals={evals}
                cur={exploring ? explore!.base : cur}
                whiteName={game.white.name}
                blackName={game.black.name}
                onSelect={go}
              />
            )}
            {(tab === 'moves' || exploring) && !preview && (
              <details className="engine-fold" open={exploring || !N || !isMobile}>
                <summary>Motor önerileri</summary>
                <EngineLines
                  fen={view.fen}
                  lines={preview ? [] : lines}
                  depth={depthShown}
                  onPick={(steps) => startChain({ title: 'Motor varyantı', fromFen: view.fen, steps })}
                />
              </details>
            )}
          </>
        )}

        {!isMobile && (!!N || exploring || preview) && controlsEl}
      </aside>
    </div>
  );
}

function ExplainCard({
  explanation,
  ev,
  onChain,
  onHoverArrow,
}: {
  explanation: ReturnType<typeof explainPly>;
  ev: MoveEval;
  onChain: (c: Chain, idx?: number) => void;
  onHoverArrow: (a: { uci: string; brush: string } | null) => void;
}) {
  const info = CLASS_INFO[ev.cls];
  const wb = Math.round(ev.winBefore);
  const wa = Math.round(ev.winAfter);
  const diff = Math.round(ev.winAfter - ev.winBefore);
  const deltaLabel = diff === 0 ? '±0%' : diff > 0 ? `+%${diff}` : `−%${Math.abs(diff)}`;
  const showDelta = !Number.isNaN(wb) && !Number.isNaN(wa);

  return (
    <div className="card explain" style={{ '--cls-color': info.color } as React.CSSProperties}>
      <div className="card-head">
        <MoveBadge cls={ev.cls} size={24}/>
        <strong>{explanation.headline}</strong>
        {showDelta && (
          <span className={`win-delta-pill ${diff < -5 ? 'bad' : diff > 2 ? 'good' : 'flat'}`}>{deltaLabel}</span>
        )}
      </div>
      {showDelta && (
        <div className="win-delta-wrap" title={`Kazanma şansı: %${wb} → %${wa}`}>
          <div className="win-delta-track">
            <div className="win-delta-fill" style={{ width: `${wa}%`, background: info.color }} />
            <span className="win-delta-before" style={{ left: `${wb}%` }} />
          </div>
          <span className="win-delta-nums muted small">
            %{wb} → %{wa}
          </span>
        </div>
      )}
      {explanation.tags.length > 0 && (
        <div className="motif-tags">
          {explanation.tags.map((t) => (
            <span key={t} className="motif-tag">
              {t}
            </span>
          ))}
        </div>
      )}
      {explanation.sentences.map((s, i) => (
        <p key={i}>{s}</p>
      ))}
      {explanation.chains.length > 0 && (
        <details className="chains">
          <summary>Devam hamleleri</summary>
          {explanation.chains.map((c, i) => (
            <div className="chain-block" key={i}>
              <div className="chain-title">
                <span className={`tone ${c.tone}`} />
                {c.title}
                <button className="link" onClick={() => onChain(c, 0)} title="Zinciri tahtada oynat">
                  ▶ oynat
                </button>
              </div>
              <ChainView
                steps={c.steps}
                tone={c.tone}
                max={8}
                onPick={(idx) => onChain(c, idx)}
                onHover={(idx) => {
                  if (idx === null) {
                    onHoverArrow(null);
                    return;
                  }
                  const step = c.steps[idx];
                  if (!step) return;
                  // Kötü zincirde çift indeksler rakip (kırmızı), tek indeksler senin cevabın (mavi)
                  const brush = c.tone === 'bad' ? (idx % 2 === 0 ? 'red' : 'blue') : 'green';
                  onHoverArrow({ uci: step.uci, brush });
                }}
              />
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

function EngineLines({
  fen,
  lines,
  depth,
  onPick,
}: {
  fen: string;
  lines: Line[];
  depth?: number;
  onPick: (steps: LineStep[]) => void;
}) {
  const rendered = useMemo(() => lines.map((l) => ({ l, steps: playLine(fen, l.pv, 8) })), [fen, lines]);
  if (!rendered.length) return null;
  return (
    <div className="engine">
      <div className="engine-head muted small">Stockfish 19 {depth ? `· derinlik ${depth}` : ''}</div>
      {rendered.map(({ l, steps }, i) => (
        <button key={i} className="engine-line" onClick={() => onPick(playLine(fen, l.pv, 16))}>
          <span className={`score ${winPct(l.score) >= 50 ? 'w' : 'b'}`}>{formatScore(l.score)}</span>
          <span className="pv">
            {steps.map((s, k) => (
              <span key={k}>
                {s.color === 'white' ? `${s.moveNumber}. ` : k === 0 ? `${s.moveNumber}… ` : ''}
                {figurine(s.san)}{' '}
              </span>
            ))}
          </span>
        </button>
      ))}
    </div>
  );
}
