import { ServerHome } from "@/components/command/ServerHome";
import { ScrollArea } from "@/components/ui/scroll-area";

/**
 * Command Center — the Discord "server home / your servers" landing.
 *
 * The global tools that used to live in this page's own col-2 nav now live in
 * the unified Home nav (HomeSidebar), rendered as col-2 by the app layout for
 * every non-/company/* route. So this page renders ONLY its content pane: a
 * single scrollable server-home surface that fills <main> (no own outer gutter,
 * no duplicate global nav). It presents every server the viewer can reach as
 * premium server cards.
 */
export default function CommandCenterPage() {
  return (
    <ScrollArea className="min-h-0 min-w-0 w-full flex-1">
      <ServerHome />
    </ScrollArea>
  );
}
