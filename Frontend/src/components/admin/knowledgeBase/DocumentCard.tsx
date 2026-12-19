// One document of the knowledge library: where it lives (folder), whether the public can see it (status + visibility), where
// it came from (domain, verified link badge, official install link), a short preview with hand editing for single-part
// documents, and the actions - verify ("Publish + Reindex"), back to pending, change folder, move to the trash, make INTERNAL /
// PUBLIC; in the trash: restore, or delete for good (the server refuses that for a document outside the trash). A tool / link /
// media entry of Aia's hub (aia-hub/...) changes its folder in its own tab, so the folder select is not offered for it.
// A replaced version carries a version badge; in the trash the card says why it is there (trashedReason), since when, which
// version replaced it and when its source was last checked. The origin of a note distilled from a video is admin-only metadata:
// shown as a domain, never as a link to open.
// Nothing here talks to the server: KnowledgeLibrary.tsx passes the actions in and shows their result.
import { useState } from 'react';
import { ArchiveRestore, CheckCircle2, Clock3, ExternalLink, Globe2, Lock, RefreshCw, Save, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import type { KnowledgeDocument, KnowledgeDocumentPatch, KnowledgeFolder } from '../../../services/adminKnowledgeService';
import { adminLocale } from '../../../i18n/admin';
import { STATUS_LABEL, TYPE_LABEL, VISIBILITY_LABEL, embeddingText, isVideoPlatformUrl, linkBadge, orderFolders, trashInfoLines, versionBadge } from './knowledgeLibraryLabels';

interface Props {
  doc: KnowledgeDocument;
  folders: KnowledgeFolder[];
  busy: boolean;
  onPatch: (patch: KnowledgeDocumentPatch) => void;
  onDelete: () => void;
  onResync: (file: File) => void;
}

const BTN = 'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50';
const TONE = { green: 'bg-green-50 text-green-700', red: 'bg-red-50 text-red-700', gray: 'bg-gray-100 text-gray-600' } as const;
const STATUS_TONE = { PUBLISHED: 'bg-green-50 text-green-700', DRAFT: 'bg-amber-100 text-amber-800', ARCHIVED: 'bg-gray-100 text-gray-600' } as const;

export default function DocumentCard({ doc, folders, busy, onPatch, onDelete, onResync }: Props) {
  const [text, setText] = useState<string | null>(null); // null = not editing
  const [confirmDelete, setConfirmDelete] = useState(false);
  const badge = linkBadge(doc.linkState, doc.freshnessCheckedAt, adminLocale());
  const isDraft = doc.status === 'DRAFT';
  const isPublic = doc.status === 'PUBLISHED' && doc.visibility === 'PUBLIC';
  const fromAgent = doc.createdBy === 'CURATOR_AGENT';
  const inTrash = doc.status === 'ARCHIVED';
  const hubEntry = doc.sourceFilename.startsWith('aia-hub/');
  const version = versionBadge(doc.version);
  const trashInfo = trashInfoLines(doc, adminLocale());
  const videoOrigin = isVideoPlatformUrl(doc.sourceUrl);

  return (
    <li data-testid="knowledge-doc" data-status={doc.status} data-visibility={doc.visibility} className={`rounded-xl border p-4 ${isDraft ? 'border-amber-300 bg-amber-50/40' : inTrash ? 'border-gray-200 bg-gray-50' : 'border-gray-200 bg-white'}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="break-words text-sm font-semibold text-gray-900">{doc.title}</p>
          {doc.title !== doc.sourceFilename && <p className="break-all text-[11px] text-gray-400">{doc.sourceFilename}</p>}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
            <span className={`rounded px-1.5 py-0.5 ${STATUS_TONE[doc.status]}`}>{STATUS_LABEL[doc.status]}</span>
            <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 ${doc.visibility === 'PUBLIC' ? 'bg-sky-50 text-sky-700' : 'bg-gray-800 text-white'}`}>
              {doc.visibility === 'PUBLIC' ? <Globe2 className="h-3 w-3" aria-hidden="true" /> : <Lock className="h-3 w-3" aria-hidden="true" />}
              {VISIBILITY_LABEL[doc.visibility]}
            </span>
            <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-indigo-700">{TYPE_LABEL[doc.resourceType]}</span>
            {version && <span data-testid="doc-version" className="rounded bg-teal-50 px-1.5 py-0.5 text-teal-700">{version}</span>}
            {fromAgent && <span className="rounded bg-violet-100 px-1.5 py-0.5 text-violet-800">კურატორი აგენტი</span>}
            {doc.folderNameKa && <span className="rounded bg-gray-100 px-1.5 py-0.5 text-gray-600">{doc.folderNameKa}</span>}
          </div>
        </div>
        <p className="text-[11px] text-gray-400">
          {doc.rows} ნაწილი · {doc.totalChars.toLocaleString()} სიმბოლო · {new Date(doc.updatedAt).toLocaleDateString(adminLocale())}
        </p>
      </div>

      {/* A note distilled from a video has no domain or link badge: the admin still sees that its origin is kept, unlinked. */}
      {(doc.sourceDomain || doc.officialInstallUrl || badge.tone || videoOrigin) && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          {badge.tone && (
            <span data-testid="link-badge" data-state={doc.linkState} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium ${TONE[badge.tone]}`}>
              {badge.tone === 'green' ? <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> : <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />}
              {badge.text}
            </span>
          )}
          {doc.sourceDomain && <span className="rounded-full bg-gray-100 px-2.5 py-1 text-gray-700">წყარო: {doc.sourceDomain}</span>}
          {doc.officialInstallUrl && (
            <a href={doc.officialInstallUrl} target="_blank" rel="noopener noreferrer" data-testid="install-link" className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700 hover:bg-emerald-100">
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
              ოფიციალური საინსტალაციო ბმული{doc.toolKey ? ` (${doc.toolKey})` : ''}
            </a>
          )}
          {videoOrigin && <span className="rounded-full bg-gray-100 px-2.5 py-1 text-gray-500">ორიგინალი მხოლოდ ადმინისთვის · ბმული არ ქვეყნდება</span>}
          {doc.sourceUrl && !videoOrigin && doc.sourceUrl !== doc.officialInstallUrl && (
            <a href={doc.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-gray-700 hover:bg-gray-200">
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
              ოფიციალური დოკუმენტაცია
            </a>
          )}
        </div>
      )}

      {text === null ? (
        <p className="mt-3 whitespace-pre-line break-words rounded-lg bg-gray-50 px-3 py-2 text-xs leading-relaxed text-gray-600">{doc.preview}{doc.totalChars > doc.preview.length ? '…' : ''}</p>
      ) : (
        <div className="mt-3">
          <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={6000} rows={10} aria-label="დოკუმენტის ტექსტი" className="w-full rounded-lg border border-gray-300 p-3 text-xs leading-relaxed focus:border-indigo-500 focus:outline-none" />
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={busy || !text.trim()} onClick={() => { onPatch({ content: text }); setText(null); }} className={`${BTN} border-indigo-200 text-indigo-700 hover:bg-indigo-50`}>
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              ტექსტის შენახვა{isPublic ? ' + ხელახალი ინდექსი' : ''}
            </button>
            <button type="button" onClick={() => setText(null)} className={`${BTN} border-gray-200 text-gray-600 hover:bg-gray-50`}>გაუქმება</button>
          </div>
        </div>
      )}

      {trashInfo.length > 0 && (
        <ul data-testid="trash-info" className="mt-3 space-y-0.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs text-gray-600">
          {trashInfo.map((line) => <li key={line}>{line}</li>)}
        </ul>
      )}

      <p className="mt-2 text-[11px] text-gray-400">{embeddingText(doc.chunks)}</p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {inTrash ? (
          <>
            <button type="button" disabled={busy} onClick={() => onPatch({ status: 'DRAFT' })} data-testid="doc-restore" className={`${BTN} border-gray-200 text-gray-700 hover:bg-white`}>
              <ArchiveRestore className="h-3.5 w-3.5" aria-hidden="true" />
              აღდგენა მოლოდინში (PENDING)
            </button>
            <button type="button" disabled={busy} onClick={() => onPatch({ status: 'PUBLISHED' })} className={`${BTN} border-green-200 text-green-700 hover:bg-green-50`}>
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              აღდგენა დადასტურებულად (VERIFIED)
            </button>
            {confirmDelete ? (
              <span className="inline-flex items-center gap-1.5 text-xs">
                <span className="text-red-700">სამუდამოდ წაიშლება და ვეღარ აღდგება. დარწმუნებული ხართ?</span>
                <button type="button" disabled={busy} onClick={onDelete} data-testid="doc-delete-confirm" className={`${BTN} border-red-300 bg-red-600 text-white hover:bg-red-700`}>
                  დიახ, სამუდამოდ წაშალე
                </button>
                <button type="button" onClick={() => setConfirmDelete(false)} className={`${BTN} border-gray-200 text-gray-600 hover:bg-gray-50`}>არა</button>
              </span>
            ) : (
              <button type="button" disabled={busy} onClick={() => setConfirmDelete(true)} data-testid="doc-delete" className={`${BTN} border-red-200 text-red-600 hover:bg-red-50`}>
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                სამუდამოდ წაშლა
              </button>
            )}
          </>
        ) : (
          <>
            {doc.status === 'DRAFT' ? (
              <button type="button" disabled={busy} onClick={() => onPatch({ status: 'PUBLISHED' })} data-testid="doc-publish" className={`${BTN} border-green-300 bg-green-600 text-white hover:bg-green-700`}>
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                დადასტურება (VERIFIED + Reindex)
              </button>
            ) : (
              <button type="button" disabled={busy} onClick={() => onPatch({ status: 'DRAFT' })} className={`${BTN} border-amber-200 text-amber-800 hover:bg-amber-50`}>
                <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
                მოლოდინში დაბრუნება (PENDING)
              </button>
            )}
            {doc.visibility === 'AI_ONLY' ? (
              <span className="text-[11px] text-gray-500">მხოლოდ AI პასუხებისთვის (ტრენერის თანხმობით)</span>
            ) : (
              <button type="button" disabled={busy} onClick={() => onPatch({ visibility: doc.visibility === 'PUBLIC' ? 'INTERNAL' : 'PUBLIC' })} className={`${BTN} border-gray-200 text-gray-700 hover:bg-gray-50`}>
                {doc.visibility === 'PUBLIC' ? <Lock className="h-3.5 w-3.5" aria-hidden="true" /> : <Globe2 className="h-3.5 w-3.5" aria-hidden="true" />}
                {doc.visibility === 'PUBLIC' ? 'გახდეს INTERNAL' : 'გახდეს PUBLIC'}
              </button>
            )}
            {hubEntry ? (
              <span className="text-[11px] text-gray-500">საქაღალდე იცვლება შესაბამის ჩანართში (ინსტრუმენტები / ბმულები / მედია)</span>
            ) : (
              <label className="inline-flex items-center gap-1.5 text-xs text-gray-600">
                საქაღალდის შეცვლა
                <select value={doc.folderId ?? ''} disabled={busy} onChange={(e) => e.target.value && onPatch({ folderId: e.target.value })} aria-label="საქაღალდის შეცვლა" className="rounded-md border border-gray-300 px-2 py-1 text-xs focus:border-indigo-500 focus:outline-none">
                  {!doc.folderId && <option value="">—</option>}
                  {orderFolders(folders).map(({ folder, depth }) => (
                    <option key={folder.id} value={folder.id}>{`${'— '.repeat(depth)}${folder.nameKa}`}</option>
                  ))}
                </select>
              </label>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                const next = window.prompt('ახალი სათაური', doc.title)?.trim();
                if (next && next !== doc.title) onPatch({ title: next.slice(0, 160) });
              }}
              className={`${BTN} border-gray-200 text-gray-700 hover:bg-gray-50`}
            >
              სათაურის შეცვლა
            </button>
            {doc.editable && text === null && (
              <button type="button" disabled={busy} onClick={() => setText(doc.content ?? '')} className={`${BTN} border-gray-200 text-gray-700 hover:bg-gray-50`}>
                ტექსტის რედაქტირება
              </button>
            )}
            {doc.createdBy === 'ADMIN' && doc.resourceType === 'MANUAL_UPLOAD' && (
              <label title="ატვირთეთ იგივე ფაილის ახალი ვერსია" className={`${BTN} cursor-pointer border-gray-200 text-gray-700 hover:bg-gray-50`}>
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                ხელახლა ატვირთვა
                <input type="file" accept=".pdf,.docx,.md,.txt" className="hidden" disabled={busy} onChange={(e) => { const file = e.target.files?.[0]; if (file) onResync(file); e.target.value = ''; }} />
              </label>
            )}
            <button type="button" disabled={busy} onClick={() => onPatch({ status: 'ARCHIVED' })} data-testid="doc-trash" className={`${BTN} border-gray-200 text-gray-600 hover:bg-gray-100`}>
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              ურნაში გადატანა
            </button>
          </>
        )}
      </div>
    </li>
  );
}
