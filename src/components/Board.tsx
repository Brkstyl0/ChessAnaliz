import { MoveBadge } from './MoveBadge';
import type { MoveClass } from '../analysis/review';
import { useEffect, useMemo, useRef } from 'react';
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import type { Color } from 'chessops/types';

export interface BoardProps {
  fen: string;
  orientation: Color;
  turnColor: Color;
  lastMove?: Key[];
  lastMoveColor?: string;
  moveClass?: MoveClass;
  pulseKey?: string;
  pulseColor?: string;
  check: boolean;
  dests: Map<Key, Key[]>;
  shapes: DrawShape[];
  onMove: (orig: Key, dest: Key) => void;
}

const BRUSH_COLORS: Record<string, string> = {
  green: '#2f8a4e',
  red: '#c8453a',
  blue: '#2f6fbf',
  yellow: '#d9a21b',
};

const brushes = {
  green: { key: 'g', color: BRUSH_COLORS.green, opacity: 0.85, lineWidth: 10 },
  red: { key: 'r', color: BRUSH_COLORS.red, opacity: 0.85, lineWidth: 10 },
  blue: { key: 'b', color: BRUSH_COLORS.blue, opacity: 0.8, lineWidth: 10 },
  yellow: { key: 'y', color: BRUSH_COLORS.yellow, opacity: 0.85, lineWidth: 10 },
};

function isKnightArrow(s: DrawShape): s is DrawShape & { dest: Key; brush: string } {
  if (!s.dest || !s.brush) return false;
  const df = Math.abs(s.orig.charCodeAt(0) - s.dest.charCodeAt(0));
  const dr = Math.abs(s.orig.charCodeAt(1) - s.dest.charCodeAt(1));
  return (df === 1 && dr === 2) || (df === 2 && dr === 1);
}

function keyCenter(key: Key, orientation: Color): [number, number] {
  const f = key.charCodeAt(0) - 97; // 0..7 (a..h)
  const r = Number(key[1]) - 1; // 0..7 (1..8)
  const col = orientation === 'white' ? f : 7 - f;
  const row = orientation === 'white' ? 7 - r : r;
  return [col * 100 + 50, row * 100 + 50];
}

function KnightArrowSvg({ shape, orientation }: { shape: DrawShape & { dest: Key; brush: string }; orientation: Color }) {
  const [x1, y1] = keyCenter(shape.orig, orientation);
  const [x2, y2] = keyCenter(shape.dest, orientation);
  const dx = x2 - x1;
  const dy = y2 - y1;
  const color = BRUSH_COLORS[shape.brush] ?? BRUSH_COLORS.blue;

  // Önce uzun eksende 2 kare, sonra yuvarlatılmış köşeyle kısa eksende 1 kare (L biçimi)
  const horizFirst = Math.abs(dx) > Math.abs(dy);
  const cx = horizFirst ? x2 : x1;
  const cy = horizFirst ? y1 : y2;

  const s1x = Math.sign(cx - x1);
  const s1y = Math.sign(cy - y1);
  const s2x = Math.sign(x2 - cx);
  const s2y = Math.sign(y2 - cy);

  // Ok başı karenin merkezine tam oturacak şekilde çizgiyi biraz erken bitir
  const tipX = x2 - s2x * 14;
  const tipY = y2 - s2y * 14;
  const shaftEndX = x2 - s2x * 34;
  const shaftEndY = y2 - s2y * 34;
  const r = 18; // yumuşak köşe yarıçapı

  const d = `M ${x1 + s1x * 16} ${y1 + s1y * 16} L ${cx - s1x * r} ${cy - s1y * r} Q ${cx} ${cy} ${cx + s2x * r} ${cy + s2y * r} L ${shaftEndX} ${shaftEndY}`;

  // Üçgen ok başı (yön: s2x, s2y)
  const headLen = 24;
  const headHalfW = 16;
  const baseX = tipX - s2x * headLen;
  const baseY = tipY - s2y * headLen;
  const perpX = -s2y;
  const perpY = s2x;
  const pts = `${tipX},${tipY} ${baseX + perpX * headHalfW},${baseY + perpY * headHalfW} ${baseX - perpX * headHalfW},${baseY - perpY * headHalfW}`;

  return (
    <g opacity="0.86">
      <path d={d} fill="none" stroke={color} strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" />
      <polygon points={pts} fill={color} />
      {shape.label?.text && (
        <g transform={`translate(${cx}, ${cy})`}>
          <circle r="15" fill={color} stroke="#ffffff" strokeWidth="3" />
          <text y="5.5" textAnchor="middle" fontSize="16" fontWeight="700" fill="#ffffff" fontFamily="system-ui,sans-serif">
            {shape.label.text}
          </text>
        </g>
      )}
    </g>
  );
}

export function Board(p: BoardProps) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const onMove = useRef(p.onMove);
  onMove.current = p.onMove;

  const { regularShapes, knightArrows } = useMemo(() => {
    const regular: DrawShape[] = [];
    const knights: (DrawShape & { dest: Key; brush: string })[] = [];
    for (const s of p.shapes) {
      if (isKnightArrow(s)) knights.push(s);
      else regular.push(s);
    }
    return { regularShapes: regular, knightArrows: knights };
  }, [p.shapes]);

  useEffect(() => {
    const cg = Chessground(el.current!, {
      coordinates: true,
      animation: { enabled: !matchMedia('(prefers-reduced-motion: reduce)').matches, duration: 180 },
      highlight: { lastMove: true, check: true },
      premovable: { enabled: false },
      movable: { free: false, showDests: true, events: { after: (o, d) => onMove.current(o, d) } },
      drawable: { enabled: true, visible: true, brushes },
    });
    api.current = cg;
    const ro = new ResizeObserver(() => cg.redrawAll());
    ro.observe(el.current!);
    return () => {
      ro.disconnect();
      cg.destroy();
      api.current = null;
    };
  }, []);

  useEffect(() => {
    api.current?.set({
      fen: p.fen,
      orientation: p.orientation,
      turnColor: p.turnColor,
      lastMove: p.lastMove,
      check: p.check ? p.turnColor : false,
      movable: { color: p.dests.size ? p.turnColor : undefined, dests: p.dests },
    });
    api.current?.setAutoShapes(regularShapes);
  });

  const target = p.lastMove?.[1];
  const center = target && keyCenter(target, p.orientation);
  return (
    <div
      className={`board-stage ${p.lastMoveColor ? 'has-cls-tint' : ''}`}
      style={
        p.lastMoveColor
          ? ({ '--last-move-tint': p.lastMoveColor } as React.CSSProperties)
          : undefined
      }
    >
      <div ref={el} className="board" />
      {center && p.moveClass && (
        <span key={`badge-${p.pulseKey}`} className="board-badge" data-cue={p.pulseKey && p.moveClass} style={{
          left: Math.min(97, center[0] / 8 + 5) + '%',
          top: Math.max(3, center[1] / 8 - 5) + '%',
        }}>
          <MoveBadge cls={p.moveClass} size="100%"/>
        </span>
      )}
      {center && p.pulseKey && p.pulseColor && (
        <div
          key={p.pulseKey}
          className="board-pulse"
          style={{ '--pulse-color': p.pulseColor, left: center[0] / 8 + '%', top: center[1] / 8 + '%' } as React.CSSProperties}
          aria-hidden="true"
        />
      )}
      {knightArrows.length > 0 && (
        <svg className="board-overlay" viewBox="0 0 800 800" aria-hidden="true">
          {knightArrows.map((s, i) => (
            <KnightArrowSvg key={`${s.orig}-${s.dest}-${s.brush}-${i}`} shape={s} orientation={p.orientation} />
          ))}
        </svg>
      )}
    </div>
  );
}
