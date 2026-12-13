import type { UpdaterCommandRunner } from "./index.js";

const IMAGE_ID = /^sha256:[0-9a-f]{64}$/;
const IMAGE_REVISION_FORMAT =
  '{{range .Config.Env}}{{if eq (index (split . "=") 0) "GIT_SHA"}}{{println .}}{{end}}{{end}}';

export function bondbotImages({
  run,
  cwd,
  composeArgs,
  env,
}: {
  run: UpdaterCommandRunner;
  cwd: string;
  composeArgs: string[];
  env: Record<string, string>;
}) {
  const docker = (args: string[]) => run("docker", args, { cwd, env, timeoutMs: 30_000 });

  async function runningImage(service: string): Promise<string | null> {
    const ps = await docker([...composeArgs, "ps", "--status", "running", "--quiet", service]);
    const containers = ps.stdout.trim().split(/\s+/);
    if (!ps.ok || !containers[0]) return null;
    const inspected = await docker([
      "container",
      "inspect",
      "--format",
      "{{.Image}}",
      ...containers,
    ]);
    if (!inspected.ok) return null;
    const images = inspected.stdout.trim().split(/\s+/);
    const first = images[0];
    return first &&
      IMAGE_ID.test(first) &&
      images.length === containers.length &&
      images.every((id) => id === first)
      ? first
      : null;
  }

  return {
    async running(services: readonly string[] = ["api", "web"]): Promise<string | null> {
      const [first, ...other] = await Promise.all(services.map(runningImage));
      return first && other.every((id) => id === first) ? first : null;
    },
    async tagged(ref: string): Promise<string | null> {
      const result = await docker(["image", "inspect", "--format", "{{.Id}}", ref]);
      const id = result.stdout.trim();
      return result.ok && IMAGE_ID.test(id) ? id : null;
    },
    async revision(image: string): Promise<string | null> {
      const result = await docker(["image", "inspect", "--format", IMAGE_REVISION_FORMAT, image]);
      const assignment = result.stdout.trim();
      return result.ok && assignment.startsWith("GIT_SHA=") ? assignment.slice(8) : null;
    },
  };
}
