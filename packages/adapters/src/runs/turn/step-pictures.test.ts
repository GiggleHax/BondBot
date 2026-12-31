import type { AgentToolCompletion } from "@rakazo/adapter-kit";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import type { ReplyState, RunContext } from "../assembly/run-context.js";
import { keepStepPictures, settleStepPictures } from "./step-pictures.js";

async function picture() {
  const bytes = await sharp({
    create: { width: 2000, height: 1000, channels: 3, background: "red" },
  })
    .png()
    .toBuffer();
  return { type: "image", data: bytes.toString("base64"), mimeType: "image/png" };
}

function completion(executionId: string, content: unknown[], name = "read_file") {
  return { name, executionId, result: { content } } as unknown as AgentToolCompletion;
}

function run() {
  const put = vi.fn(async (_file: { mimeType: string; bytes: Uint8Array }) => ({ id: "stored" }));
  const create = vi.fn(async () => ({ id: `picture-${create.mock.calls.length}` }));
  const reply = {} as ReplyState;
  const ctx = {
    deps: {
      prisma: {
        artifact: { findFirst: async () => null, create },
        run: { findUnique: async () => null },
      },
      artifacts: { put, remove: vi.fn() },
    },
    run: { spaceId: "space-1", userId: "user-1" },
    bot: { id: "bot-1" },
    thread: { groupId: null },
    runId: "run-1",
    state: { reply },
  } as unknown as RunContext;
  return { ctx, reply, put };
}

describe("step pictures", () => {
  it("keeps a small copy of a picture a call returned, before the reply is finished", async () => {
    const { ctx, reply, put } = run();
    void keepStepPictures(
      ctx,
      completion("call-1", [{ type: "text", text: "a" }, await picture()]),
    );
    await settleStepPictures(ctx);
    expect(reply.toolPictures).toEqual(new Map([["call-1", ["picture-1"]]]));
    const stored = put.mock.calls[0]![0];
    expect(stored.mimeType).toBe("image/webp;profile=step-picture");
    expect((await sharp(stored.bytes).metadata()).width).toBe(1280);
  });

  it("keeps nothing from a secret tool, a failed call or an unreadable image", async () => {
    const { ctx, reply, put } = run();
    const image = await picture();
    expect(keepStepPictures(ctx, completion("a", [image], "request_secret"))).toBeUndefined();
    expect(
      keepStepPictures(ctx, { ...completion("b", [image]), error: new Error("no") }),
    ).toBeUndefined();
    await keepStepPictures(ctx, completion("c", [{ ...image, data: "bm90IGFuIGltYWdl" }]));
    expect(put).not.toHaveBeenCalled();
    expect(reply.toolPictures).toBeUndefined();
  });
});
