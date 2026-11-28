// chessops üzerine küçük yardımcılar: FEN, UCI dönüşümleri, materyal, figürin SAN.
import { Chess, castlingSide, normalizeMove } from 'chessops/chess';
import type { Position } from 'chessops/chess';
import { parseFen, makeFen } from 'chessops/fen';
import { makeSan } from 'chessops/san';
import { parseUci, makeUci, makeSquare, kingCastlesTo } from 'chessops/util';
import { isNormal } from 'chessops/types';
import type { Color, NormalMove, Role } from 'chessops/types';

export type Key = `${'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h'}${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`;

export function posFromFen(fen: string): Position {
  return Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
}

export const fenOf = (pos: Position) => makeFen(pos.toSetup());

/** chessops hamlesini motorun beklediği UCI'ye çevirir (standart oyunda rok e1g1 biçiminde). */
export function toEngineUci(pos: Position, move: NormalMove, chess960: boolean): string {
  if (!chess960) {
    const side = castlingSide(pos, move);
    if (side) return makeSquare(move.from) + makeSquare(kingCastlesTo(pos.turn, side));
  }
  return makeUci(move);
}

/** Motor/kullanıcı UCI'sini chessops hamlesine çevirir; geçersizse undefined. */
export function fromUci(pos: Position, uci: string): NormalMove | undefined {
  const m = parseUci(uci);
  if (!m || !isNormal(m)) return undefined;
  const move = normalizeMove(pos, m) as NormalMove;
  return pos.isLegal(move) ? move : undefined;
}

/** Tahtada vurgulanacak kareler (rokta şahın gittiği kare). */
export function lastMoveKeys(pos: Position, move: NormalMove): [Key, Key] {
  const side = castlingSide(pos, move);
  const to = side ? kingCastlesTo(pos.turn, side) : move.to;
  return [makeSquare(move.from) as Key, makeSquare(to) as Key];
}

/** Kullanıcının tahtadan yaptığı hamle (otomatik vezir terfisi). */
export function userMove(pos: Position, orig: string, dest: string): NormalMove | undefined {
  return fromUci(pos, orig + dest) ?? fromUci(pos, orig + dest + 'q');
}

export interface LineStep {
  san: string;
  uci: string;
  fen: string;
  lastMove: [Key, Key];
  color: Color;
  moveNumber: number;
}

/** Bir pozisyondan UCI hamle dizisini oynatıp SAN/FEN listesi döndürür. */
export function playLine(fen: string, ucis: string[], max = 99): LineStep[] {
  const pos = posFromFen(fen);
  const out: LineStep[] = [];
  for (const uci of ucis.slice(0, max)) {
    const move = fromUci(pos, uci);
    if (!move) break;
    const color = pos.turn;
    const moveNumber = pos.fullmoves;
    const lastMove = lastMoveKeys(pos, move);
    const san = makeSan(pos, move);
    pos.play(move);
    out.push({ san, uci, fen: fenOf(pos), lastMove, color, moveNumber });
  }
  return out;
}

export const ROLES: Role[] = ['queen', 'rook', 'bishop', 'knight', 'pawn'];
export const VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 };

export function pieceCounts(pos: Position, color: Color): Record<Role, number> {
  const r = {} as Record<Role, number>;
  for (const role of [...ROLES, 'king' as Role]) r[role] = pos.board.pieces(color, role).size();
  return r;
}

export function materialOf(counts: Record<Role, number>) {
  return ROLES.reduce((s, role) => s + counts[role] * VALUE[role], 0);
}

const FIGURINE: Record<string, string> = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘' };
export function figurine(san: string): string {
  return san.replace(/^[KQRBN]/, (c) => FIGURINE[c]).replace(/=([QRBN])/, (_, c) => '=' + FIGURINE[c]);
}

export function moveLabel(step: { moveNumber: number; color: Color }, force = false) {
  if (step.color === 'white') return `${step.moveNumber}.`;
  return force ? `${step.moveNumber}…` : '';
}
