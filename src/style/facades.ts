import * as THREE from 'three';
import { kitMaterials, roof, windowWall } from '../kit';
import { onWall, piece, prism, ringPoints, wallEdges } from '../kit/bespoke';
import { facadePresets } from '../kit/presets';
import { splitWings } from '../landmarks/facades';
import type { Building } from '../world';
import type { Style } from './classify';

function panel(group: THREE.Group, color: number, width: number, height: number, x: number, y: number, z: number) {
  piece(group, new THREE.PlaneGeometry(width, height), color, x, y, z);
}

export function campusFacade(b: Building, style: Style, base: number, top: number, trimDetail: boolean) {
  const poly = b.polys[0];
  const preset = style.preset === 'academic' ? facadePresets.academic : facadePresets.residenceHall;
  const params = preset.params;
  const brick = 'brickColor' in params ? Number(params.brickColor.replace('#', '0x')) : 0x984d3b;
  const trim = 0xf7f3e7;
  const materials = kitMaterials(params);
  const shell = new THREE.Group(), detail = new THREE.Group();
  const wings = splitWings(poly);
  const shape = b.roof?.shape;
  const rise = shape === 'flat' ? 0 : Math.max(0, Math.min(b.roof?.height ?? 2.8, (top - base) * .23));
  const eave = top - rise;
  const height = eave - base;
  prism(shell, poly, base, eave, brick);
  if (rise > 0) {
    for (const wing of wings) {
      const ring = ringPoints(wing.ring);
      const edges = wallEdges(wing.ring);
      const longest = edges.reduce((a, e) => a.length > e.length ? a : e);
      const axis = longest.b.clone().sub(longest.a).normalize();
      const cross = new THREE.Vector2(-axis.y, axis.x);
      const oriented = ring.map(p => new THREE.Vector2(p.dot(axis), p.dot(cross)));
      const type = shape === 'gabled' ? 'gable' : shape === 'hipped' || shape === 'pyramidal' ? 'hip' : params.roofType;
      const cover = roof(oriented, { rise, type }, materials);
      cover.rotation.y = -Math.atan2(axis.y, axis.x);
      cover.position.set(wing.cx, eave, wing.cz);
      shell.add(cover);
    }
  }

  const outer = wallEdges(poly.outer);
  const front = outer.reduce((a, e) => a.length >= e.length ? a : e);
  const spacing = THREE.MathUtils.clamp(front.length / params.bays, 2.5, 4.1);
  const floors = Math.max(1, Math.min(b.levels ?? Math.round(height / ('floorHeight' in params ? params.floorHeight : 3.5)), Math.floor(height / 2.4)));
  for (const edge of outer) {
    const wall = onWall(shell, edge, base);
    panel(wall, trim, edge.length, .24, 0, height - .14, .025);
    if (edge.length < 2.3) continue;
    const entry = edge === front;
    const openings = windowWall({
      width: edge.length, height, floors, bays: Math.max(1, Math.round(edge.length / spacing)),
      masonry: false, flatTrim: true, entry, shutters: style.preset === 'residence',
    }, materials);
    wall.add(openings);
    if (entry) panel(wall, 0x302722, 1.4, 2.6, 0, 1.3, .025);
    if (!trimDetail) continue;
    const accents = onWall(detail, edge, base);
    if (floors > 1) panel(accents, trim, edge.length, .13, 0, height / floors, .027);
    for (const opening of openings.children) {
      const { x, y } = opening.position;
      const { x: width, y: windowHeight } = opening.scale;
      panel(accents, trim, width + .19, windowHeight + .19, x, y, .012);
      panel(accents, trim, .047, windowHeight, x, y, .023);
      panel(accents, trim, width, .047, x, y, .023);
    }
    if (entry && style.preset === 'academic') {
      panel(accents, trim, 2.15, .24, 0, 2.82, .045);
      for (const x of [-.86, .86]) panel(accents, trim, .18, 2.7, x, 1.35, .045);
    }
  }
  return { shell, detail, wings: wings.length };
}
