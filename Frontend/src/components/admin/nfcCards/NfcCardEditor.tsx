// Create / edit form of one NFC business card with the live phone preview on the right.
// New card: the card is created first, then the chosen portrait is uploaded to it (the photo endpoint needs the card id);
// if the upload fails the editor keeps the saved card, so a retry updates it instead of creating a duplicate.
import { ChangeEvent, FormEvent, ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Camera, Check, Copy, Loader2, Trash2 } from 'lucide-react';
import type { AdminNfcCard } from '../../nfcCard/types';
import { NFC_THEMES } from '../../nfcCard/types';
import { themeTokens } from '../../nfcCard/themes';
import { initials } from '../../nfcCard/cardUtils';
import {
  NfcCardForm,
  createNfcCard,
  fetchNfcCardQrSvg,
  removeNfcCardPhoto,
  updateNfcCard,
  uploadNfcCardPhoto,
} from '../../../services/nfcCardService';
import { MAX_PHOTO_BYTES, NFC_URL_MAX_BYTES, apiErrorMessage, copyToClipboard, emptyForm, formFromCard, previewContent, urlBytes, validateForm } from './cardForm';
import PhonePreview from './PhonePreview';
import { useFollowScroll } from './useFollowScroll';
import SocialLinksEditor from './SocialLinksEditor';
import { at } from '../../../i18n/admin';

const inputClass = 'w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent';
const panelClass = 'bg-white/95 rounded-2xl border border-gray-200/80 shadow-md shadow-slate-200/40 p-5 md:p-6';

const THEME_NAME: Record<string, () => string> = { 'cdc-neon': () => 'CDC Neon', dark: () => at('Dark'), light: () => at('Light') };

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-gray-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-gray-500">{hint}</span>}
    </label>
  );
}

interface Props {
  card: AdminNfcCard | null;
  onSaved: (card: AdminNfcCard) => void;
  onClose: () => void;
}

export default function NfcCardEditor({ card, onSaved, onClose }: Props) {
  const [current, setCurrent] = useState<AdminNfcCard | null>(card);
  const [form, setForm] = useState<NfcCardForm>(() => (card ? formFromCard(card) : emptyForm()));
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [photoRemoved, setPhotoRemoved] = useState(false);
  const [qrSvg, setQrSvg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  useFollowScroll(gridRef, asideRef);

  const set = <K extends keyof NfcCardForm>(key: K, value: NfcCardForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const text = (key: keyof NfcCardForm) => ({
    value: form[key] as string,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(key, e.target.value as never),
  });

  // The object URL of a not-yet-uploaded portrait is released when it is replaced or the editor closes.
  useEffect(() => () => { if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl); }, [photoPreviewUrl]);

  // A saved card has a real QR (server-made); show it in the preview's QR dialog.
  const currentId = current?.id;
  useEffect(() => {
    if (!currentId) return;
    let alive = true;
    fetchNfcCardQrSvg(currentId).then((svg) => { if (alive) setQrSvg(svg); }).catch(() => { /* the preview just has no QR */ });
    return () => { alive = false; };
  }, [currentId, current?.secretToken]);

  const shownAvatar = photoPreviewUrl ?? (photoRemoved ? null : current?.avatarUrl ?? null);
  const content = useMemo(() => previewContent(form, shownAvatar), [form, shownAvatar]);
  const nfcBytes = current ? urlBytes(current.nfcUrl) : null;

  const pickPhoto = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) return setError(at('Choose a JPG, PNG or WebP photo.'));
    if (file.size > MAX_PHOTO_BYTES) return setError(at('The photo is larger than 10 MB.'));
    setError(null);
    setPhotoFile(file);
    setPhotoRemoved(false);
    setPhotoPreviewUrl(URL.createObjectURL(file));
  };

  const removePhoto = () => {
    setPhotoFile(null);
    setPhotoPreviewUrl(null);
    setPhotoRemoved(true);
  };

  const copyLink = async () => {
    if (!current) return;
    setCopied(await copyToClipboard(current.nfcUrl));
    setTimeout(() => setCopied(false), 1800);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = validateForm(form);
    if (problem) return setError(problem);
    setError(null);
    setSaving(true);
    let saved: AdminNfcCard;
    try {
      saved = current ? await updateNfcCard(current.id, form) : await createNfcCard(form);
      setCurrent(saved);
    } catch (err) {
      setSaving(false);
      return setError(apiErrorMessage(err, at('Could not save the card.')));
    }
    try {
      if (photoFile) {
        saved = await uploadNfcCardPhoto(saved.id, photoFile);
        setPhotoFile(null);
        setPhotoPreviewUrl(null);
      } else if (photoRemoved && saved.avatarUrl) {
        saved = await removeNfcCardPhoto(saved.id);
      }
      setPhotoRemoved(false);
      setCurrent(saved);
      onSaved(saved);
    } catch (err) {
      setCurrent(saved);
      setError(`${at('The card was saved, but the photo failed:')} ${apiErrorMessage(err, at('please try again.'))}`);
    } finally {
      setSaving(false);
    }
  };

  const ring = themeTokens(form.theme).ring;

  return (
    <form onSubmit={submit} className="max-w-6xl">
      <button type="button" onClick={onClose} className="mb-4 inline-flex items-center gap-2 text-sm font-medium text-indigo-700 hover:text-indigo-900">
        <ArrowLeft size={16} /> {at('Back to all cards')}
      </button>
      <h1 className="text-2xl font-semibold text-gray-900">{current ? at('Edit NFC card') : at('New NFC card')}</h1>

      {error && <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      <div ref={gridRef} className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          {current && (
            <section className={panelClass}>
              <h2 className="text-base font-semibold text-gray-900">{at('NFC link')}</h2>
              <p className="mt-1 text-xs text-gray-500">{at('Write exactly this link onto the NFC chip. Anyone who has it can open the card; nobody can find it by searching.')}</p>
              <div className="mt-3 flex gap-2">
                <input readOnly value={current.nfcUrl} onFocus={(e) => e.currentTarget.select()} className={`${inputClass} font-mono text-xs`} aria-label={at('NFC link')} />
                <button type="button" onClick={copyLink} className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">
                  {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? at('Copied') : at('Copy')}
                </button>
              </div>
              {nfcBytes !== null && (
                <p className={`mt-2 text-xs ${nfcBytes < NFC_URL_MAX_BYTES ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {nfcBytes} {at('bytes')} · {nfcBytes < NFC_URL_MAX_BYTES ? at('fits an NTAG213 chip with room to spare') : at('longer than the 45-byte budget for NTAG213 chips')}
                </p>
              )}
            </section>
          )}

          <section className={panelClass}>
            <h2 className="mb-4 text-base font-semibold text-gray-900">{at('Photo')}</h2>
            <div className="flex flex-wrap items-center gap-5">
              <div className="rounded-full p-[4px]" style={ring}>
                <div className="grid h-24 w-24 place-items-center overflow-hidden rounded-full bg-slate-900 text-2xl font-bold text-white">
                  {shownAvatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={shownAvatar} alt="" className="h-full w-full object-cover" />
                  ) : (
                    initials(form.fullName)
                  )}
                </div>
              </div>
              <div className="space-y-2">
                <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" onChange={pickPhoto} className="hidden" />
                <button type="button" onClick={() => fileInput.current?.click()} className="inline-flex items-center gap-2 rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
                  <Camera size={16} /> {shownAvatar ? at('Replace photo') : at('Upload photo')}
                </button>
                {shownAvatar && (
                  <button type="button" onClick={removePhoto} className="ml-2 inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50">
                    <Trash2 size={15} /> {at('Remove')}
                  </button>
                )}
                <p className="text-xs text-gray-500">{at('Any shape: it is cropped to a square automatically and also saved into the phone contact.')}</p>
              </div>
            </div>
          </section>

          <section className={panelClass}>
            <h2 className="mb-4 text-base font-semibold text-gray-900">{at('Name and position')}</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={at('Full name (English)')}><input {...text('fullName')} maxLength={150} className={inputClass} required /></Field>
              <Field label={at('Full name (Georgian, optional)')}><input {...text('fullNameKa')} maxLength={150} className={inputClass} /></Field>
              <Field label={at('Job title (English)')}><input {...text('jobTitle')} maxLength={150} className={inputClass} required /></Field>
              <Field label={at('Job title (Georgian, optional)')}><input {...text('jobTitleKa')} maxLength={150} className={inputClass} /></Field>
              <div className="sm:col-span-2">
                <Field label={at('Organization')}><input {...text('organization')} maxLength={150} className={inputClass} /></Field>
              </div>
              <Field label={at('Short bio (English, optional)')}><textarea {...text('bio')} maxLength={1000} rows={3} className={inputClass} /></Field>
              <Field label={at('Short bio (Georgian, optional)')}><textarea {...text('bioKa')} maxLength={1000} rows={3} className={inputClass} /></Field>
            </div>
            <p className="mt-3 text-xs text-gray-500">{at('The Georgian texts are shown on the Georgian page when filled in; the English ones are used otherwise and in the saved contact.')}</p>
          </section>

          <section className={panelClass}>
            <h2 className="mb-4 text-base font-semibold text-gray-900">{at('Contact')}</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={at('Phone')}><input {...text('phone')} type="tel" placeholder="+995 551 14 14 11" className={inputClass} /></Field>
              <Field label="WhatsApp"><input {...text('whatsapp')} type="tel" placeholder="+995 551 14 14 11" className={inputClass} /></Field>
              <Field label={at('E-mail')}><input {...text('email')} type="email" placeholder="contact@cdc.org.ge" className={inputClass} /></Field>
              <Field label={at('Website')}><input {...text('websiteUrl')} type="url" placeholder="https://www.cdc.org.ge/en" className={inputClass} /></Field>
            </div>
          </section>

          <section className={panelClass}>
            <h2 className="mb-4 text-base font-semibold text-gray-900">{at('Social links')}</h2>
            <SocialLinksEditor links={form.socialLinks} onChange={(links) => set('socialLinks', links)} />
          </section>

          <section className={panelClass}>
            <h2 className="mb-4 text-base font-semibold text-gray-900">{at('Look and status')}</h2>
            <div className="grid grid-cols-3 gap-3" role="radiogroup" aria-label={at('Theme')}>
              {NFC_THEMES.map((theme) => {
                const tokens = themeTokens(theme);
                const selected = form.theme === theme;
                return (
                  <button
                    key={theme}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => set('theme', theme)}
                    className={`rounded-xl border-2 p-2 text-center text-sm font-medium ${selected ? 'border-indigo-500 bg-indigo-50 text-indigo-800' : 'border-gray-200 text-gray-700 hover:border-gray-300'}`}
                  >
                    <span className="mb-2 block h-10 rounded-lg" style={{ background: tokens.base, boxShadow: `inset 0 0 0 2px ${theme === 'light' ? '#c7d2fe' : 'rgba(125,211,252,.5)'}` }} />
                    {THEME_NAME[theme]()}
                  </button>
                );
              })}
            </div>
            <label className="mt-5 flex items-center gap-3 text-sm text-gray-800">
              <input type="checkbox" checked={form.isActive} onChange={(e) => set('isActive', e.target.checked)} className="h-4 w-4 rounded border-gray-300 text-indigo-600" />
              <span>{at('Card is active (the link opens). Untick when the card is lost or the person has left.')}</span>
            </label>
          </section>

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
              {saving && <Loader2 size={16} className="animate-spin" />} {current ? at('Save changes') : at('Create card')}
            </button>
            <button type="button" onClick={onClose} className="rounded-lg px-5 py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-100">{at('Close')}</button>
          </div>
        </div>

        <aside ref={asideRef} className="lg:self-start will-change-transform">
          <PhonePreview content={content} qrSvg={qrSvg} />
        </aside>
      </div>
    </form>
  );
}
