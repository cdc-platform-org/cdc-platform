// Free diagnostic, goal flow - the one way out to the personal syllabus builder, shared by the "skip the diagnostic" link and by the
// result screen's main button. It remembers the goal (utils/aiaGoal.ts) and, after a diagnostic, its level + gap summary
// (utils/aiaDiagnosticHandoff.ts); the screening dialog on /dashboard/my-learning?new=1 prefills from both. A visitor who is not signed in
// registers first (the builder needs an account) and lands on the same address afterwards.
import { useCallback } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { useAuth } from '../../context/AuthContext';
import { useAuthModal } from '../../context/AuthModalContext';
import { saveAiaGoal } from '../../utils/aiaGoal';
import { clearDiagnosticHandoff, saveDiagnosticHandoff, type DiagnosticHandoff } from '../../utils/aiaDiagnosticHandoff';

const BUILDER = '/dashboard/my-learning?new=1';

export function useSyllabusLauncher() {
  const { t } = useTranslation('skillTest');
  const router = useRouter();
  const { user } = useAuth();
  const { openAuthModal } = useAuthModal();

  return useCallback(
    (goal: string, handoff: Omit<DiagnosticHandoff, 'goal'> | null) => {
      const clean = goal.trim().slice(0, 300);
      saveAiaGoal(clean);
      if (handoff && clean) saveDiagnosticHandoff({ ...handoff, goal: clean });
      else clearDiagnosticHandoff();
      if (user) {
        void router.push(BUILDER);
        return;
      }
      // Registration may leave this page (the wizard), so the way back is a real address; the goal and the gap summary wait in sessionStorage.
      openAuthModal({ mode: 'register', message: t('goal.authMessage'), onSuccess: () => void router.push(BUILDER), redirectPath: BUILDER });
    },
    [user, router, openAuthModal, t]
  );
}
