import type { AgentHomeStore } from "@rakazo/adapter-kit";
import { flush } from "@rakazo/core/test-async";
import { expect, it, vi } from "vitest";
import { saveCompiledSkill } from "./fleet-skills.js";

it("reports a failed manifest save and lets the next save for that bot proceed", async () => {
  const failure = new Error("Fixture manifest write failed");
  const writeFile = vi
    .fn<AgentHomeStore["writeFile"]>()
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(failure)
    .mockResolvedValue(undefined);
  const home = {
    readFile: async () => "[]",
    writeFile,
  } satisfies Pick<AgentHomeStore, "readFile" | "writeFile">;
  const deps = { home } as unknown as Parameters<typeof saveCompiledSkill>[0];
  const bot = {
    id: "bot",
    name: "Fixture",
    spaceId: "space",
    thread: null,
    computer: {
      id: "computer",
      scope: "dedicated",
      homeKey: "home",
      kind: "fixture",
      state: "stopped",
      providerRef: null,
    },
  };
  const actor = {
    spaceId: "space",
    userId: "user",
    email: "user@example.test",
    isDeploymentOwner: false,
  };
  const input = {
    botId: bot.id,
    id: "fixture",
    name: "Fixture",
    description: "",
    language: "javascript" as const,
    script: "// Fixture text",
  };

  await expect(saveCompiledSkill(deps, bot, actor, input)).rejects.toBe(failure);
  await flush();
  await expect(saveCompiledSkill(deps, bot, actor, input)).resolves.toMatchObject({
    id: input.id,
  });
  expect(writeFile).toHaveBeenCalledTimes(4);
});
