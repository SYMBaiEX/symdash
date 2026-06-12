const shimmer =
  "bg-[length:200%_100%] bg-gradient-to-r from-card via-[color-mix(in_oklch,var(--muted)_85%,var(--primary)_8%)] to-card motion-safe:animate-[skeleton-shimmer_1.4s_linear_infinite] motion-reduce:bg-muted/60 motion-reduce:bg-none";

export default function AppLoading() {
  return (
    <div
      className="flex min-h-0 w-full flex-1 flex-col gap-4 overflow-hidden bg-background p-4 sm:p-6"
      role="status"
      aria-busy="true"
      aria-live="polite"
    >
      <span className="sr-only">Loading workspace</span>
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className={`${shimmer} mb-3 h-7 w-56 max-w-[70vw] rounded-xl`} />
          <div className={`${shimmer} h-3 w-80 max-w-[84vw] rounded`} />
        </div>
        <div className={`${shimmer} hidden h-9 w-28 rounded-xl sm:block`} />
      </div>
      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section className="glass-panel flex min-h-0 flex-col gap-4 rounded-2xl p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="neu rounded-2xl border border-white/[0.06] p-4">
                <div className={`${shimmer} mb-5 h-3 w-1/2 rounded`} />
                <div className={`${shimmer} h-8 w-2/3 rounded-lg`} />
              </div>
            ))}
          </div>
          <div className="grid min-h-0 flex-1 gap-3 xl:grid-cols-2">
            {[0, 1].map((i) => (
              <div key={i} className="neu rounded-2xl border border-white/[0.06] p-4">
                <div className={`${shimmer} mb-4 h-4 w-1/3 rounded`} />
                <div className="flex flex-col gap-3">
                  {[0, 1, 2, 3].map((row) => (
                    <div key={row} className="flex items-center gap-3">
                      <div className={`${shimmer} size-9 rounded-xl`} />
                      <div className="min-w-0 flex-1">
                        <div className={`${shimmer} mb-2 h-3 w-3/5 rounded`} />
                        <div className={`${shimmer} h-2.5 w-2/5 rounded`} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
        <aside className="hidden min-h-0 lg:block">
          <div className="glass-panel h-full rounded-2xl p-4">
            <div className={`${shimmer} mb-5 h-4 w-2/5 rounded`} />
            <div className="flex flex-col gap-3">
              {[0, 1, 2, 3, 4].map((row) => (
                <div key={row} className={`${shimmer} h-12 rounded-xl`} />
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
