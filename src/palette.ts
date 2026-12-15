import type { PaletteId } from "./types";

interface RgbStop {
  pos: number; // 0..1
  r: number;
  g: number;
  b: number;
}

const PALETTE_STOPS: Record<PaletteId, ReadonlyArray<RgbStop>> = {
  emerald: [
    { pos: 0.0, r: 17, g: 19, b: 18 },
    { pos: 0.22, r: 27, g: 99, b: 75 },
    { pos: 0.5, r: 86, g: 194, b: 156 },
    { pos: 0.78, r: 250, g: 249, b: 246 },
    { pos: 1.0, r: 17, g: 19, b: 18 },
  ],
  monochrome: [
    { pos: 0.0, r: 17, g: 19, b: 18 },
    { pos: 0.5, r: 250, g: 249, b: 246 },
    { pos: 1.0, r: 17, g: 19, b: 18 },
  ],
  copper: [
    { pos: 0.0, r: 16, g: 12, b: 14 },
    { pos: 0.28, r: 138, g: 48, b: 34 },
    { pos: 0.58, r: 218, g: 142, b: 76 },
    { pos: 0.85, r: 252, g: 244, b: 224 },
    { pos: 1.0, r: 16, g: 12, b: 14 },
  ],
  deepsea: [
    { pos: 0.0, r: 10, g: 16, b: 28 },
    { pos: 0.28, r: 22, g: 76, b: 128 },
    { pos: 0.56, r: 64, g: 184, b: 208 },
    { pos: 0.84, r: 244, g: 250, b: 252 },
    { pos: 1.0, r: 10, g: 16, b: 28 },
  ],
};

const LUT_SIZE = 2048;
const lutCache = new Map<PaletteId, Uint8ClampedArray>();

/**
 * Precomputes a 2048-entry cyclic RGBA lookup table so inner scanline loops perform
 * O(1) indexed color reads without per-pixel trigonometric calls.
 */
export function getPaletteLut(palette: PaletteId): Uint8ClampedArray {
  const cached = lutCache.get(palette);
  if (cached) return cached;

  const stops = PALETTE_STOPS[palette];
  const lut = new Uint8ClampedArray(LUT_SIZE * 4);

  for (let i = 0; i < LUT_SIZE; i++) {
    const t = i / (LUT_SIZE - 1);
    let left = stops[0]!;
    let right = stops[stops.length - 1]!;

    for (let s = 0; s < stops.length - 1; s++) {
      const a = stops[s]!;
      const b = stops[s + 1]!;
      if (t >= a.pos && t <= b.pos) {
        left = a;
        right = b;
        break;
      }
    }

    const span = Math.max(1e-6, right.pos - left.pos);
    const localT = (t - left.pos) / span;
    // Smoothstep hermite interpolation prevents Mach-band color edges at stop boundaries
    const smoothT = localT * localT * (3 - 2 * localT);

    const base = i * 4;
    lut[base] = Math.round(left.r + (right.r - left.r) * smoothT);
    lut[base + 1] = Math.round(left.g + (right.g - left.g) * smoothT);
    lut[base + 2] = Math.round(left.b + (right.b - left.b) * smoothT);
    lut[base + 3] = 255;
  }

  lutCache.set(palette, lut);
  return lut;
}

export function sampleSmoothColor(
  lut: Uint8ClampedArray,
  escaped: boolean,
  smoothValue: number,
  outRgba: Uint8ClampedArray,
  offset: number
): void {
  if (!escaped) {
    // Interior of the Mandelbrot / Julia set rendered in matte charcoal (#111312)
    outRgba[offset] = 17;
    outRgba[offset + 1] = 19;
    outRgba[offset + 2] = 18;
    outRgba[offset + 3] = 255;
    return;
  }

  // Logarithmic cyclic mapping keeps color bands visually balanced at both 1x and 1e12x zoom
  const cycle = (((Math.log2(Math.max(1, smoothValue + 1)) * 0.34) % 1) + 1) % 1;
  const lutIdx = Math.min(LUT_SIZE - 1, Math.floor(cycle * LUT_SIZE)) * 4;

  outRgba[offset] = lut[lutIdx]!;
  outRgba[offset + 1] = lut[lutIdx + 1]!;
  outRgba[offset + 2] = lut[lutIdx + 2]!;
  outRgba[offset + 3] = 255;
}
