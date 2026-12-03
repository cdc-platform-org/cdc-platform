/**
 * @fileoverview The one place an update e-mail leaves the system (Resend).
 *
 * Why not emailService.sendEmail: that helper swallows every error (right for registration, where mail must never
 * break the request) and cannot set headers. An update mail needs the opposite: a failure must THROW so the queue
 * can record it as FAILED and retry it, and the List-Unsubscribe headers must reach the provider. resend v6
 * returns { data, error } instead of throwing, hence the explicit check below.
 *
 * An Idempotency-Key (eventKey + user) is sent too: if a worker dies after the provider accepted the mail but
 * before the row was marked SENT, the retry within 24 h is recognised by Resend and not delivered a second time.
 */
import { Resend } from 'resend';
import { RESEND_API_KEY, EMAIL_FROM } from '../../utils/env';

const resend = RESEND_API_KEY ? new Resend(RESEND_API_KEY) : null;

export interface UpdateEmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  headers: Record<string, string>;
  idempotencyKey: string;
}

export async function sendUpdateEmail(message: UpdateEmailMessage): Promise<void> {
  if (!resend) {
    // Same stance as emailService: without a provider key nothing is delivered. In production that must be
    // visible (the row becomes FAILED and is retried once the key is set); locally it stands in for sending.
    if (process.env.NODE_ENV === 'production') throw new Error('RESEND_API_KEY is not configured.');
    console.log(`[DEV UPDATE EMAIL] To: ${message.to} | Subject: ${message.subject}`);
    return;
  }
  const { error } = await resend.emails.send(
    {
      from: EMAIL_FROM,
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
      headers: message.headers,
    },
    { idempotencyKey: message.idempotencyKey.slice(0, 256) },
  );
  if (error) throw new Error(`${error.name}: ${error.message}`);
}
