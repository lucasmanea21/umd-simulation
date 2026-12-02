import * as THREE from 'three';

const geometry = new THREE.ConeGeometry(0.13, 0.54, 6, 1, true);
geometry.rotateX(Math.PI);
geometry.translate(0, -0.27, 0);
const material = new THREE.MeshBasicMaterial({
  color: 0xff862e, transparent: true, opacity: 0.9,
  blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
});

export class JetFlame extends THREE.Mesh {
  constructor() {
    super(geometry, material);
    this.name = 'Jet flame';
    this.position.set(0, 1.03, 0.25);
    this.rotation.x = -0.24;
    this.visible = false;
  }

  update(jetting: boolean, now: number) {
    this.visible = jetting;
    if (jetting) this.scale.y = 1 + 0.16 * Math.sin(now * 0.047) + 0.1 * Math.sin(now * 0.081);
  }
}
