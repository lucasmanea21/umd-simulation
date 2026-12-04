/**
 * Debug-only `?fx=` switches (comma-separated), parsed once at startup. Used for profiling and A/B captures;
 * there is no UI. Each switch is read when a material or pass is built, so it costs nothing per frame.
 *
 *   nopost      medium/high: render straight to the canvas (no finish pass)
 *   noshadow    no real-time sun shadows (medium mask / high shadow map)
 *   noao, nobloom, nograde   high finish pieces / colour grade
 *   noskyfx     medium: pre-overhaul gradient sky (no physical day sky)
 *   noclouds    no cloud layer in the sky dome
 *   noenv       high: no PMREM environment from the sky dome
 *   envslow     high: re-capture the environment only after the sun moves 8° (default 2°)
 *   norelief    medium: no brick normal relief on facades
 *   noglass     no sky reflection term on facade windows and kit glass
 *   nowater     flat water: no ripples, glints or second sky lookup (ponds and fountains)
 *   nowind      no tree wind in the vertex shader
 *   nograss     no lawn patch noise / grain on the grass areas
 *   nosheen     no sun sheen on pavement ribbons
 *   nodegrade / degrade   force the auto-downgrade ladder off / on
 */
const raw = typeof location === 'undefined' ? '' : new URLSearchParams(location.search).get('fx') ?? '';
export const fx: ReadonlySet<string> = new Set(raw.split(',').map((s) => s.trim()).filter(Boolean));
