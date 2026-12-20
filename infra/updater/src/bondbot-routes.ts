import { randomUUID } from "node:crypto";
import { access, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { BondbotUpdateJob } from "@rakazo/contracts";
import type { ComposeTarget } from "@rakazo/core";
import {
  BONDBOT_APP_IMAGE_REPOSITORY,
  BONDBOT_GIT_URL,
  BONDBOT_GITHUB_BRANCH,
  BONDBOT_GITHUB_OWNER,
  BONDBOT_GITHUB_REPO,
  compareBondbotSemver,
  composeUpArgv,
  isBondbotVersionNewer,
  parseBondbotVersionFile,
  RECREATED_SERVICES,
} from "@rakazo/core";
import type { Logger } from "@rakazo/logging";
import { bestEffort } from "@rakazo/logging";
import type { Hono } from "hono";
import { bondbotImages } from "./bondbot-images.js";
import type { StepProgress } from "./bondbot-progress.js";
import { buildProgressReader, gitProgressReader } from "./bondbot-progress.js";
import type { UpdaterCommandRunner } from "./index.js";
import { startUpdateSchedule } from "./schedule.js";
import type { UpdaterConfig } from "./updater-logic.js";
import { readEnvAssignment, readTagState } from "./updater-logic.js";

const SOURCE_DIR_NAME = "src";
const PUBLISHED_IMAGE = `ghcr.io/${BONDBOT_APP_IMAGE_REPOSITORY}`;
const STABLE_VERSION = /^\d+\.\d+\.\d+$/;
const FULL_SHA = /^[0-9a-f]{40}$/;
const MANIFEST_MISSING = /\bmanifest unknown\b|\bmanifest for [^\s]+ not found:/i;
/** How long the last successful update took, to estimate the next one. */
const LAST_RUN_FILE = ".bondbot-update-last.json";
const CLONE_TIMEOUT_MS = 300_000;
const BUILD_TIMEOUT_MS = 1_800_000;
const MIGRATE_TIMEOUT_MS = 600_000;
const RECREATE_TIMEOUT_MS = 900_000;
/** Under `RECREATE_TIMEOUT_MS`, so Compose reports what it was waiting for before it is killed. */
const RECREATE_WAIT_SECONDS = 840;
const GITHUB_CHECK_TIMEOUT_MS = 10_000;
const DEFAULT_BONDBOT_AUTO_UPDATE_MINUTES = 15;

/** Parses `BONDBOT_AUTO_UPDATE_INTERVAL_MINUTES` (`0` disables background self-updates). */
export function resolveBondbotAutoUpdateIntervalMs(env: NodeJS.ProcessEnv): number {
  const raw = env.BONDBOT_AUTO_UPDATE_INTERVAL_MINUTES?.trim();
  if (!raw) return DEFAULT_BONDBOT_AUTO_UPDATE_MINUTES * 60_000;
  const minutes = Number(raw);
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440) {
    return DEFAULT_BONDBOT_AUTO_UPDATE_MINUTES * 60_000;
  }
  return minutes * 60_000;
}

export interface BondbotAutoCheckResult {
  started: boolean;
  targetVersion: string | null;
  reason: string;
}

/** Periodically checks GitHub for newer BondBot releases and starts background builds cleanly. */
export function startBondbotAutoUpdate(
  checkAndApply: () => Promise<BondbotAutoCheckResult>,
  logger?: Logger,
): () => Promise<void> {
  return startUpdateSchedule(
    resolveBondbotAutoUpdateIntervalMs(process.env),
    async () => {
      const check = await checkAndApply();
      if (check.started) {
        logger?.info("scheduled BondBot background update started", {
          "bondbot.target_version": check.targetVersion,
        });
      }
    },
    (error) => logger?.warn("scheduled BondBot update check failed", { error }),
  );
}

export function initialBondbotJob(): BondbotUpdateJob {
  return {
    jobId: null,
    running: false,
    phase: "idle",
    progress: 0,
    message: "Ready",
    targetUiVersion: null,
    targetApiVersion: null,
    targetCommit: null,
    startedAt: null,
    finishedAt: null,
    error: null,
    restartRequired: false,
    logTail: null,
  };
}

export function appServicesToRecreate(configuredServices: readonly string[]): string[] {
  const services = new Set<string>(RECREATED_SERVICES);
  for (const name of configuredServices) {
    if (name !== "updater" && name !== "computer" && name !== "migrate") {
      services.add(name);
    }
  }
  return [...services];
}

export function mountBondbotRoutes(
  app: Hono,
  deps: {
    config: UpdaterConfig;
    run: UpdaterCommandRunner;
    composeTarget: ComposeTarget;
    readEnvFile: () => Promise<string>;
    isUpdateLocked: () => boolean;
    withRunLock: <T>(work: () => Promise<T>) => Promise<T>;
    logger?: Logger;
  },
) {
  let job: BondbotUpdateJob = initialBondbotJob();
  let lastDurationSeconds: number | null = null;
  let activeApply: Promise<void> | null = null;
  const lastRunPath = path.join(deps.config.deployDir, LAST_RUN_FILE);

  async function readLastDuration(): Promise<number | null> {
    const text = await readOptionalText(lastRunPath);
    const seconds = Number(/"durationSeconds":\s*(\d+)/.exec(text ?? "")?.[1]);
    return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
  }

  function withEta(current: BondbotUpdateJob): BondbotUpdateJob {
    if (!current.running || !current.startedAt || !lastDurationSeconds) return current;
    const left = lastDurationSeconds - (Date.now() - Date.parse(current.startedAt)) / 1000;
    // Past the last run's length there is nothing honest to say.
    return left > 0 ? { ...current, etaSeconds: Math.round(left) } : current;
  }

  /** Places a command's own progress inside its share of the whole update. */
  function liveProgress(from: number, to: number) {
    return ({ fraction, detail, downloadedBytes, bytesPerSecond }: StepProgress) => {
      job = {
        ...job,
        progress: Math.max(job.progress, Math.round(from + (to - from) * fraction)),
        detail: detail?.slice(0, 300) ?? null,
        downloadedBytes,
        bytesPerSecond,
        lastOutputAt: new Date().toISOString(),
      };
    };
  }

  function createImages() {
    const composeEnv = { COMPOSE_PROJECT_NAME: deps.config.projectName };
    const composeArgs = [
      "compose",
      "--project-directory",
      deps.config.deployDir,
      "-p",
      deps.config.projectName,
      "--env-file",
      deps.config.envFile,
      ...deps.composeTarget.composeFiles.flatMap((file) => ["--file", file]),
    ];
    return {
      composeEnv,
      composeArgs,
      images: bondbotImages({
        run: deps.run,
        cwd: deps.config.deployDir,
        composeArgs,
        env: composeEnv,
      }),
    };
  }

  async function hasSourceFallback(): Promise<boolean> {
    try {
      const envText = await deps.readEnvFile();
      if (readTagState(envText).currentTag !== "local") return false;
      await access(path.join(deps.config.deployDir, SOURCE_DIR_NAME, ".git"));
      return true;
    } catch {
      return false;
    }
  }

  app.get("/bondbot/status", async (c) => {
    const base = withEta(job);
    const sourceAvailable = await hasSourceFallback();
    return c.json({ ...base, sourceAvailable });
  });

  app.post("/bondbot/apply", async (c) => {
    // The body is read before the checks: a wait between them and the claim below would let two
    // requests both start an update.
    let expectedVersion: string | null = null;
    try {
      const body = (await c.req.json()) as { expectedVersion?: string } | null;
      if (typeof body?.expectedVersion === "string" && body.expectedVersion.trim()) {
        expectedVersion = body.expectedVersion.trim();
      }
    } catch {
      // Optional JSON body.
    }

    if (job.running) return c.json(withEta(job), 202);
    if (deps.isUpdateLocked()) {
      return c.json({ error: "Another update is already in progress." }, 409);
    }

    if (!(await startBondbotJob(expectedVersion))) {
      return job.running
        ? c.json(withEta(job), 202)
        : c.json({ error: "Another update is already in progress." }, 409);
    }
    return c.json(withEta(job), 202);
  });

  async function startBondbotJob(expectedVersion: string | null): Promise<boolean> {
    if (job.running || deps.isUpdateLocked()) return false;
    job = {
      jobId: randomUUID(),
      running: true,
      phase: "checking",
      progress: 8,
      message: "Preparing update workspace...",
      targetUiVersion: expectedVersion,
      targetApiVersion: null,
      targetCommit: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      error: null,
      restartRequired: false,
      logTail: null,
    };

    const durationReady = readLastDuration().then((seconds) => {
      lastDurationSeconds = seconds;
    });
    // Acquire the shared run lock synchronously before any await so no concurrent
    // /apply, /rollback, or scheduled run can slip in before 202 is returned.
    const active = runBondbotApply(durationReady).finally(() => {
      if (activeApply === active) activeApply = null;
    });
    activeApply = active;
    await durationReady;
    return true;
  }

  /**
   * Checks GitHub for a newer BondBot release and automatically starts a background build + rollout
   * when one is found, so updates happen even if the user never clicks "Update now".
   */
  async function checkAndApplyBondbotUpdate(options?: {
    fetchImpl?: typeof fetch;
    apiHealthUrl?: string;
  }): Promise<BondbotAutoCheckResult> {
    if (job.running || deps.isUpdateLocked()) {
      return { started: false, targetVersion: null, reason: "busy" };
    }
    const fetchImpl = options?.fetchImpl ?? fetch;
    const sourceDir = path.join(deps.config.deployDir, SOURCE_DIR_NAME);
    const localVersions = await readCheckoutVersions(sourceDir);
    const currentUiVersion = localVersions.uiVersion;
    let currentApiVersion = localVersions.apiVersion;

    const healthUrl =
      options?.apiHealthUrl ??
      process.env.BONDBOT_API_HEALTH_URL?.trim() ??
      "http://api:3100/health";
    const probedApiVersion = await probeRunningApiVersion(fetchImpl, healthUrl);
    if (
      probedApiVersion !== null &&
      (currentApiVersion === null || compareBondbotSemver(probedApiVersion, currentApiVersion) > 0)
    ) {
      currentApiVersion = probedApiVersion;
    }

    if (currentUiVersion === null && currentApiVersion === null) {
      return { started: false, targetVersion: null, reason: "unknown-current-version" };
    }

    const rawBase = `https://raw.githubusercontent.com/${BONDBOT_GITHUB_OWNER}/${BONDBOT_GITHUB_REPO}/${BONDBOT_GITHUB_BRANCH}`;
    const [webRes, contractsRes] = await Promise.all([
      fetchImpl(`${rawBase}/apps/web/src/lib/bondbot-version.ts`, {
        cache: "no-store",
        signal: AbortSignal.timeout(GITHUB_CHECK_TIMEOUT_MS),
      }),
      fetchImpl(`${rawBase}/packages/contracts/src/bondbot-version.ts`, {
        cache: "no-store",
        signal: AbortSignal.timeout(GITHUB_CHECK_TIMEOUT_MS),
      }),
    ]);

    if (!webRes.ok && !contractsRes.ok) {
      return { started: false, targetVersion: null, reason: "github-unreachable" };
    }

    const [webText, contractsText] = await Promise.all([
      webRes.ok ? webRes.text() : Promise.resolve(""),
      contractsRes.ok ? contractsRes.text() : Promise.resolve(""),
    ]);

    const latestUiVersion = webText ? parseBondbotVersionFile(webText) : null;
    const latestApiVersion = contractsText ? parseBondbotVersionFile(contractsText) : null;

    const newer = isBondbotVersionNewer({
      currentUiVersion: currentUiVersion ?? latestUiVersion ?? "0.0.0",
      currentApiVersion: currentApiVersion ?? latestApiVersion ?? "0.0.0",
      latestUiVersion: currentUiVersion !== null ? latestUiVersion : null,
      latestApiVersion: currentApiVersion !== null ? latestApiVersion : null,
    });

    if (!newer) {
      return { started: false, targetVersion: null, reason: "up-to-date" };
    }

    if (job.running || deps.isUpdateLocked()) {
      return { started: false, targetVersion: null, reason: "busy" };
    }

    const targetVersion = latestUiVersion ?? latestApiVersion;
    if (latestUiVersion) {
      const { images } = createImages();
      const runningImage = await images.running();
      if (runningImage) {
        const expectedSuffix = `-v${latestUiVersion}`;
        const legacySuffix = `-v${latestUiVersion.replace(/[^0-9A-Za-z]/g, "")}`;
        const [alreadyTagged, runningRevision] = await Promise.all([
          images.tagged(`${PUBLISHED_IMAGE}:v${latestUiVersion}`),
          images.revision(runningImage),
        ]);
        if (
          (alreadyTagged && runningImage === alreadyTagged) ||
          (runningRevision !== null &&
            (runningRevision.endsWith(expectedSuffix) ||
              (!runningRevision.includes(".") && runningRevision.endsWith(legacySuffix))))
        ) {
          return { started: false, targetVersion: null, reason: "up-to-date" };
        }
      }
    }
    const mostRecentAttempt = latestUiVersion !== null ? job.targetUiVersion : job.targetApiVersion;
    if (job.phase === "succeeded" && mostRecentAttempt === targetVersion) {
      return { started: false, targetVersion: null, reason: "up-to-date" };
    }
    if (job.phase === "failed" && mostRecentAttempt === targetVersion) {
      return { started: false, targetVersion, reason: "previous-attempt-failed" };
    }
    deps.logger?.info("detected newer BondBot release on GitHub; starting background update", {
      "bondbot.target_version": targetVersion,
    });
    if (!(await startBondbotJob(targetVersion))) {
      return { started: false, targetVersion: null, reason: "busy" };
    }
    return { started: true, targetVersion, reason: "update-available" };
  }

  async function runBondbotApply(durationReady: Promise<void>) {
    try {
      await deps.withRunLock(async () => {
        await durationReady;
        const sourceDir = path.join(deps.config.deployDir, SOURCE_DIR_NAME);
        const beforeVersions = await readCheckoutVersions(sourceDir);
        const expectedVersion = job.targetUiVersion;
        if (expectedVersion && !STABLE_VERSION.test(expectedVersion)) {
          throw new UpdateFailure("Expected a stable BondBot release version.", "");
        }

        const envText = await deps.readEnvFile();
        const tagState = readTagState(envText);
        const imageRepo = readEnvAssignment(envText, "RAKAZO_IMAGE") ?? deps.config.image;
        const imageRef = `${imageRepo}:${tagState.currentTag}`;
        const backupRef = `${imageRepo}:pre-bondbot-update`;

        const { composeEnv, composeArgs, images } = createImages();
        const runningImage = await images.running();
        const runningRevision = runningImage ? await images.revision(runningImage) : null;

        if (expectedVersion && runningImage) {
          const expectedSuffix = `-v${expectedVersion}`;
          const legacySuffix = `-v${expectedVersion.replace(/[^0-9A-Za-z]/g, "")}`;
          const alreadyTagged = await images.tagged(`${PUBLISHED_IMAGE}:v${expectedVersion}`);
          if (
            (alreadyTagged && runningImage === alreadyTagged) ||
            (runningRevision !== null &&
              (runningRevision.endsWith(expectedSuffix) ||
                (!runningRevision.includes(".") && runningRevision.endsWith(legacySuffix))))
          ) {
            job = {
              ...job,
              running: false,
              phase: "succeeded",
              progress: 100,
              targetUiVersion: expectedVersion,
              message: `BondBot v${expectedVersion} is already installed.`,
              finishedAt: new Date().toISOString(),
            };
            return;
          }
        }

        // Preserve the running image tag for manual rollback if build succeeds and something breaks later.
        const backup = await bestEffort(
          "tag previous BondBot image",
          deps.run("docker", ["tag", runningImage ?? imageRef, backupRef], {
            cwd: deps.config.deployDir,
            timeoutMs: 30_000,
          }),
        );

        async function restoreImageTag() {
          if (!backup?.ok) return;
          await bestEffort(
            "restore previous BondBot image tag",
            deps.run("docker", ["tag", backupRef, imageRef], {
              cwd: deps.config.deployDir,
              timeoutMs: 30_000,
            }),
          );
        }

        const docker = (args: string[], timeoutMs = 30_000) =>
          deps.run("docker", args, { cwd: deps.config.deployDir, timeoutMs });
        const published = expectedVersion
          ? await pullRelease(expectedVersion, docker, images).catch(async (error: unknown) => {
              if (imageRef === `${PUBLISHED_IMAGE}:v${expectedVersion}`) await restoreImageTag();
              throw error;
            })
          : null;
        if (!published && tagState.currentTag !== "local") {
          throw new UpdateFailure("A source fallback requires a local application image tag.", "");
        }
        const target =
          published ?? (await syncSourceCheckout(sourceDir, expectedVersion, beforeVersions));
        const { sha, uiVersion: targetUiVersion, apiVersion: targetApiVersion } = target;
        const shortSha = sha.slice(0, 10);
        const downgrade = published && describeDowngrade(beforeVersions, target);
        if (downgrade) {
          if (published && published.ref === imageRef) await restoreImageTag();
          throw new UpdateFailure(downgrade, "");
        }
        job = { ...job, targetCommit: shortSha, targetUiVersion, targetApiVersion };
        const versionSuffix = `-v${targetUiVersion.replace(/[^0-9A-Za-z]/g, "")}`;
        const gitShaArg = `${sha}${versionSuffix}`;
        if (
          published
            ? runningImage === published.id
            : runningRevision === gitShaArg ||
              runningRevision === sha ||
              runningRevision === `${shortSha}${versionSuffix}` ||
              runningRevision === shortSha
        ) {
          job = {
            ...job,
            running: false,
            phase: "succeeded",
            progress: 100,
            message: `BondBot v${targetUiVersion} is already installed.`,
            finishedAt: new Date().toISOString(),
          };
          return;
        }

        if (published) {
          if (published.ref !== imageRef) {
            const tagged = await docker(["tag", published.id, imageRef]);
            if (!tagged.ok)
              throw new UpdateFailure("Could not tag the published BondBot image.", tagged.output);
          }
        } else {
          job = {
            ...job,
            phase: "building",
            progress: 20,
            detail: null,
            downloadedBytes: undefined,
            bytesPerSecond: undefined,
            message: `Building BondBot v${targetUiVersion}...`,
          };
          const build = await deps.run(
            "docker",
            [
              "build",
              "--progress=plain",
              "-f",
              "infra/compose/Dockerfile",
              "--build-arg",
              `GIT_SHA=${gitShaArg}`,
              "-t",
              imageRef,
              ".",
            ],
            {
              cwd: sourceDir,
              timeoutMs: BUILD_TIMEOUT_MS,
              onOutput: buildProgressReader(liveProgress(20, 88)),
            },
          );
          if (!build.ok) throw new UpdateFailure("Docker build failed.", build.output);
        }
        const selectedImage = await images.tagged(imageRef);
        if (
          !selectedImage ||
          (published
            ? selectedImage !== published.id
            : (await images.revision(selectedImage)) !== gitShaArg)
        ) {
          await restoreImageTag();
          throw new UpdateFailure("Could not verify the selected BondBot image.", "");
        }
        job = {
          ...job,
          phase: "migrating",
          progress: 90,
          detail: null,
          bytesPerSecond: undefined,
          message: "Running database migrations...",
        };

        const migrateArgs = [
          ...composeArgs,
          "run",
          "--rm",
          "--no-deps",
          "--pull",
          "never",
          "migrate",
        ];
        const migrateResult = await deps.run("docker", migrateArgs, {
          cwd: deps.config.deployDir,
          timeoutMs: MIGRATE_TIMEOUT_MS,
          env: composeEnv,
        });
        if (!migrateResult.ok) {
          // Nothing was restarted, so the tag goes back to the image still running. A restart then
          // keeps the working build, and the next attempt backs that build up, not the failed one.
          await restoreImageTag();
          throw new UpdateFailure("Database migration failed.", migrateResult.output);
        }

        // The restart waits for data-init, which walks the whole data volume and can take minutes on
        // a cold disk. Walking it first, while the old services still serve, keeps that wait short.
        // A failure here is only logged: the restart runs data-init again and reports it.
        await bestEffort(
          "prepare the data volume before restarting",
          deps.run(
            "docker",
            [...composeArgs, "run", "--rm", "--no-deps", "--pull", "never", "data-init"],
            { cwd: deps.config.deployDir, timeoutMs: RECREATE_TIMEOUT_MS, env: composeEnv },
          ),
        );

        job = {
          ...job,
          phase: "restarting",
          progress: 94,
          message: "Restarting BondBot services...",
        };

        const upInvocation = composeUpArgv(
          {
            ...deps.composeTarget,
            services: appServicesToRecreate(deps.config.updateServices),
          },
          { build: false, waitTimeoutSeconds: RECREATE_WAIT_SECONDS },
        );
        const upArgs = [
          upInvocation.args[0]!,
          "--project-directory",
          deps.config.deployDir,
          ...upInvocation.args.slice(1),
        ];
        const upResult = await deps.run(upInvocation.command, upArgs, {
          cwd: deps.config.deployDir,
          timeoutMs: RECREATE_TIMEOUT_MS,
          env: composeEnv,
        });
        if (!upResult.ok) {
          throw new UpdateFailure("Service recreate failed.", upResult.output);
        }
        const appServices = appServicesToRecreate(deps.config.updateServices).filter(
          (service) =>
            service === "supervisor" ||
            RECREATED_SERVICES.some((appService) => appService === service),
        );
        if ((await images.running(appServices)) !== selectedImage) {
          throw new UpdateFailure(
            "Running BondBot services did not switch to the selected image.",
            upResult.output,
          );
        }

        // Saved before the job reports finished, so nothing is still writing after that.
        const durationSeconds = Math.max(
          1,
          Math.round((Date.now() - Date.parse(job.startedAt!)) / 1000),
        );
        await bestEffort(
          "remember how long the BondBot update took",
          writeFile(lastRunPath, JSON.stringify({ durationSeconds })),
        );
        job = {
          ...job,
          running: false,
          phase: "succeeded",
          progress: 100,
          message: `Updated to BondBot v${targetUiVersion}.`,
          finishedAt: new Date().toISOString(),
          logTail: outputTail(upResult.output),
        };
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const logTail = error instanceof UpdateFailure ? error.logTail : null;
      deps.logger?.error("bondbot self-update failed", { error: message });
      job = {
        ...job,
        running: false,
        phase: "failed",
        message: "Update failed.",
        error: message,
        logTail,
        finishedAt: new Date().toISOString(),
      };
    }
  }

  async function pullRelease(
    version: string,
    docker: (args: string[], timeoutMs?: number) => ReturnType<UpdaterCommandRunner>,
    images: ReturnType<typeof bondbotImages>,
  ) {
    const ref = `${PUBLISHED_IMAGE}:v${version}`;
    job = { ...job, phase: "downloading", message: `Pulling BondBot v${version} from GHCR...` };
    const pull = await docker(["pull", ref], 600_000);
    if (!pull.ok) {
      if (pull.exitCode === 1 && MANIFEST_MISSING.test(pull.output)) return null;
      throw new UpdateFailure("Could not pull the published BondBot image.", pull.output);
    }
    const releaseRef = `refs/tags/v${version}`;
    const mainRef = `refs/heads/${BONDBOT_GITHUB_BRANCH}`;
    const remote = await deps.run(
      "git",
      ["ls-remote", BONDBOT_GIT_URL, releaseRef, `${releaseRef}^{}`, mainRef],
      {
        cwd: deps.config.deployDir,
        timeoutMs: GITHUB_CHECK_TIMEOUT_MS,
      },
    );
    const refs = new Map(
      remote.stdout
        .trim()
        .split("\n")
        .map((line) => {
          const [sha, name] = line.split("\t");
          return [name, sha];
        }),
    );
    const tagSha = refs.get(`${releaseRef}^{}`) ?? refs.get(releaseRef);
    const mainSha = refs.get(mainRef);
    const id = await images.tagged(ref);
    const revision = id ? await images.revision(id) : null;
    // Prefer the exact release tag when present; fall back to main HEAD when the image was
    // published on a main push before the separate desktop workflow created the Git tag.
    const expectedSha = tagSha ?? mainSha;
    let verifiedSha =
      remote.ok && expectedSha && FULL_SHA.test(expectedSha) && revision === expectedSha
        ? expectedSha
        : null;
    if (!verifiedSha && !tagSha && remote.ok && revision && FULL_SHA.test(revision)) {
      const sourceDir = path.join(deps.config.deployDir, SOURCE_DIR_NAME);
      let hasCheckout = false;
      try {
        await access(path.join(sourceDir, ".git"));
        hasCheckout = true;
      } catch {
        hasCheckout = false;
      }
      if (hasCheckout) {
        const git = (args: string[]) =>
          deps.run(
            "git",
            ["-c", `safe.directory=${sourceDir}`, "-c", "core.hooksPath=/dev/null", ...args],
            { cwd: sourceDir, timeoutMs: GITHUB_CHECK_TIMEOUT_MS },
          );
        const fetched = await git(["fetch", BONDBOT_GIT_URL, mainRef]);
        if (fetched.ok) {
          const [ancestor, versionShow] = await Promise.all([
            git(["merge-base", "--is-ancestor", revision, "FETCH_HEAD"]),
            git(["show", `${revision}:apps/web/src/lib/bondbot-version.ts`]),
          ]);
          const shownVersion = versionShow.ok ? parseBondbotVersionFile(versionShow.stdout) : null;
          if (ancestor.ok && shownVersion === version) {
            verifiedSha = revision;
          }
        }
      }
    }
    if (!verifiedSha || !id) {
      throw new UpdateFailure(
        "Published BondBot image does not match the Git release tag.",
        remote.output,
      );
    }
    return { id, ref, sha: verifiedSha, uiVersion: version, apiVersion: null };
  }

  async function syncSourceCheckout(
    sourceDir: string,
    expectedVersion: string | null,
    before: Awaited<ReturnType<typeof readCheckoutVersions>>,
  ) {
    job = { ...job, phase: "downloading", message: "Fetching BondBot main from GitHub..." };
    try {
      await access(path.join(sourceDir, ".git"));
    } catch {
      throw new UpdateFailure("Source fallback requires a BondBot Git checkout in src.", "");
    }
    const git = (
      args: string[],
      timeoutMs = 30_000,
      onOutput?: ReturnType<typeof gitProgressReader>,
    ) =>
      deps.run(
        "git",
        ["-c", `safe.directory=${sourceDir}`, "-c", "core.hooksPath=/dev/null", ...args],
        {
          cwd: sourceDir,
          timeoutMs,
          onOutput,
        },
      );
    const status = await git(["status", "--porcelain"]);
    if (!status.ok || status.stdout.trim()) {
      throw new UpdateFailure(
        "Source fallback requires a clean BondBot checkout in src.",
        status.output,
      );
    }
    const fetched = await git(
      ["fetch", "--progress", BONDBOT_GIT_URL, `refs/heads/${BONDBOT_GITHUB_BRANCH}`],
      CLONE_TIMEOUT_MS,
      gitProgressReader(liveProgress(8, 20)),
    );
    if (!fetched.ok) throw new UpdateFailure("Could not fetch BondBot main.", fetched.output);
    const [rev, web, api, ancestor] = await Promise.all([
      git(["rev-parse", "--verify", "FETCH_HEAD"]),
      git(["show", "FETCH_HEAD:apps/web/src/lib/bondbot-version.ts"]),
      git(["show", "FETCH_HEAD:packages/contracts/src/bondbot-version.ts"]),
      git(["merge-base", "--is-ancestor", "HEAD", "FETCH_HEAD"]),
    ]);
    const sha = rev.stdout.trim();
    const uiVersion = web.ok ? parseBondbotVersionFile(web.stdout) : null;
    const apiVersion = api.ok ? parseBondbotVersionFile(api.stdout) : null;
    if (!rev.ok || !sha || !uiVersion || !apiVersion) {
      throw new UpdateFailure("Could not identify the BondBot source revision and versions.", "");
    }
    const downgrade = describeDowngrade(before, { uiVersion, apiVersion });
    if (downgrade) throw new UpdateFailure(downgrade, "");
    if (expectedVersion && uiVersion !== expectedVersion && apiVersion !== expectedVersion) {
      throw new UpdateFailure(
        `BondBot main does not contain v${expectedVersion}. Check for updates again.`,
        "",
      );
    }
    if (!ancestor.ok)
      throw new UpdateFailure("BondBot src cannot be fast-forwarded to main.", ancestor.output);
    const merge = await git(["merge", "--ff-only", sha]);
    if (!merge.ok) throw new UpdateFailure("Could not fast-forward BondBot src.", merge.output);
    const [head, after] = await Promise.all([
      git(["rev-parse", "--verify", "HEAD"]),
      git(["status", "--porcelain"]),
    ]);
    if (!head.ok || head.stdout.trim() !== sha || !after.ok || after.stdout.trim()) {
      throw new UpdateFailure("BondBot src changed while preparing the build.", head.output);
    }
    return { sha, uiVersion, apiVersion };
  }

  async function readCheckoutVersions(sourceDir: string): Promise<{
    uiVersion: string | null;
    apiVersion: string | null;
  }> {
    const [webSrc, apiSrc] = await Promise.all([
      readOptionalText(path.join(sourceDir, "apps/web/src/lib/bondbot-version.ts")),
      readOptionalText(path.join(sourceDir, "packages/contracts/src/bondbot-version.ts")),
    ]);
    return {
      uiVersion: webSrc ? parseBondbotVersionFile(webSrc) : null,
      apiVersion: apiSrc ? parseBondbotVersionFile(apiSrc) : null,
    };
  }

  async function probeRunningApiVersion(
    fetchImpl: typeof fetch,
    healthUrl: string,
  ): Promise<string | null> {
    const healthRes = await bestEffort(
      "probe running api version",
      fetchImpl(healthUrl, { cache: "no-store", signal: AbortSignal.timeout(5_000) }),
    );
    if (!healthRes?.ok) return null;
    const healthBody =
      (await bestEffort(
        "parse api health json",
        healthRes.json() as Promise<{ version?: unknown }>,
      )) ?? null;
    if (typeof healthBody?.version !== "string") return null;
    return parseBondbotVersionFile(`BONDBOT_API_VERSION = "${healthBody.version}"`) ?? null;
  }

  return {
    checkAndApplyBondbotUpdate,
    waitForActiveRun: async () => {
      await activeApply;
    },
  };
}

function describeDowngrade(
  before: { uiVersion: string | null; apiVersion: string | null },
  target: { uiVersion: string | null; apiVersion: string | null },
): string | null {
  if (
    before.uiVersion &&
    target.uiVersion &&
    compareBondbotSemver(target.uiVersion, before.uiVersion) < 0
  ) {
    return `Refusing to downgrade BondBot UI from v${before.uiVersion} to v${target.uiVersion}.`;
  }
  if (
    before.apiVersion &&
    target.apiVersion &&
    compareBondbotSemver(target.apiVersion, before.apiVersion) < 0
  ) {
    return `Refusing to downgrade BondBot API from v${before.apiVersion} to v${target.apiVersion}.`;
  }
  return null;
}

class UpdateFailure extends Error {
  readonly logTail: string | null;
  constructor(message: string, output: string) {
    super(message);
    this.name = "UpdateFailure";
    this.logTail = outputTail(output);
  }
}

/** The end of a command's output, short enough for the job's logTail (4,000 at most). */
function outputTail(output: string): string | null {
  const trimmed = output.trim();
  return trimmed.length > 3500 ? trimmed.slice(-3500) : trimmed || null;
}

async function readOptionalText(target: string): Promise<string | null> {
  try {
    return await readFile(target, "utf8");
  } catch {
    return null;
  }
}
