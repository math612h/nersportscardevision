// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { DivisionTrackImage } from "@/components/DivisionTrackVisual";

let root: Root | null = null;

afterEach(() => {
  if (root) {
    act(() => { root?.unmount(); });
    root = null;
  }
  document.body.innerHTML = "";
});

describe("DivisionTrackImage", () => {
  it("shows the reveal date on TBA images when tba_reveal_at is set", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(
        <DivisionTrackImage
          division={{ track_mode: "tba", track: null, tba_reveal_at: "2027-05-01T18:00:00Z" }}
          imageMap={undefined}
          alt="8 Afd TBA"
        />,
      );
    });
    expect(container.textContent).toContain("TO BE ANNOUNCED");
    expect(container.textContent).toContain("Afsløres 1. maj");
  });

  it("omits the reveal line when tba_reveal_at is missing", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(
        <DivisionTrackImage
          division={{ track_mode: "tba", track: null, tba_reveal_at: null }}
          imageMap={undefined}
          alt="8 Afd TBA"
        />,
      );
    });
    expect(container.textContent).toContain("TO BE ANNOUNCED");
    expect(container.textContent).not.toContain("Afsløres");
  });
});