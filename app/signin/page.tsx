import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthForm } from "@/components/auth/AuthForm";
import { isWorkOSAuthConfigured } from "@/lib/workos-config";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to your SYMDash command center.",
};

export default function SignInPage() {
  // AuthForm reads `redirectTo` via useSearchParams → needs a Suspense boundary.
  return (
    <Suspense fallback={<div className="min-h-screen bg-starfield" />}>
      <AuthForm workosEnabled={isWorkOSAuthConfigured()} />
    </Suspense>
  );
}
