"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import {
  Apple,
  ArrowRight,
  Check,
  CircleAlert,
  Download,
  MonitorDown,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DESKTOP_RELEASE } from "@/lib/desktop-downloads";
import { cn } from "@/lib/utils";

const RELEASES = [
  {
    name: "SYMDash for macOS",
    detail: "Universal build for Apple silicon and Intel Macs",
    icon: Apple,
    href: DESKTOP_RELEASE.mac.url,
    version: DESKTOP_RELEASE.mac.version,
    size: DESKTOP_RELEASE.mac.size,
    checksum: DESKTOP_RELEASE.mac.sha256,
    storeUrl: null,
    status: "Apple notarized",
    notice:
      "Signed with a Developer ID, notarized by Apple, and ready to prompt for future automatic updates.",
    verified: true,
    recommended: true,
  },
  {
    name: "SYMDash for Windows",
    detail: "One installer with x64 and ARM64 application builds",
    icon: MonitorDown,
    href: DESKTOP_RELEASE.windows.url,
    version: DESKTOP_RELEASE.windows.version,
    size: DESKTOP_RELEASE.windows.size,
    checksum: DESKTOP_RELEASE.windows.sha256,
    storeUrl: DESKTOP_RELEASE.windows.storeUrl,
    status: "Windows verified",
    notice:
      "Signed with a Public Trust certificate through Azure Artifact Signing and verified by Windows. Microsoft signs the Store package after certification.",
    verified: true,
    recommended: false,
  },
] as const;

export function DesktopDownloads() {
  const reduceMotion = useReducedMotion();

  return (
    <LandingShellSection>
      <motion.div
        initial={reduceMotion ? false : { opacity: 0, y: 12 }}
        animate={reduceMotion ? {} : { opacity: 1, y: 0 }}
        transition={{ duration: 0.45 }}
        className="mx-auto max-w-2xl text-center"
      >
        <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-primary">
          Desktop early access
        </p>
        <h1 className="font-heading text-4xl font-bold tracking-tight text-glow sm:text-5xl">
          Your command center, closer.
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
          Install SYMDash once, then use the same account, servers, messages,
          voice rooms, workflows, and AI crew you already have on the web.
          Direct installs check for updates when the app opens.
        </p>
      </motion.div>

      <div className="mt-9 grid gap-4 lg:grid-cols-2">
        {RELEASES.map((release, index) => {
          const Icon = release.icon;
          const NoticeIcon = release.verified ? ShieldCheck : CircleAlert;

          return (
            <motion.article
              key={release.name}
              initial={reduceMotion ? false : { opacity: 0, y: 18 }}
              animate={reduceMotion ? {} : { opacity: 1, y: 0 }}
              transition={{ delay: 0.1 + index * 0.08, duration: 0.4 }}
              className={cn(
                "glass-panel specular relative flex flex-col overflow-hidden rounded-3xl p-6",
                release.recommended && "ring-1 ring-primary/30",
              )}
            >
              {release.recommended && (
                <span className="absolute right-4 top-4 rounded-full bg-primary/12 px-2.5 py-1 text-[9px] font-semibold uppercase tracking-widest text-primary ring-1 ring-primary/25">
                  Recommended
                </span>
              )}

              <span className="mb-5 flex size-11 items-center justify-center rounded-2xl bg-primary/12 ring-1 ring-primary/25">
                <Icon className="size-5 text-primary" aria-hidden />
              </span>

              <h2 className="font-heading text-xl font-semibold tracking-tight">
                {release.name}
              </h2>
              <p className="mt-1.5 min-h-10 text-sm leading-relaxed text-muted-foreground">
                {release.detail}
              </p>

              <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-muted-foreground">
                <span>Version {release.version}</span>
                <span>{release.size}</span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1",
                    release.verified
                      ? "text-emerald-300/90"
                      : "text-amber-200/80",
                  )}
                >
                  <NoticeIcon className="size-3.5" aria-hidden />
                  {release.status}
                </span>
              </div>

              <Button asChild size="lg" className="mt-6 w-full rounded-2xl">
                <a href={release.href}>
                  <Download className="size-4.5" aria-hidden />
                  Download
                </a>
              </Button>

              {release.storeUrl && (
                <Button
                  asChild
                  variant="outline"
                  className="mt-2 w-full rounded-2xl"
                >
                  <a
                    href={release.storeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <MonitorDown className="size-4" aria-hidden />
                    View in Microsoft Store
                  </a>
                </Button>
              )}

              <p
                className={cn(
                  "mt-4 flex items-start gap-2 rounded-xl px-3 py-2.5 text-[11px] leading-relaxed ring-1",
                  release.verified
                    ? "bg-emerald-500/[0.07] text-emerald-100/70 ring-emerald-400/15"
                    : "bg-amber-500/[0.07] text-amber-100/70 ring-amber-400/15",
                )}
              >
                <NoticeIcon
                  className="mt-0.5 size-3.5 shrink-0"
                  aria-hidden
                />
                {release.notice}
              </p>

              <details className="mt-3 text-[10px] text-muted-foreground/60">
                <summary className="cursor-pointer select-none hover:text-muted-foreground">
                  SHA-256 checksum
                </summary>
                <code className="mt-2 block break-all font-mono leading-relaxed">
                  {release.checksum}
                </code>
              </details>
            </motion.article>
          );
        })}
      </div>

      <motion.section
        initial={reduceMotion ? false : { opacity: 0, y: 14 }}
        animate={reduceMotion ? {} : { opacity: 1, y: 0 }}
        transition={{ delay: 0.3, duration: 0.4 }}
        className="glass-inset mt-5 rounded-3xl p-6 sm:p-7"
        aria-labelledby="account-heading"
      >
        <div className="grid items-center gap-6 md:grid-cols-[1fr_auto]">
          <div>
            <div className="mb-2 flex items-center gap-2 text-primary">
              <Sparkles className="size-4" aria-hidden />
              <span className="text-[10px] font-semibold uppercase tracking-widest">
                One account everywhere
              </span>
            </div>
            <h2
              id="account-heading"
              className="font-heading text-xl font-semibold tracking-tight"
            >
              Sign in, or make your first command center.
            </h2>
            <ul className="mt-3 grid gap-2 text-xs text-muted-foreground sm:grid-cols-3">
              {[
                "Install the desktop app",
                "Sign in or create an account",
                "Sync and updates run automatically",
              ].map((item) => (
                <li key={item} className="flex items-center gap-2">
                  <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-primary/12 text-primary ring-1 ring-primary/25">
                    <Check className="size-2.5" aria-hidden />
                  </span>
                  {item}
                </li>
              ))}
            </ul>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row md:flex-col">
            <Button asChild className="rounded-xl">
              <Link href="/signup">
                Create account
                <ArrowRight className="size-4" aria-hidden />
              </Link>
            </Button>
            <Button asChild variant="outline" className="rounded-xl">
              <Link href="/signin">Sign in</Link>
            </Button>
          </div>
        </div>
      </motion.section>
    </LandingShellSection>
  );
}

function LandingShellSection({ children }: { children: React.ReactNode }) {
  return (
    <section className="mx-auto flex min-h-full w-full max-w-5xl flex-col justify-center px-5 py-10 sm:px-6 sm:py-12">
      {children}
    </section>
  );
}
