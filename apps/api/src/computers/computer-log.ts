import { computerDisplay } from "@rakazo/adapters";
import { ComputerLogSchema } from "@rakazo/contracts";

type LogRow = {
  id: string;
  computerId: string;
  botId: string | null;
  operationId: string;
  kind: string;
  action: string | null;
  stage: string;
  reason: string | null;
  at: Date;
  computer: Parameters<typeof computerDisplay>[0];
};

/** Rows come newest first with one more than `limit` when there is another page. */
export function computerLogPage(
  rows: LogRow[],
  limit: number,
  last24h: { restarts: number; failures: number },
) {
  const page = rows.slice(0, limit);
  const tail = page.at(-1);
  return ComputerLogSchema.parse({
    events: page.map(({ computer, stage, at, ...row }) => ({
      ...row,
      ...computerDisplay(computer, row.botId),
      stage: stage === "" ? null : stage,
      at: at.toISOString(),
    })),
    nextCursor: rows.length > limit && tail ? `${tail.at.toISOString()}|${tail.id}` : null,
    last24h,
  });
}
