import { renderFractalBand } from "./fractal-math";
import type { BandRenderJob } from "./types";

declare const self: DedicatedWorkerGlobalScope;

self.onmessage = (event: MessageEvent<BandRenderJob>): void => {
  const result = renderFractalBand(event.data);
  self.postMessage(result, [result.rgbaBuffer]);
};
