import type { Color } from 'chessops/types';
import { gameId, type CCGame } from '../lib/chesscom';
import type { LoadedGame } from '../lib/game';
import { classifyPly, type PosAnalysis } from './review';

export const period = 30 * 86400;
export function recentGames(games: CCGame[], category: string, now = Date.now()/1000) {
  const unique = new Map<string,CCGame>();
  for (const g of games) {
    if (g.end_time <= now-period || g.end_time > now || (category !== 'all' && g.time_class !== category)) continue;
    unique.set(g.uuid || gameId(g),g);
  }
  return [...unique.values()].sort((a,b)=>a.end_time-b.end_time || gameId(a).localeCompare(gameId(b)));
}

export function trend(scores:number[]) {
  return scores.map((_,i)=>{
    const slice = scores.slice(Math.max(0,i-4),i+1);
    return Math.round(slice.reduce((sum,n)=>sum+n,0)/slice.length);
  });
}

export function trendChange(scores:number[]) {
  if (scores.length < 2) return null;
  const size = Math.min(5,Math.floor(scores.length/2));
  const average = (values:number[]) => Math.round(values.reduce((a,b)=>a+b,0)/size);
  return {size, delta:average(scores.slice(-size))-average(scores.slice(0,size))};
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
