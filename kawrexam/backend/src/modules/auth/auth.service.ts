import { env } from '../../config/env';
import { activationCodeHint, hashActivationCode } from '../../lib/crypto';
import { prisma } from '../../lib/db';
import { badRequest, unauthorized } from '../../lib/errors';
import { burnPasswordCheck, hashPassword, verifyPassword } from '../../lib/password';
import { audit } from '../../lib/audit';
import { clearFailures, lockRemainingMs, lockedError, registerFailure } from '../../lib/lockout';
import { hashRegistrationCode, maskEmail, newOtpCode, otpMail, sendEmailOtp, verifyEmailOtp } from '../../lib/emailOtp';
import { mailConfigured, sendMail } from '../../lib/mailer';
import { timingSafeEqual } from 'node:crypto';
import { consumeRecoveryCode, decryptSecret, signMfaToken, verifyMfaToken, verifyTotp } from '../../lib/totp';
import { AppError } from '../../lib/errors';
import { issueSession, type SessionMeta } from './tokens';

const INVALID_LOGIN = () => unauthorized('INVALID_CREDENTIALS', 'Email or password is incorrect.');

export async function loginDeveloper(email: string, password: string, meta: SessionMeta) {
  const dev = await prisma.developer.findUnique({ where: { email: email.toLowerCase() } });
  if (!dev) {
    await burnPasswordCheck(password);
    throw INVALID_LOGIN();
  }
  const left = lockRemainingMs(dev.lockedUntil);
  if (left > 0) {
    await burnPasswordCheck(password);
    await audit({ actorType: 'DEVELOPER', actorId: dev.id, action: 'developer.login.blocked_locked', ip: meta.ip });
    throw lockedError('developer', left);
  }
  if (!(await verifyPassword(dev.passwordHash, password)) || !dev.isActive) {
    await registerFailure('developer', dev.id, dev);
    throw INVALID_LOGIN();
  }
  await clearFailures('developer', dev.id);
  await audit({ actorType: 'DEVELOPER', actorId: dev.id, action: 'developer.login', ip: meta.ip });
  return issueSession({ type: 'DEVELOPER', id: dev.id }, meta);
}

/** Step 1. Returns a session, or an MFA challenge when the administrator has two-step verification on. */
export async function loginAdmin(email: string, password: string, meta: SessionMeta) {
  const admin = await prisma.administrator.findUnique({ where: { email: email.toLowerCase() } });
  if (!admin) {
    await burnPasswordCheck(password);
    throw INVALID_LOGIN();
  }
  const left = lockRemainingMs(admin.lockedUntil);
  if (left > 0) {
    await burnPasswordCheck(password);
    await audit({ actorType: 'ADMIN', actorId: admin.id, action: 'admin.login.blocked_locked', ip: meta.ip });
    throw lockedError('admin', left);
  }
  if (!(await verifyPassword(admin.passwordHash, password))) {
    await registerFailure('admin', admin.id, admin);
    await audit({ actorType: 'ADMIN', actorId: admin.id, action: 'admin.login.failed', ip: meta.ip });
    throw INVALID_LOGIN();
  }
  if (admin.status !== 'ACTIVE') throw unauthorized('ACCOUNT_SUSPENDED', 'This account is suspended. Contact the developer.');
  if (admin.totpEnabled || admin.emailOtpEnabled) {
    // Failures are cleared only after the second step. With an authenticator app the code is already on the phone;
    // with email only, send it now. A failed send does not block sign-in: recovery codes still work.
    let emailSent = false;
    if (admin.emailOtpEnabled && !admin.totpEnabled) {
      try { await sendEmailOtp(admin, 'LOGIN'); emailSent = true; }
      catch (e) { emailSent = e instanceof AppError && e.code === 'OTP_COOLDOWN'; } // cooldown = a code was just sent
    }
    return {
      mfa: {
        mfaToken: signMfaToken(admin.id),
        methods: [...(admin.totpEnabled ? ['totp'] : []), ...(admin.emailOtpEnabled ? ['email'] : [])],
        emailSent,
        emailHint: admin.emailOtpEnabled ? maskEmail(admin.email) : undefined,
      },
    };
  }
  await clearFailures('admin', admin.id);
  await audit({ actorType: 'ADMIN', actorId: admin.id, action: 'admin.login', ip: meta.ip });
  return { session: await issueSession({ type: 'ADMIN', id: admin.id }, meta) };
}

/** Step 2. Accepts an authenticator code or a one-time recovery code. Wrong codes count toward the same lockout. */
export async function completeAdminMfa(mfaToken: string, code: string, meta: SessionMeta) {
  const id = verifyMfaToken(mfaToken);
  const admin = await prisma.administrator.findUnique({ where: { id } });
  if (!admin || !(admin.totpEnabled || admin.emailOtpEnabled)) throw unauthorized('MFA_EXPIRED', 'Verifikasi kedaluwarsa. Masuk lagi.');
  const left = lockRemainingMs(admin.lockedUntil);
  if (left > 0) throw lockedError('admin', left);
  if (admin.status !== 'ACTIVE') throw unauthorized('ACCOUNT_SUSPENDED', 'This account is suspended. Contact the developer.');

  const clean = code.trim();
  let ok = false;
  if (admin.totpEnabled && admin.totpSecretEnc) {
    const step = verifyTotp(decryptSecret(admin.totpSecretEnc), clean, admin.totpLastStep);
    if (step !== null) { ok = true; await prisma.administrator.update({ where: { id }, data: { totpLastStep: step } }); }
  }
  if (!ok && admin.emailOtpEnabled) ok = await verifyEmailOtp(id, 'LOGIN', clean);
  if (!ok) {
    const remaining = consumeRecoveryCode(admin.recoveryCodeHashes, clean);
    if (remaining) {
      ok = true;
      await prisma.administrator.update({ where: { id }, data: { recoveryCodeHashes: remaining } });
      await audit({ actorType: 'ADMIN', actorId: id, action: 'admin.mfa.recovery_code_used', ip: meta.ip });
    }
  }
  if (!ok) {
    const lock = await registerFailure('admin', id, admin);
    await audit({ actorType: 'ADMIN', actorId: id, action: 'admin.mfa.failed', ip: meta.ip });
    if (lock > 0) throw lockedError('admin', lock);
    throw new AppError(401, 'INVALID_MFA_CODE', 'Kode verifikasi salah atau sudah kedaluwarsa.');
  }
  await clearFailures('admin', id);
  await audit({ actorType: 'ADMIN', actorId: id, action: 'admin.login', ip: meta.ip, metadata: { mfa: true } });
  return issueSession({ type: 'ADMIN', id }, meta);
}

/** "Kirim ulang kode": a new login code by email for an administrator who passed the password step. */
export async function resendLoginEmailOtp(mfaToken: string) {
  const id = verifyMfaToken(mfaToken);
  const admin = await prisma.administrator.findUnique({ where: { id } });
  if (!admin || !admin.emailOtpEnabled) throw new AppError(400, 'EMAIL_OTP_OFF', 'Verifikasi lewat email tidak aktif untuk akun ini.');
  const left = lockRemainingMs(admin.lockedUntil);
  if (left > 0) throw lockedError('admin', left);
  await sendEmailOtp(admin, 'LOGIN');
  return { emailHint: maskEmail(admin.email) };
}

export interface RegisterAdminInput {
  activationCode: string;
  email: string;
  name: string;
  schoolName: string;
  password: string;
}

interface CreateAdminInput { codeHash: string; codeHint: string; email: string; name: string; schoolName: string; passwordHash: string }

/**
 * Consumes one use of an activation code and creates the administrator in a single transaction.
 * If account creation fails (for example the email is taken), the use is rolled back.
 */
async function createAdmin(input: CreateAdminInput, meta: SessionMeta) {
  const invalid = () => badRequest('INVALID_ACTIVATION_CODE', 'Activation code is invalid, expired, or already used.');
  const admin = await prisma.$transaction(async (tx) => {
    const code = await tx.activationCode.findUnique({ where: { codeHash: input.codeHash } });
    if (!code || code.revokedAt || (code.expiresAt && code.expiresAt < new Date())) throw invalid();

    // Conditional update makes the usage limit race-safe: two simultaneous requests cannot both win the last use.
    const claimed = await tx.activationCode.updateMany({
      where: { id: code.id, revokedAt: null, usedCount: { lt: code.maxUses } },
      data: { usedCount: { increment: 1 } },
    });
    if (claimed.count !== 1) throw invalid();

    return tx.administrator.create({
      data: { email: input.email.toLowerCase(), name: input.name, schoolName: input.schoolName, passwordHash: input.passwordHash, activationCodeId: code.id },
      select: { id: true, email: true, name: true, schoolName: true },
    });
  });
  await audit({ actorType: 'ADMIN', actorId: admin.id, action: 'admin.register', ip: meta.ip, metadata: { codeHint: input.codeHint } });
  return { admin, session: await issueSession({ type: 'ADMIN', id: admin.id }, meta) };
}

/**
 * Step 1 of sign-up. The activation code is checked but not used yet. When email sending is configured, a 6-digit code
 * goes to the address and the account is created only after it is entered (registerVerify). Without email configured the
 * account is created right away, as before.
 */
export async function registerStart(input: RegisterAdminInput, meta: SessionMeta) {
  const email = input.email.toLowerCase();
  const codeHash = hashActivationCode(input.activationCode, env.CODE_HASH_PEPPER);
  const codeHint = activationCodeHint(input.activationCode);
  const passwordHash = await hashPassword(input.password);

  if (!mailConfigured()) return { verification: false as const, ...(await createAdmin({ codeHash, codeHint, email, name: input.name, schoolName: input.schoolName, passwordHash }, meta)) };

  const code = await prisma.activationCode.findUnique({ where: { codeHash } });
  if (!code || code.revokedAt || (code.expiresAt && code.expiresAt < new Date()) || code.usedCount >= code.maxUses) {
    throw badRequest('INVALID_ACTIVATION_CODE', 'Activation code is invalid, expired, or already used.');
  }
  if (await prisma.administrator.findUnique({ where: { email }, select: { id: true } })) throw new AppError(409, 'EMAIL_TAKEN', 'Email ini sudah terdaftar. Silakan masuk.');

  const now = Date.now();
  await prisma.pendingRegistration.deleteMany({ where: { OR: [{ expiresAt: { lt: new Date(now) } }, { email }] } }); // one pending sign-up per address
  const otp = newOtpCode();
  const pending = await prisma.pendingRegistration.create({
    data: { email, name: input.name, schoolName: input.schoolName, passwordHash, activationCodeHash: codeHash, codeHint, otpHash: '', expiresAt: new Date(now + 15 * 60_000) },
  });
  await prisma.pendingRegistration.update({ where: { id: pending.id }, data: { otpHash: hashRegistrationCode(pending.id, otp) } });
  try { await sendMail({ to: email, ...otpMail(input.name, otp, 'REGISTER') }); }
  catch (e) { await prisma.pendingRegistration.delete({ where: { id: pending.id } }).catch(() => undefined); throw e; }
  return { verification: true as const, pendingId: pending.id, emailHint: maskEmail(email) };
}

const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Step 2: the emailed code creates the account and signs the new administrator in. */
export async function registerVerify(pendingId: string, code: string, meta: SessionMeta) {
  const expired = () => new AppError(400, 'REGISTRATION_EXPIRED', 'Pendaftaran kedaluwarsa. Isi formulir daftar lagi.');
  const p = await prisma.pendingRegistration.findUnique({ where: { id: pendingId } });
  if (!p || p.expiresAt < new Date()) throw expired();
  if (p.attempts >= 5) { await prisma.pendingRegistration.delete({ where: { id: p.id } }).catch(() => undefined); throw expired(); }
  if (!/^\d{6}$/.test(code) || !sameHash(p.otpHash, hashRegistrationCode(p.id, code))) {
    await prisma.pendingRegistration.update({ where: { id: p.id }, data: { attempts: { increment: 1 } } });
    throw new AppError(400, 'INVALID_OTP', 'Kode salah atau sudah kedaluwarsa.');
  }
  // Deleting first makes the code single-use even if two requests arrive together.
  if ((await prisma.pendingRegistration.deleteMany({ where: { id: p.id } })).count !== 1) throw expired();
  return createAdmin({ codeHash: p.activationCodeHash, codeHint: p.codeHint, email: p.email, name: p.name, schoolName: p.schoolName, passwordHash: p.passwordHash }, meta);
}

/** Sends the sign-up code again (60 s apart, at most 5 sends in total). The old code stops working. */
export async function registerResend(pendingId: string) {
  const p = await prisma.pendingRegistration.findUnique({ where: { id: pendingId } });
  if (!p || p.expiresAt < new Date()) throw new AppError(400, 'REGISTRATION_EXPIRED', 'Pendaftaran kedaluwarsa. Isi formulir daftar lagi.');
  const wait = 60_000 - (Date.now() - p.lastSentAt.getTime());
  if (wait > 0) throw new AppError(429, 'OTP_COOLDOWN', `Tunggu ${Math.ceil(wait / 1000)} detik sebelum meminta kode lagi.`);
  if (p.sendCount >= 5) throw new AppError(429, 'OTP_LIMIT', 'Terlalu banyak permintaan kode. Isi formulir daftar lagi nanti.');
  const otp = newOtpCode();
  await sendMail({ to: p.email, ...otpMail(p.name, otp, 'REGISTER') });
  await prisma.pendingRegistration.update({ where: { id: p.id }, data: { otpHash: hashRegistrationCode(p.id, otp), attempts: 0, sendCount: { increment: 1 }, lastSentAt: new Date() } });
  return { emailHint: maskEmail(p.email) };
}

export async function loginStudent(loginCode: string, password: string, meta: SessionMeta) {
  const invalid = () => unauthorized('INVALID_CREDENTIALS', 'Kode login atau kata sandi salah.');
  const st = await prisma.student.findUnique({ where: { loginCode }, include: { class: { select: { name: true } } } });
  if (!st) {
    await burnPasswordCheck(password);
    throw invalid();
  }
  const left = lockRemainingMs(st.lockedUntil);
  if (left > 0) {
    await burnPasswordCheck(password); // a locked account never gets a free password check
    throw lockedError('student', left);
  }
  if (!(await verifyPassword(st.passwordHash, password))) {
    const lock = await registerFailure('student', st.id, st);
    await audit({ actorType: 'STUDENT', actorId: st.id, action: 'student.login.failed', ip: meta.ip });
    if (lock > 0) throw lockedError('student', lock);
    throw invalid();
  }
  if (st.status !== 'ACTIVE') throw unauthorized('ACCOUNT_DISABLED', 'Akun dinonaktifkan. Hubungi pengawas.');
  await clearFailures('student', st.id);
  const session = await issueSession({ type: 'STUDENT', id: st.id }, meta);
  return {
    session,
    student: { id: st.id, name: st.name, className: st.class?.name ?? null, mustChangePassword: st.mustChangePassword },
  };
}
