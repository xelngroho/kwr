import { env } from '../config/env';
import { AppError } from './errors';

export interface Mail { to: string; subject: string; html: string; text: string }

export const mailConfigured = (): boolean => !!env.RESEND_API_KEY && !!env.MAIL_FROM;

/** Sends through the Resend HTTP API (no SDK needed). In development without keys the message is printed instead. */
export async function sendMail(m: Mail): Promise<void> {
  if (!mailConfigured()) {
    if (env.NODE_ENV === 'production') throw new AppError(503, 'MAIL_NOT_CONFIGURED', 'Pengiriman email belum diatur. Hubungi developer KAWREXAM.');
    console.warn(`[mail:dev] to=${m.to}\n${m.subject}\n${m.text}`);
    return;
  }
  let res: Response;
  try {
    res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.MAIL_FROM, to: [m.to], subject: m.subject, html: m.html, text: m.text }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new AppError(502, 'MAIL_FAILED', 'Email tidak terkirim. Coba lagi sebentar.');
  }
  if (!res.ok) {
    // The body explains setup problems (unverified domain, bad key). It never contains the OTP, which is not logged.
    console.error('[mail] Resend rejected the message:', res.status, (await res.text().catch(() => '')).slice(0, 300));
    throw new AppError(502, 'MAIL_FAILED', 'Email tidak terkirim. Coba lagi sebentar.');
  }
}
