// Oyun incelemesi: her pozisyonu motorla değerlendirir, hamleleri sınıflandırır ve detaylı istatistikler üretir.
import type { Color } from 'chessops/types';
import type { Position } from 'chessops/chess';
import { attacks } from 'chessops/attacks';
import { opposite } from 'chessops/util';
import type { EnginePool, RawLine } from '../engine/engine';
import type { LoadedGame, Ply } from '../lib/game';
import { materialOf, pieceCounts, playLine, posFromFen, ROLES, VALUE } from '../lib/chess';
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
  // Sadece bu oyundaki hamle için geçerli, FEN önbelleğine yazılmaz.
  check?: { uci: string; pairs: Line[][] };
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
  if (s.cp !== undefined && Math.abs(s.cp) >= MATE_CP) return s.cp > 0 ? 100 : 0;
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
function remember(key: string, analysis: PosAnalysis) {
  memFenCache.delete(key);
  if (memFenCache.size >= 1024) memFenCache.delete(memFenCache.keys().next().value!);
  memFenCache.set(key, analysis);
}

export async function reviewGame(
  pool: EnginePool,
  game: LoadedGame,
  limits: { depth: number; nodes: number; preview?: boolean },
  onPos: (i: number, pa: PosAnalysis) => void,
  isCancelled: () => boolean,
) {
  const fens = [game.initialFen, ...game.plies.map((p) => p.fen)];
  const cacheKey = (i: number) => `fen:v4:${limits.depth}:${limits.nodes}:${game.chess960 ? '960:' : ''}${fens[i]}`;
  const results: (PosAnalysis | undefined)[] = Array(fens.length).fill(undefined);

  // 1. Aşama: Önbellek + bitmiş pozisyonlar anında, kalanlar MultiPV=1 ile paralel havuzda
  const todo: number[] = [];
  for (let i = 0; i < fens.length; i++) {
    if (isCancelled()) return;
    if (limits.preview && game.plies[i]?.book && (!i || game.plies[i-1].book)) continue;
    const pos = posFromFen(fens[i]);
    const term = terminalAnalysis(pos);
    if (term) {
      results[i] = term;
      onPos(i, term);
      continue;
    }
    const ck = cacheKey(i);
    const hit = memFenCache.get(ck) ?? (limits.preview ? undefined : await idbGet<PosAnalysis>(ck));
    if (hit) {
      remember(ck, hit);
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
      const ck = cacheKey(i);
      remember(ck, pa);
      if (!limits.preview) void idbSet(ck, pa);
      onPos(i, pa);
    },
    isCancelled,
  );

  if (isCancelled() || limits.preview) return;

  // Aynı kökten tekrar ara. Kayıplarda oynanan hamle ilk ikiye girmese de karşılaştır.
  const candidates: number[] = [];
  game.plies.forEach((ply, i) => {
    const before = results[i], after = results[i + 1];
    if (!before || !after || ply.legalCount <= 1 || ply.san.endsWith('#')) return;
    const first = before.lines[0];
    const chance = forColor(winPct(first.score), ply.color);
    const loss = chance - forColor(winPct(after.lines[0].score), ply.color);
    if (first.pv[0] !== ply.uci) {
      if (loss > 20) candidates.push(i);
      return;
    }
    // Ödül koşullarını zaten karşılamayan konumlarda ikinci arama gereksiz.
    if (ply.book || chance < 38 || chance - loss < 38 || Math.abs(loss) > 7) return;
    candidates.push(i);
  });

  await pool.runAll(candidates, async (engine, i) => {
    if (isCancelled()) return;
    const ply = game.plies[i], before = results[i]!;
    const best = before.lines[0].pv[0];
    const samples = new Map<number, Line[]>();
    const collect = (raw: RawLine[]) => {
      if (raw.length !== 2 || raw[0].depth !== raw[1].depth || raw[0].pv[0] === raw[1].pv[0]) return;
      samples.set(raw[0].depth, raw.map(r => toWhite(r, ply.color)));
    };
    const raw = await engine.analyze(fens[i], {
      ...limits, multipv: 2, chess960: game.chess960, isStale: isCancelled,
      searchMoves: best === ply.uci ? undefined : [best, ply.uci],
      onUpdate: collect,
    });
    if (isCancelled() || raw.length !== 2) return;
    collect(raw);
    const depth = raw[0].depth;
    if (depth < 10) return;
    const sorted = [...samples.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
    const pairs = sorted.slice(-3);
    if (pairs.length < 2) return;
    onPos(i, { ...before, check: { uci: ply.uci, pairs } });
  }, isCancelled);
}

// ---------- Sınıflandırma ----------

export type MoveClass =
  | 'book'
  | 'miss'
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
  'book',
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
  'forced',
];

export const CLASS_INFO: Record<MoveClass, { label: string; color: string }> = {
  book: { label: 'Kitap hamlesi', color: '#96704b' },
  miss: { label: 'Kaçırılan fırsat', color: '#b74468' },
  brilliant: { label: 'Harika hamle', color: '#1baca6' },
  great: { label: 'Çok iyi', color: '#3b82c4' },
  best: { label: 'En iyi', color: '#5a9a5b' },
  excellent: { label: 'Mükemmel', color: '#78ad5e' },
  good: { label: 'İyi', color: '#96ad7d' },
  inaccuracy: { label: 'Zayıf hamle', color: '#e1a72a' },
  mistake: { label: 'Hata', color: '#e07b2b' },
  blunder: { label: 'Büyük hata', color: '#cf4436' },
  forced: { label: 'Zorunlu', color: '#6e7681' },
};

export const BAD_CLASSES = new Set<MoveClass>(['inaccuracy', 'mistake', 'blunder', 'miss']);

export interface MoveEval {
  cls: MoveClass;
  winBefore: number; // hamleyi yapanın bakış açısından
  winAfter: number;
  drop: number;
  accuracy: number;
  isBest: boolean;
  reason?: 'sacrifice' | 'combination' | 'defense' | 'win';
  missed?: 'mate' | 'reply' | 'material';
}

// Alışın ardından hemen geri kazanılan materyal fedaya sayılmaz; kabul edilen ve reddedilen fedaları tanır.
function isSacrifice(ply: Ply, after: PosAnalysis): boolean {
  const reply = after.lines[0]?.pv ?? [];
  if (reply.length < 2) return false;
  const beforePos = posFromFen(ply.fenBefore);
  const afterPos = posFromFen(ply.fen);
  const balance = (p: Position) =>
    materialOf(pieceCounts(p, ply.color)) - materialOf(pieceCounts(p, opposite(ply.color)));
  const beforeBal = balance(beforePos);

  // 1) Rakibin en iyi devamında materyal kaybı (kabul edilen doğrudan veya dolaylı feda)
  const steps = playLine(ply.fen, reply, 2);
  if (steps.length === 2 && beforeBal - balance(posFromFen(steps[1].fen)) >= 2) return true;

  // 2) Oynanan taşın kendisi rakip tarafından yasal olarak alınabiliyor ve geri alışla bile >=2 puan bırakıyorsa (reddedilen feda)
  const movedSq = ply.move.to;
  const movedPiece = afterPos.board.get(movedSq);
  if (movedPiece && movedPiece.color === ply.color && VALUE[movedPiece.role] >= 3) {
    for (const [from, dests] of afterPos.allDests()) {
      if (!dests.has(movedSq)) continue;
      const p1 = afterPos.clone();
      p1.play({ from, to: movedSq });
      let bestAfterRecapture = balance(p1);
      for (const [rFrom, rDests] of p1.allDests()) {
        if (!rDests.has(movedSq)) continue;
        const p2 = p1.clone();
        p2.play({ from: rFrom, to: movedSq });
        const b2 = balance(p2);
        if (b2 > bestAfterRecapture) bestAfterRecapture = b2;
      }
      if (beforeBal - bestAfterRecapture >= 2) return true;
    }
  }
  return false;
}

// İki arama da aynı mat dizisini bulmalı. Aradaki fedayı tahtada oynatarak doğrula.
function leadsToSacrificialMate(ply: Ply, after: PosAnalysis, pairs: Line[][]) {
  const sign = ply.color === 'white' ? 1 : -1;
  const lastPair = pairs[pairs.length - 1];
  const mate = (lastPair[0].score.mate ?? 0) * sign;
  if (mate < 3 || mate > 10 || !pairs.every(([a]) => a.score.mate === sign * mate) ||
      after.lines[0].score.mate !== sign * (mate - 1)) return false;
  const length = 2 * mate - 1;
  const pv = lastPair[0].pv.slice(0, length);
  if (pv.length !== length || !pv.slice(1).every((m,i) => m === after.lines[0].pv[i])) return false;
  const steps = playLine(ply.fenBefore, pv);
  if (steps.length !== length || !steps[length - 1].san.endsWith('#')) return false;
  const balance = (fen: string) => {
    const p = posFromFen(fen);
    return materialOf(pieceCounts(p, ply.color)) - materialOf(pieceCounts(p, opposite(ply.color)));
  };
  for (let i = 2; i < length - 1; i += 2) {
    if (steps[i+1].san.includes('x') && steps[i].lastMove[1] === steps[i+1].lastMove[1] &&
        balance(steps[i-1].fen) - balance(steps[i+2].fen) >= 2) return true;
  }
  return false;
}

function simpleEscape(ply: Ply) {
  const pos = posFromFen(ply.fenBefore);
  const { from, to } = ply.move;
  const piece = pos.board.get(from);
  const enemy = opposite(ply.color);
  if (!piece || VALUE[piece.role] < 3 || pos.isCheck() || ply.san.includes('+')) return false;
  if (pos.kingAttackers(from, enemy, pos.board.occupied).isEmpty()) return false;
  const next = posFromFen(ply.fen);
  const targets = attacks(piece, to, next.board.occupied).intersect(next.board[enemy]);
  if ([...targets].some(sq => VALUE[next.board.get(sq)!.role] >= 3)) return false;
  // Birden fazla güvenli kaçış varsa doğru kareyi seçmek kritik olabilir.
  return ![...pos.dests(from)].some(sq => sq !== to &&
    pos.kingAttackers(sq, enemy, pos.board.occupied.without(from)).isEmpty());
}

function distinction(ply: Ply, after: PosAnalysis, pairs: Line[][], start: number, end: number): MoveEval['reason'] {
  if (pairs.length < 2 || start < 38 || end < 38 || Math.abs(start - end) > 8 || ply.san.endsWith('#')) return;
  const chance = (line: Line) => forColor(winPct(line.score), ply.color);
  if (!pairs.every(([a, b]) => a.pv[0] === ply.uci && b.pv[0] !== ply.uci && Math.abs(chance(a) - end) <= 8)) return;

  // Feda (Brilliant): zaten tamamen kazanılmış (+8 vb.) olmayan konumda gerçek feda + belirgin fark
  const sacGapOk = pairs.every(([a, b]) => chance(b) < 88 && (chance(a) - chance(b) >= 5 || a.score.mate !== undefined));
  if (sacGapOk && isSacrifice(ply, after)) return 'sacrifice';
  if (sacGapOk && leadsToSacrificialMate(ply, after, pairs)) return 'combination';

  // Çok iyi (Great): tek güçlü hamle, ikinci seçenek belirgin biçimde daha zayıf
  if (!pairs.every(([a, b]) => chance(a) - chance(b) >= 10 && chance(b) < 72)) return;
  if (ply.san.includes('x') || simpleEscape(ply)) return;
  if (end >= 66 && pairs.every(([a, b]) => chance(a) >= 65 && chance(b) <= 60 && chance(a) - chance(b) >= 12)) return 'win';
  if (end <= 62 && pairs.every(([a, b]) => chance(a) >= 40 && chance(a) <= 62 && chance(b) <= 36 && (chance(a) >= 44 || chance(b) <= 22))) return 'defense';
}

// Kesin kazanılan veya kaybedilen konumlarda yüzdeler puan kaybını gizleyebilir.
function closeAlternative(before: Score, after: Score, side: Color) {
  const sign = side === 'white' ? 1 : -1;
  if (before.mate !== undefined || after.mate !== undefined) {
    if (before.mate === undefined || after.mate === undefined) return false;
    return Math.sign(before.mate) === Math.sign(after.mate) &&
      (after.mate - before.mate) * sign <= 1;
  }
  return before.cp !== undefined && after.cp !== undefined &&
    (before.cp - after.cp) * sign <= 60;
}

function missedChance(
  ply: Ply, before: PosAnalysis, after: PosAnalysis, previous: PosAnalysis | undefined,
  winBefore: number, winAfter: number,
): MoveEval['missed'] {
  const line = before.lines[0];
  const side = ply.color;
  if (!line?.pv[0] || !after.lines[0] || winBefore - winAfter < 10) return;
  const mate = (line.score.mate ?? 0) * (side === 'white' ? 1 : -1);
  if (mate > 0 && winAfter < 85) return 'mate';
  // Rakip son hamlesiyle belirgin bir şans verdi ve oynanan hamle bunu geri verdi.
  const prior = previous?.lines[0]?.score;
  if (prior && winBefore >= 45 && winAfter <= 65 &&
      winAfter <= forColor(winPct(prior), side) + 5 &&
      winBefore - forColor(winPct(prior), side) >= 12) return 'reply';
  // Karşı alışları hesaba katmak için en az iki tam hamlelik devam ara.
  if (winBefore < 65 || winAfter > 60 || line.pv.length < 4) return;
  const steps = playLine(ply.fenBefore, line.pv, 4);
  if (steps.length !== 4) return;
  const balance = (fen: string) => {
    const pos = posFromFen(fen);
    return materialOf(pieceCounts(pos, side)) - materialOf(pieceCounts(pos, opposite(side)));
  };
  if (balance(steps[3].fen) - balance(ply.fenBefore) >= 3) return 'material';
}

export function classifyPly(ply: Ply, before: PosAnalysis, after: PosAnalysis, previous?: PosAnalysis): MoveEval {
  const c = ply.color;
  let winBefore = forColor(winPct(before.lines[0]?.score), c);
  let winAfter = forColor(winPct(after.lines[0]?.score), c);
  const isBest = before.lines[0]?.pv[0] === ply.uci;
  const pairs = before.check?.uci === ply.uci ? before.check.pairs : [];
  if (!isBest && pairs.length >= 2) {
    // Tek bir oynak derinlik yerine ortanca kaybın iki skorunu birlikte kullan.
    const comparisons = pairs.map(([a,b]) => {
      const top = forColor(winPct(a.score), c);
      const played = a.pv[0] === ply.uci ? top : forColor(winPct(b.score), c);
      return { top, played, loss: top - played };
    }).sort((a,b) => a.loss - b.loss);
    const median = comparisons[Math.floor(comparisons.length / 2)];
    if (median.loss < winBefore - winAfter) {
      winBefore = median.top;
      winAfter = median.played;
    }
  }
  const drop = isBest || ply.legalCount === 1 ? 0 : Math.max(0, winBefore - winAfter);
  const accuracy = Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * drop) - 3.1669));
  const reason = isBest && !ply.book && ply.legalCount > 1 ? distinction(ply, after, pairs, winBefore, winAfter) : undefined;
  const missed = drop >= 10 && !isBest && ply.legalCount > 1
    ? missedChance(ply, before, after, previous, winBefore, winAfter) : undefined;
  let cls: MoveClass;
  if (ply.legalCount === 1) {
    cls = 'forced';
  } else if (missed) {
    cls = 'miss';
  } else if (ply.book && (isBest || drop <= 10) && !ply.san.endsWith('#')) {
    cls = 'book';
  } else if (isBest) {
    cls = reason === 'sacrifice' || reason === 'combination' ? 'brilliant' : reason ? 'great' : 'best';
  } else if (drop <= 2 && winAfter >= 10 && closeAlternative(before.lines[0].score, after.lines[0].score, c)) {
    cls = 'excellent';
  } else if (drop <= 5.5) {
    cls = 'good';
  } else if (drop <= 10) {
    cls = 'inaccuracy';
  } else if (drop <= 20 || pairs.length < 2 || !pairs.every(([a,b]) =>
      a.pv[0] === before.lines[0].pv[0] && b.pv[0] === ply.uci &&
      forColor(winPct(a.score), c) - forColor(winPct(b.score), c) > 20)) {
    cls = 'mistake';
  } else {
    cls = 'blunder';
  }

  return { cls, winBefore, winAfter, drop, accuracy, isBest, missed, reason };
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
    if (e && (e.cls === 'mistake' || e.cls === 'blunder' || e.cls === 'miss') && p.clock < 30) {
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
