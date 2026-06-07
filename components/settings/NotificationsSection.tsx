"use client";

/**
 * NotificationsSection — alert preferences. There's no notification-preference
 * backend yet, so these toggles are clearly-flagged presentational previews
 * (disabled + aria-labelled "coming soon"), plus a ComingSoon for delivery
 * channels. No mutation is wired; nothing here writes to Convex.
 */

import * as Lucide from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { Switch } from "@/components/ui/switch";
import {
  SettingsCard,
  SettingsCardHead,
  SettingsCardBody,
  SettingsRow,
  ComingSoon,
} from "./primitives";

interface NotifPref {
  id: string;
  icon: LucideIcon;
  title: string;
  blurb: string;
}

const PREFS: NotifPref[] = [
  {
    id: "approvals",
    icon: Lucide.ShieldCheck,
    title: "Approval requests",
    blurb: "When an agent needs your sign-off before acting.",
  },
  {
    id: "mentions",
    icon: Lucide.AtSign,
    title: "Mentions",
    blurb: "When you’re @mentioned in a room or thread.",
  },
  {
    id: "tasks",
    icon: Lucide.ListTodo,
    title: "Task updates",
    blurb: "Status changes on tasks you’re following.",
  },
];

export function NotificationsSection() {
  return (
    <SettingsCard>
      <SettingsCardHead
        icon={Lucide.Bell}
        title="Notifications"
        description="Alerts, mentions & digests"
      />
      <SettingsCardBody className="space-y-3">
        <ul className="space-y-2">
          {PREFS.map((pref) => (
            <li key={pref.id}>
              <SettingsRow
                icon={pref.icon}
                title={pref.title}
                blurb={pref.blurb}
                trailing={
                  <Switch
                    defaultChecked
                    disabled
                    aria-label={`${pref.title} (coming soon)`}
                  />
                }
              />
            </li>
          ))}
        </ul>

        <ComingSoon
          icon={Lucide.BellRing}
          title="Delivery channels"
          blurb="Email and push delivery, plus per-company digests, are on the way. These toggles are previews."
        />
      </SettingsCardBody>
    </SettingsCard>
  );
}

export default NotificationsSection;
