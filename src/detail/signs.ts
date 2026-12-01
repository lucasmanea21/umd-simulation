import * as THREE from 'three';
import type { Heightfield } from '../heightfield';

export interface Sign {
  x: number;
  z: number;
  yaw: number;
  name: string;
}

export function signFaces(signs: Sign[], hf: Heightfield) {
  const columns = 4, cellW = 256, cellH = 112;
  const rows = Math.max(1, Math.ceil(signs.length / columns));
  const canvas = document.createElement('canvas');
  canvas.width = columns * cellW;
  canvas.height = rows * cellH;
  const ctx = canvas.getContext('2d')!;
  const positions: number[] = [], uv: number[] = [];
  for (const [i, sign] of signs.entries()) {
    const col = i % columns, row = Math.floor(i / columns), x = col * cellW, y = row * cellH;
    ctx.fillStyle = '#672830'; ctx.fillRect(x, y, cellW, cellH);
    ctx.fillStyle = '#cfb36d'; ctx.fillRect(x + 12, y + 13, 30, 2);
    ctx.fillStyle = '#dfcc95'; ctx.font = 'bold 12px sans-serif';
    ctx.fillText('UNIVERSITY OF MARYLAND', x + 50, y + 19);
    ctx.font = 'bold 22px sans-serif'; ctx.fillStyle = '#fff6e3';
    const words = sign.name.split(' '), lines = [''];
    for (const word of words) {
      const current = lines[lines.length - 1], next = current ? current + ' ' + word : word;
      if (current && ctx.measureText(next).width > 226) lines.push(word);
      else lines[lines.length - 1] = next;
    }
    const step = Math.min(24, 58 / lines.length);
    lines.forEach((line, k) => ctx.fillText(line, x + 13, y + 46 + step * k, 228));
    ctx.beginPath();
    ctx.moveTo(x + 213, y + 91); ctx.lineTo(x + 242, y + 91); ctx.lineTo(x + 235, y + 84);
    ctx.moveTo(x + 242, y + 91); ctx.lineTo(x + 235, y + 98);
    ctx.strokeStyle = '#e8d69c'; ctx.lineWidth = 2; ctx.stroke();
    const nx = Math.sin(sign.yaw), nz = Math.cos(sign.yaw), ground = hf.heightAt(sign.x, sign.z);
    const points = [[-0.748, 1.54], [0.748, 1.54], [0.748, 2.22], [-0.748, 2.22]];
    const texCoords = [[x + 1, y + cellH - 1], [x + cellW - 1, y + cellH - 1], [x + cellW - 1, y + 1], [x + 1, y + 1]];
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const [u, v] = points[k];
      positions.push(sign.x + nz * u + nx * 0.054, ground + v, sign.z - nx * u + nz * 0.054);
      uv.push(texCoords[k][0] / canvas.width, 1 - texCoords[k][1] / canvas.height);
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map, toneMapped: false }));
  mesh.name = 'wayfinding faces';
  return mesh;
}
