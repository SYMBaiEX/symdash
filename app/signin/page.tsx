import { Suspense } from "react";
import { AuthForm } from "@/components/auth/AuthForm";

export default function SignInPage() {
  // AuthForm reads `redirectTo` via useSearchParams → needs a Suspense boundary.
  return (
    <Suspense fallback={<div className="min-h-screen bg-starfield" />}>
      <AuthForm />
    </Suspense>
  );
}
