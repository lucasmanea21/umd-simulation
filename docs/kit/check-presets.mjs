import assert from 'node:assert/strict';
import { Box3, InstancedMesh, Mesh, Vector2 } from 'three';
import { createServer } from 'vite';

const root = new URL('../../', import.meta.url).pathname;
const vite = await createServer({
  root, configFile: false, server: { middlewareMode: true, watch: null, ws: false },
  appType: 'custom',
});

function inspect(building) {
  const totals = { vertices: 0, triangles: 0, meshes: 0 };
  building.traverse(object => {
    if (!(object instanceof Mesh)) return;
    const { index, attributes } = object.geometry;
    const positions = attributes.position;
    const copies = object instanceof InstancedMesh ? object.count : 1;
    assert(positions.count > 0 && positions.array.every(Number.isFinite), 'Invalid vertex positions');
    assert(!index || index.array.every(value => value < positions.count), 'Invalid geometry index');
    totals.vertices += positions.count * copies;
    totals.triangles += (index?.count ?? positions.count) / 3 * copies;
    totals.meshes++;
  });
  const bounds = new Box3().setFromObject(building);
  const boundsM = [bounds.min, bounds.max].map(point => point.toArray().map(v => +v.toFixed(2)));
  assert(boundsM.flat().every(Number.isFinite), 'Missing bounds');
  assert(bounds.min.y >= -0.001 && bounds.max.y > 0, 'Invalid elevation');
  building.traverse(object => {
    if (object instanceof InstancedMesh) object.dispose();
    if (object instanceof Mesh) object.geometry.dispose();
  });
  return { ...totals, boundsM };
}

try {
  const { buildGeorgianBuilding, disposeKit } = await vite.ssrLoadModule('/src/kit/index.ts');
  const { facadePresets } = await vite.ssrLoadModule('/src/kit/presets.ts');

  for (const [id, { footprint, params }] of Object.entries(facadePresets)) {
    const high = buildGeorgianBuilding(footprint, params);
    assert(high.children.some(object => object instanceof InstancedMesh));
    const low = buildGeorgianBuilding(footprint, { ...params, lod: 'low' });
    const detailed = inspect(high);
    const simple = inspect(low);
    assert(detailed.meshes < 10, `${id}: mesh budget exceeded`);
    assert(simple.meshes <= 2 && simple.triangles < detailed.triangles, `${id}: invalid low LOD`);
    console.log(JSON.stringify({ id, high: detailed, low: simple }));
  }

  const pentagon = [[0, 0], [14, 0], [18, 6], [12, 12], [0, 8]].map(p => new Vector2(...p));
  const convex = buildGeorgianBuilding(pentagon, facadePresets.academic.params);
  assert.equal(convex.userData.kitFallback, undefined);
  const forward = inspect(convex);
  const reverse = inspect(buildGeorgianBuilding([...pentagon].reverse(), facadePresets.academic.params));
  assert.deepEqual(forward.boundsM, reverse.boundsM, 'Footprint winding changed the overall bounds');
  const concave = [[0, 0], [16, 0], [16, 6], [6, 6], [6, 12], [0, 12]].map(p => new Vector2(...p));
  const fallback = buildGeorgianBuilding(concave);
  assert.equal(fallback.userData.kitFallback, 'concave footprint');
  assert.equal(inspect(fallback).meshes, 3);
  const degenerate = buildGeorgianBuilding([new Vector2(0, 0), new Vector2(1, 0), new Vector2(2, 0)]);
  assert.equal(degenerate.userData.kitFallback, 'degenerate footprint');
  assert.equal(degenerate.children.length, 0);
  disposeKit();
  console.log('PASS: five presets in both LODs, convex winding, concave fallback and degenerate input.');
} finally {
  await vite.close();
}
