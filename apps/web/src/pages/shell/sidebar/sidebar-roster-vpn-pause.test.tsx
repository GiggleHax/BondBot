// @vitest-environment jsdom

import type { Bot, ComputerVpnOverview, Space } from "@rakazo/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMenuState } from "../chat/chat-context-menu";
import type { ComputerVpnController } from "../use-computer-vpn";
import { SidebarRoster } from "./sidebar-roster";
import { sidebarGroupsForSpaces } from "./space-sidebar";

vi.mock("@rakazo/ui-web", () => ({
  BotAvatar: ({ identity }: { identity: string }) => <span data-avatar={identity} />,
  GroupAvatar: () => <span data-group-avatar="true" />,
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  Collapsible: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CollapsibleContent: ({ children, className }: { children: ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ),
  CollapsibleTrigger: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  ContextMenu: ({ children }: { children: ReactNode }) => <>{children}</>,
  ContextMenuContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  ContextMenuItem: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  ContextMenuTrigger: ({
    children,
    render: _render,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & { render?: ReactNode }) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  TooltipTrigger: ({ render }: { render: ReactNode }) => <>{render}</>,
}));

vi.mock("../chat/chat-context-menu", () => ({
  ChatMenu: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock("../computer-vpn-control", () => ({
  ComputerVpnPopover: ({ trigger }: { trigger: ReactNode }) => <>{trigger}</>,
  ComputerVpnFlagChip: () => <span data-testid="mock-vpn-flag" />,
}));

vi.mock("./stop-all-button", () => ({
  StopAllButton: () => null,
}));

function makeBot(id: string, name: string): Bot {
  return {
    id,
    spaceId: "space-1",
    name,
    color: "blue",
    pinned: false,
    sectionId: null,
    unread: false,
    unreadCount: 0,
    status: "idle",
    modelProvider: "anthropic",
    modelId: "claude-sonnet-4-5",
    notifyOnFinish: true,
    archivedAt: null,
  } as unknown as Bot;
}

describe("SidebarRoster VPN badge & Pause button layout", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      media: "",
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("hides VPN icons on non-VPN bots and shifts Pause left of the VPN icon when present", () => {
    const bots = [makeBot("b-vpn", "VpnBot"), makeBot("b-direct", "DirectBot")];
    const spaces: Space[] = [
      { id: "space-1", name: "Main", bots, groups: [], botSections: [] } as unknown as Space,
    ];
    const overview: ComputerVpnOverview = {
      supported: true,
      killSwitchAvailable: true,
      hostIp: "198.51.100.1",
      hostCountry: "US",
      profiles: [
        {
          id: "wg-th-1",
          name: "wg-TH-1",
          countryCode: "TH",
          countryName: "Thailand",
          serverLabel: "TH#1",
          up: true,
          handshakeAgeSec: 5,
          shared: false,
        },
      ],
      bots: {
        "b-vpn": {
          botId: "b-vpn",
          computerId: "c1",
          computerMode: "dedicated",
          vpnProfile: "wg-th-1",
          vpnLocked: false,
          state: "vpn",
          exitIp: "203.0.113.1",
          exitCountry: "TH",
        },
        "b-direct": {
          botId: "b-direct",
          computerId: "c2",
          computerMode: "dedicated",
          vpnProfile: null,
          vpnLocked: false,
          state: "direct",
          exitIp: "198.51.100.1",
          exitCountry: "US",
        },
      },
    };
    const vpn: ComputerVpnController = {
      overview,
      pendingBotId: null,
      refreshVpn: vi.fn(async () => undefined),
      setBotVpn: vi.fn(async () => null),
    };

    act(() => {
      root.render(
        <SidebarRoster
          inbox={{ options: [], selected: undefined, labels: new Map(), spaces }}
          setFilter={vi.fn()}
          sidebarGroups={sidebarGroupsForSpaces(spaces, "")}
          collapsedSidebarSections={new Set()}
          bootstrapMe={{ spaceId: "space-1" }}
          botSections={[]}
          spaces={spaces}
          rosterDropKey={null}
          setRosterDropKey={vi.fn()}
          rosterDropAction={() => null}
          applyRosterDrop={vi.fn()}
          openSpaceChat={vi.fn()}
          openSpaceSettings={vi.fn()}
          setRenameSectionTarget={vi.fn()}
          setDeleteSectionTarget={vi.fn()}
          toggleSidebarSection={vi.fn()}
          inGroup={false}
          active={bots[0]}
          selectedBotIds={new Set(["b-vpn"])}
          activeGroup={undefined}
          botsSidebarDensity="comfortable"
          dismissedRunErrorIds={new Set()}
          displayedRunError={null}
          draggedBotId={null}
          setDraggedBotId={vi.fn()}
          chatMenu={{} as ChatMenuState}
          reorderRosterBot={vi.fn()}
          activeSnapshot={null}
          onToggleBotPaused={vi.fn()}
          vpn={vpn}
        />,
      );
    });

    expect(container.querySelector('[aria-label="VPN for VpnBot"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="VPN for DirectBot"]')).toBeNull();

    const vpnPause = container.querySelector<HTMLButtonElement>(
      '[data-testid="roster-pause-toggle-b-vpn"]',
    )!;
    const directPause = container.querySelector<HTMLButtonElement>(
      '[data-testid="roster-pause-toggle-b-direct"]',
    )!;
    expect(vpnPause.className).toContain("end-11");
    expect(vpnPause.className).not.toContain("end-2");
    expect(directPause.className).toContain("end-2");
  });
});
