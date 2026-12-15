export type FractalMode = "mandelbrot" | "julia";
export type PaletteId = "emerald" | "monochrome" | "copper" | "deepsea";
export type PresetId = "overview" | "seahorse" | "elephant" | "spiral" | "minibrot";

export interface ComplexPoint {
  re: number;
  im: number;
}

export interface Viewport {
  centerX: number;
  centerY: number;
  /** Complex-plane horizontal span across the canvas width (default 3.5 for [-2.5, 1.0]) */
  spanX: number;
}

export interface FractalParams {
  mode: FractalMode;
  viewport: Viewport;
  maxIterations: number;
  palette: PaletteId;
  juliaSeed: ComplexPoint;
}

export interface EscapeSample {
  escaped: boolean;
  iterations: number;
  /** Continuous smooth escape value in [0, maxIterations] */
  smoothValue: number;
}

export interface BandRenderJob {
  jobId: number;
  width: number;
  height: number;
  startY: number;
  endY: number;
  step: number; // 1 = full resolution, 4 = coarse interactive preview
  params: FractalParams;
}

export interface BandRenderResult {
  jobId: number;
  width: number;
  startY: number;
  endY: number;
  step: number;
  rgbaBuffer: ArrayBuffer;
}
