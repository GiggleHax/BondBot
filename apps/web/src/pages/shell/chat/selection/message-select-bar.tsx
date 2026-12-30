import { Button } from "@rakazo/ui-web";
import { Trash2, X } from "lucide-react";

/** What to do with the messages picked in select mode. */
export function MessageSelectBar({
  count,
  deleting,
  onCancel,
  onDelete,
}: {
  count: number;
  deleting: boolean;
  onCancel: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      data-testid="message-select-bar"
      className="absolute bottom-12 left-1/2 z-30 flex -translate-x-1/2 items-center gap-3 rounded-full border border-border bg-popover/95 px-4 py-2 text-body-sm shadow-lg backdrop-blur"
    >
      <span className="font-medium text-foreground">{count} selected</span>
      <span className="hidden text-muted-foreground sm:inline">Shift+click for range</span>
      <Button size="sm" variant="ghost" disabled={deleting} onClick={onCancel}>
        <X size={14} aria-hidden="true" />
        Cancel
      </Button>
      <Button
        size="sm"
        variant="destructive"
        data-testid="message-select-delete"
        disabled={deleting || count === 0}
        onClick={onDelete}
      >
        <Trash2 size={14} aria-hidden="true" />
        {deleting ? "Deleting…" : `Delete ${count}`}
      </Button>
    </div>
  );
}
