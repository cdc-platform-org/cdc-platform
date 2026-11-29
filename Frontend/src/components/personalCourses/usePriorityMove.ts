/**
 * "Lego Aia" - moving a course between Focus now / Parallel / Saved ideas, shared by the board and the course page.
 * Returns the busy course id, the message of a plain failure, and `conflict` when the server refused the move with an offer to show
 * (FOCUS_OCCUPIED: the focus place is taken; NEEDS_MONTHLY: parallel learning needs the 30-day pass). `move(..., swap = true)` resends
 * the same change with the learner's "switch" decision. The server is the only judge of what is allowed.
 */
import { useState } from 'react';
import { TFunction } from 'i18next';
import { Offers, Priority, problemOf, setPriority } from '../../services/personalCourseService';
import { PriorityConflict } from './PriorityDialog';
import { errorText } from './shared';

export function usePriorityMove(t: TFunction, fallbackOffers: Offers | undefined, onChanged: () => Promise<void> | void) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [conflict, setConflict] = useState<PriorityConflict | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function move(courseId: string, target: Priority, swap = false) {
    setBusyId(courseId);
    setMessage(null);
    try {
      await setPriority(courseId, target, swap);
      setConflict(null);
      await onChanged();
    } catch (err) {
      const p = problemOf(err);
      const offers = (p.details.offers as Offers | undefined) ?? fallbackOffers;
      if ((p.code === 'FOCUS_OCCUPIED' || p.code === 'NEEDS_MONTHLY') && offers) {
        const focus = p.details.currentFocus as { title?: string } | null | undefined;
        setConflict({ courseId, target, code: p.code, currentFocusTitle: focus?.title ?? null, offers });
      } else {
        setMessage(errorText(t, err));
      }
    } finally {
      setBusyId(null);
    }
  }

  return { busyId, setBusyId, conflict, setConflict, message, setMessage, move };
}
