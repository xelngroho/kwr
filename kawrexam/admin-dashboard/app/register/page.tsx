'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Icon } from '@/components/Icon';
import { OtpInput } from '@/components/OtpInput';
import { ApiError, registerResend, registerStart, registerVerify } from '@/lib/api';

/** Rough strength for the meter only; the server's own rule (12+ characters) is what is enforced. */
function strength(pw: string): { pct: number; label: string; color: string } {
  if (pw.length === 0) return { pct: 0, label: '', color: 'transparent' };
  if (pw.length < 12) return { pct: Math.max(8, (pw.length / 12) * 35), label: `Belum cukup: minimal 12 karakter (${pw.length}/12)`, color: 'var(--danger)' };
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (kinds <= 2) return { pct: 60, label: 'Cukup. Tambahkan huruf besar, angka, atau simbol.', color: '#f59e0b' };
  return { pct: 100, label: 'Kata sandi kuat', color: 'var(--ok)' };
}

export default function RegisterPage() {
  const router = useRouter();
  const [f, setF] = useState({ activationCode: '', schoolName: '', name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ pendingId: string; emailHint: string } | null>(null); // step 2: waiting for the emailed code
  const [code, setCode] = useState('');
  const [resendIn, setResendIn] = useState(0);
  const [info, setInfo] = useState('');
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const st = strength(f.password);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const p = await registerStart({ ...f, activationCode: f.activationCode.trim() });
      if (!p) { router.replace('/dashboard'); return; } // email sending is not set up on the server: signed in directly
      setPending(p); setResendIn(60);
    } catch (err) { setError(err instanceof Error ? err.message : 'Pendaftaran gagal.'); }
    setBusy(false);
  }

  async function verify(value: string) {
    if (!pending || busy) return;
    setBusy(true); setError(''); setInfo('');
    try {
      await registerVerify(pending.pendingId, value);
      router.replace('/dashboard');
      return;
    } catch (err) {
      if (err instanceof ApiError && err.code === 'REGISTRATION_EXPIRED') { setPending(null); setCode(''); }
      else setCode('');
      setError(err instanceof Error ? err.message : 'Verifikasi gagal.');
    }
    setBusy(false);
  }

  async function resend() {
    if (!pending) return;
    setBusy(true); setError(''); setInfo('');
    try {
      const r = await registerResend(pending.pendingId);
      setPending({ ...pending, emailHint: r.emailHint }); setResendIn(60); setInfo('Kode baru sudah dikirim.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Email tidak terkirim.'); }
    setBusy(false);
  }

  return (
    <main className="auth-wrap">
      <div className="auth-card glass">
        <section className="auth-hero">
          <div className="flex items-center gap-3"><span className="logo" aria-hidden="true">K</span><b className="text-lg">KAWREXAM</b></div>
          <div className="grid gap-3">
            <h2>Daftarkan sekolahmu.</h2>
            <p>Kode aktivasi didapat dari developer KAWREXAM. Setelah masuk, aktifkan verifikasi dua langkah di menu Keamanan.</p>
          </div>
          <div className="auth-features grid gap-2">
            <div className="auth-feature"><Icon name="shield" size={18} />Satu kode aktivasi untuk satu sekolah</div>
          </div>
        </section>

        {pending ? (
          <section className="auth-form" aria-labelledby="title">
            <span className="badge badge-purple step-badge">Langkah 2 · Verifikasi email</span>
            <div>
              <h1 id="title">Cek kode di emailmu</h1>
              <p className="muted">Kami kirim 6 digit ke {pending.emailHint}. Berlaku 15 menit. Akunmu dibuat setelah kode benar.</p>
            </div>
            <OtpInput value={code} onChange={setCode} onComplete={(v) => void verify(v)} disabled={busy} />
            <button className="btn btn-primary btn-block" disabled={busy || code.length !== 6} onClick={() => void verify(code)}>{busy ? 'Memeriksa…' : 'Verifikasi dan buat akun'}</button>
            {error && <p role="alert" className="alert alert-bad">{error}</p>}
            {info && <p role="status" className="alert alert-ok">{info}</p>}
            <div className="flex items-center justify-between gap-2 text-sm">
              <button className="link" onClick={resend} disabled={busy || resendIn > 0}>{resendIn > 0 ? `Kirim ulang kode (${resendIn} dtk)` : 'Kirim ulang kode'}</button>
              <button className="link" onClick={() => { setPending(null); setCode(''); setError(''); setInfo(''); }}>Ubah data</button>
            </div>
          </section>
        ) : (
        <form className="auth-form" onSubmit={onSubmit} aria-labelledby="title">
          <h1 id="title">Daftar sekolah baru</h1>
          <div>
            <label className="label" htmlFor="code">Kode aktivasi</label>
            <input id="code" className="input mono" required autoComplete="off" placeholder="KRX-XXXX-XXXX-XXXX-XXXX" value={f.activationCode} onChange={set('activationCode')} />
          </div>
          <div>
            <label className="label" htmlFor="school">Nama sekolah</label>
            <input id="school" className="input" required minLength={2} value={f.schoolName} onChange={set('schoolName')} />
          </div>
          <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(11rem, 1fr))' }}>
            <div>
              <label className="label" htmlFor="name">Nama lengkap</label>
              <input id="name" className="input" required minLength={2} autoComplete="name" value={f.name} onChange={set('name')} />
            </div>
            <div>
              <label className="label" htmlFor="email">Email</label>
              <input id="email" className="input" type="email" required autoComplete="username" value={f.email} onChange={set('email')} />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="pw">Kata sandi</label>
            <input id="pw" className="input" type="password" required minLength={12} autoComplete="new-password" value={f.password} onChange={set('password')} />
            <div className="strength mt-2" aria-hidden="true"><span style={{ width: `${st.pct}%`, background: st.color }} /></div>
            {st.label && <p className="text-sm mt-1" style={{ color: st.color }} role="status">{st.label}</p>}
          </div>
          {error && <p role="alert" className="alert alert-bad">{error}</p>}
          <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Memproses…' : 'Lanjut'}</button>
          <p className="text-sm">Sudah punya akun? <Link href="/login" className="link">Masuk</Link></p>
        </form>
        )}
      </div>
    </main>
  );
}
