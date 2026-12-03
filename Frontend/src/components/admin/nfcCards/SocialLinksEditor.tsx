// Add / remove / reorder the social links of an NFC card (Facebook, LinkedIn, Instagram, Telegram, YouTube, GitHub or a
// custom link with its own title). Pure form widget: the parent owns the list and validates it before saving.
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { SOCIAL_KINDS } from '../../nfcCard/types';
import type { SocialKind } from '../../nfcCard/types';
import type { NfcCardForm } from '../../../services/nfcCardService';
import { MAX_SOCIAL_LINKS } from './cardForm';
import { at } from '../../../i18n/admin';

type Link = NfcCardForm['socialLinks'][number];

const KIND_LABEL: Record<SocialKind, () => string> = {
  facebook: () => 'Facebook',
  linkedin: () => 'LinkedIn',
  instagram: () => 'Instagram',
  telegram: () => 'Telegram',
  youtube: () => 'YouTube',
  github: () => 'GitHub',
  custom: () => at('Custom link'),
};

const URL_HINT: Record<SocialKind, string> = {
  facebook: 'https://www.facebook.com/your.page',
  linkedin: 'https://www.linkedin.com/in/your-name/',
  instagram: 'https://www.instagram.com/your.name',
  telegram: 'https://t.me/your_name',
  youtube: 'https://www.youtube.com/@your-channel',
  github: 'https://github.com/your-name',
  custom: 'https://example.com/page',
};

const inputClass = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent';

interface Props {
  links: Link[];
  onChange: (links: Link[]) => void;
}

export default function SocialLinksEditor({ links, onChange }: Props) {
  const update = (index: number, patch: Partial<Link>) => onChange(links.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  const move = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= links.length) return;
    const next = [...links];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  return (
    <div className="space-y-3">
      {links.length === 0 && <p className="text-sm text-gray-500">{at('No social links yet.')}</p>}
      {links.map((link, index) => (
        <div key={link.id ?? `row-${index}`} className="rounded-xl border border-gray-200 bg-gray-50/60 p-3">
          <div className="grid gap-2 sm:grid-cols-[150px_1fr]">
            <select
              value={link.kind}
              onChange={(e) => update(index, { kind: e.target.value as SocialKind })}
              className={inputClass}
              aria-label={at('Network')}
            >
              {SOCIAL_KINDS.map((kind) => (
                <option key={kind} value={kind}>{KIND_LABEL[kind]()}</option>
              ))}
            </select>
            <input
              type="url"
              inputMode="url"
              value={link.url}
              onChange={(e) => update(index, { url: e.target.value })}
              placeholder={URL_HINT[link.kind]}
              className={inputClass}
              aria-label={at('Link')}
            />
          </div>
          <div className="mt-2 flex items-center gap-2">
            <input
              type="text"
              value={link.title}
              maxLength={60}
              onChange={(e) => update(index, { title: e.target.value })}
              placeholder={link.kind === 'custom' ? at('Button text, e.g. My portfolio') : at('Button text (optional, defaults to the network name)')}
              className={inputClass}
              aria-label={at('Button text')}
            />
            <button type="button" onClick={() => move(index, -1)} disabled={index === 0} aria-label={at('Move up')} title={at('Move up')} className="rounded-lg p-2 text-gray-500 hover:bg-white disabled:opacity-30">
              <ArrowUp size={16} />
            </button>
            <button type="button" onClick={() => move(index, 1)} disabled={index === links.length - 1} aria-label={at('Move down')} title={at('Move down')} className="rounded-lg p-2 text-gray-500 hover:bg-white disabled:opacity-30">
              <ArrowDown size={16} />
            </button>
            <button type="button" onClick={() => onChange(links.filter((_, i) => i !== index))} aria-label={at('Remove link')} title={at('Remove link')} className="rounded-lg p-2 text-red-500 hover:bg-red-50">
              <Trash2 size={16} />
            </button>
          </div>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...links, { kind: 'facebook', url: '', title: '' }])}
        disabled={links.length >= MAX_SOCIAL_LINKS}
        className="inline-flex items-center gap-2 rounded-lg border border-dashed border-indigo-300 px-4 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-40"
      >
        <Plus size={16} /> {at('Add a link')}
      </button>
    </div>
  );
}
