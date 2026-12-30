import { createRouterClient } from "@orpc/server";
import type { Actor, MessageBlock } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import {
  asSystem,
  createDb,
  finalizeRun,
  loadRunHistoryMessages,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";
import { loadMessagePage } from "./thread-message-pages.js";
import { threadSnapshot } from "./thread-snapshot.js";
import { resolveThreadTarget } from "./thread-target.js";
import { readToolUsage } from "./thread-tool-usage.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres =
  process.env.VERIFY_DATABASE === "1" && databaseUrl ? describe : describe.skip;

const PRIVATE = "PRIVATE-TOOL-OUTPUT";
const DISPLAY_ONLY = "DISPLAY-ONLY-TOOL-OUTPUT";

describePostgres("a reply's kept tool calls (PostgreSQL)", () => {
  let prisma: PrismaClient;
  let system: PrismaClient;
  let close: () => Promise<void>;
  let actor: Actor;
  let peer: Actor;
  let botId: string;
  let threadId: string;
  const address = `+1555${Math.floor(Math.random() * 9_000_000 + 1_000_000)}`;

  beforeAll(async () => {
    const db = createDb(databaseUrl!);
    prisma = db.prisma;
    system = asSystem(prisma);
    close = async () => {
      try {
        await db.prisma.$disconnect();
      } finally {
        await db.pool.end();
      }
    };
    const identity = await runAsSystem("test fixture", () =>
      provisionMessagingIdentity(prisma, { provider: "sendblue", address }),
    );
    ({ botId, threadId } = identity);
    actor = { ...identity, email: "fixture@example.test", isDeploymentOwner: false };
    peer = { ...actor, userId: `${actor.userId}-peer`, email: `${address.slice(1)}@peer.test` };
    await system.user.create({
      data: { id: peer.userId, name: "Peer", email: peer.email, emailVerified: true },
    });
    const space = await system.space.findUniqueOrThrow({ where: { id: actor.spaceId } });
    await system.member.create({
      data: {
        id: `${peer.userId}-member`,
        organizationId: space.organizationId,
        userId: peer.userId,
        role: "member",
        createdAt: new Date(),
      },
    });
    await system.spaceMember.findUniqueOrThrow({
      where: { spaceId_userId: { spaceId: actor.spaceId, userId: peer.userId } },
    });
  });

  afterAll(async () => {
    try {
      if (actor) {
        await system.messagingIdentity.deleteMany({ where: { provider: "sendblue", address } });
        await system.organization.deleteMany({ where: { id: actor.spaceId } });
        await system.user.deleteMany({ where: { id: { in: [actor.userId, peer.userId] } } });
      }
    } finally {
      await close?.();
    }
  });

  it("reach the bot's later runs, never a snapshot, a message page, a live event or a plain read", async () => {
    const { spaceId, userId } = actor;
    const task = {
      id: crypto.randomUUID(),
      spaceId,
      botId,
      threadId,
      userId,
      prompt: "check the notes",
      status: "running",
    };
    const run = await system.run.create({
      data: {
        spaceId,
        botId,
        threadId,
        taskId: task.id,
        prompt: task.prompt,
        userId,
        status: "running",
        trigger: "user",
        startedAt: new Date(),
        leaseOwner: "worker-1",
        leaseFence: 1,
      },
    });
    const attempt = await system.attempt.create({
      data: { runId: run.id, fence: 1, status: "running" },
    });
    // As a run assembles its reply: the step carries its tool and what each call returned.
    const blocks = [
      {
        kind: "steps",
        steps: [
          {
            label: "Shell",
            tool: "shell",
            count: 1,
            calls: [
              {
                arguments: '{"command":"cat notes.txt"}',
                result: PRIVATE,
                image: { artifactId: "screenshot-1" },
              },
            ],
            outcomes: { succeeded: 1 },
          },
        ],
      },
      { kind: "text", text: "Done." },
    ] as MessageBlock[];
    const toolUsage = { groups: [[[{ result: DISPLAY_ONLY }]]] };
    await runAsTenant(actor, () =>
      finalizeRun(prisma, {
        spaceId,
        threadId,
        botId,
        runId: run.id,
        taskId: task.id,
        attemptId: attempt.id,
        leaseOwner: "worker-1",
        leaseFence: 1,
        outcome: "completed",
        blocks,
        toolUsage,
      }),
    );
    const leaks = (value: unknown) => {
      const json = JSON.stringify(value);
      return [
        PRIVATE,
        DISPLAY_ONLY,
        "cat notes.txt",
        "screenshot-1",
        '"calls"',
        '"tool"',
        "toolHistory",
        "toolUsage",
      ].filter((marker) => json.includes(marker));
    };

    const messageId = await runAsTenant(actor, async () => {
      const event = await prisma.event.findFirstOrThrow({
        where: { threadId, runId: run.id, type: "thread.message.created" },
      });
      expect(leaks(event.payload)).toEqual([]);
      const target = await resolveThreadTarget(prisma, actor, { botId });
      const snapshot = await threadSnapshot({ prisma }, target);
      expect(snapshot.messages.some((message) => message.runId === run.id)).toBe(true);
      expect(leaks(snapshot)).toEqual([]);
      expect(leaks(await loadMessagePage(prisma, threadId, undefined, 50))).toEqual([]);
      // An ordinary read leaves the column out; only a read that asks for it gets it.
      const row = await prisma.message.findFirstOrThrow({ where: { runId: run.id } });
      expect(row).not.toHaveProperty("toolHistory");
      expect(row).not.toHaveProperty("toolUsage");
      await expect(readToolUsage(prisma, actor, threadId, row.id)).resolves.toEqual(toolUsage);
      await expect(
        readToolUsage(prisma, { ...actor, userId: "another-member" }, threadId, row.id),
      ).resolves.toBeNull();
      await expect(readToolUsage(prisma, actor, "another-thread", row.id)).resolves.toBeNull();
      expect(leaks(row)).toEqual([]);
      // The steps block keeps what the UI shows.
      expect((row.blocks as MessageBlock[])[0]).toEqual({
        kind: "steps",
        steps: [{ label: "Shell", count: 1, outcomes: { succeeded: 1 } }],
        durationMs: expect.any(Number),
      });
      return row.id;
    });

    const router = createRouter({ prisma, env: {} } as RouterDeps);
    const ownerClient = createRouterClient(router, { context: { actor } });
    const peerClient = createRouterClient(router, { context: { actor: peer } });
    await expect(ownerClient.threads.toolUsage({ botId, messageId })).resolves.toEqual(toolUsage);
    const peerSnapshot = await peerClient.threads.get({ botId });
    expect(peerSnapshot.messages.some((message) => message.id === messageId)).toBe(true);
    expect(leaks(peerSnapshot)).toEqual([]);
    await expect(peerClient.threads.toolUsage({ botId, messageId })).resolves.toBeNull();

    // The bot's next run reads the calls back.
    const history = await runAsTenant(actor, () =>
      loadRunHistoryMessages(prisma, { id: "next-run", threadId, botId, userId }, 50),
    );
    // Another member's run of the same bot sees the reply as everyone does, not its tool calls.
    const theirs = await runAsTenant(actor, () =>
      loadRunHistoryMessages(
        prisma,
        { id: "member-run", threadId, botId, userId: "another-member" },
        50,
      ),
    );
    expect(theirs.find((message) => message.runId === run.id)?.toolHistory).toBeNull();
    expect(JSON.stringify(theirs)).not.toContain(PRIVATE);
    expect(JSON.stringify(history)).not.toContain(DISPLAY_ONLY);
    const reply = history.find((message) => message.runId === run.id);
    expect(JSON.parse(reply!.toolHistory!)).toEqual({
      steps: [
        {
          tool: "shell",
          calls: [
            {
              arguments: '{"command":"cat notes.txt"}',
              result: PRIVATE,
              image: { artifactId: "screenshot-1" },
            },
          ],
        },
      ],
    });
  });
});
