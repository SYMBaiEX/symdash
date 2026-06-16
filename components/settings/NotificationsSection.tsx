"use client";

/**
 * NotificationsSection — alert preferences + real Web Push (PWA) controls.
 *
 * "Push notifications" subscribes the browser via usePushSubscription, persists
 * the subscription in Convex, and can fire a test push to the viewer's own
 * devices. The three per-type toggles are backed by profiles.notificationPrefs
 * (users.setNotificationPrefs): turning one off stops PUSH delivery for that
 * category — in-app notifications still arrive in the bell. Missing prefs
 * default to all-on.
 */

import { useState } from "react";
import * as Lucide from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAction, useMutation, useQuery } from "convex/react";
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

/** The three push-filterable buckets — keys mirror profiles.notificationPrefs. */
type PrefKey = "approvals" | "mentions" | "tasks";

interface NotifPref {
  id: PrefKey;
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

/**
 * The three per-type push toggles, backed by profiles.notificationPrefs via
 * users.setNotificationPrefs. Always writes the full object (merging the one
 * flipped key into the current values) so the stored shape stays complete.
 */
function PrefToggles() {
  const viewer = useQuery(api.users.viewer);
  const setPrefs = useMutation(api.users.setNotificationPrefs);
  const [pendingKey, setPendingKey] = useState<PrefKey | null>(null);

  const loading = viewer === undefined;
  const prefs = viewer?.profile?.notificationPrefs ?? null;
  const valueOf = (key: PrefKey) => prefs?.[key] ?? true; // missing = on

  const onToggle = async (key: PrefKey, next: boolean) => {
    setPendingKey(key);
    try {
      await setPrefs({
        approvals: valueOf("approvals"),
        mentions: valueOf("mentions"),
        tasks: valueOf("tasks"),
        [key]: next,
      });
    } catch {
      toast.error("Couldn't save your notification preferences");
    } finally {
      setPendingKey(null);
    }
  };

  return (
    <ul className="space-y-2">
      {PREFS.map((pref) => (
        <li key={pref.id}>
          <SettingsRow
            icon={pref.icon}
            title={pref.title}
            blurb={pref.blurb}
            trailing={
              <Switch
                checked={loading ? true : valueOf(pref.id)}
                disabled={loading || pendingKey !== null}
                onCheckedChange={(next) => void onToggle(pref.id, next)}
                aria-label={pref.title}
              />
            }
          />
        </li>
      ))}
    </ul>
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

        <PrefToggles />

        <DigestCard />
      </SettingsCardBody>
    </SettingsCard>
  );
}

function DigestCard() {
  const viewer = useQuery(api.users.viewer);
  const setDigest = useMutation(api.digests.setDigestFrequency);
  const current =
    ((viewer?.profile?.preferences as { digestFrequency?: string } | undefined)
      ?.digestFrequency ?? "off") as "off" | "daily" | "weekly";

  return (
    <div className="glass-inset flex items-start gap-3 rounded-xl px-4 py-3.5">
      <span
        aria-hidden
        className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-muted/40 text-muted-foreground ring-1 ring-border/40"
      >
        <Lucide.Mail className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground">Email digests</p>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
          A periodic email summary of your unread notifications.
        </p>
        <div className="mt-2 flex gap-1.5">
          {(
            [
              ["off", "Off"],
              ["daily", "Daily"],
              ["weekly", "Weekly"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              disabled={viewer === undefined}
              onClick={() =>
                void setDigest({ frequency: v })
                  .then(() => toast.success("Digest updated"))
                  .catch(() => toast.error("Couldn't update digests."))
              }
              className={
                current === v
                  ? "rounded-lg bg-primary/15 px-2.5 py-1 text-xs font-medium text-primary ring-1 ring-primary/25"
                  : "rounded-lg bg-muted/30 px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-muted/50"
              }
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default NotificationsSection;
