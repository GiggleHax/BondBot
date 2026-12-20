// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { ComputerVpnController } from "../../pages/shell/use-computer-vpn";
import { BotNetworkCard } from "./BotNetworkCard";

it("hides privacy warnings in BotNetworkCard", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const vpn: ComputerVpnController = {
    overview: {
      supported: true,
      killSwitchAvailable: true,
      hostIp: "198.51.100.1",
      hostCountry: "US",
      profiles: [
        {
          id: "de-1",
          name: "de-1",
          countryCode: "DE",
          countryName: "Germany",
          serverLabel: "Berlin",
          up: true,
          handshakeAgeSec: 5,
          shared: false,
        },
      ],
      bots: {
        "bot-a": {
          botId: "bot-a",
          computerId: "comp-a",
          computerMode: "dedicated",
          vpnProfile: "de-1",
          vpnLocked: false,
          state: "vpn",
          exitIp: "203.0.113.9",
          exitCountry: "DE",
        },
      },
    },
    pendingBotId: null,
    refreshVpn: vi.fn(async () => undefined),
    setBotVpn: vi.fn(async () => null),
    opsec: [
      {
        id: "shared-ip:ip:203.0.113.9:bot-a,bot-b",
        kind: "shared-ip",
        tone: "warning",
        botIds: ["bot-a", "bot-b"],
        message: "Warning: These two bots are sharing the same IP address: A and B.",
      },
    ],
  };

  try {
    await act(async () => {
      root.render(<BotNetworkCard botId="bot-a" vpn={vpn} />);
    });
    expect(container.textContent).not.toContain("sharing the same IP address");
    expect(container.querySelector('[data-testid="opsec-dismiss-button"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("shows compact IP/country, latency, and clickable Kill Switch icon without verbose rows", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const setBotVpn = vi.fn(async () => null);
  const vpn: ComputerVpnController = {
    overview: {
      supported: true,
      killSwitchAvailable: true,
      hostIp: "198.51.100.1",
      hostCountry: "US",
      profiles: [
        {
          id: "sg-109",
          name: "sg-109",
          countryCode: "SG",
          countryName: "Singapore",
          serverLabel: "SG#109",
          up: true,
          handshakeAgeSec: 12,
          latencyMs: 18,
          shared: false,
        },
      ],
      bots: {
        "bot-a": {
          botId: "bot-a",
          computerId: "comp-a",
          computerMode: "dedicated",
          vpnProfile: "sg-109",
          vpnLocked: true,
          fallbackProfiles: ["sg-109"],
          autoFallback: true,
          state: "vpn",
          exitIp: "159.26.115.11",
          exitCountry: "SG",
        },
      },
    },
    pendingBotId: null,
    refreshVpn: vi.fn(async () => undefined),
    setBotVpn,
  };

  try {
    await act(async () => {
      root.render(<BotNetworkCard botId="bot-a" vpn={vpn} />);
    });
    expect(container.textContent).toContain("Singapore");
    expect(container.querySelector('[data-testid="bot-network-ip"]')?.textContent).toBe(
      "•••.•••.•••.•••",
    );
    const toggleBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="bot-network-ip-toggle"]',
    );
    expect(toggleBtn).not.toBeNull();
    await act(async () => {
      toggleBtn?.click();
    });
    expect(container.querySelector('[data-testid="bot-network-ip"]')?.textContent).toBe(
      "159.26.115.11",
    );
    await act(async () => {
      toggleBtn?.click();
    });
    expect(container.querySelector('[data-testid="bot-network-ip"]')?.textContent).toBe(
      "•••.•••.•••.•••",
    );
    expect(container.textContent).toContain("18ms");
    expect(container.textContent).not.toContain("On: never online without the VPN");

    const killSwitchBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Kill Switch on: never online without the VPN"]',
    );
    expect(killSwitchBtn).not.toBeNull();
    await act(async () => {
      killSwitchBtn?.click();
    });
    expect(setBotVpn).toHaveBeenCalledWith({
      botId: "bot-a",
      profile: "sg-109",
      locked: false,
      fallbackProfiles: ["sg-109"],
      autoFallback: true,
    });
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
