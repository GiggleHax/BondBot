import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { createRouterClient } from "@orpc/server";
import { FakeSandboxProvider, LocalAgentHomeStore } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import {
  asSystem,
  createDb,
  createThreadEvents,
  memberComputerScopeKey,
  upsertPendingVpnSwitchPrompt,
} from "@rakazo/db";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";

type Policy = { profile: string | null; locked: boolean };

const BACKFILL = new URL(
  "../../../../packages/db/prisma/migrations/20270330000000_member_computer_vpn/migration.sql",
  import.meta.url,
);
const SUPERVISOR = "http://supervisor.test";
const profile = (id: string, owner: string | null = null) => ({
  id,
  name: id,
  owner,
  countryCode: "JP",
  countryName: "Japan",
  serverLabel: id,
  up: true,
  handshakeAgeSec: 5,
});

// The runtime login applies row-level security as a deployment does; the owner login seeds.
const runtimeUrl = process.env.DATABASE_URL;
const migrationUrl = process.env.DATABASE_MIGRATION_URL;
const enabled =
  process.env.VERIFY_DATABASE && runtimeUrl && migrationUrl && runtimeUrl !== migrationUrl;

describe.skipIf(!enabled)("a private bot's VPN on its members' own computers (PostgreSQL)", () => {
  const suffix = randomBytes(4).toString("hex");
  const organizationId = `member-vpn-org-${suffix}`;
  const spaceId = `member-vpn-space-${suffix}`;
  // Alice owns the Space and made the bot; Bob and Carol are members.
  const alice = `member-vpn-alice-${suffix}`;
  const bob = `member-vpn-bob-${suffix}`;
  const carol = `member-vpn-carol-${suffix}`;
  const botId = `member-vpn-bot-${suffix}`;
  let owner: ReturnType<typeof createDb>;
  let app: ReturnType<typeof createDb>;
  let system: PrismaClient;
  let dataDir: string;

  /** What the host enforces for each computer, as the supervisor was last told. */
  const host = new Map<string, Policy>();
  let hostFails = false;
  const applyToHost = (homeKey: string, policy: Policy) => {
    if (hostFails) throw new Error("VPN manager is down");
    if (policy.profile || policy.locked) host.set(homeKey, policy);
    else host.delete(homeKey);
  };
  const sandbox = Object.assign(new FakeSandboxProvider(), {
    setVpn: async (homeKey: string, policy: Policy) => applyToHost(homeKey, policy),
  });

  const actor = (userId: string): Actor => ({
    spaceId,
    userId,
    email: `${userId}@rakazo.test`,
    isDeploymentOwner: false,
  });
  const jobs = {
    cancel: vi.fn(async () => undefined),
    enqueue: vi.fn(async () => undefined),
    enqueueIn: vi.fn(async () => undefined),
    enqueueManyIn: vi.fn(async () => undefined),
    cancelIn: vi.fn(async () => undefined),
    close: vi.fn(),
  };
  const deps = () =>
    ({
      prisma: app.prisma,
      env: {
        sandboxProvider: "docker",
        sandboxSupervisorUrl: SUPERVISOR,
        sandboxSupervisorToken: "test-token",
      },
      events: createThreadEvents(app.prisma),
      memory: new MarkdownMemoryStore(app.prisma),
      jobs,
      sandbox,
      home: new LocalAgentHomeStore(dataDir),
      dataDir,
      artifacts: { put: vi.fn(), remove: vi.fn(async () => undefined) },
      memoryProviders: { resolve: vi.fn(async () => null) },
    }) as unknown as RouterDeps;
  const as = (userId: string) =>
    createRouterClient(createRouter(deps()), { context: { actor: actor(userId) } });
  const computerOf = (userId: string) =>
    system.computer.findUnique({ where: { scopeKey: memberComputerScopeKey(botId, userId) } });
  const hostPolicyOf = async (userId: string) => {
    const computer = await computerOf(userId);
    return computer ? host.get(computer.homeKey) : undefined;
  };
  const setVpn = (vpn: Policy) => as(alice).computer.setVpn({ botId, ...vpn });

  beforeAll(async () => {
    owner = createDb(migrationUrl!);
    app = createDb(runtimeUrl!, { poolMax: 4 });
    system = asSystem(owner.prisma);
    dataDir = await mkdtemp(join(process.cwd(), ".member-vpn-test-"));
    const createdAt = new Date();
    await system.organization.create({
      data: { id: organizationId, name: "Team", slug: organizationId, createdAt },
    });
    await system.space.create({ data: { id: spaceId, organizationId, name: "Team" } });
    for (const [userId, role] of [
      [alice, "owner"],
      [bob, "member"],
      [carol, "member"],
    ] as const) {
      await system.user.create({
        data: { id: userId, name: userId, email: `${userId}@rakazo.test`, emailVerified: true },
      });
      await system.member.create({
        data: { id: `${userId}-member`, organizationId, userId, role, createdAt },
      });
      await system.spaceMember.create({
        data: { id: `${userId}-space`, spaceId, organizationId, userId, role, createdAt },
      });
    }
  });

  beforeEach(async () => {
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const path = String(url).replace(SUPERVISOR, "");
      if (path === "/vpn/status")
        return Response.json({
          supported: true,
          killSwitchAvailable: true,
          hostIp: "198.51.100.1",
          hostCountry: "US",
          profiles: [profile("wg-jp"), profile("wg-sg"), profile("wg-own", spaceId)],
          bridges: {},
        });
      const home = /^\/vpn\/homes\/([^/]+)(\/rotate)?$/.exec(path);
      if (!home) return Response.json({ error: "unknown route" }, { status: 404 });
      const homeKey = decodeURIComponent(home[1]!);
      const rotate = Boolean(home[2]);
      const policy = rotate
        ? { profile: "wg-sg", locked: host.get(homeKey)?.locked ?? false }
        : (JSON.parse(String(init?.body)) as Policy);
      try {
        applyToHost(homeKey, policy);
      } catch (error) {
        return Response.json({ error: String(error) }, { status: 502 });
      }
      const bridge = { ...policy, running: false, state: "stopped", exitIp: null };
      return Response.json(
        rotate ? { ...profile("wg-sg"), profile: "wg-sg", profileName: "wg-sg", previousProfile: "wg-jp", bridge } : bridge,
      );
    });
    hostFails = false;
    host.clear();
    await system.bot.deleteMany({ where: { spaceId } });
    await system.computer.deleteMany({ where: { spaceId } });
    const computer = await system.computer.create({
      data: {
        spaceId,
        userId: alice,
        scope: "dedicated",
        scopeKey: `dedicated:${botId}`,
        homeKey: botId,
        kind: "fake",
      },
    });
    await system.bot.create({
      data: {
        id: botId,
        spaceId,
        userId: alice,
        name: "Scout",
        color: "#000",
        conversationMode: "private",
        computerId: computer.id,
      },
    });
    await system.thread.create({ data: { spaceId, botId, userId: alice } });
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    if (!owner) return;
    await system.space.deleteMany({ where: { id: spaceId } });
    await system.user.deleteMany({ where: { id: { in: [alice, bob, carol] } } });
    await system.organization.deleteMany({ where: { id: organizationId } });
    await owner.prisma.$disconnect();
    await owner.pool.end();
    await app.prisma.$disconnect();
    await app.pool.end();
    if (dataDir) await rm(dataDir, { recursive: true, force: true });
  });

  it("is on a member's computer before its machine first starts", async () => {
    await setVpn({ profile: "wg-jp", locked: true });
    let atStart: Policy | undefined;
    const provision = vi.spyOn(sandbox, "provision");
    const start = provision.getMockImplementation() ?? FakeSandboxProvider.prototype.provision;
    provision.mockImplementation((request, context) => {
      atStart = host.get(request.botId);
      return start.call(sandbox, request, context);
    });
    await as(bob).computer.boot({ botId });
    provision.mockRestore();
    expect(atStart).toEqual({ profile: "wg-jp", locked: true });
    expect(await computerOf(bob)).toMatchObject({ vpnProfile: "wg-jp", vpnLocked: true });
  });

  it("never starts a locked computer the host could not be told about", async () => {
    await setVpn({ profile: "wg-jp", locked: true });
    const provision = vi.spyOn(sandbox, "provision");
    hostFails = true;
    await as(bob)
      .computer.boot({ botId })
      .catch(() => undefined);
    expect(provision).not.toHaveBeenCalled();
    provision.mockRestore();
    expect((await computerOf(bob))?.state).not.toBe("running");
  });

  it("changes on every member's computer when the bot's changes, and each sees their own", async () => {
    await as(bob).computer.boot({ botId });
    await as(carol).computer.boot({ botId });
    const status = await setVpn({ profile: "wg-jp", locked: true });
    expect(status).toMatchObject({ vpnProfile: "wg-jp", vpnLocked: true });
    for (const userId of [bob, carol]) {
      expect(await hostPolicyOf(userId)).toEqual({ profile: "wg-jp", locked: true });
      expect((await as(userId).computer.vpnState()).bots[botId]).toMatchObject({
        computerId: (await computerOf(userId))!.id,
        computerMode: "dedicated",
        vpnProfile: "wg-jp",
        vpnLocked: true,
      });
    }
    await as(alice).computer.rotateVpn({ botId, reason: "manual" });
    expect(await hostPolicyOf(bob)).toEqual({ profile: "wg-sg", locked: true });
    expect(await computerOf(carol)).toMatchObject({ vpnProfile: "wg-sg" });

    await setVpn({ profile: "wg-sg", locked: false });
    await setVpn({ profile: null, locked: false });
    expect(await hostPolicyOf(bob)).toBeUndefined();
    expect(await computerOf(bob)).toMatchObject({ vpnProfile: null, vpnLocked: false });
  });

  it("asks only a computer's own member about switching its VPN", async () => {
    await setVpn({ profile: "wg-jp", locked: true });
    await as(bob).computer.boot({ botId });
    const bobs = (await computerOf(bob))!;
    const { promptId } = await upsertPendingVpnSwitchPrompt(system, {
      spaceId,
      computerId: bobs.id,
      botId,
      failedProfile: "wg-jp",
      suggestedProfile: "wg-sg",
      failureReason: "unreachable",
    });
    const asked = async (userId: string) =>
      ((await as(userId).computer.vpnState()).pendingPrompts ?? []).map((prompt) => prompt.id);
    expect(await asked(carol)).toEqual([]);
    expect(await asked(bob)).toEqual([promptId]);
    await as(carol).computer.resolveVpnSwitchPrompt({ promptId, action: "switch" });
    expect(await hostPolicyOf(bob)).toEqual({ profile: "wg-jp", locked: true });
    await as(bob).computer.resolveVpnSwitchPrompt({ promptId, action: "switch" });
    expect(await hostPolicyOf(bob)).toEqual({ profile: "wg-sg", locked: true });
  });

  it("keeps a VPN file that only a member's computer still uses", async () => {
    await as(bob).computer.boot({ botId });
    await system.computer.update({
      where: { id: (await computerOf(bob))!.id },
      data: { vpnProfile: "wg-own" },
    });
    await expect(as(alice).computer.removeVpnProfile({ id: "wg-own" })).rejects.toThrow(
      "Scout still uses this VPN",
    );
  });

  it("is cleared on the host when a member's computer is deleted", async () => {
    await setVpn({ profile: "wg-jp", locked: true });
    await as(bob).computer.boot({ botId });
    const { homeKey } = (await computerOf(bob))!;
    expect(host.has(homeKey)).toBe(true);
    await as(alice).bots.update({ botId, conversationMode: "shared" });
    expect(await computerOf(bob)).toBeNull();
    expect(host.has(homeKey)).toBe(false);
  });

  it("is copied to the computers members already had", async () => {
    await as(bob).computer.boot({ botId });
    await system.computer.update({
      where: { homeKey: botId },
      data: { vpnProfile: "wg-jp", vpnLocked: true, vpnFallbackProfiles: ["wg-sg"] },
    });
    expect(await computerOf(bob)).toMatchObject({ vpnProfile: null, vpnLocked: false });
    await owner.pool.query(await readFile(BACKFILL, "utf8"));
    expect(await computerOf(bob)).toMatchObject({
      vpnProfile: "wg-jp",
      vpnLocked: true,
      vpnFallbackProfiles: ["wg-sg"],
    });
  });
});
