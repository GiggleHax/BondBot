import type { MessageBlock } from "@rakazo/contracts";
import { isRetiredImportSetup, isToolActivityBlock } from "@rakazo/core";

/**
 * Blocks that survive into a message render. `steps` show only when the preference is on; a
 * `progress` block marked `activity: true` never does.
 */
export function renderableMessageBlocks(
  blocks: readonly MessageBlock[],
  showToolActivity: boolean,
): MessageBlock[] {
  return blocks.filter((block) => isShown(block, showToolActivity));
}

function isShown(block: MessageBlock, showToolActivity: boolean): boolean {
  if (isRetiredImportSetup(block)) return false;
  return !isToolActivityBlock(block) || (showToolActivity && block.kind === "steps");
}

/** True when a message still has at least one block to show under the preference. */
export function messageHasVisibleBlocks(
  blocks: readonly MessageBlock[],
  showToolActivity: boolean,
): boolean {
  return blocks.some(
    (block) =>
      isShown(block, showToolActivity) ||
      // A call that still waits for its sentence to end shows among the bot's steps already.
      (showToolActivity && block.kind === "progress" && Boolean(block.pendingToolNames?.length)),
  );
}
