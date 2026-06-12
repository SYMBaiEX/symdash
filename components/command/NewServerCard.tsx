"use client";

import { motion, useReducedMotion } from "motion/react";
import * as Lucide from "lucide-react";

import { cn } from "@/lib/utils";
import { HOVER_LIFT, SPRING_SETTLE, listItem } from "@/lib/motion";

/**
 * The "add a server" tile that lives at the end of the server grid — mirrors
 * Discord's dashed "＋" guild button. Opens the global create-company wizard.
 */
export function NewServerCard({ onClick }: { onClick: () => void }) {
  const reduced = useReducedMotion();
  return (
    <motion.div variants={reduced ? undefined : listItem} whileHover={reduced ? undefined : HOVER_LIFT} className="h-full">
      <motion.button
        type="button"
        onClick={onClick}
        whileTap={reduced ? undefined : { scale: 0.99 }}
        transition={reduced ? undefined : SPRING_SETTLE}
        aria-label="Create a new server"
        className={cn(
          "group flex h-full min-h-[14rem] w-full flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-border/70 bg-muted/10 p-6 text-center",
          "transition-colors duration-200",
          "hover:border-primary/45 hover:bg-primary/5",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        )}
      >
        <span className="flex size-12 items-center justify-center rounded-2xl border-2 border-dashed border-border/70 transition-colors duration-200 group-hover:border-primary/50 group-hover:bg-primary/10">
          <Lucide.Plus
            aria-hidden
            className="size-5 text-muted-foreground/60 transition-colors group-hover:text-primary"
          />
        </span>
        <span>
          <span className="block text-sm font-semibold text-muted-foreground transition-colors group-hover:text-foreground">
            New server
          </span>
          <span className="mt-1 block text-xs text-muted-foreground/60">
            Spin up a fresh AI crew
          </span>
        </span>
      </motion.button>
    </motion.div>
  );
}

export default NewServerCard;
