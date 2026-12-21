// Kural tabanlı zengin Türkçe açıklamalar ve taktik motif tespiti.
// Tamamen Stockfish çıktısı ve chessops tahta analizinden türetilir (API anahtarı gerekmez).
import { attacks, between, ray } from 'chessops/attacks';
import { castlingSide } from 'chessops/chess';
import type { Position } from 'chessops/chess';
import type { Color, Role, Square } from 'chessops/types';
import { makeSquare, opposite, squareFile, squareRank } from 'chessops/util';
import { formatClock, type LoadedGame, type Ply } from '../lib/game';
import { fromUci, playLine, posFromFen, pieceCounts, materialOf, ROLES, VALUE, figurine, type LineStep } from '../lib/chess';
import { BAD_CLASSES, CLASS_INFO, forColor, winPct, type MoveEval, type PosAnalysis, type Score } from './review';

export const ROLE_TR: Record<Role, string> = { pawn: 'piyon', knight: 'at', bishop: 'fil', rook: 'kale', queen: 'vezir', king: 'şah' };
export const ROLE_TR_CAP: Record<Role, string> = { pawn: 'Piyon', knight: 'At', bishop: 'Fil', rook: 'Kale', queen: 'Vezir', king: 'Şah' };
const ROLE_TR_ACC: Record<Role, string> = { pawn: 'piyonu', knight: 'atı', bishop: 'fili', rook: 'kaleyi', queen: 'veziri', king: 'şahı' };
const ROLE_TR_GEN: Record<Role, string> = { pawn: 'piyonun', knight: 'atın', bishop: 'filin', rook: 'kalenin', queen: 'vezirin', king: 'şahın' };
const NUM_TR = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz'];

/** Bir hamlenin kısa Türkçe hareket özetini döndürür (ör. "At f3→e5", "Piyon a7→a5", "Kısa rok"). */
export function describeMoveShort(ply: Ply): string {
  const beforePos = posFromFen(ply.fenBefore);
  const castle = castlingSide(beforePos, ply.move);
  if (castle) return castle === 'h' ? 'Kısa rok' : 'Uzun rok';
  const moved = beforePos.board.get(ply.move.from);
  const captured = beforePos.board.get(ply.move.to);
  const [fromSq, toSq] = ply.lastMove;
  const piece = moved ? ROLE_TR_CAP[moved.role] : 'Taş';
  const sep = captured ? '×' : '→';
  const promo = ply.move.promotion ? `=${ROLE_TR_CAP[ply.move.promotion]}` : '';
  return `${piece} ${fromSq}${sep}${toSq}${promo}`;
}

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

function isEndgamePos(pos: Position): boolean {
  let nonPawn = 0;
  for (const c of ['white', 'black'] as Color[]) {
    const counts = pieceCounts(pos, c);
    for (const r of ROLES) if (r !== 'pawn') nonPawn += counts[r] * VALUE[r];
  }
  return nonPawn <= 24;
}

function isPassedPawn(pos: Position, sq: Square, color: Color): boolean {
  const opp = opposite(color);
  const f = squareFile(sq);
  const r = squareRank(sq);
  const dir = color === 'white' ? 1 : -1;
  for (let nr = r + dir; nr >= 0 && nr < 8; nr += dir) {
    for (let nf = Math.max(0, f - 1); nf <= Math.min(7, f + 1); nf++) {
      const p = pos.board.get(nr * 8 + nf);
      if (p?.role === 'pawn' && p.color === opp) return false;
    }
  }
  return true;
}

// ---------- Taktik ve pozisyonel motif tespiti ----------

interface MotifReport {
  tags: string[];
  notes: string[];
}

const CENTER = new Set(['d4', 'e4', 'd5', 'e5']);
const EXT_CENTER = new Set(['c3', 'd3', 'e3', 'f3', 'c4', 'f4', 'c5', 'f5', 'c6', 'd6', 'e6', 'f6']);

function detectMotifs(ply: Ply, beforePos: Position, afterPos: Position): MotifReport {
  const tags: string[] = [];
  const notes: string[] = [];
  const me = ply.color;
  const opp = opposite(me);
  const movedPiece = afterPos.board.get(ply.move.to);
  const captured = beforePos.board.get(ply.move.to);
  const fromName = makeSquare(ply.move.from);
  const destName = makeSquare(ply.move.to);
  const endgame = isEndgamePos(afterPos);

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

  // 3. Şah çekme / Çifte şah / Şahtan kaçış
  if (beforePos.isCheck()) {
    tags.push('Savunma');
    notes.push(
      movedPiece?.role === 'king'
        ? `Şah tehdidi altından ${destName} karesine çıkılarak kurtulundu.`
        : `${ROLE_TR_CAP[movedPiece?.role ?? 'pawn']} ile şah tehdidi bertaraf edildi.`,
    );
  } else if (afterPos.isCheck()) {
    const checkers = afterPos.ctx().checkers;
    if (checkers.size() >= 2) {
      tags.push('Çifte şah');
      notes.push('Aynı anda iki taşla şah çekiliyor; rakip yalnızca şahını oynayabilir.');
    } else if (!afterPos.isCheckmate()) {
      tags.push('Şah');
      notes.push(`${destName} karesinden şah çekerek rakibin yanıtını kısıtlıyor ve tempo kazanıyor.`);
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

  // 5. Açmaz (Pin) — uzun menzilli taşlar (fil, kale, vezir)
  if (movedPiece && (movedPiece.role === 'bishop' || movedPiece.role === 'rook' || movedPiece.role === 'queen')) {
    const oppKing = afterPos.board.kingOf(opp);
    if (oppKing !== undefined) {
      const line = ray(ply.move.to, oppKing);
      if (!line.isEmpty()) {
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

  // 6. Merkez kontrolü / Gelişim / Kale açık dikeye / Geçer piyon / Taş aktivitesi
  if (!castle && movedPiece) {
    // Taş alma ve sadeleştirme
    if (captured) {
      if (!tags.includes('Çatal') && !tags.includes('Terfi')) tags.push('Taş alma');
      const matDiff =
        materialOf(pieceCounts(beforePos, me)) - materialOf(pieceCounts(beforePos, opp));
      if (captured.role === movedPiece.role && matDiff >= 2) {
        notes.push(`Materyal üstünlüğü varken ${ROLE_TR[captured.role]} değişimiyle pozisyonu sadeleştiriyor.`);
      } else if (VALUE[captured.role] > VALUE[movedPiece.role]) {
        notes.push(`${destName} karesindeki daha değerli ${ROLE_TR_ACC[captured.role]} alarak materyal kazanıyor.`);
      } else {
        notes.push(`${destName} karesindeki rakip ${ROLE_TR_ACC[captured.role]} alarak tahtadaki baskıyı azaltıyor.`);
      }
    }

    // Tehdit altından kaçma
    const wasAttacked = !beforePos.kingAttackers(ply.move.from, opp, beforePos.board.occupied).isEmpty();
    const wasDefended = !beforePos.kingAttackers(ply.move.from, me, beforePos.board.occupied).isEmpty();
    const nowAttacked = !afterPos.kingAttackers(ply.move.to, opp, afterPos.board.occupied).isEmpty();
    if (wasAttacked && !nowAttacked && movedPiece.role !== 'king' && !captured && VALUE[movedPiece.role] >= 3) {
      if (!wasDefended || !tags.includes('Savunma')) {
        notes.push(`${fromName} karesinde baskı altındaki ${ROLE_TR_ACC[movedPiece.role]} güvenli ${destName} karesine çekiyor.`);
      }
    }

    // Merkez kontrolü
    if (CENTER.has(destName)) {
      tags.push('Merkez');
      if (!captured && !notes.length) {
        notes.push(`${ROLE_TR_CAP[movedPiece.role]} ile merkez karesi (${destName}) üzerinde kontrol güçleniyor.`);
      }
    }

    // Gelişim
    const startRank = me === 'white' ? 0 : 7;
    if ((movedPiece.role === 'knight' || movedPiece.role === 'bishop') && squareRank(ply.move.from) === startRank && ply.moveNumber <= 14) {
      tags.push('Gelişim');
      if (!captured && !notes.length) {
        notes.push(`${ROLE_TR_CAP[movedPiece.role]} başlangıç karesinden çıkarak oyuna dahil oluyor (${fromName}→${destName}).`);
      }
    }

    // Açık / yarı açık dikey
    if (movedPiece.role === 'rook') {
      const file = squareFile(ply.move.to);
      let myPawns = 0;
      let oppPawns = 0;
      for (let r = 0; r < 8; r++) {
        const p = afterPos.board.get(r * 8 + file);
        if (p?.role === 'pawn') {
          if (p.color === me) myPawns++;
          else oppPawns++;
        }
      }
      if (myPawns === 0 && oppPawns === 0 && !tags.includes('Açmaz')) {
        tags.push('Açık dikey');
        notes.push(`Kale açık ${destName[0]} dikeyine yerleşerek baskı ve hareket alanı kazanıyor.`);
      } else if (myPawns === 0 && oppPawns > 0 && !tags.includes('Açmaz')) {
        tags.push('Yarı açık dikey');
        notes.push(`Kale yarı açık ${destName[0]} dikeyinden rakibin piyonlarına baskı kuruyor.`);
      }
    }

    // Geçer piyon ilerletme
    if (movedPiece.role === 'pawn' && isPassedPawn(afterPos, ply.move.to, me)) {
      tags.push('Geçer piyon');
      notes.push(`${destName} karesindeki geçer piyonu terfiye bir adım daha yaklaştırarak rakibi savunmaya zorluyor.`);
    }

    // Oyun sonunda şahı merkezileştirme
    if (movedPiece.role === 'king' && endgame && !beforePos.isCheck()) {
      const distCenter = (sq: Square) => Math.abs(squareFile(sq) - 3.5) + Math.abs(squareRank(sq) - 3.5);
      if (distCenter(ply.move.to) < distCenter(ply.move.from)) {
        tags.push('Şah aktivitesi');
        notes.push(`Oyun sonunda şahı merkeze yaklaştırarak (${fromName}→${destName}) aktif hale getiriyor.`);
      }
    }

    // Yeni taş tehdidi oluşturma
    if (!tags.includes('Çatal') && movedPiece.role !== 'king') {
      const newAtt = attacks(movedPiece, ply.move.to, afterPos.board.occupied).intersect(afterPos.board[opp]);
      let bestTarget: { role: Role; sq: Square } | null = null;
      for (const sq of newAtt) {
        const p = afterPos.board.get(sq);
        if (!p || p.role === 'king') continue;
        const defended = !afterPos.kingAttackers(sq, opp, afterPos.board.occupied).isEmpty();
        if (VALUE[p.role] > VALUE[movedPiece.role] || (!defended && VALUE[p.role] >= 3)) {
          if (!bestTarget || VALUE[p.role] > VALUE[bestTarget.role]) bestTarget = { role: p.role, sq };
        }
      }
      if (bestTarget) {
        if (!tags.includes('Tehdit')) tags.push('Tehdit');
        notes.push(`${makeSquare(bestTarget.sq)} karesindeki rakip ${ROLE_TR_ACC[bestTarget.role]} hedef alarak inisiyatif kuruyor.`);
      }
    }

    // Dost taş koruma (profilaksi / destek)
    if (!notes.length && movedPiece.role !== 'king') {
      const defendedNow = attacks(movedPiece, ply.move.to, afterPos.board.occupied).intersect(afterPos.board[me]);
      for (const sq of defendedNow) {
        const ally = afterPos.board.get(sq);
        if (!ally || ally.role === 'king') continue;
        const attackedByOpp = !afterPos.kingAttackers(sq, opp, afterPos.board.occupied).isEmpty();
        if (attackedByOpp) {
          tags.push('Destek');
          notes.push(`Rakibin baskı yaptığı ${makeSquare(sq)} karesindeki ${ROLE_TR_ACC[ally.role]} destekleyip sağlamlaştırıyor.`);
          break;
        }
      }
    }

    // Taş hareket kabiliyeti (mobilite) artışı
    if (!notes.length && movedPiece.role !== 'pawn' && movedPiece.role !== 'king') {
      const mobBefore = attacks(movedPiece, ply.move.from, beforePos.board.occupied).without(ply.move.to).size();
      const mobAfter = attacks(movedPiece, ply.move.to, afterPos.board.occupied).size();
      if (mobAfter >= mobBefore + 2) {
        tags.push('Aktivite');
        notes.push(`${ROLE_TR_CAP[movedPiece.role]} ${fromName} karesinden ${destName} karesine geçerek etki alanını ${mobBefore} kareden ${mobAfter} kareye çıkarıyor.`);
      } else if (EXT_CENTER.has(destName)) {
        notes.push(`${ROLE_TR_CAP[movedPiece.role]} merkez çevresindeki ${destName} karesine yerleşerek taş koordinasyonunu güçlendiriyor.`);
      }
    }

    // Piyon alan / yapı hamlesi
    if (!notes.length && movedPiece.role === 'pawn') {
      const rank = squareRank(ply.move.to);
      const advanced = me === 'white' ? rank >= 3 : rank <= 4;
      notes.push(
        advanced
          ? `${destName} piyon sürüşüyle alan kazanıyor ve rakip taşların manevra alanını daraltıyor.`
          : `Piyon yapısını ${destName} hamlesiyle sağlamlaştırıp taşlara yeni çıkış yolları açıyor.`,
      );
    }

    // Hâlâ özel bir not yoksa genel ama bilgilendirici hareket açıklaması
    if (!notes.length) {
      notes.push(`${ROLE_TR_CAP[movedPiece.role]} ${fromName}→${destName} hamlesiyle taşların pozisyonel dengesini ve koordinasyonunu koruyor.`);
    }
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

function moveInText(san: string) {
  if (/^O-O-O[+#]?$/.test(san)) return `uzun rok (${san})`;
  if (/^O-O[+#]?$/.test(san)) return `kısa rok (${san})`;
  return figurine(san);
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
  const san = moveInText(ply.san).replace(/^k/, 'K').replace(/^u/, 'U');
  const sentences: string[] = [];
  const chains: Chain[] = [];
  const tags: string[] = [];

  const beforePos = posFromFen(ply.fenBefore);
  const afterPos = posFromFen(ply.fen);
  const motifs = detectMotifs(ply, beforePos, afterPos);

  const bestPv = before.lines[0]?.pv ?? [];
  const bestSteps = playLine(ply.fenBefore, bestPv, 10);
  const replySteps = playLine(ply.fen, after.lines[0]?.pv ?? [], 10);
  const bestSan = bestSteps[0] ? moveInText(bestSteps[0].san) : undefined;

  const mateBefore = mateFor(before.lines[0]?.score, me);
  const mateAfter = mateFor(after.lines[0]?.score, me);

  if (afterPos.isStalemate()) {
    tags.push('Pat');
    sentences.push('Rakibin şahı tehdit altında değil ve hiçbir yasal hamlesi kalmadı. Oyun berabere bitti.');
    if (mateBefore && mateBefore > 0 && bestSan) sentences.push(`${bestSan} ile ${mateBefore} hamlede mat edebilirdin.`);
  } else if (ev.cls === 'book') {
    if (ply.book) tags.push(ply.book);
    sentences.push('Bu hamle bilinen bir açılış dizisini izliyor.');
    if (motifs.notes[0]) sentences.push(motifs.notes[0]);
    if (replySteps.length) chains.push({ title: 'Motorun devamı', fromFen: ply.fen, steps: replySteps, tone: 'good' });
  } else if (BAD_CLASSES.has(ev.cls)) {
    if (ev.missed === 'reply') {
      tags.push('Kaçan karşılık');
      sentences.push('Rakibin son hamlesi sana bir fırsat verdi. Bu hamleyle o fırsatı değerlendiremedin.');
    } else if (ev.missed === 'material') {
      tags.push('Kaçan taş kazancı');
      sentences.push('Motorun önerdiği devamda iki hamle içinde en az bir hafif taş değerinde materyal kazanabilirdin.');
    }

    // Mat analizi
    if (mateAfter !== undefined && mateAfter < 0) {
      tags.push('Mat tehdidi');
      sentences.push(`Bu hamleden sonra rakip ${Math.abs(mateAfter)} hamlede zorunlu mat ediyor.`);
    }
    if (mateBefore !== undefined && mateBefore > 0 && (mateAfter === undefined || mateAfter <= 0)) {
      tags.unshift('Kaçan mat');
      sentences.push(`${mateBefore} hamlede mat fırsatı vardı, ancak kaçtı.`);
    }

    const alternative = bestSteps[0];
    const move = alternative && fromUci(beforePos,alternative.uci);
    let plan = '';
    if (move && !bestSteps[0]?.san.endsWith('#')) {
      const next = posFromFen(alternative.fen);
      const possible=detectMotifs({...ply,...alternative,move},beforePos,next);
      const piece = next.board.get(move.to);
      if (piece && !alternative.san.startsWith('O-O')) {
        const targets = [...attacks(piece, move.to, next.board.occupied).intersect(next.board[next.turn])]
          .sort((a,b) => VALUE[next.board.get(b)!.role] - VALUE[next.board.get(a)!.role]);
        const target = targets[0];
        if (next.isCheck()) plan = `${bestSan} ile şah çekebilirdin.`;
        else if (target !== undefined) {
          plan = `${bestSan} ile ${makeSquare(target)} karesindeki ${ROLE_TR[next.board.get(target)!.role]} üzerinde baskı kurabilirdin.`;
        }
      }
      const motif=possible.tags.find(t=>t==='Çatal'||t==='Açmaz');
      if(motif&&!motifs.tags.includes(motif)){
        tags.push(motif==='Çatal'?'Kaçan çatal':'Kaçan açmaz');
        sentences.push(`${bestSan} ile ${motif==='Çatal'?'çatal':'açmaz'} fırsatı vardı.`);
      }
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
    } else if (mateAfter === undefined && !ev.missed && replySteps.length && !plan) {
      sentences.push(`Rakibin en güçlü yanıtı ${moveInText(replySteps[0].san)}.`);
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
        bestSteps[0].san.endsWith('#') ? `${bestSan} ile hemen mat edebilirdin.` : gain
          ? `${bestSan} ile başlayan devamda taş değişimleri sonunda yaklaşık ${bestSwing.net} piyon değerinde avantaj elde edebilirdin.`
          : bestSteps[0].san.startsWith('O-O') ? `Motor ${bestSan} öneriyordu.`
          : plan || `Motorun önerisi ${bestSan} hamlesiydi.`,
      );
    }

    if (replySteps.length) chains.push({ title: 'Rakibin cezalandırması', fromFen: ply.fen, steps: replySteps, tone: 'bad' });
    if (bestSteps.length) chains.push({ title: `En iyi devam (${bestSan})`, fromFen: ply.fenBefore, steps: bestSteps, tone: 'good' });
  } else {
    // İyi / Mükemmel / En iyi / Çok iyi / Harika / Zorunlu hamleler
    tags.push(...motifs.tags);

    const pair = before.check?.pairs.at(-1);
    const second = pair?.[0].pv[0] === ply.uci ? pair[1] : undefined;
    const gap = pair && second ? Math.round(forColor(winPct(pair[0].score), me) - forColor(winPct(second.score), me)) : 0;

    if (ev.reason === 'combination') {
      tags.unshift('Mat kombinasyonu');
      sentences.push('Taş fedasıyla devam eden zorunlu mat dizisini başlattın.');
    } else if (ev.cls === 'brilliant') {
      tags.unshift('Taş fedası');
      sentences.push('Rakip fedayı kabul ederse hemen malzeme kazanıyor. Motor bu kayba rağmen fedayı en güçlü devam olarak görüyor.');
    } else if (ev.cls === 'forced') {
      sentences.push('Pozisyondaki tek yasal hamle buydu; başka bir seçenek bulunmuyordu.');
    } else if (ev.cls === 'great') {
      sentences.push(ev.reason === 'defense' ? 'Rakibin belirgin üstünlük kurmasını önleyen tek savunmayı buldun.' : 'Belirgin üstünlük sağlayan tek hamleyi buldun.');
    } else if (ev.cls === 'best') {
      if (second && gap >= 3) {
        const altSteps = playLine(ply.fenBefore, second.pv, 1);
        const altSan = altSteps[0] ? moveInText(altSteps[0].san) : undefined;
        sentences.push(
          altSan
            ? `Pozisyondaki en güçlü devam; bir sonraki seçenek olan ${altSan} kazanma şansını yaklaşık %${gap} düşürüyordu.`
            : `Pozisyondaki en güçlü devam; diğer seçeneklere göre %${gap} daha avantajlı.`,
        );
      } else {
        sentences.push('Motorun ilk tercihini buldun.');
      }
    } else if (ev.cls === 'excellent') {
      sentences.push(
        bestSan && !ev.isBest
          ? `En iyi hamle olan ${bestSan} ile neredeyse aynı güçte (fark %${Math.round(ev.drop)}).`
          : 'Pozisyonun gereklerine tam uyan çok sağlam bir hamle.',
      );
    } else if (ev.cls === 'good') {
      sentences.push(
        ev.winAfter < 10 ? `Konum hâlâ zor. Motorun ilk tercihi ${bestSan ?? san}.` :
        bestSan && !ev.isBest
          ? `Oynanabilir ve sağlam bir hamle. Motorun ufak tercihi ${bestSan} idi.`
          : 'Sağlam ve dengeli bir devam hamlesi.',
      );
    }

    // Motif ve pozisyonel "neden" notlarını ekle
    for (const note of motifs.notes.slice(0, 2)) sentences.push(note);

    // Mat veya materyal kazancı
    if (ply.san.endsWith('#')) {
      tags.unshift('Mat');
      sentences.unshift('Şah mat! Rakibin şahını kurtarabileceği bir hamlesi kalmadı.');
    } else if (mateAfter !== undefined && mateAfter > 0) {
      tags.push('Mat yolu');
      sentences.push(`${mateAfter} hamlede zorunlu mat yolu açıldı.`);
    } else if (ev.isBest || ev.cls === 'excellent' || ev.cls === 'brilliant') {
      const swing = materialSwing(ply.fenBefore, [ply, ...replySteps], me);
      if (swing.net >= 1 && Object.keys(swing.theirs).length) {
        sentences.push(`Motorun gösterdiği devamda net kazancın yaklaşık ${swing.net} piyon değerinde.`);
      }
    }

    if (replySteps.length) chains.push({ title: 'Beklenen devam', fromFen: ply.fen, steps: replySteps, tone: 'good' });
  }

  // Kullanılmayan ROLE_TR_GEN uyarısını önlemek adına basit referans
  void ROLE_TR_GEN;

  return { headline: `${san} · ${info.label}`, tags: [...new Set(tags)].slice(0, 4), sentences, chains };
}
