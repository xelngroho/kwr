'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Icon } from '@/components/Icon';
import { OtpInput } from '@/components/OtpInput';
import { ApiError, completeMfa, login, sendLoginEmail, type MfaChallenge } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [challenge, setChallenge] = useState<MfaChallenge | null>(null);
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  // 60-second wait before a new email code can be requested (the server enforces the same).
  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const hasEmail = !!challenge?.methods.includes('email');
  const hasTotp = !!challenge?.methods.includes('totp');

  function backToPassword() {
    setChallenge(null); setCode(''); setRecovery(false); setError(''); setInfo(''); setResendIn(0);
  }

  async function onPassword(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const c = await login(email, password);
      if (!c) { router.replace('/dashboard'); return; }
      setChallenge(c); setPassword('');
      if (c.emailSent) setResendIn(60);
    } catch (err) { setError(err instanceof Error ? err.message : 'Gagal masuk.'); }
    setBusy(false);
  }

  async function verify(value: string) {
    if (!challenge || busy) return;
    setBusy(true); setError('');
    try {
      await completeMfa(challenge.mfaToken, value.trim());
      router.replace('/dashboard');
      return;
    } catch (err) {
      if (err instanceof ApiError && err.code === 'MFA_EXPIRED') { backToPassword(); setError(err.message); }
      else { setError(err instanceof Error ? err.message : 'Verifikasi gagal.'); setCode(''); }
    }
    setBusy(false);
  }

  async function resend() {
    if (!challenge) return;
    setBusy(true); setError(''); setInfo('');
    try {
      const r = await sendLoginEmail(challenge.mfaToken);
      setChallenge({ ...challenge, emailSent: true, emailHint: r.emailHint });
      setResendIn(60); setInfo('Kode baru sudah dikirim.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Email tidak terkirim.'); }
    setBusy(false);
  }

  return (
    <main className="auth-wrap">
      <div className="auth-card glass">
        <section className="auth-hero">
          <div className="flex items-center gap-3"><span className="logo" aria-hidden="true">K</span><b className="text-lg">KAWREXAM</b></div>
          <div className="grid gap-3">
            <h2>Ujian rapi, pikiran tenang.</h2>
            <p>Buat soal, pantau siswa secara langsung, dan nilai otomatis, semua dari satu tempat.</p>
          </div>
          <div className="auth-features grid gap-2">
            <div className="auth-feature"><Icon name="lock" size={18} />Layar siswa terkunci selama ujian</div>
            <div className="auth-feature"><Icon name="shield" size={18} />Dilindungi verifikasi dua langkah</div>
          </div>
        </section>

        {!challenge ? (
          <form className="auth-form" onSubmit={onPassword} aria-labelledby="title">
            <div>
              <h1 id="title">Selamat datang kembali</h1>
              <p className="muted">Masuk untuk mengelola ujian sekolahmu.</p>
            </div>
            <div>
              <label className="label" htmlFor="email">Email sekolah</label>
              <div className="field-wrap">
                <Icon name="mail" size={18} />
                <input id="email" className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="password">Kata sandi</label>
              <div className="field-wrap">
                <Icon name="lock" size={18} />
                <input id="password" className={`input${error ? ' input-error' : ''}`} type={showPw ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={!!error} aria-describedby={error ? 'login-error' : undefined} />
                <button type="button" className="eye" onClick={() => setShowPw(!showPw)} aria-label={showPw ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}>
                  <Icon name={showPw ? 'eyeOff' : 'eye'} size={18} />
                </button>
              </div>
              {error && <p id="login-error" role="alert" className="text-sm mt-2" style={{ color: 'var(--danger)' }}>{error}</p>}
            </div>
            <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Memproses…' : 'Masuk'}</button>
            <p className="text-sm text-right"><Link href="/register" className="link">Daftarkan sekolah</Link></p>
          </form>
        ) : (
          <section className="auth-form" aria-labelledby="title">
            <span className="badge badge-purple step-badge">Langkah 2 · Verifikasi</span>
            <div>
              <h1 id="title">{hasEmail && !hasTotp ? 'Cek kode di emailmu' : 'Masukkan kode verifikasi'}</h1>
              <p className="muted">
                {recovery
                  ? 'Masukkan salah satu kode pemulihan. Tiap kode hanya bisa dipakai sekali.'
                  : hasTotp
                    ? 'Buka aplikasi authenticator dan masukkan kode 6 angka.'
                    : challenge.emailSent
                      ? `Kami kirim 6 digit ke ${challenge.emailHint}. Berlaku 10 menit.`
                      : 'Email belum terkirim. Ketuk Kirim ulang kode, atau pakai kode pemulihan.'}
              </p>
            </div>

            {recovery ? (
              <form onSubmit={(e) => { e.preventDefault(); void verify(code); }} className="grid gap-3">
                <label className="label" htmlFor="rc">Kode pemulihan</label>
                <input id="rc" className="input mono" autoFocus autoComplete="off" placeholder="XXXXX-XXXXX" value={code} onChange={(e) => setCode(e.target.value)} />
                <button className="btn btn-primary btn-block" disabled={busy || code.trim().length < 8}>{busy ? 'Memeriksa…' : 'Verifikasi'}</button>
              </form>
            ) : (
              <div className="grid gap-3">
                <OtpInput value={code} onChange={setCode} onComplete={(v) => void verify(v)} disabled={busy} />
                <button className="btn btn-primary btn-block" disabled={busy || code.length !== 6} onClick={() => void verify(code)}>{busy ? 'Memeriksa…' : 'Verifikasi'}</button>
              </div>
            )}

            {error && <p role="alert" className="alert alert-bad">{error}</p>}
            {info && <p role="status" className="alert alert-ok">{info}</p>}

            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              {hasEmail && !recovery && (
                <button className="link" onClick={resend} disabled={busy || resendIn > 0}>
                  {resendIn > 0 ? `Kirim ulang kode (${resendIn} dtk)` : hasTotp && !challenge.emailSent ? 'Kirim kode ke email' : 'Kirim ulang kode'}
                </button>
              )}
              <button className="link" onClick={() => { setRecovery(!recovery); setCode(''); setError(''); }}>
                {recovery ? 'Pakai kode biasa' : 'Pakai kode pemulihan'}
              </button>
              <button className="link" onClick={backToPassword}>Kembali</button>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
