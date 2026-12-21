import { useEffect, useState } from 'react';
import type { LoadedGame } from '../lib/game';
import { idbGet, idbSet } from '../lib/idb';
import { DEPTHS, useSettings, type DepthLevel } from '../lib/settings';
import { reviewKey } from './study';
import { getReviewPool } from '../engine/engine';
import { reviewGame, type PosAnalysis } from './review';

export function useReview(game: LoadedGame) {
  const N = game.plies.length;
  const settings = useSettings();
  const [complete, setComplete] = useState<DepthLevel>();
  const [analyses, setAnalyses] = useState<(PosAnalysis | undefined)[]>(() => Array(N + 1).fill(undefined));
  const [reviewing, setReviewing] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  // ---------- Oyun incelemesi (tüm pozisyonlar) ----------
  useEffect(() => {
    let cancelled = false;
    let frame = 0;
    setComplete(undefined);
    const key = reviewKey(game.id, settings.depth);
    (async () => {
      const cached = await idbGet<PosAnalysis[]>(key);
      if (cancelled) return;
      if (cached && cached.length === N + 1 && cached.every(Boolean)) {
        setReviewing(false);
        setReviewError(null);
        setAnalyses(cached);
        setComplete(settings.depth);
        return;
      }
      setAnalyses(Array(N + 1).fill(undefined));
      setReviewError(null);
      setReviewing(true);
      const acc: (PosAnalysis | undefined)[] = Array(N + 1).fill(undefined);
      await reviewGame(
        getReviewPool(),
        game,
        DEPTHS[settings.depth],
        (i, pa) => {
          acc[i] = pa;
          if (!cancelled && !frame) frame = requestAnimationFrame(() => {
            frame = 0;
            if (!cancelled) setAnalyses([...acc]);
          });
        },
        () => cancelled,
      );
      if (cancelled) return;
      cancelAnimationFrame(frame);
      setAnalyses([...acc]);
      setReviewing(false);
      if (!acc.every(Boolean)) throw new Error('Missing analysis');
      if (!(await idbSet(key, acc))) setReviewError('Analiz kaydedilemedi.');
      else if (!cancelled) setComplete(settings.depth);
    })().catch((e) => {
      console.error(e);
      if (!cancelled) {
        setReviewing(false);
        setReviewError('Motor analizi sırasında bir hata oluştu. Sayfayı yenileyerek tekrar deneyebilirsiniz.');
      }
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      getReviewPool().stopAll();
    };
  }, [game, N, settings.depth]);

  return { analyses, reviewing, reviewError, complete: complete === settings.depth && !reviewing };
}
