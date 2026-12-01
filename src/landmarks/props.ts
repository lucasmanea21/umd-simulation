// Small props at OSM positions: Testudo statue (stylised placeholder) and the McKeldin Mall fountain basin.
import * as THREE from 'three';
import type { Heightfield } from '../heightfield';
import type { LandmarkMatch } from './match';

const mat = (hex: number, extra: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color: hex, ...extra });

function testudo(): THREE.Group {
  // Stylised placeholder, not a scan: plinth + domed shell + head + four legs. Real statue: bronze terrapin on a granite base.
  const g = new THREE.Group(), bronze = mat(0x6b5a2e), stone = mat(0x9a968c);
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.55, 1.2), stone); plinth.position.y = 0.275; g.add(plinth);
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.62, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), bronze); shell.scale.set(1, 0.62, 0.78); shell.position.y = 0.55; g.add(shell);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), bronze); head.scale.set(1.3, 0.9, 0.9); head.position.set(0.72, 0.7, 0); g.add(head);
  for (const [x, z] of [[0.38, 0.38], [0.38, -0.38], [-0.4, 0.38], [-0.4, -0.38]]) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), bronze); l.scale.set(1.4, 0.55, 1); l.position.set(x, 0.62, z * 1.15); g.add(l); }
  return g;
}

function fountain(r: number): THREE.Group {
  // Stylised basin + jet; radius from the OSM water polygon. Geometry is generic, not a model of the real fountain.
  const g = new THREE.Group(), stone = mat(0xbdb8ac), water = mat(0x6fa8c8, { transparent: true, opacity: 0.85 });
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.55, 32, 1, true), stone.clone()); (wall.material as THREE.Material).side = THREE.DoubleSide; wall.position.y = 0.275; g.add(wall);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.12, 6, 32), stone); rim.rotation.x = Math.PI / 2; rim.position.y = 0.55; g.add(rim);
  const surf = new THREE.Mesh(new THREE.CircleGeometry(r - 0.05, 32), water); surf.rotation.x = -Math.PI / 2; surf.position.y = 0.4; g.add(surf);
  const jet = new THREE.Mesh(new THREE.ConeGeometry(0.25, 3.2, 10, 1, true), mat(0xe8f4ff, { transparent: true, opacity: 0.55, side: THREE.DoubleSide })); jet.position.y = 2.0; g.add(jet);
  return g;
}

export function buildProps(hf: Heightfield, matches: LandmarkMatch[]) {
  const root = new THREE.Group(); root.name = 'landmark-props';
  const pickables: THREE.Object3D[] = [], placed: { id: string; x: number; z: number; label: string }[] = [];
  for (const m of matches) {
    let g: THREE.Group | null = null, x = 0, z = 0, label = '';
    if (m.landmark.id === 'testudo-mckeldin' && m.point) { g = testudo(); ({ x, z } = m.point); label = 'Testudo statue: stylised placeholder model'; }
    else if (m.landmark.id === 'odk-fountain' && m.area) {
      const o = m.area.poly.outer; let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < o.length; i += 2) { x0 = Math.min(x0, o[i]); x1 = Math.max(x1, o[i]); z0 = Math.min(z0, o[i + 1]); z1 = Math.max(z1, o[i + 1]); }
      x = (x0 + x1) / 2; z = (z0 + z1) / 2; g = fountain(Math.max(1.5, Math.min(x1 - x0, z1 - z0) / 2)); label = 'Fountain: stylised basin sized from the OSM water outline';
    }
    if (!g) continue;
    g.position.set(x, hf.heightAt(x, z), z); g.name = 'prop:' + m.landmark.id;
    g.traverse((o) => { o.userData.prop = { match: m, label }; });
    root.add(g); pickables.push(g); placed.push({ id: m.landmark.id, x, z, label });
  }
  return { root, pickables, placed };
}
