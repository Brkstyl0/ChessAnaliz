import positions from 'virtual:opening-book';
import { INITIAL_FEN } from 'chessops/fen';
import { fenKey } from '../engine/engine';
import type { LoadedGame } from '../lib/game';

// Konuma göre eşleştirme, aynı açılışa farklı hamle sıralarıyla girmeyi destekler.
export function markOpenings(game: LoadedGame) {
  const standard = !game.chess960 && game.initialFen === INITIAL_FEN;
  let name = '';
  for (const ply of game.plies) {
    const entry = standard && positions.get(fenKey(ply.fen));
    if (!entry || ply.index > entry[0]) {
      delete ply.book;
      name = '';
      continue;
    }
    name = entry[1] || name;
    ply.book = name || 'Açılış teorisi';
  }
}
