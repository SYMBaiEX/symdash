"use client";

/**
 * Admin editor for Jenni — the global system agent. Visible to any admin but
 * EDITABLE only by the seed admin (server-enforced; `canEdit` gates the UI).
 * Lets the owner tune her name / persona / prompt / model / look, toggle her on
 * or off, and rename any company agents that collide with the reserved name.
 */
import * as React from "react";
import { useMutation, useQuery } from "convex/react";
import { motion, useReducedMotion } from "motion/react";
import { Loader2, Wand2, Lock } from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { HudPanel } from "@/components/ui/hud-panel";
import { fadeRise } from "@/lib/motion";
import { VOICES } from "@/lib/voices";

interface JenniForm {
  name: string;
  tagline: string;
  systemPrompt: string;
  model: string;
  voiceId: string;
  avatarUrl: string;
  accentColor: string;
  enabled: boolean;
}

export function JenniAdminSection() {
  const data = useQuery(api.admin.getJenniConfig);
  const update = useMutation(api.admin.updateJenniConfig);
  const renameReserved = useMutation(api.admin.renameReservedAgents);

  const [form, setForm] = React.useState<JenniForm | null>(null);
  const [dirty, setDirty] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [renaming, setRenaming] = React.useState(false);

  React.useEffect(() => {
    if (data && !dirty) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sync local form from async query, gated by dirty
      setForm(data.config as JenniForm);
    }
  }, [data, dirty]);

  const prefersReducedMotion = useReducedMotion();

  if (data === undefined || form === null)
    return (
      <div
        className="h-48 animate-pulse rounded-2xl bg-muted/30"
        aria-busy
        aria-label="Loading Jenni config"
      />
    );
  const canEdit = data.canEdit;

  const set = (patch: Partial<JenniForm>) => {
    setForm((f) => (f ? { ...f, ...patch } : f));
    setDirty(true);
  };

  const onSave = async () => {
    if (!form) return;
    setSaving(true);
    try {
      await update({
        name: form.name,
        tagline: form.tagline,
        systemPrompt: form.systemPrompt,
        model: form.model,
        voiceId: form.voiceId,
        avatarUrl: form.avatarUrl,
        accentColor: form.accentColor,
        enabled: form.enabled,
      });
      setDirty(false);
      toast.success("Jenni updated");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save Jenni");
    } finally {
      setSaving(false);
    }
  };

  const onRename = async () => {
    setRenaming(true);
    try {
      const r = await renameReserved({});
      toast.success(
        r.renamed > 0
          ? `Renamed ${r.renamed} conflicting agent${r.renamed === 1 ? "" : "s"}`
          : "No conflicting agents found",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Rename failed");
    } finally {
      setRenaming(false);
    }
  };

  return (
    <motion.section variants={prefersReducedMotion ? {} : fadeRise} initial="initial" animate="animate">
      <HudPanel size="lg">
        <HudPanel.Header
          eyebrow="System agent"
          title="Jenni"
        />
        <HudPanel.Body className="space-y-5">
          <div className="flex items-center gap-3">
            {form.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={form.avatarUrl}
                alt="Jenni"
                className="size-12 shrink-0 rounded-full border border-border/20 object-cover"
                style={{ boxShadow: `0 0 0 2px ${form.accentColor}40` }}
              />
            ) : (
              <div className="size-12 shrink-0 rounded-full bg-muted" />
            )}
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">
                {form.name || "Jenni"}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                Global assistant · summon with “hey {form.name || "Jenni"}” in any
                voice channel
              </p>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <span className="text-xs text-muted-foreground">
                {form.enabled ? "On" : "Off"}
              </span>
              <Switch
                checked={form.enabled}
                disabled={!canEdit}
                onCheckedChange={(v) => set({ enabled: v })}
                aria-label="Jenni enabled"
              />
            </div>
          </div>

          {!canEdit && (
            <p className="flex items-center gap-1.5 rounded-md border border-border/20 bg-muted/5 px-3 py-2 text-xs text-muted-foreground">
              <Lock className="size-3.5" aria-hidden />
              Only the owner ({data.seedAdminEmail}) can modify Jenni.
            </p>
          )}

          <fieldset disabled={!canEdit || saving} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name">
                <Input
                  value={form.name}
                  onChange={(e) => set({ name: e.target.value })}
                  placeholder="Jenni"
                />
              </Field>
              <Field label="Tagline">
                <Input
                  value={form.tagline}
                  onChange={(e) => set({ tagline: e.target.value })}
                  placeholder="Space Case assistant"
                />
              </Field>
              <Field label="Model (blank = default)">
                <Input
                  value={form.model}
                  onChange={(e) => set({ model: e.target.value })}
                  placeholder="e.g. anthropic/claude-sonnet-4.5"
                />
              </Field>
              {/* Radix Select is NOT wrapped in <label> (would double-toggle on
                  label click) and needs explicit disabled (fieldset[disabled]
                  isn't inherited by Radix). */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Voice
                </span>
                <Select
                  value={form.voiceId || "__default__"}
                  onValueChange={(v) =>
                    set({ voiceId: v === "__default__" ? "" : v })
                  }
                  disabled={!canEdit || saving}
                >
                  <SelectTrigger aria-label="Voice">
                    <SelectValue placeholder="Default voice" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__default__">Default voice</SelectItem>
                    {VOICES.map((vo) => (
                      <SelectItem key={vo.id} value={vo.id}>
                        {vo.name}
                        <span className="ml-1.5 text-muted-foreground/60">
                          {vo.descriptor}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Field label="Accent color">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={/^#[0-9a-f]{6}$/i.test(form.accentColor) ? form.accentColor : "#059669"}
                    onChange={(e) => set({ accentColor: e.target.value })}
                    disabled={!canEdit || saving}
                    className="size-9 shrink-0 cursor-pointer rounded-md border border-border/30 bg-transparent"
                    aria-label="Accent color"
                  />
                  <Input
                    value={form.accentColor}
                    onChange={(e) => set({ accentColor: e.target.value })}
                    placeholder="#059669"
                  />
                </div>
              </Field>
            </div>

            <Field label="Avatar URL">
              <Input
                value={form.avatarUrl}
                onChange={(e) => set({ avatarUrl: e.target.value })}
                placeholder="https://…"
              />
            </Field>

            <Field label="System prompt">
              <Textarea
                value={form.systemPrompt}
                onChange={(e) => set({ systemPrompt: e.target.value })}
                rows={6}
                placeholder="You are Jenni, the Space Case assistant…"
              />
            </Field>
          </fieldset>

          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={onSave} disabled={!canEdit || !dirty || saving}>
              {saving && <Loader2 className="size-4 animate-spin" />}
              Save changes
            </Button>
            <Button
              variant="outline"
              onClick={onRename}
              disabled={!canEdit || renaming}
              title="Rename any company agents named Jenni/Jenny"
            >
              {renaming ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Wand2 className="size-4" />
              )}
              Rename conflicting agents
            </Button>
          </div>
        </HudPanel.Body>
      </HudPanel>
    </motion.section>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      {children}
    </label>
  );
}

export default JenniAdminSection;
