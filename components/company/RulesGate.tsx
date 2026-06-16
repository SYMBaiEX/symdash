"use client";

/**
 * RulesGate — a one-time rules-screening modal. Shows when the server has rules
 * and the viewer (a non-admin member) hasn't accepted them. Accepting records it
 * (companies.acceptRules); admins/owners are never gated.
 */

import * as React from "react";
import { useQuery, useMutation } from "convex/react";
import { ScrollText, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";

export function RulesGate({ companyId }: { companyId: Id<"companies"> }) {
  const gate = useQuery(api.companies.getRulesGate, { companyId }) as
    | { rules: string; serverName: string }
    | null
    | undefined;
  const accept = useMutation(api.companies.acceptRules);
  const [busy, setBusy] = React.useState(false);

  if (!gate) return null;

  return (
    <Dialog open onOpenChange={() => {}}>
      <DialogContent
        className="glass-panel max-w-md gap-0 overflow-hidden rounded-2xl border border-white/[0.08] p-0"
        showCloseButton={false}
        onEscapeKeyDown={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader className="border-b border-border/50 px-5 py-4">
          <DialogTitle className="flex items-center gap-2 text-base">
            <ScrollText className="size-4 text-primary" aria-hidden />
            {gate.serverName} — Rules
          </DialogTitle>
        </DialogHeader>
        <ScrollArea className="max-h-[50vh]">
          <p className="whitespace-pre-wrap px-5 py-4 text-sm leading-relaxed text-foreground/85">
            {gate.rules}
          </p>
        </ScrollArea>
        <div className="border-t border-border/50 px-5 py-3.5">
          <Button
            type="button"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void accept({ companyId })
                .catch(() => toast.error("Couldn't record acceptance."))
                .finally(() => setBusy(false));
            }}
            className="w-full gap-1.5 rounded-xl"
          >
            {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
            I agree to the rules
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default RulesGate;
