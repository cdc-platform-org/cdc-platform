/**
 * @fileoverview Builds one update e-mail (subject, HTML, plain text and the RFC 8058 headers) in the user's language.
 *
 * Every dynamic value (course title, announcement text, user name, URLs) is HTML-escaped: the text comes from
 * admins and trainers, not from us. The footer carries what Gmail/Yahoo bulk-sender rules and the owner require:
 * organisation name, domain, why the user got the mail, a direct "unsubscribe" link, and the same action as a
 * button at the very end. Lives elsewhere: the wording is copy.ts, sending is sender.ts, tokens unsubscribeToken.ts.
 */
import { INTL_TAG, UpdateLocale } from './locales';
import { ORG_DOMAIN, ORG_NAME, UPDATE_COPY } from './copy';
import { FRONTEND_URL, sitePath, unsubscribeApiUrl, unsubscribePageUrl } from './config';
import { signUnsubscribeToken } from './unsubscribeToken';
import { EventContent, UpdateKind } from './events';

export interface BuiltUpdateEmail {
  subject: string;
  html: string;
  text: string;
  headers: Record<string, string>;
}

function esc(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Georgian users get the Georgian text; everyone else gets English when it exists (content is stored in ka + en only). */
function pickText(content: EventContent, locale: UpdateLocale) {
  if (locale === 'ka') return content.ka;
  return { title: content.en.title || content.ka.title, summary: content.en.summary || content.ka.summary };
}

function formatWhen(date: Date, locale: UpdateLocale): string {
  // Explicit parts, not dateStyle/timeStyle: those cannot be combined with timeZoneName (Intl throws a TypeError),
  // and the time zone must be shown because the workshop is held on Tbilisi time.
  return new Intl.DateTimeFormat(INTL_TAG[locale], {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Tbilisi',
    timeZoneName: 'short',
  }).format(date);
}

export function buildUpdateEmail(params: {
  userId: string;
  userName: string;
  locale: UpdateLocale;
  kind: UpdateKind;
  content: EventContent;
  /**
   * When the token counts as issued. The queue passes the row's creation time so that a retry builds a byte-identical
   * mail: Resend's idempotency key only de-duplicates a retry whose payload is unchanged (a different payload under the
   * same key is rejected), and a fresh timestamp in the token would change it every time.
   */
  issuedAtMs?: number;
}): BuiltUpdateEmail {
  const { userId, userName, locale, kind, content, issuedAtMs } = params;
  const copy = UPDATE_COPY[locale];
  const { title, summary } = pickText(content, locale);
  const token = signUnsubscribeToken(userId, issuedAtMs);
  const unsubscribePage = unsubscribePageUrl(token, locale);
  const ctaUrl = `${FRONTEND_URL}${sitePath(content.path, locale)}`;
  const kindLabel = copy.kind[kind];
  const ctaLabel = copy.cta[kind];
  const when = content.startsAt ? formatWhen(content.startsAt, locale) : null;
  const greeting = `${copy.hello}, ${userName.trim().slice(0, 60)}`;

  const subject = `${kindLabel}: ${title}`.slice(0, 160);

  const html = `<!DOCTYPE html>
<html lang="${locale}">
  <body style="margin:0;padding:0;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;width:100%;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;">
            <tr>
              <td style="background:linear-gradient(135deg,#06b6d4,#7c3aed);padding:24px 32px;">
                <span style="color:#ffffff;font-weight:900;font-size:18px;letter-spacing:0.05em;">CDC</span>
              </td>
            </tr>
            <tr>
              <td style="padding:32px;">
                <p style="margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#7c3aed;">${esc(kindLabel)}</p>
                <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#0f172a;">${esc(title)}</h1>
                <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#475569;">${esc(greeting)},</p>
                ${summary ? `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#475569;">${esc(summary)}</p>` : ''}
                ${when ? `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#0f172a;"><strong>${esc(copy.when)}:</strong> ${esc(when)}</p>` : ''}
                <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:24px;">
                  <tr>
                    <td style="border-radius:10px;background:linear-gradient(135deg,#06b6d4,#2563eb);">
                      <a href="${esc(ctaUrl)}" style="display:inline-block;padding:12px 28px;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;border-radius:10px;">${esc(ctaLabel)}</a>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px;background:#f8fafc;border-top:1px solid #e2e8f0;">
                <p style="margin:0 0 4px;font-size:12px;font-weight:700;color:#334155;">${esc(ORG_NAME)}</p>
                <p style="margin:0 0 12px;font-size:12px;color:#64748b;"><a href="${esc(FRONTEND_URL)}" style="color:#64748b;">${esc(ORG_DOMAIN)}</a></p>
                <p style="margin:0 0 8px;font-size:11px;line-height:1.6;color:#64748b;">${esc(copy.reason)} <a href="${esc(unsubscribePage)}" style="color:#7c3aed;">${esc(copy.unsubscribeLink)}</a></p>
                <p style="margin:0 0 16px;font-size:11px;line-height:1.6;color:#94a3b8;">${esc(copy.systemNote)}</p>
                <a href="${esc(unsubscribePage)}" style="display:inline-block;padding:8px 18px;border:1px solid #cbd5e1;border-radius:8px;color:#475569;text-decoration:none;font-size:12px;font-weight:600;">${esc(copy.unsubscribeButton)}</a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = [
    kindLabel.toUpperCase(),
    title,
    '',
    `${greeting},`,
    summary,
    when ? `${copy.when}: ${when}` : '',
    '',
    `${ctaLabel}: ${ctaUrl}`,
    '',
    '--',
    ORG_NAME,
    `${ORG_DOMAIN} (${FRONTEND_URL})`,
    copy.reason,
    copy.systemNote,
    `${copy.unsubscribeLink}: ${unsubscribePage}`,
  ]
    .filter((line, index, all) => line !== '' || all[index - 1] !== '')
    .join('\n');

  return {
    subject,
    html,
    text,
    // RFC 8058: the header URL is called with POST by the mail client, with no login. The body link above goes to
    // the confirmation page instead, so a link scanner opening it cannot unsubscribe anyone.
    headers: {
      'List-Unsubscribe': `<${unsubscribeApiUrl(token)}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };
}
