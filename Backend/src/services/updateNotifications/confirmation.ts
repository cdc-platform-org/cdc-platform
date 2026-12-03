/**
 * @fileoverview Double opt-in for update e-mails. Ticking "send me updates" (at registration or in settings) does NOT
 * switch them on: it sends one "please confirm" mail to the account's address, and updates switch on only when the
 * link in that mail is confirmed. Registration does not verify the address, so without this anyone could sign a
 * stranger's address up for our mailings, and the stored consent would be false.
 *
 * Exports: requestUpdatesConfirmation (send the mail, throttled), confirmUpdates (the link was confirmed),
 * buildConfirmEmail (exported for tests). Lives elsewhere: tokens unsubscribeToken.ts (CONFIRM_PURPOSE), the
 * on/off write preferences.ts, the routes routes/updateEmails.ts, the page Frontend/pages/confirm-updates.tsx.
 */
import { prisma } from '../../lib/prisma';
import { ORG_DOMAIN, ORG_NAME } from './copy';
import { FRONTEND_URL, confirmPageUrl } from './config';
import { UpdateLocale, resolveUpdateLocale } from './locales';
import { EmailUpdatesState, setEmailUpdates } from './preferences';
import { canSendUpdateEmails, sendUpdateEmail } from './sender';
import { signConfirmToken } from './unsubscribeToken';

/** At most one confirmation mail per account in this window (repeated clicks, scripted abuse of the toggle). */
export const CONFIRM_RESEND_MS = 10 * 60 * 1000;

interface ConfirmCopy {
  subject: string;
  hello: string;
  body: string;
  button: string;
  ignore: string;
}

const CONFIRM_COPY: Record<UpdateLocale, ConfirmCopy> = {
  ka: {
    subject: 'დაადასტურეთ სიახლეების გამოწერა',
    hello: 'გამარჯობა',
    body: 'ვიღაცამ (იმედია, თქვენ) მოითხოვა, რომ ამ მისამართზე მიიღოთ წერილები ახალი კურსების, ვორქშოპებისა და პლატფორმის სიახლეების შესახებ. გამოწერა ჩაირთვება მხოლოდ მაშინ, როცა ქვემოთ ღილაკს დააჭერთ.',
    button: 'გამოწერის დადასტურება',
    ignore: 'თუ ეს თქვენ არ მოგითხოვიათ, უბრალოდ უგულებელყავით ეს წერილი: მეტ სიახლეს არ გამოგიგზავნით.',
  },
  en: {
    subject: 'Confirm your subscription to updates',
    hello: 'Hello',
    body: 'Someone (hopefully you) asked to receive emails at this address about new courses, workshops and platform updates. The subscription starts only when you press the button below.',
    button: 'Confirm subscription',
    ignore: 'If this was not you, simply ignore this email: we will not send you any updates.',
  },
  de: {
    subject: 'Bestätigen Sie Ihr Abonnement für Neuigkeiten',
    hello: 'Hallo',
    body: 'Jemand (hoffentlich Sie) möchte an diese Adresse E-Mails über neue Kurse, Workshops und Plattform-Updates erhalten. Das Abonnement beginnt erst, wenn Sie unten auf die Schaltfläche klicken.',
    button: 'Abonnement bestätigen',
    ignore: 'Wenn Sie das nicht waren, ignorieren Sie diese E-Mail einfach: Sie erhalten keine Neuigkeiten von uns.',
  },
  fr: {
    subject: 'Confirmez votre abonnement aux actualités',
    hello: 'Bonjour',
    body: 'Quelqu’un (vous, nous l’espérons) a demandé à recevoir à cette adresse des e-mails sur les nouveaux cours, ateliers et mises à jour de la plateforme. L’abonnement ne commence que lorsque vous cliquez sur le bouton ci-dessous.',
    button: 'Confirmer l’abonnement',
    ignore: 'Si ce n’était pas vous, ignorez simplement cet e-mail : nous ne vous enverrons aucune actualité.',
  },
  es: {
    subject: 'Confirma tu suscripción a las novedades',
    hello: 'Hola',
    body: 'Alguien (esperamos que tú) ha pedido recibir en esta dirección correos sobre nuevos cursos, talleres y novedades de la plataforma. La suscripción solo empieza cuando pulses el botón de abajo.',
    button: 'Confirmar suscripción',
    ignore: 'Si no has sido tú, ignora este correo: no te enviaremos novedades.',
  },
  tr: {
    subject: 'Güncellemeler aboneliğinizi onaylayın',
    hello: 'Merhaba',
    body: 'Birisi (umarız siz) bu adrese yeni kurslar, atölyeler ve platform güncellemeleri hakkında e-posta almak istedi. Abonelik yalnızca aşağıdaki düğmeye bastığınızda başlar.',
    button: 'Aboneliği onayla',
    ignore: 'Bu siz değilseniz bu e-postayı yok sayın: size güncelleme göndermeyeceğiz.',
  },
  az: {
    subject: 'Yeniliklərə abunəliyinizi təsdiqləyin',
    hello: 'Salam',
    body: 'Kimsə (ümid edirik ki, siz) bu ünvana yeni kurslar, seminarlar və platforma yenilikləri barədə məktublar almaq istədi. Abunəlik yalnız aşağıdakı düyməni basdıqda başlayır.',
    button: 'Abunəliyi təsdiqlə',
    ignore: 'Bunu siz etməmisinizsə, bu məktubu sadəcə nəzərə almayın: sizə yenilik göndərməyəcəyik.',
  },
  hy: {
    subject: 'Հաստատեք նորությունների բաժանորդագրությունը',
    hello: 'Բարև',
    body: 'Ինչ-որ մեկը (հուսով ենք՝ դուք) խնդրել է այս հասցեով ստանալ նամակներ նոր դասընթացների, սեմինարների և հարթակի նորությունների մասին։ Բաժանորդագրությունը կսկսվի միայն այն ժամանակ, երբ սեղմեք ստորև կոճակը։',
    button: 'Հաստատել բաժանորդագրությունը',
    ignore: 'Եթե դա դուք չէիք, պարզապես անտեսեք այս նամակը. մենք ձեզ նորություններ չենք ուղարկի։',
  },
  uk: {
    subject: 'Підтвердіть підписку на новини',
    hello: 'Вітаємо',
    body: 'Хтось (сподіваємося, ви) попросив надсилати на цю адресу листи про нові курси, воркшопи та оновлення платформи. Підписка почнеться лише тоді, коли ви натиснете кнопку нижче.',
    button: 'Підтвердити підписку',
    ignore: 'Якщо це були не ви, просто проігноруйте цей лист: ми не надсилатимемо вам новин.',
  },
};

function esc(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * The greeting deliberately does NOT use the account name: the name is whatever the person who registered typed,
 * and this mail goes to an address that has not confirmed anything yet (it must not carry a stranger's text).
 */
export function buildConfirmEmail(token: string, locale: UpdateLocale): { subject: string; html: string; text: string } {
  const copy = CONFIRM_COPY[locale];
  const url = confirmPageUrl(token, locale);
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
                <h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;color:#0f172a;">${esc(copy.subject)}</h1>
                <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#475569;">${esc(copy.hello)},</p>
                <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#475569;">${esc(copy.body)}</p>
                <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:24px;">
                  <tr>
                    <td style="border-radius:10px;background:linear-gradient(135deg,#06b6d4,#2563eb);">
                      <a href="${esc(url)}" style="display:inline-block;padding:12px 28px;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;border-radius:10px;">${esc(copy.button)}</a>
                    </td>
                  </tr>
                </table>
                <p style="margin:24px 0 0;font-size:12px;line-height:1.6;color:#64748b;">${esc(copy.ignore)}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px;background:#f8fafc;border-top:1px solid #e2e8f0;">
                <p style="margin:0 0 4px;font-size:12px;font-weight:700;color:#334155;">${esc(ORG_NAME)}</p>
                <p style="margin:0;font-size:12px;color:#64748b;"><a href="${esc(FRONTEND_URL)}" style="color:#64748b;">${esc(ORG_DOMAIN)}</a></p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
  const text = [copy.subject, '', `${copy.hello},`, copy.body, '', `${copy.button}: ${url}`, '', copy.ignore, '', '--', ORG_NAME, `${ORG_DOMAIN} (${FRONTEND_URL})`].join('\n');
  return { subject: copy.subject, html, text };
}

export type ConfirmRequestOutcome = 'sent' | 'already_on' | 'throttled' | 'unavailable' | 'not_found';

/**
 * Sends the "please confirm" mail to the account's own address. Never throws: registration and the settings toggle
 * must not fail because the mail provider is down; the user can simply ask again later.
 */
export async function requestUpdatesConfirmation(userId: string, locale?: string | null): Promise<ConfirmRequestOutcome> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, emailUpdatesOptIn: true, preferredLocale: true, isBanned: true, deletionRequestedAt: true, dataPurgedAt: true },
  });
  if (!user || user.isBanned || user.deletionRequestedAt || user.dataPurgedAt) return 'not_found';
  if (user.emailUpdatesOptIn) return 'already_on';
  if (!canSendUpdateEmails()) {
    console.warn('[updateNotifications] RESEND_API_KEY is not set: no confirmation mail sent.');
    return 'unavailable';
  }
  const now = new Date();
  // Atomic throttle: only one request in the window wins the right to send (two quick clicks send one mail).
  const claim = await prisma.user.updateMany({
    where: {
      id: userId,
      OR: [{ emailUpdatesConfirmSentAt: null }, { emailUpdatesConfirmSentAt: { lt: new Date(now.getTime() - CONFIRM_RESEND_MS) } }],
    },
    data: { emailUpdatesConfirmSentAt: now, ...(locale ? { preferredLocale: resolveUpdateLocale(locale) } : {}) },
  });
  if (claim.count === 0) return 'throttled';

  const mailLocale = resolveUpdateLocale(locale ?? user.preferredLocale);
  const token = signConfirmToken(userId, now.getTime());
  const mail = buildConfirmEmail(token, mailLocale);
  try {
    await sendUpdateEmail({ to: user.email, ...mail, headers: {}, idempotencyKey: `confirm:${userId}:${now.getTime()}` });
    return 'sent';
  } catch (err) {
    // Release the throttle so the user can try again at once instead of waiting 10 minutes for a mail that never left.
    await prisma.user.updateMany({ where: { id: userId, emailUpdatesConfirmSentAt: now }, data: { emailUpdatesConfirmSentAt: null } });
    console.error('[updateNotifications] confirmation mail failed:', (err as Error).message);
    return 'unavailable';
  }
}

export type ConfirmOutcome = { ok: true; state: EmailUpdatesState } | { ok: false; reason: 'not_found' | 'superseded' };

/**
 * The confirmation link was pressed. A link issued BEFORE the user's last unsubscribe is refused: an old
 * confirmation mail must not undo a later "stop sending me updates".
 */
export async function confirmUpdates(userId: string, issuedAtMs: number): Promise<ConfirmOutcome> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { emailUpdatesUnsubscribedAt: true, isBanned: true, deletionRequestedAt: true, dataPurgedAt: true } });
  if (!user || user.isBanned || user.deletionRequestedAt || user.dataPurgedAt) return { ok: false, reason: 'not_found' };
  // iat has second precision: compare at that precision too.
  if (user.emailUpdatesUnsubscribedAt && Math.floor(user.emailUpdatesUnsubscribedAt.getTime() / 1000) * 1000 > issuedAtMs) {
    return { ok: false, reason: 'superseded' };
  }
  const state = await setEmailUpdates(userId, true);
  return state ? { ok: true, state } : { ok: false, reason: 'not_found' };
}
