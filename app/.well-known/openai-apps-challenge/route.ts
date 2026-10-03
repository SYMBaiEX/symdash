export const dynamic = "force-dynamic";

export function GET() {
  const challenge = process.env.OPENAI_APPS_CHALLENGE;
  if (!challenge) {
    return new Response("Not found", { status: 404 });
  }

  return new Response(challenge, {
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
