import { useEffect, useState } from 'react';
import type { Color } from 'chessops/types';
import { posFromFen } from '../lib/chess';
import { idbGet, idbSet } from '../lib/idb';
import { puzzleKey, studyKey, titleOf, type Bookmark, type Study } from '../analysis/study';
import { CLASS_INFO, type MoveEval } from '../analysis/review';

async function exportPosition(fen: string, orientation: Color, title: string, caption: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 1120;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f6f5f2';
  ctx.fillRect(0, 0, 960, 1120);
  ctx.fillStyle = '#234738';
  ctx.font = 'bold 34px system-ui';
  ctx.fillText(title, 48, 72, 864);
  ctx.font = '28px system-ui';
  ctx.fillText(caption, 48, 1032, 864);
  ctx.font = 'bold 22px system-ui';
  ctx.fillText('ChessAnaliz', 48, 1080);
  const pos = posFromFen(fen);
  const wrap = document.createElement('div');
  wrap.className = 'cg-wrap';
  wrap.hidden = true;
  document.body.append(wrap);
  try {
    const images = new Map<string, HTMLImageElement>();
    for (let i = 0; i < 64; i++) {
      const file = i % 8,
        rank = Math.floor(i / 8);
      const x = 48 + 108 * (orientation === 'white' ? file : 7 - file),
        y = 112 + 108 * (orientation === 'white' ? 7 - rank : rank);
      ctx.fillStyle = (file + rank) % 2 ? '#ecebe4' : '#a9b6a0';
      ctx.fillRect(x, y, 108, 108);
      const p = pos.board.get(i);
      if (!p) continue;
      const cls = p.role + ' ' + p.color;
      let img = images.get(cls);
      if (!img) {
        const el = document.createElement('piece');
        el.className = cls;
        wrap.append(el);
        img = new Image();
        img.src = getComputedStyle(el).backgroundImage.slice(5, -2);
        await img.decode();
        images.set(cls, img);
      }
      ctx.drawImage(img, x + 3, y + 3, 102, 102);
    }
    return canvas.toDataURL('image/png');
  } finally {
    wrap.remove();
  }
}

export function StudyTools({
  study,
  index,
  orientation,
  ev,
}: {
  study: Study;
  index: number;
  orientation: Color;
  ev?: MoveEval;
}) {
  const { game } = study;
  const key = studyKey(study);
  const storage = 'bookmark:' + puzzleKey(key, index);
  const ply = game.plies[index - 1];
  const fen = ply?.fen ?? game.initialFen;
  const title = titleOf(game);
  const caption =
    (ply ? ply.moveNumber + (ply.color === 'white' ? '. ' : '… ') + ply.san : 'Başlangıç') +
    (ev ? ' · ' + CLASS_INFO[ev.cls].label : '') +
    ' · ' +
    (posFromFen(fen).isEnd() ? 'Oyun bitti' : posFromFen(fen).turn === 'white' ? 'Beyaz oynar' : 'Siyah oynar');
  const [data, setData] = useState<Bookmark>();
  const [status, setStatus] = useState('');
  const [image, setImage] = useState('');
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open)
      void idbGet<Bookmark>(storage).then((b) =>
        setData(b ?? { key, index, title: title + ' · ' + caption, text: '', favorite: false, opening: '' }),
      );
  }, [open, storage]);
  async function save(b: Bookmark) {
    setData(b);
    const ok = await idbSet(storage, b.text.trim() || b.favorite || b.opening ? b : undefined);
    setStatus(ok ? 'Kaydedildi' : 'Kaydedilemedi');
  }
  return (
    <details className="study-tools" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Not, favori ve paylaşım</summary>
      {data && (
        <>
          <textarea
            aria-label="Konum notu"
            placeholder="Bu konumda ne öğrendin?"
            value={data.text}
            onChange={(e) => save({ ...data, text: e.target.value })}
          />
          <div className="quick">
            <button
              className="chip"
              aria-pressed={data.favorite}
              onClick={() => save({ ...data, favorite: !data.favorite })}
            >
              {data.favorite ? '★ Favoride' : '☆ Favoriye ekle'}
            </button>
            {index > 0 && index <= 30 && (
              <button
                className="chip"
                aria-pressed={!!data.opening}
                onClick={() =>
                  save({
                    ...data,
                    opening: data.opening
                      ? ''
                      : game.plies
                          .slice(0, index)
                          .map((p) => p.san)
                          .join(' '),
                  })
                }
              >
                {data.opening ? 'Repertuvardan çıkar' : 'Diziyi repertuvara ekle'}
              </button>
            )}
            <button
              className="chip"
              onClick={() =>
                exportPosition(fen, orientation, title, caption)
                  .then(setImage)
                  .catch(() => setStatus('Görsel hazırlanamadı'))
              }
            >
              Görsel oluştur
            </button>
            <button
              className="chip"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(fen);
                  setStatus('FEN kopyalandı');
                } catch {
                  setStatus(fen);
                }
              }}
            >
              FEN kopyala
            </button>
          </div>
          {image && (
            <a className="library-link" href={image} download="ChessAnaliz.png">
              <img width="100%" src={image} alt="Konum önizlemesi" />
              PNG indir ↓
            </a>
          )}
          <small role="status">{status}</small>
        </>
      )}
    </details>
  );
}
