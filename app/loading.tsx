export default function RootLoading() {
  return (
    <main
      className="relative flex min-h-dvh w-full flex-col items-center justify-center bg-starfield px-6 py-12"
      role="status"
      aria-busy="true"
      aria-live="polite"
    >
      <span className="sr-only">Loading Space Case</span>
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/2 h-[520px] w-[820px] -translate-x-1/2 rounded-full bg-primary/10 blur-[150px]" />
        <div className="absolute bottom-0 left-0 h-[360px] w-[440px] rounded-full bg-primary/[0.06] blur-[120px]" />
      </div>
      <section className="relative z-10 flex w-full max-w-3xl flex-col items-center text-center">
        <div className="glass-inset mb-6 size-14 rounded-2xl bg-[length:200%_100%] bg-gradient-to-r from-card via-[color-mix(in_oklch,var(--muted)_85%,var(--primary)_8%)] to-card motion-safe:animate-[skeleton-shimmer_1.4s_linear_infinite] motion-reduce:bg-muted/60 motion-reduce:bg-none" />
        <div className="mb-4 h-14 w-72 max-w-[80vw] rounded-xl bg-[length:200%_100%] bg-gradient-to-r from-card via-[color-mix(in_oklch,var(--muted)_85%,var(--primary)_8%)] to-card motion-safe:animate-[skeleton-shimmer_1.4s_linear_infinite] motion-reduce:bg-muted/60 motion-reduce:bg-none sm:h-16 sm:w-96" />
        <div className="h-4 w-80 max-w-[84vw] rounded bg-[length:200%_100%] bg-gradient-to-r from-card via-[color-mix(in_oklch,var(--muted)_85%,var(--primary)_8%)] to-card motion-safe:animate-[skeleton-shimmer_1.4s_linear_infinite] motion-reduce:bg-muted/60 motion-reduce:bg-none" />
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <div className="h-11 w-36 rounded-2xl bg-[length:200%_100%] bg-gradient-to-r from-card via-[color-mix(in_oklch,var(--muted)_85%,var(--primary)_8%)] to-card motion-safe:animate-[skeleton-shimmer_1.4s_linear_infinite] motion-reduce:bg-muted/60 motion-reduce:bg-none" />
          <div className="h-11 w-36 rounded-2xl bg-[length:200%_100%] bg-gradient-to-r from-card via-[color-mix(in_oklch,var(--muted)_85%,var(--primary)_8%)] to-card motion-safe:animate-[skeleton-shimmer_1.4s_linear_infinite] motion-reduce:bg-muted/60 motion-reduce:bg-none" />
        </div>
      </section>
    </main>
  );
}
