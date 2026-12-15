// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act, StrictMode, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dismissGhost, leaveGhost } from "./quiet-motion";
import { useOnLeave } from "./use-motion";

function Leaving({ children }: { children: ReactNode }) {
  const element = useRef<HTMLDivElement>(null);
  useOnLeave(element, (node) => dismissGhost(leaveGhost(node, document.body), [], 100));
  return <div ref={element}>{children}</div>;
}

const ghosts = () => document.querySelectorAll("[data-motion-ghost]").length;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Element.prototype.animate = () => ({ finished: new Promise(() => {}) }) as unknown as Animation;
});
afterEach(() => {
  Reflect.deleteProperty(Element.prototype, "animate");
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it("leaves a copy only when the element goes, not when React checks its effects", () => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  act(() =>
    root.render(
      <StrictMode>
        <Leaving>Hello</Leaving>
      </StrictMode>,
    ),
  );
  expect(ghosts()).toBe(0);
  act(() => root.render(<StrictMode>{null}</StrictMode>));
  expect(ghosts()).toBe(1);
  act(() => root.unmount());
});
