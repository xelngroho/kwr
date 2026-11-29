'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Icon, type IconName } from '@/components/Icon';
import { useApiGuard, useMe } from '@/components/Shell';
import { api } from '@/lib/api';

interface Overview {
  serverTime: string;
  stats: { liveExams: number; inProgress: number; violations24h: number; finishedThisMonth: number; averageScore: number | null };
  live: { id: string; title: string; classNames: string[]; total: number; finished: number; working: number; endsAt: string | null }[];
  upcoming: { id: string; title: string; status: 'DRAFT' | 'SCHEDULED'; startsAt: string | null; questionCount: number; durationMinutes: number; classNames: string[] }[];
  attention: { sessionId: string; examId: string; studentId: string; examTitle: string; name: string; className: string | null; warningCount: number; suspended: boolean; at: string }[];
}

const greeting = () => {
  const h = new Date().getHours();
  return h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 18 ? 'Selamat sore' : 'Selamat malam';
};
const hhmm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '–');
const dayLabel = (iso: string | null) => {
  if (!iso) return 'Belum dijadwalkan';
  const d = new Date(iso), t = new Date();
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (same(d, t)) return 'Hari ini';
  if (same(d, new Date(t.getTime() + 86_400_000))) return 'Besok';
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
};

export default function Dashboard() {
  const me = useMe();
  const [o, setO] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const guard = useApiGuard(setError);

  const load = useCallback(() => { api<Overview>('/overview').then(setO).catch(guard); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  useEffect(() => {
    load();
    const t = setInterval(() => { setNow(Date.now()); if (!document.hidden) load(); }, 30_000); // refresh counts and "sisa waktu" twice a minute
    return () => clearInterval(t);
  }, [load]);

  async function reopen(a: Overview['attention'][number]) {
    const v = window.prompt(`Buka kunci ${a.name}? Siswa harus masuk ulang dengan kata sandinya.\nTambah waktu (menit, boleh 0):`, '0');
    if (v === null) return;
    const extendMinutes = Number(v);
    if (!Number.isInteger(extendMinutes) || extendMinutes < 0) { window.alert('Isi angka menit 0 atau lebih.'); return; }
    try { await api(`/exams/${a.examId}/students/${a.studentId}/unsuspend`, { method: 'POST', body: { extendMinutes } }); load(); }
    catch (e) { guard(e); }
  }

  const s = o?.stats;
  const cards: { icon: IconName; tone: string; label: string; value: string; dot: string; note: string }[] = s && o ? [
    { icon: 'file', tone: 'ic-cyan', label: 'Ujian aktif', value: String(s.liveExams), dot: 'dot-cyan', note: `${o.upcoming.filter((u) => u.status === 'SCHEDULED').length} terjadwal` },
    { icon: 'users', tone: 'ic-green', label: 'Siswa mengerjakan sekarang', value: String(s.inProgress), dot: 'dot-ok', note: `Langsung · ${o.live.length} ujian` },
    { icon: 'shieldAlert', tone: 'ic-amber', label: 'Pelanggaran 24 jam terakhir', value: String(s.violations24h), dot: 'dot-amber', note: `${o.attention.length} perlu dibuka` },
    { icon: 'check', tone: 'ic-purple', label: 'Selesai bulan ini', value: String(s.finishedThisMonth), dot: 'dot-purple', note: s.averageScore == null ? 'Belum ada nilai' : `Rata-rata ${s.averageScore.toFixed(1).replace('.', ',')}` },
  ] : [];

  return (
    <div className="grid gap-5">
      <header className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="h-page">{greeting()}, {me?.name.split(' ')[0]}</h1>
          <p className="muted">
            {o ? `${o.live.length} ujian berlangsung, ${o.upcoming.filter((u) => u.status === 'SCHEDULED').length} dijadwalkan.` : 'Memuat ringkasan…'}
          </p>
        </div>
        <Link href="/exams?new=1" className="btn btn-primary"><Icon name="plus" size={18} />Buat ujian</Link>
      </header>
      {error && <p role="alert" className="alert alert-bad">{error}</p>}

      <section className="stat-grid" aria-label="Ringkasan">
        {cards.map((c) => (
          <div key={c.label} className="glass stat-card">
            <span className={`stat-icon ${c.tone}`}><Icon name={c.icon} /></span>
            <p className="stat-label">{c.label}</p>
            <p className="stat-value num">{c.value}</p>
            <p className="stat-note"><span className={`dot ${c.dot}`} />{c.note}</p>
          </div>
        ))}
      </section>

      <div className="home-grid">
        <div className="grid gap-5 min-w-0">
          <section aria-labelledby="live">
            <div className="section-head"><h2 id="live" className="h-sec">Sedang berlangsung</h2><Link href="/exams" className="link text-sm">Lihat semua</Link></div>
            <div className="grid gap-3">
              {o && o.live.length === 0 && (
                <div className="glass live-card"><p className="muted">Tidak ada ujian yang sedang berlangsung. Buka ujian dari halaman <Link href="/exams" className="link">Ujian</Link>.</p></div>
              )}
              {o?.live.map((x) => {
                const left = x.endsAt ? Math.ceil((new Date(x.endsAt).getTime() - now) / 60_000) : null;
                const pct = x.total > 0 ? Math.min(100, Math.round((x.finished / x.total) * 100)) : 0;
                return (
                  <article key={x.id} className="glass live-card">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-bold text-lg">{x.title}</p>
                        <p className="muted text-sm">{x.classNames.join(', ') || 'Belum ada kelas'} · {x.total} siswa</p>
                      </div>
                      <span className="badge badge-ok badge-dot">Langsung</span>
                    </div>
                    <div className="flex items-center gap-3 flex-wrap">
                      {left !== null && <span className="pill"><Icon name="clock" size={16} />Sisa {Math.max(0, left)} mnt</span>}
                      <span className="muted text-sm num">{x.finished}/{x.total} selesai · {x.working} mengerjakan</span>
                    </div>
                    <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${x.title}: ${pct}% selesai`}><span style={{ width: `${pct}%` }} /></div>
                    <Link href={`/exams/${x.id}`} className="btn btn-primary btn-block">Pantau live</Link>
                  </article>
                );
              })}
            </div>
          </section>

          {o && o.attention.length > 0 && (
            <section className="glass live-card" aria-labelledby="attn">
              <div className="section-head" style={{ margin: 0 }}>
                <h2 id="attn" className="h-sec"><span className="dot dot-amber" style={{ marginRight: '0.5rem' }} />Perlu perhatian</h2>
                <span className="badge badge-bad">{o.attention.length} menunggu</span>
              </div>
              <div>
                {o.attention.map((a) => (
                  <div key={a.sessionId} className="attn">
                    <span className="avatar" aria-hidden="true">{a.name[0]?.toUpperCase()}</span>
                    <div className="min-w-0 grow">
                      <p className="font-semibold truncate">{a.name}</p>
                      <p className="muted text-sm">{a.className ?? '-'} · {a.warningCount} pelanggaran · {a.suspended ? 'Ditangguhkan' : 'Dihentikan'} {hhmm(a.at)}</p>
                      <p className="muted text-sm truncate">{a.examTitle}</p>
                    </div>
                    <button className="btn btn-dark btn-sm" onClick={() => reopen(a)}>Buka kembali</button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        <div className="grid gap-5 min-w-0">
          <section className="glass live-card" aria-labelledby="next">
            <h2 id="next" className="h-sec">Jadwal berikutnya</h2>
            {o && o.upcoming.length === 0 && <p className="muted">Belum ada ujian terjadwal atau draf. <Link href="/exams?new=1" className="link">Buat ujian</Link></p>}
            <div className="timeline">
              {o?.upcoming.map((u) => (
                <div key={u.id} className="tl-item">
                  <span className="tl-time num">{hhmm(u.startsAt)}</span>
                  <Link href={`/exams/${u.id}`} className="tl-card" style={{ textDecoration: 'none', color: 'inherit' }}>
                    <p className="font-semibold">{u.title}</p>
                    <p className="muted text-sm">{u.classNames.join(', ') || 'Belum ada kelas'} · {u.questionCount} soal · {u.durationMinutes} mnt</p>
                    <span className={`badge badge-dot ${u.status === 'SCHEDULED' ? 'badge-purple' : 'badge-muted'}`} style={{ justifySelf: 'start' }}>
                      {u.status === 'SCHEDULED' ? `Terjadwal · ${dayLabel(u.startsAt)}` : u.startsAt ? `Draf · ${dayLabel(u.startsAt)}` : 'Draf'}
                    </span>
                  </Link>
                </div>
              ))}
            </div>
          </section>

          <aside className="tip-card">
            <p className="font-bold flex items-center gap-2"><Icon name="sparkle" size={18} />Tips pengawas</p>
            <p className="mt-1" style={{ opacity: 0.92 }}>Minta siswa mengisi baterai dan menyambungkan internet sebelum ujian. Selama ujian layar terkunci dan notifikasi dimatikan.</p>
          </aside>
        </div>
      </div>
    </div>
  );
}
