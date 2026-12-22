// The quiz flow of an interactive video as a pure state machine (no React, no DOM), so the rules can be tested on their own:
//  - the player reports "reached checkpoint i" while playing -> the question is asked;
//  - a correct answer is praised, a wrong one is explained and goes into the session review queue; either way playback resumes;
//  - when the video ends, every checkpoint missed on the way is asked again, round after round, until all are answered correctly;
//  - then a completion summary. Used by InteractiveVideoPlayer.tsx; the modal is AiaCheckpointModal.tsx.

export interface VideoCheckpoint {
  timestampSec: number;
  question: string;
  options: string[];
  correctIndex: number;
  praiseText: string;
  explanationText: string;
}

export type FlowPhase = 'playing' | 'asking' | 'feedback' | 'reviewAsking' | 'reviewFeedback' | 'summary';

export interface FlowState {
  phase: FlowPhase;
  /** Checkpoints (index into the sorted list) already asked in the normal pass. */
  asked: number[];
  /** The checkpoint on screen, if any. */
  active: number | null;
  selected: number | null;
  correct: boolean | null;
  firstTryCorrect: number;
  /** Session review queue: checkpoints answered wrongly in the normal pass, in the order they were missed. */
  missed: number[];
  /** Current review round (0 = none yet), its questions, the position in it and which were wrong again. */
  reviewRound: number;
  reviewList: number[];
  reviewPos: number;
  stillMissed: number[];
}

export type FlowAction =
  | { type: 'reach'; index: number }
  | { type: 'answer'; option: number }
  | { type: 'continue' }
  | { type: 'ended' }
  | { type: 'restart' }
  /** The same lesson in another language, at the same second: `list` is that video's (sorted) checkpoints. */
  | { type: 'switch'; list: VideoCheckpoint[]; time: number };

export const initialFlow: FlowState = {
  phase: 'playing', asked: [], active: null, selected: null, correct: null,
  firstTryCorrect: 0, missed: [], reviewRound: 0, reviewList: [], reviewPos: 0, stillMissed: [],
};

const startReview = (s: FlowState, list: number[], round: number): FlowState => ({
  ...s, phase: 'reviewAsking', active: list[0], selected: null, correct: null, reviewRound: round, reviewList: list, reviewPos: 0, stillMissed: [],
});

const SLACK_SEC = 0.12;

/** The first checkpoint not asked yet whose time is at or before `time` (seconds), or -1. `list` must be sorted by time. */
export function dueCheckpoint(list: VideoCheckpoint[], asked: number[], time: number, slack = SLACK_SEC): number {
  return list.findIndex((c, i) => !asked.includes(i) && c.timestampSec <= time + slack);
}

/** The first checkpoint not asked yet, or -1: a seek may never go past its time. */
export const nextUnasked = (list: VideoCheckpoint[], asked: number[]) => list.findIndex((_, i) => !asked.includes(i));

/**
 * Quiz state after a language switch. Every language of a lesson is drafted on its own, so its questions differ in number and time: those
 * before the current second count as passed (the learner is not thrown back to them), and the n-th question stands for the n-th one.
 * A passed question with no answered counterpart goes to the review round, so a switch never skips one. After the end it starts over.
 */
function switched(s: FlowState, list: VideoCheckpoint[], time: number): FlowState {
  if (s.phase !== 'playing' && s.phase !== 'asking' && s.phase !== 'feedback') return initialFlow;
  const passed = list.flatMap((c, i) => (c.timestampSec <= time + SLACK_SEC ? [i] : []));
  // A question was on screen: its counterpart is asked right away, in the new language.
  const open = s.phase === 'asking' && passed.length > s.asked.length ? passed[passed.length - 1] : null;
  const asked = passed.filter((i) => i !== open);
  const missed = asked.filter((i) => s.missed.includes(i) || i >= s.asked.length);
  return { ...initialFlow, ...(open === null ? {} : { phase: 'asking', active: open }), asked, missed, firstTryCorrect: asked.length - missed.length };
}

export function flowReducer(list: VideoCheckpoint[]) {
  return (s: FlowState, a: FlowAction): FlowState => {
    switch (a.type) {
      case 'reach':
        if (s.phase !== 'playing' || s.asked.includes(a.index) || !list[a.index]) return s;
        return { ...s, phase: 'asking', active: a.index, selected: null, correct: null };
      case 'answer': {
        if ((s.phase !== 'asking' && s.phase !== 'reviewAsking') || s.active === null) return s;
        const right = a.option === list[s.active].correctIndex;
        if (s.phase === 'asking') {
          return {
            ...s, phase: 'feedback', selected: a.option, correct: right, asked: [...s.asked, s.active],
            firstTryCorrect: s.firstTryCorrect + (right ? 1 : 0), missed: right ? s.missed : [...s.missed, s.active],
          };
        }
        return { ...s, phase: 'reviewFeedback', selected: a.option, correct: right, stillMissed: right ? s.stillMissed : [...s.stillMissed, s.active] };
      }
      case 'continue': {
        if (s.phase === 'feedback') return { ...s, phase: 'playing', active: null, selected: null, correct: null };
        if (s.phase !== 'reviewFeedback') return s;
        const pos = s.reviewPos + 1;
        if (pos < s.reviewList.length) return { ...s, phase: 'reviewAsking', active: s.reviewList[pos], reviewPos: pos, selected: null, correct: null };
        if (s.stillMissed.length) return startReview(s, s.stillMissed, s.reviewRound + 1);
        return { ...s, phase: 'summary', active: null, selected: null, correct: null };
      }
      case 'ended': {
        if (s.phase !== 'playing') return s;
        const open = nextUnasked(list, s.asked);
        if (open >= 0) return { ...s, phase: 'asking', active: open, selected: null, correct: null };
        return s.missed.length ? startReview(s, s.missed, 1) : { ...s, phase: 'summary', active: null };
      }
      case 'restart':
        return initialFlow;
      case 'switch':
        return switched(s, a.list, a.time);
    }
  };
}

export const sortCheckpoints = (list: VideoCheckpoint[]) => [...list].sort((a, b) => a.timestampSec - b.timestampSec);
