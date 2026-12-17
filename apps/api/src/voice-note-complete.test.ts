import type { Actor } from "@rakazo/contracts";
import { Hono } from "hono";
import { expect, it, vi } from "vitest";
import type { createVoiceNotes, VoiceNoteDeps } from "./voice-notes.js";
import { mountVoiceNoteRoutes } from "./voice-notes.js";

const actor = { userId: "u1", spaceId: "s1" } as Actor;

function setup(statusAfterRace: string) {
  const row = {
    id: "note-1",
    userId: "u1",
    spaceId: "s1",
    clientId: "client-0001",
    botId: "b1",
    groupId: null,
    status: "uploading",
    parts: 1,
    receivedParts: [0],
  };
  const findUnique = vi
    .fn()
    .mockResolvedValueOnce(row)
    .mockResolvedValueOnce({ ...row, status: statusAfterRace });
  const updateMany = vi.fn().mockResolvedValue({ count: 0 });
  const publishSpaceChange = vi.fn();
  const deps = {
    prisma: { voiceNote: { findUnique, updateMany, update: vi.fn() } },
    events: { publishSpaceChange },
    env: { dataDir: "unused" },
  } as unknown as VoiceNoteDeps;
  const notes = { process: vi.fn() } as unknown as ReturnType<typeof createVoiceNotes>;
  const app = new Hono();
  mountVoiceNoteRoutes(app, deps, notes, async () => actor, {
    webOrigin: "https://app.example.test",
    apiUrl: "https://api.example.test",
    authUrl: "https://api.example.test",
  });
  return { app, updateMany, notes, publishSpaceChange };
}

it("does not queue or process a note again when another complete already claimed it", async () => {
  const { app, updateMany, notes, publishSpaceChange } = setup("transcribing");
  const res = await app.request("/api/voice-notes/client-0001/complete", { method: "POST" });
  expect(res.status).toBe(202);
  expect(await res.json()).toEqual({ id: "note-1", status: "transcribing" });
  expect(updateMany).toHaveBeenCalledWith({
    where: { id: "note-1", status: "uploading" },
    data: { status: "queued", error: null },
  });
  expect(notes.process).not.toHaveBeenCalled();
  expect(publishSpaceChange).not.toHaveBeenCalled();
});

it("rejects cross-site cookie requests to voice-note routes with 403", async () => {
  const { app } = setup("transcribing");
  const postRes = await app.request("/api/voice-notes/client-0001/complete", {
    method: "POST",
    headers: {
      cookie: "session=abc",
      origin: "https://evil.example.test",
    },
  });
  expect(postRes.status).toBe(403);

  const getRes = await app.request("/api/voice-notes", {
    method: "GET",
    headers: {
      cookie: "session=abc",
      "sec-fetch-site": "cross-site",
    },
  });
  expect(getRes.status).toBe(403);
});
