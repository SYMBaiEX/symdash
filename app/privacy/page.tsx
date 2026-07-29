import type { Metadata } from "next";
import Link from "next/link";
import { LandingShell } from "@/components/landing/LandingShell";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How SYMDash collects, uses, stores, and protects information.",
};

const sections = [
  {
    title: "Information we collect",
    body: [
      "Account and profile information, such as your name, email address, avatar, authentication identifiers, and workspace memberships.",
      "Content you choose to create or share through SYMDash, including messages, files, server and channel details, agent instructions, workflow data, and support requests.",
      "Technical and usage information needed to operate and protect the service, such as device and browser details, IP address, diagnostics, feature interactions, and security events.",
      "Microphone, camera, notification, or similar device access only when you enable a feature that needs it and grant the relevant operating-system permission.",
    ],
  },
  {
    title: "How we use information",
    body: [
      "We use information to provide accounts, communication, collaboration, AI-agent, workflow, notification, and support features; synchronize your data; keep the service secure; diagnose problems; and improve SYMDash.",
      "We do not sell personal information. We do not use private workspace content to advertise to you.",
    ],
  },
  {
    title: "Service providers and integrations",
    body: [
      "We use infrastructure and service providers to host the application, store and synchronize data, authenticate users, deliver real-time communication, send notifications, and monitor reliability. These providers process information only as needed to provide their services to us.",
      "If you connect a third-party integration or AI provider, SYMDash sends the information needed to perform the action you request. Those services process information under their own terms and privacy policies.",
    ],
  },
  {
    title: "Storage, retention, and security",
    body: [
      "We retain information while your account or workspace is active and as reasonably necessary to provide the service, meet legal obligations, resolve disputes, and protect the service. Retention can vary by data type and workspace settings.",
      "We use administrative, technical, and organizational safeguards designed to protect information. No online service can guarantee absolute security.",
    ],
  },
  {
    title: "Your choices and rights",
    body: [
      "You can update profile information and notification permissions in the application. Workspace owners and administrators control workspace content and membership according to their roles.",
      "You may request access, correction, export, or deletion of personal information by contacting us. We may need to verify your identity before completing a request.",
    ],
  },
  {
    title: "Children",
    body: [
      "SYMDash is not directed to children under 13, and we do not knowingly collect personal information from children under 13. If you believe a child has provided personal information, contact us so we can investigate and take appropriate action.",
    ],
  },
  {
    title: "Changes to this policy",
    body: [
      "We may update this policy as SYMDash evolves. We will post the updated policy here and revise the effective date. Material changes may also be communicated in the application or by email.",
    ],
  },
] as const;

export default function PrivacyPage() {
  return (
    <LandingShell>
      <main className="mx-auto w-full max-w-4xl px-6 py-14 sm:px-8 sm:py-20">
        <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.24em] text-primary">
          Legal
        </p>
        <h1 className="font-heading text-4xl font-bold tracking-tight text-foreground sm:text-5xl">
          Privacy Policy
        </h1>
        <p className="mt-4 text-sm text-muted-foreground">
          Effective July 29, 2026
        </p>
        <p className="mt-8 max-w-3xl text-base leading-7 text-muted-foreground">
          This policy explains how SYMX Labs (&ldquo;we,&rdquo; &ldquo;us,&rdquo;
          or &ldquo;our&rdquo;) handles information when you use SYMDash,
          including the website and desktop applications.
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
              <div className="mt-3 space-y-3">
                {section.body.map((paragraph) => (
                  <p
                    key={paragraph}
                    className="text-sm leading-6 text-muted-foreground"
                  >
                    {paragraph}
                  </p>
                ))}
              </div>
            </section>
          ))}
        </div>

        <section
          className="mt-12 rounded-2xl border border-border/70 bg-card/55 p-6"
          aria-labelledby="privacy-contact"
        >
          <h2
            id="privacy-contact"
            className="font-heading text-xl font-semibold text-foreground"
          >
            Contact us
          </h2>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Privacy questions or requests can be sent to{" "}
            <a
              href="mailto:hello@symdash.com"
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              hello@symdash.com
            </a>
            . You can also use our{" "}
            <Link
              href="/contact"
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              contact page
            </Link>
            .
          </p>
        </section>
      </main>
    </LandingShell>
  );
}
