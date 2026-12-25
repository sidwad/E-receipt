import type { Metadata, Viewport } from "next";
import { Nav } from "./_components/nav";
import "./globals.css";

export const metadata: Metadata = {
  title: "Expenses",
  description: "Receipts in, annual tax reports out, one per company.",
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#1f2937" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        <Nav />
        <main className="mx-auto max-w-4xl px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
