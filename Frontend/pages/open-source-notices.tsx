// /open-source-notices — public page listing the open-source components inside CDC tools and their licences
// (the Audio Studio links here; LAME's LGPL asks for the notice, a source link and rebuild steps).
// The data lives in src/data/openSourceNotices.ts; the page shell matches the other legal pages (ka / en only).
import SimpleSiteLayout from '@/src/components/layout/SimpleSiteLayout';
import { AUDIO_STUDIO_NOTICES, LAME_NOTICE } from '@/src/data/openSourceNotices';

const text = {
  ka: {
    title: 'ღია პროგრამული კოდი',
    intro: 'CDC-ის ხელსაწყოებში გამოყენებულია ღია ლიცენზიის მქონე კომპონენტები. აქ ჩამოთვლილია ის, რასაც აუდიო და კარაოკე სტუდია იყენებს.',
    studio: 'აუდიო და კარაოკე სტუდია',
    lame: 'MP3 და LAME',
    license: 'ლიცენზია',
    source: 'ორიგინალი კოდი',
    rebuild: 'თავიდან აგების ინსტრუქცია',
    licenseText: 'ლიცენზიის ტექსტი',
  },
  en: {
    title: 'Open-source software',
    intro: 'CDC tools use components published under open-source licences. This is what the Audio & Karaoke Studio uses.',
    studio: 'Audio & Karaoke Studio',
    lame: 'MP3 and LAME',
    license: 'Licence',
    source: 'Original source code',
    rebuild: 'Rebuild instructions',
    licenseText: 'Licence text',
  },
} as const;

export default function OpenSourceNoticesPage() {
  return (
    <SimpleSiteLayout
      titleKa={text.ka.title}
      titleEn={text.en.title}
      descriptionKa="ღია ლიცენზიის მქონე კომპონენტები, რომლებსაც CDC-ის ხელსაწყოები იყენებს."
      descriptionEn="Open-source components used by CDC tools, with their licences."
    >
      {(lang) => {
        const l = lang === 'GEO' ? 'ka' : 'en';
        const copy = text[l];
        return (
          <>
            <h1 className="text-3xl font-black mb-3">{copy.title}</h1>
            <p className="text-sm text-slate-400 leading-relaxed mb-10">{copy.intro}</p>

            <h2 className="text-lg font-black text-white mb-3">{copy.studio}</h2>
            <ul className="space-y-3 mb-10">
              {AUDIO_STUDIO_NOTICES.map((item) => (
                <li key={item.name} className="rounded-xl border border-slate-800 p-4">
                  <a href={item.url} target="_blank" rel="noopener noreferrer" className="font-bold text-cyan-300 hover:underline">{item.name}</a>
                  <span className="text-slate-500"> {item.version}</span>
                  <p className="text-sm text-slate-400 mt-1">{l === 'ka' ? item.usedKa : item.usedEn}</p>
                  <p className="text-xs text-slate-500 mt-1">{copy.license}: {item.license}</p>
                </li>
              ))}
            </ul>

            <h2 className="text-lg font-black text-white mb-3">{copy.lame}</h2>
            <p className="text-sm text-slate-400 leading-relaxed mb-3">{LAME_NOTICE[l]}</p>
            <ul className="text-sm space-y-1">
              <li><a href={LAME_NOTICE.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-cyan-300 hover:underline">{copy.source}</a></li>
              <li><a href={LAME_NOTICE.rebuildUrl} target="_blank" rel="noopener noreferrer" className="text-cyan-300 hover:underline">{copy.rebuild}</a></li>
              <li><a href={LAME_NOTICE.licenseUrl} target="_blank" rel="noopener noreferrer" className="text-cyan-300 hover:underline">{copy.licenseText}</a></li>
            </ul>
          </>
        );
      }}
    </SimpleSiteLayout>
  );
}
