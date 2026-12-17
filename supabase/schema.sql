-- Ruang Tugas: jalankan seluruh file ini di Supabase SQL Editor.
-- Autentikasi memakai auth.users; profiles menyimpan data profil aplikasi.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  full_name text,
  role text not null default 'student',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_role_check check (role in ('student', 'admin'))
);

alter table public.profiles
  add column if not exists role text not null default 'student';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'profiles_role_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_role_check check (role in ('student', 'admin'));
  end if;
end;
$$;

create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 150),
  description text,
  due_date date,
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists assignments_user_id_created_at_idx
  on public.assignments (user_id, created_at desc);
create index if not exists assignments_user_id_due_date_idx
  on public.assignments (user_id, due_date);

-- Dibutuhkan agar FK komposit media memastikan pemilik tugas dan media sama.
create unique index if not exists assignments_id_user_id_unique
  on public.assignments (id, user_id);

create table if not exists public.assignment_media (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  assignment_id uuid not null references public.assignments (id) on delete cascade,
  storage_path text not null unique,
  file_name text not null,
  mime_type text not null,
  file_size bigint not null check (file_size > 0 and file_size <= 20971520),
  created_at timestamptz not null default now(),
  constraint assignment_media_owner_matches_assignment
    foreign key (assignment_id, user_id)
    references public.assignments (id, user_id)
    on delete cascade
);

create index if not exists assignment_media_user_assignment_idx
  on public.assignment_media (user_id, assignment_id);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists assignments_set_updated_at on public.assignments;
create trigger assignments_set_updated_at
before update on public.assignments
for each row execute function public.set_updated_at();

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', '')
  )
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

insert into public.profiles (id, email, full_name)
select
  id,
  email,
  coalesce(raw_user_meta_data ->> 'full_name', '')
from auth.users
on conflict (id) do update set email = excluded.email;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

create or replace function public.prevent_student_review_status_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception 'An assignment owner cannot be changed';
  end if;

  if new.status is distinct from old.status
    and not (select public.is_admin()) then
    raise exception 'Only a teacher admin can change the review status';
  end if;
  return new;
end;
$$;

drop trigger if exists assignments_prevent_student_status_change on public.assignments;
create trigger assignments_prevent_student_status_change
before update on public.assignments
for each row execute function public.prevent_student_review_status_change();

alter table public.profiles enable row level security;
alter table public.assignments enable row level security;
alter table public.assignment_media enable row level security;

drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles for select to authenticated
  using ((select auth.uid()) = id or (select public.is_admin()));
drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles for update to authenticated
  using ((select auth.uid()) = id or (select public.is_admin()))
  with check ((select auth.uid()) = id or (select public.is_admin()));

drop policy if exists "Users can view own assignments" on public.assignments;
create policy "Users can view own assignments"
  on public.assignments for select to authenticated
  using ((select auth.uid()) = user_id or (select public.is_admin()));
drop policy if exists "Users can create own assignments" on public.assignments;
create policy "Users can create own assignments"
  on public.assignments for insert to authenticated
  with check ((select auth.uid()) = user_id and not (select public.is_admin()));
drop policy if exists "Users can update own assignments" on public.assignments;
create policy "Users can update own assignments"
  on public.assignments for update to authenticated
  using ((select auth.uid()) = user_id or (select public.is_admin()))
  with check ((select auth.uid()) = user_id or (select public.is_admin()));
drop policy if exists "Users can delete own assignments" on public.assignments;
create policy "Users can delete own assignments"
  on public.assignments for delete to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can view own media" on public.assignment_media;
create policy "Users can view own media"
  on public.assignment_media for select to authenticated
  using ((select auth.uid()) = user_id or (select public.is_admin()));
drop policy if exists "Users can create own media" on public.assignment_media;
create policy "Users can create own media"
  on public.assignment_media for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.assignments a
      where a.id = assignment_id and a.user_id = (select auth.uid())
    )
  );
drop policy if exists "Users can update own media" on public.assignment_media;
create policy "Users can update own media"
  on public.assignment_media for update to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.assignments a
      where a.id = assignment_id and a.user_id = (select auth.uid())
    )
  );
drop policy if exists "Users can delete own media" on public.assignment_media;
create policy "Users can delete own media"
  on public.assignment_media for delete to authenticated
  using ((select auth.uid()) = user_id);

-- GRANT memberi akses tabel ke role Supabase; RLS tetap membatasi baris per pengguna.
grant usage on schema public to authenticated;
revoke all on table public.profiles from public, anon, authenticated;
grant select on table public.profiles to authenticated;
grant update (full_name) on table public.profiles to authenticated;
revoke all on table public.assignments from public, anon;
revoke all on table public.assignment_media from public, anon;
grant select, insert, update, delete on table public.assignments to authenticated;
grant select, insert, update, delete on table public.assignment_media to authenticated;

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'assignment-media',
  'assignment-media',
  false,
  20971520,
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/plain',
    'text/csv'
  ]
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users can view own assignment files" on storage.objects;
create policy "Users can view own assignment files"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'assignment-media'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (select public.is_admin())
    )
  );
drop policy if exists "Users can upload own assignment files" on storage.objects;
create policy "Users can upload own assignment files"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'assignment-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
drop policy if exists "Users can update own assignment files" on storage.objects;
create policy "Users can update own assignment files"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'assignment-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'assignment-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
drop policy if exists "Users can delete own assignment files" on storage.objects;
create policy "Users can delete own assignment files"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'assignment-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
