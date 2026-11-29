import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type { OtpPurpose } from '@prisma/client';
import { env } from '../config/env';
import { prisma } from './db';
import { AppError } from './errors';
import { sendMail } from './mailer';

const TTL_MS = 10 * 60_000;
const COOLDOWN_MS = 60_000; // between two sends to the same admin
const MAX_ATTEMPTS = 5;     // wrong tries per code
const MAX_PER_HOUR = 5;

/** Keyed hash for a sign-up code, bound to the pending registration it belongs to. */
export const hashRegistrationCode = (pendingId: string, code: string) => hashCode(pendingId, 'REGISTER', code);

export const newOtpCode = (): string => String(randomInt(0, 1_000_000)).padStart(6, '0');

const hashCode = (adminId: string, purpose: OtpPurpose, code: string) =>
  createHmac('sha256', env.CODE_HASH_PEPPER).update(`${adminId}:${purpose}:${code}`).digest('hex');

/** rina@school.id -> r•••@school.id (the address is shown on the verification step, so it is partly hidden). */
export function maskEmail(email: string): string {
  const [user, domain = ''] = email.split('@');
  return `${user.slice(0, 1)}${'•'.repeat(Math.max(1, Math.min(4, user.length - 1)))}@${domain}`;
}

const PURPOSE_TEXT: Record<OtpPurpose, string> = {
  LOGIN: 'Seseorang sedang masuk ke dasbor admin KAWREXAM dengan email ini. Jika itu kamu, masukkan kode berikut.',
  ENABLE: 'Masukkan kode ini untuk mengaktifkan verifikasi lewat email di akun KAWREXAM-mu.',
  DISABLE: 'Masukkan kode ini untuk mematikan verifikasi lewat email di akun KAWREXAM-mu.',
  REGISTER: 'Masukkan kode ini untuk menyelesaikan pendaftaran sekolahmu di KAWREXAM.',
};

export function otpMail(name: string, code: string, purpose: OtpPurpose) {
  const intro = PURPOSE_TEXT[purpose];
  const text = `Halo ${name},\n\n${intro}\n\nKode: ${code}\nBerlaku 10 menit dan hanya bisa dipakai sekali.\n\nJangan berikan kode ini kepada siapa pun, termasuk tim KAWREXAM. Jika kamu tidak memintanya, abaikan email ini dan ganti kata sandimu.`;
  const html = `<div style="font-family:system-ui,Segoe UI,Arial,sans-serif;max-width:28rem;margin:auto;padding:24px;color:#07202f">
<p style="font-size:18px;font-weight:700;margin:0 0 12px">KAWREXAM</p>
<p>Halo ${escapeHtml(name)},</p><p>${intro}</p>
<p style="font-size:32px;font-weight:700;letter-spacing:8px;background:#eef6fb;border-radius:12px;padding:14px 0;text-align:center;margin:16px 0">${code}</p>
<p style="color:#5b6b7c;font-size:14px">Berlaku 10 menit dan hanya bisa dipakai sekali. Jangan berikan kode ini kepada siapa pun, termasuk tim KAWREXAM. Jika kamu tidak memintanya, abaikan email ini dan ganti kata sandimu.</p></div>`;
  return { subject: 'Kode verifikasi KAWREXAM', text, html };
}
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** Sends a fresh code and retires older unused ones. Throws OTP_COOLDOWN / OTP_LIMIT when asked too often. */
export async function sendEmailOtp(admin: { id: string; email: string; name: string }, purpose: OtpPurpose): Promise<void> {
  const now = Date.now();
  const recent = await prisma.emailOtp.findMany({
    where: { adminId: admin.id, createdAt: { gte: new Date(now - 3_600_000) } },
    orderBy: { createdAt: 'desc' }, select: { createdAt: true },
  });
  if (recent[0] && now - recent[0].createdAt.getTime() < COOLDOWN_MS) {
    const wait = Math.ceil((COOLDOWN_MS - (now - recent[0].createdAt.getTime())) / 1000);
    throw new AppError(429, 'OTP_COOLDOWN', `Tunggu ${wait} detik sebelum meminta kode lagi.`);
  }
  if (recent.length >= MAX_PER_HOUR) throw new AppError(429, 'OTP_LIMIT', 'Terlalu banyak permintaan kode. Coba lagi dalam satu jam.');

  const code = newOtpCode();
  await prisma.emailOtp.updateMany({ where: { adminId: admin.id, purpose, consumedAt: null }, data: { consumedAt: new Date() } });
  const row = await prisma.emailOtp.create({ data: { adminId: admin.id, purpose, codeHash: hashCode(admin.id, purpose, code), expiresAt: new Date(now + TTL_MS) } });
  try {
    await sendMail({ to: admin.email, ...otpMail(admin.name, code, purpose) });
  } catch (e) {
    await prisma.emailOtp.delete({ where: { id: row.id } }).catch(() => undefined); // a failed send must not burn the cooldown
    throw e;
  }
}

/** True once, for the newest live code of this purpose. Wrong guesses count toward a per-code limit. */
export async function verifyEmailOtp(adminId: string, purpose: OtpPurpose, code: string): Promise<boolean> {
  if (!/^\d{6}$/.test(code)) return false;
  const row = await prisma.emailOtp.findFirst({
    where: { adminId, purpose, consumedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' },
  });
  if (!row || row.attempts >= MAX_ATTEMPTS) return false;
  const a = Buffer.from(row.codeHash), b = Buffer.from(hashCode(adminId, purpose, code));
  if (a.length === b.length && timingSafeEqual(a, b)) {
    // updateMany with consumedAt:null makes the use atomic: two parallel requests cannot both succeed.
    return (await prisma.emailOtp.updateMany({ where: { id: row.id, consumedAt: null }, data: { consumedAt: new Date() } })).count === 1;
  }
  await prisma.emailOtp.update({ where: { id: row.id }, data: { attempts: { increment: 1 } } });
  return false;
}
