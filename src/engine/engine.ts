// Stockfish WASM Web Worker sarmalayıcı + paralel maç analizi havuzu + canlı analiz motoru.
export interface RawLine {
  multipv: number;
  depth: number;
  cp?: number; // hamle sırası olan tarafın bakış açısından
  mate?: number;
  pv: string[];
}

export interface AnalyzeOpts {
  depth: number;
  movetime?: number;
  nodes?: number;
  multipv: number;
  chess960: boolean;
  searchMoves?: string[];
  onUpdate?: (lines: RawLine[]) => void;
  /** Sıradaki istek başlamadan önce eskidiyse atlanır. */
  isStale?: () => boolean;
}

export const multiThreaded = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated;

/** FEN'in pozisyon kimliği (yarım/tam hamle sayaçları hariç — tekrar eden pozisyonlar için cache anahtarı). */
export const fenKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

function parseInfo(line: string): RawLine | null {
  const t = line.split(' ');
  let depth = 0;
  let multipv = 1;
  let cp: number | undefined;
  let mate: number | undefined;
  for (let i = 1; i < t.length; i++) {
    switch (t[i]) {
      case 'depth':
        depth = +t[++i];
        break;
      case 'multipv':
        multipv = +t[++i];
        break;
      case 'score': {
        const kind = t[++i];
        const v = +t[++i];
        if (kind === 'cp') cp = v;
        else if (kind === 'mate') mate = v;
        if (t[i + 1] === 'lowerbound' || t[i + 1] === 'upperbound') return null;
        break;
      }
      case 'pv': {
        const pv = t.slice(i + 1).filter(Boolean);
        return pv.length && (cp !== undefined || mate !== undefined) ? { depth, multipv, cp, mate, pv } : null;
      }
    }
  }
  return null;
}

export class Engine {
  private worker: Worker;
  private handlers = new Set<(line: string) => void>();
  private queue: Promise<unknown> = Promise.resolve();
  private ready: Promise<void>;
  private busy = false;
  private opt960: boolean | null = null;
  private optMultiPv: number | null = null;

  constructor(threads: number, hashMb = 64, forceSingle = false) {
    const useMulti = multiThreaded && !forceSingle && threads > 1;
    const file = useMulti ? 'stockfish-19-lite.js' : 'stockfish-19-lite-single.js';
    this.worker = new Worker(new URL(`engine/${file}`, document.baseURI).href);
    this.worker.onmessage = (e: MessageEvent) => {
      for (const l of String(e.data).split('\n')) {
        if (l) for (const h of [...this.handlers]) h(l);
      }
    };
    this.ready = this.init(useMulti ? threads : 1, hashMb, useMulti);
  }

  private send(cmd: string) {
    this.worker.postMessage(cmd);
  }

  private waitFor(pred: (l: string) => boolean): Promise<string> {
    return new Promise((resolve) => {
      const h = (l: string) => {
        if (pred(l)) {
          this.handlers.delete(h);
          resolve(l);
        }
      };
      this.handlers.add(h);
    });
  }

  private async init(threads: number, hashMb: number, useMulti: boolean) {
    const ok = this.waitFor((l) => l === 'uciok');
    this.send('uci');
    await ok;
    if (useMulti) this.send(`setoption name Threads value ${threads}`);
    this.send(`setoption name Hash value ${hashMb}`);
    await this.isReady();
  }

  private async isReady() {
    const p = this.waitFor((l) => l === 'readyok');
    this.send('isready');
    await p;
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.queue.then(() => this.ready).then(fn);
    this.queue = p.catch(() => undefined);
    return p;
  }

  newGame() {
    return this.enqueue(async () => {
      this.send('ucinewgame');
      await this.isReady();
    });
  }

  /** Çalışan aramayı hemen durdurur (sonuç yine döner). */
  stop() {
    if (this.busy) this.send('stop');
  }

  analyze(fen: string, o: AnalyzeOpts): Promise<RawLine[]> {
    return this.enqueue(async () => {
      if (o.isStale?.()) return [];
      let changed = false;
      if (this.opt960 !== o.chess960) {
        this.send(`setoption name UCI_Chess960 value ${o.chess960}`);
        this.opt960 = o.chess960;
        changed = true;
      }
      if (this.optMultiPv !== o.multipv) {
        this.send(`setoption name MultiPV value ${o.multipv}`);
        this.optMultiPv = o.multipv;
        changed = true;
      }
      // Her maç konumu aynı boş hash ve arama geçmişiyle başlar.
      if (o.nodes) this.send('ucinewgame');
      if (changed || o.nodes) await this.isReady();
      if (o.isStale?.()) return [];

      let complete: RawLine[] = [];
      let current: RawLine[] = [];
      const onInfo = (l: string) => {
        if (!l.startsWith('info ') || !l.includes(' pv ')) return;
        const r = parseInfo(l);
        if (!r) return;
        if (r.multipv === 1) current = [r];
        else if (current[0]?.depth === r.depth && r.multipv === current.length + 1 &&
                 !current.some(line => line.pv[0] === r.pv[0])) current.push(r);
        else return;
        if (current.length === o.multipv) {
          complete = current.slice();
          if (r.depth >= 6) o.onUpdate?.(complete);
        }
      };
      this.handlers.add(onInfo);
      const done = this.waitFor((l) => l.startsWith('bestmove'));
      this.busy = true;
      this.send(`position fen ${fen}`);
      const budget = o.nodes ? ` nodes ${o.nodes}` : o.movetime ? ` movetime ${o.movetime}` : '';
      this.send(`go depth ${o.depth}${budget}${o.searchMoves?.length ? ` searchmoves ${o.searchMoves.join(' ')}` : ''}`);
      await done;
      this.busy = false;
      this.handlers.delete(onInfo);
      return complete.length ? complete : current;
    });
  }
}

/**
 * Paralel maç analizi havuzu: N adet bağımsız tek çekirdekli WASM worker'ı paralel çalıştırır.
 * SharedArrayBuffer senkronizasyon yükü olmadan neredeyse doğrusal hızlanma sağlar.
 */
export class EnginePool {
  private workers: Engine[];

  constructor(size: number) {
    this.workers = Array.from({ length: size }, () => new Engine(1, 32, true));
  }

  get size() {
    return this.workers.length;
  }

  async newGame() {
    await Promise.all(this.workers.map((w) => w.newGame()));
  }

  stopAll() {
    for (const w of this.workers) w.stop();
  }

  /** Verilen görev listesini tüm worker'lara paralel dağıtır. */
  async runAll<T>(items: T[], fn: (engine: Engine, item: T) => Promise<void>, isCancelled: () => boolean) {
    let cursor = 0;
    const workerLoop = async (engine: Engine) => {
      while (!isCancelled()) {
        const idx = cursor++;
        if (idx >= items.length) return;
        await fn(engine, items[idx]);
      }
    };
    await Promise.all(this.workers.map(workerLoop));
  }
}

const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
const smallDevice = cores <= 4 || (typeof navigator !== 'undefined' &&
  ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4);
const poolSize = smallDevice ? 1 : Math.min(4, Math.floor(cores / 2));
const liveThreads = smallDevice ? 1 : Math.min(4, cores - poolSize - 1);

let reviewPool: EnginePool | null = null;
let liveEngine: Engine | null = null;

/** Tüm oyunu paralel inceleyen motor havuzu. */
export const getReviewPool = () => (reviewPool ??= new EnginePool(poolSize));
/** Kullanıcının gezdiği/denediği pozisyonları canlı analiz eden hızlı motor. */
export const getLiveEngine = () => (liveEngine ??= new Engine(liveThreads, smallDevice ? 32 : 96, false));
