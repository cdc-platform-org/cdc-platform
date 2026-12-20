/**
 * The round "Aia orb": the AI mentor's avatar where there is no photo - the home hero's Aia button, the floating "Ask Aia" pill
 * and the home chat panel header. A violet -> indigo -> cyan sphere with a sparkle; `live` adds the green "online" dot (Aia
 * answers 24/7, so the dot is always true). Decorative only (aria-hidden): the accessible name is the text next to it.
 * The ring around the dot takes the surface colour from `--aia-orb-ring` (white by default), set by the parent.
 */
import { Sparkles } from 'lucide-react';
import styles from './AiaOrb.module.css';

interface AiaOrbProps {
  size?: number;
  live?: boolean;
  className?: string;
}

export default function AiaOrb({ size = 32, live = false, className = '' }: AiaOrbProps) {
  return (
    <span className={`${styles.orb} ${className}`} style={{ width: size, height: size }} aria-hidden="true">
      <Sparkles size={Math.round(size * 0.5)} strokeWidth={2.2} />
      {live && <span className={styles.live} />}
    </span>
  );
}
