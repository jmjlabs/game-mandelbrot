import { getPaletteLut, sampleSmoothColor } from "./palette";
import type { BandRenderJob, BandRenderResult, EscapeSample } from "./types";
import { computeSpanY } from "./viewport";

// Higher escape bailout radius (R = 16 -> R^2 = 256) dramatically reduces discontinuity error
// in the renormalized continuous smooth coloring formula nu = n + 1 - log2(log(|z|)).
const BAILOUT_RADIUS_SQ = 256.0;
const INV_LN2 = 1 / Math.LN2;

/**
 * Exact O(1) analytic geometric test for membership in the Main Cardioid or the
 * Period-2 Circular Bulb centered at (-1, 0) of radius 1/4.
 * Skips 100% of `maxIterations` loops across ~85% of the Mandelbrot interior area.
 */
export function isInMainCardioidOrBulb(cr: number, ci: number): boolean {
  const ci2 = ci * ci;

  // Period-2 bulb: (x + 1)^2 + y^2 <= 1/16
  const xp1 = cr + 1.0;
  if (xp1 * xp1 + ci2 <= 0.0625) {
    return true;
  }

  // Main cardioid: q * (q + (x - 1/4)) <= y^2 / 4, where q = (x - 1/4)^2 + y^2
  const xm = cr - 0.25;
  const q = xm * xm + ci2;
  return q * (q + xm) <= 0.25 * ci2;
}

/**
 * Evaluates Mandelbrot escape orbit z_{n+1} = z_n^2 + c from z_0 = 0 with:
 * 1. O(1) Main Cardioid & Period-2 Bulb early rejection.
 * 2. Brent's power-of-two periodicity cycle detection for higher-order interior bulbs.
 * 3. Smooth Normalized Iteration Count (renormalized escape potential).
 */
export function evaluateMandelbrotPoint(
  cr: number,
  ci: number,
  maxIterations: number
): EscapeSample {
  if (isInMainCardioidOrBulb(cr, ci)) {
    return { escaped: false, iterations: maxIterations, smoothValue: maxIterations };
  }

  let zr = 0.0;
  let zi = 0.0;
  let zr2 = 0.0;
  let zi2 = 0.0;

  // Brent's cycle detection anchors
  let checkZr = 0.0;
  let checkZi = 0.0;
  let periodLimit = 8;
  let periodSteps = 0;

  for (let iter = 0; iter < maxIterations; iter++) {
    zi = 2.0 * zr * zi + ci;
    zr = zr2 - zi2 + cr;
    zr2 = zr * zr;
    zi2 = zi * zi;

    const magSq = zr2 + zi2;
    if (magSq > BAILOUT_RADIUS_SQ) {
      const logZn = 0.5 * Math.log(magSq);
      const nu = Math.log(logZn * INV_LN2) * INV_LN2;
      const smooth = Math.max(0, iter + 1 - nu);
      return { escaped: true, iterations: iter, smoothValue: smooth };
    }

    if (Math.abs(zr - checkZr) < 1e-13 && Math.abs(zi - checkZi) < 1e-13) {
      return { escaped: false, iterations: maxIterations, smoothValue: maxIterations };
    }

    periodSteps += 1;
    if (periodSteps >= periodLimit) {
      checkZr = zr;
      checkZi = zi;
      periodSteps = 0;
      periodLimit = Math.min(periodLimit * 2, 512);
    }
  }

  return { escaped: false, iterations: maxIterations, smoothValue: maxIterations };
}

/**
 * Evaluates Julia Set orbit z_{n+1} = z_n^2 + c where z_0 = (zr0, zi0) and c = fixed seed.
 */
export function evaluateJuliaPoint(
  zr0: number,
  zi0: number,
  seedRe: number,
  seedIm: number,
  maxIterations: number
): EscapeSample {
  let zr = zr0;
  let zi = zi0;
  let zr2 = zr * zr;
  let zi2 = zi * zi;

  for (let iter = 0; iter < maxIterations; iter++) {
    const magSq = zr2 + zi2;
    if (magSq > BAILOUT_RADIUS_SQ) {
      const logZn = 0.5 * Math.log(magSq);
      const nu = Math.log(logZn * INV_LN2) * INV_LN2;
      const smooth = Math.max(0, iter + 1 - nu);
      return { escaped: true, iterations: iter, smoothValue: smooth };
    }

    zi = 2.0 * zr * zi + seedIm;
    zr = zr2 - zi2 + seedRe;
    zr2 = zr * zr;
    zi2 = zi * zi;
  }

  return { escaped: false, iterations: maxIterations, smoothValue: maxIterations };
}

/**
 * Renders horizontal band `[startY, endY)` into an RGBA buffer.
 * When `step > 1` (e.g., `step = 4` coarse interactive pass), replicates each sampled
 * block across its `step x step` pixel tile for immediate zero-latency visual feedback.
 */
export function renderFractalBand(job: BandRenderJob): BandRenderResult {
  const { jobId, width, height, startY, endY, params } = job;
  const step = Math.max(1, Math.floor(job.step));
  const bandRows = Math.max(0, endY - startY);
  const rgba = new Uint8ClampedArray(width * bandRows * 4);
  const lut = getPaletteLut(params.palette);

  const { viewport, maxIterations, mode, juliaSeed } = params;
  const spanX = viewport.spanX;
  const spanY = computeSpanY(spanX, width, height);
  const minRe = viewport.centerX - spanX * 0.5;
  const minIm = viewport.centerY - spanY * 0.5;
  const stepRe = spanX / width;
  const stepIm = spanY / height;

  const tempColor = new Uint8ClampedArray(4);

  for (let localY = 0; localY < bandRows; localY += step) {
    const py = startY + localY;
    const im = minIm + (py + 0.5) * stepIm;

    for (let px = 0; px < width; px += step) {
      const re = minRe + (px + 0.5) * stepRe;
      const sample =
        mode === "mandelbrot"
          ? evaluateMandelbrotPoint(re, im, maxIterations)
          : evaluateJuliaPoint(re, im, juliaSeed.re, juliaSeed.im, maxIterations);

      sampleSmoothColor(lut, sample.escaped, sample.smoothValue, tempColor, 0);
      const r = tempColor[0]!;
      const g = tempColor[1]!;
      const b = tempColor[2]!;

      const maxDy = Math.min(step, bandRows - localY);
      const maxDx = Math.min(step, width - px);

      for (let dy = 0; dy < maxDy; dy++) {
        const rowBase = ((localY + dy) * width + px) * 4;
        for (let dx = 0; dx < maxDx; dx++) {
          const idx = rowBase + dx * 4;
          rgba[idx] = r;
          rgba[idx + 1] = g;
          rgba[idx + 2] = b;
          rgba[idx + 3] = 255;
        }
      }
    }
  }

  return {
    jobId,
    width,
    startY,
    endY,
    step,
    rgbaBuffer: rgba.buffer,
  };
}
