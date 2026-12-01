// Each decision uses a full sampling window. Recovery needs two fast windows, so a
// temporary pause or the time spent reallocating the framebuffer cannot drive oscillation.
export function createAdaptiveScale(base: number, presets: readonly number[], enabled: boolean, apply: (ratio: number) => void) {
  const steps = [base, ...presets.filter((step) => step < base)];
  let index = 0, elapsed = 0, frames = 0, fastWindows = 0;
  return {
    get ratio() { return steps[index]; },
    tick(dt: number) {
      if (!enabled) return;
      elapsed += dt;
      frames++;
      if (elapsed < 0.6 || frames < 3) return;
      const avg = elapsed / frames;
      elapsed = frames = 0;
      fastWindows = avg < 0.023 ? fastWindows + 1 : 0;
      const next = avg > 0.031 ? Math.min(steps.length - 1, index + 1)
        : fastWindows >= 2 ? Math.max(0, index - 1) : index;
      if (next === index) return;
      index = next;
      fastWindows = 0;
      apply(steps[index]);
    },
  };
}
