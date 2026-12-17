import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Taskku — Kelola tugas dengan cerdas",
  description: "Kelola tugas, tenggat, dan lampiran dalam satu ruang.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
