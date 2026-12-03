// Speaks several short lines in a row, each in its own language/voice — e.g. a
// Georgian explanation first, then the practice sentence in the target
// language. A line that fails (limit, network) stops the rest: useLiveAvatar
// already turned that into a fallback mode and a notice.
import { AvatarLang, AvatarSpeed } from '../../services/liveAvatarService';
import type { useLiveAvatar } from '../liveAvatar/useLiveAvatar';

export type AvatarController = ReturnType<typeof useLiveAvatar>;

export interface SpokenLine {
  text?: string | null;
  lang: AvatarLang;
  speed?: AvatarSpeed;
}

export async function speakLines(avatar: Pick<AvatarController, 'speak'>, lines: SpokenLine[]): Promise<void> {
  for (const line of lines) {
    if (line.text && line.text.trim()) await avatar.speak(line.text, line.lang, line.speed);
  }
}
