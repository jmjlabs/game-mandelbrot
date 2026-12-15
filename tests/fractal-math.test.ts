import { describe, expect, test } from "bun:test";
import {
  evaluateJuliaPoint,
  evaluateMandelbrotPoint,
  isInMainCardioidOrBulb,
  renderFractalBand,
} from "../src/fractal-math";

describe("Mandelbrot & Julia Escape-Time Mathematics", () => {
  test("classifies canonical interior points as bounded (non-escaping)", () => {
    // Origin c = 0 + 0i (center of main cardioid)
    expect(isInMainCardioidOrBulb(0, 0)).toBe(true);
    expect(evaluateMandelbrotPoint(0, 0, 500).escaped).toBe(false);

    // Center of Period-2 bulb c = -1 + 0i
    expect(isInMainCardioidOrBulb(-1, 0)).toBe(true);
    expect(evaluateMandelbrotPoint(-1, 0, 500).escaped).toBe(false);

    // Center of top Period-3 bulb c = -0.125 + 0.744i (caught by Brent's cycle detector / maxIter)
    expect(isInMainCardioidOrBulb(-0.125, 0.744)).toBe(false);
    expect(evaluateMandelbrotPoint(-0.125, 0.744, 400).escaped).toBe(false);

    // Real-axis tip c = -2 + 0i lies strictly inside the Mandelbrot set (z_1 = -2, z_2 = 2, z_3 = 2...)
    expect(evaluateMandelbrotPoint(-2.0, 0.0, 300).escaped).toBe(false);
  });

  test("classifies canonical exterior points as escaping with monotonic smooth values", () => {
    // Far exterior c = 2 + 2i escapes rapidly
    const far = evaluateMandelbrotPoint(2.0, 2.0, 300);
    expect(far.escaped).toBe(true);
    expect(far.iterations).toBeLessThan(4);

    // Near boundary exterior c = -0.75 + 0.1i (neck between main cardioid and period-2 bulb)
    const neck = evaluateMandelbrotPoint(-0.75, 0.1, 500);
    expect(neck.escaped).toBe(true);
    expect(neck.iterations).toBeGreaterThan(20);
    expect(Number.isFinite(neck.smoothValue)).toBe(true);
    expect(neck.smoothValue).toBeGreaterThan(far.smoothValue);
  });

  test("evaluates Julia set orbits accurately for c = 0 (unit disk boundary)", () => {
    // For c = 0 + 0i, Julia set J_0 is the closed unit disk |z_0| <= 1
    expect(evaluateJuliaPoint(0.5, 0.5, 0, 0, 200).escaped).toBe(false);
    expect(evaluateJuliaPoint(1.2, 0.0, 0, 0, 200).escaped).toBe(true);
  });

  test("renders scanline RGBA buffer at both full 1x1 and coarse 4x4 progressive steps", () => {
    const resFull = renderFractalBand({
      jobId: 1,
      width: 32,
      height: 24,
      startY: 0,
      endY: 24,
      step: 1,
      params: {
        mode: "mandelbrot",
        viewport: { centerX: -0.75, centerY: 0, spanX: 3.5 },
        maxIterations: 120,
        palette: "emerald",
        juliaSeed: { re: -0.7, im: 0.27 },
      },
    });

    const buf = new Uint8ClampedArray(resFull.rgbaBuffer);
    expect(buf.length).toBe(32 * 24 * 4);
    // Every pixel alpha channel must equal 255
    for (let i = 3; i < buf.length; i += 4) {
      expect(buf[i]).toBe(255);
    }

    // Center pixel lies inside main cardioid -> matte charcoal (#111312 -> 17, 19, 18)
    const midIdx = (12 * 32 + 18) * 4;
    expect(buf[midIdx]).toBe(17);
    expect(buf[midIdx + 1]).toBe(19);
    expect(buf[midIdx + 2]).toBe(18);
  });
});
