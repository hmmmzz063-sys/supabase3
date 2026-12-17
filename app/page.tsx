"use client";

import {
  ArrowDownToLine,
  ArrowUpRight,
  Cpu,
  BookOpen,
  CalendarDays,
  Check,
  CheckCheck,
  CircleAlert,
  Clock3,
  File,
  FileText,
  LoaderCircle,
  LogOut,
  Paperclip,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { FormEvent, ChangeEvent } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";

const BUCKET = "assignment-media";
const MAX_FILE_SIZE = 20 * 1024 * 1024;
const ALLOWED_FILE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain",
  "text/csv",
];

type AssignmentStatus = "todo" | "in_progress" | "completed";
type UserRole = "student" | "admin";

type Assignment = {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  due_date: string | null;
  status: AssignmentStatus;
  created_at: string;
};

type UserProfile = {
  id: string;
  email: string | null;
  full_name: string | null;
  role: UserRole;
};

type MediaItem = {
  id: string;
  user_id: string;
  assignment_id: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  file_size: number;
  created_at: string;
  signedUrl?: string;
};

const statusLabels: Record<AssignmentStatus, string> = {
  todo: "Belum dikerjakan",
  in_progress: "Sedang dikerjakan",
  completed: "Selesai",
};

const reviewStatusLabels: Record<AssignmentStatus, string> = {
  todo: "Menunggu ditinjau",
  in_progress: "Sedang diperiksa",
  completed: "Sudah dinilai",
};

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(date: string | null) {
  if (!date) return "Tanpa tenggat";
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(`${date}T00:00:00`));
}

function isImage(item: MediaItem) {
  return item.mime_type.startsWith("image/");
}

function initials(email: string) {
  return email.slice(0, 1).toUpperCase();
}

export default function Home() {
  const [session, setSession] = useState<Session | null>(null);
  const [role, setRole] = useState<UserRole | null>(null);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [authLoading, setAuthLoading] = useState(true);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | AssignmentStatus>("all");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [authMessage, setAuthMessage] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loadingData, setLoadingData] = useState(false);
  const [todayLabel, setTodayLabel] = useState("");
  const replacingMediaId = useRef<string | null>(null);
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});

  const user = session?.user ?? null;
  const isAdmin = role === "admin";

  useEffect(() => {
    setTodayLabel(
      new Intl.DateTimeFormat("id-ID", {
        weekday: "long",
        day: "numeric",
        month: "long",
      }).format(new Date()),
    );
  }, []);

  const loadData = useCallback(async () => {
    const client = supabase;
    if (!client || !user) return;
    setLoadingData(true);
    setError("");

    const [profileResult, assignmentResult, mediaResult] = await Promise.all([
      client.from("profiles").select("id, email, full_name, role"),
      client
        .from("assignments")
        .select("id, user_id, title, description, due_date, status, created_at")
        .order("created_at", { ascending: false }),
      client
        .from("assignment_media")
        .select("id, user_id, assignment_id, storage_path, file_name, mime_type, file_size, created_at")
        .order("created_at", { ascending: true }),
    ]);

    if (profileResult.error) {
      setRole("student");
      setError(`Gagal membaca profil dan role pengguna: ${profileResult.error.message}`);
      setLoadingData(false);
      return;
    }

    const loadedProfiles = (profileResult.data ?? []) as UserProfile[];
    const currentProfile = loadedProfiles.find((profile) => profile.id === user.id);
    if (!currentProfile) {
      setRole("student");
      setError("Profil akun belum tersedia. Jalankan pembaruan schema Supabase untuk membuat profil pengguna.");
      setLoadingData(false);
      return;
    }
    setProfiles(loadedProfiles);
    setRole(currentProfile.role);

    if (assignmentResult.error) {
      setError(assignmentResult.error.message);
      setLoadingData(false);
      return;
    }
    if (mediaResult.error) {
      setError(mediaResult.error.message);
      setLoadingData(false);
      return;
    }

    const signedUrlResults = await Promise.all(
      (mediaResult.data ?? []).map(async (item) => {
        const { data, error: signedUrlError } = await client.storage
          .from(BUCKET)
          .createSignedUrl(item.storage_path, 60 * 60);
        return {
          item: { ...item, signedUrl: data?.signedUrl } as MediaItem,
          error: signedUrlError,
        };
      }),
    );

    setAssignments((assignmentResult.data ?? []) as Assignment[]);
    setMedia(signedUrlResults.map(({ item }) => item));
    const signedUrlError = signedUrlResults.find(({ error: urlError }) => urlError)?.error;
    if (signedUrlError) setError(signedUrlError.message);
    setLoadingData(false);
  }, [user]);

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false);
      return;
    }
    let active = true;
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) setError(sessionError.message);
      setSession(data.session);
      setAuthLoading(false);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthLoading(false);
      setAuthMessage("");
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (user) void loadData();
    else {
      setAssignments([]);
      setMedia([]);
      setProfiles([]);
      setRole(null);
      setTitle("");
      setDescription("");
      setDueDate("");
      setEditingId(null);
    }
  }, [user, loadData]);

  const profilesById = useMemo(
    () => new Map(profiles.map((profile) => [profile.id, profile])),
    [profiles],
  );

  const filteredAssignments = useMemo(() => {
    const query = search.trim().toLowerCase();
    return assignments.filter((assignment) => {
      const matchesStatus = filter === "all" || assignment.status === filter;
      const matchesSearch =
        !query ||
        assignment.title.toLowerCase().includes(query) ||
        (assignment.description ?? "").toLowerCase().includes(query) ||
        (profilesById.get(assignment.user_id)?.email ?? "").toLowerCase().includes(query) ||
        (profilesById.get(assignment.user_id)?.full_name ?? "").toLowerCase().includes(query);
      return matchesStatus && matchesSearch;
    });
  }, [assignments, filter, profilesById, search]);

  const counts = useMemo(
    () => ({
      all: assignments.length,
      todo: assignments.filter((item) => item.status === "todo").length,
      in_progress: assignments.filter((item) => item.status === "in_progress").length,
      completed: assignments.filter((item) => item.status === "completed").length,
    }),
    [assignments],
  );

  function resetForm() {
    setTitle("");
    setDescription("");
    setDueDate("");
    setEditingId(null);
  }

  async function handleAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setError("");
    setAuthMessage("");
    const result =
      authMode === "signin"
        ? await supabase.auth.signInWithPassword({ email: authEmail, password: authPassword })
        : await supabase.auth.signUp({ email: authEmail, password: authPassword });
    setBusy(false);
    if (result.error) {
      setError(result.error.message);
      return;
    }
    if (authMode === "signup" && !result.data.session) {
      setAuthMessage("Akun berhasil dibuat. Silakan cek email untuk konfirmasi, lalu masuk.");
    }
  }

  async function handleSignOut() {
    if (!supabase) return;
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) setError(signOutError.message);
  }

  async function saveAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !user || (isAdmin && !editingId)) return;
    setBusy(true);
    setError("");

    const values = {
      title: title.trim(),
      description: description.trim() || null,
      due_date: dueDate || null,
    };
    const result = editingId
      ? await supabase.from("assignments").update(values).eq("id", editingId).select().single()
      : await supabase
          .from("assignments")
          .insert({ ...values, user_id: user.id })
          .select()
          .single();

    setBusy(false);
    if (result.error) {
      setError(result.error.message);
      return;
    }
    if (editingId) {
      setAssignments((current) =>
        current.map((item) => (item.id === editingId ? (result.data as Assignment) : item)),
      );
      setNotice("Tugas berhasil diperbarui.");
    } else {
      setAssignments((current) => [result.data as Assignment, ...current]);
      setNotice("Tugas berhasil ditambahkan.");
    }
    resetForm();
    window.setTimeout(() => setNotice(""), 3000);
  }

  function startEditing(assignment: Assignment) {
    setEditingId(assignment.id);
    setTitle(assignment.title);
    setDescription(assignment.description ?? "");
    setDueDate(assignment.due_date ?? "");
    window.requestAnimationFrame(() => {
      document.getElementById("assignment-form")?.scrollIntoView({ behavior: "smooth" });
    });
  }

  async function updateStatus(assignment: Assignment, status: AssignmentStatus) {
    if (!supabase) return;
    const { data, error: updateError } = await supabase
      .from("assignments")
      .update({ status })
      .eq("id", assignment.id)
      .select()
      .single();
    if (updateError) {
      setError(updateError.message);
      return;
    }
    setAssignments((current) =>
      current.map((item) => (item.id === assignment.id ? (data as Assignment) : item)),
    );
  }

  async function deleteAssignment(assignment: Assignment) {
    if (!supabase) return;
    if (!window.confirm(`Hapus tugas “${assignment.title}” beserta semua lampirannya?`)) return;
    setError("");
    const attachedMedia = media.filter((item) => item.assignment_id === assignment.id);
    const { error: deleteError } = await supabase
      .from("assignments")
      .delete()
      .eq("id", assignment.id);
    if (deleteError) {
      setError(deleteError.message);
      return;
    }
    setAssignments((current) => current.filter((item) => item.id !== assignment.id));
    setMedia((current) => current.filter((item) => item.assignment_id !== assignment.id));
    if (attachedMedia.length) {
      const { error: storageError } = await supabase.storage
        .from(BUCKET)
        .remove(attachedMedia.map((item) => item.storage_path));
      if (storageError) {
        setError(`Tugas terhapus, tetapi sebagian file gagal dibersihkan dari Storage: ${storageError.message}`);
        return;
      }
    }
    setNotice("Tugas dan lampirannya berhasil dihapus.");
    window.setTimeout(() => setNotice(""), 3000);
  }

  async function storeMedia(file: File, assignment: Assignment, replacingId?: string) {
    if (!supabase || !user) return;
    if (!ALLOWED_FILE_TYPES.includes(file.type)) {
      setError("Format file tidak didukung. Pilih foto, PDF, dokumen, spreadsheet, presentasi, atau teks.");
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      setError("Ukuran file maksimal 20 MB.");
      return;
    }
    setUploadingId(assignment.id);
    setError("");

    const oldItem = replacingId ? media.find((item) => item.id === replacingId) : undefined;
    const safeName = file.name.replace(/[^\w.-]/g, "_");
    const storagePath = `${user.id}/${assignment.id}/${crypto.randomUUID()}_${safeName}`;
    const { error: uploadError } = await supabase.storage
      .from(BUCKET)
      .upload(storagePath, file, { contentType: file.type, upsert: false });
    if (uploadError) {
      setError(uploadError.message);
      setUploadingId(null);
      return;
    }

    let item: MediaItem;
    if (oldItem) {
      const { data, error: updateError } = await supabase
        .from("assignment_media")
        .update({
          storage_path: storagePath,
          file_name: file.name,
          mime_type: file.type,
          file_size: file.size,
        })
        .eq("id", oldItem.id)
        .select()
        .single();
      if (updateError) {
        await supabase.storage.from(BUCKET).remove([storagePath]);
        setError(updateError.message);
        setUploadingId(null);
        return;
      }
      const { error: oldFileError } = await supabase.storage
        .from(BUCKET)
        .remove([oldItem.storage_path]);
      if (oldFileError) {
        setError(`Media diperbarui, tetapi file lama gagal dihapus: ${oldFileError.message}`);
      }
      item = data as MediaItem;
    } else {
      const { data, error: insertError } = await supabase
        .from("assignment_media")
        .insert({
          user_id: user.id,
          assignment_id: assignment.id,
          storage_path: storagePath,
          file_name: file.name,
          mime_type: file.type,
          file_size: file.size,
        })
        .select()
        .single();
      if (insertError) {
        await supabase.storage.from(BUCKET).remove([storagePath]);
        setError(insertError.message);
        setUploadingId(null);
        return;
      }
      item = data as MediaItem;
    }

    const { data: signedData, error: signedError } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(item.storage_path, 60 * 60);
    if (signedError) {
      setError(signedError.message);
      setUploadingId(null);
      await loadData();
      return;
    }
    const completeItem = { ...item, signedUrl: signedData.signedUrl };
    setMedia((current) =>
      oldItem
        ? current.map((currentItem) => (currentItem.id === oldItem.id ? completeItem : currentItem))
        : [...current, completeItem],
    );
    setUploadingId(null);
    setNotice(oldItem ? "Lampiran berhasil diperbarui." : "Lampiran berhasil diunggah.");
    window.setTimeout(() => setNotice(""), 3000);
  }

  async function handleFileChange(
    event: ChangeEvent<HTMLInputElement>,
    assignment: Assignment,
    replacingId?: string,
  ) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) await storeMedia(file, assignment, replacingId);
  }

  async function deleteMedia(item: MediaItem) {
    if (!supabase) return;
    if (!window.confirm(`Hapus lampiran “${item.file_name}”?`)) return;
    setError("");
    const { error: rowError } = await supabase.from("assignment_media").delete().eq("id", item.id);
    if (rowError) {
      setError(rowError.message);
      return;
    }
    setMedia((current) => current.filter((mediaItem) => mediaItem.id !== item.id));
    const { error: storageError } = await supabase.storage.from(BUCKET).remove([item.storage_path]);
    if (storageError) {
      setError(`Lampiran dihapus dari daftar, tetapi file gagal dibersihkan dari Storage: ${storageError.message}`);
      return;
    }
    setNotice("Lampiran berhasil dihapus.");
    window.setTimeout(() => setNotice(""), 3000);
  }

  if (!isSupabaseConfigured) {
    return (
      <main className="setup-screen">
        <div className="setup-card">
          <div className="brand-mark"><Cpu size={23} /></div>
          <span className="eyebrow">TASKKU // SYSTEM</span>
          <h1>Hubungkan ke Supabase</h1>
          <p>Tambahkan URL proyek dan anon key Supabase di file <code>.env.local</code> untuk mulai menggunakan aplikasi.</p>
          <div className="setup-code">
            <code>NEXT_PUBLIC_SUPABASE_URL=...</code>
            <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=...</code>
          </div>
          <p className="setup-footnote">Lihat <code>.env.local.example</code> dan jalankan SQL pada <code>supabase/schema.sql</code>.</p>
        </div>
      </main>
    );
  }

  if (authLoading) {
    return <main className="loading-screen"><LoaderCircle className="spin" size={28} /><span>Menyiapkan ruang tugas...</span></main>;
  }

  if (!user) {
    return (
      <main className="auth-screen">
        <aside className="auth-side">
          <div className="auth-brand"><span className="brand-mark"><Cpu size={22} /></span><span>task<span>ku</span></span></div>
          <div className="auth-copy">
            <span className="eyebrow light-eyebrow">BELAJAR LEBIH TERATUR</span>
            <h1>Semua tugas,<br />satu ruang.</h1>
            <p>Simpan tugas kuliah, pantau tenggat, dan kumpulkan semua berkasmu di satu tempat yang rapi.</p>
            <div className="auth-points">
              <span><Check size={16} /> Catat dan kelola tugas dengan mudah</span>
              <span><Check size={16} /> Simpan foto, PDF, dan dokumen</span>
              <span><Check size={16} /> File pribadi, hanya untukmu</span>
            </div>
          </div>
          <div className="auth-side-footer"><ShieldCheck size={15} /> Data tersimpan aman dengan Supabase</div>
          <div className="auth-decoration decoration-one" />
          <div className="auth-decoration decoration-two" />
        </aside>
        <section className="auth-main">
          <div className="auth-form-wrap">
            <div className="mobile-brand"><span className="brand-mark"><Cpu size={20} /></span>task<span>ku</span></div>
            <span className="eyebrow">{authMode === "signin" ? "SELAMAT DATANG KEMBALI" : "MULAI SEKARANG"}</span>
            <h2>{authMode === "signin" ? "Masuk ke akunmu" : "Buat akun baru"}</h2>
            <p className="form-subtitle">{authMode === "signin" ? "Lanjutkan mengatur tugas kuliahmu." : "Buat akun untuk mulai mengatur tugasmu."}</p>
            {error && <div className="alert error-alert"><CircleAlert size={16} />{error}</div>}
            {authMessage && <div className="alert success-alert"><Check size={16} />{authMessage}</div>}
            <form onSubmit={handleAuth} className="auth-form">
              <label htmlFor="email">Email</label>
              <input id="email" type="email" placeholder="nama@email.com" autoComplete="email" value={authEmail} onChange={(event) => setAuthEmail(event.target.value)} required />
              <label htmlFor="password">Kata sandi</label>
              <input id="password" type="password" placeholder="Minimal 6 karakter" autoComplete={authMode === "signin" ? "current-password" : "new-password"} minLength={6} value={authPassword} onChange={(event) => setAuthPassword(event.target.value)} required />
              <button className="button primary auth-submit" type="submit" disabled={busy}>
                {busy ? <LoaderCircle className="spin" size={17} /> : null}
                {busy ? "Memproses..." : authMode === "signin" ? "Masuk" : "Daftar"}
                {!busy && <ArrowUpRight size={17} />}
              </button>
            </form>
            <div className="auth-switch">
              {authMode === "signin" ? "Belum punya akun?" : "Sudah punya akun?"}
              <button type="button" onClick={() => { setAuthMode(authMode === "signin" ? "signup" : "signin"); setError(""); setAuthMessage(""); }}>
                {authMode === "signin" ? "Daftar gratis" : "Masuk"}
              </button>
            </div>
            <div className="auth-privacy"><ShieldCheck size={14} /> Data dan lampiranmu tetap privat</div>
          </div>
        </section>
      </main>
    );
  }

  if (role === null) {
    return <main className="loading-screen"><LoaderCircle className="spin" size={28} /><span>Memuat profil akun...</span></main>;
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" aria-label="Taskku">
          <span className="brand-mark"><Cpu size={21} /></span>
          <span>task<span>ku</span></span>
        </a>
        <div className="sidebar-label">{isAdmin ? "PANEL GURU" : "MENU UTAMA"}</div>
        <nav className="side-nav">
          <button className={`nav-item ${filter === "all" ? "active" : ""}`} onClick={() => setFilter("all")}><BookOpen size={18} /><span>{isAdmin ? "Semua pengumpulan" : "Semua tugas"}</span><span className="nav-count">{counts.all}</span></button>
          <button className={`nav-item ${filter === "todo" ? "active" : ""}`} onClick={() => setFilter("todo")}><CircleAlert size={18} /><span>{isAdmin ? reviewStatusLabels.todo : statusLabels.todo}</span><span className="nav-count">{counts.todo}</span></button>
          <button className={`nav-item ${filter === "in_progress" ? "active" : ""}`} onClick={() => setFilter("in_progress")}><Clock3 size={18} /><span>{isAdmin ? reviewStatusLabels.in_progress : statusLabels.in_progress}</span><span className="nav-count">{counts.in_progress}</span></button>
          <button className={`nav-item ${filter === "completed" ? "active" : ""}`} onClick={() => setFilter("completed")}><CheckCheck size={18} /><span>{isAdmin ? reviewStatusLabels.completed : statusLabels.completed}</span><span className="nav-count">{counts.completed}</span></button>
        </nav>
        <div className="sidebar-bottom">
          <div className="storage-note"><span className="storage-icon"><ShieldCheck size={17} /></span><div><strong>File tetap aman</strong><small>Disimpan privat di cloud</small></div></div>
          <button className="user-profile" onClick={() => void handleSignOut()} title="Keluar">
            <span className="avatar">{initials(user.email ?? "U")}</span>
            <span className="profile-copy"><strong>{user.email}</strong><small>{isAdmin ? "Guru / admin" : "Akun murid"}</small></span>
            <LogOut size={17} className="logout-icon" />
          </button>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">Taskku <span>/</span> <strong>{filter === "all" ? (isAdmin ? "Semua pengumpulan" : "Semua tugas") : (isAdmin ? reviewStatusLabels[filter] : statusLabels[filter])}</strong></div>
          <div className="topbar-right"><span className="today-label"><CalendarDays size={16} />{todayLabel}</span><span className="avatar top-avatar">{initials(user.email ?? "U")}</span></div>
        </header>

        <div className="content-wrap">
          <section className="welcome-row">
            <div><span className="eyebrow">{isAdmin ? "DASHBOARD GURU" : "RUANG KERJAMU"}</span><h1>{isAdmin ? "Pantau tugas murid." : "Hai, siap produktif?"} <span>✦</span></h1><p>{isAdmin ? "Lihat pengumpulan dan tinjau lampiran dari murid." : "Atur tugasmu hari ini, selangkah demi selangkah."}</p></div>
            <div className="welcome-badge"><span className="badge-icon"><CheckCheck size={17} /></span><span><strong>{isAdmin ? `${counts.todo} perlu ditinjau` : `${counts.completed} tugas selesai`}</strong><small>{isAdmin ? `${profiles.filter((profile) => profile.role === "student").length} akun murid` : "kamu sudah melangkah jauh"}</small></span></div>
          </section>

          {error && <div className="alert error-alert page-alert"><CircleAlert size={16} />{error}<button onClick={() => setError("")} aria-label="Tutup"><X size={15} /></button></div>}
          {notice && <div className="alert success-alert page-alert"><Check size={16} />{notice}<button onClick={() => setNotice("")} aria-label="Tutup"><X size={15} /></button></div>}

          {(!isAdmin || editingId) && <section className="task-form-card" id="assignment-form">
            <div className="form-card-heading">
              <span className="form-card-icon">{editingId ? <Pencil size={18} /> : <Plus size={19} />}</span>
              <div><h2>{editingId ? "Edit tugas" : "Tambah tugas baru"}</h2><p>{editingId ? "Perbarui detail tugas tanpa mengubah status tinjauan." : "Catat tugas baru agar tidak ada yang terlewat."}</p></div>
              {editingId && <button className="icon-button cancel-edit" onClick={resetForm} aria-label="Batalkan edit"><X size={17} /></button>}
            </div>
            <form onSubmit={saveAssignment} className="task-form">
              <div className="form-field title-field"><label htmlFor="task-title">Nama tugas</label><input id="task-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Contoh: Esai sosiologi — perubahan sosial" required maxLength={150} /></div>
              <div className="form-field date-field"><label htmlFor="due-date">Tenggat waktu</label><div className="date-input-wrap"><CalendarDays size={16} /><input id="due-date" type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></div></div>
              <div className="form-field description-field"><label htmlFor="description">Catatan <span>(opsional)</span></label><textarea id="description" rows={2} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Tambahkan detail atau catatan tugas..." maxLength={2000} /></div>
              <div className="form-submit-row"><span><Paperclip size={14} /> Lampiran bisa ditambahkan setelah tugas dibuat</span><button className="button primary" type="submit" disabled={busy}>{busy ? <LoaderCircle className="spin" size={16} /> : editingId ? <Check size={16} /> : <Plus size={16} />}{editingId ? "Simpan perubahan" : "Tambah tugas"}</button></div>
            </form>
          </section>}

          <section className="tasks-section">
            <div className="tasks-heading">
              <div><h2>{isAdmin ? "Pengumpulan murid" : "Daftar tugas"} <span className="task-total">{filteredAssignments.length}</span></h2><p>{isAdmin ? "Buka lampiran untuk melihat hasil kerja murid." : "Tetap fokus, satu tugas dalam satu waktu."}</p></div>
              <label className="search-box"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={isAdmin ? "Cari tugas atau murid..." : "Cari tugas..."} /><kbd>⌘ K</kbd></label>
            </div>

            {loadingData ? (
              <div className="empty-state"><LoaderCircle className="spin" size={25} /><p>Memuat tugasmu...</p></div>
            ) : filteredAssignments.length === 0 ? (
              <div className="empty-state">
                <span className="empty-icon">{search || filter !== "all" ? <Search size={23} /> : <FileText size={23} />}</span>
                <h3>{search || filter !== "all" ? "Tugas tidak ditemukan" : isAdmin ? "Belum ada pengumpulan" : "Belum ada tugas"}</h3>
                <p>{search || filter !== "all" ? "Coba kata kunci atau filter yang berbeda." : isAdmin ? "Pengumpulan murid akan muncul di sini." : "Tambahkan tugas pertamamu menggunakan formulir di atas."}</p>
                {search && <button className="text-button" onClick={() => setSearch("")}>Hapus pencarian</button>}
              </div>
            ) : (
              <div className="task-list">
                {filteredAssignments.map((assignment) => {
                  const attached = media.filter((item) => item.assignment_id === assignment.id);
                  const student = profilesById.get(assignment.user_id);
                  return (
                    <article className={`task-card status-${assignment.status}`} key={assignment.id}>
                      <div className="task-card-main">
                        <div className="task-status-dot" />
                        <div className="task-details">
                          <div className="task-title-row"><h3>{assignment.title}</h3><span className={`status-pill pill-${assignment.status}`}>{isAdmin ? reviewStatusLabels[assignment.status] : statusLabels[assignment.status]}</span></div>
                          {isAdmin && <p className="task-description"><strong>{student?.full_name || student?.email || "Murid"}</strong>{student?.full_name && student.email ? ` · ${student.email}` : ""}</p>}
                          {assignment.description && <p className="task-description">{assignment.description}</p>}
                          <div className="task-meta"><span className={assignment.due_date && assignment.due_date < new Date().toISOString().slice(0, 10) && assignment.status !== "completed" ? "overdue" : ""}><CalendarDays size={14} />{formatDate(assignment.due_date)}</span><span><Paperclip size={14} />{attached.length} lampiran</span></div>
                          {attached.length > 0 && (
                            <div className="media-grid">
                              {attached.map((item) => (
                                <div className={`media-item ${isImage(item) ? "image-media" : ""}`} key={item.id}>
                                  {isImage(item) && item.signedUrl ? <a href={item.signedUrl} target="_blank" rel="noreferrer" className="media-thumb"><img src={item.signedUrl} alt={item.file_name} /></a> : <span className="file-icon">{item.mime_type === "application/pdf" ? <FileText size={18} /> : <File size={18} />}</span>}
                                  <div className="media-info"><strong title={item.file_name}>{item.file_name}</strong><small>{formatBytes(item.file_size)}</small></div>
                                  {item.signedUrl && <a className="media-action" href={item.signedUrl} download={item.file_name} title={isImage(item) ? "Buka foto" : "Unduh file"}><ArrowDownToLine size={15} /></a>}
                                  {!isAdmin && <>
                                    <button className="media-action" onClick={() => { replacingMediaId.current = item.id; fileInputs.current[assignment.id]?.click(); }} title="Ganti file"><Pencil size={14} /></button>
                                    <button className="media-action danger-action" onClick={() => void deleteMedia(item)} title="Hapus lampiran"><Trash2 size={14} /></button>
                                  </>}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="task-actions">
                          {isAdmin ? (
                            <>
                              <select aria-label={`Status ${assignment.title}`} value={assignment.status} onChange={(event) => void updateStatus(assignment, event.target.value as AssignmentStatus)} className="status-select">
                                <option value="todo">{reviewStatusLabels.todo}</option><option value="in_progress">{reviewStatusLabels.in_progress}</option><option value="completed">{reviewStatusLabels.completed}</option>
                              </select>
                              <button className="icon-button" onClick={() => startEditing(assignment)} title="Edit tugas"><Pencil size={16} /></button>
                            </>
                          ) : <>
                            <button className="icon-button" onClick={() => startEditing(assignment)} title="Edit tugas"><Pencil size={16} /></button>
                            <button className="icon-button delete-task" onClick={() => void deleteAssignment(assignment)} title="Hapus tugas"><Trash2 size={16} /></button>
                          </>}
                        </div>
                      </div>
                      {!isAdmin && <div className="task-card-footer">
                        <button className="upload-button" disabled={uploadingId === assignment.id} onClick={() => { replacingMediaId.current = null; fileInputs.current[assignment.id]?.click(); }}>
                          {uploadingId === assignment.id ? <LoaderCircle className="spin" size={15} /> : <Upload size={15} />}
                          {uploadingId === assignment.id ? "Mengunggah..." : "Unggah lampiran"}
                        </button>
                        <input
                          ref={(element) => { fileInputs.current[assignment.id] = element; }}
                          type="file"
                          accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv"
                          hidden
                          onChange={(event) => {
                            const replacingId = replacingMediaId.current;
                            replacingMediaId.current = null;
                            void handleFileChange(event, assignment, replacingId ?? undefined);
                          }}
                        />
                        <span className="file-hint">Foto, PDF, dokumen · maks. 20 MB</span>
                      </div>}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
          <footer className="page-footer"><span>Taskku</span><span>Tugas tertata. Fokus tetap menyala. <span className="footer-spark">✦</span></span></footer>
        </div>
      </main>
    </div>
  );
}
