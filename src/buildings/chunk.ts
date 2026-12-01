import * as THREE from 'three';
import { distanceToChunkSquared, withinDistance } from '../perf/quality';
import { BSoup } from './soup';

interface FootprintRange {
  start: number;
  end: number;
  bounds: THREE.Box3;
  visible: boolean;
  details: DetailRange[];
}

interface DetailRange {
  start: number;
  farEnd: number;
  end: number;
  distance: number;
  bounds: THREE.Box3;
  near?: boolean;
}

/** Store both versions in the same vertex buffer. Only the active triangles are indexed. */
export class BuildingChunk extends BSoup {
  private footprints: FootprintRange[] = [];
  private details: DetailRange[] = [];
  private footprintStart = 0;

  private boundsFor(start: number, end: number) {
    const bounds = new THREE.Box3();
    const point = new THREE.Vector3();
    for (let i = start * 3; i < end * 3; i += 3) {
      bounds.expandByPoint(point.fromArray(this.pos, i));
    }
    return bounds;
  }

  detail(distance: number, near: () => void, far?: () => void) {
    const start = this.tris * 3;
    far?.();
    const farEnd = this.tris * 3;
    near();
    const end = this.tris * 3;
    if (end === farEnd) return;

    this.details.push({ start, farEnd, end, distance, bounds: this.boundsFor(start, end) });
  }

  endFootprint() {
    const start = this.footprintStart, end = this.tris * 3;
    if (end === start) return;
    this.footprints.push({ start, end, bounds: this.boundsFor(start, end), visible: true, details: this.details });
    this.details = [];
    this.footprintStart = end;
  }

  finish(material: THREE.Material) {
    const geometry = this.build(true);
    if (!geometry) return null;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.matrixAutoUpdate = false;
    mesh.userData.isBuilding = true;

    const bounds = geometry.boundingBox!;
    const count = this.tris * 3;
    const footprints = this.footprints;
    const order = count > 65535 ? new Uint32Array(count) : new Uint16Array(count);
    for (let i = 0; i < count; i++) order[i] = i;
    const indices = new THREE.BufferAttribute(order.slice(), 1).setUsage(THREE.DynamicDrawUsage);
    geometry.setIndex(indices);

    const rebuildIndex = () => {
      let cursor = 0;
      const copy = (start: number, end: number) => {
        if (end <= start) return;
        indices.array.set(order.subarray(start, end), cursor);
        cursor += end - start;
      };
      for (const footprint of footprints) {
        if (!footprint.visible) continue;
        let source = footprint.start;
        for (const range of footprint.details) {
          if (range.near) {
            copy(source, range.start);
            copy(range.farEnd, range.end);
          } else {
            copy(source, range.farEnd);
          }
          source = range.end;
        }
        copy(source, footprint.end);
      }
      geometry.setDrawRange(0, cursor);
      if (cursor > 0) {
        indices.clearUpdateRanges();
        indices.addUpdateRange(0, cursor);
        indices.needsUpdate = true;
      }
    };
    rebuildIndex();

    return {
      mesh,
      update(position: THREE.Vector3, frustum: THREE.Frustum, fogFar: number, shadowRange: number) {
        const nearShadows = (box: THREE.Box3) => shadowRange > 0 && box.distanceToPoint(position) <= shadowRange;
        if (distanceToChunkSquared(bounds, position) > (fogFar + 2) ** 2
          || (!frustum.intersectsBox(bounds) && !nearShadows(bounds))) {
          mesh.visible = false;
          return;
        }
        let changed = false;
        for (const footprint of footprints) {
          const visible = frustum.intersectsBox(footprint.bounds) || nearShadows(footprint.bounds);
          changed ||= visible !== footprint.visible;
          footprint.visible = visible;
          if (!visible) continue;
          for (const range of footprint.details) {
            const dy = Math.max(range.bounds.min.y - position.y, position.y - range.bounds.max.y, 0);
            const distance = distanceToChunkSquared(range.bounds, position) + dy * dy;
            const near = withinDistance(distance, range.distance, range.near);
            changed ||= near !== range.near;
            range.near = near;
          }
        }
        if (changed) rebuildIndex();
        mesh.visible = geometry.drawRange.count > 0;
      },
    };
  }
}
