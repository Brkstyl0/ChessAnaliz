import { CLASS_INFO, type MoveClass } from '../analysis/review';

const question = 'M9 9a3 3 0 1 1 5 2.24Q12 12.5 12 14M12 17.5v.1';
const glyphs = {
  book: <path strokeWidth="1.65" d="M12 8Q9 6 5 6.5V16Q9 15.5 12 18Q15 15.5 19 16V6.5Q15 6 12 8V18"/>,
  brilliant: <path strokeWidth="1.55" d="M4 10 8 5.5H16L20 10 12 19ZM4 10H20M12 5.5 9 10 12 19 15 10Z"/>,
  great: <path strokeWidth="3" d="M12 6.5V13M12 17.3v.1"/>,
  best: <path fill="white" strokeWidth="1" d="m12 4.2 2.3 4.9 5.4.7-3.95 3.8.95 5.4-4.7-2.6L7.3 19l.95-5.4-3.95-3.8 5.4-.7Z"/>,
  excellent: <path strokeWidth="1.9" d="m4 12 3.7 4L15 8m-4 6.5 1.5 1.5L20 8"/>,
  good: <path d="m6 12 4 4 8-8"/>,
  miss: <path strokeWidth="2" d="M12 5a7 7 0 1 0 7 7M9 9l6 6m-6 0 6-6M16 5h3v3"/>,
  inaccuracy: <><path transform="translate(-3 0)" d={question}/><path d="M16 7v6m0 4.5v.1"/></>,
  mistake: <path d={question}/>,
  blunder: <g strokeWidth="2.1"><path transform="translate(-4 0)" d={question}/><path transform="translate(4 0)" d={question}/></g>,
  forced: <path d="M5.5 12h13M13 6.5l5.5 5.5-5.5 5.5"/>,
};

export function MoveBadge({ cls, size = 19 }: { cls: MoveClass; size?: number | string }) {
  const info = CLASS_INFO[cls];
  return (
    <svg role="img" aria-label={info.label} width={size} height={size} viewBox="0 0 24 24" className="move-badge">
      <circle cx="12" cy="12" r="12" fill={info.color}/>
      <g stroke="white" strokeWidth="2.45" strokeLinecap="round" strokeLinejoin="round" fill="none">
        {glyphs[cls]}
      </g>
    </svg>
  );
}
