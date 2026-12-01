// Minimal dynamic resolution: if frames are slow, lower the render scale a step; when there is headroom, raise it again.
// No UI. `?drs=0` disables it (fixed tier pixel ratio) for like-for-like benchmarking.
import type * as THREE from 'three';

export function createAdaptiveScale(renderer: THREE.WebGLRenderer, base: number, floor: number, enabled: boolean) {
  let ratio = base, acc = 0, frames = 0;
  const apply = () => { renderer.setPixelRatio(ratio); renderer.setSize(innerWidth, innerHeight); };
  return {
    get ratio() { return ratio; },
    tick(dt: number) {
      if (!enabled) return;
      acc += dt; frames++;
      if (acc < 0.6 || frames < 3) return;
      const avg = acc / frames; acc = 0; frames = 0;
      const next = avg > 0.042 ? Math.max(floor, ratio * 0.88) : avg < 0.024 ? Math.min(base, ratio * 1.06) : ratio;
      if (Math.abs(next - ratio) > 0.01) { ratio = next; apply(); }
    },
  };
}
