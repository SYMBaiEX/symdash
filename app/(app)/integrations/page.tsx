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
        {/* Page header — brushed machined bar */}
        <header className="brushed flex h-14 shrink-0 items-center gap-3 border-b border-border/50 px-6 backdrop-blur-sm">
          <div className="flex items-center gap-2.5">
            {/* Icon chip */}
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent/15 border border-accent/25 ring-1 ring-accent/10">
              <Plug className="h-3.5 w-3.5 text-accent" />
            </div>
            <div>
              <h1 className="font-heading text-sm font-semibold text-foreground leading-none tracking-tight">
                Integration Library
              </h1>
              <p className="text-[11px] text-muted-foreground mt-0.5 uppercase tracking-widest">
                Connect services — reusable across all companies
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
