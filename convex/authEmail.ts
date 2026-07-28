import type { EmailConfig } from "@auth/core/providers/email";
import {
  generateRandomString,
  type RandomReader,
} from "@oslojs/crypto/random";
import { sendEmail } from "./lib/email";

const DIGITS = "0123456789";
const CODE_TTL_SECONDS = 10 * 60;

const secureRandom: RandomReader = {
  read(bytes) {
    crypto.getRandomValues(bytes);
  },
};

function renderCodeEmail(options: {
  code: string;
  purpose: "verify" | "reset";
}): { subject: string; html: string; text: string } {
  const reset = options.purpose === "reset";
  const subject = reset
    ? "Reset your Space Case password"
    : "Verify your Space Case email";
  const heading = reset ? "Reset your password" : "Verify your email";
  const intro = reset
    ? "Use this one-time code to choose a new Space Case password."
    : "Use this one-time code to finish creating your Space Case account.";

  return {
    subject,
    html: `<!doctype html>
<html>
  <body style="margin:0;background:#0a0c12;color:#e7ebf3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <div style="max-width:480px;margin:0 auto;padding:40px 24px;">
      <p style="margin:0 0 10px;text-align:center;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#8b93a7;">Space Case</p>
      <div style="background:#11141d;border:1px solid #232838;border-radius:20px;padding:32px 28px;text-align:center;">
        <h1 style="margin:0 0 12px;font-size:24px;color:#f3f6fc;">${heading}</h1>
        <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#a6adc0;">${intro}</p>
        <div style="display:inline-block;padding:14px 20px;border-radius:14px;background:rgba(91,124,255,.12);color:#9ab0ff;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:28px;font-weight:700;letter-spacing:8px;">${options.code}</div>
        <p style="margin:24px 0 0;font-size:12px;color:#6b7286;">This code expires in 10 minutes. If you did not request it, you can ignore this email.</p>
      </div>
    </div>
  </body>
</html>`,
    text: `${heading}\n\n${intro}\n\nCode: ${options.code}\n\nThis code expires in 10 minutes. If you did not request it, you can ignore this email.`,
  };
}

function codeProvider(
  id: "spacecase-verify" | "spacecase-reset",
  purpose: "verify" | "reset",
): EmailConfig {
  return {
    id,
    type: "email",
    name: purpose === "reset" ? "Space Case password reset" : "Space Case email verification",
    from: process.env.INVITE_FROM_EMAIL || "Space Case <onboarding@resend.dev>",
    maxAge: CODE_TTL_SECONDS,
    generateVerificationToken: () =>
      generateRandomString(secureRandom, DIGITS, 8),
    async sendVerificationRequest({ identifier, token }) {
      const message = renderCodeEmail({ code: token, purpose });
      const result = await sendEmail({
        to: identifier,
        ...message,
      });
      if (!result.sent) {
        throw new Error(
          result.skipped
            ? "Email delivery is not configured"
            : `Email delivery failed: ${result.reason}`,
        );
      }
    },
  };
}

export const SpaceCaseVerificationCode = codeProvider(
  "spacecase-verify",
  "verify",
);

export const SpaceCasePasswordResetCode = codeProvider(
  "spacecase-reset",
  "reset",
);
