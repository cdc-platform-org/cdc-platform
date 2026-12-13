// Product & Etsy Studio — "Fresh ideas" card: pick a niche (or let the studio rotate), how many products, and an optional seed.
// "Surprise me" fills a random seed and forces a new angle, so the idea is genuinely different from everything already in the
// catalogue and run history (the server skips near-duplicates; Backend services/productAgent/ideation.ts). Niches come from the API.
import { useState } from 'react';
import { Dices, Sparkles } from 'lucide-react';
import { AgentNiche } from '../../../services/adminProductAgentService';

interface Props {
  niches: AgentNiche[];
  busy: boolean;
  configured: boolean;
  onRun: (o: { niche: string; count: number; seed?: string; surprise: boolean }) => Promise<void>;
}

const randomSeed = () => Math.random().toString(36).slice(2, 8);

export default function IdeationCard({ niches, busy, configured, onRun }: Props) {
  const [niche, setNiche] = useState('auto');
  const [count, setCount] = useState(3);
  const [seed, setSeed] = useState('');
  const [surprise, setSurprise] = useState(false);
  const [working, setWorking] = useState(false);

  const go = async () => {
    setWorking(true);
    try {
      await onRun({ niche, count, seed: seed.trim() || undefined, surprise });
    } finally {
      setWorking(false);
    }
  };

  return (
    <section className="bg-white border border-gray-200 rounded-xl p-5 space-y-4" aria-label="Fresh ideas">
      <div>
        <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-indigo-600" /> ახალი იდეები · Fresh ideas
        </h2>
        <p className="text-sm text-gray-500 mt-1">
          აირჩიე ნიში — სტუდია ყოველ პროდუქტზე აკლებს უკვე არსებულ და მსგავს იდეებს (კატალოგი, წინა გაშვებები, უარყოფილები) და ქმნის ერთ კომპლექტს CDC მარკეტისა და Etsy-სთვის.
        </p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
        <label className="text-sm sm:col-span-2">
          <span className="block text-xs text-gray-500 mb-1">ნიშა / Niche</span>
          <select value={niche} onChange={(e) => setNiche(e.target.value)} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white">
            <option value="auto">ავტომატურად ვცვლი ნიშებს · Rotate niches</option>
            {niches.map((n) => (
              <option key={n.key} value={n.key}>
                {n.labelKa} · {n.labelEn}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="block text-xs text-gray-500 mb-1">რაოდენობა / Count</span>
          <input type="number" min={1} max={10} value={count} onChange={(e) => setCount(Math.min(10, Math.max(1, Number(e.target.value) || 1)))} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
        </label>
        <label className="text-sm">
          <span className="block text-xs text-gray-500 mb-1">Seed (არასავალდებულო)</span>
          <input value={seed} onChange={(e) => setSeed(e.target.value.slice(0, 60))} placeholder="ცარიელი = შემთხვევითი" className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => {
            setSeed(randomSeed());
            setSurprise(true);
          }}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-indigo-200 text-indigo-700 text-sm hover:bg-indigo-50"
        >
          <Dices className="w-4 h-4" /> გამაოცე · Surprise me
        </button>
        <label className="inline-flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={surprise} onChange={(e) => setSurprise(e.target.checked)} /> ახალი კუთხე ყოველთვის · Always a fresh angle
        </label>
        <button
          type="button"
          disabled={busy || working || !configured}
          onClick={go}
          className="ml-auto px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium disabled:opacity-50 hover:bg-indigo-700"
        >
          {working ? '…' : `შექმენი ${count} პროდუქტი`}
        </button>
      </div>
      {!configured && <p className="text-xs text-amber-700">Azure გამოსახულებების გენერატორი არ არის გამართული — გაშვება მიუწვდომელია.</p>}
    </section>
  );
}
