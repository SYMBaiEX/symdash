import { Suspense } from "react";
import type { Metadata } from "next";
import { ResetPasswordForm } from "@/components/auth/ResetPasswordForm";

export const metadata: Metadata = {
  title: "Reset password",
  description: "Set a new password for your Space Case account.",
};

// WorkOS password-reset emails link here with ?token=… . Set this URL as the
// Password Reset redirect in the WorkOS dashboard. useSearchParams → Suspense.
export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-starfield" />}>
      <ResetPasswordForm />
    </Suspense>
  );
}
