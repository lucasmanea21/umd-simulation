// Scaffold entry point. The walkable world (slice 2) replaces the placeholder scene below.
// Contract used by scripts/eval.mjs: window.__umd = { ready: boolean, stats(): {...}, sampleFps(ms): Promise<number> }.
import * as THREE from 'three';

declare global {
  interface Window {
    __umd?: {
      ready: boolean;
      stats: () => { drawCalls: number; triangles: number; geometries: number; textures: number };
      sampleFps: (ms: number) => Promise<number>;
    };
  }
}

const container = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9cc3e6);
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 5000);
camera.position.set(0, 1.7, 0);

scene.add(new THREE.HemisphereLight(0xdfeeff, 0x4a5a3a, 1.0));
const sun = new THREE.DirectionalLight(0xffffff, 1.5);
sun.position.set(200, 400, 100);
scene.add(sun);

const ground = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.MeshLambertMaterial({ color: 0x6f9a4f }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

const placeholder = new THREE.Mesh(new THREE.BoxGeometry(20, 12, 40), new THREE.MeshLambertMaterial({ color: 0xa0442c }));
placeholder.position.set(0, 6, -60);
scene.add(placeholder);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

let frames = 0;
renderer.setAnimationLoop(() => {
  frames++;
  renderer.render(scene, camera);
});

window.__umd = {
  ready: true,
  stats: () => ({
    drawCalls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    geometries: renderer.info.memory.geometries,
    textures: renderer.info.memory.textures,
  }),
  sampleFps: (ms: number) =>
    new Promise((resolve) => {
      const f0 = frames;
      const t0 = performance.now();
      setTimeout(() => resolve(((frames - f0) * 1000) / (performance.now() - t0)), ms);
    }),
};
