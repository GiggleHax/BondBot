import { expect, it } from "vitest";
import { waitingToSend } from "./OfflineNotice";

it("counts only this chat's messages that will go out by themselves", () => {
  const here = { botId: "bot" };
  const rows = [
    { target: here, state: "pending" },
    { target: here, state: "uploading" },
    // A recording still closing has no state yet.
    { target: here },
    { target: here, state: "failed" },
    { target: here, state: "confirm" },
    { target: { botId: "other" }, state: "pending" },
    { target: { groupId: "group" }, state: "pending" },
  ];
  expect(waitingToSend(rows, here)).toBe(3);
  expect(waitingToSend(rows, { groupId: "group" })).toBe(1);
});
