import { execFile } from "node:child_process";

/** The end of a command's output, short enough for the job's logTail. */
export function outputTail(output: string): string | null {
  const trimmed = output.trim();
  return trimmed.length > 3500 ? trimmed.slice(-3500) : trimmed || null;
}

export interface BondbotCommandResult {
  ok: boolean;
  stdout: string;
  output: string;
}

export type BondbotCommandRunner = (
  command: string,
  args: string[],
  options: {
    cwd: string;
    timeoutMs: number;
    onOutput?: (stream: "stdout" | "stderr", chunk: Buffer | string) => void;
  },
) => Promise<BondbotCommandResult>;

export const runBondbotCommand: BondbotCommandRunner = (command, args, options) =>
  new Promise((resolve) => {
    const child = execFile(
      command,
      args,
      {
        cwd: options.cwd,
        timeout: options.timeoutMs,
        maxBuffer: 4 * 1024 * 1024,
        // pnpm is a .cmd script on Windows, which only a shell can start. The arguments are fixed.
        shell: process.platform === "win32",
      },
      (error, stdout, stderr) => {
        const output = outputTail(`${stdout}${stderr}`) ?? "";
        resolve({
          ok: !error,
          stdout: String(stdout),
          output: error && !output ? error.message : output,
        });
      },
    );
    child.stdout?.on("data", (chunk: Buffer | string) => options.onOutput?.("stdout", chunk));
    child.stderr?.on("data", (chunk: Buffer | string) => options.onOutput?.("stderr", chunk));
  });
