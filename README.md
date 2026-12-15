# game-mandelbrot

Multi-threaded HTML5 Canvas Mandelbrot and Julia Set fractal exploration engine written in strict TypeScript, featuring parallel Web Worker scanline scheduling, two-pass progressive rendering, $O(1)$ analytic cardioid/bulb interior rejection, Brent's orbit periodicity detection, and smooth renormalized coloring.

Live Demo: `https://jmjlabs.github.io/game-mandelbrot/`

---

## System Intention & Functional Specification

The engineering goal of `game-mandelbrot` is to build an interactive, zero-dependency complex-plane fractal renderer capable of real-time 60 fps panning and deep magnification without blocking the browser UI thread:

1. **Aspect-Ratio-Preserving Complex-Plane Viewport:** Maps discrete Canvas pixels $(p_x, p_y) \in [0, W) 	imes [0, H)$ onto $c = 	ext{Re} + i\,	ext{Im}$ centered on `(-0.75, 0.0)` with initial real span `3.5`, preserving 1:1 isotropic scaling across arbitrary aspect ratios.
2. **Escape-Time Kernel with Analytic & Cycle Optimizations:** Evaluates $z_{n+1} = z_n^2 + c$ up to configurable iteration ceilings (`150`–`3000`), short-circuiting Main Cardioid and Period-2 Bulb points in $O(1)$ arithmetic and trapping higher-period interior bulbs early via Brent's cycle detector.
3. **Renormalized Smooth Coloring & Precomputed LUT Palettes:** Eliminates discrete contour banding via continuous escape potential $
u = n + 1 - \log_2(\log_2 |z_n|)$ sampled against Hermite-interpolated 2048-entry RGBA lookup tables.
4. **Interactive Focal Zoom, Rubber-Band Box Zoom & Panning:** Supports cursor-anchored scroll-wheel/click zoom, `Shift + Drag` rectangular region zoom, pointer drag & arrow-key panning, curated coordinate bookmarks (Seahorse Valley, Elephant Valley, Double Spiral, Satellite Minibrot), and 1-click PNG snapshot export.
5. **Parallel Web Worker Pool & Dual Julia Orbit Mode:** Distributes horizontal scanline bands across `navigator.hardwareConcurrency` Web Workers using transferable `ArrayBuffer` zero-copy commits, renders an immediate $4 	imes 4$ coarse pass during live movement followed by a $1 	imes 1$ full-precision pass, and allows sampling any Mandelbrot coordinate (`J`) into its corresponding connected/disconnected Julia set.

---

## Architecture & Data Flow

```text
+-------------------------------+     +---------------------------------+
|   Canvas Pointer / Keyboard   |     |    Toolbar & Preset Controls    |
| (Focal Wheel, Shift-Box Zoom, |     | (Bookmarks, Max Iter, Palettes, |
|  Drag Pan, 'J' Julia Sampler) |     |  Mandelbrot <-> Julia, PNG)     |
+---------------+---------------+     +----------------+----------------+
                |                                      |
                +------------------+-------------------+
                                   |
                                   v
+---------------------------------------------------------------------------+
|               ProgressiveRenderScheduler (Job Coordinator)                |
|  - Increments monotonic jobId (cancels stale in-flight pan/zoom bands)    |
|  - Pass 1: step = 4 (1/16th pixel density instant interactive preview)    |
|  - Pass 2: step = 1 (full pixel density crisp refinement)                 |
+---------+---------------------------+---------------------------+---------+
          | postMessage(Band 0)       | postMessage(Band k)       |
          v                           v                           v
+-------------------+       +-------------------+       +-------------------+
|   Web Worker #1   |  ...  |   Web Worker #N   |       |  Main-Thread Sync |
| - Cardioid O(1)   |       | - Brent Cycle Det.|       |  Fallback (Tests) |
| - Smooth Escape   |       | - 2048-LUT Color  |       +---------+---------+
+---------+---------+       +---------+---------+                 |
          | Transferable ArrayBuffer  |                           |
          +-------------+-------------+---------------------------+
                        |
                        v
          +-------------------------------+
          |   Canvas 2D putImageData()    |
          | + Selection Overlay & HUD     |
          +-------------------------------+
```

---

## Module Responsibilities

| Module | Path | Responsibility |
| :--- | :--- | :--- |
| **Types & Contracts** | `src/types.ts` | Complex coordinate schemas, viewport descriptors, worker job/result payloads, and palette/preset identifiers. |
| **Viewport Transforms** | `src/viewport.ts` | Isotropic pixel-to-complex projection, cursor-pinned focal zoom math, drag panning, box-zoom framing, and IEEE-754 float64 span clamping. |
| **Fractal Math Kernel** | `src/fractal-math.ts` | $O(1)$ cardioid/period-2 bulb test, Brent's power-of-two periodicity detector, Mandelbrot & Julia escape kernels, and tiled scanline band renderer. |
| **Palette LUT Engine** | `src/palette.ts` | Smoothstep-interpolated 2048-slot cyclic RGBA lookup table generator and logarithmic continuous color mapper. |
| **Web Worker Entry** | `src/worker.ts` | Dedicated worker message handler executing `renderFractalBand` and returning zero-copy transferable `ArrayBuffer` slices. |
| **Render Scheduler** | `src/scheduler.ts` | Multi-worker pool lifecycle, `2 * cores` horizontal load-balancing partitioning, monotonic `jobId` cancellation, and two-pass coarse-to-fine dispatch. |
| **UI & Interaction** | `src/main.ts` | Dual-canvas pointer/wheel/box-zoom controller, live complex coordinate & magnification HUD, Julia seed toggle, and PNG exporter. |

---

## Design Decisions & Trade-offs

1. **Analytic Cardioid/Bulb Rejection + Brent's Cycle Detection vs. Raw Iteration Loops**
   - *Decision:* Test $q(q + (x - 	frac{1}{4})) \le 	frac{1}{4}y^2$ and $(x + 1)^2 + y^2 \le 	frac{1}{16}$ prior to iterating, and compare $(z_r, z_i)$ against exponentially spaced orbit checkpoints inside the loop.
   - *Trade-off:* Adds 6 floating-point multiplications before the loop, eliminating 100% of `maxIterations` work across the two largest interior regions and cutting overview render latency by $>4	imes$ at `maxIterations = 1500`.
2. **Two-Pass Coarse-to-Fine Progressive Scheduling (`step = 4` $	o$ `step = 1`)**
   - *Decision:* Evaluate 1 sample per $4 	imes 4$ pixel block on the first pass (`6.25%` of total pixels) before dispatching the full $1 	imes 1$ pass, discarding any in-flight `jobId` the instant a newer pan/zoom event arrives.
   - *Trade-off:* Adds `~6%` overhead when stationary, but delivers sub-`8 ms` visual feedback during continuous mouse-wheel zooming and panning without requiring WebGL shaders (which are restricted to single-precision `float32` and blur out around `10^5x` zoom).
3. **CPU IEEE-754 `float64` Workers vs. WebGL `float32` Fragment Shaders**
   - *Decision:* Execute double-precision `number` arithmetic across parallel Web Workers rather than GPU `highp float` shaders.
   - *Trade-off:* CPU workers compute fewer raw pixels/sec than a GPU, but IEEE-754 `float64` provides 53 bits of significand—enabling crisp magnification up to `~3.5e13x` (`spanX = 1e-13`) versus WebGL `float32` pixelation at `~5e4x`.

---

## Time & Space Complexity

| Operation | Time Complexity | Space Complexity | Notes |
| :--- | :---: | :---: | :--- |
| Cardioid & Period-2 Check | $O(1)$ | $O(1)$ | Exact algebraic inequality; zero loops. |
| Single Pixel Orbit Eval | $O(I)$ worst / $O(1)$ interior | $O(1)$ | $I = 	ext{maxIterations} \in [150, 3000]$. |
| Full Frame Parallel Render | $O(rac{W \cdot H \cdot ar{I}}{P})$ | $O(W \cdot H)$ | Partitioned across $P$ Web Workers; zero-copy buffer transfers. |
| Palette LUT Construction | $O(L)$ once | $O(L)$ | Cached $L = 2048 	imes 4 = 8	ext{ KB}$ RGBA table per palette. |

---

## Edge Cases Handled

- **IEEE-754 `float64` Mantissa Exhaustion (`spanX < 1e-13`):** Clamps deep zoom at `MIN_FLOAT64_SPAN_X = 1e-13` and surfaces an explicit `[FP64 LIMIT]` telemetry indicator rather than degenerating into `NaN` blocks or zero-width viewports.
- **Stale Worker Band Race Conditions:** Rapid scroll-wheel bursts spawn dozens of intermediate renders; tagging every request with a monotonic `jobId` ensures late-arriving worker bands from older zoom levels are dropped instead of tearing across the updated canvas.
- **Smooth Coloring Bailout Discontinuity:** Raising the bailout threshold from the textbook $|z|^2 > 4$ to $|z|^2 > 256$ ($R = 16$) suppresses higher-order $O(1/|z|^2)$ error terms in $\log_2(\log_2 |z|)$, eliminating faint seam lines between iteration bands.
- **Degenerate Tiny `Shift + Drag` Accidental Clicks:** Box-zoom gestures smaller than $6 	imes 6	ext{ px}$ are ignored so accidental `Shift + Click` micro-jitters never catapult magnification by $1000	imes$.
- **Headless / Restricted Worker Environments:** If `Worker` is unavailable (e.g., `bun test` or strict `file://` CSP), `ProgressiveRenderScheduler` transparently falls back to synchronous band execution.

---

## Usage & Verification Commands

```bash
# Install dependencies
bun install

# Typecheck strict TypeScript (zero emit)
make lint

# Run unit & integration test suite (Cardioid/Escape Math, Julia Orbits, Focal Transforms)
make test

# Build production static bundle (main.js + worker.js) into ./dist
make build

# Preview production bundle locally
make serve
```

---

## Key Engineering Learnings

- **Load Imbalance Across Horizontal Scanlines:** Because the black interior of the Mandelbrot set sits concentrated near the horizontal equator ($	ext{Im} pprox 0$), assigning 1 giant band per worker leaves middle workers busy while top/bottom workers idle; subdividing into `2 * workerCount` finer bands balances thread utilization significantly better.
- **Focal Zoom Anchor Math:** Keeping the complex coordinate under the mouse stationary during zoom requires anchoring `newCenter = anchorBefore - (px / W - 0.5) * newSpan`, making navigation into thin filaments effortless compared to naive center-only zooming.

---

## License

MIT License © 2026 Jinto Josan / jmjlabs
