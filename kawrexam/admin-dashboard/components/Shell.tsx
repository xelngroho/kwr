'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useState } from 'react';
import { Icon, type IconName } from '@/components/Icon';
import { ApiError, api, logout } from '@/lib/api';

export interface Me { id: string; email: string; name: string; schoolName: string }
const MeContext = createContext<Me | null>(null);
export const useMe = () => useContext(MeContext);

const NAV: { href: string; label: string; short?: string; icon: IconName }[] = [
  { href: '/dashboard', label: 'Beranda', icon: 'dashboard' },
  { href: '/exams', label: 'Ujian', icon: 'file' },
  { href: '/classes', label: 'Kelas', icon: 'layers' },
  { href: '/students', label: 'Siswa', icon: 'users' },
  { href: '/security', label: 'Keamanan', short: 'Aman', icon: 'shield' },
];

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');

export function Shell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    api<Me>('/me')
      .then(setMe)
      .catch((e) => {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) router.replace('/login');
      });
  }, [router]);

  async function signOut() {
    await logout();
    router.replace('/login');
  }

  if (!me) return <main className="min-h-screen grid place-items-center muted">Memuat…</main>;
  const today = new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <MeContext.Provider value={me}>
      <div className="shell">
        <aside className="sidebar">
          <nav className="side glass" aria-label="Menu utama">
            <div className="brand">
              <span className="logo" aria-hidden="true">K</span>
              <div><b>KAWREXAM</b><small>Ujian online sekolah</small></div>
            </div>
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} className="nav-link" aria-current={path === n.href || path.startsWith(n.href + '/') ? 'page' : undefined}>
                <Icon name={n.icon} />
                <span className="only-desktop">{n.label}</span>
                <span className="only-mobile">{n.short ?? n.label}</span>
              </Link>
            ))}
            <div className="nav-spacer" />
            <div className="school-card">
              <div className="flex items-center gap-2 font-semibold"><Icon name="school" size={18} /><span className="truncate">{me.schoolName}</span></div>
              <Link href="/account" className="btn btn-sm">Pengaturan akun</Link>
            </div>
            <div className="user-row">
              <span className="avatar" aria-hidden="true">{initials(me.name)}</span>
              <div className="min-w-0 grow">
                <p className="font-semibold truncate">{me.name}</p>
                <p className="muted text-sm">Admin sekolah</p>
              </div>
              <button className="btn btn-icon btn-sm" onClick={signOut} aria-label="Keluar"><Icon name="logout" size={18} /></button>
            </div>
          </nav>
        </aside>

        <div className="main">
          <header className="topbar glass">
            <div className="brand only-mobile"><span className="logo" aria-hidden="true">K</span><b>KAWREXAM</b></div>
            <p className="date only-desktop">{today}</p>
            <Link href="/account" className="flex items-center gap-2" style={{ textDecoration: 'none', color: 'inherit' }} aria-label="Akun saya">
              <span className="muted text-sm only-desktop">{me.email}</span>
              <span className="avatar avatar-blue" aria-hidden="true">{initials(me.name)}</span>
            </Link>
          </header>
          <main className="content">{children}</main>
        </div>
      </div>
    </MeContext.Provider>
  );
}

/** Shared handler: bounce to login on an expired session, otherwise surface the message. */
export function useApiGuard(setError: (m: string) => void) {
  const router = useRouter();
  return (e: unknown) => {
    if (e instanceof ApiError && e.status === 401) router.replace('/login');
    else setError(e instanceof Error ? e.message : 'Terjadi kesalahan.');
  };
}
