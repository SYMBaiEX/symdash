"use client";

import * as React from "react";
import { useUpdateNodeInternals } from "@xyflow/react";
import { motion, AnimatePresence } from "motion/react";
import { Plus, Trash2, Copy, SlidersHorizontal, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ScrollArea } from "@/components/ui/scroll-area";
import { slideInRight } from "@/lib/motion";

import { NODE_SPECS, type ConfigField } from "./lib/nodeCatalog";
import type { AppNode, BaseNodeData, NodeBranch } from "./lib/types";

/**
 * Right rail. Edits the selected node's `data` by type. Every field calls
 * `patchNodeData(id, partial)` which the builder applies as an IMMUTABLE
 * replace (`{...n, data:{...n.data,...partial}}`) — React Flow only re-renders a
 * node when its object identity changes. Dynamic-branch types call
 * `useUpdateNodeInternals(id)` after editing `branches` so RF re-measures the
 * handle positions (required or new handles aren't connectable).
 */
export interface NodeConfigPanelProps {
  node: AppNode | null;
  onPatch: (id: string, partial: Partial<BaseNodeData>) => void;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
  onClose?: () => void;
  readOnly?: boolean;
  className?: string;
}

export function NodeConfigPanel({
  node,
  onPatch,
  onDelete,
  onDuplicate,
  onClose,
  readOnly = false,
  className,
}: NodeConfigPanelProps) {
  const updateNodeInternals = useUpdateNodeInternals();

  return (
    <div className={cn("flex h-full min-h-0 flex-col", className)}>
      <AnimatePresence mode="wait" initial={false}>
        {node ? (
          <motion.div
            key={node.id}
            variants={slideInRight}
            initial="initial"
            animate="animate"
            exit="exit"
            className="flex h-full min-h-0 flex-col"
          >
            <ConfigBody
              node={node}
              readOnly={readOnly}
              onPatch={onPatch}
              onDelete={onDelete}
              onDuplicate={onDuplicate}
              onClose={onClose}
              updateNodeInternals={updateNodeInternals}
            />
          </motion.div>
        ) : (
          <motion.div
            key="empty"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center"
          >
            <span className="glass-inset flex size-12 items-center justify-center rounded-2xl text-muted-foreground">
              <SlidersHorizontal className="size-5" aria-hidden strokeWidth={1.5} />
            </span>
            <p className="text-sm font-medium text-foreground">No node selected</p>
            <p className="max-w-[26ch] text-[11px] text-muted-foreground">
              Select a node on the canvas to configure its behavior.
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ConfigBody({
  node,
  readOnly,
  onPatch,
  onDelete,
  onDuplicate,
  onClose,
  updateNodeInternals,
}: {
  node: AppNode;
  readOnly: boolean;
  onPatch: (id: string, partial: Partial<BaseNodeData>) => void;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
  onClose?: () => void;
  updateNodeInternals: (id: string | string[]) => void;
}) {
  const spec = NODE_SPECS[node.data.nodeType];
  const Icon = spec.icon;
  const accent = `var(${spec.accentVar})`;
  const data = node.data as Record<string, unknown>;

  const patch = React.useCallback(
    (partial: Partial<BaseNodeData>) => onPatch(node.id, partial),
    [node.id, onPatch],
  );

  return (
    <>
      {/* Header */}
      <div className="flex shrink-0 items-center gap-2.5 border-b border-border/50 px-3 py-3">
        <span
          className="flex size-8 shrink-0 items-center justify-center rounded-lg"
          style={{ background: `color-mix(in oklch, ${accent} 16%, transparent)`, color: accent }}
        >
          <Icon className="size-4" aria-hidden strokeWidth={1.75} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
            {spec.label}
          </p>
        </div>
        {onClose ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            className="size-8 shrink-0 lg:hidden"
            aria-label="Close panel"
          >
            <X className="size-4" />
          </Button>
        ) : null}
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-4 px-3 py-4">
          {/* Label (always editable) */}
          <Field label="Label">
            <Input
              value={node.data.label}
              disabled={readOnly}
              onChange={(e) => patch({ label: e.target.value })}
              placeholder={spec.label}
            />
          </Field>

          {/* Per-type fields */}
          {spec.fields.map((field) => (
            <FieldRenderer
              key={field.key}
              field={field}
              value={data[field.key]}
              disabled={readOnly}
              onChange={(value) => patch({ [field.key]: value } as Partial<BaseNodeData>)}
              onBranchesChange={(branches) => {
                patch({ branches } as Partial<BaseNodeData>);
                // Re-measure handles next frame, after the patch lands.
                requestAnimationFrame(() => updateNodeInternals(node.id));
              }}
            />
          ))}

          {/* Notes */}
          <Field label="Notes">
            <Textarea
              value={node.data.notes ?? ""}
              disabled={readOnly}
              onChange={(e) => patch({ notes: e.target.value })}
              placeholder="Operator note…"
              rows={2}
            />
          </Field>
        </div>
      </ScrollArea>

      {/* Footer actions */}
      {!readOnly ? (
        <div className="flex shrink-0 items-center gap-2 border-t border-border/50 px-3 py-2.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onDuplicate(node.id)}
            className="flex-1"
          >
            <Copy className="size-3.5" aria-hidden />
            Duplicate
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onDelete(node.id)}
            className="flex-1 border-destructive/30 text-destructive hover:bg-destructive/10"
          >
            <Trash2 className="size-3.5" aria-hidden />
            Delete
          </Button>
        </div>
      ) : null}
    </>
  );
}

// ── Field primitives ─────────────────────────────────────────────────────────

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}

function FieldRenderer({
  field,
  value,
  disabled,
  onChange,
  onBranchesChange,
}: {
  field: ConfigField;
  value: unknown;
  disabled: boolean;
  onChange: (value: unknown) => void;
  onBranchesChange: (branches: NodeBranch[]) => void;
}) {
  switch (field.kind) {
    case "text":
      return (
        <Field label={field.label}>
          <Input
            value={typeof value === "string" ? value : ""}
            disabled={disabled}
            placeholder={field.placeholder}
            onChange={(e) => onChange(e.target.value)}
          />
        </Field>
      );

    case "readonly":
      return (
        <Field label={field.label}>
          <Input
            value={typeof value === "string" ? value : ""}
            readOnly
            className="font-mono text-xs text-muted-foreground"
          />
        </Field>
      );

    case "textarea":
      return (
        <Field label={field.label}>
          <Textarea
            value={typeof value === "string" ? value : ""}
            disabled={disabled}
            placeholder={field.placeholder}
            rows={4}
            onChange={(e) => onChange(e.target.value)}
            className={cn(field.mono && "font-mono text-xs")}
          />
        </Field>
      );

    case "number":
      return (
        <Field label={field.label}>
          <Input
            type="number"
            inputMode="numeric"
            value={typeof value === "number" ? value : ""}
            disabled={disabled}
            min={field.min}
            max={field.max}
            step={field.step}
            onChange={(e) => {
              const n = e.target.value === "" ? "" : Number(e.target.value);
              onChange(n === "" ? undefined : n);
            }}
          />
        </Field>
      );

    case "select":
      return (
        <Field label={field.label}>
          <Select
            value={typeof value === "string" ? value : undefined}
            disabled={disabled}
            onValueChange={(v) => onChange(v)}
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Select…" />
            </SelectTrigger>
            <SelectContent>
              {field.options.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      );

    case "switch":
      return (
        <div className="flex items-center justify-between gap-3 py-0.5">
          <Label className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            {field.label}
          </Label>
          <Switch
            checked={value === true}
            disabled={disabled}
            onCheckedChange={(checked) => onChange(checked)}
          />
        </div>
      );

    case "slider": {
      const v = typeof value === "number" ? value : field.min;
      return (
        <Field label={`${field.label} · ${v.toFixed(field.step < 1 ? 1 : 0)}`}>
          <Slider
            value={[v]}
            min={field.min}
            max={field.max}
            step={field.step}
            disabled={disabled}
            onValueChange={([next]) => onChange(next)}
          />
        </Field>
      );
    }

    case "branches":
      return (
        <BranchesField
          value={value}
          disabled={disabled}
          onChange={onBranchesChange}
        />
      );

    default:
      return null;
  }
}

function BranchesField({
  value,
  disabled,
  onChange,
}: {
  value: unknown;
  disabled: boolean;
  onChange: (branches: NodeBranch[]) => void;
}) {
  // Stable per-instance prefix (useId) + a monotonic counter ref. Both are pure,
  // so branch ids stay unique without an impure call (Date.now/Math.random).
  const idPrefix = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  const seq = React.useRef(0);
  const branches: NodeBranch[] = Array.isArray(value)
    ? (value as NodeBranch[]).filter(
        (b) => b && typeof b === "object" && typeof b.id === "string",
      )
    : [];

  const addBranch = () => {
    seq.current += 1;
    const id = `branch-${idPrefix}-${seq.current}`;
    onChange([...branches, { id, label: `Path ${branches.length + 1}` }]);
  };
  const removeBranch = (id: string) => onChange(branches.filter((b) => b.id !== id));
  const renameBranch = (id: string, label: string) =>
    onChange(branches.map((b) => (b.id === id ? { ...b, label } : b)));

  return (
    <Field label="Branches">
      <div className="space-y-1.5">
        {branches.map((b) => (
          <div key={b.id} className="flex items-center gap-1.5">
            <Input
              value={b.label}
              disabled={disabled}
              onChange={(e) => renameBranch(b.id, e.target.value)}
              className="h-9"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={disabled || branches.length <= 1}
              onClick={() => removeBranch(b.id)}
              className="size-9 shrink-0 text-muted-foreground hover:text-destructive"
              aria-label={`Remove ${b.label}`}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        ))}
        {!disabled ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addBranch}
            className="w-full"
          >
            <Plus className="size-3.5" aria-hidden />
            Add branch
          </Button>
        ) : null}
      </div>
    </Field>
  );
}

export default NodeConfigPanel;
