"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Image as ImageIcon,
  FileText,
  ShieldCheck,
  ArrowLeft,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// AdminNav — the second column of the admin console, styled to match the
// Discord chat shell's ChannelSidebar (glass-panel, icon-badge header, rounded
// nav rows, active = bg-primary/15 + primary icon). Self-contained + full
// height + independently scrollable, so the page can render it full-width on
// mobile when the body is hidden.
// ---------------------------------------------------------------------------

const TABS: { href: string; icon: LucideIcon; label: string; hint: string }[] = [
  { href: "/admin", icon: LayoutDashboard, label: "Overview", hint: "Access & users" },
  { href: "/admin/assets", icon: ImageIcon, label: "Assets", hint: "Swappable game assets" },
  { href: "/admin/content", icon: FileText, label: "Content", hint: "Generated artifacts" },
];

export function AdminNav() {
  const pathname = usePathname();

  const isActive = (href: string) =>
    href === "/admin" ? pathname === "/admin" : pathname.startsWith(href);

  return (
    <nav
      aria-label="Admin sections"
      className="glass-panel flex h-full w-full flex-col overflow-hidden rounded-none sm:w-62 sm:shrink-0 sm:rounded-2xl"
    >
      {/* Header — icon badge + title + eyebrow (mirrors ChannelSidebar). */}
      <header className="flex items-center gap-2.5 border-b border-border/60 px-3.5 py-3">
        <span
          aria-hidden
          className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary ring-1 ring-primary/25"
          style={{ boxShadow: "0 0 16px -6px var(--glow)" }}
        >
          <ShieldCheck className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-heading text-sm font-semibold leading-tight text-foreground">
            Admin Console
          </span>
          <span className="mt-0.5 block text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
            Platform control
          </span>
        </span>
      </header>

      {/* Nav body — independently scrollable section list. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2.5">
        <p className="px-2 pb-1 pt-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70">
          Sections
        </p>
        <ul className="space-y-0.5">
          {TABS.map((tab) => {
            const active = isActive(tab.href);
            const Icon = tab.icon;
            return (
              <li key={tab.href}>
                <Link
                  href={tab.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "group flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm font-medium transition-colors",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "bg-primary/15 text-foreground"
                      : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                  )}
                >
                  <Icon
                    className={cn(
                      "size-4 shrink-0",
                      active
                        ? "text-primary"
                        : "text-muted-foreground/70 group-hover:text-foreground",
                    )}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1 truncate">{tab.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Footer — return to the command center. */}
      <footer className="border-t border-border/60 px-2 py-2">
        <Link
          href="/command-center"
          className={cn(
            "flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm font-medium transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
          )}
        >
          <ArrowLeft className="size-4 shrink-0 text-muted-foreground/70" aria-hidden />
          <span className="min-w-0 flex-1 truncate">Command Center</span>
        </Link>
      </footer>
    </nav>
  );
}

export default AdminNav;
