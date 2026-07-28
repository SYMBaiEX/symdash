import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthForm } from "@/components/auth/AuthForm";

export const metadata: Metadata = {
  title: "Reset password",
  description: "Set a new password for your Space Case account.",
};

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-starfield" />}>
      <AuthForm defaultView="forgot" />
    </Suspense>
  );
}
