import { CompanySidebar } from "@/components/shell/CompanySidebar";
import { IntegrationLibrary } from "@/components/integrations/IntegrationLibrary";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Plug } from "lucide-react";

export default function IntegrationsPage() {
  return (
    <div className="flex flex-1 min-h-0 overflow-hidden w-full">
      {/* Sidebar — command-center context (no companyId) */}
      <CompanySidebar />

      {/* Main content */}
      <div className="flex flex-1 flex-col min-w-0 min-h-0 overflow-hidden">
        {/* Page header */}
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border/60 bg-card/60 px-6 backdrop-blur-sm">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-cyan-500/10 border border-cyan-500/20">
              <Plug className="h-3.5 w-3.5 text-cyan-400" />
            </div>
            <div>
              <h1 className="font-heading text-sm font-semibold text-foreground leading-none">
                Integration Library
              </h1>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Connect services — reusable across all companies and agents
              </p>
            </div>
          </div>
        </header>

        {/* Scrollable content */}
        <ScrollArea className="flex-1 min-h-0">
          <div className="p-6">
            <IntegrationLibrary />
          </div>
        </ScrollArea>
      </div>
    </div>
  );
}
