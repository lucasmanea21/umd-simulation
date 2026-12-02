import { BufferGeometry, CircleGeometry, Group, InstancedMesh, Matrix4, Mesh, PlaneGeometry, ShapeUtils, Vector2 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  balustrade, beltCourse, box, chimney, columnedFront, cornerQuoins, cupola, dentilCornice, entrancePortico, fanlightDoor,
  windowWall, type CupolaOptions, type PorticoOptions,
} from './components';
import { masonryVolume, roof, type RoofType } from './massing';
import { kitMaterials, type KitMaterials, type SurfaceOptions } from './materials';

export { disposeKit, kitMaterials } from './materials';
export {
  balustrade, beltCourse, chimney, columnedFront, cornerQuoins, cupola, dentilCornice, entrancePortico,
  fanlightDoor, windowWall,
} from './components';
export type { PorticoOptions, CupolaOptions };
export { masonryVolume, roof } from './massing';

export interface FacadeParams extends SurfaceOptions {
  /** Wall/eave height above local grade. Roof and cupola are additional. */
  height?: number;
  floors?: number;
  floorHeight?: number;
  /** Desired bays on the front. Other edges inherit its bay spacing. */
  bays?: number;
  windowSpacing?: number;
  windowWidth?: number;
  windowHeight?: number;
  lintel?: 'flat' | 'keystone';
  arched?: boolean;
  frontEdge?: number;
  /** Tie-break/select an outward-facing edge by north-based azimuth in degrees (x east, z south). */
  frontBearing?: number;
  portico?: false | (Pick<PorticoOptions, 'columns'> & Partial<Omit<PorticoOptions, 'columns'>> & { arcade?: boolean });
  cupola?: false | CupolaOptions;
  roofType?: RoofType;
  roofRise?: number;
  dormers?: number;
  chimneys?: number;
  balustrade?: boolean;
  quoins?: boolean;
  /** Raised limestone base (height in metres) around the whole wing; arched openings are drawn below the portico. */
  base?: number;
  /** Projecting end pavilions on the front elevation (pilaster/column porticos with optional pediment). */
  pavilions?: { columns: 2 | 4; width: number; inset: number; depth?: number; pediment?: boolean; order?: PorticoOptions['order'] };
  lod?: 'high' | 'mid' | 'low';
}

export type Footprint = Vector2[] | { width: number; depth: number };

function positive(value: number | undefined, fallback: number) {
  return value !== undefined && Number.isFinite(value) && value > 0 ? value : fallback;
}

function ringFor(footprint: Footprint) {
  if (!Array.isArray(footprint)) {
    const w = positive(footprint.width, 1) / 2;
    const d = positive(footprint.depth, 1) / 2;
    return [new Vector2(-w, d), new Vector2(w, d), new Vector2(w, -d), new Vector2(-w, -d)];
  }
  const ring: Vector2[] = [];
  for (const point of footprint) {
    const previous = ring.at(-1);
    if (Number.isFinite(point.x) && Number.isFinite(point.y) &&
        (!previous || point.distanceToSquared(previous) > 1e-10)) ring.push(point);
  }
  if (ring.length > 1 && ring[0].distanceToSquared(ring.at(-1)!) < 1e-10) ring.pop();
  return ring;
}

/** Merge all single-material pieces. Transient source geometries are released after baking. */
function batch(pieces: Group) {
  type Surface = KitMaterials[keyof KitMaterials];
  const bins = new Map<Surface, BufferGeometry[]>();
  const windows: Matrix4[] = [];
  let sash: Surface | undefined;
  pieces.updateMatrixWorld(true);
  pieces.traverse(object => {
    if (!(object instanceof Mesh)) return;
    const material = object.material as Surface;
    const original = object.geometry as BufferGeometry;
    if (original instanceof PlaneGeometry && material.name.startsWith('sash:')) {
      sash = material;
      windows.push(object.matrixWorld);
      original.dispose();
      return;
    }
    const geometry = original;
    if (!geometry.index) {
      const count = geometry.getAttribute('position').count;
      geometry.setIndex(Array.from({ length: count }, (_, i) => i));
    }
    geometry.applyMatrix4(object.matrixWorld);
    const siblings = bins.get(material);
    if (siblings) siblings.push(geometry);
    else bins.set(material, [geometry]);
  });
  const group = new Group();
  for (const [material, geometries] of bins) {
    const geometry = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries);
    if (!geometry) throw new Error(`Failed to merge kit geometry for ${material.name}`);
    if (geometries.length > 1) geometries.forEach(item => item.dispose());
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    group.add(new Mesh(geometry, material));
  }
  if (sash) {
    const openings = new InstancedMesh(new PlaneGeometry(1, 1), sash, windows.length);
    windows.forEach((matrix, i) => openings.setMatrixAt(i, matrix));
    openings.instanceMatrix.needsUpdate = true;
    openings.computeBoundingBox();
    openings.computeBoundingSphere();
    group.add(openings);
  }
  return group;
}

/** Builds a local y-up assembly with y = 0 as grade. Vector2 points are (x, z) in metres. */
export function buildGeorgianBuilding(footprint: Footprint, p: FacadeParams = {}): Group {
  const pieces = georgianPieces(footprint, p);
  const group = batch(pieces);
  group.userData = pieces.userData;
  return group;
}

/** Unbatched pieces for callers assembling several wings into one facade. */
export function georgianPieces(footprint: Footprint, p: FacadeParams = {}): Group {
  const ring = ringFor(footprint);
  if (ring.length < 3 || Math.abs(ShapeUtils.area(ring)) < 1e-6) {
    const group = new Group();
    group.userData.kitFallback = 'degenerate footprint';
    return group;
  }
  const m = kitMaterials(p);
  const floors = Math.max(1, Math.round(positive(p.floors, positive(p.height, 10.8) / positive(p.floorHeight, 3.6))));
  const height = positive(p.height, floors * positive(p.floorHeight, 3.6));
  const winding = ShapeUtils.isClockWise(ring) ? -1 : 1;
  const edges = ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const delta = b.clone().sub(a);
    const length = delta.length();
    const direction = delta.clone().multiplyScalar(winding / length);
    const normal = new Vector2(direction.y, -direction.x);
    return { a, delta, length, direction, normal, center: a.clone().lerp(b, .5) };
  });
  const longest = edges.reduce((best, edge) => edge.length > best.length ? edge : best);
  const bearing = p.frontBearing;
  const heading = bearing === undefined ? null : new Vector2(Math.sin(bearing * Math.PI / 180), -Math.cos(bearing * Math.PI / 180));
  const front = edges[p.frontEdge ?? -1] ?? (heading ? edges.reduce((best, edge) =>
    edge.length * Math.max(0, heading.dot(edge.normal)) ** 4 > best.length * Math.max(0, heading.dot(best.normal)) ** 4 ? edge : best, longest) : longest);
  const convex = edges.every((edge, i) => edge.delta.cross(edges[(i + 1) % edges.length].delta) * winding >= -1e-7);
  const pieces = new Group();
  pieces.add(new Mesh(masonryVolume(ring, height), m.brick));
  const high = p.lod !== 'low' && p.lod !== 'mid' && convex;
  if (p.base && p.base > .5 && convex) {
    // Limestone plinth, outset 6 cm from the brick so it reads as a separate course.
    const outset = ring.map((pt, i) => {
      const prev = edges[(i - 1 + edges.length) % edges.length].normal, next = edges[i].normal;
      return pt.clone().add(prev.clone().add(next).normalize().multiplyScalar(.07));
    });
    pieces.add(new Mesh(masonryVolume(outset, p.base), m.stone));
  }
  const detailed = high || (p.lod === 'mid' && convex);

  for (const edge of edges) {
    const wall = new Group();
    // Local x points along the edge with local +z facing out.
    wall.rotation.y = Math.atan2(edge.normal.x, edge.normal.y);
    wall.position.set(edge.center.x, 0, edge.center.y);
    if (detailed) {
      const spacing = positive(p.windowSpacing, front.length / positive(p.bays, Math.max(1, Math.round(front.length / 3.4))));
      if (edge.length >= 2.2) {
        const ww = windowWall({
          width: edge.length, height, floors, bays: Math.max(1, Math.round(edge.length / spacing)),
          windowSpacing: spacing, windowWidth: p.windowWidth, windowHeight: p.windowHeight,
          lintel: p.lintel, arched: p.arched, shutters: !!p.shutters, entry: edge === front, masonry: false, flatTrim: !high,
        }, m);
        wall.add(ww);
        // Windows that fall inside a raised stone base sit on its outset face instead of being hidden behind it.
        if (p.base && p.base > .5 && convex) for (const c of ww.children) if (c.position.y < p.base + .05) c.position.z += .08;
      }
      wall.add(dentilCornice(edge.length, height, m, high));
      if (floors > 1) wall.add(beltCourse(edge.length, height / floors, m));
      if (edge === front && p.pavilions && edge.length > p.pavilions.width * 2 + p.pavilions.inset * 2) {
        const pv = p.pavilions, depth = pv.depth ?? .9;
        for (const side of [-1, 1]) {
          const pavilion = entrancePortico({ columns: pv.columns, order: pv.order ?? 'corinthian', width: pv.width, height: Math.min(height * .78, 9), depth, pediment: pv.pediment !== false, stepRise: p.base ?? 0 }, m);
          pavilion.position.set(side * (edge.length / 2 - pv.inset - pv.width / 2), 0, 0);
          wall.add(pavilion);
        }
      }
      if (edge === front && edge.length >= 2.2) {
        const portico = p.portico;
        if (portico) {
          const width = Math.min(portico.width ?? Math.max(3, edge.length * .32), edge.length * .95);
          const depth = portico.depth ?? Math.max(1.8, width * .25);
          const assembly = { ...portico, width, height: portico.height ?? height * .72, depth, detail: portico.detail ?? high };
          const arcadedBase = portico.arcade ? portico.stepRise ?? p.base ?? 0 : 0;
          const base = arcadedBase || p.base || 0;
          if (base > 1) { // arcade under the portico: three dark arched openings in the stone base
            const aw = Math.min(2.6, width / 4), openingZ = portico.arcade ? depth + .092 : .075;
            if (arcadedBase) {
              box(wall, m.stone, width + .28, base, depth + .1, 0, base / 2, depth / 2);
              box(wall, m.trim, width + .46, .28, depth + .38, 0, base - .16, depth / 2);
            }
            for (let a = -1; a <= 1; a++) {
              const x = a * aw * 1.5, top = arcadedBase ? base - aw / 2 - .46 : base * .7;
              const openingHeight = Math.max(.25, arcadedBase ? top : base * .6);
              box(wall, m.glass, aw, openingHeight, .04, x, arcadedBase ? openingHeight / 2 : base * .4, openingZ);
              const arch = new Mesh(new CircleGeometry(aw / 2, 14, 0, Math.PI), m.glass);
              arch.position.set(x, top, openingZ + .022);
              wall.add(arch);
            }
          }
          if (arcadedBase) {
            wall.add(entrancePortico({ ...assembly, stepRise: arcadedBase }, m));
            const upperDoor = fanlightDoor(2.1, 2.6, m);
            upperDoor.position.y = arcadedBase;
            wall.add(upperDoor);
          } else wall.add(columnedFront(assembly, m));
        } else {
          const doorHeight = Math.min(2.6, height * .9);
          const doorWidth = Math.min(1.6, edge.length * .57, doorHeight);
          if (high) {
            wall.add(fanlightDoor(doorWidth, doorHeight, m));
          } else {
            const door = new Mesh(new PlaneGeometry(doorWidth, doorHeight), m.wood);
            door.position.set(0, doorHeight / 2, .02);
            wall.add(door);
          }
        }
      }
      if (high && p.quoins && edge.length > 2) {
        const i = edges.indexOf(edge);
        const previous = edges[(i - 1 + edges.length) % edges.length];
        const next = edges[(i + 1) % edges.length];
        const adjacent = winding === 1 ? next : previous;
        const turn = Math.atan2(edge.normal.cross(adjacent.normal), edge.normal.dot(adjacent.normal));
        if (Math.abs(turn) > 1e-3) {
          const quoins = cornerQuoins(height, turn, m);
          quoins.position.x = -edge.length / 2;
          wall.add(quoins);
        }
      }
      if (high && p.balustrade) {
        const railing = balustrade(edge.length, .9, m);
        railing.position.set(0, height, -.20);
        wall.add(railing);
      }
    } else if (!convex) {
      wall.add(beltCourse(edge.length, height - .13, m));
    }
    pieces.add(wall);
  }

  const center = ring.reduce((sum, point) => sum.add(point), new Vector2()).multiplyScalar(1 / ring.length);
  const axis = longest.direction;
  const cross = new Vector2(-axis.y, axis.x);
  const roofRing = ring.map(point => {
    const offset = point.clone().sub(center);
    return new Vector2(offset.dot(axis), offset.dot(cross));
  });
  const span = Math.max(...roofRing.map(point => point.y)) - Math.min(...roofRing.map(point => point.y));
  const rise = positive(p.roofRise, Math.min(6.5, span * .34));
  const type = convex ? (p.roofType ?? 'hip') : 'flat';
  const cover = roof(roofRing, { type, rise, dormers: high ? p.dormers : 0 }, m);
  cover.position.set(center.x, height, center.y);
  cover.rotation.y = Math.atan2(-axis.y, axis.x);
  if (detailed) {
    const min = Math.min(...roofRing.map(point => point.x));
    const max = Math.max(...roofRing.map(point => point.x));
    const baseY = type === 'flat' ? .045 : rise;
    for (let i = 0; i < (p.chimneys ?? 0); i++) {
      const stack = chimney(.76, 1.95, 1.1, m);
      stack.position.set(min + (max - min) * (i + 1) / ((p.chimneys ?? 0) + 1), baseY - .68, 0);
      cover.add(stack);
    }
    if (p.cupola) {
      const tower = cupola(p.cupola, m);
      // A tower can move toward the entrance while retaining a base inside the walls.
      const radius = (p.cupola.width ?? 3.4) * .7;
      const requested = p.cupola.offsetTowardFront ?? 0, sign = Math.sign(requested);
      const inset = Math.min(...edges.map(edge => {
        const alignment = sign * front.normal.dot(edge.normal);
        return alignment > .001 ? (edge.a.clone().sub(center).dot(edge.normal) - radius) / alignment : Infinity;
      }));
      const offset = Math.min(Math.max(0, inset), Math.abs(requested)) * sign;
      tower.position.set(front.normal.dot(axis) * offset, 0, front.normal.dot(cross) * offset);
      const projectedFront = new Vector2(front.normal.dot(axis), front.normal.dot(cross));
      tower.rotation.y = Math.atan2(projectedFront.x, projectedFront.y);
      // Lower the base as it moves out of the ridge to keep the tower and roof connected.
      tower.position.y = type === 'flat' ? baseY :
        Math.max(0, baseY - rise * (radius + Math.abs(offset)) / (span / 2));
      cover.add(tower);
    }
  }
  pieces.add(cover);
  if (!convex) pieces.userData.kitFallback = 'concave footprint';
  return pieces;
}
