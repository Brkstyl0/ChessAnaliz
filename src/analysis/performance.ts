import type { Color } from 'chessops/types';
import { gameId, isSupported, type CCGame } from '../lib/chesscom';
import type { LoadedGame } from '../lib/game';
import { classifyPly, type PosAnalysis } from './review';

export function recentGames(games: CCGame[], category: string) {
  return games.filter(g => g.time_class === category && isSupported(g))
    .sort((a,b) => b.end_time - a.end_time || gameId(a).localeCompare(gameId(b)))
    .slice(0,10).reverse();
}

// Uygulamaya özgü gösterim ölçeği. Bir oyuncu havuzunda kalibre edilmiş Elo değildir.
export function performance(game: LoadedGame, color: Color, positions: PosAnalysis[]) {
  let sum = 0, count = 0;
  game.plies.forEach((ply,i) => {
    if (ply.color !== color || ply.legalCount <= 1 || ply.book) return;
    const ev = classifyPly(ply, positions[i], positions[i+1], positions[i-1]);
    // Açıkça kazanılan bir konumu geri veren kararlar yine hesaba girer.
    if (ev.winBefore < 10 || (ev.winBefore > 90 && ev.winAfter > 90)) return;
    sum += ev.accuracy;
    count++;
  });
  const accuracy = count ? sum / count : 0;
  const elo = count < 6 ? null : Math.max(100, Math.round((accuracy / 100) ** 4 * 280) * 10);
  return { count, accuracy, elo };
}
