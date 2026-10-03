import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthForm } from "@/components/auth/AuthForm";
import { isWorkOSAuthConfigured } from "@/lib/workos-config";

export const metadata: Metadata = {
  title: "Sign up",
  description: "Create your SYMDash command center.",
};

export default function SignUpPage() {
  // AuthForm reads `redirectTo` via useSearchParams → needs a Suspense boundary.
  // `defaultMode="signup"` opens the form on the Create-account tab. Middleware
  // redirects already-authenticated users to /command-center.
  //
  // The form keeps verified-email account recovery available even when brand
  // new sign-ups are locked; the backend remains the authoritative gate.
  return (
    <Suspense fallback={<div className="min-h-screen bg-starfield" />}>
      <AuthForm
        defaultMode="signup"
        workosEnabled={isWorkOSAuthConfigured()}
      />
    </Suspense>
  );
}
