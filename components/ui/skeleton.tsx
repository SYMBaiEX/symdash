import { cn } from "@/lib/utils"

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("motion-safe:animate-pulse rounded-md bg-muted", className)}
      {...props}
    />
  )
}

function SkeletonNavRow({ className }: { className?: string }) {
  return (
    <div className={cn("flex min-h-11 items-center gap-3 px-2 py-2", className)}>
      <Skeleton className="size-8 shrink-0 rounded-lg" />
      <Skeleton className="h-3 w-2/3 flex-1 rounded" />
    </div>
  )
}

function SkeletonDmRow({ className }: { className?: string }) {
  return (
    <div className={cn("flex min-h-11 items-center gap-3 px-2 py-2", className)}>
      <Skeleton className="size-9 shrink-0 rounded-full" />
      <div className="flex flex-1 flex-col gap-1.5">
        <Skeleton className="h-3 w-1/2 rounded" />
        <Skeleton className="h-2.5 w-1/3 rounded" />
      </div>
    </div>
  )
}

function SkeletonCard({ className }: { className?: string }) {
  return (
    <div className={cn("glass-inset rounded-2xl h-24 p-4 flex flex-col justify-between", className)}>
      <Skeleton className="h-3 w-2/5 rounded" />
      <div className="flex flex-col gap-1.5">
        <Skeleton className="h-2.5 w-full rounded" />
        <Skeleton className="h-2.5 w-3/4 rounded" />
      </div>
    </div>
  )
}

const ROW_WIDTHS = ["w-2/3", "w-3/4", "w-1/2", "w-4/5", "w-3/5", "w-2/5"] as const

function SkeletonList({
  rows = 6,
  variant = "nav",
}: {
  rows?: number
  variant?: "nav" | "dm"
}) {
  return (
    <div role="status" aria-busy="true" className="flex flex-col">
      <span className="sr-only">Loading</span>
      {Array.from({ length: rows }, (_, i) =>
        variant === "dm" ? (
          <SkeletonDmRow key={i} />
        ) : (
          <div key={i} className="flex min-h-11 items-center gap-3 px-2 py-2">
            <Skeleton className="size-8 shrink-0 rounded-lg" />
            <Skeleton className={cn("h-3 rounded", ROW_WIDTHS[i % ROW_WIDTHS.length])} />
          </div>
        )
      )}
    </div>
  )
}

export { Skeleton, SkeletonNavRow, SkeletonDmRow, SkeletonCard, SkeletonList }
