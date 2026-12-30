import { ChatMarkdown } from "@rakazo/chat-ui/web";
import { Button, buttonVariants, Dialog, DialogContent, DialogTitle } from "@rakazo/ui-web";
import { ArrowDownToLine, RotateCw } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { desktopBridge } from "../../lib/platform/desktop";
import { useBondbotUpdate } from "./bondbot-update-context";

const UpdateProgress = lazy(() =>
  import("./UpdateProgress").then((mod) => ({ default: mod.UpdateProgress })),
);

/** The sidebar's offer of a newer BondBot, and its progress once started. */
export function UpdateCard({ mini = false }: { mini?: boolean }) {
  const update = useBondbotUpdate();
  const [notesOpen, setNotesOpen] = useState(false);
  const isDesktop = Boolean(desktopBridge());
  const clientNeedsReload = Boolean(update?.clientNeedsReload && !update.showUpdate);
  if (!update?.availability || (!update.showUpdate && !clientNeedsReload && !notesOpen)) {
    return null;
  }
  const { availability, job, isUpdating, applyPending, applyError } = update;
  const serverVersion = availability.serverUiVersion;
  if (clientNeedsReload) {
    const targetName = serverVersion ? `v${serverVersion}` : "the new version";
    const reloadLabel = isDesktop
      ? `Server updated to ${targetName}`
      : `BondBot updated to ${targetName}`;
    if (mini) {
      return (
        <div className="flex shrink-0 justify-center pb-1">
          <Button
            size="icon-lg"
            variant="secondary"
            className="rounded-full"
            aria-label={`Reload app (${reloadLabel})`}
            title={reloadLabel}
            onClick={update.reloadApp}
          >
            <RotateCw aria-hidden="true" />
          </Button>
        </div>
      );
    }
    return (
      <div
        data-testid="bondbot-reload-card"
        className="mx-2.5 mb-1.5 flex shrink-0 flex-col gap-2 rounded-2xl border border-border bg-card p-3"
      >
        <span className="text-label font-medium text-muted-foreground">{reloadLabel}</span>
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            className="min-w-0 flex-1"
            onClick={update.reloadApp}
          >
            <RotateCw aria-hidden="true" />
            <span className="truncate">Reload app</span>
          </Button>
          {update.dismissReloadNotice ? (
            <Button size="sm" variant="ghost" onClick={update.dismissReloadNotice}>
              Later
            </Button>
          ) : null}
        </div>
      </div>
    );
  }
  const version =
    job?.targetUiVersion ?? availability.latestUiVersion ?? availability.latestApiVersion;
  const name = version ? `v${version}` : "the new version";
  const started = Boolean(job && job.phase !== "idle");
  const starting = applyPending && !started;
  const failed = job?.phase === "failed";
  const noun = isDesktop ? "server " : "";
  const label = isUpdating
    ? `Updating ${noun}to ${name}`
    : availability.updateAvailable
      ? `Update ${noun}to ${name}`
      : "Update not ready";

  function startUpdate() {
    if (!update?.isUpdating && !update?.applyPending) {
      setNotesOpen(true);
    }
    update?.startUpdate();
  }

  const cardHighlight =
    started || starting
      ? "rounded-2xl border border-primary/40 bg-card p-3 shadow-sm"
      : "rounded-2xl border border-primary/30 bg-card/95 p-3 shadow-sm";

  return (
    <>
      <Dialog open={notesOpen} onOpenChange={setNotesOpen}>
        <DialogContent>
          <DialogTitle>What’s new in {name}</DialogTitle>
          <div className="max-h-[60vh] overflow-y-auto text-body-sm text-muted-foreground">
            {availability.changelogSummary ? (
              <ChatMarkdown>{availability.changelogSummary}</ChatMarkdown>
            ) : (
              <p>No release notes were published for this version.</p>
            )}
          </div>
        </DialogContent>
      </Dialog>
      {update.showUpdate &&
        (mini ? (
          <div className="flex shrink-0 justify-center pb-1">
            <Button
              size="icon-lg"
              className="relative rounded-full text-label tabular-nums"
              aria-label={label}
              title={label}
              disabled={
                isUpdating ||
                applyPending ||
                !availability.updateAvailable ||
                !availability.canApply
              }
              onClick={startUpdate}
            >
              {isUpdating ? `${job?.progress ?? 0}%` : <ArrowDownToLine aria-hidden="true" />}
              {!isUpdating && availability.updateAvailable ? (
                <span
                  aria-hidden="true"
                  className="bb-update-pulse-dot absolute top-0.5 right-0.5 size-2 rounded-full"
                />
              ) : null}
            </Button>
          </div>
        ) : (
          <div
            data-testid="bondbot-update-card"
            className={`mx-2.5 mb-1.5 flex shrink-0 flex-col gap-2 ${cardHighlight}`}
          >
            {!started && !starting && availability.updateAvailable ? (
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="bb-update-pulse-dot size-2 shrink-0 rounded-full"
                />
                <span className="truncate text-label font-medium text-foreground">
                  {isDesktop ? `Server ${name} ready` : `BondBot ${name} is out`}
                </span>
              </div>
            ) : null}
            {starting ? (
              <>
                <span className="text-label font-medium text-foreground">
                  Starting update to {name}…
                </span>
                <div
                  role="progressbar"
                  aria-label="BondBot update progress"
                  aria-valuenow={8}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  data-running="true"
                  className="bb-update-bar w-full text-foreground"
                >
                  <div className="bb-update-fill" style={{ width: "8%" }} />
                </div>
              </>
            ) : null}
            {started && job ? (
              <>
                <span className="text-label font-medium text-muted-foreground">
                  Updating {noun}to {name}
                </span>
                <Suspense fallback={null}>
                  <UpdateProgress job={job} />
                </Suspense>
                {job.phase === "succeeded" && job.restartRequired ? (
                  <Button size="sm" variant="secondary" onClick={update.reloadApp}>
                    <RotateCw aria-hidden="true" />
                    Reload app
                  </Button>
                ) : null}
              </>
            ) : null}
            {(!started && !starting) || failed ? (
              <div className="flex items-center gap-1.5">
                {availability.updateAvailable &&
                  (availability.canApply ? (
                    <Button
                      size="sm"
                      className="min-w-0 flex-1"
                      data-testid="bondbot-card-update"
                      disabled={applyPending}
                      onClick={startUpdate}
                    >
                      <ArrowDownToLine aria-hidden="true" />
                      <span className="truncate">
                        {failed ? "Try again" : `Update ${noun}to ${name}`}
                      </span>
                    </Button>
                  ) : (
                    <a
                      className={`${buttonVariants({ size: "sm" })} min-w-0 flex-1`}
                      href={availability.repoUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <span className="truncate">Get {name}</span>
                    </a>
                  ))}
                <Button size="sm" variant="ghost" onClick={update.skipCurrentUpdate}>
                  Skip
                </Button>
              </div>
            ) : null}
            {applyError ? <p className="text-label text-destructive">{applyError}</p> : null}
          </div>
        ))}
    </>
  );
}
