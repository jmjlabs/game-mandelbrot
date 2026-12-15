import { describe, expect, test } from "bun:test";
import {
  MIN_FLOAT64_SPAN_X,
  boxZoomViewport,
  panByPixels,
  pixelToComplex,
  zoomAtPixel,
} from "../src/viewport";

describe("Complex-Plane Viewport & Focal Coordinate Transforms", () => {
  test("preserves 1:1 complex-plane aspect ratio on non-square widescreen canvases", () => {
    const vp = { centerX: -0.75, centerY: 0, spanX: 3.5 };
    const topLeft = pixelToComplex(0, 0, 960, 600, vp);
    const bottomRight = pixelToComplex(960, 600, 960, 600, vp);

    const reSpan = bottomRight.re - topLeft.re;
    const imSpan = bottomRight.im - topLeft.im;

    expect(reSpan).toBeCloseTo(3.5, 9);
    expect(imSpan).toBeCloseTo((3.5 * 600) / 960, 9);
  });

  test("focal zoomAtPixel pins the complex coordinate under the cursor invariant", () => {
    const vp = { centerX: -0.75, centerY: 0.1, spanX: 3.5 };
    const anchorX = 240;
    const anchorY = 175;

    const before = pixelToComplex(anchorX, anchorY, 960, 600, vp);
    const zoomed = zoomAtPixel(vp, anchorX, anchorY, 960, 600, 0.25);
    const after = pixelToComplex(anchorX, anchorY, 960, 600, zoomed);

    expect(after.re).toBeCloseTo(before.re, 12);
    expect(after.im).toBeCloseTo(before.im, 12);
    expect(zoomed.spanX).toBeCloseTo(3.5 * 0.25, 12);
  });

  test("pans accurately and clamps extreme magnification at IEEE-754 float64 precision floor", () => {
    const vp = { centerX: 0, centerY: 0, spanX: 2.0 };
    // Dragging right by +480px on a 960px canvas shifts viewport center left by -1.0 real units
    const panned = panByPixels(vp, 480, 0, 960, 600);
    expect(panned.centerX).toBeCloseTo(-1.0, 12);

    // Repeated deep box-zoom clamps safely at MIN_FLOAT64_SPAN_X instead of collapsing to 0 / NaN
    let deep = vp;
    for (let i = 0; i < 60; i++) {
      deep = boxZoomViewport(deep, 470, 290, 490, 310, 960, 600);
    }
    expect(deep.spanX).toBeGreaterThanOrEqual(MIN_FLOAT64_SPAN_X);
    expect(Number.isFinite(deep.centerX)).toBe(true);
  });
});
