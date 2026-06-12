import * as React from "react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export interface EmptyStateProps extends Omit<React.ComponentProps<"div">, "title"> {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
}

function EmptyState({ icon: Icon, title, description, action, className, ...props }: EmptyStateProps) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        "flex flex-col items-center justify-center gap-3 py-12 px-6 text-center",
        "max-w-sm mx-auto",
        className,
      )}
      {...props}
    >
      {Icon ? (
        <span className="glass-inset mb-1 flex size-12 items-center justify-center rounded-2xl">
          <Icon aria-hidden className="size-5 text-muted-foreground" strokeWidth={1.5} />
        </span>
      ) : null}
      <h3 className="font-heading text-base font-semibold tracking-[-0.01em] text-foreground">
        {title}
      </h3>
      {description ? (
        <p className="max-w-[38ch] text-sm text-muted-foreground">{description}</p>
      ) : null}
      {action ? <div className="mt-2 min-h-[44px] flex items-center">{action}</div> : null}
    </div>
  );
}

export { EmptyState };
