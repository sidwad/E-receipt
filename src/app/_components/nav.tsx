"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV = [
  { href: "/", label: "Overview" },
  { href: "/capture", label: "Snap" },
  { href: "/review", label: "Review" },
  { href: "/chat", label: "Assistant" },
  { href: "/expenses", label: "Expenses" },
  { href: "/reports", label: "Reports" },
  { href: "/companies", label: "Companies" },
  { href: "/security", label: "Security" },
];

export function Nav() {
  const path = usePathname();
  if (path.startsWith("/login") || path === "/privacy") return null;
  return (
    <header className="border-b border-slate-200 bg-white">
      <nav className="mx-auto flex max-w-4xl flex-wrap items-center gap-1 px-4 py-3 text-sm">
        <span className="mr-3 hidden font-semibold sm:inline">Expenses</span>
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} className="rounded-md px-3 py-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900">
            {n.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
