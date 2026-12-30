import type { BondbotChangelogRelease } from "@rakazo/core";
import { parseChangelogBullets, selectBondbotReleasesAfter } from "@rakazo/core";
import { Button, Dialog, DialogContent, DialogTitle } from "@rakazo/ui-web";
import type { ReactNode } from "react";
import "./bondbot-updated-dialog.css";

const INLINE_MARKDOWN = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;

function renderInlineChangelogText(text: string): ReactNode[] {
  const parts = text.split(INLINE_MARKDOWN);
  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={index} className="bb-updated-strong font-medium">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code key={index} className="bb-updated-code rounded px-1 py-0.5 font-mono text-body-sm">
          {part.slice(1, -1)}
        </code>
      );
    }
    const linkMatch = /^\[([^\]]+)\]\([^)]+\)$/.exec(part);
    if (linkMatch) {
      return linkMatch[1];
    }
    return part;
  });
}

export function resolveUpdatedReleases(input: {
  previousVersion: string | null;
  currentVersion: string;
  embeddedReleases?: readonly BondbotChangelogRelease[];
  remoteVersion?: string | null;
  remoteSummary?: string | null;
}): BondbotChangelogRelease[] {
  const baseReleases = input.embeddedReleases ?? import.meta.env.BONDBOT_CHANGELOG ?? [];
  const selected = selectBondbotReleasesAfter(
    baseReleases,
    input.previousVersion,
    input.currentVersion,
  );
  const cleanCurrent = input.currentVersion.replace(/^v/i, "");
  const cleanRemote = input.remoteVersion?.replace(/^v/i, "");
  const hasRealNotesForCurrent = baseReleases.some(
    (entry) => entry.version.replace(/^v/i, "") === cleanCurrent,
  );
  if (!hasRealNotesForCurrent && cleanRemote === cleanCurrent && input.remoteSummary) {
    const parsed = parseChangelogBullets(input.remoteSummary);
    if (parsed.length > 0) {
      return selected.map((entry) =>
        entry.version === cleanCurrent ? { ...entry, items: parsed } : entry,
      );
    }
  }
  return selected;
}

export function BondBotUpdatedDialog({
  open,
  releases,
  onDismiss,
}: {
  open: boolean;
  releases: readonly BondbotChangelogRelease[];
  onDismiss: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onDismiss();
      }}
    >
      <DialogContent
        showCloseButton={false}
        overlayClassName="bb-updated-overlay"
        className="bb-updated-dialog flex max-h-[82dvh] w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden rounded-2xl p-0 ring-0 sm:max-w-[460px]"
        data-testid="bondbot-updated-dialog"
      >
        <div className="shrink-0 px-6 pt-6 pb-4">
          <DialogTitle className="bb-updated-title text-heading3 font-semibold">
            BondBot updated
          </DialogTitle>
        </div>

        <div
          className="bb-updated-scroll mr-2 min-h-0 flex-1 overflow-y-auto pr-4 pb-1 pl-6"
          data-testid="bondbot-updated-notes"
        >
          {releases.map((release) => (
            <section key={release.version} className="mt-5 first:mt-0">
              <div className="bb-updated-version text-body-sm font-semibold tabular-nums">
                v{release.version}
              </div>
              <ul className="mt-3 flex flex-col gap-3">
                {release.items.map((item, idx) => (
                  <li key={`${release.version}-${idx}`} className="flex items-start gap-3">
                    <span
                      aria-hidden="true"
                      className="bb-updated-dot mt-[7px] size-1.5 shrink-0 rounded-full"
                    />
                    <span className="bb-updated-text text-body">
                      {renderInlineChangelogText(item)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="flex shrink-0 justify-end px-6 pt-4 pb-6">
          <Button
            type="button"
            size="lg"
            onClick={onDismiss}
            className="bb-updated-button rounded-lg px-6 text-body font-semibold"
            data-testid="bondbot-updated-got-it"
          >
            Got it
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
