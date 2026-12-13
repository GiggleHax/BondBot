import { readFile } from "node:fs/promises";
import type { Deferred } from "@rakazo/core/test-async";
import { deferred, flush } from "@rakazo/core/test-async";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:fs/promises", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:fs/promises")>()),
  readFile: vi.fn(),
}));

const GiB = 1024 ** 3;

async function startHost(inactiveFile: number) {
  vi.mocked(readFile).mockImplementation(async (path) => {
    if (path === "/proc/self/cgroup") return "0::/\n";
    if (path === "/sys/fs/cgroup/memory.stat")
      return `anon 734003200\nfile ${inactiveFile + 4096}\ninactive_file ${inactiveFile}\nactive_file 4096\n`;
    throw new Error(`unexpected read ${path}`);
  });
  const { RunExecutionHost } = await import("./run-execution.js");
  const host = new RunExecutionHost({ maxConcurrentRuns: 2 });
  host.start();
  await flush();
  return host;
}

describe("RunExecutionHost memory admission", () => {
  let released: Deferred;
  const execute = async ({ onRunStarted }: { onRunStarted: () => void }) => {
    onRunStarted();
    await released.promise;
  };

  beforeEach(() => {
    vi.resetModules();
    released = deferred();
    vi.spyOn(process, "constrainedMemory").mockReturnValue(2 * GiB);
    vi.spyOn(process, "availableMemory").mockReturnValue(1024 ** 2);
  });
  afterEach(() => {
    released.resolve();
    vi.restoreAllMocks();
  });

  it("counts a container's inactive page cache as room for another run", async () => {
    const host = await startHost(GiB);
    await host.execute(execute);
    await expect(host.execute(execute, { waitForCapacity: false })).resolves.toBe(true);
    released.resolve();
    await host.stop();
  });

  it("still holds runs back when the container's memory is really in use", async () => {
    const host = await startHost(0);
    await host.execute(execute);
    await expect(host.execute(execute, { waitForCapacity: false })).resolves.toBe(false);
    released.resolve();
    await host.stop();
  });
});
