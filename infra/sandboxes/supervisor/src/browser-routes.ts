import type { Context, Hono } from "hono";
import { computerControlEndpoint, controlBrowser } from "./computer-control.js";
import { runContainerCommand } from "./exec.js";
import { pageBrowserRequestSchema, pageBrowserTimeoutMs } from "./page-browser-schema.js";
import { logRequestFailure } from "./request-failures.js";
import { managedScreen } from "./screens.js";
import { pageBrowserNotReady, refusedCommand } from "./supervisor-logic.js";

function identityHeaders(c: Context) {
  return {
    botId: c.req.header("x-rakazo-bot-id"),
    spaceId: c.req.header("x-rakazo-space-id"),
    screenId: c.req.header("x-rakazo-screen-id"),
    screenLeaseId: c.req.header("x-rakazo-screen-lease-id"),
  };
}

export function registerBrowserRoutes(app: Hono): void {
  app.post("/computers/:id/browser", async (c) => {
    const headers = identityHeaders(c);
    // Read eagerly so the Node HTTP adapter observes disconnects during screen setup too.
    const signal = c.req.raw.signal;
    signal.throwIfAborted();
    const parsed = pageBrowserRequestSchema.safeParse(await c.req.json());
    // Refused here, before anything reaches the computer: the caller learns by this code alone that
    // nothing ran, and may keep a one-time code for another try.
    if (!parsed.success) {
      return c.json(
        { ok: false, code: "invalid_browser_request", error: "Invalid page browser request" },
        400,
      );
    }
    const body = parsed.data;
    const carriesSavedLogin =
      body.command === "hydrate_session" ||
      (body.command === "act" && body.actions.some((step) => "origin" in step && step.origin));
    const screen = (reuseRecent: boolean) =>
      managedScreen(
        c.req.param("id"),
        headers.botId,
        headers.spaceId,
        headers.screenId,
        headers.screenLeaseId,
        true,
        reuseRecent,
      );
    const runHelper = async (target: Awaited<ReturnType<typeof screen>>) => {
      // Fast path: route through persistent in-container CDP daemon on control.py when advertised.
      // The daemon does not know hydrate_session, which also needs the supervisor-owned profile. A
      // script may run past the daemon's deadline, so it gets its own process too.
      const endpoint =
        body.command !== "hydrate_session" &&
        body.command !== "run" &&
        target.info.Config.Labels?.["rakazo.control.browserDaemon"] === "1"
          ? computerControlEndpoint(target.info)
          : undefined;
      if (endpoint) {
        const daemonResult = await controlBrowser(endpoint, {
          command: body.command,
          payload: body as Record<string, unknown>,
          display: target.layout.display,
          cdpPort: target.layout.debugPort,
          uploadMaxBytes: process.env.RAKAZO_BROWSER_UPLOAD_MAX_BYTES,
          signal,
        });
        if (daemonResult !== null) {
          return {
            code: daemonResult.code,
            stdout: JSON.stringify(daemonResult.result),
            stderr: "",
          };
        }
      }
      return runContainerCommand(
        target.container,
        // Arguments go over stdin: origin-bound fills carry saved logins and cards, and argv is
        // readable by any process in the computer, including the bot's own shell. Other commands
        // also keep the argv copy so a computer still on an older image keeps working until it is
        // replaced.
        [
          "/usr/local/bin/rakazo-page-browser",
          body.command,
          ...(carriesSavedLogin ? [] : [JSON.stringify(body)]),
        ],
        {
          env: [
            `DISPLAY=${target.layout.display}`,
            `RAKAZO_CDP_PORT=${target.layout.debugPort}`,
            ...(body.command === "hydrate_session" && target.browserProfile
              ? [`RAKAZO_BROWSER_PROFILE=${target.browserProfile}`]
              : []),
            "HOME=/home/rakazo",
            "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
            "RAKAZO_BROWSER_WATCH_STDIN=1",
            "RAKAZO_BROWSER_ARGS_STDIN=1",
            ...(process.env.RAKAZO_BROWSER_UPLOAD_MAX_BYTES !== undefined
              ? [`RAKAZO_BROWSER_UPLOAD_MAX_BYTES=${process.env.RAKAZO_BROWSER_UPLOAD_MAX_BYTES}`]
              : []),
          ],
          timeoutMs: pageBrowserTimeoutMs(body),
          signal,
          stdin: `${JSON.stringify(body)}\n`,
        },
      );
    };
    try {
      const reusable = await screen(true);
      let result = await runHelper(reusable);
      // A reused screen skipped setup, so a browser that has since exited gets it before one retry. A
      // purchase check presses nothing and never starts the browser again: no browser has nothing to buy.
      if (reusable.reused && body.command !== "purchase_check" && pageBrowserNotReady(result))
        result = await runHelper(await screen(false));
      // Exit 2 is the page browser refusing the command before touching the page (an older
      // computer image does not know it). Pass its reply on, as LinuxDesktop does, so a caller
      // can tell "cannot check" from a check that failed.
      if (result.code === 2 && Buffer.byteLength(result.stdout) <= 512 * 1024) {
        const refused = refusedCommand(result.stdout);
        if (refused) return c.json(refused);
      }
      // A nonzero exit or malformed output cannot establish which mutations ran.
      if (result.code !== 0 || Buffer.byteLength(result.stdout) > 512 * 1024) {
        throw new Error(
          /command timed out/.test(result.stderr)
            ? `Page browser timed out; the page may be busy or blocked by a dialog. ${
                body.command === "act"
                  ? "Inspect the screen before continuing."
                  : "Retry once before using other tools."
              }`
            : "Page browser unavailable or interrupted",
        );
      }
      return c.json(JSON.parse(result.stdout));
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      logRequestFailure(error);
      return c.json({
        ok: false,
        fallback: "computer_act",
        uncertain: body.command === "act" || body.command === "run",
        error:
          detail && detail !== "Page browser unavailable or interrupted"
            ? detail
            : "Page browser unavailable or interrupted. Inspect the screen before continuing.",
      });
    }
  });
}
