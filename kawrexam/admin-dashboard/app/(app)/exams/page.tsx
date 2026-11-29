'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Icon } from '@/components/Icon';
import { Modal } from '@/components/Modal';
import { useApiGuard } from '@/components/Shell';
import { api } from '@/lib/api';
import { EXAM_STATUS, fmtDate } from '@/lib/format';

interface ExamRow {
  id: string; title: string; status: string; mode: string; durationMinutes: number; startsAt: string | null;
  _count: { questions: number; assignments: number; sessions: number };
}

const FILTERS: [string, string | null][] = [['Semua', null], ['Draf', 'DRAFT'], ['Dijadwalkan', 'SCHEDULED'], ['Berlangsung', 'ACTIVE'], ['Selesai', 'ENDED']];

export default function ExamsPage() {
  const router = useRouter();
  const [rows, setRows] = useState<ExamRow[] | null>(null);
  const [filter, setFilter] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const [f, setF] = useState({ title: '', durationMinutes: 60, mode: 'NATIVE', webUrl: '' });
  const [error, setError] = useState('');
  const guard = useApiGuard(setError);

  useEffect(() => {
    api<{ data: ExamRow[] }>('/exams').then((r) => setRows(r.data)).catch(guard);
    if (new URLSearchParams(window.location.search).get('new') === '1') setCreating(true); // "Buat ujian" on the home page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shown = useMemo(
    () => (rows ?? []).filter((x) => (!filter || x.status === filter) && x.title.toLowerCase().includes(q.trim().toLowerCase())),
    [rows, filter, q],
  );

  async function create(e: React.FormEvent) {
    e.preventDefault();
    try {
      const exam = await api<{ id: string }>('/exams', { method: 'POST', body: { title: f.title, durationMinutes: f.durationMinutes, mode: f.mode, ...(f.mode === 'WEB' ? { webUrl: f.webUrl.trim() } : {}) } });
      router.push(`/exams/${exam.id}`);
    } catch (err) { guard(err); }
  }

  return (
    <div className="grid gap-5">
      <header>
        <h1 className="h-page">Ujian</h1>
        <p className="muted">Kelola semua ujian sekolah.</p>
      </header>

      <div className="toolbar">
        <div className="tabs" role="tablist" aria-label="Filter status">
          {FILTERS.map(([label, value]) => (
            <button key={label} role="tab" aria-selected={filter === value} className="tab" onClick={() => setFilter(value)}>{label}</button>
          ))}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <label className="search"><Icon name="search" size={16} /><input type="search" placeholder="Cari judul ujian…" aria-label="Cari judul ujian" value={q} onChange={(e) => setQ(e.target.value)} /></label>
          <button className="btn btn-primary" onClick={() => setCreating(true)}><Icon name="plus" size={18} />Buat ujian</button>
        </div>
      </div>
      {error && !creating && <p role="alert" className="alert alert-bad">{error}</p>}

      {rows === null ? <p className="muted">Memuat…</p> : (
        <div className="exam-grid">
          {shown.map((x) => {
            const [cls, label] = EXAM_STATUS[x.status] ?? ['badge-muted', x.status];
            return (
              <article key={x.id} className="glass exam-card">
                <div className="grid gap-2">
                  <h2 className="font-bold text-lg leading-tight">{x.title}{x.mode === 'WEB' && <span className="badge badge-muted ml-2">Web</span>}</h2>
                  <span className={`badge badge-dot ${cls}`} style={{ justifySelf: 'start' }}>{label}</span>
                </div>
                <div className="exam-meta">
                  <span><Icon name="file" size={16} />{x.mode === 'WEB' ? 'Ujian web' : `${x._count.questions} soal`}</span>
                  <span><Icon name="users" size={16} />{x._count.assignments} kelas</span>
                  <span><Icon name="clock" size={16} />{x.durationMinutes} menit</span>
                  <span className="truncate">{x.startsAt ? fmtDate(x.startsAt) : 'Belum dijadwalkan'}</span>
                </div>
                <div className="exam-actions">
                  <Link href={`/exams/${x.id}`} className="btn btn-dark">Buka detail</Link>
                  {x.status === 'ACTIVE' && <Link href={`/exams/${x.id}`} className="btn">Pantau</Link>}
                </div>
              </article>
            );
          })}
          {shown.length === 0 && (
            <div className="empty-card">
              <h2 className="font-bold text-lg">{rows.length === 0 ? 'Buat ujian pertamamu' : 'Tidak ada ujian yang cocok'}</h2>
              <p className="muted text-sm">{rows.length === 0 ? 'Tulis soal, pilih kelas peserta, lalu buka ujiannya.' : 'Ganti filter atau kata kunci pencarian.'}</p>
              {rows.length === 0 && <button className="btn btn-dark" onClick={() => setCreating(true)}>Mulai sekarang</button>}
            </div>
          )}
        </div>
      )}

      {creating && (
        <Modal title="Buat ujian baru" onClose={() => setCreating(false)}>
          <form onSubmit={create} className="grid gap-4">
            <div>
              <label className="label" htmlFor="title">Judul ujian</label>
              <input id="title" className="input" required minLength={3} maxLength={150} autoFocus placeholder="Contoh: Matematika, Bab Aljabar" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="mode">Jenis ujian</label>
              <select id="mode" className="input" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>
                <option value="NATIVE">Soal di KawRexam</option>
                <option value="WEB">Ujian web (browser ujian terkunci)</option>
              </select>
            </div>
            {f.mode === 'WEB' && (
              <div>
                <label className="label" htmlFor="url">Alamat situs ujian</label>
                <input id="url" className="input" type="url" required placeholder="https://" pattern="https://.*" value={f.webUrl} onChange={(e) => setF({ ...f, webUrl: e.target.value })} />
                <p className="muted text-sm mt-1">Siswa membukanya di dalam KawRexam yang terkunci. Situs tambahan bisa diatur setelah ujian dibuat.</p>
              </div>
            )}
            <div>
              <label className="label" htmlFor="dur">Durasi (menit)</label>
              <input id="dur" className="input" type="number" required min={1} max={600} value={f.durationMinutes} onChange={(e) => setF({ ...f, durationMinutes: Number(e.target.value) })} />
            </div>
            {error && <p role="alert" className="alert alert-bad">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn" onClick={() => setCreating(false)}>Batal</button>
              <button className="btn btn-primary">{f.mode === 'WEB' ? 'Buat ujian web' : 'Lanjut ke soal'}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
