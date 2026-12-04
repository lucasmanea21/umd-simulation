// NPC layer: students walking between buildings, cyclists, cars and campus buses, with time-of-day density.
// Draw calls: at most 6 (students near/animated, students mid/static, bikes, two car bodies, bus). `?npc=off` disables all.
import * as THREE from 'three';
import type { World } from '../world';
import type { Heightfield } from '../heightfield';
import type { CollisionGrid } from '../buildings';
import type { Quality } from '../perf/quality';
import { buildPedGraph, buildVehGraph } from './graph';
import { WalkerSystem } from './walkers';
import { VehicleSystem, type Car } from './vehicles';
import { InstancedNpcs, bikeGeometry, busGeometry, carGeom, npcMaterial, npcUniforms, personGeometry } from './meshes';
import { simTime } from './clock';
import { busesPerRoute, carDensity, nightFactor, studentDensity } from './schedule';

const CAPS = {
  low: { students: 200, cars: 40, bikes: 10, draw: 180, anim: 40, carDraw: 220, hubs: 18 },
  mobile: { students: 200, cars: 40, bikes: 10, draw: 180, anim: 40, carDraw: 220, hubs: 18 },
  med: { students: 400, cars: 80, bikes: 20, draw: 250, anim: 60, carDraw: 300, hubs: 26 },
  high: { students: 650, cars: 120, bikes: 30, draw: 300, anim: 80, carDraw: 360, hubs: 32 },
} as const;
// ASSUMPTIONS (SOURCES.md): plausible Shuttle-UM-style loops over named campus roads, not the published timetable.
const BUS_ROUTES: { name: string; wps: [string, number, number][] }[] = [
  { name: 'Campus Dr – Regents Dr – Stadium Dr loop', wps: [['Campus Drive', -600, 122], ['Campus Drive', 159, -188], ['Regents Drive', 140, -431], ['Stadium Drive', 16, -520], ['Stadium Drive', -416, -614]] },
  { name: 'Campus Dr – Paint Branch Dr – Regents Dr loop', wps: [['Campus Drive', -157, -182], ['Campus Drive', 607, -292], ['Paint Branch Drive', 434, -567], ['Regents Drive', 139, -606], ['Regents Drive', 144, -261]] },
];
const SEED = 0x5eed;
const KEEP_R = 330, CAR_KEEP_R = 520;

export function buildNpc(world: World, hf: Heightfield, grid: CollisionGrid, quality: Quality, params: URLSearchParams) {
  const root = new THREE.Group(); root.name = 'npc';
  const off = params.get('npc') === 'off';
  const empty = { students: 0, cars: 0, bikes: 0, buses: 0, buildMs: 0, off: true };
  if (off) return { root, update: (_dt: number, _c: THREE.Camera, _at?: { x: number; z: number }) => {}, stats: () => ({ ...empty }), debug: { off: true } };

  const t0 = performance.now();
  const caps = CAPS[quality.name];
  const heightAt = (x: number, z: number) => hf.heightAt(x, z);
  const ped = buildPedGraph(world, grid, heightAt);
  const tPed = performance.now() - t0;
  const veh = buildVehGraph(world, grid, heightAt);
  const tVeh = performance.now() - t0 - tPed;
  const walkers = new WalkerSystem(ped, { hubs: caps.hubs, spawnR: 200, keepR: KEEP_R, hubR: 360, seed: SEED, inside: (x, z) => !!grid.hit(x, z, 0) });
  const vehicles = new VehicleSystem(veh, heightAt, world.detail.crossings.length, SEED);
  for (const r of BUS_ROUTES) {
    const wps = r.wps.map(([name, x, z]) => veh.nearestLane(x, z, (l) => l.ok && l.name === name && l.out.length > 0)).filter((q) => q && q.d < 40) as { lane: number; s: number }[];
    if (wps.length < 3) continue;
    vehicles.routes.push({ name: r.name, wps: wps.map((q) => ({ lane: q.lane, s: Math.min(veh.lanes[q.lane].len - 0.5, Math.max(0.5, q.s)) })) });
    const ri = vehicles.routes.length - 1, ok = vehicles.routes[ri].wps.every((w, i, a) => vehicles.route(w.lane, w.s, a[(i + 1) % a.length].lane, a[(i + 1) % a.length].s));
    if (!ok) vehicles.routes.pop();
  }
  // crossings spatial lookup for "someone is on the crosswalk"
  const crossCell = new Map<number, number[]>(), ck = (i: number, j: number) => i * 100003 + j;
  world.detail.crossings.forEach((c, ci) => { for (let k = 0; k < c.pts.length; k += 2) { const key = ck(Math.floor(c.pts[k] / 10), Math.floor(c.pts[k + 1] / 10)); const a = crossCell.get(key) ?? crossCell.set(key, []).get(key)!; if (!a.includes(ci)) a.push(ci); } });
  const onCrossing = (x: number, z: number) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const ci of crossCell.get(ck(Math.floor(x / 10) + i, Math.floor(z / 10) + j)) ?? []) {
      const p = world.detail.crossings[ci].pts;
      for (let k = 0; k + 3 < p.length; k += 2) {
        const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - p[k]) * dx + (z - p[k + 1]) * dz) / l2));
        if (Math.hypot(x - p[k] - t * dx, z - p[k + 1] - t * dz) < 2.5) return ci;
      }
    }
    return -1;
  };
  // meshes (6 draw calls max)
  // Soft wrap light on students and sky polish on NPC vehicles are high-tier extras.
  const extras = quality.name === 'high';
  const walkMat = npcMaterial(true, false, extras), rigidMat = npcMaterial(false, false, false, extras), carMat = npcMaterial(false, true, false, extras);
  const near = new InstancedNpcs('npc students near', personGeometry(true), walkMat, caps.students);
  // Far students share the soft wrap light on high only; below, they keep the plain rigid material.
  const far = new InstancedNpcs('npc students far', personGeometry(false), quality.name === 'high' ? npcMaterial(false, false, true) : rigidMat, caps.students);
  const bikes = new InstancedNpcs('npc bikes', bikeGeometry(), carMat, caps.bikes + 8);
  const carsA = new InstancedNpcs('npc cars sedan', carGeom(0), carMat, caps.cars + 8);
  const carsB = new InstancedNpcs('npc cars crossover', carGeom(2), carMat, caps.cars + 8);
  const buses = new InstancedNpcs('npc buses', busGeometry(), rigidMat, 12);
  const sets = [near, far, bikes, carsA, carsB, buses];
  sets.forEach((s) => root.add(s.mesh));
  const buildMs = Math.round(performance.now() - t0);

  // ---- population control
  let inited = false, frame = 0, schedT = 0, clockSlot = 0;
  const target = { students: 0, bikes: 0, cars: 0, busesPerRoute: 0 };
  const cam = new THREE.Vector3(), focus = new THREE.Vector3(), lastCam = new THREE.Vector3(Infinity, 0, 0), frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), sphere = new THREE.Sphere();
  const live = { students: 0, cars: 0, bikes: 0, buses: 0, drawn: { near: 0, far: 0, bikes: 0, cars: 0, buses: 0 } };
  let initial: { students: number[][]; cars: number[][] } = { students: [], cars: [] };

  const readSchedule = () => {
    const st = simTime();
    clockSlot = st.weekday * 1000 + Math.floor(st.minutesOfDay / 10);
    const ds = studentDensity(st), dc = carDensity(st);
    target.students = Math.round(caps.students * ds);
    target.bikes = Math.round(caps.bikes * ds);
    target.cars = Math.round(caps.cars * dc);
    target.busesPerRoute = busesPerRoute(st);
    npcUniforms.uNight.value = nightFactor(st);
    return st;
  };
  const studentsAlive = () => walkers.walkers.reduce((n, w) => n + (!w.bike && w.fadeDir >= 0 ? 1 : 0), 0);
  const bikesAlive = () => walkers.walkers.reduce((n, w) => n + (w.bike && w.fadeDir >= 0 ? 1 : 0), 0);
  const carsAlive = () => vehicles.cars.reduce((n, c) => n + (!c.bus && c.fadeDir >= 0 ? 1 : 0), 0);

  function init(x: number, z: number) {
    walkers.walkers.length = 0;
    for (const c of [...vehicles.cars]) vehicles.remove(c);
    readSchedule();
    walkers.setCentre(x, z, true);
    vehicles.setCentre(x, z, 420);
    for (let i = 0; i < target.students; i++) walkers.spawn(clockSlot, false, true);
    for (let i = 0; i < target.bikes; i++) walkers.spawn(clockSlot, true, true);
    const keep = (px: number, pz: number) => Math.hypot(px - x, pz - z) < 420;
    for (let i = 0; i < target.cars * 1.5 && carsAlive() < target.cars; i++) vehicles.spawnCar(clockSlot, true, keep);
    vehicles.routes.forEach((r, ri) => { for (let k = 0; k < target.busesPerRoute; k++) vehicles.spawnBus(ri, Math.floor((k * r.wps.length) / target.busesPerRoute), true); });
    for (const w of walkers.walkers) walkers.peek(w, heightAt);
    initial = { students: walkers.walkers.map((w) => [w.id, round(w.x), round(w.z)]), cars: vehicles.cars.map((c) => [c.id, round(c.x), round(c.z)]) };
  }

  function simulate(dt: number, cx: number, cz: number, evaluateAll: boolean) {
    // spawn towards the schedule's targets (fade in at doors / lot exits); trim surplus by fading out
    schedT -= dt;
    if (schedT <= 0) {
      schedT = 0.5; readSchedule();
      walkers.maintain(cx, cz); vehicles.setCentre(cx, cz, 420);
      const sa = studentsAlive(), ba = bikesAlive(), ca = carsAlive();
      for (let i = 0; i < Math.min(target.students - sa, Math.ceil(caps.students / 60)); i++) walkers.spawn(clockSlot, false, false);
      for (let i = 0; i < Math.min(target.bikes - ba, 1); i++) walkers.spawn(clockSlot, true, false);
      for (let i = 0; i < Math.min(target.cars - ca, 2); i++) vehicles.spawnCar(clockSlot, false, () => true);
      const surplus = sa - Math.ceil(target.students * 1.1) - 2;
      for (let i = 0, k = 0; i < walkers.walkers.length && k < Math.ceil(surplus / 8); i++) { const w = walkers.walkers[i]; if (!w.bike && w.fadeDir >= 0) { w.fadeDir = -1; k++; } }
      const carSurplus = ca - Math.ceil(target.cars * 1.1) - 1;
      for (let i = 0, k = 0; i < vehicles.cars.length && k < carSurplus; i++) { const c = vehicles.cars[i]; if (!c.bus && c.fadeDir >= 0 && c.lastD > 150) { c.fadeDir = -1; k++; } }
      vehicles.routes.forEach((r, ri) => {
        const mine = vehicles.cars.filter((c) => c.bus?.route === ri && !c.bus.retire);
        if (mine.length > target.busesPerRoute) mine[0].bus!.retire = true;
        else if (mine.length < target.busesPerRoute) vehicles.spawnBus(ri, (frame + ri) % r.wps.length, false);
      });
    }
    vehicles.busy.fill(0);
    for (let i = walkers.walkers.length - 1; i >= 0; i--) {
      const w = walkers.walkers[i];
      const ev = evaluateAll || w.lastD < caps.draw + 40 || (frame + w.id) % 8 === 0;
      if (!walkers.step(w, dt, ev, heightAt)) { walkers.walkers.splice(i, 1); continue; }
      if (!ev) continue;
      const d = Math.hypot(w.x - cx, w.z - cz); w.lastD = d;
      if (d > KEEP_R) { walkers.walkers.splice(i, 1); continue; }
      if (d < caps.carDraw) { const ci = onCrossing(w.x, w.z); if (ci >= 0) vehicles.busy[ci] = 1; }
    }
    let rest = dt;
    while (rest > 1e-4) { const h = Math.min(0.1, rest); vehicles.step(h); rest -= h; }
    for (const c of [...vehicles.cars]) {
      if (!evaluateAll && c.lastD > caps.carDraw + 60 && (frame + c.id) % 8 !== 0) continue;
      vehicles.place(c);
      c.lastD = Math.hypot(c.x - cx, c.z - cz);
      if (c.lastD > CAR_KEEP_R && !c.bus) vehicles.remove(c);
    }
  }

  function render(camera: THREE.Camera) {
    camera.updateMatrixWorld();
    pv.multiplyMatrices((camera as THREE.PerspectiveCamera).projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(pv);
    for (const s of sets) s.begin();
    live.students = live.bikes = live.cars = live.buses = 0;
    const animR2 = caps.anim * caps.anim;
    for (const w of walkers.walkers) {
      if (w.lastD > caps.draw || w.fade <= 0) continue;
      if (w.bike) live.bikes++; else live.students++;
      sphere.center.set(w.x, w.y + 0.9, w.z); sphere.radius = w.bike ? 1.4 : 1.1;
      if (!frustum.intersectsSphere(sphere)) continue;
      const dx = w.x - cam.x, dz = w.z - cam.z;
      if (w.bike) bikes.push(w.x, w.y, w.z, w.yaw, 0, w.fade, 1, 0, w.shirt, w.pants);
      else if (dx * dx + dz * dz < animR2) near.push(w.x, w.y, w.z, w.yaw, w.phase, w.fade, w.scale, 1, w.shirt, w.pants);
      else far.push(w.x, w.y, w.z, w.yaw, 0, w.fade, w.scale, 0, w.shirt, w.pants);
    }
    for (const c of vehicles.cars) {
      if (c.lastD > caps.carDraw || c.fade <= 0) continue;
      if (c.bus) live.buses++; else live.cars++;
      sphere.center.set(c.x, c.y + 1, c.z); sphere.radius = c.len * 0.6;
      if (!frustum.intersectsSphere(sphere)) continue;
      const set = c.bus ? buses : c.kind === 0 ? carsA : carsB;
      set.push(c.x, c.y + 0.06, c.z, c.yaw, c.pitch, c.fade, 1, c.brake, c.color, [0, 0, 0, 0]);
    }
    for (const s of sets) s.end();
    live.drawn = { near: near.count, far: far.count, bikes: bikes.count, cars: carsA.count + carsB.count, buses: buses.count };
  }

  let cpuMs = 0;
  function update(dt: number, camera: THREE.Camera, at?: { x: number; z: number }) {
    const u0 = performance.now();
    frame++;
    camera.getWorldPosition(cam);
    // the crowd is centred on the player (rounded, so third-person camera easing cannot change it); LOD uses the camera
    if (at) focus.set(Math.round(at.x), 0, Math.round(at.z)); else focus.set(Math.round(cam.x), 0, Math.round(cam.z));
    if (!inited || Math.hypot(focus.x - lastCam.x, focus.z - lastCam.z) > 120) { init(focus.x, focus.z); inited = true; }
    lastCam.copy(focus);
    simulate(dt, focus.x, focus.z, false);
    render(camera);
    cpuMs += (performance.now() - u0 - cpuMs) * 0.1;
  }

  const round = (v: number) => Math.round(v * 100) / 100;
  const stats = () => ({
    students: live.students, cars: live.cars, bikes: live.bikes, buses: live.buses, buildMs,
    drawn: { ...live.drawn }, night: Math.round(npcUniforms.uNight.value * 100) / 100, target: { ...target }, drawCalls: sets.filter((s) => s.mesh.visible).length, cpuMs: Math.round(cpuMs * 100) / 100,
    alive: { students: walkers.walkers.length, cars: vehicles.cars.filter((c) => !c.bus).length, buses: vehicles.cars.filter((c) => c.bus).length },
  });
  const debug = {
    ped: { nodes: ped.n, edges: ped.edges, places: ped.places.length, entrances: ped.places.filter((p) => p.kind === 'entrance').length, racks: ped.racks.length, ms: Math.round(tPed) },
    veh: { nodes: veh.nodes.length, lanes: veh.lanes.length, drivable: veh.lanes.filter((l) => l.ok).length, chains: veh.chains, sources: veh.sources.length, sinks: veh.sinks.length, ms: Math.round(tVeh) },
    routes: () => vehicles.routes.map((r) => r.name),
    buildMs, pedGraph: ped, vehGraph: veh, walkers, vehicles,
    initial: () => initial,
    /** Current sample of agent positions (tests). */
    sample: () => ({
      students: walkers.walkers.filter((w) => w.fade > 0).map((w) => { walkers.peek(w, heightAt); return { id: w.id, x: w.x, z: w.z, bike: w.bike, link: w.seg < w.linkA || w.seg >= w.linkB }; }),
      cars: vehicles.cars.map((c) => { vehicles.place(c); const p = c.pieces[c.pi]; return { id: c.id, x: c.x, z: c.z, bus: !!c.bus, lane: p.turn ? -1 : p.lane, s: c.s, len: c.len }; }),
    }),
    /** Run the simulation forward `seconds` in fixed steps without rendering; returns min same-lane gap seen. */
    advance(seconds: number, step = 0.1) {
      let min = Infinity, pairs = 0;
      for (let t = 0; t < seconds; t += step) { frame++; simulate(step, focus.x, focus.z, true); const g = vehicles.laneGaps(); min = Math.min(min, g.min); pairs += g.pairs; }
      return { min, pairs };
    },
    reinit: () => { init(focus.x, focus.z); return initial; },
    stats,
  };
  return { root, update, stats, debug };
}
export type Npc = ReturnType<typeof buildNpc>;
export type { Car };
