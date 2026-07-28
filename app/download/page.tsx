import type { Metadata } from "next";
import { DesktopDownloads } from "@/components/landing/DesktopDownloads";
import { LandingShell } from "@/components/landing/LandingShell";

export const metadata: Metadata = {
  title: "Download",
  description:
    "Download the Space Case desktop app for macOS or Windows, then sign in or create your command center.",
  alternates: {
    canonical: "/download",
  },
};

export default function DownloadPage() {
  return (
    <LandingShell>
      <DesktopDownloads />
    </LandingShell>
  );
}
