import { Suspense } from "react";
import { ResetPasswordForm } from "@/components/auth/ResetPasswordForm";

// WorkOS password-reset emails link here with ?token=… . Set this URL as the
// Password Reset redirect in the WorkOS dashboard. useSearchParams → Suspense.
export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-starfield" />}>
      <ResetPasswordForm />
    </Suspense>
  );
}
