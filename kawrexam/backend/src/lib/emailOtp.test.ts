import { describe, expect, it, vi } from 'vitest';

vi.mock('../config/env', () => ({ env: { CODE_HASH_PEPPER: 'p'.repeat(40), NODE_ENV: 'test' } }));
vi.mock('./db', () => ({ prisma: {} }));
vi.mock('./mailer', () => ({ sendMail: vi.fn() }));

import { maskEmail, newOtpCode } from './emailOtp';

describe('email otp helpers', () => {
  it('always produces six digits, including leading zeros', () => {
    for (let i = 0; i < 500; i++) expect(newOtpCode()).toMatch(/^\d{6}$/);
  });
  it('hides most of the address', () => {
    expect(maskEmail('rina@smpn1kawali.sch.id')).toBe('r•••@smpn1kawali.sch.id');
    expect(maskEmail('a@x.id')).toBe('a•@x.id');
  });
});
