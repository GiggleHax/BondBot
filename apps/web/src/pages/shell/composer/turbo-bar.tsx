import { Trans, useLingui } from "@lingui/react/macro";
import { writeSaved } from "@rakazo/core/query";
import { Button } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Zap } from "lucide-react";
import { useSave, useSpaceQueries } from "../../../lib/query/query";

/** Shows that Turbo stops every approval in this space, with the way to turn it off. */
export function TurboBar() {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const input = {};
  const mode = useQuery(queries.autoReview.get.queryOptions({ input })).data?.mode;
  // Turning off keeps whether Auto was on before Turbo.
  const turnOff = useSave({
    save: (_: void, rpc) => rpc.autoReview.set({ skipApprovals: false }),
    onSaved: (saved) =>
      writeSaved(queryClient, queries.autoReview.get.queryKey({ input }), () => saved),
    failed: t`Could not turn off Turbo`,
  });
  if (mode !== "never") return null;
  return (
    <div
      data-testid="turbo-bar"
      className="pointer-events-auto mb-3 px-3 md:px-[max(1.5rem,calc((100%_-_var(--chat-column-width))/2))]"
    >
      <div className="flex items-center justify-between gap-3 rounded-xl border border-warning/35 bg-warning/10 px-3.5 py-1.5 text-body-sm">
        <div className="flex min-w-0 items-center gap-2">
          <Zap size={14} className="shrink-0 text-warning" aria-hidden="true" />
          <span className="truncate">
            <strong className="font-medium">
              <Trans>Turbo is on</Trans>
            </strong>
            <span className="text-muted-foreground">
              {" · "}
              <Trans>Bots act without asking</Trans>
            </span>
          </span>
        </div>
        <Button
          size="sm"
          variant="ghost"
          className="shrink-0"
          disabled={turnOff.pending}
          onClick={() => turnOff.run()}
        >
          <Trans>Turn off</Trans>
        </Button>
      </div>
    </div>
  );
}
