"use client";

/**
 * AppearanceSection — theming. Space Case is dark-first with a refined light
 * counterpart; full theme customization isn't wired yet, so this surfaces the
 * current default as a clearly-labelled, presentational row (no mutation).
 */

import * as Lucide from "lucide-react";

import {
  SettingsCard,
  SettingsCardHead,
  SettingsCardBody,
  SettingsRow,
  SettingsPill,
} from "./primitives";

export function AppearanceSection() {
  return (
    <SettingsCard>
      <SettingsCardHead
        icon={Lucide.Palette}
        title="Appearance"
        description="Visual style and theming"
      />
      <SettingsCardBody>
        <SettingsRow
          icon={Lucide.Moon}
          title="Dark mode"
          blurb="Space Case uses a premium dark theme by default."
          trailing={<SettingsPill>Default</SettingsPill>}
        />
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          Charcoal-black depths · luminous ice-blue glow · a refined light
          counterpart. Full theme customization coming soon.
        </p>
      </SettingsCardBody>
    </SettingsCard>
  );
}

export default AppearanceSection;
