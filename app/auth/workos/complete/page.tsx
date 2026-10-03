import { WorkOSAuthCompletion } from "@/components/auth/WorkOSAuthCompletion";
import { isWorkOSAuthConfigured } from "@/lib/workos-config";

export default function WorkOSCompletePage() {
  return <WorkOSAuthCompletion enabled={isWorkOSAuthConfigured()} />;
}
