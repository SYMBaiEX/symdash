"use client";

/**
 * SettingsContent — animated content router for the active settings section.
 * Owns the cross-fade between sections (respecting prefers-reduced-motion) and
 * delegates to the one-per-file section components.
 */

import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import type { SettingsSectionKey } from "./sections";
import { ProfileSection } from "./ProfileSection";
import { WorkspaceSection } from "./WorkspaceSection";
import { AppearanceSection } from "./AppearanceSection";
import { NotificationsSection } from "./NotificationsSection";
import { PrivacySection } from "./PrivacySection";
import { AccessibilitySection } from "./AccessibilitySection";
import { AccountSection } from "./AccountSection";
import { ConnectionsSection } from "./ConnectionsSection";

export function SettingsContent({ active }: { active: SettingsSectionKey }) {
  const reduceMotion = useReducedMotion();
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={active}
        initial={reduceMotion ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
        transition={{ duration: 0.22, ease: "easeOut" }}
        className="space-y-4 sm:space-y-5"
      >
        {active === "profile" && <ProfileSection />}
        {active === "workspace" && <WorkspaceSection />}
        {active === "appearance" && <AppearanceSection />}
        {active === "notifications" && <NotificationsSection />}
        {active === "privacy" && <PrivacySection />}
        {active === "accessibility" && <AccessibilitySection />}
        {active === "connections" && <ConnectionsSection />}
        {active === "account" && <AccountSection />}
      </motion.div>
    </AnimatePresence>
  );
}

export default SettingsContent;
