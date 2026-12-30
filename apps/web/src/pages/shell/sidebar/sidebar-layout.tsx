import { useLingui } from "@lingui/react/macro";
import { SidebarProvider } from "@rakazo/ui-web";
import type { ComponentProps, CSSProperties } from "react";
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef } from "react";
import { BOTS_SIDEBAR_DEFAULT_WIDTH } from "../../../lib/preferences/bots-sidebar-pref";
import { useSidebarResize } from "./use-sidebar-resize";
import type { SidebarView } from "./use-sidebar-view";

const SidebarWidthContext = createContext(BOTS_SIDEBAR_DEFAULT_WIDTH);
const SidebarHiddenContext = createContext<{
  hidden: boolean;
  setHidden: (hidden: boolean) => void;
}>({ hidden: false, setHidden: () => {} });

export function useBotsSidebarWidth() {
  return useContext(SidebarWidthContext);
}

/** Whether the desktop sidebar is hidden entirely, leaving the chat the whole window. */
export function useBotsSidebarHidden() {
  return useContext(SidebarHiddenContext);
}

export function BotsSidebarLayout({
  userId,
  sidebar,
  computerOpen,
  children,
  ...props
}: ComponentProps<typeof SidebarProvider> & {
  userId: string | null | undefined;
  sidebar: SidebarView;
  computerOpen: boolean;
}) {
  const { t } = useLingui();
  const { collapsed, hidden } = sidebar;
  const wrapperRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLHRElement>(null);
  const liveWidthRef = useRef<number | null>(null);
  const committedWidthRef = useRef(BOTS_SIDEBAR_DEFAULT_WIDTH);
  const applyPreviewWidth = useCallback((next: number | null) => {
    liveWidthRef.current = next;
    const target = next ?? committedWidthRef.current;
    const wrapper = wrapperRef.current;
    if (wrapper) {
      wrapper.style.setProperty("--sidebar-width", `${target}px`);
      wrapper.style.setProperty("--sidebar-width-icon", `${target}px`);
    }
    const handle = handleRef.current;
    if (handle) {
      handle.style.insetInlineStart = `${target - 4}px`;
      handle.setAttribute("aria-valuenow", String(Math.round(target)));
    }
  }, []);
  const { width, resizing, handleProps } = useSidebarResize({
    disabled: computerOpen,
    userId,
    collapsed,
    onCollapsedChange: sidebar.setCollapsedPref,
    onPreviewCollapsedChange: sidebar.setCollapsed,
    onPreviewWidth: applyPreviewWidth,
  });
  committedWidthRef.current = width;
  useLayoutEffect(() => {
    if (resizing && liveWidthRef.current !== null) {
      applyPreviewWidth(liveWidthRef.current);
    }
  }, [resizing, collapsed, width, applyPreviewWidth]);
  const hiddenContext = useMemo(
    () => ({ hidden, setHidden: sidebar.setHiddenPref }),
    [hidden, sidebar.setHiddenPref],
  );
  // Hidden, the sidebar takes no room beside the chat; its CSS width stays for coming back.
  return (
    <SidebarWidthContext value={hidden ? 0 : width}>
      <SidebarHiddenContext value={hiddenContext}>
        <SidebarProvider
          {...props}
          ref={wrapperRef}
          open={!collapsed && !hidden}
          onOpenChange={(open) => {
            if (open && hidden) sidebar.setHiddenPref(false);
            else sidebar.setCollapsedPref(!open);
          }}
          style={
            {
              "--sidebar-width": `${width}px`,
              "--sidebar-width-icon": `${width}px`,
            } as CSSProperties
          }
          data-resizing-sidebar={resizing || undefined}
        >
          {children}
          {/* The full-screen computer covers the sidebar, so its edge must not catch clicks there. */}
          {computerOpen || hidden ? null : (
            <hr
              {...handleProps}
              ref={handleRef}
              data-testid="bots-sidebar-edge"
              aria-label={t`Resize bots sidebar`}
              style={{ insetInlineStart: width - 4 }}
              className={`absolute inset-y-0 z-50 m-0 hidden h-full w-2 border-0 cursor-col-resize touch-none select-none hover:bg-sidebar-border focus-visible:bg-sidebar-border focus-visible:outline-none md:block ${resizing ? "" : "transition-[inset-inline-start] duration-200 ease-out motion-reduce:transition-none"}`}
            />
          )}
        </SidebarProvider>
      </SidebarHiddenContext>
    </SidebarWidthContext>
  );
}
