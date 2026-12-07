"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS: readonly { href: string; label: string; exact?: boolean }[] = [
  { href: "/dashboard", label: "Today", exact: true },
  { href: "/dashboard/picks", label: "Past picks" },
  { href: "/dashboard/digest", label: "Digest" },
  { href: "/dashboard/watchlist", label: "Watchlist" },
  { href: "/dashboard/scorecard", label: "Scorecard" },
  { href: "/dashboard/accuracy", label: "Accuracy" },
  { href: "/dashboard/performance", label: "Performance" },
  { href: "/dashboard/runs", label: "Runs" },
  { href: "/dashboard/queue", label: "Queue" },
  { href: "/dashboard/alerts", label: "Alerts" },
  { href: "/dashboard/actions", label: "Actions" },
];

export function DashboardNav() {
  const pathname = usePathname();

  return (
    <nav className="nav">
      {LINKS.map((link) => {
        const active = link.exact
          ? pathname === link.href
          : pathname === link.href || pathname.startsWith(`${link.href}/`);
        return (
          <Link
            key={link.href}
            href={link.href}
            className={active ? "active" : undefined}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
