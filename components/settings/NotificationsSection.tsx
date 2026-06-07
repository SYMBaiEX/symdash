"use client";

/**
 * NotificationsSection — alert preferences + real Web Push (PWA) controls.
 *
 * The per-type preference toggles remain presentational previews (no backend
 * yet), but "Push notifications" is fully wired: it subscribes the browser via
 * usePushSubscription, persists the subscription in Convex, and can fire a test
 * push to the viewer's own devices.
 */

import { useState } from "react";
import * as Lucide from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAction, useQuery } from "convex/react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { usePushSubscription } from "@/components/pwa/usePushSubscription";
import { isIOS, isStandalone } from "@/lib/pwa";
import {
  SettingsCard,
  SettingsCardHead,
  SettingsCardBody,
  SettingsRow,
  SettingsPill,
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

function PushCard() {
  const { supported, permission, subscribed, busy, subscribe, unsubscribe } =
    usePushSubscription();
  const sendTest = useAction(api.push.sendTest);
  const devices = useQuery(api.push.listMine);
  const [testing, setTesting] = useState(false);

  const iosNeedsInstall = isIOS() && !isStandalone();

  const onToggle = async () => {
    if (subscribed) {
      const res = await unsubscribe();
      if (res.ok) toast.success("Push notifications turned off");
      return;
    }
    const res = await subscribe();
    if (res.ok) {
      toast.success("Push notifications enabled");
    } else if (res.reason === "denied") {
      toast.error("Permission denied", {
        description: "Enable notifications for this site in your browser settings.",
      });
    } else if (res.reason === "no-key") {
      toast.error("Push isn’t configured", {
        description: "NEXT_PUBLIC_VAPID_PUBLIC_KEY is missing.",
      });
    } else if (res.reason !== "unsupported") {
      toast.error("Couldn’t enable push notifications");
    }
  };

  const onTest = async () => {
    setTesting(true);
    try {
      const { sent } = await sendTest();
      if (sent > 0) {
        toast.success(`Test sent to ${sent} device${sent === 1 ? "" : "s"}`);
      } else {
        toast.message("No devices to notify", {
          description: "Enable push on this device first.",
        });
      }
    } catch {
      toast.error("Failed to send test notification");
    } finally {
      setTesting(false);
    }
  };

  // iOS Safari only exposes push to installed PWAs.
  if (iosNeedsInstall) {
    return (
      <ComingSoon
        icon={Lucide.BellRing}
        title="Push notifications"
        blurb="On iPhone & iPad, add Space Case to your Home Screen first — then push notifications can be enabled here."
      />
    );
  }

  if (!supported) {
    return (
      <ComingSoon
        icon={Lucide.BellOff}
        title="Push notifications"
        blurb="This browser doesn’t support web push. Try a recent version of Chrome, Edge, Firefox, or Safari."
      />
    );
  }

  const deviceCount = devices?.length ?? 0;

  return (
    <SettingsRow
      icon={subscribed ? Lucide.BellRing : Lucide.Bell}
      tone={subscribed ? "primary" : "muted"}
      title={
        <span className="flex items-center gap-2">
          Push notifications
          {subscribed ? (
            <SettingsPill tone="success">On</SettingsPill>
          ) : permission === "denied" ? (
            <SettingsPill tone="primary">Blocked</SettingsPill>
          ) : null}
        </span>
      }
      blurb={
        subscribed
          ? deviceCount > 0
            ? `Active on ${deviceCount} device${deviceCount === 1 ? "" : "s"}.`
            : "Active on this device."
          : permission === "denied"
            ? "Blocked — re-enable notifications for this site in your browser."
            : "Get approval, mention & task alerts even when Space Case is closed."
      }
      trailing={
        <div className="flex items-center gap-2">
          {subscribed && (
            <Button
              variant="outline"
              size="sm"
              onClick={onTest}
              disabled={testing}
            >
              {testing ? (
                <Lucide.Loader2 className="animate-spin" />
              ) : (
                <Lucide.Send />
              )}
              Test
            </Button>
          )}
          <Button
            variant={subscribed ? "ghost" : "default"}
            size="sm"
            onClick={onToggle}
            disabled={busy || permission === "denied"}
          >
            {busy && <Lucide.Loader2 className="animate-spin" />}
            {subscribed ? "Turn off" : "Enable"}
          </Button>
        </div>
      }
    />
  );
}

export function NotificationsSection() {
  return (
    <SettingsCard>
      <SettingsCardHead
        icon={Lucide.Bell}
        title="Notifications"
        description="Alerts, mentions & digests"
      />
      <SettingsCardBody className="space-y-3">
        <PushCard />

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
          icon={Lucide.Mail}
          title="Email digests"
          blurb="Per-company email digests and granular per-type controls are on the way. The toggles above are previews."
        />
      </SettingsCardBody>
    </SettingsCard>
  );
}

export default NotificationsSection;
