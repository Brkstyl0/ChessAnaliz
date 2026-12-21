import type { Color } from 'chessops/types';
import type { LoadedGame } from '../lib/game';
import type { DepthLevel } from '../lib/settings';
import { explainPly } from './explain';
import { BAD_CLASSES, forColor, winPct, type DetailedStats, type MoveEval, type PosAnalysis } from './review';

export interface Moment {
  index: number;
  tags: string[];
  drop: number;
  blunder: boolean;
  missed: boolean;
  puzzle: boolean;
}
export interface Report {
  key: string;
  user: string;
  title: string;
  color: Color;
  depth: DepthLevel;
  date: number;
  accuracy?: number;
  moments: Moment[];
  phases: (number | undefined)[];
  clockErrors?: number;
  strong: number[];
  gameId: string;
}
export interface Study {
  game: LoadedGame;
  user: string;
  color: Color;
  source: 'Chess.com' | 'Lichess' | 'Örnek' | 'PGN' | 'FEN';
  profile?: string;
}
export interface Bookmark {
  key: string;
  index: number;
  title: string;
  text: string;
  favorite: boolean;
  opening: string;
}
export const studyKey = (s: Study) => s.game.id + '-' + s.color;
export const titleOf = (game: LoadedGame) => game.white.name + ' – ' + game.black.name;
export const reviewKey = (id: string, depth: DepthLevel) => 'review:v3:' + id + ':' + depth;

export const lessons: Record<string, string> = {
  'Kaçan karşılık': 'Rakibin son hamlesinden sonra hangi taşın veya karenin savunmasız kaldığını kontrol et.',
  'Kaçan taş kazancı': 'Taş alışlarını ve rakibin karşı alışlarını sırayla hesapla.',
  'Kaçan çatal': 'Aynı anda iki hedefe saldırabileceğin bir kare ara.',
  'Kaçan açmaz': 'Aynı hat üzerindeki rakip taşları ve arkalarında duran şahı kontrol et.',
  'Mat tehdidi': 'Hamleni yapmadan önce rakibin tüm şah çekişlerini kontrol et.',
  'Kaçan mat': 'Önce şah çekişlerini ve rakip şahın kaçış karelerini say.',
  'Asılı taş': 'Taşını oynatınca hangi taşın korumasız kalacağını kontrol et.',
  'Materyal kaybı': 'Taş değişiminde son alışı kimin yapacağını hesapla.',
  'Zaman baskısı': 'Süren azalınca önce rakibin en yakın tehdidini belirle.',
  'Pozisyonel kayıp': 'İki aday hamle seç ve her biri için rakibin en güçlü yanıtını düşün.',
};

export function buildReport(
  study: Study,
  depth: DepthLevel,
  analyses: PosAnalysis[],
  evals: (MoveEval | undefined)[],
  stats: DetailedStats,
  accuracy?: number,
): Report {
  const { game, color, user } = study;
  const moments: Moment[] = [];
  const strong: number[] = [];
  game.plies.forEach((p, i) => {
    const ev = evals[i];
    if (!ev || p.color !== color) return;
    if (ev.cls === 'great' || ev.cls === 'brilliant') strong.push(p.index);
    if (!BAD_CLASSES.has(ev.cls)) return;
    const best = analyses[i].lines[0]?.pv[0];
    const { tags } = explainPly(game, p.index, analyses[i], analyses[i + 1], ev);
    moments.push({
      index: p.index,
      drop: ev.drop,
      tags,
      blunder: ev.cls === 'blunder',
      missed: ev.cls === 'miss',
      puzzle: !!best && best !== p.uci && p.legalCount > 1,
    });
  });
  moments.sort((a, b) => b.drop - a.drop);
  return {
    key: studyKey(study),
    title: titleOf(game),
    user,
    color,
    depth,
    gameId: game.id,
    date: Date.now(),
    accuracy,
    moments,
    strong,
    clockErrors: stats.time[color]?.lowTimeErrors,
    phases: [stats.phases.opening[color], stats.phases.middlegame[color], stats.phases.endgame[color]],
  };
}
export function focusOf(reports: Report[]) {
  const counts = new Map<string, number>();
  for (const r of reports)
    for (const m of r.moments)
      for (const tag of m.tags) {
        if (lessons[tag]) counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
  return [...counts].sort((a, b) => b[1] - a[1])[0];
}
export function acceptable(before: PosAnalysis, uci: string, color: Color) {
  const best = before.lines[0];
  const match = before.lines.find((l) => l.pv[0] === uci);
  return !!match && (best === match || forColor(winPct(best.score), color) - forColor(winPct(match.score), color) <= 2);
}
export interface Attempt {
  streak: number;
  due: number;
}
export function schedule(previous: Attempt | undefined, solved: boolean, now = Date.now()): Attempt {
  const streak = solved ? (previous?.streak ?? 0) + 1 : 0;
  return { streak, due: now + (solved ? [1, 3, 7, 14, 30][Math.min(4, streak - 1)] * 86400000 : 600000) };
}
export const puzzleKey = (key: string, index: number) => key + ':' + index;
