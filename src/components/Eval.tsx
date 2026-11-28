import { useLayoutEffect, useRef, useState } from 'react';
import type { Color } from 'chessops/types';
import { CLASS_INFO, formatScore, type MoveClass, type Score } from '../analysis/review';

export function EvalBar({ win, score, orientation }: { win: number; score?: Score; orientation: Color }) {
  const whiteBottom = orientation === 'white';
  const label = formatScore(score);
  return (
    <div className={`evalbar ${whiteBottom ? '' : 'flip'}`} title={label} aria-label={label ? `Değerlendirme: ${label}` : 'Değerlendirme çubuğu'}>
      <div className="evalbar-white" style={{ height: `${win}%` }} />
      {label && <span className={`evalbar-label ${win >= 50 === whiteBottom ? 'bottom' : 'top'}`}>{label.replace('+', '')}</span>}
    </div>
  );
}

export function EvalGraph({
  wins,
  marks,
  cur,
  onSelect,
}: {
  wins: (number | undefined)[];
  marks: { i: number; cls: MoveClass }[];
  cur: number;
  onSelect: (i: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current!);
    return () => ro.disconnect();
  }, []);

  const h = 44;
  const n = wins.length;
  const x = (i: number) => (n <= 1 ? 0 : (i * w) / (n - 1));
  const y = (p: number) => h - (p / 100) * h;
  let last = -1;
  for (let i = 0; i < n; i++) if (wins[i] !== undefined) last = i;
  let area = '';
  if (last >= 0) {
    area = `M0,${h}`;
    for (let i = 0; i <= last; i++) area += ` L${x(i).toFixed(1)},${y(wins[i] ?? 50).toFixed(1)}`;
    area += ` L${x(last).toFixed(1)},${h} Z`;
  }

  return (
    <div
      className="graph"
      ref={ref}
      role="slider"
      tabIndex={0}
      aria-label="Maç performans grafiği"
      aria-valuemin={0}
      aria-valuemax={Math.max(0, n - 1)}
      aria-valuenow={cur}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') onSelect(Math.max(0, cur - 1));
        else if (e.key === 'ArrowRight') onSelect(Math.min(n - 1, cur + 1));
        else if (e.key === 'Home') onSelect(0);
        else if (e.key === 'End') onSelect(n - 1);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
      onClick={(e) => {
        const r = ref.current!.getBoundingClientRect();
        onSelect(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1)))));
      }}
    >
      <svg width={w} height={h}>
        <rect width={w} height={h} className="graph-bg" />
        {area && <path d={area} className="graph-area" />}
        <line x1={0} x2={w} y1={h / 2} y2={h / 2} className="graph-mid" />
        <line x1={x(cur)} x2={x(cur)} y1={0} y2={h} className="graph-cur" />
        {marks.map((m) =>
          wins[m.i] !== undefined ? (
            <circle key={m.i} cx={x(m.i)} cy={y(wins[m.i]!)} r={3.5} fill={CLASS_INFO[m.cls].color} />
          ) : null,
        )}
      </svg>
    </div>
  );
}
