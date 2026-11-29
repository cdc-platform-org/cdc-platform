// The NFC business card face: header logo, portrait ring, name, one-tap action buttons, QR dialog.
// One component for two hosts: the public page /c/<token> (variant "page", full screen, live links) and the admin
// live preview (variant "preview", inert links, sits inside a phone frame). No header/footer of the site, no AI.
// Data fetching, the tap beacon and the language switch live in pages/c/[secretToken].tsx.
import { MouseEvent, ReactNode, useEffect, useState } from 'react';
import { Globe, Mail, MessageCircle, Phone, QrCode, UserPlus, X } from 'lucide-react';
import SocialIcon from './SocialIcon';
import { themeTokens, ThemeTokens } from './themes';
import { availableLanguages, displayUrl, initials, mailHref, pickText, safeHref, socialText, telHref, waHref } from './cardUtils';
import type { NfcCardContent, NfcCardLabels } from './types';

export interface NfcCardViewProps {
  card: NfcCardContent;
  labels: NfcCardLabels;
  /** Language of the card text ('ka' shows the Georgian twins when present). */
  lang: string;
  onLanguageChange?: (lang: string) => void;
  /** SVG markup of the QR code (server-generated); without it the QR button is hidden. */
  qrSvg?: string | null;
  /** Absolute URL of the .vcf endpoint; without it "Save to Contacts" is shown but inert. */
  vcardUrl?: string | null;
  variant?: 'page' | 'preview';
}

const LOGO_SRC = '/images/nfc/cdc-logo-neon.webp';
// The cropped logo is a dark rectangle; fading all four edges (two linear masks intersected) lets it melt into the page.
const LOGO_FADE = {
  WebkitMaskImage: 'linear-gradient(to right,transparent,#000 14%,#000 86%,transparent), linear-gradient(to bottom,transparent,#000 12%,#000 82%,transparent)',
  WebkitMaskComposite: 'source-in',
  maskImage: 'linear-gradient(to right,transparent,#000 14%,#000 86%,transparent), linear-gradient(to bottom,transparent,#000 12%,#000 82%,transparent)',
  maskComposite: 'intersect',
} as const;

function NeonBackdrop() {
  const line = 'rgba(168,85,247,0.34)';
  const grid = `linear-gradient(${line} 1px, transparent 1px), linear-gradient(90deg, ${line} 1px, transparent 1px)`;
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <div
        className="absolute inset-x-[-20%] top-0 h-[34%]"
        style={{ backgroundImage: grid, backgroundSize: '44px 44px', transform: 'perspective(380px) rotateX(-38deg)', transformOrigin: '50% 0', WebkitMaskImage: 'linear-gradient(to bottom,#000,transparent)', maskImage: 'linear-gradient(to bottom,#000,transparent)' }}
      />
      <div
        className="absolute inset-x-[-40%] bottom-0 h-[40%]"
        style={{
          backgroundImage: `${grid}, linear-gradient(to top, rgba(37,66,235,0.6), rgba(79,29,160,0))`,
          backgroundSize: '56px 56px, 56px 56px, 100% 100%',
          transform: 'perspective(360px) rotateX(62deg)',
          transformOrigin: '50% 100%',
          WebkitMaskImage: 'linear-gradient(to top,#000,transparent 96%)',
          maskImage: 'linear-gradient(to top,#000,transparent 96%)',
        }}
      />
      <div
        className="absolute inset-0 opacity-80"
        style={{
          backgroundImage:
            'radial-gradient(circle at 12% 18%, rgba(103,232,249,.9) 0 1.2px, transparent 2px), radial-gradient(circle at 86% 26%, rgba(232,121,249,.8) 0 1.2px, transparent 2px), radial-gradient(circle at 70% 60%, rgba(103,232,249,.7) 0 1px, transparent 2px), radial-gradient(circle at 20% 72%, rgba(165,180,252,.8) 0 1px, transparent 2px), radial-gradient(circle at 92% 82%, rgba(103,232,249,.8) 0 1.4px, transparent 2px)',
        }}
      />
    </div>
  );
}

interface RowProps {
  t: ThemeTokens;
  href: string;
  icon: ReactNode;
  label: string;
  external?: boolean;
  inert: boolean;
}

/** One glass button: 56 px tall (comfortable for a thumb), icon badge on the left, text truncates instead of wrapping. */
function ActionRow({ t, href, icon, label, external, inert }: RowProps) {
  const block = inert ? (e: MouseEvent) => e.preventDefault() : undefined;
  return (
    <a
      href={href}
      onClick={block}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      className="flex min-h-[56px] w-full items-center gap-4 rounded-2xl px-4 py-2 text-left no-underline transition active:scale-[0.99]"
      style={t.glass}
    >
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl" style={t.iconBadge}>{icon}</span>
      <span className="min-w-0 flex-1 truncate text-[17px] font-medium" style={t.glassText}>{label}</span>
    </a>
  );
}

function QrDialog({ t, labels, qrSvg, onClose, variant }: { t: ThemeTokens; labels: NfcCardLabels; qrSvg: string; onClose: () => void; variant: 'page' | 'preview' }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      className={`${variant === 'page' ? 'fixed' : 'absolute'} inset-0 z-50 flex items-center justify-center bg-black/70 p-5`}
      role="dialog"
      aria-modal="true"
      aria-label={labels.qrTitle}
      onClick={onClose}
    >
      <div className="relative w-full max-w-[320px] rounded-3xl p-5 text-center" style={t.modal} onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={onClose} aria-label={labels.close} className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full" style={t.glass}>
          <X size={18} aria-hidden="true" />
        </button>
        <h2 className="mx-6 text-base font-semibold">{labels.qrTitle}</h2>
        {/* The SVG is produced by our own server (qrcode library) from the card link, never from user input. */}
        <div className="mx-auto mt-4 rounded-2xl bg-white p-2 [&>svg]:block [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: qrSvg }} />
        <p className="mt-3 text-sm" style={t.muted}>{labels.qrHint}</p>
      </div>
    </div>
  );
}

export default function NfcCardView({ card, labels, lang, onLanguageChange, qrSvg, vcardUrl, variant = 'page' }: NfcCardViewProps) {
  const t = themeTokens(card.theme);
  const inert = variant === 'preview';
  const [qrOpen, setQrOpen] = useState(false);

  const name = pickText(card.fullName, card.fullNameKa, lang);
  const title = pickText(card.jobTitle, card.jobTitleKa, lang);
  const bio = pickText(card.bio, card.bioKa, lang);
  const languages = availableLanguages(card);
  const website = safeHref(card.websiteUrl);
  const lightLogo = card.theme === 'light';

  return (
    <div
      lang={lang}
      className={`relative w-full overflow-hidden ${variant === 'page' ? 'min-h-screen' : ''}`}
      style={{ ...t.page, ...(variant === 'page' ? { minHeight: '100dvh' } : {}) }}
    >
      {t.grid && <NeonBackdrop />}
      <div className="relative z-10 mx-auto flex w-full max-w-[460px] flex-col items-center px-5 pb-10 pt-5">
        {languages.length > 1 && onLanguageChange && (
          <div className="flex gap-1 self-end rounded-full p-1" style={t.glass} role="group" aria-label="Language">
            {languages.map((code) => (
              <button
                key={code}
                type="button"
                aria-pressed={code === lang}
                onClick={() => onLanguageChange(code)}
                className="min-w-[44px] rounded-full px-3 py-1.5 text-xs font-bold tracking-wide"
                style={code === lang ? t.primary : t.glassText}
              >
                {code.toUpperCase()}
              </button>
            ))}
          </div>
        )}

        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={LOGO_SRC}
          alt="Center of Digital Careers (CDC)"
          width={420}
          height={207}
          className={`mt-1 h-auto w-[78%] max-w-[330px] ${lightLogo ? 'rounded-2xl' : ''}`}
          style={lightLogo ? { background: '#0b0726' } : LOGO_FADE}
        />

        <div className="mt-3 rounded-full p-[5px]" style={t.ring}>
          <div className="h-[172px] w-[172px] overflow-hidden rounded-full" style={{ background: t.ringInner, border: `4px solid ${t.ringInner}` }}>
            {card.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={card.avatarUrl} alt={name} width={172} height={172} decoding="async" referrerPolicy="no-referrer" className="h-full w-full rounded-full object-cover" />
            ) : (
              <div className="grid h-full w-full place-items-center rounded-full text-5xl font-bold" style={{ ...t.iconBadge, boxShadow: 'none' }} aria-hidden="true">
                {initials(name)}
              </div>
            )}
          </div>
        </div>

        <h1 className="mt-5 text-center text-[34px] font-bold leading-tight" style={t.name}>{name}</h1>
        <p className="mt-1 text-center text-xl font-medium leading-snug" style={t.title}>{title}</p>
        {card.organization && <p className="mt-1 text-center text-sm" style={t.muted}>{card.organization}</p>}
        {bio && <p className="mt-3 max-w-[380px] text-center text-sm leading-relaxed" style={t.muted}>{bio}</p>}

        <div className="mt-6 flex w-full flex-col gap-3">
          <a
            href={vcardUrl || '#'}
            onClick={vcardUrl && !inert ? undefined : (e) => e.preventDefault()}
            className="flex min-h-[64px] w-full items-center justify-center gap-3 rounded-2xl px-4 py-2 text-center no-underline transition active:scale-[0.99]"
            style={t.primary}
          >
            <UserPlus size={26} aria-hidden="true" />
            <span className="flex flex-col items-start leading-tight">
              <span className="text-[18px] font-bold">{labels.saveToContacts}</span>
              <span className="text-xs font-medium opacity-85">{labels.saveToContactsAlt}</span>
            </span>
          </a>

          {card.phone && <ActionRow t={t} inert={inert} href={telHref(card.phone)} icon={<Phone size={22} aria-hidden="true" />} label={card.phone} />}
          {card.email && <ActionRow t={t} inert={inert} href={mailHref(card.email)} icon={<Mail size={22} aria-hidden="true" />} label={card.email} />}
          {website && <ActionRow t={t} inert={inert} external href={website} icon={<Globe size={22} aria-hidden="true" />} label={displayUrl(website)} />}
          {card.whatsapp && <ActionRow t={t} inert={inert} external href={waHref(card.whatsapp)} icon={<MessageCircle size={22} aria-hidden="true" />} label={`${labels.whatsapp} · ${card.whatsapp}`} />}
          {card.socialLinks.map((link) => {
            const href = safeHref(link.url);
            return href ? <ActionRow key={link.id} t={t} inert={inert} external href={href} icon={<SocialIcon kind={link.kind} />} label={socialText(link)} /> : null;
          })}

          {qrSvg ? (
            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="flex min-h-[56px] w-full items-center gap-4 rounded-2xl px-4 py-2 text-left transition active:scale-[0.99]"
              style={t.glass}
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl" style={t.iconBadge}><QrCode size={22} aria-hidden="true" /></span>
              <span className="min-w-0 flex-1 truncate text-[17px] font-medium" style={t.glassText}>{labels.showQr}</span>
            </button>
          ) : null}
        </div>

        <p className="mt-8 text-[11px] uppercase tracking-[0.2em] opacity-60" style={t.muted}>{labels.digitalCard}</p>
      </div>

      {qrOpen && qrSvg ? <QrDialog t={t} labels={labels} qrSvg={qrSvg} onClose={() => setQrOpen(false)} variant={variant} /> : null}
    </div>
  );
}
