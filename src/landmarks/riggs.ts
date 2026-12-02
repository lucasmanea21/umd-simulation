// Samuel Riggs IV Alumni Center (Hugh Newell Jacobsen, 2005), photo batch 2. References: Bgervais, "UMD Riggs Alumni
// fountain" (Commons, CC BY 3.0 US) and the UMD Facilities photo of building 407 (visual reference only).
// A buff-brick administration wing with a steep grey roof, white dormers and a gable chimney; a white rusticated entrance
// drum; the white alumni hall with temple gables, tall slot windows and a glazed loggia; and the fountain court.
// Block extents follow the mapped outline. Heights, bay counts and the court layout are estimates.
import * as THREE from 'three';
import type { Heightfield } from '../heightfield';
import { georgianPieces, type FacadeParams } from '../kit';
import { box, piece, type Detail } from '../kit/bespoke';
import { flatTop } from './stands';

type Rect = [number, number, number, number];
export interface RiggsSpec {
  admin: { rect: Rect; params: FacadeParams };
  drum: { center: [number, number]; radius: number; height: number };
  hall: { blocks: Rect[]; height: number; roofRise: number };
  court?: { center: [number, number]; radius: number };
}

const WHITE = 0xe8e4da, SHADE = 0xd3cec2, DARK = 0x262b30, GLASS = 0x3c4f5b;

function lowest(hf: Heightfield, [x0, z0, x1, z1]: Rect) {
  return Math.min(hf.heightAt(x0, z0), hf.heightAt(x1, z0), hf.heightAt(x1, z1), hf.heightAt(x0, z1), hf.heightAt((x0 + x1) / 2, (z0 + z1) / 2));
}

export function riggs(group: THREE.Group, hf: Heightfield, spec: RiggsSpec, detail: Detail) {
  const near = detail === 'near';
  // Administration wing: the kit's Georgian wall, sash and roof pieces with dormers on the steep gable roof.
  {
    const [x0, z0, x1, z1] = spec.admin.rect;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
    const ring = [new THREE.Vector2(-w / 2, -d / 2), new THREE.Vector2(-w / 2, d / 2), new THREE.Vector2(w / 2, d / 2), new THREE.Vector2(w / 2, -d / 2)];
    const wing = georgianPieces(ring, { ...spec.admin.params, lod: near ? 'high' : 'low' });
    wing.position.set(cx, lowest(hf, spec.admin.rect) - .3, cz);
    group.add(wing);
  }
  // Alumni hall: white rusticated blocks, each with a low temple gable toward the court and the street.
  const { blocks, height, roofRise } = spec.hall;
  for (const rect of blocks) {
    const [x0, z0, x1, z1] = rect, w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const y = lowest(hf, rect) - .3;
    box(group, WHITE, w, height, d, cx, y + height / 2, cz);
    // Gable roof with its ridge running north-south, so the pediments face the court and Stadium Drive.
    const gable = new THREE.Shape([new THREE.Vector2(-w / 2 - .4, 0), new THREE.Vector2(w / 2 + .4, 0), new THREE.Vector2(0, roofRise)]);
    const roof = new THREE.ExtrudeGeometry(gable, { depth: d + .8, bevelEnabled: false });
    piece(group, roof, 0xcfd0cc, cx, y + height, z0 - .4);
    for (const side of [-1, 1]) {
      const z = side < 0 ? z0 - .05 : z1 + .05;
      box(group, SHADE, w + .9, .5, .5, cx, y + height + .1, side < 0 ? z0 - .2 : z1 + .2);   // entablature
      if (near) for (let k = 1; k < Math.floor(height / .62); k++) box(group, SHADE, w + .02, .07, .08, cx, y + k * .62, z); // rustication
      const bays = Math.max(3, Math.round(w / 3.4));
      for (let i = 0; i < bays; i++) {
        const x = cx + (i + .5) * w / bays - w / 2;
        box(group, GLASS, w / bays * .62, 3.2, .1, x, y + 1.9, z);                     // French doors of the loggia
        box(group, DARK, .62, height * .36, .1, x, y + height * .62, z);                 // tall slot window
      }
      // Oculus in the pediment.
      piece(group, new THREE.CircleGeometry(.75, near ? 16 : 6), DARK, cx, y + height + roofRise * .42, z + side * .45)
        .rotation.y = side < 0 ? Math.PI : 0;
    }
  }
  // Entrance drum: banded white cylinder with round-arched openings and a name band under the cornice.
  {
    const { center: [x, z], radius, height: h } = spec.drum;
    const y = Math.min(hf.heightAt(x, z), hf.heightAt(x + radius, z), hf.heightAt(x - radius, z), hf.heightAt(x, z + radius), hf.heightAt(x, z - radius)) - .3;
    const segments = near ? 32 : 12;
    piece(group, new THREE.CylinderGeometry(radius, radius, h, segments), WHITE, x, y + h / 2, z);
    piece(group, new THREE.CylinderGeometry(radius + .35, radius + .35, .7, segments), SHADE, x, y + h + .1, z);
    piece(group, new THREE.CylinderGeometry(radius + .04, radius + .04, .9, segments, 1, true), 0xbfb9ab, x, y + h - 1.3, z);
    if (near) for (let k = 1; k < Math.floor((h - 2) / .62); k++)
      piece(group, new THREE.CylinderGeometry(radius + .03, radius + .03, .07, segments, 1, true), SHADE, x, y + k * .62, z);
    const cap = flatTop(Array.from({ length: segments }, (_, i) => new THREE.Vector2(
      x + Math.cos(i / segments * Math.PI * 2) * (radius + .35), z + Math.sin(i / segments * Math.PI * 2) * (radius + .35))));
    piece(group, cap, 0xbcbcb6, 0, y + h + .45, 0);
    const openings = near ? 8 : 4;
    for (let i = 0; i < openings; i++) {
      const angle = (i + .5) / openings * Math.PI * 2;
      const face = new THREE.Group();
      face.position.set(x + Math.cos(angle) * (radius + .03), y, z + Math.sin(angle) * (radius + .03));
      face.rotation.y = Math.atan2(Math.cos(angle), Math.sin(angle));
      const arch = new THREE.Shape();
      arch.moveTo(-1.1, 0); arch.lineTo(1.1, 0); arch.lineTo(1.1, 3.4); arch.absarc(0, 3.4, 1.1, 0, Math.PI, false); arch.lineTo(-1.1, 0);
      piece(face, new THREE.ShapeGeometry(arch, near ? 8 : 3), DARK, 0, .3, 0);
      group.add(face);
    }
  }
  // Fountain court: herringbone brick disc, a round basin and the jet.
  if (spec.court) {
    const [x, z] = spec.court.center, r = spec.court.radius, y = hf.heightAt(x, z);
    const disc = new THREE.CircleGeometry(r, near ? 32 : 12); disc.rotateX(-Math.PI / 2);
    piece(group, disc, 0x9a523f, x, y + .06, z);
    piece(group, new THREE.CylinderGeometry(r * .45, r * .45, .55, near ? 28 : 10), 0x8d4a3a, x, y + .3, z);
    const water = new THREE.CircleGeometry(r * .41, near ? 28 : 10); water.rotateX(-Math.PI / 2);
    piece(group, water, 0x3e5866, x, y + .5, z);
    piece(group, new THREE.ConeGeometry(.22, 1.9, near ? 8 : 4), 0xeef3f5, x, y + 1.45, z);
  }
}
