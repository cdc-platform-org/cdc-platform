/**
 * Exam violation evidence (browser side) - takes one camera picture at the moment a violation is reported and uploads it.
 * Exports: useEvidenceCapture.
 *
 * Source: the camera stream the exam page already holds (no new permission). The frame is copied from the <video> onto a
 * canvas synchronously, i.e. at the instant of the violation, then shrunk to a small JPEG and sent in the background. It is
 * best effort in every step: no camera frame yet, a refused budget, a failed upload - none of it can break the exam or change
 * the violation counting, which is a separate request. Only runs when the page switched it on (the server says the feature is
 * on AND the student ticked the notice); the server enforces consent and its own limits again.
 * (A screen capture would need a screen-share prompt and could show private windows; this version deliberately does not ask.)
 */
import { MutableRefObject, useCallback, useRef } from 'react';
import type { ProctoringEventType } from '../../../services/examProctoringService';
import { uploadEvidenceFrame } from '../../../services/examEvidenceService';
import { EvidenceReason, FRAME_JPEG_QUALITY, FRAME_MAX_EDGE, createFrameBudget, fitWithin } from './evidenceCore';

interface Options {
  /** Feature on for this attempt (server flag AND the student's consent). */
  enabled: boolean;
  /** The attempt token; null before the exam starts. */
  tokenRef: MutableRefObject<string | null>;
  /** The element showing the live camera stream. */
  getVideo: () => HTMLVideoElement | null;
}

export interface EvidenceDetail {
  reason?: EvidenceReason;
  confidence?: number;
}

export function useEvidenceCapture({ enabled, tokenRef, getVideo }: Options) {
  const budget = useRef(createFrameBudget());
  const canvas = useRef<HTMLCanvasElement | null>(null);

  return useCallback(
    (type: ProctoringEventType, detail: EvidenceDetail = {}) => {
      if (!enabled) return;
      const token = tokenRef.current;
      const video = getVideo();
      // readyState 2 = a current frame exists; a stopped or still-starting camera has none.
      if (!token || !video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
      if (!budget.current.tryTake(type, Date.now())) return;

      const size = fitWithin(video.videoWidth, video.videoHeight, FRAME_MAX_EDGE);
      if (!canvas.current) canvas.current = document.createElement('canvas');
      const target = canvas.current;
      target.width = size.width;
      target.height = size.height;
      const ctx = target.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, size.width, size.height);
      const detectedAt = new Date().toISOString();
      target.toBlob(
        (blob) => {
          if (!blob) return;
          uploadEvidenceFrame(token, { type, frame: blob, reason: detail.reason, confidence: detail.confidence, detectedAt }).catch(() => {
            /* best effort: a lost picture never affects the exam */
          });
        },
        'image/jpeg',
        FRAME_JPEG_QUALITY
      );
    },
    [enabled, tokenRef, getVideo]
  );
}
