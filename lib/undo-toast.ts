import { toast } from "sonner";

const DEFAULT_DURATION = 6000;

export function undoableAction<T>(opts: {
  message: string;
  onCommit: () => Promise<T> | T;
  onUndo?: () => void;
  duration?: number;
  description?: string;
}): void {
  const { message, onCommit, onUndo, duration = DEFAULT_DURATION, description } = opts;
  let committed = false;

  const commit = () => {
    if (committed) return;
    committed = true;
    void Promise.resolve()
      .then(() => onCommit())
      .catch((err: unknown) => {
        const detail =
          err instanceof Error ? err.message : "Something went wrong. Try again.";
        toast.error("Action failed", { description: detail });
      });
  };

  const timerId = setTimeout(commit, duration);

  toast(message, {
    duration,
    description,
    action: {
      label: "Undo",
      onClick: () => {
        if (committed) return;
        committed = true;
        clearTimeout(timerId);
        onUndo?.();
      },
    },
  });
}

export function undoableDelete(opts: {
  itemLabel: string;
  onCommit: () => Promise<unknown> | unknown;
  onUndo?: () => void;
}): void {
  undoableAction({
    message: `Deleted ${opts.itemLabel}`,
    onCommit: opts.onCommit,
    onUndo: opts.onUndo,
  });
}
