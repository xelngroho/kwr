#!/usr/bin/env node
// Adds the security / email-OTP fields to YOUR existing backend/prisma/schema.prisma without touching anything else.
// Safe to run twice: a field or block that already exists is skipped.
//   usage: node scripts/patch-schema.mjs [path/to/schema.prisma]
import { readFileSync, writeFileSync } from 'node:fs';

const path = process.argv[2] ?? 'backend/prisma/schema.prisma';
let s = readFileSync(path, 'utf8');
const done = [];

/** Finds `kind name {` ... closing `}` and returns [start, end] of the block. */
function block(kind, name) {
  const m = new RegExp(`^${kind} ${name} \\{`, 'm').exec(s);
  if (!m) throw new Error(`${kind} ${name} not found in ${path}`);
  const close = s.indexOf('\n}', m.index);
  return [m.index, close];
}

function addLines(kind, name, marker, lines) {
  const [a, z] = block(kind, name);
  const body = s.slice(a, z);
  if (new RegExp(`\\b${marker}\\b`).test(body)) return; // already there
  s = s.slice(0, z) + '\n' + lines.map((l) => '  ' + l).join('\n') + s.slice(z);
  done.push(`${name}: ${marker}`);
}

const lock = ['failedLogins Int @default(0)', 'lastFailedAt DateTime?', 'lockedUntil DateTime? // login refused until this time'];
addLines('model', 'Developer', 'failedLogins', lock);
addLines('model', 'Student', 'failedLogins', lock);
addLines('model', 'Administrator', 'failedLogins', lock);
addLines('model', 'Administrator', 'totpSecretEnc', ['totpSecretEnc String? // AES-256-GCM encrypted TOTP secret']);
addLines('model', 'Administrator', 'totpEnabled', ['totpEnabled Boolean @default(false)']);
addLines('model', 'Administrator', 'emailOtpEnabled', ['emailOtpEnabled Boolean @default(false)']);
addLines('model', 'Administrator', 'totpLastStep', ['totpLastStep Int?']);
addLines('model', 'Administrator', 'recoveryCodeHashes', ['recoveryCodeHashes String[]']);
addLines('model', 'Administrator', 'emailOtps', ['emailOtps EmailOtp[]']);
addLines('model', 'ExamSession', 'suspendReason', ['suspendReason String? // PIN_EXITED: only a supervisor can reopen the session']);
addLines('enum', 'ViolationType', 'SCREEN_CAST', ['SCREEN_CAST']);
addLines('enum', 'ViolationType', 'VPN_DISABLED', ['VPN_DISABLED']);

if (!/^enum OtpPurpose \{/m.test(s)) {
  s += `
enum OtpPurpose {
  LOGIN
  ENABLE
  DISABLE
  REGISTER
}
`;
  done.push('enum OtpPurpose');
}
if (!/^model EmailOtp \{/m.test(s)) {
  s += `
model EmailOtp {
  id         String     @id @default(uuid())
  adminId    String
  purpose    OtpPurpose
  codeHash   String
  attempts   Int        @default(0)
  expiresAt  DateTime
  consumedAt DateTime?
  createdAt  DateTime   @default(now())

  admin Administrator @relation(fields: [adminId], references: [id], onDelete: Cascade)

  @@index([adminId, purpose, createdAt])
  @@map("email_otps")
}
`;
  done.push('model EmailOtp');
}
if (!/^model PendingRegistration \{/m.test(s)) {
  s += `
model PendingRegistration {
  id                 String   @id @default(uuid())
  email              String
  name               String
  schoolName         String
  passwordHash       String
  activationCodeHash String
  codeHint           String
  otpHash            String
  attempts           Int      @default(0)
  sendCount          Int      @default(1)
  lastSentAt         DateTime @default(now())
  expiresAt          DateTime
  createdAt          DateTime @default(now())

  @@index([email])
  @@map("pending_registrations")
}
`;
  done.push('model PendingRegistration');
}

writeFileSync(path, s);
console.log(done.length ? `Updated ${path}:\n - ${done.join('\n - ')}` : `${path} already up to date.`);
