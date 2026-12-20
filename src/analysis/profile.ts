// Aylık oyun arşivinden sıfır API maliyetiyle oyuncu profili, rolü ve performans analizi.
import { gameId, outcomeFor, type CCGame } from '../lib/chesscom';

export interface OpeningStat {
  name: string;
  eco?: string;
  total: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
}

export interface ClassDelta {
  cls: string;
  count: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  ratingStart?: number;
  ratingEnd?: number;
  delta?: number;
  avgAccuracy?: number;
}

export interface ArchetypeScore {
  key: 'aggression' | 'tactics' | 'defense' | 'consistency' | 'clock';
  label: string;
  value: number; // 0..100
  hint: string;
}

export interface ArchetypeInfo {
  id: 'attacker' | 'tactician' | 'defender' | 'strategist' | 'clockmaster';
  title: string;
  subtitle: string;
  summary: string;
  color: string;
  accent: string;
}

export interface HourBucket {
  key: 'morning' | 'afternoon' | 'evening' | 'night';
  label: string;
  total: number;
  wins: number;
  winRate: number;
}

export interface BiggestWin {
  gameId: string;
  opponent: string;
  oppRating: number;
  myRating?: number;
  timeClass: string;
  endTime: number;
  opening: string;
}

export interface ProfileReport {
  sampleSize: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  avgAccuracy?: number;
  avgMoves: number;
  bestStreak: number;
  currentStreak: { type: 'win' | 'loss' | 'draw'; count: number };
  white: { total: number; wins: number; winRate: number };
  black: { total: number; wins: number; winRate: number };
  winMethods: { checkmate: number; resign: number; timeout: number; other: number };
  lossMethods: { checkmate: number; resign: number; timeout: number; other: number };
  archetype: ArchetypeInfo;
  secondaryTrait: string;
  traits: ArchetypeScore[];
  classDeltas: ClassDelta[];
  bestOpenings: OpeningStat[];
  worstOpenings: OpeningStat[];
  hourBuckets: HourBucket[];
  bestHour?: HourBucket;
  biggestWin?: BiggestWin;
  insights: string[];
}

function parseOpeningName(g: CCGame): { name: string; eco?: string } {
  const pgn = g.pgn ?? '';
  const eco = pgn.match(/\[ECO "([^"]+)"\]/)?.[1];
  const ecoUrl = pgn.match(/\[ECOUrl "([^"]+)"\]/)?.[1];
  if (ecoUrl) {
    const slug = ecoUrl.split('/openings/')[1];
    if (slug) {
      const cleaned = slug.replace(/-\d+\.{1,3}.*$/, '').replace(/-/g, ' ').trim();
      if (cleaned) return { name: cleaned, eco };
    }
  }
  const opening = pgn.match(/\[Opening "([^"]+)"\]/)?.[1];
  if (opening && opening !== '?') return { name: opening, eco };
  if (g.rules === 'chess960') return { name: 'Chess960', eco };
  return { name: eco ? `Açılış (${eco})` : 'Diğer', eco };
}

/** PGN gövdesinden hızlı oyun tarzı sinyalleri çıkarır. */
function extractPgnSignals(pgn: string | undefined, meWhite: boolean) {
  if (!pgn) return { moves: 0, checks: 0, captures: 0, castledShort: false, castledLong: false };
  const body = pgn
    .replace(/\[[^\]]*\]\s*/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/\([^)]*\)/g, ' ');
  const tokens = body.split(/\s+/).filter(Boolean);
  let totalHalfMoves = 0;
  let myMoves = 0;
  let checks = 0;
  let captures = 0;
  let castledShort = false;
  let castledLong = false;
  for (const tok of tokens) {
    if (/^\d+\.+$/.test(tok) || /^(1-0|0-1|1\/2-1\/2|\*)$/.test(tok)) continue;
    const isWhiteMove = totalHalfMoves % 2 === 0;
    totalHalfMoves++;
    if (isWhiteMove !== meWhite) continue;
    myMoves++;
    if (tok.includes('+') || tok.includes('#')) checks++;
    if (tok.includes('x')) captures++;
    if (tok.startsWith('O-O-O')) castledLong = true;
    else if (tok.startsWith('O-O')) castledShort = true;
  }
  return { moves: myMoves, checks, captures, castledShort, castledLong };
}

const clamp = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, Math.round(n)));

export function analyzeProfileGames(games: CCGame[], username: string): ProfileReport {
  const norm = username.trim().toLowerCase();
  const asc = [...games].sort((a, b) => a.end_time - b.end_time);

  let wins = 0;
  let draws = 0;
  let losses = 0;
  let accSum = 0;
  let accCount = 0;
  let totalMoves = 0;
  let movesGames = 0;
  let totalChecks = 0;
  let totalCaptures = 0;
  let totalMyMoves = 0;
  let castleShortCount = 0;
  let castleLongCount = 0;
  let shortWins = 0;
  let longGames = 0;

  let wTotal = 0;
  let wWins = 0;
  let bTotal = 0;
  let bWins = 0;

  const winMethods = { checkmate: 0, resign: 0, timeout: 0, other: 0 };
  const lossMethods = { checkmate: 0, resign: 0, timeout: 0, other: 0 };

  let bestStreak = 0;
  let curRun = 0;
  let lastOutcome: 'win' | 'loss' | 'draw' | null = null;
  let tailCount = 0;

  const classMap = new Map<string, CCGame[]>();
  const opMap = new Map<string, { name: string; eco?: string; total: number; wins: number; draws: number; losses: number }>();
  const hours: Record<HourBucket['key'], HourBucket> = {
    morning: { key: 'morning', label: 'Sabah (06–12)', total: 0, wins: 0, winRate: 0 },
    afternoon: { key: 'afternoon', label: 'Öğle (12–18)', total: 0, wins: 0, winRate: 0 },
    evening: { key: 'evening', label: 'Akşam (18–00)', total: 0, wins: 0, winRate: 0 },
    night: { key: 'night', label: 'Gece (00–06)', total: 0, wins: 0, winRate: 0 },
  };

  let biggestWin: BiggestWin | undefined;

  for (const g of asc) {
    const meWhite = g.white.username.toLowerCase() === norm;
    const me = meWhite ? g.white : g.black;
    const opp = meWhite ? g.black : g.white;
    const out = outcomeFor(g, username);

    if (out === 'win') {
      wins++;
      curRun++;
      if (curRun > bestStreak) bestStreak = curRun;
      if (opp.result === 'checkmated') winMethods.checkmate++;
      else if (opp.result === 'resigned' || opp.result === 'abandoned') winMethods.resign++;
      else if (opp.result === 'timeout') winMethods.timeout++;
      else winMethods.other++;

      if (opp.rating && (!biggestWin || opp.rating > biggestWin.oppRating)) {
        biggestWin = {
          gameId: gameId(g),
          opponent: opp.username,
          oppRating: opp.rating,
          myRating: me.rating,
          timeClass: g.time_class,
          endTime: g.end_time,
          opening: parseOpeningName(g).name,
        };
      }
    } else if (out === 'draw') {
      draws++;
      curRun = 0;
    } else {
      losses++;
      curRun = 0;
      if (me.result === 'checkmated') lossMethods.checkmate++;
      else if (me.result === 'resigned' || me.result === 'abandoned') lossMethods.resign++;
      else if (me.result === 'timeout') lossMethods.timeout++;
      else lossMethods.other++;
    }

    if (lastOutcome === out) tailCount++;
    else {
      lastOutcome = out;
      tailCount = 1;
    }

    if (meWhite) {
      wTotal++;
      if (out === 'win') wWins++;
    } else {
      bTotal++;
      if (out === 'win') bWins++;
    }

    const myAcc = g.accuracies?.[meWhite ? 'white' : 'black'];
    if (typeof myAcc === 'number' && Number.isFinite(myAcc)) {
      accSum += myAcc;
      accCount++;
    }

    const sig = extractPgnSignals(g.pgn, meWhite);
    if (sig.moves > 0) {
      totalMoves += sig.moves;
      movesGames++;
      totalChecks += sig.checks;
      totalCaptures += sig.captures;
      totalMyMoves += sig.moves;
      if (sig.castledShort) castleShortCount++;
      if (sig.castledLong) castleLongCount++;
      if (out === 'win' && sig.moves <= 25) shortWins++;
      if (sig.moves >= 45) longGames++;
    }

    if (!classMap.has(g.time_class)) classMap.set(g.time_class, []);
    classMap.get(g.time_class)!.push(g);

    const op = parseOpeningName(g);
    const opEntry = opMap.get(op.name) ?? { name: op.name, eco: op.eco, total: 0, wins: 0, draws: 0, losses: 0 };
    opEntry.total++;
    if (out === 'win') opEntry.wins++;
    else if (out === 'draw') opEntry.draws++;
    else opEntry.losses++;
    opMap.set(op.name, opEntry);

    const hr = new Date(g.end_time * 1000).getHours();
    const hKey: HourBucket['key'] = hr >= 6 && hr < 12 ? 'morning' : hr >= 12 && hr < 18 ? 'afternoon' : hr >= 18 ? 'evening' : 'night';
    hours[hKey].total++;
    if (out === 'win') hours[hKey].wins++;
  }

  const n = asc.length;
  const avgMoves = movesGames ? Math.round(totalMoves / movesGames) : 0;
  const avgAccuracy = accCount ? accSum / accCount : undefined;
  const checkRate = totalMyMoves ? totalChecks / totalMyMoves : 0;
  const captureRate = totalMyMoves ? totalCaptures / totalMyMoves : 0;
  const mateWinRate = wins ? winMethods.checkmate / wins : 0;
  const timeoutWinRate = wins ? winMethods.timeout / wins : 0;
  const timeoutLossRate = losses ? lossMethods.timeout / losses : 0;
  const drawRate = n ? draws / n : 0;
  const shortWinRate = wins ? shortWins / wins : 0;
  const longRate = movesGames ? longGames / movesGames : 0;
  const castleShortRate = movesGames ? castleShortCount / movesGames : 0;
  const castleLongRate = movesGames ? castleLongCount / movesGames : 0;

  const aggression = clamp(
    28 + mateWinRate * 48 + Math.min(1, checkRate / 0.14) * 28 + shortWinRate * 20 + castleLongRate * 18,
  );
  const tactics = clamp(
    25 + Math.min(1, captureRate / 0.24) * 38 + (1 - drawRate) * 18 + (avgAccuracy !== undefined ? (avgAccuracy - 55) * 0.6 : 12),
  );
  const defense = clamp(
    22 + longRate * 45 + drawRate * 55 + castleShortRate * 24 + (losses ? (1 - lossMethods.checkmate / losses) * 15 : 10),
  );
  const consistency = clamp(
    avgAccuracy !== undefined
      ? avgAccuracy * 0.85 + (1 - timeoutLossRate) * 15
      : 45 + (n ? (wins / n) * 25 : 0) + (1 - timeoutLossRate) * 15,
  );
  const clock = clamp(50 + (timeoutWinRate - timeoutLossRate) * 90 + (losses ? (1 - timeoutLossRate) * 18 : 12));

  const traits: ArchetypeScore[] = [
    { key: 'aggression', label: 'Saldırganlık', value: aggression, hint: 'Mat oranı, şah çekme ve kısa galibiyetler' },
    { key: 'tactics', label: 'Taktikçilik', value: tactics, hint: 'Taş alma yoğunluğu ve keskin oyunlar' },
    { key: 'defense', label: 'Savunmacılık', value: defense, hint: 'Uzun maç dayanıklılığı, rok ve beraberlikler' },
    { key: 'consistency', label: 'İstikrar', value: consistency, hint: 'Doğruluk ve maçları kontrol altında tutma' },
    { key: 'clock', label: 'Zaman Yönetimi', value: clock, hint: 'Süreyle kazanma / kaybetme dengesi' },
  ];

  const sortedTraits = [...traits].sort((a, b) => b.value - a.value);
  const top = sortedTraits[0];
  const secondaryTrait = sortedTraits[1]?.label ?? '';

  const ARCHETYPES: Record<ArchetypeScore['key'], ArchetypeInfo> = {
    aggression: {
      id: 'attacker',
      title: 'Saldırgan',
      subtitle: 'Hücum odaklı oyun tarzı',
      summary: 'İnisiyatifi erken alıp şah çekmeler ve mat tehditleriyle rakibi baskı altında tutmayı seviyorsun.',
      color: '#cf4436',
      accent: 'rgba(207, 68, 54, 0.14)',
    },
    tactics: {
      id: 'tactician',
      title: 'Taktikçi',
      subtitle: 'Keskin ve hesap odaklı',
      summary: 'Taş değişimleri ve hareketli pozisyonlarda fırsat kollayarak sonuca gitme eğilimindesin.',
      color: '#d97706',
      accent: 'rgba(217, 119, 6, 0.14)',
    },
    defense: {
      id: 'defender',
      title: 'Defansif',
      subtitle: 'Sağlam ve sabırlı oyun tarzı',
      summary: 'Şahını güvene alıp uzun maçlarda rakibin hatasını bekleyen dirençli bir oyun yapın var.',
      color: '#3b82c4',
      accent: 'rgba(59, 130, 196, 0.14)',
    },
    consistency: {
      id: 'strategist',
      title: 'Stratejist',
      subtitle: 'Dengeli ve kontrollü',
      summary: 'Ani risklerden kaçınıp yüksek doğruluk ve planlı oyunla avantajı adım adım büyütüyorsun.',
      color: '#3f6f58',
      accent: 'rgba(63, 111, 88, 0.16)',
    },
    clock: {
      id: 'clockmaster',
      title: 'Hız Ustası',
      subtitle: 'Zaman baskısında soğukkanlı',
      summary: 'Kritik anlarda hızlı karar verip süre avantajını maç sonucuna çevirmekte başarılısın.',
      color: '#7c3aed',
      accent: 'rgba(124, 58, 237, 0.14)',
    },
  };

  const classDeltas: ClassDelta[] = [...classMap.entries()]
    .map(([cls, list]) => {
      let cw = 0;
      let cd = 0;
      let cl = 0;
      let rStart: number | undefined;
      let rEnd: number | undefined;
      let cAccSum = 0;
      let cAccN = 0;
      for (const g of list) {
        const meWhite = g.white.username.toLowerCase() === norm;
        const me = meWhite ? g.white : g.black;
        const o = outcomeFor(g, username);
        if (o === 'win') cw++;
        else if (o === 'draw') cd++;
        else cl++;
        if (typeof me.rating === 'number') {
          if (rStart === undefined) rStart = me.rating;
          rEnd = me.rating;
        }
        const a = g.accuracies?.[meWhite ? 'white' : 'black'];
        if (typeof a === 'number') {
          cAccSum += a;
          cAccN++;
        }
      }
      return {
        cls,
        count: list.length,
        wins: cw,
        draws: cd,
        losses: cl,
        winRate: list.length ? Math.round((cw / list.length) * 100) : 0,
        ratingStart: rStart,
        ratingEnd: rEnd,
        delta: rStart !== undefined && rEnd !== undefined && list.length >= 2 ? rEnd - rStart : undefined,
        avgAccuracy: cAccN ? cAccSum / cAccN : undefined,
      };
    })
    .sort((a, b) => b.count - a.count);

  const openings: OpeningStat[] = [...opMap.values()]
    .filter((o) => o.total >= 2)
    .map((o) => ({ ...o, winRate: Math.round((o.wins / o.total) * 100) }));

  const bestOpenings = [...openings].sort((a, b) => b.winRate - a.winRate || b.total - a.total).slice(0, 3);
  const worstOpenings = [...openings]
    .filter((o) => o.winRate < 50)
    .sort((a, b) => a.winRate - b.winRate || b.total - a.total)
    .slice(0, 3);

  const hourBuckets = Object.values(hours).map((h) => ({
    ...h,
    winRate: h.total ? Math.round((h.wins / h.total) * 100) : 0,
  }));
  const bestHour = [...hourBuckets].filter((h) => h.total >= 3).sort((a, b) => b.winRate - a.winRate || b.total - a.total)[0];

  const insights: string[] = [];
  const wWr = wTotal ? Math.round((wWins / wTotal) * 100) : 0;
  const bWr = bTotal ? Math.round((bWins / bTotal) * 100) : 0;
  if (wTotal >= 3 && bTotal >= 3) {
    if (wWr - bWr >= 10) insights.push(`Beyaz taşlarla belirgin şekilde daha verimlisin (%${wWr} vs %${bWr}).`);
    else if (bWr - wWr >= 10) insights.push(`Siyah taşlarla şaşırtıcı biçimde daha yüksek kazanma oranına sahipsin (%${bWr} vs %${wWr}).`);
  }
  if (losses >= 3 && timeoutLossRate >= 0.3) {
    insights.push(`Mağlubiyetlerinin %${Math.round(timeoutLossRate * 100)}'i süreden geliyor; daha hızlı karar pratikleri puanını artırabilir.`);
  }
  if (wins >= 3 && mateWinRate >= 0.35) {
    insights.push(`Galibiyetlerinin %${Math.round(mateWinRate * 100)}'i doğrudan mat ile sonuçlanıyor.`);
  }
  if (bestHour) {
    insights.push(`En yüksek performans gösterdiğin dilim: ${bestHour.label} (%${bestHour.winRate} kazanma).`);
  }
  if (!insights.length) {
    insights.push(`Bu ay ortalama ${avgMoves} hamlelik maçlar oynayıp %${n ? Math.round((wins / n) * 100) : 0} kazanma oranı yakaladın.`);
  }

  return {
    sampleSize: n,
    wins,
    draws,
    losses,
    winRate: n ? Math.round((wins / n) * 100) : 0,
    avgAccuracy,
    avgMoves,
    bestStreak,
    currentStreak: { type: lastOutcome ?? 'win', count: tailCount },
    white: { total: wTotal, wins: wWins, winRate: wWr },
    black: { total: bTotal, wins: bWins, winRate: bWr },
    winMethods,
    lossMethods,
    archetype: ARCHETYPES[top.key],
    secondaryTrait,
    traits,
    classDeltas,
    bestOpenings,
    worstOpenings,
    hourBuckets,
    bestHour,
    biggestWin,
    insights,
  };
}
