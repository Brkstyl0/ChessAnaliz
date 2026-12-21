// PGN'den analiz edilebilir oyun modeli üretir.
import { parsePgn, startingPosition, parseComment } from 'chessops/pgn';
import { parseSan, makeSan } from 'chessops/san';
import type { Color, NormalMove } from 'chessops/types';
import { isNormal } from 'chessops/types';
import type { CCGame } from './chesscom';
import { fenOf, lastMoveKeys, toEngineUci, type Key } from './chess';

export interface Ply {
  index: number; // 1'den başlar
  san: string;
  uci: string; // motor formatında
  move: NormalMove;
  fenBefore: string;
  fen: string;
  lastMove: [Key, Key];
  color: Color;
  moveNumber: number;
  clock?: number; // saniye, hamleden sonra kalan süre
  legalCount: number;
  book?: string;
}

export interface GamePlayer {
  name: string;
  rating?: number;
  accuracy?: number;
}

export interface LoadedGame {
  id: string;
  url?: string;
  white: GamePlayer;
  black: GamePlayer;
  result: string;
  termination?: string;
  timeControl?: string;
  date?: string;
  initialFen: string;
  chess960: boolean;
  plies: Ply[];
}

function legalCount(dests: Map<number, { size(): number }>) {
  let n = 0;
  for (const s of dests.values()) n += s.size();
  return n;
}

export function loadPgn(pgn: string, id: string, strict = false): LoadedGame {
  const game = parsePgn(pgn)[0];
  if (!game) throw new Error('PGN okunamadı.');
  const h = game.headers;
  const chess960 = (h.get('Variant') ?? '').toLowerCase().includes('960');
  const pos = startingPosition(h).unwrap();
  const initialFen = fenOf(pos);
  const plies: Ply[] = [];

  for (const node of game.moves.mainline()) {
    const move = parseSan(pos, node.san);
    if (!move || !isNormal(move)) {
      if (strict) throw new Error('Geçersiz hamle ' + node.san);
      break;
    }
    const fenBefore = fenOf(pos);
    const color = pos.turn;
    const moveNumber = pos.fullmoves;
    const lc = legalCount(pos.allDests());
    const lastMove = lastMoveKeys(pos, move);
    const uci = toEngineUci(pos, move, chess960);
    const san = makeSan(pos, move);
    let clock: number | undefined;
    for (const c of node.comments ?? []) {
      const parsed = parseComment(c);
      if (parsed.clock !== undefined) clock = parsed.clock;
    }
    pos.play(move);
    plies.push({
      index: plies.length + 1,
      san,
      uci,
      move,
      fenBefore,
      fen: fenOf(pos),
      lastMove,
      color,
      moveNumber,
      clock,
      legalCount: lc,
    });
  }

  const rating = (v?: string) => (v && /^\d+$/.test(v) ? +v : undefined);
  return {
    id,
    url: /^https:\/\/(www\.)?(chess\.com|lichess\.org)\//i.test(h.get('Link') ?? '') ? h.get('Link') : undefined,
    white: { name: h.get('White') ?? 'Beyaz', rating: rating(h.get('WhiteElo')) },
    black: { name: h.get('Black') ?? 'Siyah', rating: rating(h.get('BlackElo')) },
    result: h.get('Result') ?? '*',
    termination: h.get('Termination'),
    timeControl: h.get('TimeControl'),
    date: h.get('UTCDate') ?? h.get('Date'),
    initialFen,
    chess960,
    plies,
  };
}

export function fromChessCom(g: CCGame, id: string): LoadedGame {
  const lg = loadPgn(g.pgn ?? '', id);
  lg.url = g.url;
  if (g.accuracies) {
    lg.white.accuracy = g.accuracies.white;
    lg.black.accuracy = g.accuracies.black;
  }
  return lg;
}

export function formatClock(sec?: number): string {
  if (sec === undefined) return '';
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const rs = r < 10 && s < 60 ? r.toFixed(1) : String(Math.floor(r)).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${rs}` : `${m}:${rs}`;
}
