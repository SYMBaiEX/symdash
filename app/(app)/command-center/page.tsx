import { CompanySidebar } from "@/components/shell/CompanySidebar";
import { ServerHome } from "@/components/command/ServerHome";
import { ScrollArea } from "@/components/ui/scroll-area";

/**
 * Command Center — the Discord "server home / your servers" landing.
 *
 * Layout mirrors the rest of the Discord shell: the command-center nav rail
 * (CompanySidebar with no companyId) on the left, then a single scrollable
 * surface that presents every server the viewer can reach as premium
 * server cards. No dense dashboard chrome — this is the server overview.
 */
export default function CommandCenterPage() {
  return (
    <div className="flex min-h-0 w-full flex-1 overflow-hidden">
      {/* Command-center nav rail (no companyId) — hidden < lg, drawer carries it. */}
      <CompanySidebar />

      {/* Single scrollable server-home surface. */}
      <ScrollArea className="min-h-0 min-w-0 flex-1">
        <ServerHome />
      </ScrollArea>
    </div>
  );
}
