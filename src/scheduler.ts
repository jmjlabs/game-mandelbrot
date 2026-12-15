import { renderFractalBand } from "./fractal-math";
import type { BandRenderJob, BandRenderResult, FractalParams } from "./types";

export type BandCommitCallback = (
  result: BandRenderResult,
  isFinalPassComplete: boolean,
  elapsedMs: number
) => void;

/**
 * Coordinates progressive 2-pass fractal rendering (4x4 coarse interactive pass
 * immediately followed by 1x1 full-precision pass) distributed across a Web Worker
 * pool, with automatic synchronous fallback in headless or non-Worker environments.
 */
export class ProgressiveRenderScheduler {
  private readonly workers: Worker[] = [];
  private activeJobId = 0;
  private pendingBands = 0;
  private currentStep = 1;
  private currentWidth = 0;
  private currentHeight = 0;
  private currentParams: FractalParams | null = null;
  private renderStartMs = 0;
  private readonly onBandCommit: BandCommitCallback;

  constructor(onBandCommit: BandCommitCallback, workerUrl = "./worker.js") {
    this.onBandCommit = onBandCommit;
    this.initWorkers(workerUrl);
  }

  private initWorkers(workerUrl: string): void {
    if (typeof Worker === "undefined") return;
    try {
      const concurrency =
        typeof navigator !== "undefined" && navigator.hardwareConcurrency
          ? Math.max(2, Math.min(8, navigator.hardwareConcurrency))
          : 4;

      for (let i = 0; i < concurrency; i++) {
        const w = new Worker(workerUrl, { type: "module" });
        w.onmessage = (e: MessageEvent<BandRenderResult>) => {
          this.handleWorkerResult(e.data);
        };
        w.onerror = () => {
          // Degrade gracefully to main-thread fallback if worker script fails to load
          this.terminateWorkers();
        };
        this.workers.push(w);
      }
    } catch {
      this.terminateWorkers();
    }
  }

  public terminateWorkers(): void {
    for (const w of this.workers) {
      w.terminate();
    }
    this.workers.length = 0;
  }

  public requestRender(
    width: number,
    height: number,
    params: FractalParams,
    progressive = true
  ): void {
    this.currentWidth = width;
    this.currentHeight = height;
    this.currentParams = {
      ...params,
      viewport: { ...params.viewport },
      juliaSeed: { ...params.juliaSeed },
    };
    this.renderStartMs = typeof performance !== "undefined" ? performance.now() : 0;

    const initialStep = progressive ? 4 : 1;
    this.dispatchPass(initialStep);
  }

  private dispatchPass(step: number): void {
    if (!this.currentParams) return;
    this.activeJobId += 1;
    this.currentStep = step;

    const jobId = this.activeJobId;
    const width = this.currentWidth;
    const height = this.currentHeight;
    const params = this.currentParams;

    if (this.workers.length === 0) {
      // Synchronous fallback (also used in deterministic headless integration tests)
      const res = renderFractalBand({
        jobId,
        width,
        height,
        startY: 0,
        endY: height,
        step: 1,
        params,
      });
      const elapsed =
        (typeof performance !== "undefined" ? performance.now() : 0) -
        this.renderStartMs;
      this.onBandCommit(res, true, elapsed);
      return;
    }

    // Partition height into 2 * workerCount horizontal bands to balance dense central cardioid load
    const numBands = Math.min(height, this.workers.length * 2);
    const rowsPerBand = Math.ceil(height / numBands);
    const jobs: BandRenderJob[] = [];

    for (let b = 0; b < numBands; b++) {
      const startY = b * rowsPerBand;
      const endY = Math.min(height, startY + rowsPerBand);
      if (startY >= endY) break;
      jobs.push({
        jobId,
        width,
        height,
        startY,
        endY,
        step,
        params,
      });
    }

    this.pendingBands = jobs.length;
    jobs.forEach((job, idx) => {
      const worker = this.workers[idx % this.workers.length]!;
      worker.postMessage(job);
    });
  }

  private handleWorkerResult(result: BandRenderResult): void {
    // Discard stale bands superseded by a newer pan/zoom interaction
    if (result.jobId !== this.activeJobId) {
      return;
    }

    this.pendingBands -= 1;
    const passDone = this.pendingBands <= 0;
    const isFinalPass = this.currentStep === 1;
    const elapsed =
      (typeof performance !== "undefined" ? performance.now() : 0) -
      this.renderStartMs;

    this.onBandCommit(result, passDone && isFinalPass, elapsed);

    if (passDone && !isFinalPass) {
      // Coarse 4x4 preview finished -> immediately kick off crisp 1x1 full-resolution pass
      this.dispatchPass(1);
    }
  }
}
