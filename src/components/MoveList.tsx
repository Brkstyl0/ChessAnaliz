import { MoveBadge } from './MoveBadge';
import { useEffect, useRef } from 'react';
import { CLASS_INFO, type MoveEval } from '../analysis/review';
import type { Ply } from '../lib/game';
import { figurine } from '../lib/chess';

export function MoveList({
  plies,
  evals,
  cur,
  whiteName,
  blackName,
  onSelect,
}: {
  plies: Ply[];
  evals: (MoveEval | undefined)[];
  cur: number;
  whiteName?: string;
  blackName?: string;
  onSelect: (i: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current?.querySelector('.mv.active') as HTMLElement | null;
    if (el && box.current) {
      const b = box.current;
      const top = el.offsetTop - b.clientHeight / 2 + el.clientHeight / 2;
      b.scrollTo({ top, behavior: 'smooth' });
    }
  }, [cur]);

  const rows: { n: number; w?: Ply; b?: Ply }[] = [];
  for (const p of plies) {
    if (p.color === 'white' || !rows.length) rows.push({ n: p.moveNumber, w: p.color === 'white' ? p : undefined, b: undefined });
    if (p.color === 'black') rows[rows.length - 1].b = p;
  }

  const cell = (p?: Ply) => {
    if (!p) return <span className="mv empty">{''}</span>;
    const e = evals[p.index - 1];
    const info = e ? CLASS_INFO[e.cls] : undefined;
    return (
      <button
        className={`mv ${cur === p.index ? 'active' : ''}`}
        aria-current={cur === p.index ? 'true' : undefined}
        aria-label={info ? `${p.san} · ${info.label}` : p.san}
        onClick={() => onSelect(p.index)}
        title={e?.cls === 'book' ? `Kitap hamlesi · ${p.book}` :
          info ? `${info.label}${e && e.drop >= 1 ? ` (↓%${Math.round(e.drop)})` : ''}` : undefined}
      >
        <span className="mv-san">{figurine(p.san)}</span>
        {e && (
          <MoveBadge cls={e.cls}/>
        )}
      </button>
    );
  };

  return (
    <div className="movelist" ref={box}>
      {(whiteName || blackName) && (
        <div className="movelist-head">
          <span />
          <span className="ml-player" title={whiteName}>
            <span className="side-dot w" />
            <span className="ml-name">{whiteName}</span>
          </span>
          <span className="ml-player" title={blackName}>
            <span className="side-dot b" />
            <span className="ml-name">{blackName}</span>
          </span>
        </div>
      )}
      {rows.map((r) => (
        <div className="mrow" key={r.n}>
          <span className="mnum">{r.n}.</span>
          {r.w ? cell(r.w) : <span className="mv empty">…</span>}
          {cell(r.b)}
        </div>
      ))}
    </div>
  );
}
