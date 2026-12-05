// ============================================================================
// Sending emails (verification and password-reset codes).
//
// Uses Brevo's free email API (300 emails a day) when these are set:
//   BREVO_API_KEY   the API key from Brevo (SMTP & API → API keys)
//   MAIL_FROM       a sender address you verified in Brevo
//   MAIL_FROM_NAME  optional, defaults to "Mech Siege"
// On a local dev machine without them, codes are printed in the server log.
// ============================================================================
import { HttpError } from './game.ts';

export interface Mailer {
  name: string;
  enabled: boolean;
  send(to: string, subject: string, text: string, html: string): Promise<void>;
}

export function makeMailer(): Mailer {
  const key = process.env.BREVO_API_KEY, from = process.env.MAIL_FROM;
  if (key && from) {
    const fromName = process.env.MAIL_FROM_NAME || 'Mech Siege';
    return {
      name: 'brevo', enabled: true,
      async send(to, subject, text, html) {
        const res = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: { 'api-key': key, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ sender: { name: fromName, email: from }, to: [{ email: to }], subject, textContent: text, htmlContent: html }),
        }).catch(() => null);
        if (!res || !res.ok) {
          console.error('[mail] Brevo send failed', res?.status, res ? (await res.text().catch(() => '')).slice(0, 300) : 'network error');
          throw new HttpError(502, 'We could not send the email right now. Please try again later.');
        }
      },
    };
  }
  const devMachine = !process.env.RENDER && process.env.NODE_ENV !== 'production';
  if (devMachine) {
    return {
      name: 'server log (dev only)', enabled: true,
      async send(to, subject, text) { console.log(`[mail:dev] to ${to}: ${subject}\n${text}`); },
    };
  }
  return { name: 'off', enabled: false, async send() { throw new HttpError(503, 'Email is not set up on this server yet.'); } };
}
