import type { LineStep } from '../lib/chess';
import { figurine } from '../lib/chess';

/** Zincirleme hamle gösterimi: numaralı hamle çipleri, tıklanınca tahtada önizleme. */
export function ChainView({
  steps,
  activeIdx,
  tone,
  onPick,
  onHover,
  max = 10,
}: {
  steps: LineStep[];
  activeIdx?: number; // 1..n
  tone: 'good' | 'bad' | 'neutral';
  onPick: (idx: number) => void;
  onHover?: (idx: number | null) => void;
  max?: number;
}) {
  return (
    <div className={`chain ${tone}`} onMouseLeave={onHover ? () => onHover(null) : undefined}>
      {steps.slice(0, max).map((s, i) => (
        <button
          key={i}
          className={`chain-step ${activeIdx === i + 1 ? 'on' : ''}`}
          onClick={() => onPick(i + 1)}
          onMouseEnter={onHover ? () => onHover(i) : undefined}
        >
          {(s.color === 'white' || i === 0) && (
            <span className="chain-num">{s.color === 'white' ? `${s.moveNumber}.` : `${s.moveNumber}…`}</span>
          )}
          {figurine(s.san)}
        </button>
      ))}
    </div>
  );
}
