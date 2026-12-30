import { expect, it } from "vitest";
import { nextRowKeys } from "./use-row-keys";

const bot = (id: string, runId = "r1") => ({ id, role: "bot" as const, runId });

it("keeps a live row's key for its finished reply, and gives a later turn its own", () => {
  const ask = { id: "ask", role: "user" as const };
  const live = nextRowKeys(null, [ask, bot("progress:r1")]);
  expect(live.keys.size).toBe(0);
  const done = nextRowKeys(live, [ask, bot("a")]);
  expect(done.keys.get("a")).toBe("progress:r1");
  const again = nextRowKeys(done, [ask, bot("a"), bot("progress:r1")]);
  expect(again.keys.get("progress:r1")).toBe("progress:r1#2");
  const second = nextRowKeys(again, [ask, bot("a"), bot("b")]);
  expect([second.keys.get("a"), second.keys.get("b")]).toEqual(["progress:r1", "progress:r1#2"]);
});

it("hands nothing on when the live row ends without a reply, or stays after a mid-task one", () => {
  const live = nextRowKeys(null, [bot("old"), bot("progress:r1")]);
  expect(nextRowKeys(live, [bot("old")]).keys.size).toBe(0);
  expect(nextRowKeys(live, [bot("old"), bot("mid"), bot("progress:r1")]).keys.size).toBe(0);
});
