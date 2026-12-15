import type { ComplexPoint, PresetId, Viewport } from "./types";

export const BASE_SPAN_X = 3.5;

/** Minimum reliable IEEE-754 float64 horizontal span before mantissa exhaustion */
export const MIN_FLOAT64_SPAN_X = 1e-13;
export const MAX_SPAN_X = 14.0;

export const PRESET_VIEWPORTS: Record<
  PresetId,
  { viewport: Viewport; recommendedIterations: number }
> = {
  overview: {
    viewport: { centerX: -0.75, centerY: 0.0, spanX: 3.5 },
    recommendedIterations: 300,
  },
  seahorse: {
    viewport: { centerX: -0.7453, centerY: 0.1127, spanX: 0.0065 },
    recommendedIterations: 750,
  },
  elephant: {
    viewport: { centerX: 0.281717921930775, centerY: 0.5771052841488505, spanX: 0.00025 },
    recommendedIterations: 1500,
  },
  spiral: {
    viewport: { centerX: -0.7746806106269039, centerY: -0.1374168856037867, spanX: 0.00012 },
    recommendedIterations: 1500,
  },
  minibrot: {
    viewport: { centerX: -1.768778833, centerY: -0.0017389, spanX: 0.00004 },
    recommendedIterations: 1500,
  },
};

export function computeSpanY(spanX: number, width: number, height: number): number {
  if (width <= 0 || height <= 0) return spanX;
  return (spanX * height) / width;
}

/**
 * Maps pixel coordinate `(px, py)` on a `width x height` canvas to complex plane `(re, im)`.
 * Preserves 1:1 aspect ratio so circular bulbs never stretch on widescreen viewports.
 */
export function pixelToComplex(
  px: number,
  py: number,
  width: number,
  height: number,
  viewport: Viewport
): ComplexPoint {
  const spanY = computeSpanY(viewport.spanX, width, height);
  const normX = width > 0 ? px / width - 0.5 : 0;
  const normY = height > 0 ? py / height - 0.5 : 0;
  return {
    re: viewport.centerX + normX * viewport.spanX,
    im: viewport.centerY + normY * spanY,
  };
}

/**
 * Zooms in (`factor < 1`) or out (`factor > 1`) while keeping the complex coordinate
 * currently beneath `(anchorPx, anchorPy)` pinned stationary on screen.
 */
export function zoomAtPixel(
  viewport: Viewport,
  anchorPx: number,
  anchorPy: number,
  width: number,
  height: number,
  factor: number
): Viewport {
  const anchorBefore = pixelToComplex(anchorPx, anchorPy, width, height, viewport);
  const newSpanX = Math.max(
    MIN_FLOAT64_SPAN_X,
    Math.min(MAX_SPAN_X, viewport.spanX * factor)
  );
  const newSpanY = computeSpanY(newSpanX, width, height);

  const normX = width > 0 ? anchorPx / width - 0.5 : 0;
  const normY = height > 0 ? anchorPy / height - 0.5 : 0;

  return {
    centerX: anchorBefore.re - normX * newSpanX,
    centerY: anchorBefore.im - normY * newSpanY,
    spanX: newSpanX,
  };
}

/** Pans viewport by pixel displacement `(deltaPx, deltaPy)` */
export function panByPixels(
  viewport: Viewport,
  deltaPx: number,
  deltaPy: number,
  width: number,
  height: number
): Viewport {
  if (width <= 0 || height <= 0) return viewport;
  const spanY = computeSpanY(viewport.spanX, width, height);
  return {
    centerX: viewport.centerX - (deltaPx / width) * viewport.spanX,
    centerY: viewport.centerY - (deltaPy / height) * spanY,
    spanX: viewport.spanX,
  };
}

/** Computes a new aspect-preserving viewport framing a user-dragged selection box */
export function boxZoomViewport(
  viewport: Viewport,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  height: number
): Viewport {
  const minX = Math.max(0, Math.min(x1, x2));
  const maxX = Math.min(width, Math.max(x1, x2));
  const minY = Math.max(0, Math.min(y1, y2));
  const maxY = Math.min(height, Math.max(y1, y2));

  const boxW = maxX - minX;
  const boxH = maxY - minY;
  if (boxW < 6 || boxH < 6) {
    return viewport;
  }

  const centerComplex = pixelToComplex(
    (minX + maxX) / 2,
    (minY + maxY) / 2,
    width,
    height,
    viewport
  );

  const scaleRatio = Math.max(boxW / width, boxH / height);
  const newSpanX = Math.max(MIN_FLOAT64_SPAN_X, viewport.spanX * scaleRatio);

  return {
    centerX: centerComplex.re,
    centerY: centerComplex.im,
    spanX: newSpanX,
  };
}

export function getMagnification(viewport: Viewport): number {
  return BASE_SPAN_X / viewport.spanX;
}
