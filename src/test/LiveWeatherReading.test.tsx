// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveWeatherReading } from "@/components/LiveWeatherReading";

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

vi.stubGlobal("ResizeObserver", ResizeObserverMock);
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("LiveWeatherReading", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(<a href="#division"><LiveWeatherReading /></a>);
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    document.body.querySelectorAll("[data-radix-popper-content-wrapper]").forEach((el) => el.remove());
    window.location.hash = "";
  });

  it("opens the explanation without following the surrounding division link", async () => {
    const button = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Sådan fungerer LIVE Weather Reading"]',
    );
    expect(button).not.toBeNull();

    let eventNotPrevented = true;
    await act(async () => {
      eventNotPrevented = button!.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true }),
      );
    });

    expect(eventNotPrevented).toBe(false);
    expect(window.location.hash).toBe("");
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
  });
});
