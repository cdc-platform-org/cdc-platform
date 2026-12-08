// The folder tree on the left of the knowledge library (admin -> bot knowledge): every folder with its PUBLISHED / DRAFT
// counts, a click selects it (its subfolders are included), and the admin can add a folder (optionally inside another
// one) or rename one. Folders are never deleted here: a document always has a home. State lives in KnowledgeLibrary.tsx.
import { FormEvent, useState } from 'react';
import { Check, Folder, FolderOpen, FolderPlus, Lock, Pencil, X } from 'lucide-react';
import type { KnowledgeFolder } from '../../../services/adminKnowledgeService';
import { orderFolders } from './knowledgeLibraryLabels';

interface Props {
  folders: KnowledgeFolder[];
  /** null = "all documents". */
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onCreate: (nameKa: string, parentId: string | null) => Promise<void>;
  onRename: (id: string, nameKa: string) => Promise<void>;
}

const INPUT = 'min-w-0 flex-1 rounded-md border border-gray-300 px-2 py-1 text-xs focus:border-indigo-500 focus:outline-none';

export default function FolderTree({ folders, selectedId, onSelect, onCreate, onRename }: Props) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newParent, setNewParent] = useState('');
  const [busy, setBusy] = useState(false);

  const rows = orderFolders(folders);
  const total = folders.reduce((sum, f) => ({ published: sum.published + f.counts.published, draft: sum.draft + f.counts.draft }), { published: 0, draft: 0 });

  const submitRename = async (event: FormEvent, id: string) => {
    event.preventDefault();
    if (!renameValue.trim()) return;
    setBusy(true);
    try {
      await onRename(id, renameValue.trim());
      setRenaming(null);
    } finally {
      setBusy(false);
    }
  };

  const submitCreate = async (event: FormEvent) => {
    event.preventDefault();
    if (!newName.trim()) return;
    setBusy(true);
    try {
      await onCreate(newName.trim(), newParent || null);
      setNewName('');
      setNewParent('');
      setAdding(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <nav aria-label="საქაღალდეები" data-testid="folder-tree" className="rounded-xl border border-gray-200 bg-white p-3">
      <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-gray-500">საქაღალდეები</h2>
      <ul className="space-y-0.5">
        <li>
          <button
            type="button"
            onClick={() => onSelect(null)}
            aria-current={selectedId === null}
            data-testid="folder-all"
            className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm ${selectedId === null ? 'bg-indigo-50 font-medium text-indigo-700' : 'text-gray-700 hover:bg-gray-50'}`}
          >
            <FolderOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">ყველა დოკუმენტი</span>
            <Counts published={total.published} draft={total.draft} internal={0} />
          </button>
        </li>
        {rows.map(({ folder, depth }) => (
          <li key={folder.id} style={{ paddingLeft: depth * 14 }}>
            {renaming === folder.id ? (
              <form onSubmit={(event) => submitRename(event, folder.id)} className="flex items-center gap-1 px-1 py-1">
                <input autoFocus value={renameValue} onChange={(e) => setRenameValue(e.target.value)} maxLength={80} aria-label="საქაღალდის ახალი სახელი" className={INPUT} />
                <button type="submit" disabled={busy} aria-label="შენახვა" className="rounded p-1 text-green-600 hover:bg-green-50 disabled:opacity-50">
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button type="button" onClick={() => setRenaming(null)} aria-label="გაუქმება" className="rounded p-1 text-gray-500 hover:bg-gray-100">
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </form>
            ) : (
              <div className={`group flex items-center rounded-lg ${selectedId === folder.id ? 'bg-indigo-50' : 'hover:bg-gray-50'}`}>
                <button
                  type="button"
                  onClick={() => onSelect(folder.id)}
                  aria-current={selectedId === folder.id}
                  data-testid={`folder-${folder.slug}`}
                  title={folder.description ?? undefined}
                  className={`flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-sm ${selectedId === folder.id ? 'font-medium text-indigo-700' : 'text-gray-700'}`}
                >
                  <Folder className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1 break-words leading-tight">{folder.nameKa}</span>
                  <Counts published={folder.counts.published} draft={folder.counts.draft} internal={folder.counts.internal} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRenaming(folder.id);
                    setRenameValue(folder.nameKa);
                  }}
                  aria-label={`გადარქმევა: ${folder.nameKa}`}
                  className="mr-1 rounded p-1 text-gray-400 opacity-0 hover:bg-white hover:text-gray-700 focus:opacity-100 group-hover:opacity-100"
                >
                  <Pencil className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>

      {adding ? (
        <form onSubmit={submitCreate} className="mt-3 space-y-2 border-t border-gray-100 pt-3">
          <input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={80} placeholder="ახალი საქაღალდის სახელი" aria-label="ახალი საქაღალდის სახელი" className={`${INPUT} w-full`} />
          <select value={newParent} onChange={(e) => setNewParent(e.target.value)} aria-label="მშობელი საქაღალდე" className={`${INPUT} w-full`}>
            <option value="">(ზედა დონე)</option>
            {rows.map(({ folder, depth }) => (
              <option key={folder.id} value={folder.id}>
                {`${'— '.repeat(depth)}${folder.nameKa}`}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <button type="submit" disabled={busy || !newName.trim()} className="rounded-md bg-indigo-600 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
              შექმნა
            </button>
            <button type="button" onClick={() => setAdding(false)} className="rounded-md border border-gray-200 px-3 py-1 text-xs text-gray-600 hover:bg-gray-50">
              გაუქმება
            </button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setAdding(true)} data-testid="folder-add" className="mt-3 flex w-full items-center gap-2 rounded-lg border border-dashed border-gray-300 px-2 py-1.5 text-xs font-medium text-gray-600 hover:border-indigo-400 hover:text-indigo-700">
          <FolderPlus className="h-4 w-4" aria-hidden="true" />
          ახალი საქაღალდე
        </button>
      )}
    </nav>
  );
}

// PUBLISHED (green) and DRAFT (amber) document counts next to a folder name, and a small lock count for INTERNAL ones.
function Counts({ published, draft, internal }: { published: number; draft: number; internal: number }) {
  return (
    <span className="flex shrink-0 items-center gap-1 text-[10px] font-semibold">
      <span title="VERIFIED · დადასტურებული" className="rounded bg-green-50 px-1.5 py-0.5 text-green-700">
        {published}
      </span>
      {draft > 0 && (
        <span title="PENDING · მოლოდინში" className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-800">
          {draft}
        </span>
      )}
      {internal > 0 && (
        <span title="INTERNAL" className="inline-flex items-center gap-0.5 rounded bg-gray-100 px-1.5 py-0.5 text-gray-600">
          <Lock className="h-2.5 w-2.5" aria-hidden="true" />
          {internal}
        </span>
      )}
    </span>
  );
}
