// "Basic information" of the admin project editor: title, date + location, the card's short description and the write-up.
// The write-up is HTML (Backend sanitizes it on save); paragraphs-only text is edited as plain text, see utils/projectContent.ts.
import { useState } from 'react';
import DOMPurify from 'dompurify';
import { Code2, Type } from 'lucide-react';
import { htmlToParagraphText, paragraphTextToHtml } from '../../../../utils/projectContent';
import { HTML_CONTENT_ALLOWED_TAGS, HTML_CONTENT_ALLOWED_ATTR } from '../../../../utils/richContent';
import { at } from '../../../../i18n/admin';
import type { ProjectEditor, ProjectForm } from './useProjectEditor';

export const inputClass = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100';
const labelClass = 'block text-xs font-semibold text-gray-600 mb-1.5';

function ContentField({ value, onChange }: { value: string; onChange: (html: string) => void }) {
  const asText = htmlToParagraphText(value);
  // Plain text whenever the write-up allows it; the admin can still open the HTML on purpose.
  const [html, setHtml] = useState(asText === null);
  const showHtml = html || asText === null;
  // The typed text is kept as typed: rebuilt from the HTML on every key, a fresh empty line (a new paragraph about to be
  // written) would vanish. It is read from the HTML again only when the value is replaced from outside (load, save, HTML mode).
  const [text, setText] = useState(asText ?? '');
  const [emitted, setEmitted] = useState(value);
  if (value !== emitted) {
    setEmitted(value);
    setText(asText ?? '');
  }
  const typeText = (next: string) => {
    const nextHtml = paragraphTextToHtml(next);
    setText(next);
    setEmitted(nextHtml);
    onChange(nextHtml);
  };
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <label htmlFor="project-content" className="text-xs font-semibold text-gray-600">{at('Description / content')}</label>
        <button
          type="button"
          onClick={() => setHtml(!showHtml)}
          disabled={asText === null}
          title={asText === null ? at('This text has formatting (lists, links, bold), so it is edited as HTML.') : undefined}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-gray-500 hover:text-indigo-600 bg-transparent border-none cursor-pointer disabled:cursor-default disabled:opacity-60"
        >
          {showHtml ? <Code2 className="w-3.5 h-3.5" /> : <Type className="w-3.5 h-3.5" />}
          {showHtml ? at('HTML') : at('Text')}
        </button>
      </div>
      {showHtml ? (
        <>
          <textarea id="project-content" rows={14} className={`${inputClass} font-mono text-xs`} value={value} onChange={(e) => onChange(e.target.value)} />
          <details className="mt-2">
            <summary className="text-xs text-gray-500 cursor-pointer">{at('Preview')}</summary>
            <div
              className="prose prose-sm max-w-none mt-2 rounded-lg border border-gray-200 bg-gray-50 p-3"
              // Same allowlist as the public /projects modal; the backend sanitizes again on save.
              dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(value, { ALLOWED_TAGS: [...HTML_CONTENT_ALLOWED_TAGS, 'h4'], ALLOWED_ATTR: HTML_CONTENT_ALLOWED_ATTR }) }}
            />
          </details>
        </>
      ) : (
        <>
          <textarea
            id="project-content"
            rows={14}
            className={`${inputClass} leading-relaxed`}
            value={text}
            onChange={(e) => typeText(e.target.value)}
          />
          <p className="text-[11px] text-gray-400 mt-1">{at('An empty line starts a new paragraph.')}</p>
        </>
      )}
    </div>
  );
}

export default function ProjectInfoCard({ form, update }: { form: ProjectForm; update: ProjectEditor['update'] }) {
  return (
    <section className="bg-white border border-gray-200 rounded-2xl p-5 space-y-4">
      <h2 className="text-sm font-bold text-gray-900">{at('Basic information')}</h2>
      <div>
        <label htmlFor="project-title" className={labelClass}>{at('Title')}</label>
        <input id="project-title" className={inputClass} maxLength={200} value={form.title} onChange={(e) => update('title', e.target.value)} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="project-date" className={labelClass}>{at('Date')}</label>
          <input id="project-date" type="date" className={inputClass} value={form.date} onChange={(e) => update('date', e.target.value)} />
        </div>
        <div>
          <label htmlFor="project-location" className={labelClass}>{at('Location')}</label>
          <input id="project-location" className={inputClass} maxLength={200} value={form.location} onChange={(e) => update('location', e.target.value)} />
        </div>
      </div>
      <div>
        <label htmlFor="project-summary" className={labelClass}>{at('Short description (project card)')}</label>
        <textarea id="project-summary" rows={2} maxLength={500} className={inputClass} value={form.shortDescription} onChange={(e) => update('shortDescription', e.target.value)} />
      </div>
      <ContentField value={form.fullContent} onChange={(html) => update('fullContent', html)} />
    </section>
  );
}
