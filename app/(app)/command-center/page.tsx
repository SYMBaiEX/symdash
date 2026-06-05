import { CompanySidebar } from "@/components/shell/CompanySidebar";
import { CommandCenter } from "@/components/company/CommandCenter";
import { ScrollArea } from "@/components/ui/scroll-area";

export default function CommandCenterPage() {
  return (
    <div className="flex flex-1 min-h-0 overflow-hidden w-full">
      {/* Sidebar — no companyId = command-center navigation */}
      <CompanySidebar />

      {/* Scrollable main content — no extra wrapper needed; CommandCenter owns its chrome */}
      <ScrollArea className="flex-1 min-w-0 min-h-0">
        <CommandCenter />
      </ScrollArea>
    </div>
  );
}
