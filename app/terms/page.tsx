import type { Metadata } from "next";
import Link from "next/link";
import { LandingShell } from "@/components/landing/LandingShell";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "Terms governing access to and use of SYMDash.",
};

const sections = [
  {
    title: "Using SYMDash",
    body: "You must provide accurate account information, keep your credentials secure, and use SYMDash only in compliance with applicable law. You are responsible for activity under your account and for the people and agents you authorize in your workspaces.",
  },
  {
    title: "Your content",
    body: "You retain ownership of content you submit. You grant us the limited rights needed to host, process, transmit, display, and back up that content so we can operate SYMDash. You represent that you have the rights needed to submit and use the content and integrations you connect.",
  },
  {
    title: "Acceptable use",
    body: "Do not use SYMDash to violate law or third-party rights, distribute malware, abuse or disrupt systems, gain unauthorized access, impersonate others, send unlawful spam, or create or distribute illegal content. We may limit or suspend access when reasonably necessary to protect users, the service, or third parties.",
  },
  {
    title: "AI features",
    body: "AI-generated output may be inaccurate, incomplete, or unsuitable for your purpose. Review important output before relying on it. You are responsible for agent instructions, connected tools, approvals, and actions performed through your account.",
  },
  {
    title: "Third-party services",
    body: "Integrations and linked services are provided by third parties and are governed by their own terms. We are not responsible for third-party services, content, or availability.",
  },
  {
    title: "Service changes",
    body: "We may improve, change, or discontinue features and may update these terms. We will post updated terms here and revise the effective date. Continued use after an update means you accept the revised terms.",
  },
  {
    title: "Disclaimers and liability",
    body: "To the extent permitted by law, SYMDash is provided as available without warranties of uninterrupted or error-free operation. SYMX Labs is not liable for indirect, incidental, special, consequential, or punitive damages arising from use of the service.",
  },
  {
    title: "Termination",
    body: "You may stop using SYMDash at any time. We may suspend or terminate access for material violations of these terms, security risk, unlawful activity, or nonpayment where a paid service applies.",
  },
] as const;

export default function TermsPage() {
  return (
    <LandingShell>
      <main className="mx-auto w-full max-w-4xl px-6 py-14 sm:px-8 sm:py-20">
        <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.24em] text-primary">
          Legal
        </p>
        <h1 className="font-heading text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
          Terms of Service
        </h1>
        <p className="mt-4 text-sm text-muted-foreground">
          Effective July 29, 2026
        </p>
        <p className="mt-8 max-w-3xl text-base leading-7 text-muted-foreground">
          These terms govern your access to and use of SYMDash, including the
          website and desktop applications provided by SYMX Labs.
        </p>

        <div className="mt-12 space-y-10">
          {sections.map((section) => (
            <section key={section.title} aria-labelledby={section.title}>
              <h2
                id={section.title}
                className="font-heading text-xl font-semibold text-foreground"
              >
                {section.title}
              </h2>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">
                {section.body}
              </p>
            </section>
          ))}
        </div>

        <section
          className="mt-12 rounded-2xl border border-border/70 bg-card/55 p-6"
          aria-labelledby="terms-contact"
        >
          <h2
            id="terms-contact"
            className="font-heading text-xl font-semibold text-foreground"
          >
            Contact
          </h2>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Questions about these terms can be sent to{" "}
            <a
              href="mailto:hello@symdash.com"
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              hello@symdash.com
            </a>
            . See our{" "}
            <Link
              href="/privacy"
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              Privacy Policy
            </Link>{" "}
            for information about data handling.
          </p>
        </section>
      </main>
    </LandingShell>
  );
}
