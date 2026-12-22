import { useLingui } from "@lingui/react/macro";
import type {
  Bot,
  Me,
  NavLink,
  SwitchableAccount,
  WorkspaceAppDescriptor,
} from "@rakazo/contracts";
import { MAX_SIGNED_IN_ACCOUNTS } from "@rakazo/contracts";
import { accountDisplay } from "@rakazo/core";
import {
  Button,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  Sidebar,
  TooltipProvider,
} from "@rakazo/ui-web";
import { LayoutGrid, Search } from "lucide-react";
import type { ReactNode, Ref, UIEvent } from "react";
import { lazy, Suspense, useEffect, useState } from "react";

const ProductChangelogCard = lazy(() =>
  import("../../../components/account/ProductChangelogCard").then((m) => ({
    default: m.ProductChangelogCard,
  })),
);

import { useBilling } from "../../../components/billing/SubscriptionGate";
import { useUsageHint } from "../../../components/billing/usage-hint";
import { useBondbotUpdate } from "../../../components/bondbot-update/bondbot-update-context";
import { ErrorBoundary, SectionLoadFailed } from "../../../components/ErrorBoundary";
import {
  addAccount,
  fetchSwitchableAccounts,
  switchAccount,
} from "../../../lib/auth/account-switching";
import { useSignOut } from "../../../lib/auth/sign-out";
import { desktopBridge } from "../../../lib/platform/desktop";
import { lazyComponent } from "../../../lib/platform/preload-recovery";
import { bondbotFeatures } from "../../../lib/preferences/bondbot-features";
import type { BotsSidebarDensity } from "../../../lib/preferences/bots-sidebar-density-pref";
import type { SpaceQueries } from "../../../lib/query/query";
import { useQueryUserId } from "../../../lib/query/query";
import type { RpcClient } from "../../../lib/query/rpc";
import { switchOrganization, useOrganizations } from "../../../lib/spaces/organizations";
import { useWorkspaceApps } from "../../../lib/use-lab";
import { isWideAppRail, SIDEBAR_TOOLTIP_DELAY_MS, useAppRail } from "../app-rail";
import type { ChatMenuState } from "../chat/chat-context-menu";
import type { Panel } from "../right-panel-state";
import type { SettingsSection } from "../shell-overlay-url";
import type { ComputerLogRowProps } from "./ComputerLogRow";
import { ComputerLogRow } from "./ComputerLogRow";
import { SidebarFooter } from "./sidebar-footer";
import type { BulkBotSelection } from "./use-bulk-bot-selection";

const FeedbackDialog = lazyComponent(() =>
  import("../../../components/account/FeedbackDialog").then((m) => m.FeedbackDialog),
);
const PasskeyOffer = lazyComponent(() =>
  import("../../../components/account/PasskeyOffer").then((m) => m.PasskeyOffer),
);
const UpdateCard = lazyComponent(() =>
  import("../../../components/bondbot-update/UpdateCard").then((m) => m.UpdateCard),
);
const ConfirmDialog = lazyComponent(() =>
  import("../../../components/ConfirmDialog").then((m) => m.ConfirmDialog),
);
const NeedsYou = lazyComponent(() => import("./NeedsYou").then((m) => m.NeedsYou));
const SpaceSearchResults = lazyComponent(() =>
  import("../../space/SpaceSearch").then((m) => m.SpaceSearchResults),
);
const CreateOrganizationDialog = lazyComponent(() =>
  import("../organization-dialogs").then((m) => m.CreateOrganizationDialog),
);
const InviteDialog = lazyComponent(() =>
  import("../organization-dialogs").then((m) => m.InviteDialog),
);

function DeferredUpdateCard({ mini }: { mini: boolean }) {
  const update = useBondbotUpdate();
  const shouldShow = Boolean(
    update?.availability && (update.showUpdate || update.clientNeedsReload),
  );
  if (!shouldShow) return null;
  return (
    <Suspense fallback={null}>
      <UpdateCard mini={mini} />
    </Suspense>
  );
}

type AppMarks = Array<{ name: string; logo?: string | null }>;

import { SidebarHeader } from "./sidebar-header";
import { useBotsSidebarHidden } from "./sidebar-layout";
import { SidebarPins } from "./sidebar-pins";
import { useDragEdgeScroll } from "./use-drag-edge-scroll-lazy";
import type { SidebarSearch } from "./use-sidebar-search";

const PointAskOffer = lazyComponent(() => import("./PointAskOffer").then((m) => m.PointAskOffer));

const OnboardingChecklist = lazyComponent(() =>
  import("../../../components/account/OnboardingChecklist").then((m) => m.OnboardingChecklist),
);

/** Focuses the search box once it renders, its text selected so typing replaces it. */
export function focusSidebarSearch() {
  requestAnimationFrame(() => {
    const input = document.querySelector<HTMLInputElement>('input[name="sidebar-search"]');
    input?.focus();
    input?.select();
  });
}

/**
 * Chromium keeps the top fade drawn when collapsing sections shrinks a scrolled list until it no
 * longer scrolls; replaying the fade's scroll-driven animations lets it settle at the top.
 */
function resetFadeWhenUnscrollable(event: UIEvent<HTMLDivElement>) {
  const list = event.currentTarget;
  if (list.scrollHeight > list.clientHeight) return;
  for (const animation of list.getAnimations()) {
    animation.cancel();
    animation.play();
  }
}

type User = { name?: string | null; email?: string; image?: string | null };

/** The bots sidebar: a drawer on phones, collapsible to icons elsewhere. */
export function ShellSidebar({
  scrollRef,
  isMobile,
  mobileOpen,
  setMobileOpen,
  density,
  collapsed,
  mini,
  createMenuOpen,
  setCreateMenuOpen,
  search,
  bots,
  setPanel,
  navigate,
  openNewSection,
  setNewSpaceOpen,
  openAgentImport,
  setCreateBotOpen,
  chatMenu,
  pins,
  roster,
  archived,
  user,
  changelog,
  billingEnabled,
  navLinks,
  openSettings,
  openSkills,
  openTemplates,
  footerLogos,
  openSpaceChat,
  multiviewOpen = false,
  onToggleMultiview,
  bulk,
  fleetShell,
}: {
  scrollRef: Ref<HTMLDivElement>;
  isMobile: boolean;
  mobileOpen: boolean;
  setMobileOpen: (open: boolean) => void;
  density: BotsSidebarDensity;
  collapsed: boolean;
  mini: boolean;
  createMenuOpen: boolean;
  setCreateMenuOpen: (open: boolean) => void;
  search: SidebarSearch;
  bots: Bot[];
  setPanel: (panel: Panel) => void;
  navigate: (path: string) => void;
  openNewSection: () => void;
  setNewSpaceOpen: (open: boolean) => void;
  openAgentImport: () => void;
  setCreateBotOpen: (open: boolean) => void;
  chatMenu: ChatMenuState;
  pins?: {
    rpc: RpcClient;
    queries: SpaceQueries;
    enabled: boolean;
    onOpenPage: (pageId: string) => void;
  };
  roster: ReactNode;
  archived: ReactNode;
  user: User | undefined;
  changelog?: { me: Me | null | undefined; rpc: RpcClient; onMeUpdated: (next: Me) => void };
  billingEnabled?: boolean;
  navLinks: NavLink[];
  openSettings: (section: SettingsSection) => void;
  openSkills: () => void;
  openTemplates?: () => void;
  footerLogos: AppMarks;
  openSpaceChat: (spaceId: string, path: string) => void;
  multiviewOpen?: boolean;
  onToggleMultiview?: () => void;
  bulk?: BulkBotSelection;
  hasSelectableBots?: boolean;
  fleetShell?: {
    setMissionOpen: (open: boolean) => void;
    computerLog: ComputerLogRowProps;
  };
}) {
  const { t } = useLingui();
  const rail = useAppRail();
  const { hidden } = useBotsSidebarHidden();
  const wideRail = isWideAppRail();
  const [onboardingVisible, setOnboardingVisible] = useState(true);
  const workspaceApps = useWorkspaceApps();
  const dragEdgeScroll = useDragEdgeScroll();
  const {
    query,
    setQuery,
    searchOpen,
    setSearchOpen,
    searchHits,
    searchLoading,
    searchError,
    retrySearch,
    showSpaceSearch,
    jumpToSearchHit,
  } = search;
  const toggleSearch = () => {
    if (searchOpen) {
      setQuery("");
      setSearchOpen(false);
      return;
    }
    setSearchOpen(true);
    focusSidebarSearch();
  };
  return (
    <>
      <button
        type="button"
        aria-label={t`Close navigation`}
        aria-hidden={mobileOpen ? undefined : true}
        inert={mobileOpen ? undefined : true}
        tabIndex={mobileOpen ? undefined : -1}
        onClick={() => setMobileOpen(false)}
        className={`absolute inset-y-0 end-0 start-[min(calc(100%-48px),316px)] z-30 bg-overlay transition-opacity duration-150 ease-out motion-reduce:transition-none md:hidden ${
          mobileOpen ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />
      <TooltipProvider delay={SIDEBAR_TOOLTIP_DELAY_MS}>
        <Sidebar
          collapsible={isMobile ? "none" : hidden ? "offcanvas" : "icon"}
          side={document.documentElement.dir === "rtl" ? "right" : "left"}
          data-testid="bots-sidebar"
          data-space-switch="sidebar"
          inert={(isMobile && !mobileOpen) || hidden ? true : undefined}
          aria-hidden={(isMobile && !mobileOpen) || hidden ? true : undefined}
          data-bots-sidebar-density={density}
          data-collapsed={collapsed ? "true" : "false"}
          className={
            isMobile
              ? `absolute inset-y-0 start-0 z-40 flex w-[calc(100%-48px)] max-w-[316px] shrink-0 flex-col border-e border-sidebar-border bg-sidebar transition-transform duration-200 ease-out motion-reduce:transition-none ${mobileOpen ? "translate-x-0" : "-translate-x-full rtl:translate-x-full"}`
              : // The sidebar is fixed to the window edge, so it steps aside for the rail there.
                `h-full overflow-hidden border-sidebar-border ${
                  rail && !hidden
                    ? wideRail
                      ? "data-[side=left]:left-18 data-[side=right]:right-18"
                      : "data-[side=left]:left-13 data-[side=right]:right-13"
                    : ""
                }`
          }
        >
          <SidebarHeader
            mini={mini}
            createMenuOpen={createMenuOpen}
            setCreateMenuOpen={setCreateMenuOpen}
            multiviewOpen={multiviewOpen}
            onToggleMultiview={onToggleMultiview}
            searchOpen={searchOpen}
            onSearch={toggleSearch}
            bots={bots}
            setMobileSidebarOpen={setMobileOpen}
            setPanel={setPanel}
            navigate={navigate}
            openNewSection={openNewSection}
            setNewSpaceOpen={setNewSpaceOpen}
            openAgentImport={openAgentImport}
            setCreateBotOpen={setCreateBotOpen}
            onOpenMissionControl={fleetShell ? () => fleetShell.setMissionOpen(true) : undefined}
          />
          {mini || !(searchOpen || query) ? null : (
            <InputGroup
              data-testid="sidebar-search"
              className="mx-2.5 mb-3 w-auto rounded-xl bg-card dark:bg-input border border-border text-muted-foreground focus-within:border-ring max-md:hidden"
            >
              <InputGroupAddon>
                <Search size={16} strokeWidth={1.8} aria-hidden="true" />
              </InputGroupAddon>
              <InputGroupInput
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(event) => {
                  if (
                    event.key !== "Escape" ||
                    event.nativeEvent.isComposing ||
                    event.keyCode === 229
                  )
                    return;
                  // Handled here, so an open phone drawer stays open for this keypress.
                  event.preventDefault();
                  setQuery("");
                  setSearchOpen(false);
                }}
                placeholder={t`Search`}
                aria-label={t`Search`}
                autoComplete="off"
                name="sidebar-search"
              />
            </InputGroup>
          )}
          {/* biome-ignore lint/a11y/noStaticElementInteractions: drag handlers only observe roster/pin HTML5 drags so the list can edge-scroll; rows keep the keyboard Move to path. */}
          <div
            ref={scrollRef}
            data-roster-list=""
            onScroll={resetFadeWhenUnscrollable}
            onPointerDown={
              bulk && !mini && !showSpaceSearch
                ? (event) => bulk.handleContainerPointerDown(event, event.currentTarget)
                : undefined
            }
            onDragStart={dragEdgeScroll.onDragStart}
            onDragOver={dragEdgeScroll.onDragOver}
            onDragLeave={dragEdgeScroll.onDragLeave}
            onDrop={dragEdgeScroll.onDrop}
            className={`rk-scroll scroll-fade-y scroll-fade-12 relative isolate flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2.5 pb-2.5 ${
              bulk?.marqueeRect ? "select-none" : ""
            }`}
          >
            {showSpaceSearch && !mini ? (
              <Suspense fallback={null}>
                <SpaceSearchResults
                  hits={searchHits}
                  loading={searchLoading}
                  error={searchError}
                  onRetry={retrySearch}
                  onSelect={(hit) => jumpToSearchHit(hit)}
                  chatMenu={chatMenu}
                />
              </Suspense>
            ) : (
              <>
                {mini ? null : (
                  <ErrorBoundary fallback={null}>
                    <Suspense fallback={null}>
                      <NeedsYou
                        onOpen={(spaceId, path) => {
                          setMobileOpen(false);
                          openSpaceChat(spaceId, path);
                        }}
                      />
                    </Suspense>
                  </ErrorBoundary>
                )}
                {pins ? (
                  <SidebarPins
                    rpc={pins.rpc}
                    queries={pins.queries}
                    enabled={pins.enabled}
                    includeCollections={workspaceApps.some((app) => app.id === "collections")}
                    mini={mini}
                    onNavigate={navigate}
                    onOpenPage={pins.onOpenPage}
                    onCloseMobileSidebar={() => setMobileOpen(false)}
                  />
                ) : null}
                {roster}
              </>
            )}
            {bulk?.marqueeRect ? (
              <div
                aria-hidden="true"
                data-testid="sidebar-marquee-box"
                className="pointer-events-none absolute z-30 rounded border border-primary/80 bg-primary/15"
                style={{
                  left: bulk.marqueeRect.left,
                  top: bulk.marqueeRect.top,
                  width: bulk.marqueeRect.width,
                  height: bulk.marqueeRect.height,
                }}
              />
            ) : null}
          </div>
          {/* One height limit for every shelf, so open shelves never squeeze out the chat list. */}
          <div
            className={
              mini
                ? "hidden"
                : "rk-scroll flex max-h-[40dvh] shrink-0 flex-col overflow-y-auto px-2.5 pb-1"
            }
          >
            {archived}
          </div>
          {/* Phone: search and Multiview sit at the bottom of the chat list, within thumb reach. */}
          {mini ? null : (
            <div className="flex items-center gap-2 px-3 pt-1 pb-2 md:hidden">
              {onToggleMultiview ? (
                <Button
                  variant="floating"
                  size="icon-lg"
                  aria-label="Multiview"
                  aria-pressed={multiviewOpen}
                  data-testid="sidebar-multiview-pill"
                  onClick={() => {
                    setMobileOpen(false);
                    onToggleMultiview();
                  }}
                  className="shrink-0 rounded-full"
                >
                  <LayoutGrid size={15} strokeWidth={1.75} aria-hidden="true" />
                </Button>
              ) : null}
              <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full border border-border bg-card px-3.5 text-muted-foreground focus-within:border-ring dark:bg-input">
                <Search size={15} strokeWidth={1.75} aria-hidden="true" />
                <input
                  data-testid="sidebar-search-pill"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setSearchOpen(true);
                  }}
                  onFocus={() => setSearchOpen(true)}
                  onBlur={() => {
                    if (!query) setSearchOpen(false);
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
                    event.preventDefault();
                    setQuery("");
                    setSearchOpen(false);
                    event.currentTarget.blur();
                  }}
                  placeholder="Search"
                  aria-label="Search"
                  autoComplete="off"
                  name="sidebar-search-phone"
                  // off-scale: phone search field uses 16px on mobile to prevent iOS Safari auto-zoom.
                  className="min-w-0 flex-1 bg-transparent text-[16px] md:text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
                />
              </label>
            </div>
          )}
          <div className={mini ? "hidden" : "flex flex-col gap-2"}>
            <ErrorBoundary fallback={<SectionLoadFailed />}>
              <Suspense>
                <OnboardingChecklist
                  shown={!mini && (!isMobile || mobileOpen)}
                  onVisibleChange={setOnboardingVisible}
                  onWriteMessage={() => setMobileOpen(false)}
                  onOpenIntegrations={() => {
                    setMobileOpen(false);
                    openSettings("integrations");
                  }}
                  onOpenRoutines={() => {
                    setMobileOpen(false);
                    if (window.location.pathname.includes("/app/g/") && bots[0]) {
                      navigate(`/app/${bots[0].id}`);
                    }
                    setPanel("routines");
                  }}
                  onCreateBot={() => {
                    setMobileOpen(false);
                    setCreateBotOpen(true);
                  }}
                />
              </Suspense>
            </ErrorBoundary>
            {!onboardingVisible ? (
              <Suspense fallback={null}>
                <PasskeyOffer />
              </Suspense>
            ) : null}
            {desktopBridge()?.pointAskSettings?.setup && !mini && !onboardingVisible ? (
              <Suspense fallback={null}>
                {/* Pause the sidebar promotion while keeping shortcut setup resumable. */}
                <PointAskOffer visible={false} />
              </Suspense>
            ) : null}
            {changelog && !mini && !onboardingVisible ? (
              <Suspense fallback={null}>
                <ProductChangelogCard
                  me={changelog.me}
                  rpc={changelog.rpc}
                  onMeUpdated={(next) =>
                    changelog.onMeUpdated({
                      ...(changelog.me ?? next),
                      dismissedChangelogIds: [
                        ...new Set([
                          ...(changelog.me?.dismissedChangelogIds ?? []),
                          ...(next.dismissedChangelogIds ?? []),
                        ]),
                      ],
                    })
                  }
                  onOpenSettings={(section) => {
                    setMobileOpen(false);
                    openSettings(section);
                  }}
                  onOpenIntegrations={() => {
                    setMobileOpen(false);
                    openSettings("integrations");
                  }}
                  onOpenSkills={() => {
                    setMobileOpen(false);
                    openSkills();
                  }}
                  onOpenTemplates={() => {
                    setMobileOpen(false);
                    openTemplates?.();
                  }}
                  onCreateBot={() => {
                    setMobileOpen(false);
                    setCreateBotOpen(true);
                  }}
                  onOpenRoutines={() => {
                    setMobileOpen(false);
                    if (window.location.pathname.includes("/app/g/") && bots[0]) {
                      navigate(`/app/${bots[0].id}`);
                    }
                    setPanel("routines");
                  }}
                />
              </Suspense>
            ) : null}
          </div>
          {/* The host's CPU and RAM meter sits just above the footer, so this lands above it. */}
          <DeferredUpdateCard mini={mini} />
          <ShellSidebarFooter
            mini={mini}
            user={user}
            billingEnabled={billingEnabled}
            workspaceApps={workspaceApps}
            navLinks={navLinks}
            closeMobileSidebar={() => setMobileOpen(false)}
            navigate={navigate}
            openSettings={openSettings}
            openSkills={openSkills}
            openTemplates={openTemplates}
            footerLogos={footerLogos}
            openSpaceChat={openSpaceChat}
            computerLog={fleetShell?.computerLog}
          />
        </Sidebar>
      </TooltipProvider>
    </>
  );
}

function ShellSidebarFooter({
  mini,
  user,
  billingEnabled,
  workspaceApps,
  navLinks,
  closeMobileSidebar,
  navigate,
  openSettings,
  openSkills,
  openTemplates,
  footerLogos,
  openSpaceChat,
  computerLog,
}: {
  mini: boolean;
  user: User | undefined;
  billingEnabled?: boolean;
  workspaceApps: readonly WorkspaceAppDescriptor[];
  navLinks: NavLink[];
  closeMobileSidebar: () => void;
  navigate: (path: string) => void;
  openSettings: (section: SettingsSection) => void;
  openSkills: () => void;
  openTemplates?: () => void;
  footerLogos: AppMarks;
  openSpaceChat: (spaceId: string, path: string) => void;
  computerLog: ComputerLogRowProps | undefined;
}) {
  const { t } = useLingui();
  const userId = useQueryUserId();
  const { organizations, activeOrganizationId } = useOrganizations();
  const { status: billing } = useBilling();
  const usage = useUsageHint();
  const connectApps = bondbotFeatures.connectAppsButton.use();
  const [menuOpen, setMenuOpen] = useState(false);
  const [accounts, setAccounts] = useState<SwitchableAccount[] | null>(null);
  const [droppedAccount, setDroppedAccount] = useState<SwitchableAccount | null>(null);
  const [servers, setServers] = useState<string[]>([]);
  const [quitAndStopBots, setQuitAndStopBots] = useState(false);
  useEffect(() => {
    if (!menuOpen) return;
    let current = true;
    void fetchSwitchableAccounts().then((found) => {
      if (current) setAccounts(found);
    });
    void desktopBridge()
      ?.server?.saved?.()
      .then((found) => {
        if (current) setServers(found);
      });
    void desktopBridge()
      ?.bots?.quitAndStopAvailable()
      .then((available) => {
        if (current) setQuitAndStopBots(available);
      });
    return () => {
      current = false;
    };
  }, [menuOpen]);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [creatingOrganization, setCreatingOrganization] = useState(false);
  const referral = billing?.referral;
  const [logOutError, setLogOutError] = useState<string | null>(null);
  const { signingOut, logOut } = useSignOut("/sign-in", (message) => {
    // A failed sign-out reloads the page: reopen the menu so its error shows.
    setMenuOpen(true);
    setLogOutError(message);
  });
  const { label: userName, initial: initials } = accountDisplay(user ?? {}, t`You`);
  return (
    <>
      {computerLog && !mini ? <ComputerLogRow {...computerLog} /> : null}
      <SidebarFooter
        mini={mini}
        name={userName}
        initials={initials}
        image={user?.image}
        email={user?.email}
        open={menuOpen}
        onOpenChange={(open) => {
          setMenuOpen(open);
          if (!open) setLogOutError(null);
        }}
        logos={footerLogos}
        onIntegrations={
          connectApps
            ? () => {
                setMenuOpen(false);
                openSettings("integrations");
              }
            : undefined
        }
        onSkills={() => {
          setMenuOpen(false);
          openSkills();
        }}
        onTemplates={
          openTemplates
            ? () => {
                setMenuOpen(false);
                openTemplates();
              }
            : undefined
        }
        workspaceApps={workspaceApps}
        onWorkspaceApp={(app) => {
          setMenuOpen(false);
          closeMobileSidebar();
          navigate(app.webPath);
        }}
        links={navLinks}
        onLink={(link) => {
          setMenuOpen(false);
          closeMobileSidebar();
          navigate(`/app/x/${link.id}`);
        }}
        onSharedPages={() => {
          setMenuOpen(false);
          closeMobileSidebar();
          navigate("/review");
        }}
        onArtifacts={() => {
          setMenuOpen(false);
          closeMobileSidebar();
          navigate("/app/artifacts");
        }}
        onSettings={() => {
          setMenuOpen(false);
          openSettings("general");
        }}
        usage={usage}
        onUsage={() => {
          setMenuOpen(false);
          openSettings("usage");
        }}
        onInvite={
          referral
            ? () => {
                setMenuOpen(false);
                setInviteOpen(true);
              }
            : undefined
        }
        onFeedback={
          billingEnabled !== undefined
            ? () => {
                setMenuOpen(false);
                setFeedbackOpen(true);
              }
            : undefined
        }
        onLogOut={() => {
          setLogOutError(null);
          void logOut();
        }}
        signingOut={signingOut}
        logOutError={logOutError}
        organizations={organizations}
        activeOrganizationId={activeOrganizationId}
        onSwitchOrganization={(organization) => {
          setMenuOpen(false);
          if (organization.id !== activeOrganizationId)
            void switchOrganization(userId, organization, openSpaceChat);
        }}
        onCreateOrganization={() => {
          setMenuOpen(false);
          setCreatingOrganization(true);
        }}
        accounts={accounts}
        onSwitchAccount={(account) => {
          setMenuOpen(false);
          if (userId) void switchAccount(account, userId);
        }}
        onAddAccount={
          userId
            ? () => {
                setMenuOpen(false);
                // A full browser signs out of the account used longest ago; say so first.
                const dropped =
                  accounts && accounts.length + 1 >= MAX_SIGNED_IN_ACCOUNTS
                    ? accounts.at(-1)
                    : null;
                if (dropped) setDroppedAccount(dropped);
                else void addAccount(userId);
              }
            : undefined
        }
        servers={servers}
        onOpenServerWindow={
          desktopBridge()?.server?.openWindow
            ? (serverUrl) => {
                setMenuOpen(false);
                void desktopBridge()?.server?.openWindow?.(serverUrl);
              }
            : undefined
        }
        onSwitchServer={(serverUrl) => {
          setMenuOpen(false);
          void desktopBridge()?.server?.switch?.(serverUrl);
        }}
        onQuitAndStopBots={
          quitAndStopBots
            ? () => {
                setMenuOpen(false);
                void desktopBridge()?.bots?.quitAndStop();
              }
            : undefined
        }
      />
      {droppedAccount && userId ? (
        <Suspense fallback={null}>
          <ConfirmDialog
            variant="default"
            title={t`Sign out of ${droppedAccount.email}?`}
            description={t`You can stay signed in to up to ${MAX_SIGNED_IN_ACCOUNTS} accounts. Adding another signs out of the one you used longest ago.`}
            confirmLabel={t`Add account`}
            onCancel={() => setDroppedAccount(null)}
            onConfirm={() => void addAccount(userId)}
          />
        </Suspense>
      ) : null}
      {creatingOrganization ? (
        <Suspense>
          <CreateOrganizationDialog
            onClose={() => setCreatingOrganization(false)}
            openSpaceChat={openSpaceChat}
          />
        </Suspense>
      ) : null}
      {referral && inviteOpen ? (
        <Suspense>
          <InviteDialog referral={referral} onClose={() => setInviteOpen(false)} />
        </Suspense>
      ) : null}
      {billingEnabled !== undefined && feedbackOpen ? (
        <Suspense fallback={null}>
          <FeedbackDialog
            billingEnabled={billingEnabled}
            open={feedbackOpen}
            onOpenChange={setFeedbackOpen}
          />
        </Suspense>
      ) : null}
    </>
  );
}
