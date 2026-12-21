import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { BondbotUpdateJob } from "@rakazo/contracts";
import { BONDBOT_GIT_URL } from "@rakazo/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveBondbotAutoUpdateIntervalMs } from "./bondbot-routes.js";
import type { UpdaterCommandRunner } from "./index.js";
import { createUpdaterApp } from "./index.js";
import { resolveUpdaterConfig } from "./updater-logic.js";

describe("updater BondBot routes", () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
    dirs.length = 0;
  });

  function makeDeployDir() {
    const dir = mkdtempSync(path.join(tmpdir(), "bondbot-updater-test-"));
    dirs.push(dir);
    writeFileSync(path.join(dir, ".env"), "RAKAZO_IMAGE=rakazo-voice\nRAKAZO_IMAGE_TAG=local\n");
    mkdirSync(path.join(dir, "src/.git"), { recursive: true });
    mkdirSync(path.join(dir, "src/apps/web/src/lib"), { recursive: true });
    mkdirSync(path.join(dir, "src/packages/contracts/src"), { recursive: true });
    writeFileSync(
      path.join(dir, "src/apps/web/src/lib/bondbot-version.ts"),
      'export const BONDBOT_VERSION = "0.4.0";\n',
    );
    writeFileSync(
      path.join(dir, "src/packages/contracts/src/bondbot-version.ts"),
      'export const BONDBOT_API_VERSION = "1.9.0";\n',
    );
    return dir;
  }

  const token = "secret-updater-token-00000000000000";

  async function jobStatus(app: ReturnType<typeof createUpdaterApp>) {
    const response = await app.request("/bondbot/status", {
      headers: { authorization: `Bearer ${token}` },
    });
    return (await response.json()) as BondbotUpdateJob;
  }

  function releaseFixture() {
    const dir = makeDeployDir();
    const source = path.join(dir, "src");
    const remote = path.join(dir, "remote");
    const versionFile = "apps/web/src/lib/bondbot-version.ts";
    const apiVersionFile = "packages/contracts/src/bondbot-version.ts";
    rmSync(path.join(source, ".git"), { recursive: true });
    mkdirSync(remote);
    mkdirSync(path.join(remote, path.dirname(versionFile)), { recursive: true });
    mkdirSync(path.join(remote, path.dirname(apiVersionFile)), { recursive: true });

    function git(cwd: string, ...args: string[]) {
      const result = spawnSync("git", args, { cwd, encoding: "utf8", timeout: 5000 });
      if (result.status !== 0) throw new Error(result.stderr);
      return result.stdout.trim();
    }

    function commit(ui: string, api: string) {
      writeFileSync(path.join(remote, versionFile), `export const BONDBOT_VERSION = "${ui}";`);
      writeFileSync(path.join(remote, apiVersionFile), `export const BONDBOT_VERSION = "${api}";`);
      git(remote, "add", ".");
      git(
        remote,
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=fixture@example.test",
        "commit",
        "-qm",
        ui,
      );
      return git(remote, "rev-parse", "HEAD");
    }

    git(remote, "init", "-q", "-b", "main");
    const old = commit("0.29.0", "1.31.0");
    const url = pathToFileURL(remote).href;
    rmSync(source, { recursive: true });
    git(dir, "clone", url, source);
    const release = commit("0.30.0", "1.32.0");
    git(
      remote,
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.test",
      "tag",
      "-am",
      "release",
      "v0.30.0",
    );
    const main = commit("0.31.0", "1.33.0");
    return {
      dir,
      url,
      old,
      release,
      main,
      head: () => git(source, "rev-parse", "HEAD"),
      resetToOld: () => git(source, "reset", "--hard", old),
    };
  }

  function runWithFixture(
    fixture: ReturnType<typeof releaseFixture>,
    mode: "missing" | "published" | "unauthorized" | "wrong-revision" | "stale-compose" = "missing",
  ) {
    const builds: string[] = [];
    const pulls: string[] = [];
    const oldImage = `sha256:${"1".repeat(64)}`;
    const newImage = `sha256:${"2".repeat(64)}`;
    let tag = oldImage;
    let running = oldImage;
    let builtRevision = "";
    const run: UpdaterCommandRunner = async (command, args, { cwd }) => {
      if (command === "git") {
        const result = spawnSync(
          command,
          args
            .slice(args[0] === "-c" ? 4 : 0)
            .map((arg) => (arg === BONDBOT_GIT_URL ? fixture.url : arg)),
          {
            cwd,
            encoding: "utf8",
            timeout: 5000,
          },
        );
        return {
          ok: result.status === 0,
          exitCode: result.status,
          stdout: result.stdout,
          output: result.stderr,
        };
      }
      let stdout = "";
      if (args[0] === "pull") {
        pulls.push(args.at(-1) ?? "");
        if (mode === "missing" || mode === "stale-compose") {
          return { ok: false, exitCode: 1, stdout: "", output: "manifest unknown" };
        }
        if (mode === "unauthorized") {
          return { ok: false, exitCode: 1, stdout: "", output: "unauthorized" };
        }
        const targetTag = args.at(-1) ?? "";
        builtRevision = `GIT_SHA=${
          mode === "wrong-revision" || targetTag.endsWith(":v0.31.0")
            ? fixture.main
            : fixture.release
        }`;
      } else if (args[0] === "tag" && args.at(-1) === "rakazo-voice:local") {
        tag = args[1] === newImage ? newImage : oldImage;
      } else if (args[0] === "build") {
        builds.push(fixture.head());
        tag = newImage;
        builtRevision = args.find((arg) => arg.startsWith("GIT_SHA=")) ?? "";
      } else if (args[0] === "image" && args[1] === "inspect") {
        stdout = args.includes("{{.Id}}")
          ? args.at(-1)?.includes(":v")
            ? newImage
            : tag
          : args.at(-1) === newImage
            ? builtRevision
            : `GIT_SHA=${fixture.old}`;
      } else if (args[0] === "container" && args[1] === "inspect") {
        stdout = running;
      } else if (args.includes("ps")) {
        stdout = args.at(-1) === "api" ? "api-fixture" : "web-fixture";
      } else if (args.includes("migrate") && !args.includes("never")) {
        // Compose's build pull policy rebuilds from the stack's stale manual checkout.
        builds.push(fixture.old);
        tag = oldImage;
      } else if (args.includes("up")) {
        running = mode === "stale-compose" ? oldImage : tag;
      }
      return { ok: true, exitCode: 0, stdout, output: "" };
    };
    const app = createUpdaterApp(
      resolveUpdaterConfig({ RAKAZO_DEPLOY_DIR: fixture.dir, RAKAZO_UPDATER_TOKEN: token }),
      { run },
    );
    const apply = async (version: string) => {
      await app.request("/bondbot/apply", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ expectedVersion: version }),
      });
      return vi.waitFor(async () => {
        const job = await jobStatus(app);
        expect(job.running).toBe(false);
        return job;
      });
    };
    return { app, apply, builds, pulls };
  }

  it("pulls the requested release without updating src or building", async () => {
    const fixture = releaseFixture();
    const { app, apply, builds, pulls } = runWithFixture(fixture, "published");
    expect(
      ((await jobStatus(app)) as BondbotUpdateJob & { sourceAvailable?: boolean }).sourceAvailable,
    ).toBe(true);
    const job = await apply("0.30.0");
    expect(job.phase).toBe("succeeded");
    expect(job.targetCommit).toBe(fixture.release.slice(0, 10));
    expect(pulls).toEqual(["ghcr.io/gigglehax/bondbot/app:v0.30.0"]);
    expect(builds).toEqual([]);
    expect(fixture.head()).toBe(fixture.old);
  });

  it("accepts a published image matching main when the release tag does not exist yet", async () => {
    const fixture = releaseFixture();
    const { apply, builds, pulls } = runWithFixture(fixture, "published");
    // Override docker inspect to report the main commit SHA when v0.31.0 (untagged) is pulled.
    const res = await apply("0.31.0");
    expect(res.phase).toBe("succeeded");
    expect(res.targetCommit).toBe(fixture.main.slice(0, 10));
    expect(pulls).toEqual(["ghcr.io/gigglehax/bondbot/app:v0.31.0"]);
    expect(builds).toEqual([]);
  });

  it.each(["unauthorized", "wrong-revision"] as const)("does not build on %s", async (mode) => {
    const fixture = releaseFixture();
    const { apply, builds } = runWithFixture(fixture, mode);
    expect((await apply("0.30.0")).phase).toBe("failed");
    expect(builds).toEqual([]);
    expect(fixture.head()).toBe(fixture.old);
  });

  it("does not advance src if the missing release no longer matches main", async () => {
    const fixture = releaseFixture();
    const { apply, builds } = runWithFixture(fixture);
    expect((await apply("0.30.0")).phase).toBe("failed");
    expect(builds).toEqual([]);
    expect(fixture.head()).toBe(fixture.old);
  });

  it("does not build over a dirty src checkout", async () => {
    const fixture = releaseFixture();
    writeFileSync(path.join(fixture.dir, "src", "local-change"), "do not delete");
    const { apply, builds } = runWithFixture(fixture);
    expect((await apply("0.31.0")).error).toContain("clean BondBot checkout");
    expect(fixture.head()).toBe(fixture.old);
    expect(existsSync(path.join(fixture.dir, "src", "local-change"))).toBe(true);
    expect(builds).toEqual([]);
  });

  it("accepts published main versions before their release tag exists", async () => {
    const fixture = releaseFixture();
    const { apply, builds } = runWithFixture(fixture);
    expect((await apply("0.31.0")).phase).toBe("succeeded");
    expect(builds).toEqual([fixture.main]);
    expect((await apply("1.33.0")).phase).toBe("succeeded");
    expect(builds).toEqual([fixture.main]);
  });

  it("does not build another revision when the offered target is missing", async () => {
    const { apply, builds } = runWithFixture(releaseFixture());
    expect((await apply("0.30.1")).phase).toBe("failed");
    expect(builds).toEqual([]);
  });

  it("does not record success or repeat a scheduled build when Compose leaves the old image running", async () => {
    const fixture = releaseFixture();
    const { app, apply, builds } = runWithFixture(fixture, "stale-compose");
    expect((await apply("0.31.0")).phase).toBe("failed");
    expect(existsSync(path.join(fixture.dir, ".bondbot-update-last.json"))).toBe(false);
    const fetchImpl: typeof fetch = async (input) =>
      new Response(
        String(input).includes("contracts")
          ? 'export const BONDBOT_VERSION = "1.33.0";'
          : 'export const BONDBOT_VERSION = "0.31.0";',
      );
    fixture.resetToOld();
    expect(await app.checkAndApplyBondbotUpdate({ fetchImpl })).toEqual({
      started: false,
      targetVersion: "0.31.0",
      reason: "previous-attempt-failed",
    });
    expect(builds).toEqual([fixture.main]);
  });

  function withDockerImages(
    run: UpdaterCommandRunner,
    versions = { ui: "0.4.0", api: "1.9.0" },
  ): UpdaterCommandRunner {
    const image = `sha256:${"3".repeat(64)}`;
    let revision: string | undefined;
    let deployed = false;
    return async (command, args, options) => {
      if (command === "git") {
        const gitArgs = args[0] === "-c" ? args.slice(4) : args;
        const result = await run(command, gitArgs, options);
        if (gitArgs[0] === "rev-parse") return { ...result, stdout: result.stdout || "abcdef1234" };
        if (gitArgs[0] === "show") {
          const version = gitArgs[1]?.includes("contracts") ? versions.api : versions.ui;
          return { ...result, stdout: `export const BONDBOT_VERSION = "${version}";` };
        }
        return result;
      }
      if (command === "docker") {
        if (args[0] === "pull") {
          return { ok: false, exitCode: 1, stdout: "", output: "manifest unknown" };
        }
        if (args[0] === "build") revision = args.find((arg) => arg.startsWith("GIT_SHA="));
        if (args.includes("up")) deployed = true;
        if (args.includes("ps"))
          return { ok: true, exitCode: 0, stdout: deployed ? "container" : "", output: "" };
        if (args[0] === "container" && args[1] === "inspect")
          return { ok: true, exitCode: 0, stdout: image, output: "" };
        if (args[0] === "image" && args[1] === "inspect")
          return {
            ok: true,
            exitCode: 0,
            stdout: args.includes("{{.Id}}") ? image : (revision ?? ""),
            output: "",
          };
      }
      return run(command, args, options);
    };
  }

  it("fast-forwards, builds, migrates, and recreates non-updater services", async () => {
    const deployDir = makeDeployDir();
    const token = "secret-updater-token-00000000000000";
    const calls: Array<{ command: string; args: string[] }> = [];
    const run = vi.fn(async (command: string, args: string[]) => {
      calls.push({ command, args });
      if (command === "git" && args[0] === "rev-parse") {
        return { ok: true, exitCode: 0, stdout: "abcdef1234\n", output: "" };
      }
      return { ok: true, exitCode: 0, stdout: "", output: "done" };
    });

    const config = resolveUpdaterConfig({
      RAKAZO_DEPLOY_DIR: deployDir,
      RAKAZO_UPDATER_TOKEN: token,
      RAKAZO_UPDATE_SERVICES: "supervisor,computer",
    });
    const app = createUpdaterApp(config, { run: withDockerImages(run) });

    const startRes = await app.request("/bondbot/apply", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ expectedVersion: "0.4.0" }),
    });
    expect(startRes.status).toBe(202);

    await vi.waitFor(async () => {
      const statusRes = await app.request("/bondbot/status", {
        headers: { authorization: `Bearer ${token}` },
      });
      const job = (await statusRes.json()) as BondbotUpdateJob;
      expect(job.running).toBe(false);
      expect(job.phase).toBe("succeeded");
      expect(job.progress).toBe(100);
      expect(job.targetUiVersion).toBe("0.4.0");
      expect(job.targetApiVersion).toBe("1.9.0");
      expect(job.targetCommit).toBe("abcdef1234");
    });

    const buildCall = calls.find((c) => c.command === "docker" && c.args[0] === "build");
    expect(buildCall?.args).toContain("rakazo-voice:local");
    expect(buildCall?.args).toContain("GIT_SHA=abcdef1234-v040");

    const migrateCall = calls.find((c) => c.command === "docker" && c.args.at(-1) === "migrate");
    expect(migrateCall?.args.slice(-6)).toEqual([
      "run",
      "--rm",
      "--no-deps",
      "--pull",
      "never",
      "migrate",
    ]);

    const upCall = calls.find((c) => c.command === "docker" && c.args.includes("up"));
    expect(upCall?.args).toContain("api");
    expect(upCall?.args).toContain("worker");
    expect(upCall?.args).toContain("web");
    expect(upCall?.args).toContain("supervisor");
    expect(upCall?.args).not.toContain("computer");
    expect(upCall?.args).not.toContain("updater");

    // A slow data volume walk must not outlast the restart's wait and leave the app stopped.
    const dataInit = calls.findIndex((c) => c.args.at(-1) === "data-init");
    expect(dataInit).toBeGreaterThan(calls.indexOf(migrateCall!));
    expect(dataInit).toBeLessThan(calls.indexOf(upCall!));
    const waitSeconds = upCall!.args[upCall!.args.indexOf("--wait-timeout") + 1];
    expect(Number(waitSeconds)).toBeGreaterThanOrEqual(600);
  });

  it("puts the running image's tag back when the migration fails", async () => {
    const deployDir = makeDeployDir();
    const token = "secret-updater-token-00000000000000";
    const tags: string[][] = [];
    const run = vi.fn(async (command: string, args: string[]) => {
      if (command === "docker" && args[0] === "tag") tags.push(args.slice(1));
      const migrating = command === "docker" && args.includes("migrate");
      return { ok: !migrating, exitCode: migrating ? 1 : 0, stdout: "", output: "" };
    });
    const app = createUpdaterApp(
      resolveUpdaterConfig({ RAKAZO_DEPLOY_DIR: deployDir, RAKAZO_UPDATER_TOKEN: token }),
      { run: withDockerImages(run) },
    );

    await app.request("/bondbot/apply", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    });
    await vi.waitFor(async () => {
      const statusRes = await app.request("/bondbot/status", {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(((await statusRes.json()) as BondbotUpdateJob).phase).toBe("failed");
    });

    expect(tags).toEqual([
      ["rakazo-voice:local", "rakazo-voice:pre-bondbot-update"],
      ["rakazo-voice:pre-bondbot-update", "rakazo-voice:local"],
    ]);
    expect(run.mock.calls.some(([, args]) => args.includes("up"))).toBe(false);
  });

  it("starts one update when two requests arrive together", async () => {
    const deployDir = makeDeployDir();
    const token = "secret-updater-token-00000000000000";
    const run = vi.fn(async (_command: string, _args: string[]) => ({
      ok: true,
      exitCode: 0,
      stdout: "",
      output: "",
    }));
    const app = createUpdaterApp(
      resolveUpdaterConfig({ RAKAZO_DEPLOY_DIR: deployDir, RAKAZO_UPDATER_TOKEN: token }),
      { run: withDockerImages(run) },
    );
    const apply = () =>
      app.request("/bondbot/apply", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ expectedVersion: "0.4.0" }),
      });

    const answers = await Promise.all([apply(), apply()]);
    const jobs = (await Promise.all(answers.map((res) => res.json()))) as BondbotUpdateJob[];
    expect(jobs[1]?.jobId).toBe(jobs[0]?.jobId);
    await vi.waitFor(async () => {
      const statusRes = await app.request("/bondbot/status", {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(((await statusRes.json()) as BondbotUpdateJob).running).toBe(false);
    });
    expect(run.mock.calls.filter(([, args]) => args[0] === "build")).toHaveLength(1);
  });

  it("parses BondBot auto-update interval env settings cleanly", () => {
    expect(resolveBondbotAutoUpdateIntervalMs({})).toBe(15 * 60_000);
    expect(resolveBondbotAutoUpdateIntervalMs({ BONDBOT_AUTO_UPDATE_INTERVAL_MINUTES: "0" })).toBe(
      0,
    );
    expect(resolveBondbotAutoUpdateIntervalMs({ BONDBOT_AUTO_UPDATE_INTERVAL_MINUTES: "30" })).toBe(
      30 * 60_000,
    );
  });

  it("automatically applies background updates only when GitHub has a newer version", async () => {
    const deployDir = makeDeployDir();
    const token = "secret-updater-token-00000000000000";
    const run = vi.fn(async (command: string, args: string[]) => {
      if (command === "git" && args[0] === "rev-parse") {
        return { ok: true, exitCode: 0, stdout: "fedcba9876\n", output: "" };
      }
      return { ok: true, exitCode: 0, stdout: "", output: "ok" };
    });
    const app = createUpdaterApp(
      resolveUpdaterConfig({ RAKAZO_DEPLOY_DIR: deployDir, RAKAZO_UPDATER_TOKEN: token }),
      { run: withDockerImages(run, { ui: "0.5.0", api: "1.10.0" }) },
    );

    const sameVersionFetch: typeof fetch = async (input) => {
      if (String(input).includes("bondbot-version.ts")) {
        return new Response(
          String(input).includes("contracts")
            ? 'export const BONDBOT_API_VERSION = "1.9.0";\n'
            : 'export const BONDBOT_VERSION = "0.4.0";\n',
          { status: 200 },
        );
      }
      return new Response("Not Found", { status: 404 });
    };

    const upToDate = await app.checkAndApplyBondbotUpdate({ fetchImpl: sameVersionFetch });
    expect(upToDate).toEqual({ started: false, targetVersion: null, reason: "up-to-date" });
    expect(run).not.toHaveBeenCalled();

    const newerVersionFetch: typeof fetch = async (input) => {
      if (String(input).includes("contracts")) {
        return new Response('export const BONDBOT_API_VERSION = "1.10.0";\n', { status: 200 });
      }
      return new Response('export const BONDBOT_VERSION = "0.5.0";\n', { status: 200 });
    };

    const started = await app.checkAndApplyBondbotUpdate({ fetchImpl: newerVersionFetch });
    expect(started).toEqual({
      started: true,
      targetVersion: "0.5.0",
      reason: "update-available",
    });

    await vi.waitFor(async () => {
      const statusRes = await app.request("/bondbot/status", {
        headers: { authorization: `Bearer ${token}` },
      });
      const job = (await statusRes.json()) as BondbotUpdateJob;
      expect(job.running).toBe(false);
      expect(job.phase).toBe("succeeded");
    });
    expect(run.mock.calls.filter(([, args]) => args[0] === "build")).toHaveLength(1);
  });

  it("refuses to build or deploy a downgrade below the running checkout version", async () => {
    const deployDir = makeDeployDir();
    const token = "secret-updater-token-00000000000000";
    const calls: Array<{ command: string; args: string[] }> = [];
    const run = vi.fn(async (command: string, args: string[]) => {
      calls.push({ command, args });
      if (command === "git" && args[0] === "rev-parse") {
        return { ok: true, exitCode: 0, stdout: "abcdef1234\n", output: "" };
      }
      return { ok: true, exitCode: 0, stdout: "", output: "done" };
    });

    const app = createUpdaterApp(
      resolveUpdaterConfig({ RAKAZO_DEPLOY_DIR: deployDir, RAKAZO_UPDATER_TOKEN: token }),
      { run: withDockerImages(run, { ui: "0.1.0", api: "1.9.0" }) },
    );

    const res = await app.request("/bondbot/apply", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(202);

    await vi.waitFor(async () => {
      const statusRes = await app.request("/bondbot/status", {
        headers: { authorization: `Bearer ${token}` },
      });
      const job = (await statusRes.json()) as BondbotUpdateJob;
      expect(job.running).toBe(false);
      expect(job.phase).toBe("failed");
      expect(job.error).toContain("Refusing to downgrade BondBot UI from v0.4.0 to v0.1.0");
    });

    expect(calls.some(({ args }) => args.includes("build") || args.includes("merge"))).toBe(false);
  });

  it("acquires the run lock atomically and drains active BondBot apply in waitForActiveRun", async () => {
    const deployDir = makeDeployDir();
    let releaseApply: (() => void) | undefined;
    let enteredRun!: () => void;
    const runEntered = new Promise<void>((resolve) => {
      enteredRun = resolve;
    });
    let blocked = false;
    const run: UpdaterCommandRunner = async () => {
      if (!blocked) {
        blocked = true;
        enteredRun();
        await new Promise<void>((resolve) => {
          releaseApply = resolve;
        });
      }
      return { ok: false, exitCode: 1, stdout: "", output: "aborted" };
    };
    const app = createUpdaterApp(
      {
        host: "127.0.0.1",
        port: 0,
        token,
        deployDir,
        envFile: path.join(deployDir, ".env"),
        composeFiles: [path.join(deployDir, "docker-compose.yml")],
        projectName: "rakazo-test",
        image: "rakazo-voice",
        updateServices: ["api", "worker", "web"],
        autoUpdateIntervalMs: 0,
        autoUpdateDisabledReason: null,
      },
      { run },
    );

    const startRes = await app.request("/bondbot/apply", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ expectedVersion: "0.4.0" }),
    });
    expect(startRes.status).toBe(202);

    // Concurrent /apply must immediately see the lock held.
    const conflictRes = await app.request("/apply?async=1", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ repoUrl: "https://github.com/elie222/rakazo", branch: "main" }),
    });
    expect(conflictRes.status).toBe(400);

    await runEntered;
    let drained = false;
    const waitPromise = app.waitForActiveRun().then(() => {
      drained = true;
    });
    await Promise.resolve();
    expect(drained).toBe(false);

    releaseApply?.();
    await waitPromise;
    expect(drained).toBe(true);
  });

  it("falls back to config.image when RAKAZO_IMAGE is empty in .env", async () => {
    const deployDir = makeDeployDir();
    writeFileSync(path.join(deployDir, ".env"), "RAKAZO_IMAGE=\nRAKAZO_IMAGE_TAG=local\n");
    const calls: Array<{ command: string; args: string[] }> = [];
    const run = vi.fn(async (command: string, args: string[]) => {
      calls.push({ command, args });
      if (command === "git" && args[0] === "rev-parse") {
        return { ok: true, exitCode: 0, stdout: "abcdef1234\n", output: "" };
      }
      return { ok: true, exitCode: 0, stdout: "", output: "done" };
    });
    const app = createUpdaterApp(
      {
        host: "127.0.0.1",
        port: 0,
        token,
        deployDir,
        envFile: path.join(deployDir, ".env"),
        composeFiles: [path.join(deployDir, "docker-compose.yml")],
        projectName: "rakazo-test",
        image: "rakazo-voice",
        updateServices: ["api", "worker", "web"],
        autoUpdateIntervalMs: 0,
        autoUpdateDisabledReason: null,
      },
      { run: withDockerImages(run) },
    );

    const startRes = await app.request("/bondbot/apply", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ expectedVersion: "0.4.0" }),
    });
    expect(startRes.status).toBe(202);
    await vi.waitFor(async () => {
      const job = await jobStatus(app);
      expect(job.running).toBe(false);
      expect(job.phase).toBe("succeeded");
    });
    const buildCall = calls.find((c) => c.command === "docker" && c.args[0] === "build");
    expect(buildCall?.args).toContain("rakazo-voice:local");
    expect(buildCall?.args).not.toContain(":local");
  });
});
