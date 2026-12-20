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
  scores,
  labels,
  marks,
  cur,
  onSelect,
}: {
  wins: (number | undefined)[];
  scores?: (Score | undefined)[];
  labels?: string[];
  marks: { i: number; cls: MoveClass }[];
  cur: number;
  onSelect: (i: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const dragging = useRef(false);

  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current!);
    return () => ro.disconnect();
  }, []);

  const h = 64;
  const n = wins.length;
  const x = (i: number) => (n <= 1 ? 0 : (i * w) / (n - 1));
  const y = (p: number) => h - (p / 100) * h;
  const idxFromClientX = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    if (r.width <= 0 || n <= 1) return 0;
    return Math.max(0, Math.min(n - 1, Math.round(((clientX - r.left) / r.width) * (n - 1))));
  };

  let last = -1;
  for (let i = 0; i < n; i++) if (wins[i] !== undefined) last = i;
  let area = '';
  if (last >= 0) {
    area = `M0,${h}`;
    for (let i = 0; i <= last; i++) area += ` L${x(i).toFixed(1)},${y(wins[i] ?? 50).toFixed(1)}`;
    area += ` L${x(last).toFixed(1)},${h} Z`;
  }

  const hoverScore = hoverIdx !== null && scores ? formatScore(scores[hoverIdx]) : '';
  const hoverLabel = hoverIdx !== null && labels ? labels[hoverIdx] : hoverIdx === 0 ? 'Başlangıç' : '';
  const hoverMark = hoverIdx !== null ? marks.find((m) => m.i === hoverIdx) : undefined;
  const hoverX = hoverIdx !== null ? x(hoverIdx) : 0;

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
      onPointerDown={(e) => {
        dragging.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        const idx = idxFromClientX(e.clientX);
        setHoverIdx(idx);
        onSelect(idx);
      }}
      onPointerMove={(e) => {
        const idx = idxFromClientX(e.clientX);
        setHoverIdx(idx);
        if (dragging.current) onSelect(idx);
      }}
      onPointerUp={() => {
        dragging.current = false;
      }}
      onPointerLeave={() => {
        dragging.current = false;
        setHoverIdx(null);
      }}
    >
      <svg width={w} height={h}>
        <rect width={w} height={h} className="graph-bg" />
        {area && <path d={area} className="graph-area" />}
        <line x1={0} x2={w} y1={h / 2} y2={h / 2} className="graph-mid" />
        {hoverIdx !== null && <line x1={hoverX} x2={hoverX} y1={0} y2={h} className="graph-hover" />}
        <line x1={x(cur)} x2={x(cur)} y1={0} y2={h} className="graph-cur" />
        {marks.map((m) =>
          wins[m.i] !== undefined ? (
            <circle key={m.i} cx={x(m.i)} cy={y(wins[m.i]!)} r={3.5} fill={CLASS_INFO[m.cls].color} />
          ) : null,
        )}
      </svg>
      {hoverIdx !== null && (hoverLabel || hoverScore) && (
        <div
          className="graph-tip"
          style={{
            left: Math.max(8, Math.min(w - 130, hoverX - 50)),
          }}
        >
          {hoverMark && (
            <span className="mv-badge" style={{ background: CLASS_INFO[hoverMark.cls].color }}>
              {CLASS_INFO[hoverMark.cls].symbol}
            </span>
          )}
          <span>{hoverLabel}</span>
          {hoverScore && <strong>{hoverScore}</strong>}
        </div>
      )}
    </div>
  );
}
