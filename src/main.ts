import { ProgressiveRenderScheduler } from "./scheduler";
import type { FractalMode, FractalParams, PaletteId, PresetId } from "./types";
import {
  MIN_FLOAT64_SPAN_X,
  PRESET_VIEWPORTS,
  boxZoomViewport,
  getMagnification,
  panByPixels,
  pixelToComplex,
  zoomAtPixel,
} from "./viewport";

function bootstrap(): void {
  const fractalCanvas = document.getElementById(
    "fractal-canvas"
  ) as HTMLCanvasElement | null;
  const overlayCanvas = document.getElementById(
    "overlay-canvas"
  ) as HTMLCanvasElement | null;

  const modeSelect = document.getElementById("mode-select") as HTMLSelectElement | null;
  const presetSelect = document.getElementById(
    "preset-select"
  ) as HTMLSelectElement | null;
  const paletteSelect = document.getElementById(
    "palette-select"
  ) as HTMLSelectElement | null;
  const iterSelect = document.getElementById("iter-select") as HTMLSelectElement | null;
  const exportBtn = document.getElementById("export-btn") as HTMLButtonElement | null;
  const resetBtn = document.getElementById("reset-btn") as HTMLButtonElement | null;
  const telemetry = document.getElementById("telemetry");

  if (!fractalCanvas || !overlayCanvas) {
    throw new Error("Missing fractal canvas elements");
  }

  const ctx = fractalCanvas.getContext("2d");
  const overlayCtx = overlayCanvas.getContext("2d");
  if (!ctx || !overlayCtx) {
    throw new Error("Unable to acquire 2D rendering contexts");
  }

  const width = fractalCanvas.width;
  const height = fractalCanvas.height;

  const params: FractalParams = {
    mode: "mandelbrot",
    viewport: { ...PRESET_VIEWPORTS.overview.viewport },
    maxIterations: 300,
    palette: "emerald",
    juliaSeed: { re: -0.7269, im: 0.1889 },
  };

  let cursorComplex = { re: params.viewport.centerX, im: params.viewport.centerY };
  let lastRenderMs = 0;

  const updateTelemetry = (): void => {
    if (!telemetry) return;
    const mag = getMagnification(params.viewport);
    const magStr = mag >= 1e5 ? mag.toExponential(2) : mag.toFixed(2);
    const precisionWarn =
      params.viewport.spanX <= MIN_FLOAT64_SPAN_X * 4 ? " [FP64 LIMIT]" : "";
    const timingStr = lastRenderMs > 0 ? ` | ${Math.round(lastRenderMs)} ms` : "";
    telemetry.textContent = `Re: ${cursorComplex.re.toFixed(9)} | Im: ${cursorComplex.im.toFixed(9)} | Zoom: ${magStr}x${precisionWarn}${timingStr}`;
  };

  const scheduler = new ProgressiveRenderScheduler((result, isFinalDone, elapsedMs) => {
    const bandRows = result.endY - result.startY;
    if (bandRows <= 0) return;
    const clamped = new Uint8ClampedArray(result.rgbaBuffer);
    const imgData = new ImageData(clamped, result.width, bandRows);
    ctx.putImageData(imgData, 0, result.startY);

    if (isFinalDone) {
      lastRenderMs = elapsedMs;
      updateTelemetry();
    }
  });

  const triggerRender = (progressive = true): void => {
    scheduler.requestRender(width, height, params, progressive);
    updateTelemetry();
  };

  const clientToCanvasPx = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = fractalCanvas.getBoundingClientRect();
    const x = rect.width > 0 ? ((clientX - rect.left) / rect.width) * width : 0;
    const y = rect.height > 0 ? ((clientY - rect.top) / rect.height) * height : 0;
    return { x, y };
  };

  // Pointer interaction state: supports Click-Zoom, Drag-Pan, and Shift+Drag Box-Zoom
  let pointerDown = false;
  let boxZoomActive = false;
  let dragMoved = false;
  let startPx = 0;
  let startPy = 0;
  let lastPx = 0;
  let lastPy = 0;

  const clearOverlay = (): void => {
    overlayCtx.clearRect(0, 0, width, height);
  };

  const drawSelectionBox = (x1: number, y1: number, x2: number, y2: number): void => {
    clearOverlay();
    const rx = Math.min(x1, x2);
    const ry = Math.min(y1, y2);
    const rw = Math.abs(x2 - x1);
    const rh = Math.abs(y2 - y1);

    overlayCtx.fillStyle = "rgba(86, 194, 156, 0.16)";
    overlayCtx.fillRect(rx, ry, rw, rh);
    overlayCtx.strokeStyle = "#56C29C";
    overlayCtx.lineWidth = 1.8;
    overlayCtx.setLineDash([6, 4]);
    overlayCtx.strokeRect(rx, ry, rw, rh);
    overlayCtx.setLineDash([]);
  };

  fractalCanvas.addEventListener("contextmenu", (e) => e.preventDefault());

  fractalCanvas.addEventListener("pointerdown", (e) => {
    const pt = clientToCanvasPx(e.clientX, e.clientY);
    if (e.button === 2) {
      params.viewport = zoomAtPixel(params.viewport, pt.x, pt.y, width, height, 2.2);
      triggerRender();
      return;
    }

    if (e.button !== 0) return;
    pointerDown = true;
    dragMoved = false;
    boxZoomActive = e.shiftKey;
    startPx = pt.x;
    startPy = pt.y;
    lastPx = pt.x;
    lastPy = pt.y;
    fractalCanvas.setPointerCapture(e.pointerId);
  });

  fractalCanvas.addEventListener("pointermove", (e) => {
    const pt = clientToCanvasPx(e.clientX, e.clientY);
    cursorComplex = pixelToComplex(pt.x, pt.y, width, height, params.viewport);
    updateTelemetry();

    if (!pointerDown) return;

    const totalDist = Math.hypot(pt.x - startPx, pt.y - startPy);
    if (totalDist > 5) {
      dragMoved = true;
    }

    if (boxZoomActive) {
      drawSelectionBox(startPx, startPy, pt.x, pt.y);
    } else if (dragMoved) {
      const dx = pt.x - lastPx;
      const dy = pt.y - lastPy;
      lastPx = pt.x;
      lastPy = pt.y;
      params.viewport = panByPixels(params.viewport, dx, dy, width, height);
      triggerRender(true);
    }
  });

  fractalCanvas.addEventListener("pointerup", (e) => {
    if (!pointerDown) return;
    pointerDown = false;
    const pt = clientToCanvasPx(e.clientX, e.clientY);

    if (boxZoomActive) {
      clearOverlay();
      if (dragMoved) {
        params.viewport = boxZoomViewport(
          params.viewport,
          startPx,
          startPy,
          pt.x,
          pt.y,
          width,
          height
        );
        triggerRender();
      }
      boxZoomActive = false;
      return;
    }

    if (!dragMoved) {
      // Clean single left-click zooms in 2.2x centered on clicked complex point
      params.viewport = zoomAtPixel(params.viewport, pt.x, pt.y, width, height, 1 / 2.2);
      triggerRender();
    }
  });

  fractalCanvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const pt = clientToCanvasPx(e.clientX, e.clientY);
      const factor = e.deltaY < 0 ? 0.78 : 1.28;
      params.viewport = zoomAtPixel(params.viewport, pt.x, pt.y, width, height, factor);
      triggerRender(true);
    },
    { passive: false }
  );

  window.addEventListener("keydown", (e) => {
    const panStep = 65;
    switch (e.code) {
      case "ArrowLeft":
        e.preventDefault();
        params.viewport = panByPixels(params.viewport, panStep, 0, width, height);
        triggerRender();
        break;
      case "ArrowRight":
        e.preventDefault();
        params.viewport = panByPixels(params.viewport, -panStep, 0, width, height);
        triggerRender();
        break;
      case "ArrowUp":
        e.preventDefault();
        params.viewport = panByPixels(params.viewport, 0, panStep, width, height);
        triggerRender();
        break;
      case "ArrowDown":
        e.preventDefault();
        params.viewport = panByPixels(params.viewport, 0, -panStep, width, height);
        triggerRender();
        break;
      case "Equal":
      case "NumpadAdd":
        params.viewport = zoomAtPixel(
          params.viewport,
          width / 2,
          height / 2,
          width,
          height,
          0.7
        );
        triggerRender();
        break;
      case "Minus":
      case "NumpadSubtract":
        params.viewport = zoomAtPixel(
          params.viewport,
          width / 2,
          height / 2,
          width,
          height,
          1 / 0.7
        );
        triggerRender();
        break;
      case "KeyJ":
        if (!e.repeat) {
          if (params.mode === "mandelbrot") {
            params.juliaSeed = { ...cursorComplex };
            params.mode = "julia";
            params.viewport = { centerX: 0, centerY: 0, spanX: 3.2 };
            if (modeSelect) modeSelect.value = "julia";
          } else {
            params.mode = "mandelbrot";
            params.viewport = { ...PRESET_VIEWPORTS.overview.viewport };
            if (modeSelect) modeSelect.value = "mandelbrot";
          }
          triggerRender();
        }
        break;
    }
  });

  modeSelect?.addEventListener("change", () => {
    params.mode = modeSelect.value as FractalMode;
    params.viewport =
      params.mode === "julia"
        ? { centerX: 0, centerY: 0, spanX: 3.2 }
        : { ...PRESET_VIEWPORTS.overview.viewport };
    triggerRender();
  });

  presetSelect?.addEventListener("change", () => {
    const key = presetSelect.value as PresetId;
    const preset = PRESET_VIEWPORTS[key];
    params.mode = "mandelbrot";
    if (modeSelect) modeSelect.value = "mandelbrot";
    params.viewport = { ...preset.viewport };
    params.maxIterations = preset.recommendedIterations;
    if (iterSelect) iterSelect.value = String(params.maxIterations);
    triggerRender();
  });

  paletteSelect?.addEventListener("change", () => {
    params.palette = paletteSelect.value as PaletteId;
    triggerRender(false);
  });

  iterSelect?.addEventListener("change", () => {
    params.maxIterations = Number.parseInt(iterSelect.value, 10) || 300;
    triggerRender();
  });

  exportBtn?.addEventListener("click", () => {
    const link = document.createElement("a");
    link.download = `jmjlabs-${params.mode}-${Date.now()}.png`;
    link.href = fractalCanvas.toDataURL("image/png");
    link.click();
  });

  resetBtn?.addEventListener("click", () => {
    params.mode = "mandelbrot";
    params.viewport = { ...PRESET_VIEWPORTS.overview.viewport };
    params.maxIterations = 300;
    if (modeSelect) modeSelect.value = "mandelbrot";
    if (presetSelect) presetSelect.value = "overview";
    if (iterSelect) iterSelect.value = "300";
    triggerRender();
  });

  triggerRender();
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  bootstrap();
}
