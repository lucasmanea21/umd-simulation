// UMD College Park – walkable true-scale world. Contract used by scripts/eval.mjs:
// window.__umd = { ready, stats(), sampleFps(ms), extra() }.
import * as THREE from 'three';
import { loadWorld } from './world';
import { Heightfield } from './heightfield';
import { buildGround } from './ground';
import { buildBuildings } from './buildings';
import { playerCollisionGrid } from './camera/orbit';
import { buildTrees, treeMaterial } from './trees';
import { roadMask } from './masks';
import { buildDetail } from './detail';
import { makeDaylight } from './sky';
import { createFacadeMaterial, installKitWindowGlow } from './materials/facade';
import { buildingTexturesReady } from './materials/buildingTextures';
import { setSurfaceLite } from './materials/lite';
import { createAdaptiveScale, createFeatureLadder } from './perf/adaptive';
import { createFxaa } from './post/fxaa';
import { createFinish, type Grade } from './post/finish';
import { createGroundMaterials } from './materials/ground';
import { bakeGroundShadows } from './perf/ground-shadows';
import { stabilizeTerrain } from './perf/terrain';
import { Player } from './player';
import { simTime } from './clock';
import { locationIndex } from './location';
import { UI } from './ui';
import { showStyleProvenance } from './style';
import { createLandmarks } from './landmarks';
import { Nav } from './nav';
import { installTouch } from './input/touch';
import { coarsePointer, mobileLayout } from './input/touch-device';
import { readQuality } from './perf/quality';
import { createSunShadows, SHADOW_PRESETS } from './perf/shadows';
import { buildNpc } from './npc'; // --- NPCs ---
import { fx } from './perf/fx';
import { installChat } from './chat';
import { installFun } from './fun';
import { installAnalytics } from './analytics';

installAnalytics();

declare global {
  interface Window {
    __umd?: {
      ready: boolean;
      stats: () => { drawCalls: number; triangles: number; geometries: number; textures: number };
      sampleFps: (ms: number) => Promise<number>;
      extra: () => Record<string, unknown>;
      error?: string;
    };
  }
}

const params = new URLSearchParams(location.search);
const quality = readQuality(params.get('q'));
setSurfaceLite(true, quality.name === 'high');
const debugFly = params.get('fly') === '1';
const ui = new UI(params.get('fps') === '1', debugFly);
let frames = 0;
let renderer: THREE.WebGLRenderer;
let extra: Record<string, unknown> = {};

window.__umd = {
  ready: false,
  stats: () => ({ drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures }),
  sampleFps: (ms: number) => new Promise((resolve) => { const f0 = frames, t0 = performance.now(); setTimeout(() => resolve(((frames - f0) * 1000) / (performance.now() - t0)), ms); }),
  extra: () => extra,
};

async function main() {
  const container = document.getElementById('app')!;
  const aa = params.get('aa');
  const canvas = document.createElement('canvas');
  // Medium and high render the scene into a (multisampled) display-space target and finish in a post pass
  // (AA filter, grade, and on high AO + bloom). The output quad needs one sample and no depth.
  // `?fx=nopost` renders straight to the canvas (debug toggle, see perf/fx.ts).
  const postTarget = (quality.name === 'med' || quality.name === 'high') && !fx.has('nopost');
  const context = canvas.getContext('webgl2', {
    alpha: false, depth: !postTarget, stencil: !postTarget,
    antialias: quality.antialias && aa !== 'off' && aa !== 'fxaa' && !postTarget,
  });
  try { if (!context) throw new Error('no webgl context'); renderer = new THREE.WebGLRenderer({ canvas, context }); } catch (e) { // no WebGL: say so clearly instead of a blank page
    ui.noWebGL(); window.__umd!.error = 'WebGL is not available'; (window.__umd as any).webgl = false; console.warn('WebGL unavailable:', e); return;
  }
  (window.__umd as any).webgl = true;
  renderer.info.autoReset = false; // Include shadow-pass submissions in the frame counters.
  const dpr = window.devicePixelRatio || 1;
  const baseRatio = Math.min(quality.name === 'mobile' ? Math.max(1, dpr) : dpr, quality.pixelRatio);
  const resize = (ratio: number) => {
    renderer.setDrawingBufferSize(innerWidth, innerHeight, ratio);
    Object.assign(renderer.domElement.style, { width: `${innerWidth}px`, height: `${innerHeight}px` });
  };
  const adapt = createAdaptiveScale(baseRatio, quality.scales, params.get('drs') !== '0', resize);
  const msaa = postTarget ? aa !== 'off' && aa !== 'fxaa' && renderer.capabilities.maxSamples > 0 : context.getContextAttributes()?.antialias === true;
  const useFxaa = () => aa === 'fxaa' || (aa !== 'off' && (!msaa || adapt.ratio < 1.5));
  // Medium's multisampled scene has already resolved its geometry edges.
  const fastFxaa = quality.name === 'low' || quality.name === 'mobile' || (quality.name === 'med' && msaa);
  // `?fx=` debug toggles: see perf/fx.ts.
  const finish = postTarget ? createFinish(renderer, {
    msaa, fast: fastFxaa, ao: quality.name === 'high' && !fx.has('noao'), bloom: quality.name === 'high' && !fx.has('nobloom'),
  }) : undefined;
  const fxaa = postTarget || aa === 'off' ? undefined : createFxaa(renderer, msaa, fastFxaa);
  resize(baseRatio);
  container.appendChild(renderer.domElement);

  const world = await loadWorld();
  await buildingTexturesReady(); // CC0 building textures (loading since import) must be resident before the first frame
  ui.progress('Building the campus…'); await new Promise<void>((r) => { requestAnimationFrame(() => r()); setTimeout(r, 60); });
  const hf = new Heightfield(world.terrain);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.3, quality.far);
  const { sky, sun, sunDir, keyDirection, daylight, colors, setTime, animate: animateSky } = makeDaylight(
    renderer, scene, quality.fog, quality.name === 'high' ? 2 : quality.name === 'low' ? 0 : 1, quality.name === 'high',
  );
  let clock = simTime();
  let lighting = setTime(clock.date);
  // Colour grade follows the light: a gentle s-curve and saturation lift by day, almost none at night
  // (the art-directed night palette must not get darker), warm in golden hour.
  const grade: Grade = { contrast: 0, saturation: 1, vignette: 0, warmth: 0, bloom: 0, ao: 0 };
  const updateGrade = () => {
    const d = lighting.daylight, g = lighting.goldenHour;
    Object.assign(grade, {
      contrast: fx.has('nograde') ? 0 : 0.16 * d,
      saturation: fx.has('nograde') ? 1 : 1 + 0.1 * d,
      vignette: fx.has('nograde') ? 0 : 0.12,
      warmth: fx.has('nograde') ? 0 : 0.03 * g * lighting.goldenUp - 0.01 * (1 - d),
      bloom: 0.16 + 0.34 * (1 - d),
      ao: 0.55 + 0.15 * d,
    });
  };
  updateGrade();
  const shadows = quality.shadows && !fx.has('noshadow')
    ? createSunShadows(renderer, scene, sun, keyDirection, SHADOW_PRESETS[quality.name === 'high' ? 'high' : 'med'], (x, z) => hf.heightAt(x, z)) : undefined;
  if (shadows) scene.add(sun.target);

  // High receives shadows per pixel everywhere. Medium keeps its cheap vertex-lit programs: its sun shadows arrive
  // through the ground's shadow-mask lookup (see perf/shadows.ts), so walls and props cast but do not receive.
  const vertexLight = quality.name === 'high' ? undefined : { ...daylight, terrainOnly: quality.name === 'med' };
  const wallsReceive = !!shadows?.dynamic;
  const facadeLight = wallsReceive ? { ...daylight, uniforms: undefined } as unknown as typeof daylight : daylight;
  const near: [number, number] = quality.name === 'high' ? [40, 100] : quality.name === 'med' ? [18, 45] : [12, 30];
  const groundMaterials = createGroundMaterials(colors, quality.name !== 'high', near, daylight.night, vertexLight);
  const wallMat = createFacadeMaterial(colors, quality.name, false, facadeLight);
  const kitMat = createFacadeMaterial(colors, quality.name, true, facadeLight);
  // Light through the leaves is a high-tier extra.
  const treeMat = treeMaterial(quality.name === 'high' ? daylight.night.daylight : undefined);

  const ground = buildGround(world, hf, groundMaterials, quality);
  const updateGround = stabilizeTerrain(ground, quality);
  ground.meshes.forEach((m) => scene.add(m));
  const lm = createLandmarks(world, hf, quality, kitMat); // matching + height overrides before meshing
  const bld = buildBuildings(world, hf, wallMat, quality, lm.skip, roadMask(world), lm.facadeOverrides);
  bld.meshes.forEach((m) => { m.castShadow = quality.shadows; m.receiveShadow = wallsReceive; scene.add(m); });
  lm.finish(bld.geom, bld.meshes, kitMat, bld.crowns); scene.add(lm.root);
  const litKitMaterials = installKitWindowGlow(lm.root, daylight.night, quality.name === 'high');
  for (const collider of bld.colliders) {
    if (lm.skip.has(collider.b.idx)) collider.topY = bld.geom.get(collider.b.idx)?.topY ?? collider.topY;
  }
  const grid = playerCollisionGrid(bld.colliders);
  // Spawn on McKeldin Mall facing west. Resolve all standing points before placing trees.
  const player = new Player(camera, renderer.domElement, hf, grid, (l) => ui.setLocked(l), params.get('cam'), debugFly);
  scene.add(player.avatarRoot);
  // Chat: on phones the input replaces the inspect panel so the two never overlap.
  const chat = installChat(player, () => { if (mobileLayout()) { ui.hideInspect(); ui.onInspectClose?.(); } });
  player.spawn(0, 0, Math.PI / 2);
  const nav = new Nav(world, lm, grid, player);
  const trees = buildTrees(world, hf, grid, treeMat, quality, nav.spots);
  trees.meshes.forEach((m) => scene.add(m));
  const detail = buildDetail(world, hf, grid, quality, bld.markers, nav.spots, daylight.night); scene.add(detail.root);
  if (shadows) {
    // Static scenery casts and receives; flat decals and see-through parts stay out of the shadow pass.
    const opaque = (m: THREE.Material | THREE.Material[]) => (Array.isArray(m) ? m : [m]).every((x) => !x.transparent && !x.polygonOffset && x.colorWrite);
    const enlist = (root: THREE.Object3D, receive: boolean) => root.traverse((o) => {
      if (!(o as THREE.Mesh).isMesh) return;
      const mesh = o as THREE.Mesh;
      if (!opaque(mesh.material)) return;
      mesh.castShadow = true; mesh.receiveShadow = receive;
    });
    enlist(lm.root, wallsReceive);
    enlist(detail.root, wallsReceive);
    if (shadows.dynamic) enlist(player.avatarRoot, true);
  }
  const groundShadows = bakeGroundShadows(world, hf, bld.geom, trees.records, detail.contactShadows, sunDir, quality.shadows, detail.lampPools);
  groundMaterials.setShadows(groundShadows);
  shadows?.setBaked(groundShadows);
  // Medium: by day the ground reads the camera-following sun mask; at night the baked campus mask (lamp pools).
  let groundMask = false;
  const applyGroundMask = () => {
    const use = !!shadows?.mask && shadows.active;
    if (!use && !groundMask) return;
    groundMask = use;
    groundMaterials.setShadows(use ? { ...groundShadows, ...shadows!.mask! } as unknown as typeof groundShadows : groundShadows);
  };
  const bakedSun = sunDir.clone();
  const updateShadowStrength = () => {
    const above = THREE.MathUtils.smoothstep(lighting.sunAltitude, -1, 10);
    const aligned = THREE.MathUtils.smoothstep(bakedSun.dot(sunDir), Math.cos(9 * Math.PI / 180), Math.cos(4 * Math.PI / 180));
    groundMaterials.setShadowStrength(above * (groundShadows.directional ? aligned : 1));
    // No forced refresh on routine clock ticks: the mask re-renders by itself once the sun has turned 0.2°
    // (perf/shadows.ts), instead of drawing the scene twice every two seconds on the live clock.
    if (shadows) { shadows.setSunUp(lighting.sunAltitude > 2); applyGroundMask(); }
  };
  updateShadowStrength();
  // Auto-downgrade: once dynamic resolution is at its floor and frames stay slow, drop effects one by one.
  // Automated browsers (navigator.webdriver) keep the tier's full look so tests and screenshots are deterministic.
  const ladder = createFeatureLadder([
    ...(finish?.features.bloom ? [{ name: 'bloom', apply: () => finish.setFeature('bloom', false) }] : []),
    ...(finish?.features.ao ? [{ name: 'ao', apply: () => finish.setFeature('ao', false) }] : []),
    // The sun shadow pass does no work at night, so slow night frames must not spend this step.
    ...(shadows ? [{ name: 'shadows', apply: () => { shadows.setEnabled(false); applyGroundMask(); }, costly: () => shadows.active }] : []),
  ], fx.has('degrade') || (!navigator.webdriver && !fx.has('nodegrade')));
  const spawnedBy = nav.applyParams(params);
  // --- NPCs --- students, bikes, cars, buses (src/npc); `?npc=off` disables
  const npc = buildNpc(world, hf, grid, quality, params); scene.add(npc.root);
  renderer.domElement.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse' || coarsePointer() || nav.open) return;
    if (!player.locked) player.lock(); else if (!player.moving) inspect();
  });
  installTouch(player, renderer.domElement, nav, (x, y) => inspect(2 * x / innerWidth - 1, 1 - 2 * y / innerHeight));
  const fun = installFun(scene, player, camera, hf, grid, debugFly); // emotes, snowballs, tag, colours
  addEventListener('keydown', (e) => { if (e.code === 'KeyE' && !nav.open && !(e.target instanceof HTMLInputElement)) inspect(); });

  // picking: ray against merged building meshes, face -> building via the `bid` vertex attribute
  const ray = new THREE.Raycaster(); ray.far = 400;
  const outline = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffd23f, fog: false })); outline.frustumCulled = false; outline.visible = false; scene.add(outline);
  const selectedOutline = (idx: number) => {
    const b = world.buildings[idx], g = bld.geom.get(idx); if (!g) return;
    const pts: number[] = [];
    for (const p of b.polys) for (const r of [p.outer, ...p.holes]) for (let i = 0; i < r.length; i += 2) {
      const j = (i + 2) % r.length;
      pts.push(r[i], g.baseY + 0.1, r[i + 1], r[j], g.baseY + 0.1, r[j + 1], r[i], g.topY, r[i + 1], r[j], g.topY, r[j + 1], r[i], g.baseY + 0.1, r[i + 1], r[i], g.topY, r[i + 1]);
    }
    outline.geometry.dispose(); outline.geometry = new THREE.BufferGeometry(); outline.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); outline.visible = true;
  };
  ui.onInspectClose = () => { outline.visible = false; };
  function inspect(x = 0, y = 0): number | null {
    camera.updateMatrixWorld();
    bld.update(camera);
    ray.setFromCamera(new THREE.Vector2(x, y), camera);
    const h = [...ray.intersectObjects(bld.meshes, false), ...ray.intersectObjects(lm.pickables, true)].sort((p, q) => p.distance - q.distance)[0];
    const dh = detail.raycast(ray), th = trees.raycast(ray);
    if (th && (!h || th.distance < h.distance) && (!dh || th.distance < dh.distance)) { outline.visible = false; ui.showDetail(th.item, th.distance); return null; }
    if (dh && (!h || (dh.distance < h.distance && dh.item.kind !== 'entrance'))) { outline.visible = false; ui.showDetail(dh.item, dh.distance); return null; }
    if (!h) { outline.visible = false; if (mobileLayout()) ui.hideInspect(); else ui.showInspect(null); return null; }
    const r = lm.resolve(h);
    if (r.prop) { outline.visible = false; ui.showProp(r.prop.match, r.prop.label, { distance: h.distance }, lm.photo.byLandmark.get(r.prop.match.landmark.id)); return null; }
    const idx = r.idx ?? (h.object as THREE.Mesh).geometry.getAttribute('bid').getX(h.face!.a);
    selectedOutline(idx);
    const building = world.buildings[idx];
    const parent = building.parent != null ? world.buildings.find((item) => item.id === building.parent) : undefined;
    ui.showInspect(building, { distance: h.distance }, lm.info(building), parent);

    const photo = lm.photoFor(world.buildings[idx]);
    if (!photo) showStyleProvenance(world.buildings[idx], lm.styles.assignments.get(idx));
    ui.showFacadeProvenance(world.buildings[idx], bld.info.get(idx), photo);
    return idx;
  }

  addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); resize(adapt.ratio); });

  const renderFrame = () => {
    camera.updateMatrixWorld();
    sky.position.copy(camera.position);
    groundMaterials.setWaterTime(performance.now() * 0.001);
    updateGround(camera);
    lm.update(camera);
    trees.update(camera);
    detail.update(camera);
    bld.update(camera);
    animateSky(performance.now() * 0.001);
    if (shadows?.update(camera)) applyGroundMask();
    renderer.info.reset();
    const filterEdges = useFxaa();
    if (finish) finish.render(scene, camera, filterEdges, grade);
    else if (fxaa && filterEdges) fxaa(scene, camera, filterEdges);
    else renderer.render(scene, camera);
  };
  const findLocation = locationIndex(world);
  let nextLight = 0;
  let nextLocation = 0;
  const updateLocation = (now: number) => {
    if (now < nextLocation) return;
    nextLocation = now + 250;
    const location = findLocation(player.pos.x, player.pos.z);
    extra.location = location;
    ui.setLocation(location, clock.date);
  };
  let updateNet: ((now: number) => void) | undefined;
  let last = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now(), dt = Math.min(0.25, (now - last) / 1000); last = now;
    frames++; adapt.tick(dt); ladder.tick(dt, adapt.atFloor); player.update(dt); fun.update(now, dt); nav.update(); ui.tick(); chat.update(now);
    updateNet?.(now); npc.update(dt, camera, player.pos); // --- NPCs ---
    if (now >= nextLight) {
      nextLight = now + 2000;
      const next = simTime();
      if (next.date.getTime() !== clock.date.getTime()) {
        clock = next;
        lighting = setTime(clock.date);
        extra.lighting = lighting;
        updateShadowStrength();
        updateGrade();
      }
    }
    updateLocation(now);
    renderFrame();
  });

  const lenKm = (pts: number[]) => { let l = 0; for (let i = 2; i < pts.length; i += 2) l += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]); return l / 1000; };
  void lenKm;
  extra = {
    quality: quality.name, shadowBakeMs: groundShadows.ms, shadowBytes: groundShadows.bytes, msaa, aaMode: aa ?? 'auto', buildings: bld.rendered, inferredHeights: bld.inferred, roadsKm: Math.round(ground.roadsKm * 100) / 100, pathsKm: Math.round(ground.pathsKm * 100) / 100,
    trees: trees.count, osmTrees: trees.osmCount, scatteredTrees: trees.scattered, terrainRes: world.terrain.res, terrainGrid: `${world.terrain.nx}x${world.terrain.nz}`,
    worldBytes: world.bytes, worldBytesUncompressed: world.bytesUncompressed, terrainTris: ground.terrainTris, overlayTris: ground.overlayTris, buildingTris: bld.tris,
    campusStyles: lm.styles.summary, species: trees.species, photoMatched: { buildings: lm.photo.byBuilding.size, photos: new Set([...lm.photo.byBuilding.values()].flatMap((e) => e.photos.map((p) => p.title))).size, entries: new Set([...lm.photo.byBuilding.values()]).size }, facadeStats: bld.stats, textures: ['brick', 'stone', 'shingle', 'flat roof', 'grass', 'paver', 'concrete', 'asphalt'],
    detail: detail.summary(), brickPaths: ground.brickPaths, lighting, litKitMaterials, lampPools: detail.lampPools.length,
    landmarks: lm.match.counts, landmarkHeightOverrides: lm.heightOverrides, kitFacades: lm.facades.length, kitWings: lm.facades.reduce((n, f) => n + f.wings, 0), venues: lm.venues.length, props: lm.props.length,
    spawnedBy, spawn: { x: player.pos.x, y: Math.round(player.pos.y * 100) / 100, z: player.pos.z },
  };
  Object.defineProperty(extra, 'npc', { get: npc.stats, enumerable: true }); // --- NPCs --- live counts
  Object.defineProperty(extra, 'gfx', {
    enumerable: true,
    get: () => ({ shadows: shadows ? { ...shadows.stats(), active: shadows.active } : null, post: finish ? { ...finish.features } : null, dropped: ladder.dropped, grade }),
  });
  nextLight = performance.now() + 2000;
  updateLocation(performance.now());
  ui.ready(true);
  window.__umd!.ready = true;
  if (params.get('mp') !== 'off') requestAnimationFrame(() => {
    void import('./net').then(({ initNet }) => { updateNet = initNet(params, scene, player, chat, fun); }).catch(() => {});
  });
  // test hook for headless checks
  // coarse numeric look at the framebuffer (no screenshots): renders and returns a cols x rows grid of average RGB
  const sampleGrid = (cols: number, rows: number) => {
    renderFrame();
    const gl = renderer.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, buf = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    const out: number[][][] = [];
    for (let r = 0; r < rows; r++) { const row: number[][] = []; for (let c = 0; c < cols; c++) {
      let R = 0, G = 0, B = 0, n = 0;
      for (let y = Math.floor(((rows - 1 - r) * h) / rows); y < Math.floor(((rows - r) * h) / rows); y += 4) for (let x = Math.floor((c * w) / cols); x < Math.floor(((c + 1) * w) / cols); x += 4) { const i = (y * w + x) * 4; R += buf[i]; G += buf[i + 1]; B += buf[i + 2]; n++; }
      row.push([Math.round(R / n), Math.round(G / n), Math.round(B / n)]); } out.push(row); }
    return out;
  };
  (window as any).__umdDebug = { trees, adapt, useFxaa, renderer, shadows, finish, groundMaterials, nav, ui, sampleGrid, player, world, inspect, scene, camera, grid, hf, lm, detail, bld, sky, pickDetail: () => { camera.updateMatrixWorld(); ray.setFromCamera(new THREE.Vector2(0, 0), camera); return detail.raycast(ray)?.item ?? null; }, npc: npc.debug, chat: chat.debug, fun: fun.debug };
}

main().catch((e) => { console.error(e); ui.failed(String(e?.message ?? e)); if (window.__umd) window.__umd.error = String(e?.message ?? e); });
