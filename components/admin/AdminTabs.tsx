"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Image as ImageIcon,
  FileText,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// AdminTabs — the in-content tab strip for the admin console. The admin
// sub-sections (Overview / Assets / Content) are SEPARATE ROUTES, so this is a
// row of next/link <Link> tabs, active-highlighted by usePathname(). Replaces
// the old col-2 AdminNav rail now that global tools live in HomeSidebar.
//
// Mirrors AdminNav's section list + icons; styled to match the Discord shell
// (active = bg-primary/15 + primary icon, inactive = muted hover).
// ---------------------------------------------------------------------------

const TABS: { href: string; icon: LucideIcon; label: string }[] = [
  { href: "/admin", icon: LayoutDashboard, label: "Overview" },
  { href: "/admin/assets", icon: ImageIcon, label: "Assets" },
  { href: "/admin/content", icon: FileText, label: "Content" },
];

export function AdminTabs() {
  const pathname = usePathname() ?? "";

  // Overview matches /admin exactly; the others match by prefix.
  const isActive = (href: string) =>
    href === "/admin" ? pathname === "/admin" : pathname.startsWith(href);

  return (
    <nav
      aria-label="Admin sections"
      className="flex items-center gap-1 border-b border-border/60 px-2 py-2 sm:px-3"
    >
      {TABS.map((tab) => {
        const active = isActive(tab.href);
        const Icon = tab.icon;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "group flex min-h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors",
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
            <span className="truncate">{tab.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

export default AdminTabs;
