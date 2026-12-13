// "Video walkthroughs" block of the public /tutorials page: every AI tool, product or platform guide that has a rendered video (cover + title),
// each linking to /tutorials/<key>. Videos appear here by themselves when the admin renders them at /admin/tutorials. Renders nothing when there are none.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { PlayCircle } from 'lucide-react';
import { TutorialListEntry, fetchTutorialList } from '../../services/tutorialVideoService';

const HEADING = { ka: 'ვიდეო გზამკვლევები', en: 'Video walkthroughs' } as const;

export default function WalkthroughList({ lang, query }: { lang: 'ka' | 'en'; query: string }) {
  const [items, setItems] = useState<TutorialListEntry[]>([]);
  useEffect(() => {
    let alive = true;
    fetchTutorialList(lang).then((list) => { if (alive) setItems(list); });
    return () => { alive = false; };
  }, [lang]);
  const shown = items.filter((i) => !query || i.title.toLowerCase().includes(query));
  if (!shown.length) return null;
  return (
    <section className="mb-10" data-testid="walkthrough-list">
      <h2 className="text-xl font-black mb-4">{HEADING[lang]}</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((item) => (
          <Link key={item.key} href={`/tutorials/${encodeURIComponent(item.key)}`} className="rounded-2xl border border-slate-800 bg-slate-900/60 overflow-hidden flex flex-col no-underline transition-all hover:border-cyan-400/50">
            <div className="relative w-full aspect-video bg-slate-800/80 flex items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {item.coverUrl && <img src={item.coverUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />}
              <PlayCircle size={36} className="relative text-cyan-300 drop-shadow" />
            </div>
            <h3 className="p-4 text-base font-black text-white line-clamp-2 break-words">{item.title}</h3>
          </Link>
        ))}
      </div>
    </section>
  );
}
