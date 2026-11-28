// Kural tabanlı zengin Türkçe açıklamalar ve taktik motif tespiti.
// Tamamen Stockfish çıktısı ve chessops tahta analizinden türetilir (API anahtarı gerekmez).
import { attacks, between, ray } from 'chessops/attacks';
import { castlingSide } from 'chessops/chess';
import type { Position } from 'chessops/chess';
import type { Color, Role, Square } from 'chessops/types';
import { makeSquare, opposite, squareFile, squareRank } from 'chessops/util';
import { formatClock, type LoadedGame, type Ply } from '../lib/game';
import { playLine, posFromFen, pieceCounts, materialOf, ROLES, VALUE, figurine, type LineStep } from '../lib/chess';
import { BAD_CLASSES, CLASS_INFO, forColor, winPct, type MoveEval, type PosAnalysis, type Score } from './review';

const ROLE_TR: Record<Role, string> = { pawn: 'piyon', knight: 'at', bishop: 'fil', rook: 'kale', queen: 'vezir', king: 'şah' };
const ROLE_TR_ACC: Record<Role, string> = { pawn: 'piyonu', knight: 'atı', bishop: 'fili', rook: 'kaleyi', queen: 'veziri', king: 'şahı' };
const NUM_TR = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz'];

function listPieces(c: Partial<Record<Role, number>>): string {
  const parts = ROLES.filter((r) => (c[r] ?? 0) > 0).map((r) => `${NUM_TR[c[r]!] ?? c[r]} ${ROLE_TR[r]}`);
  if (parts.length <= 1) return parts.join('');
  return parts.slice(0, -1).join(', ') + ' ve ' + parts[parts.length - 1];
}

export interface MaterialSwing {
  mine: Partial<Record<Role, number>>;
  theirs: Partial<Record<Role, number>>;
  net: number;
}

export function materialSwing(fen: string, steps: LineStep[], side: Color): MaterialSwing {
  const start = posFromFen(fen);
  const end = steps.length ? posFromFen(steps[steps.length - 1].fen) : start;
  const lost = (c: Color) => {
    const a = pieceCounts(start, c);
    const b = pieceCounts(end, c);
    const r: Partial<Record<Role, number>> = {};
    for (const role of ROLES) if (a[role] > b[role]) r[role] = a[role] - b[role];
    return r;
  };
  const opp = opposite(side);
  const net =
    materialOf(pieceCounts(end, side)) -
    materialOf(pieceCounts(end, opp)) -
    (materialOf(pieceCounts(start, side)) - materialOf(pieceCounts(start, opp)));
  return { mine: lost(side), theirs: lost(opp), net };
}

const mateFor = (s: Score | undefined, side: Color): number | undefined => {
  if (s?.mate === undefined || s.mate === 0) return undefined;
  return side === 'white' ? s.mate : -s.mate;
};

// ---------- Taktik ve pozisyonel motif tespiti ----------

interface MotifReport {
  tags: string[];
  notes: string[];
}

const CENTER = new Set(['d4', 'e4', 'd5', 'e5']);

function detectMotifs(ply: Ply, beforePos: Position, afterPos: Position): MotifReport {
  const tags: string[] = [];
  const notes: string[] = [];
  const me = ply.color;
  const opp = opposite(me);
  const movedPiece = afterPos.board.get(ply.move.to);
  const captured = beforePos.board.get(ply.move.to);
  const destName = makeSquare(ply.move.to);

  // 1. Rok
  const castle = castlingSide(beforePos, ply.move);
  if (castle) {
    tags.push(castle === 'h' ? 'Kısa rok' : 'Uzun rok');
    notes.push(`Şah güvenliğe alındı ve kale oyuna dahil edildi (${castle === 'h' ? 'kısa rok' : 'uzun rok'}).`);
  }

  // 2. Terfi
  if (ply.move.promotion) {
    tags.push('Terfi');
    notes.push(`Piyon ${destName} karesinde ${ROLE_TR[ply.move.promotion]} olarak terfi etti.`);
  }

  // 3. Şah çekme / Çifte şah
  if (afterPos.isCheck()) {
    const checkers = afterPos.ctx().checkers;
    if (checkers.size() >= 2) {
      tags.push('Çifte şah');
      notes.push('Aynı anda iki taşla şah çekiliyor; rakip yalnızca şahını oynayabilir.');
    } else if (!afterPos.isCheckmate()) {
      tags.push('Şah');
    }
  }

  // 4. Çatal (Fork): oynanan taş 2+ değerli rakip taşa (veya şaha + bir taşa) saldırıyorsa
  if (movedPiece && movedPiece.role !== 'king') {
    const att = attacks(movedPiece, ply.move.to, afterPos.board.occupied).intersect(afterPos.board[opp]);
    const targets: { role: Role; sq: Square }[] = [];
    for (const sq of att) {
      const p = afterPos.board.get(sq);
      if (!p) continue;
      if (p.role === 'king' || VALUE[p.role] >= 3) {
        // Piyon veya daha değerli taşla eşit/yüksek taşa saldırı, ya da korumasız taşa saldırı
        const defended = !afterPos.kingAttackers(sq, opp, afterPos.board.occupied).isEmpty();
        if (p.role === 'king' || !defended || VALUE[p.role] > VALUE[movedPiece.role]) {
          targets.push({ role: p.role, sq });
        }
      }
    }
    if (targets.length >= 2) {
      tags.push('Çatal');
      const names = targets.slice(0, 2).map((t) => `${makeSquare(t.sq)} karesindeki ${ROLE_TR_ACC[t.role]}`);
      notes.push(`${destName} karesindeki ${ROLE_TR[movedPiece.role]} aynı anda ${names[0]} ve ${names[1]} tehdit ediyor (çatal).`);
    }
  }

  // 5. Açmaz (Pin) ve Şiş (Skewer) — uzun menzilli taşlar (fil, kale, vezir)
  if (movedPiece && (movedPiece.role === 'bishop' || movedPiece.role === 'rook' || movedPiece.role === 'queen')) {
    const oppKing = afterPos.board.kingOf(opp);
    if (oppKing !== undefined) {
      const line = ray(ply.move.to, oppKing);
      if (!line.isEmpty()) {
        // Bu taş o doğrultuda hareket edebiliyor mu?
        const emptyAtt = attacks(movedPiece, ply.move.to, afterPos.board.occupied.without(ply.move.to));
        const betweenSq = between(ply.move.to, oppKing);
        const blockers = betweenSq.intersect(afterPos.board.occupied);
        if (blockers.size() === 1) {
          const bSq = blockers.first()!;
          const bPiece = afterPos.board.get(bSq);
          if (bPiece && bPiece.color === opp && emptyAtt.has(bSq)) {
            tags.push('Açmaz');
            notes.push(`Rakibin ${makeSquare(bSq)} karesindeki ${ROLE_TR[bPiece.role]} şahına karşı açmazda kaldı.`);
          }
        }
      }
    }
  }

  // 6. Merkez kontrolü / Gelişim / Kale açık dikeye
  if (!castle && movedPiece) {
    if (CENTER.has(destName) && ply.moveNumber <= 12) {
      tags.push('Merkez');
      if (!captured) notes.push(`Merkez karesi (${destName}) üzerinde kontrol güçleniyor.`);
    }
    const startRank = me === 'white' ? 0 : 7;
    if ((movedPiece.role === 'knight' || movedPiece.role === 'bishop') && squareRank(ply.move.from) === startRank && ply.moveNumber <= 12) {
      tags.push('Gelişim');
    }
    if (movedPiece.role === 'rook') {
      const file = squareFile(ply.move.to);
      let pawnsOnFile = 0;
      for (let r = 0; r < 8; r++) {
        const p = afterPos.board.get(r * 8 + file);
        if (p?.role === 'pawn') pawnsOnFile++;
      }
      if (pawnsOnFile === 0 && !tags.includes('Açmaz')) {
        tags.push('Açık dikey');
        notes.push(`Kale açık ${destName[0]} dikeyine yerleşti.`);
      }
    }
  }

  // 7. Taş alma notu
  if (captured && !tags.includes('Çatal') && !tags.includes('Terfi')) {
    tags.push('Taş alma');
  }

  return { tags, notes };
}

/** Oynanan hamleden sonra asılı (korumasız) kalan değerli taş var mı? */
function findHangingPiece(afterPos: Position, side: Color, replyUci?: string): { role: Role; sq: string } | null {
  if (!replyUci) return null;
  const opp = opposite(side);
  const replyToName = replyUci.slice(2, 4);
  for (const sq of afterPos.board[side]) {
    const p = afterPos.board.get(sq);
    if (!p || p.role === 'king' || VALUE[p.role] < 3) continue;
    const sqName = makeSquare(sq);
    if (sqName === replyToName) {
      const defenders = afterPos.kingAttackers(sq, side, afterPos.board.occupied);
      const attackers = afterPos.kingAttackers(sq, opp, afterPos.board.occupied);
      if (defenders.isEmpty() && !attackers.isEmpty()) {
        return { role: p.role, sq: sqName };
      }
    }
  }
  return null;
}

export interface Chain {
  title: string;
  fromFen: string;
  steps: LineStep[];
  tone: 'good' | 'bad';
}

export interface Explanation {
  headline: string;
  tags: string[];
  sentences: string[];
  chains: Chain[];
}

export function explainPly(
  game: LoadedGame,
  plyIndex: number, // 1..N
  before: PosAnalysis,
  after: PosAnalysis,
  ev: MoveEval,
): Explanation {
  const ply = game.plies[plyIndex - 1];
  const me = ply.color;
  const info = CLASS_INFO[ev.cls];
  const san = figurine(ply.san);
  const sentences: string[] = [];
  const chains: Chain[] = [];
  const tags: string[] = [];

  const beforePos = posFromFen(ply.fenBefore);
  const afterPos = posFromFen(ply.fen);
  const motifs = detectMotifs(ply, beforePos, afterPos);

  const bestPv = before.lines[0]?.pv ?? [];
  const bestSteps = playLine(ply.fenBefore, bestPv, 10);
  const replySteps = playLine(ply.fen, after.lines[0]?.pv ?? [], 10);
  const bestSan = bestSteps[0] ? figurine(bestSteps[0].san) : undefined;

  const mateBefore = mateFor(before.lines[0]?.score, me);
  const mateAfter = mateFor(after.lines[0]?.score, me);

  if (BAD_CLASSES.has(ev.cls)) {
    sentences.push(`Kazanma şansın %${Math.round(ev.winBefore)} → %${Math.round(ev.winAfter)} (↓%${Math.round(ev.drop)}).`);

    // Mat analizi
    if (mateAfter !== undefined && mateAfter < 0) {
      tags.push('Mat tehdidi');
      sentences.push(`Bu hamleden sonra rakip ${Math.abs(mateAfter)} hamlede zorunlu mat ediyor.`);
    } else if (mateBefore !== undefined && mateBefore > 0 && (mateAfter === undefined || mateAfter <= 0)) {
      tags.push('Kaçan mat');
      sentences.push(`${mateBefore} hamlede mat fırsatı vardı, ancak kaçtı.`);
    }

    // Asılı taş / materyal kaybı
    const hanging = findHangingPiece(afterPos, me, replySteps[0]?.uci);
    const swing = materialSwing(ply.fen, replySteps, me);
    if (hanging) {
      tags.push('Asılı taş');
      sentences.push(`${hanging.sq} karesindeki ${ROLE_TR[hanging.role]} korumasız kaldı ve rakip bunu hemen alabiliyor.`);
    } else if (swing.net <= -1 && Object.keys(swing.mine).length) {
      tags.push('Materyal kaybı');
      const taken = listPieces(swing.theirs);
      sentences.push(
        taken
          ? `Rakibin en iyi devamında ${listPieces(swing.mine)} kaybedip yalnızca ${taken} alabiliyorsun.`
          : `Rakibin en iyi devamında ${listPieces(swing.mine)} kaybediyorsun.`,
      );
    } else if (mateAfter === undefined) {
      tags.push('Pozisyonel kayıp');
      sentences.push('Doğrudan taş kaybı yok ancak rakibe inisiyatif ve daha aktif taş oyunu veriliyor.');
    }

    // Süre baskısı
    if (ply.clock !== undefined && ply.clock < 30) {
      tags.push('Zaman baskısı');
      sentences.push(`Süre baskısı altında (${formatClock(ply.clock)} kala) oynandı.`);
    }

    // Daha iyi hamle
    if (bestSan) {
      const bestSwing = materialSwing(ply.fenBefore, bestSteps, me);
      const gain = bestSwing.net >= 1 && Object.keys(bestSwing.theirs).length;
      sentences.push(
        gain
          ? `Daha iyisi ${bestSan} idi; bu devamda ${listPieces(bestSwing.theirs)} kazanıyordun.`
          : `Daha iyisi ${bestSan} hamlesiyle pozisyonu sağlam tutmaktı.`,
      );
    }

    if (replySteps.length) chains.push({ title: 'Rakibin cezalandırması', fromFen: ply.fen, steps: replySteps, tone: 'bad' });
    if (bestSteps.length) chains.push({ title: `En iyi devam (${bestSan})`, fromFen: ply.fenBefore, steps: bestSteps, tone: 'good' });
  } else {
    // İyi / Mükemmel / En iyi / Çok iyi / Harika / Zorunlu hamleler
    tags.push(...motifs.tags);

    if (ev.cls === 'brilliant') {
      tags.unshift('Taş fedası');
      sentences.push('Harika bir feda! Taş bırakmasına rağmen pozisyonda belirleyici üstünlük sağlıyor.');
    } else if (ev.cls === 'forced') {
      sentences.push('Pozisyondaki tek yasal hamle buydu.');
    } else if (ev.cls === 'great') {
      const second = before.lines[1];
      const gap = second ? Math.round(ev.winBefore - forColor(winPct(second.score), me)) : 0;
      sentences.push(
        `Kritik ve çok güçlü bir hamle: ikinci en iyi seçenek kazanma şansını %${gap} düşürüyordu.`,
      );
    } else if (ev.cls === 'best') {
      sentences.push('Motorun bu pozisyondaki birinci tercihi.');
    } else if (ev.cls === 'excellent') {
      sentences.push(
        bestSan && !ev.isBest
          ? `En iyi hamle olan ${bestSan} ile neredeyse aynı güçte (fark %${Math.round(ev.drop)}).`
          : 'Pozisyonun gereklerine tam uyan çok sağlam bir hamle.',
      );
    } else if (ev.cls === 'good') {
      sentences.push(
        bestSan && !ev.isBest
          ? `Oynanabilir ve sağlam bir hamle. Motorun ufak tercihi ${bestSan} idi.`
          : 'Sağlam ve dengeli bir devam hamlesi.',
      );
    }

    // Motif notlarını ekle
    for (const note of motifs.notes.slice(0, 2)) sentences.push(note);

    // Mat veya materyal kazancı
    if (mateAfter !== undefined && mateAfter > 0) {
      tags.push('Mat yolu');
      sentences.push(`${mateAfter} hamlede zorunlu mat yolu açıldı.`);
    } else if (ev.isBest || ev.cls === 'excellent' || ev.cls === 'brilliant') {
      const swing = materialSwing(ply.fenBefore, bestSteps, me);
      if (swing.net >= 1 && Object.keys(swing.theirs).length) {
        sentences.push(`Bu devam yolunda ${listPieces(swing.theirs)} kazanıyorsun.`);
      }
    }

    if (replySteps.length) chains.push({ title: 'Beklenen devam', fromFen: ply.fen, steps: replySteps, tone: 'good' });
  }

  return { headline: `${san} · ${info.label}`, tags: [...new Set(tags)].slice(0, 4), sentences, chains };
}
