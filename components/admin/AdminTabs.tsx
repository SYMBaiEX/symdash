"use client";

import { createElement } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Image as ImageIcon, FileText } from "lucide-react";

import { cn } from "@/lib/utils";

const TABS = [
  { href: "/admin", icon: LayoutDashboard, label: "Overview" },
  { href: "/admin/assets", icon: ImageIcon, label: "Assets" },
  { href: "/admin/content", icon: FileText, label: "Content" },
] as const;

/** Sub-navigation shared across the admin routes (/admin, /admin/assets, /admin/content). */
export function AdminTabs() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Admin sections"
      className="flex items-center gap-1 border-b border-border/40 px-3 sm:px-6"
    >
      {TABS.map((tab) => {
        const active =
          tab.href === "/admin"
            ? pathname === "/admin"
            : pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active
                ? "text-primary"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {createElement(tab.icon, { className: "size-3.5", "aria-hidden": true })}
            {tab.label}
            {active && (
              <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-primary ring-glow" />
            )}
          </Link>
        );
      })}
    </nav>
  );
}
