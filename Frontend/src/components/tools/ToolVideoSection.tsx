// The admin's "how to use" video, shown open on a tool page that has no paywall or rules box (free tools such as
// /tools/qr-generator). Link: Tool Catalog CMS, instructionVideoUrl (read in ToolUsageRules); player: shared/VideoEmbed.
// Renders nothing until the admin has saved a playable https link.
import { PlayCircle } from 'lucide-react';
import { useRouter } from 'next/router';
import VideoEmbed from '../shared/VideoEmbed';
import { useToolRules } from '../../content/aiToolRules';
import { useInstructionVideo } from './ToolUsageRules';

export default function ToolVideoSection({ toolKey }: { toolKey: string }) {
  const video = useInstructionVideo(toolKey);
  const rules = useToolRules(useRouter().locale);
  if (!video || !rules) return null;
  const title = rules.ui.watchVideo;

  return (
    <section className="mx-auto mt-6 w-full max-w-3xl rounded-2xl border border-cdc-border bg-cdc-surface p-4 md:p-5" data-testid="tool-video-section">
      <h2 className="mb-3 flex items-center gap-2 text-base font-extrabold text-cdc-ink">
        <PlayCircle className="h-5 w-5 text-cdc-primary-ink" aria-hidden />{title}
      </h2>
      <VideoEmbed url={video} title={title} />
    </section>
  );
}
