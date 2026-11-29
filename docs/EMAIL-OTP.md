# Kode OTP lewat email (Resend)

## Setup Resend
1. Buat akun di resend.com, tambahkan dan verifikasi domain pengirim (DNS: SPF dan DKIM).
2. Buat API key.
3. Di service **backend** (Railway), isi variable:
   - `RESEND_API_KEY` = API key tadi
   - `MAIL_FROM` = `KAWREXAM <noreply@domainlu.id>` (domain harus sudah terverifikasi di Resend)
4. Deploy ulang dan jalankan `prisma db push` (tabel `email_otps` dan kolom `emailOtpEnabled` baru).

Tanpa dua variable itu: di production pengiriman ditolak dengan pesan jelas; di development kode dicetak ke log backend.

## Cara kerja
- **Daftar admin**: formulir diisi, kode aktivasi dicek (belum dipakai), lalu kode 6 angka dikirim ke email. Akun baru dibuat dan kode aktivasi baru terpakai setelah kode email benar. Kode berlaku 15 menit, 5 kali salah menghanguskan pendaftaran, kirim ulang tiap 60 detik (maksimal 5 kali). Jika `RESEND_API_KEY` dan `MAIL_FROM` belum diisi, pendaftaran langsung jadi tanpa verifikasi email (seperti sebelumnya).
- Admin mengaktifkan di menu **Keamanan**: kode dikirim ke email akunnya, harus diverifikasi dulu (membuktikan email benar-benar menerima). Kode pemulihan dibuat otomatis kalau belum ada.
- Saat masuk: sandi benar, lalu kode 6 angka dikirim ke email. Berlaku 10 menit, sekali pakai, 5 kali salah per kode, jeda 60 detik antar kiriman, maksimal 5 kiriman per jam.
- Kode disimpan hanya sebagai hash berkunci. Salah kode ikut hitungan kunci akun.
- Boleh aktif bersama authenticator: login meminta kode authenticator, dengan tombol "Kirim kode ke email" sebagai cadangan.
- Email gagal terkirim tidak mengunci admin: kode pemulihan tetap bisa dipakai di langkah verifikasi.

## Endpoint
- `POST /api/v1/auth/admin/register` -> `202 { verification, pendingId, emailHint }` (atau `201` langsung login jika email belum diatur)
- `POST /api/v1/auth/admin/register/verify` `{ pendingId, code }` dan `/register/resend` `{ pendingId }`
- `POST /api/v1/auth/admin/login` -> `{ mfaRequired, mfaToken, methods, emailSent, emailHint }`
- `POST /api/v1/auth/admin/login/mfa/send-email` `{ mfaToken }`
- `POST /api/v1/auth/admin/login/mfa` `{ mfaToken, code }`
- `GET /api/v1/admin/security`, `POST /security/email-otp/start | enable | disable/start | disable`
- `GET /api/v1/admin/overview` (data beranda dashboard)
