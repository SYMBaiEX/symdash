/**
 * Transactional email via Resend (https://resend.com).
 *
 * `sendEmail` is a plain async helper meant to be called from inside a Convex
 * ACTION (it uses `fetch` + `process.env`, neither of which exist in queries/
 * mutations). It degrades gracefully: with no `RESEND_API_KEY` configured it
 * returns `{ sent: false, skipped: true }` instead of throwing, so flows that
 * also produce a shareable link still succeed when email isn't wired up.
 *
 * Env:
 *  - RESEND_API_KEY    — Resend secret (required to actually send).
 *  - INVITE_FROM_EMAIL — "From" header, e.g. `Space Case <onboarding@resend.dev>`.
 *                        Resend only sends from a VERIFIED domain; the
 *                        `onboarding@resend.dev` sender works out of the box but
 *                        delivers only to the Resend account owner until you
 *                        verify your own domain.
 *  - INVITE_REPLY_TO   — optional Reply-To (e.g. a real human inbox).
 */

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const DEFAULT_FROM = "Space Case <onboarding@resend.dev>";

export interface SendEmailArgs {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  /** Override the configured Reply-To for this message. */
  replyTo?: string;
}

export type SendEmailResult =
  | { sent: true; id: string | null; skipped?: false }
  | { sent: false; skipped: true; reason: "no_api_key" }
  | { sent: false; skipped?: false; reason: string };

/** Send one transactional email through Resend. Never throws; returns a result. */
export async function sendEmail(args: SendEmailArgs): Promise<SendEmailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { sent: false, skipped: true, reason: "no_api_key" };

  const from = process.env.INVITE_FROM_EMAIL || DEFAULT_FROM;
  const replyTo = args.replyTo || process.env.INVITE_REPLY_TO || undefined;

  try {
    const res = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: Array.isArray(args.to) ? args.to : [args.to],
        subject: args.subject,
        html: args.html,
        ...(args.text ? { text: args.text } : {}),
        ...(replyTo ? { reply_to: replyTo } : {}),
      }),
    });

    if (!res.ok) {
      // Surface Resend's message (e.g. unverified-domain / sandbox-recipient).
      let detail = `HTTP ${res.status}`;
      try {
        const body = (await res.json()) as { message?: string; name?: string };
        if (body?.message) detail = body.message;
        else if (body?.name) detail = body.name;
      } catch {
        /* non-JSON error body — keep the status code */
      }
      return { sent: false, reason: detail };
    }

    const body = (await res.json().catch(() => null)) as { id?: string } | null;
    return { sent: true, id: body?.id ?? null };
  } catch (err) {
    return {
      sent: false,
      reason: err instanceof Error ? err.message : "network_error",
    };
  }
}

/** HTML-escape a string for safe interpolation into the email template. */
function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Render the Discord-style "you've been invited" email. Inline styles only
 * (email clients strip <style>/external CSS); dark Starlight palette with a
 * plaintext fallback URL so it works even when buttons are blocked.
 */
export function renderInviteEmail(opts: {
  companyName: string;
  inviterName: string | null;
  role: "member" | "guest";
  url: string;
}): { subject: string; html: string; text: string } {
  const company = esc(opts.companyName);
  const inviter = opts.inviterName ? esc(opts.inviterName) : null;
  const url = esc(opts.url);
  const initial = esc(opts.companyName.charAt(0).toUpperCase() || "S");
  const lead = inviter
    ? `${inviter} invited you to join`
    : "You've been invited to join";

  const subject = inviter
    ? `${opts.inviterName} invited you to ${opts.companyName} on Space Case`
    : `You're invited to ${opts.companyName} on Space Case`;

  const html = `<!doctype html>
<html>
  <body style="margin:0;background:#0a0c12;color:#e7ebf3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <div style="max-width:480px;margin:0 auto;padding:40px 24px;">
      <div style="text-align:center;margin-bottom:8px;">
        <span style="display:inline-block;font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#8b93a7;">Space Case</span>
      </div>
      <div style="background:#11141d;border:1px solid #232838;border-radius:20px;padding:32px 28px;text-align:center;">
        <div style="width:64px;height:64px;line-height:64px;margin:0 auto 16px;border-radius:18px;background:rgba(99,140,255,0.14);color:#7aa2ff;font-size:28px;font-weight:700;">${initial}</div>
        <p style="margin:0 0 4px;font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:#8b93a7;">${esc(lead)}</p>
        <h1 style="margin:0 0 8px;font-size:24px;font-weight:700;color:#f3f6fc;">${company}</h1>
        <p style="margin:0 0 24px;font-size:14px;color:#a6adc0;">Joining as ${esc(opts.role)}.</p>
        <a href="${url}" style="display:inline-block;background:#5b7cff;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:13px 28px;border-radius:14px;">Join Server</a>
        <p style="margin:24px 0 0;font-size:12px;color:#6b7286;word-break:break-all;">Or open this link:<br/><a href="${url}" style="color:#7aa2ff;">${url}</a></p>
      </div>
      <p style="text-align:center;margin:20px 0 0;font-size:11px;color:#565d70;">If you weren't expecting this, you can safely ignore this email.</p>
    </div>
  </body>
</html>`;

  const text = `${opts.inviterName ? `${opts.inviterName} invited you` : "You've been invited"} to join ${opts.companyName} on Space Case (as ${opts.role}).

Join here: ${opts.url}

If you weren't expecting this, you can ignore this email.`;

  return { subject, html, text };
}
