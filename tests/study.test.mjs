import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server = await createServer({
  cacheDir: 'node_modules/.vite-tests',
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
  optimizeDeps: { noDiscovery: true },
});
after(() => server.close());
const { importGame, sample, readLichess } = await server.ssrLoadModule('/src/lib/archive.ts');
const { explainPly } = await server.ssrLoadModule('/src/analysis/explain.ts');
const { markOpenings } = await server.ssrLoadModule('/src/analysis/openings.ts');
const { cueFor, renderCue } = await server.ssrLoadModule('/src/lib/feedback.ts');
const { buildReport, acceptable, schedule } = await server.ssrLoadModule('/src/analysis/study.ts');
const { classifyPly, computeDetailedStats, terminalAnalysis, winPct, summarize, reviewGame } =
  await server.ssrLoadModule('/src/analysis/review.ts');
const { posFromFen, playLine } = await server.ssrLoadModule('/src/lib/chess.ts');
const study = importGame(sample, 'Örnek', 'white');
const game = study.game;
const line = (cp, move) => ({ score: { cp }, pv: [move] });
const analysis = (...lines) => ({ depth: 17, lines });

function checked(ply, first, second) {
  return { ...analysis(first), check: { uci: ply.uci, pairs: Array(3).fill([first, second]) } };
}

test('Yüzde doygunluğunda iki tarafın da büyük puan kaybı mükemmel sayılmaz', () => {
  for (const [p,sign] of [[game.plies[6],1],[game.plies[5],-1]]) {
    const before = analysis(line(1600*sign,'other'));
    assert.equal(classifyPly(p,before,analysis(line(1000*sign,'reply'))).cls,'good');
    assert.equal(classifyPly(p,before,analysis(line(1580*sign,'reply'))).cls,'excellent');
    assert.equal(classifyPly(p,analysis({score:{mate:3*sign},pv:['other']}),before).cls,'good');
  }
});

test('Hafif dezavantajlı savunma ancak diğer seçenek açıkça kaybediyorsa ödüllendirilir', () => {
  const p = importGame('[SetUp "1"]\n[FEN "7r/8/1p6/2p2k2/3KN3/8/PP6/8 w - - 0 37"]\n\n37. Kd5','PGN','white').game.plies[0];
  const defend = alt => {
    const before = checked(p,line(-61,p.uci),line(alt,'e4c5'));
    before.check.pairs = [-64,-66,-65].map(cp=>[line(cp,p.uci),line(alt,'e4c5')]);
    return classifyPly(p,before,analysis(line(-59,'b6b5')));
  };
  assert.equal(defend(-481).reason,'defense');
  assert.equal(defend(-240).cls,'best');
});

test('Üç derinlikte kararlı tek kazanç ve savunma, oynak ve kayıp konumlardan ayrılır', () => {
  const p = game.plies[6];
  const before = checked(p, line(300,p.uci), line(0,'b1c3'));
  const after = analysis(line(300,'d7d6'));
  assert.equal(classifyPly(p,before,after).reason,'win');
  before.check.pairs[1] = [line(300,'b1c3'),line(298,p.uci)];
  assert.equal(classifyPly(p,before,after).cls,'best');
  assert.equal(classifyPly(p,checked(p,line(0,p.uci),line(-300,'b1c3')),analysis(line(0,'d7d6'))).reason,'defense');
  assert.equal(classifyPly(p,checked(p,line(-350,p.uci),line(-900,'b1c3')),analysis(line(-350,'d7d6'))).cls,'best');
  assert.equal(classifyPly(p,checked(p,line(700,p.uci),line(320,'b1c3')),analysis(line(700,'d7d6'))).cls,'best');
});

test('Boğmaca matında vezir fedası doğrulanır, hemen geri alınan taş ödül almaz', () => {
  const p = importGame('[SetUp "1"]\n[FEN "5r1k/6pp/4Q2N/8/8/8/8/K7 w - - 0 1"]\n\n1. Qg8+ Rxg8 2. Nf7#', 'PGN','white').game.plies[0];
  const pv = ['f8g8','h6f7'];
  const before = checked(p,{score:{mate:2},pv:[p.uci,...pv]},line(0,'e6e5'));
  assert.equal(classifyPly(p,before,analysis({score:{mate:1},pv})).cls,'brilliant');
  assert.equal(classifyPly(p,before,analysis({score:{mate:1},pv:[]})).cls,'great');
  const trade = importGame('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Bxc6 dxc6', 'PGN','white').game.plies[6];
  const reply = ['d7c6','f3e5'];
  const equal = checked(trade,{score:{cp:300},pv:[trade.uci,...reply]},line(0,'b5a4'));
  assert.equal(classifyPly(trade,equal,analysis({score:{cp:300},pv:reply})).cls,'best');
});

test('Sonraki hamledeki feda ancak doğrulanmış mat dizisinde sayılır', () => {
  const moves = importGame('[SetUp "1"]\n[FEN "5rk1/5Npp/4Q3/8/8/8/8/K7 w - - 0 1"]\n\n1. Nh6+ Kh8 2. Qg8+ Rxg8 3. Nf7#', 'PGN','white').game.plies;
  const pv = moves.map(p => p.uci);
  const before = checked(moves[0],{score:{mate:3},pv},line(0,'e6e5'));
  const result = reply => classifyPly(moves[0],before,analysis({score:{mate:2},pv:reply}));
  assert.equal(result(pv.slice(1)).reason,'combination');
  assert.notEqual(result(pv.slice(1,-1)).cls,'brilliant');
});

test('Stockfish ile iki aday aynı derinlikte karşılaştırılır ve kısa mat tehdidi doğrulanır', {timeout:15000}, async () => {
  const { spawn } = await import('node:child_process');
  const { createInterface } = await import('node:readline');
  const { EnginePool } = await server.ssrLoadModule('/src/engine/engine.ts');
  const proc = spawn(process.execPath, ['node_modules/stockfish/bin/stockfish-19-lite-single.js']);
  const prior = globalThis.Worker;
  const doc = globalThis.document;
  try {
    globalThis.document = {baseURI:'http://localhost/'};
    globalThis.Worker = class {
      constructor() { createInterface({input:proc.stdout}).on('line', data => this.onmessage({data})); }
      postMessage(command) { proc.stdin.write(command + '\n'); }
    };
    const pool = new EnginePool(1);
    const short = importGame('1. f3 e5 2. g4 Qh4#', 'PGN','white').game;
    const results = [];
    await reviewGame(pool, short, {depth:13,movetime:1500}, (i,p) => results[i]=p, () => false);
    const check = results[2].check;
    assert.ok(check?.pairs.every(([a,b]) => a.pv[0] !== b.pv[0] && b.pv[0] === 'g2g4'));
    assert.equal(classifyPly(short.plies[2],results[2],results[3]).cls,'blunder');
    assert.equal(classifyPly(short.plies[3],results[3],results[4]).cls,'best');
  } finally {
    proc.kill();
    globalThis.Worker = prior;
    globalThis.document = doc;
  }
});

test('Örnek oyunda kaçırılan mat ve son hamle yasaldır', () => {
  assert.equal(game.plies.length, 9);
  const mate = playLine(game.plies[6].fenBefore, ['h5f7'])[0];
  assert.equal(mate.san, 'Qxf7#');
  assert.equal(winPct(terminalAnalysis(posFromFen(mate.fen)).lines[0].score), 100);
  assert.ok(posFromFen(game.plies.at(-1).fen).isCheckmate());
});
test('FEN aktif renge göre açılır, bozuk veri reddedilir', () => {
  assert.equal(importGame(game.plies[0].fen, 'FEN', 'white').color, 'black');
  assert.throws(() => importGame('garbage', 'FEN', 'white'));
  assert.throws(() => importGame('1. e4 e5 2. Ke4', 'PGN', 'white'));
});
test('Motorun yakın alternatiflerini iki renk için ayırır', () => {
  assert.ok(acceptable(analysis(line(50, 'e2e4'), line(40, 'd2d4')), 'd2d4', 'white'));
  assert.equal(acceptable(analysis(line(-50, 'e7e5'), line(100, 'd7d5')), 'd7d5', 'black'), false);
});
test('Rapor yalnızca oyuncunun hatalarını alır ve matı tanır', () => {
  const positions = Array.from({ length: 10 }, () => analysis(line(0, 'e2e4')));
  positions[6] = analysis({ score: { mate: 1 }, pv: ['h5f7'] });
  positions[7] = analysis(line(-600, 'f6h5'));
  const evals = game.plies.map((p, i) => classifyPly(p, positions[i], positions[i + 1]));
  assert.equal(evals[6].cls, 'miss');
  assert.equal(evals[6].missed, 'mate');
  assert.match(explainPly(game, 7, positions[6], positions[7], evals[6]).sentences.join(' '), /hemen mat/);
  const report = buildReport(study, 'normal', positions, evals, computeDetailedStats(game, evals), 70);
  assert.equal(report.moments[0].index, 7);
  assert.equal(report.moments[0].blunder, false);
  assert.equal(report.moments[0].missed, true);
  assert.equal(report.moments[0].puzzle, true);
  assert.ok(report.moments[0].tags.includes('Kaçan mat'));
  assert.ok(report.moments.every((m) => m.index % 2 === 1));
  assert.equal(classifyPly({ ...game.plies[6], legalCount: 1 }, positions[6], positions[7]).cls, 'forced');
});
test('Kitap hamlesi konuma göre tanınır, rastgele devam ve Chess960 dışarıda kalır', () => {
  const italian = importGame('1. e4 e5 2. Nf3 Nc6 3. Bc4 a5 4. Ba6', 'PGN', 'white').game;
  markOpenings(italian);
  const neutral = analysis(line(0, 'e2e4'));
  const evals = italian.plies.map(p=>classifyPly(p, neutral, neutral));
  assert.ok(evals.slice(0,5).every(e=>e.cls==='book'));
  assert.match(italian.plies[4].book,/Italian Game/);
  assert.notEqual(evals[6].cls,'book');
  assert.equal(summarize(italian,evals).white.counts.book,3);
  const reordered = importGame('1. Nf3 Nc6 2. e4 e5 3. Bc4', 'PGN','white').game;
  markOpenings(reordered);
  assert.equal(reordered.plies[4].book,italian.plies[4].book);
  italian.chess960=true;
  markOpenings(italian);
  assert.ok(italian.plies.every(p=>!p.book));
});
test('Rakibin verdiği fırsat, sıradan büyük hatadan ayrılır ve siyah yönünde çalışır', () => {
  const black=game.plies[5];
  const advantage=analysis(line(-320,'g7g6'));
  const equal=analysis(line(0,'h5f7'));
  assert.equal(classifyPly(black,advantage,equal).cls,'mistake');
  advantage.check = { uci: black.uci, pairs: Array(3).fill([advantage.lines[0],line(0,black.uci)]) };
  assert.equal(classifyPly(black,advantage,equal).cls,'blunder');
  assert.equal(classifyPly(black,advantage,equal,equal).missed,'reply');
  assert.equal(classifyPly(black,advantage,analysis(line(-305,'h5f7')),equal).cls,'excellent');
  assert.equal(classifyPly(black,analysis(line(-320,black.uci)),equal,equal).cls,'best');
  assert.equal(classifyPly(black,analysis({score:{mate:-2},pv:['g7g6']}),equal).missed,'mate');
});
test('Kısa varyantta alınabilen veziri kaçırmak ayrı bir fırsattır', () => {
  const ply = game.plies[7];
  const before = analysis({ score: { cp: -600 }, pv: ['f6h5', 'g1f3', 'h5f4', 'b1c3'] });
  const result = classifyPly(ply, before, analysis(line(0, 'h5f7')));
  assert.equal(result.missed, 'material');
  assert.equal(result.cls, 'miss');
});
test('Tekrar aralığı başarıyla artar ve yardımla sıfırlanır', () => {
  const a = schedule(undefined, true, 0);
  assert.equal(a.due, 86400000);
  assert.equal(schedule(a, true, 0).due, 3 * a.due);
  assert.equal(schedule(a, false, 0).due, 600000);
});
test('Lichess NDJSON verisini kaynağı ve rengiyle okur', () => {
  const rows = readLichess(JSON.stringify({ id: 'abCDef01', pgn: sample, variant: 'standard' }), 'deniz');
  assert.equal(rows[0].game.id, 'li-abCDef01');
  assert.equal(rows[0].color, 'black');
  assert.throws(() => readLichess('', 'deniz'));
});
test('Başarı sesi rakibe ve zorunlu hamleye verilmez', () => {
  assert.equal(cueFor('forced', true), undefined);
  for (const cls of ['excellent', 'best', 'great', 'brilliant']) {
    assert.equal(cueFor(cls, false), undefined);
    assert.equal(cueFor(cls, true), cls);
    assert.ok(renderCue(cls, 48000).every((v) => Math.abs(v) < 0.16));
  }
});
