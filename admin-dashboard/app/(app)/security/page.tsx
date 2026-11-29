'use client';

import { useCallback, useEffect, useState } from 'react';
import { OtpInput } from '@/components/OtpInput';
import { useApiGuard } from '@/components/Shell';
import { api } from '@/lib/api';

interface Status { mfaEnabled: boolean; emailOtpEnabled: boolean; recoveryCodesLeft: number; emailHint: string; mailConfigured: boolean }

// Two-step verification for the administrator account: email codes (Resend) and/or an authenticator app.
export default function SecurityPage() {
  const [st, setSt] = useState<Status | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null); // recovery codes, shown once
  const guard = useApiGuard(setMsg);

  // email section
  const [emailStep, setEmailStep] = useState<'idle' | 'enable' | 'disable'>('idle');
  const [emailCode, setEmailCode] = useState('');
  const [emailPw, setEmailPw] = useState('');
  // authenticator section
  const [setup, setSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [totpPw, setTotpPw] = useState('');

  const load = useCallback(() => { api<Status>('/security').then(setSt).catch(guard); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  useEffect(load, [load]);

  async function run(fn: () => Promise<void>) {
    setBusy(true); setMsg('');
    try { await fn(); } catch (e) { guard(e); }
    setBusy(false);
  }

  if (!st) return <p className="muted">{msg || 'Memuat…'}</p>;
  return (
    <div className="grid gap-5" style={{ maxWidth: '44rem' }}>
      <header>
        <h1 className="h-page">Keamanan akun</h1>
        <p className="muted">Tambahkan langkah kedua saat masuk, supaya kata sandi saja tidak cukup untuk membuka akunmu.</p>
      </header>
      {msg && <p role="alert" className="alert alert-bad">{msg}</p>}

      {codes && (
        <section role="status" className="glass p-5 grid gap-2">
          <h2 className="h-sec">Simpan kode pemulihan ini sekarang</h2>
          <p className="muted text-sm">Kode ini tidak akan ditampilkan lagi. Tiap kode hanya bisa dipakai sekali, kalau email atau HP authenticator tidak bisa dipakai.</p>
          <pre className="mono" style={{ whiteSpace: 'pre-wrap' }}>{codes.join('\n')}</pre>
          <button className="btn btn-dark btn-sm" style={{ justifySelf: 'start' }} onClick={() => setCodes(null)}>Sudah saya simpan</button>
        </section>
      )}

      {/* ───────── Email ───────── */}
      <section className="glass p-5 grid gap-3" aria-labelledby="em">
        <div className="flex items-center justify-between gap-2">
          <h2 id="em" className="h-sec">Kode lewat email</h2>
          <span className={`badge badge-dot ${st.emailOtpEnabled ? 'badge-ok' : 'badge-muted'}`}>{st.emailOtpEnabled ? 'Aktif' : 'Belum aktif'}</span>
        </div>
        <p className="muted text-sm">Setiap masuk, kami kirim kode 6 angka ke <b>{st.emailHint}</b>. Kode berlaku 10 menit dan hanya sekali pakai.</p>
        {!st.mailConfigured && <p className="alert alert-warn">Pengiriman email belum diatur di server (RESEND_API_KEY dan MAIL_FROM). Minta developer mengisinya sebelum mengaktifkan ini.</p>}

        {!st.emailOtpEnabled && emailStep === 'idle' && (
          <button className="btn btn-primary" style={{ justifySelf: 'start' }} disabled={busy}
            onClick={() => run(async () => { await api('/security/email-otp/start', { method: 'POST' }); setEmailStep('enable'); setEmailCode(''); })}>Aktifkan dan kirim kode</button>
        )}
        {emailStep === 'enable' && (
          <div className="grid gap-3">
            <p>Masukkan kode yang baru kami kirim ke emailmu:</p>
            <div style={{ maxWidth: '22rem' }}><OtpInput value={emailCode} onChange={setEmailCode} disabled={busy} /></div>
            <div className="flex gap-2">
              <button className="btn btn-primary" disabled={busy || emailCode.length !== 6}
                onClick={() => run(async () => { const r = await api<{ recoveryCodes: string[] | null }>('/security/email-otp/enable', { method: 'POST', body: { code: emailCode } }); setCodes(r.recoveryCodes); setEmailStep('idle'); setEmailCode(''); load(); })}>Verifikasi dan aktifkan</button>
              <button className="btn" onClick={() => setEmailStep('idle')}>Batal</button>
            </div>
          </div>
        )}

        {st.emailOtpEnabled && emailStep === 'idle' && (
          <button className="btn" style={{ justifySelf: 'start' }} disabled={busy}
            onClick={() => run(async () => { await api('/security/email-otp/disable/start', { method: 'POST' }); setEmailStep('disable'); setEmailCode(''); setEmailPw(''); })}>Matikan</button>
        )}
        {emailStep === 'disable' && (
          <div className="grid gap-3">
            <p>Kami kirim kode ke emailmu. Masukkan kode dan kata sandimu untuk mematikan:</p>
            <div style={{ maxWidth: '22rem' }}><OtpInput value={emailCode} onChange={setEmailCode} disabled={busy} /></div>
            <input className="input" style={{ maxWidth: '22rem' }} type="password" placeholder="Kata sandi" autoComplete="current-password" value={emailPw} onChange={(e) => setEmailPw(e.target.value)} />
            <div className="flex gap-2">
              <button className="btn btn-danger" disabled={busy || emailCode.length !== 6 || !emailPw}
                onClick={() => run(async () => { await api('/security/email-otp/disable', { method: 'POST', body: { password: emailPw, code: emailCode } }); setEmailStep('idle'); setEmailCode(''); setEmailPw(''); load(); })}>Matikan</button>
              <button className="btn" onClick={() => setEmailStep('idle')}>Batal</button>
            </div>
          </div>
        )}
      </section>

      {/* ───────── Authenticator ───────── */}
      <section className="glass p-5 grid gap-3" aria-labelledby="mfa">
        <div className="flex items-center justify-between gap-2">
          <h2 id="mfa" className="h-sec">Aplikasi authenticator</h2>
          <span className={`badge badge-dot ${st.mfaEnabled ? 'badge-ok' : 'badge-muted'}`}>{st.mfaEnabled ? 'Aktif' : 'Belum aktif'}</span>
        </div>
        <p className="muted text-sm">Kode berganti tiap 30 detik di HP-mu (Google Authenticator, Microsoft Authenticator, dan sejenisnya). Tidak butuh internet atau email.</p>

        {!st.mfaEnabled && !setup && (
          <button className="btn btn-primary" style={{ justifySelf: 'start' }} disabled={busy}
            onClick={() => run(async () => setSetup(await api('/security/mfa/setup', { method: 'POST' })))}>Aktifkan</button>
        )}
        {!st.mfaEnabled && setup && (
          <div className="grid gap-3">
            <p>1. Di aplikasi authenticator, tambah akun lalu masukkan kunci ini secara manual:</p>
            <code className="mono glass p-2" style={{ wordBreak: 'break-all', borderRadius: '0.9rem' }}>{setup.secret}</code>
            <p className="muted text-sm">Di HP, <a className="link" href={setup.otpauthUri}>ketuk di sini</a> untuk membukanya langsung di aplikasi authenticator.</p>
            <p>2. Masukkan kode 6 angka yang muncul:</p>
            <div style={{ maxWidth: '22rem' }}><OtpInput value={totpCode} onChange={setTotpCode} disabled={busy} /></div>
            <button className="btn btn-primary" style={{ justifySelf: 'start' }} disabled={busy || totpCode.length !== 6}
              onClick={() => run(async () => { const r = await api<{ recoveryCodes: string[] }>('/security/mfa/enable', { method: 'POST', body: { code: totpCode } }); setCodes(r.recoveryCodes); setSetup(null); setTotpCode(''); load(); })}>Verifikasi dan aktifkan</button>
          </div>
        )}
        {st.mfaEnabled && (
          <details>
            <summary className="cursor-pointer font-semibold">Matikan authenticator</summary>
            <div className="grid gap-2 mt-3" style={{ maxWidth: '22rem' }}>
              <input className="input" type="password" placeholder="Kata sandi" autoComplete="current-password" value={totpPw} onChange={(e) => setTotpPw(e.target.value)} />
              <input className="input" placeholder="Kode authenticator atau kode pemulihan" autoComplete="one-time-code" value={totpCode} onChange={(e) => setTotpCode(e.target.value)} />
              <button className="btn btn-danger" style={{ justifySelf: 'start' }} disabled={busy || !totpPw || !totpCode}
                onClick={() => run(async () => { await api('/security/mfa/disable', { method: 'POST', body: { password: totpPw, code: totpCode } }); setTotpPw(''); setTotpCode(''); load(); })}>Matikan</button>
            </div>
          </details>
        )}
      </section>

      <p className="muted text-sm">Kode pemulihan tersisa: <b className="num">{st.recoveryCodesLeft}</b>. Kode pemulihan dibuat saat verifikasi pertama diaktifkan.</p>
    </div>
  );
}
