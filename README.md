# Taskku

Aplikasi Next.js untuk mengelola tugas kuliah dengan Supabase Auth, Postgres, dan Storage.

## Menyiapkan Supabase

1. Buat proyek Supabase dan buka **SQL Editor**.
2. Jalankan seluruh isi [`supabase/schema.sql`](./supabase/schema.sql). Script ini membuat `profiles`, `assignments`, `assignment_media`, bucket privat, trigger profil pengguna, dan kebijakan Row Level Security.
3. Aktifkan autentikasi email/password di **Authentication → Providers → Email**.
4. Salin `.env.local.example` menjadi `.env.local`, lalu isi URL proyek dan anon/publishable key dari **Project Settings → API**:

   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-supabase-publishable-key
   ```

Jangan gunakan `service_role` key di browser atau commit `.env.local`.

### Menjadikan akun guru sebagai admin

Daftarkan atau buat akun guru melalui autentikasi email terlebih dahulu. Setelah profilnya tersedia, jalankan di SQL Editor dengan email guru yang sebenarnya:

```sql
update public.profiles
set role = 'admin'
where email = 'guru@sekolah.sch.id';
```

Akun baru otomatis ber-role `student`. Hanya pemilik proyek yang sebaiknya menjalankan perintah promosi admin; role tidak bisa diubah dari aplikasi. Admin dapat melihat pengumpulan dan lampiran semua murid, mengedit detail tugas, serta memperbarui status tinjauan.

### Jika muncul `permission denied for table assignments`

Jalankan grant berikut di Supabase SQL Editor. Grant memberi role login akses tabel; kebijakan RLS di schema tetap membatasi data ke pemilik akun.

```sql
grant usage on schema public to authenticated;
revoke all on table public.profiles from public, anon, authenticated;
grant select on table public.profiles to authenticated;
grant update (full_name) on table public.profiles to authenticated;
revoke all on table public.assignments from public, anon;
revoke all on table public.assignment_media from public, anon;
grant select, insert, update, delete on table public.assignments to authenticated;
grant select, insert, update, delete on table public.assignment_media to authenticated;
```

Grant yang sama juga sudah ada di [`supabase/schema.sql`](./supabase/schema.sql).

## Menjalankan aplikasi

```bash
npm install
npm run dev
```

Buka `http://localhost:3000`. Untuk membuat build produksi, jalankan `npm run build`, lalu `npm run start`.

## Fitur

- Daftar dan masuk dengan email/password; akun baru otomatis menjadi murid.
- Murid membuat, mengedit, menghapus, mencari, dan memfilter tugas serta mengunggah lampiran.
- Admin/guru melihat semua pengumpulan dan foto/dokumen murid, mencari berdasarkan nama/email, serta memperbarui status tinjauan.
- Unggah, ganti, dan hapus foto, PDF, dokumen Office, serta file teks (maksimal 20 MB).
- Foto ditampilkan di daftar tugas; file lain dapat diunduh.
- `assignment_media.assignment_id` menghubungkan lampiran ke tugas, sedangkan `storage_path` merujuk file di bucket privat. URL bertanda tangan dibuat saat file ditampilkan dan berlaku selama satu jam.
- RLS membatasi data murid ke pemilik akun, sementara admin dapat meninjau seluruh pengumpulan. Role admin hanya dapat ditetapkan lewat SQL tepercaya.
