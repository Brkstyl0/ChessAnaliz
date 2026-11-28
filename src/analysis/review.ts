// Oyun incelemesi: her pozisyonu motorla değerlendirir, hamleleri sınıflandırır ve detaylı istatistikler üretir.
import type { Color } from 'chessops/types';
import type { Position } from 'chessops/chess';
import { opposite } from 'chessops/util';
import type { EnginePool, RawLine } from '../engine/engine';
import { fenKey } from '../engine/engine';
import type { LoadedGame, Ply } from '../lib/game';
import { pieceCounts, posFromFen, ROLES, VALUE } from '../lib/chess';
import { idbGet, idbSet } from '../lib/idb';

export const MATE_CP = 100000;

/** Her zaman BEYAZ bakış açısından. */
export interface Score {
  cp?: number;
  mate?: number;
}

export interface Line {
  score: Score;
  pv: string[];
}

export interface PosAnalysis {
  depth: number;
  lines: Line[]; // [0] en iyi
}

export function toWhite(raw: RawLine, turn: Color): Line {
  const s = turn === 'white' ? 1 : -1;
  return {
    score: raw.mate !== undefined ? { mate: raw.mate * s } : { cp: (raw.cp ?? 0) * s },
    pv: raw.pv,
  };
}

/** Beyazın kazanma olasılığı (0–100), Lichess formülü. */
export function winPct(s: Score | undefined): number {
  if (!s) return 50;
  if (s.mate !== undefined) return s.mate > 0 ? 100 : s.mate < 0 ? 0 : 50;
  const cp = Math.max(-1000, Math.min(1000, s.cp ?? 0));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

export const forColor = (whitePct: number, c: Color) => (c === 'white' ? whitePct : 100 - whitePct);

export function formatScore(s: Score | undefined): string {
  if (!s) return '';
  if (s.mate !== undefined) return s.mate === 0 ? '#' : `${s.mate > 0 ? '+' : '-'}M${Math.abs(s.mate)}`;
  const cp = s.cp ?? 0;
  if (Math.abs(cp) >= MATE_CP) return '#';
  const v = cp / 100;
  return (v > 0 ? '+' : '') + v.toFixed(1);
}

export function terminalAnalysis(pos: Position): PosAnalysis | null {
  if (pos.isCheckmate()) return { depth: 0, lines: [{ score: { cp: pos.turn === 'white' ? -MATE_CP : MATE_CP }, pv: [] }] };
  if (pos.isEnd()) return { depth: 0, lines: [{ score: { cp: 0 }, pv: [] }] };
  return null;
}

// Oturum içi bellek önbelleği (aynı açılış / tekrar pozisyonları sıfır sürede döner)
const memFenCache = new Map<string, PosAnalysis>();

export async function reviewGame(
  pool: EnginePool,
  game: LoadedGame,
  limits: { depth: number; movetime: number },
  onPos: (i: number, pa: PosAnalysis) => void,
  isCancelled: () => boolean,
) {
  await pool.newGame();
  const fens = [game.initialFen, ...game.plies.map((p) => p.fen)];
  const results: (PosAnalysis | undefined)[] = Array(fens.length).fill(undefined);

  // 1. Aşama: Önbellek + bitmiş pozisyonlar anında, kalanlar MultiPV=1 ile paralel havuzda
  const todo: number[] = [];
  for (let i = 0; i < fens.length; i++) {
    const pos = posFromFen(fens[i]);
    const term = terminalAnalysis(pos);
    if (term) {
      results[i] = term;
      onPos(i, term);
      continue;
    }
    const ck = `fen:v1:${game.chess960 ? '960:' : ''}${fenKey(fens[i])}`;
    const hit = memFenCache.get(ck) ?? (await idbGet<PosAnalysis>(ck));
    if (hit && hit.depth >= limits.depth) {
      memFenCache.set(ck, hit);
      results[i] = hit;
      onPos(i, hit);
    } else {
      todo.push(i);
    }
  }

  await pool.runAll(
    todo,
    async (engine, i) => {
      if (isCancelled()) return;
      const pos = posFromFen(fens[i]);
      const raw = await engine.analyze(fens[i], { ...limits, multipv: 1, chess960: game.chess960, isStale: isCancelled });
      if (isCancelled() || !raw.length) return;
      const pa: PosAnalysis = { depth: raw[0].depth, lines: raw.map((r) => toWhite(r, pos.turn)) };
      results[i] = pa;
      const ck = `fen:v1:${game.chess960 ? '960:' : ''}${fenKey(fens[i])}`;
      memFenCache.set(ck, pa);
      void idbSet(ck, pa);
      onPos(i, pa);
    },
    isCancelled,
  );

  if (isCancelled()) return;

  // 2. Aşama: Yalnızca oyuncunun en iyi hamleyi oynadığı kritik pozisyonlarda MultiPV=2 (Çok iyi / Harika tespiti için)
  const candidates: number[] = [];
  for (let i = 0; i < game.plies.length; i++) {
    const pa = results[i];
    const ply = game.plies[i];
    if (pa && pa.lines.length < 2 && ply.legalCount > 1 && pa.lines[0]?.pv[0] === ply.uci) {
      candidates.push(i);
    }
  }

  await pool.runAll(
    candidates,
    async (engine, i) => {
      if (isCancelled()) return;
      const pos = posFromFen(fens[i]);
      const raw = await engine.analyze(fens[i], {
        depth: Math.max(12, limits.depth - 2),
        movetime: Math.min(600, limits.movetime),
        multipv: 2,
        chess960: game.chess960,
        isStale: isCancelled,
      });
      if (isCancelled() || raw.length < 2) return;
      const existing = results[i]!;
      const merged: PosAnalysis = {
        depth: Math.max(existing.depth, raw[0].depth),
        lines: [existing.lines[0], toWhite(raw[1], pos.turn)],
      };
      results[i] = merged;
      const ck = `fen:v1:${game.chess960 ? '960:' : ''}${fenKey(fens[i])}`;
      memFenCache.set(ck, merged);
      void idbSet(ck, merged);
      onPos(i, merged);
    },
    isCancelled,
  );
}

// ---------- Sınıflandırma ----------

export type MoveClass =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'
  | 'forced';

export const CLASS_ORDER: MoveClass[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'inaccuracy',
  'mistake',
  'blunder',
  'forced',
];

export const CLASS_INFO: Record<MoveClass, { label: string; symbol: string; color: string }> = {
  brilliant: { label: 'Harika hamle', symbol: '!!', color: '#1baca6' },
  great: { label: 'Çok iyi', symbol: '!', color: '#3b82c4' },
  best: { label: 'En iyi', symbol: '★', color: '#5a9a5b' },
  excellent: { label: 'Mükemmel', symbol: '✓', color: '#78ad5e' },
  good: { label: 'İyi', symbol: '✓', color: '#96ad7d' },
  inaccuracy: { label: 'Zayıf hamle', symbol: '?!', color: '#e1a72a' },
  mistake: { label: 'Hata', symbol: '?', color: '#e07b2b' },
  blunder: { label: 'Büyük hata', symbol: '??', color: '#cf4436' },
  forced: { label: 'Zorunlu', symbol: '□', color: '#8d8d86' },
};

export const BAD_CLASSES = new Set<MoveClass>(['inaccuracy', 'mistake', 'blunder']);

export interface MoveEval {
  cls: MoveClass;
  winBefore: number; // hamleyi yapanın bakış açısından
  winAfter: number;
  drop: number;
  accuracy: number;
  isBest: boolean;
}

/** Oynanan hamle bir taş fedası mı (taş değeri >= 3 olan bir taş tehdit altına/feda edilip rakibin en iyi yanıtı onu alıyorsa)? */
function isSacrifice(ply: Ply, after: PosAnalysis): boolean {
  const beforePos = posFromFen(ply.fenBefore);
  const afterPos = posFromFen(ply.fen);
  const movedPiece = beforePos.board.get(ply.move.from);
  if (!movedPiece || VALUE[movedPiece.role] < 3) return false;
  const captured = beforePos.board.get(ply.move.to);
  if (captured && VALUE[captured.role] >= VALUE[movedPiece.role]) return false;
  // Rakibin en iyi cevabı bizim taşımızı alıyorsa veya oynadığımız taş rakip tarafından saldırı altındayken korumasız/daha değerliyse
  const replyUci = after.lines[0]?.pv[0];
  if (!replyUci) return false;
  const replyTo = replyUci.slice(2, 4);
  const opp = opposite(ply.color);
  const attackers = afterPos.kingAttackers(ply.move.to, opp, afterPos.board.occupied);
  const defenders = afterPos.kingAttackers(ply.move.to, ply.color, afterPos.board.occupied);
  const replyCapturesMoved = replyTo === ply.lastMove[1];
  return replyCapturesMoved && (defenders.isEmpty() || !attackers.isEmpty());
}

export function classifyPly(ply: Ply, before: PosAnalysis, after: PosAnalysis): MoveEval {
  const c = ply.color;
  const winBefore = forColor(winPct(before.lines[0]?.score), c);
  const winAfter = forColor(winPct(after.lines[0]?.score), c);
  const drop = Math.max(0, winBefore - winAfter);
  const accuracy = Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * drop) - 3.1669));
  const isBest = before.lines[0]?.pv[0] === ply.uci;
  const second = before.lines[1];
  const gap = second ? winBefore - forColor(winPct(second.score), c) : 0;

  let cls: MoveClass;
  if (ply.legalCount === 1) {
    cls = 'forced';
  } else if (isBest && winAfter >= 45 && winBefore < 94 && isSacrifice(ply, after) && gap >= 8) {
    cls = 'brilliant';
  } else if (isBest) {
    cls = gap >= 12 && winAfter < 97 ? 'great' : 'best';
  } else if (drop <= 2) {
    cls = 'excellent';
  } else if (drop <= 5.5) {
    cls = 'good';
  } else if (drop <= 10) {
    cls = 'inaccuracy';
  } else if (drop <= 20) {
    cls = 'mistake';
  } else {
    cls = 'blunder';
  }

  return { cls, winBefore, winAfter, drop, accuracy, isBest };
}

export interface SideSummary {
  accuracy?: number;
  counts: Partial<Record<MoveClass, number>>;
}

export function summarize(game: LoadedGame, evals: (MoveEval | undefined)[]): Record<Color, SideSummary> {
  const res: Record<Color, SideSummary> = { white: { counts: {} }, black: { counts: {} } };
  const accs: Record<Color, number[]> = { white: [], black: [] };
  game.plies.forEach((p, i) => {
    const e = evals[i];
    if (!e) return;
    accs[p.color].push(e.accuracy);
    res[p.color].counts[e.cls] = (res[p.color].counts[e.cls] ?? 0) + 1;
  });
  for (const c of ['white', 'black'] as Color[]) {
    if (accs[c].length) res[c].accuracy = accs[c].reduce((a, b) => a + b, 0) / accs[c].length;
  }
  return res;
}

// ---------- Detaylı İstatistikler ----------

export type GamePhase = 'opening' | 'middlegame' | 'endgame';

export interface TimeStats {
  avgSec: number;
  maxSec: number;
  maxPly?: Ply;
  lowTimeErrors: number; // <30 sn kala yapılan hata/büyük hata
}

export interface TurningPoint {
  ply: Ply;
  ev: MoveEval;
}

export interface DetailedStats {
  phases: Record<GamePhase, Record<Color, number | undefined>>;
  time: Record<Color, TimeStats | undefined>;
  turningPoints: TurningPoint[];
}

function nonPawnMaterial(fen: string): number {
  const pos = posFromFen(fen);
  let total = 0;
  for (const c of ['white', 'black'] as Color[]) {
    const counts = pieceCounts(pos, c);
    for (const r of ROLES) if (r !== 'pawn') total += counts[r] * VALUE[r];
  }
  return total;
}

function detectPhases(plies: Ply[]): GamePhase[] {
  const phases: GamePhase[] = [];
  let inEndgame = false;
  for (let i = 0; i < plies.length; i++) {
    if (!inEndgame && nonPawnMaterial(plies[i].fen) <= 24) inEndgame = true;
    if (inEndgame) phases.push('endgame');
    else if (plies[i].moveNumber <= 10) phases.push('opening');
    else phases.push('middlegame');
  }
  return phases;
}

export function computeDetailedStats(game: LoadedGame, evals: (MoveEval | undefined)[]): DetailedStats {
  const phasesArr = detectPhases(game.plies);
  const buckets: Record<GamePhase, Record<Color, number[]>> = {
    opening: { white: [], black: [] },
    middlegame: { white: [], black: [] },
    endgame: { white: [], black: [] },
  };

  game.plies.forEach((p, i) => {
    const e = evals[i];
    if (e) buckets[phasesArr[i]][p.color].push(e.accuracy);
  });

  const avg = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : undefined);
  const phases: Record<GamePhase, Record<Color, number | undefined>> = {
    opening: { white: avg(buckets.opening.white), black: avg(buckets.opening.black) },
    middlegame: { white: avg(buckets.middlegame.white), black: avg(buckets.middlegame.black) },
    endgame: { white: avg(buckets.endgame.white), black: avg(buckets.endgame.black) },
  };

  // Süre istatistikleri
  const tcParts = (game.timeControl ?? '').split('+');
  const baseSec = /^\d+$/.test(tcParts[0] ?? '') ? +tcParts[0] : undefined;
  const incSec = /^\d+$/.test(tcParts[1] ?? '') ? +tcParts[1] : 0;
  const prevClock: Record<Color, number | undefined> = { white: baseSec, black: baseSec };
  const spent: Record<Color, { sec: number; ply: Ply }[]> = { white: [], black: [] };
  const lowErr: Record<Color, number> = { white: 0, black: 0 };

  game.plies.forEach((p, i) => {
    if (p.clock === undefined) return;
    const prev = prevClock[p.color];
    if (prev !== undefined) {
      const used = Math.max(0, prev + incSec - p.clock);
      spent[p.color].push({ sec: used, ply: p });
    }
    prevClock[p.color] = p.clock;
    const e = evals[i];
    if (e && (e.cls === 'mistake' || e.cls === 'blunder') && p.clock < 30) {
      lowErr[p.color]++;
    }
  });

  const buildTime = (c: Color): TimeStats | undefined => {
    const list = spent[c];
    if (!list.length) return undefined;
    let sum = 0;
    let max = list[0];
    for (const item of list) {
      sum += item.sec;
      if (item.sec > max.sec) max = item;
    }
    return { avgSec: sum / list.length, maxSec: max.sec, maxPly: max.ply, lowTimeErrors: lowErr[c] };
  };

  // Dönüm noktaları: kazanma şansı en çok değişen ilk 5 an
  const turningPoints: TurningPoint[] = [];
  game.plies.forEach((ply, i) => {
    const ev = evals[i];
    if (ev && ev.drop >= 10) turningPoints.push({ ply, ev });
  });
  turningPoints.sort((a, b) => b.ev.drop - a.ev.drop);

  return {
    phases,
    time: { white: buildTime('white'), black: buildTime('black') },
    turningPoints: turningPoints.slice(0, 5),
  };
}
