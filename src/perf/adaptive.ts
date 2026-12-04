// Each decision uses a full sampling window. Recovery needs two fast windows, so a
// temporary pause or the time spent reallocating the framebuffer cannot drive oscillation.
export function createAdaptiveScale(base: number, presets: readonly number[], enabled: boolean, apply: (ratio: number) => void) {
  const steps = [base, ...presets.filter((step) => step < base)];
  let index = 0, elapsed = 0, frames = 0, fastWindows = 0;
  return {
    get ratio() { return steps[index]; },
    get atFloor() { return !enabled || index === steps.length - 1; },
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

/**
 * After dynamic resolution has hit its floor, drop costly effects one at a time (cheapest-to-lose first) while
 * frames stay slow. One-way within a session: a feature that was too expensive once is not retried, so the
 * picture never flickers between looks. `steps` run in order; each returns a short label for diagnostics.
 * `costly` (optional) reports whether the step's effect is doing work right now; slow windows only count then.
 */
export function createFeatureLadder(steps: readonly { name: string; apply: () => void; costly?: () => boolean }[], enabled: boolean) {
  let elapsed = 0, frames = 0, slowWindows = 0, next = 0, settle = 0;
  const dropped: string[] = [];
  return {
    dropped,
    tick(dt: number, atFloor: boolean) {
      if (!enabled || next >= steps.length) return;
      // Ignore the first seconds (shader compiles, streaming) and the window after each change.
      settle += dt;
      if (settle < 4) return;
      elapsed += dt;
      frames++;
      if (elapsed < 1 || frames < 3) return;
      const avg = elapsed / frames;
      elapsed = frames = 0;
      // A step whose effect currently costs nothing (e.g. sun shadows at night) is not spent on slow frames.
      const costly = steps[next].costly?.() ?? true;
      slowWindows = costly && atFloor && avg > 1 / 22 ? slowWindows + 1 : 0;
      if (slowWindows < 4) return;
      slowWindows = 0;
      settle = 2;
      const step = steps[next++];
      step.apply();
      dropped.push(step.name);
    },
  };
}
