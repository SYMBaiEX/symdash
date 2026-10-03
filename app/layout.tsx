import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Space_Grotesk } from "next/font/google";
import { ConvexAuthNextjsServerProvider } from "@convex-dev/auth/nextjs/server";
import { Providers } from "@/components/providers";
import { isWorkOSAuthConfigured } from "@/lib/workos-config";
import "./globals.css";

const geistSans = Geist({ variable: "--font-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const spaceGrotesk = Space_Grotesk({
  variable: "--font-heading",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL ?? "https://symdash.com",
  ),
  applicationName: "SYMDash",
  title: {
    default: "SYMDash - AI Command Center",
    template: "%s - SYMDash",
  },
  description:
    "Create AI-run companies, approve integrations, and watch agents do real work in a living deep-space command center.",
  keywords: [
    "AI workspace",
    "agent command center",
    "team collaboration",
    "workflow automation",
    "AI companies",
  ],
  creator: "SYMDash",
  publisher: "SYMDash",
  category: "productivity",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    siteName: "SYMDash",
    title: "SYMDash - AI Command Center",
    description:
      "Create AI-run companies, approve integrations, and watch agents do real work in a living deep-space command center.",
    url: "/",
  },
  twitter: {
    card: "summary",
    title: "SYMDash - AI Command Center",
    description:
      "Create AI-run companies, approve integrations, and watch agents do real work in a living deep-space command center.",
  },
  // The <link rel="manifest"> is injected automatically from app/manifest.ts.
  appleWebApp: {
    capable: true,
    title: "SYMDash",
    statusBarStyle: "black-translucent",
  },
  formatDetection: { telephone: false },
  icons: {
    // favicon.ico + icon.svg are picked up by file convention; declare the
    // Apple touch icon (generated into public/) explicitly.
    apple: [{ url: "/apple-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover", // safe-area insets (notch / home indicator)
  interactiveWidget: "resizes-content",
  colorScheme: "dark light",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0B0C0E" },
    { media: "(prefers-color-scheme: light)", color: "#F3F5F7" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const workosEnabled = isWorkOSAuthConfigured();
  return (
    <ConvexAuthNextjsServerProvider>
      <html
        lang="en"
        className={`${geistSans.variable} ${geistMono.variable} ${spaceGrotesk.variable} h-full antialiased`}
        suppressHydrationWarning
      >
        <body className="bg-background text-foreground min-h-full">
          <Providers workosEnabled={workosEnabled}>{children}</Providers>
        </body>
      </html>
    </ConvexAuthNextjsServerProvider>
  );
}
