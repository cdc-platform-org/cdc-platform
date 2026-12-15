// Upload form of the Aia knowledge centre's sources tab (/admin/aia/knowledge): drag-and-drop or pick a PDF / DOCX / Markdown file,
// choose its folder and visibility; the server converts it to Markdown, chunks it and indexes it. Moved here from the old
// /admin/bot-knowledge page. API: services/adminKnowledgeService.ts uploadKnowledgeSource.
import { useState, useEffect, useRef, DragEvent } from 'react';
import { UploadCloud } from 'lucide-react';
import { getKnowledgeFolders, uploadKnowledgeSource, KnowledgeFolder, KnowledgeVisibility } from '../../../services/adminKnowledgeService';
import { orderFolders } from './knowledgeLibraryLabels';

const ALLOWED_EXT = /\.(pdf|docx|md|txt)$/i;

interface Props {
  /** The folder the admin is looking at in the library: new files go there unless chosen otherwise. */
  folderId: string | null;
  /** Bumped by the page when the library changed (new folders appear in the select). */
  refreshKey: number;
  onUploaded: () => void;
}

export default function KnowledgeUpload({ folderId, refreshKey, onUploaded }: Props) {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  // New uploads go to the folder the admin is looking at (null = the default "uncategorized" folder) and are PUBLIC unless chosen otherwise.
  const [uploadFolderId, setUploadFolderId] = useState<string | null>(folderId);
  useEffect(() => setUploadFolderId(folderId), [folderId]);
  // '' = "not chosen": the server then keeps the visibility of an existing file with that name (a re-upload of an INTERNAL document must never
  // turn it public) and makes a NEW file PUBLIC. Only an explicit choice is sent.
  const [uploadVisibility, setUploadVisibility] = useState<KnowledgeVisibility | ''>('');
  const [uploadFolders, setUploadFolders] = useState<KnowledgeFolder[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    getKnowledgeFolders().then(setUploadFolders).catch(() => setUploadFolders([]));
  }, [refreshKey]);

  const handleFile = async (file: File) => {
    if (!ALLOWED_EXT.test(file.name)) {
      setUploadError('დაშვებულია მხოლოდ PDF, DOCX ან Markdown (.md) ფაილები.');
      return;
    }
    setUploading(true);
    setUploadError(null);
    try {
      await uploadKnowledgeSource(file, { folderId: uploadFolderId ?? undefined, visibility: uploadVisibility || undefined });
      onUploaded();
    } catch (err: any) {
      setUploadError(err?.response?.data?.message ?? 'ატვირთვა ვერ მოხერხდა.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  };

  return (
    <>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        className={`rounded-2xl border-2 border-dashed p-8 text-center transition-colors mb-4 ${
          dragActive ? 'border-indigo-500 bg-indigo-50' : 'border-gray-300 bg-white'
        }`}
      >
        <UploadCloud className={`w-10 h-10 mx-auto mb-3 ${dragActive ? 'text-indigo-500' : 'text-gray-400'}`} />
        <div className="mb-4 flex flex-wrap items-center justify-center gap-3 text-xs text-gray-600">
          <label className="inline-flex items-center gap-1.5">
            საქაღალდე
            <select value={uploadFolderId ?? ''} onChange={(e) => setUploadFolderId(e.target.value || null)} aria-label="საქაღალდე ატვირთვისთვის" data-testid="upload-folder" className="rounded-md border border-gray-300 px-2 py-1 text-xs focus:border-indigo-500 focus:outline-none">
              <option value="">ზოგადი / დაუხარისხებელი</option>
              {orderFolders(uploadFolders).map(({ folder, depth }) => (
                <option key={folder.id} value={folder.id}>{`${'— '.repeat(depth)}${folder.nameKa}`}</option>
              ))}
            </select>
          </label>
          <label className="inline-flex items-center gap-1.5">
            ხილვადობა
            <select value={uploadVisibility} onChange={(e) => setUploadVisibility(e.target.value as KnowledgeVisibility | '')} aria-label="ხილვადობა ატვირთვისას" data-testid="upload-visibility" className="rounded-md border border-gray-300 px-2 py-1 text-xs focus:border-indigo-500 focus:outline-none">
              <option value="">ავტომატური (ახალი — PUBLIC, არსებული ინარჩუნებს)</option>
              <option value="PUBLIC">PUBLIC · საჯარო</option>
              <option value="INTERNAL">INTERNAL · მხოლოდ ადმინისთვის</option>
            </select>
          </label>
        </div>
        <p className="text-sm text-gray-600 mb-3">
          ჩააგდეთ ფაილი აქ, ან
          <label className="text-indigo-600 font-medium cursor-pointer hover:text-indigo-800 ml-1">
            აირჩიეთ ფაილი
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.md,.txt"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFile(file);
              }}
              className="hidden"
              disabled={uploading}
            />
          </label>
        </p>
        <p className="text-xs text-gray-400">PDF, DOCX, ან Markdown (.md) — მაქს. 20MB</p>
        {uploading && <p className="text-xs font-medium text-indigo-600 mt-3">იტვირთება და მუშავდება…</p>}
      </div>
      {uploadError && (
        <div className="mb-6 rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">{uploadError}</div>
      )}

    </>
  );
}
