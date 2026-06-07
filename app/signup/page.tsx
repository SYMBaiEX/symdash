import { Suspense } from "react";
import { AuthForm } from "@/components/auth/AuthForm";

export default function SignUpPage() {
  // AuthForm reads `redirectTo` via useSearchParams → needs a Suspense boundary.
  // `defaultMode="signup"` opens the form on the Create-account tab. Middleware
  // redirects already-authenticated users to /command-center.
  return (
    <Suspense fallback={<div className="min-h-screen bg-starfield" />}>
      <AuthForm defaultMode="signup" />
    </Suspense>
  );
}
