import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthForm } from "@/components/auth/AuthForm";
import { SignupStatusGate } from "./SignupStatusGate";

export const metadata: Metadata = {
  title: "Sign up",
  description: "Create your Space Case command center.",
};

export default function SignUpPage() {
  // AuthForm reads `redirectTo` via useSearchParams → needs a Suspense boundary.
  // `defaultMode="signup"` opens the form on the Create-account tab. Middleware
  // redirects already-authenticated users to /command-center.
  //
  // SignupStatusGate checks the public users.signupStatus query: when an admin
  // has locked sign-ups it replaces the form with the lock notice (+ the global
  // announcement) instead of letting visitors discover the lock post-submit.
  return (
    <Suspense fallback={<div className="min-h-screen bg-starfield" />}>
      <SignupStatusGate>
        <AuthForm defaultMode="signup" />
      </SignupStatusGate>
    </Suspense>
  );
}
