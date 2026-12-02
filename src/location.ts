import { pip } from './geo';
import type { Poly, Ring, World } from './world';

const CELL = 64;
const BUILDING_RANGE = 35, ROAD_RANGE = 25;
const contains = (poly: Poly, x: number, z: number) =>
  pip(x, z, poly.outer) && !poly.holes.some(hole => pip(x, z, hole));

function segmentDistance(x: number, z: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return (x - ax - t * dx) ** 2 + (z - az - t * dz) ** 2;
}

export function locationIndex(world: World) {
  type NamedPolygon = { name: string; poly: Poly };
  type NamedArea = NamedPolygon & { size: number };
  type NamedSegment = { name: string; ax: number; az: number; bx: number; bz: number };
  type Cell = { buildings: NamedPolygon[]; areas: NamedArea[]; roads: NamedSegment[] };
  const cells = new Map<string, Cell>();
  const key = (x: number, z: number) => `${x},${z}`;
  function add(ring: Ring, padding: number, insert: (cell: Cell, size: number) => void) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < ring.length; i += 2) {
      x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]);
      z0 = Math.min(z0, ring[i + 1]); z1 = Math.max(z1, ring[i + 1]);
    }
    const size = (x1 - x0) * (z1 - z0);
    for (let x = Math.floor((x0 - padding) / CELL); x <= Math.floor((x1 + padding) / CELL); x++) {
      for (let z = Math.floor((z0 - padding) / CELL); z <= Math.floor((z1 + padding) / CELL); z++) {
        const id = key(x, z);
        let cell = cells.get(id);
        if (!cell) { cell = { buildings: [], areas: [], roads: [] }; cells.set(id, cell); }
        insert(cell, size);
      }
    }
  }

  const parents = new Map(world.buildings.filter(b => !b.part).map(b => [b.id, b.name]));
  for (const building of world.buildings) {
    const name = (building.parent == null ? undefined : parents.get(building.parent)) ?? building.name;
    if (name) for (const poly of building.polys) {
      const feature = { name, poly };
      add(poly.outer, BUILDING_RANGE, cell => cell.buildings.push(feature));
    }
  }
  for (const { name, poly } of world.areas) {
    if (name) add(poly.outer, 0, (cell, size) => cell.areas.push({ name, poly, size }));
  }
  for (const { name, pts } of world.roads) {
    if (name) for (let i = 0; i + 3 < pts.length; i += 2) {
      const [ax, az, bx, bz] = pts.slice(i, i + 4);
      const feature = { name, ax, az, bx, bz };
      add([ax, az, bx, bz], ROAD_RANGE, cell => cell.roads.push(feature));
    }
  }
  for (const cell of cells.values()) cell.areas.sort((a, b) => a.size - b.size);

  return (x: number, z: number) => {
    const cell = cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    const fallback = 'University of Maryland';
    if (!cell) return fallback;
    let nearest: string | undefined, best = BUILDING_RANGE ** 2;
    for (const { name, poly } of cell.buildings) {
      if (contains(poly, x, z)) return name;
      for (const ring of [poly.outer, ...poly.holes]) {
        for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
          const d = segmentDistance(x, z, ring[j], ring[j + 1], ring[i], ring[i + 1]);
          if (d <= best) { nearest = name; best = d; }
        }
      }
    }
    if (nearest) return `Near ${nearest}`;
    const area = cell.areas.find(({ poly }) => contains(poly, x, z));
    if (area) return area.name;
    best = ROAD_RANGE ** 2;
    for (const { name, ax, az, bx, bz } of cell.roads) {
      const d = segmentDistance(x, z, ax, az, bx, bz);
      if (d <= best) { nearest = name; best = d; }
    }
    return nearest ?? fallback;
  };
}
