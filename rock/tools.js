// The Ramp Rock toolkit: a chisel, a hammer and a bundle of TNT, built from
// simple shapes. Each one is modelled with the spot it touches the stone at the
// origin, pushing along -Z, so the page can point any of them at a click.

import * as THREE from 'three';

const steel = new THREE.MeshStandardMaterial({ color: 0xb9bcbf, metalness: 0.85, roughness: 0.34, flatShading: true });
const iron = new THREE.MeshStandardMaterial({ color: 0x4a4b4d, metalness: 0.7, roughness: 0.45, flatShading: true });
const wood = new THREE.MeshStandardMaterial({ color: 0xc08a52, roughness: 0.7 });
const red = new THREE.MeshStandardMaterial({ color: 0xd5281c, roughness: 0.6 });
const cap = new THREE.MeshStandardMaterial({ color: 0xa81d13, roughness: 0.8 });
const tape = new THREE.MeshStandardMaterial({ color: 0x1a1919, roughness: 0.6 });
const cord = new THREE.MeshStandardMaterial({ color: 0x4b463d, roughness: 0.9 });

// A cylinder lying along Z, from z0 (radius r0) to z1 (radius r1).
function rodZ(r0, r1, z0, z1, mat, sides = 24) {
  const g = new THREE.CylinderGeometry(r1, r0, z1 - z0, sides).rotateX(Math.PI / 2);
  const m = new THREE.Mesh(g, mat);
  m.position.z = (z0 + z1) / 2;
  return m;
}
function rodY(r0, r1, y0, y1, mat, sides = 24) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, y1 - y0, sides), mat);
  m.position.y = (y0 + y1) / 2;
  return m;
}

function makeChisel() {
  const g = new THREE.Group();
  // Blade: a square bar drawn out to a wide, thin edge.
  const blade = new THREE.BoxGeometry(1, 1, 0.62, 1, 1, 1);
  const p = blade.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const tip = p.getZ(i) < 0;
    p.setXYZ(i, p.getX(i) * (tip ? 0.4 : 0.2), p.getY(i) * (tip ? 0.025 : 0.2), tip ? 0 : 0.62);
  }
  blade.computeVertexNormals();
  g.add(new THREE.Mesh(blade, steel));
  g.add(rodZ(0.115, 0.115, 0.6, 1.2, steel, 8));
  g.add(rodZ(0.15, 0.15, 1.12, 1.26, steel));      // collar
  g.add(rodZ(0.135, 0.185, 1.26, 1.95, wood));     // plain wooden handle
  g.add(rodZ(0.185, 0.15, 1.95, 2.06, wood));
  return g;
}

export const GRIP = new THREE.Vector3(0, -2.35, 0.48); // where the hand holds the hammer
function makeHammer() {
  const g = new THREE.Group();
  // Head: eight-sided club hammer, both faces bevelled.
  const head = new THREE.Group();
  const spin = Math.PI / 8;
  for (const m of [rodZ(0.25, 0.31, 0, 0.09, iron, 8), rodZ(0.31, 0.31, 0.09, 0.87, iron, 8), rodZ(0.31, 0.25, 0.87, 0.96, iron, 8)]) {
    m.rotation.z = spin;
    head.add(m);
  }
  // Bright, worn striking faces.
  for (const z of [-0.002, 0.958]) {
    const f = rodZ(0.235, 0.235, z, z + 0.004, steel, 8);
    f.rotation.z = spin;
    head.add(f);
  }
  g.add(head);
  const shaft = new THREE.Group();
  shaft.add(rodY(0.14, 0.098, -2.75, 0.36, wood)); // plain wooden handle
  shaft.add(rodY(0.115, 0.14, -2.82, -2.75, wood));
  shaft.position.z = 0.48;
  shaft.scale.x = 0.8;
  g.add(shaft);
  return g;
}

function labelTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 200;
  const x = c.getContext('2d');
  x.fillStyle = '#F3F0EA';
  x.fillRect(0, 0, 512, 200);
  x.fillStyle = '#0C0A08';
  x.fillRect(0, 0, 512, 12);
  x.fillRect(0, 188, 512, 12);
  x.font = '800 150px "Helvetica Neue", Arial, sans-serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText('TNT', 256, 106);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const R = 0.19; // one stick
function makeTNT() {
  const g = new THREE.Group();
  [-1, 0, 1].forEach((k) => {
    const s = new THREE.Group();
    s.add(rodY(R, R, -0.62, 0.62, red));
    s.add(rodY(R * 0.82, R * 0.82, -0.635, 0.635, cap));
    s.position.set(k * R * 2.02, k ? 0 : 0.05, R + 0.02);
    g.add(s);
  });
  for (const y of [-0.42, 0.42]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(R * 6.16, 0.07, R * 2.1), tape);
    b.position.set(0, y, R + 0.02);
    g.add(b);
  }
  const label = new THREE.Mesh(
    new THREE.BoxGeometry(R * 6.12, 0.46, 0.03),
    new THREE.MeshStandardMaterial({ map: labelTexture(), roughness: 0.8 }),
  );
  label.position.set(0, 0, R * 2 + 0.03);
  g.add(label);
  // Fuse: starts in the middle stick; burns from the loose end back.
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.64, R), new THREE.Vector3(0.02, 0.86, R + 0.03), new THREE.Vector3(0.2, 1.02, R + 0.08),
    new THREE.Vector3(0.4, 0.98, R + 0.16), new THREE.Vector3(0.5, 1.14, R + 0.2), new THREE.Vector3(0.64, 1.26, R + 0.2),
  ]);
  const fuse = new THREE.Mesh(new THREE.TubeGeometry(curve, FUSE_SEG, 0.028, 7), cord);
  fuse.name = 'fuse';
  g.add(fuse);
  g.userData.curve = curve;
  return g;
}
const FUSE_SEG = 48;

// Burn the fuse down: u = 0 fresh, 1 gone. Returns where the spark is (model space).
export function burnFuse(bomb, u) {
  const fuse = bomb.getObjectByName('fuse');
  const left = Math.round(FUSE_SEG * (1 - u));
  fuse.geometry.setDrawRange(0, left * 7 * 6);
  return bomb.userData.curve.getPointAt(left / FUSE_SEG);
}
// A live bundle: its own fuse geometry, everything else shared.
export function cloneTNT(tnt) {
  const b = tnt.clone();
  b.userData = { curve: tnt.userData.curve };
  const fuse = b.getObjectByName('fuse');
  fuse.geometry = fuse.geometry.clone();
  return b;
}

export function makeTools() {
  const tools = { chisel: makeChisel(), hammer: makeHammer(), tnt: makeTNT() };
  for (const t of Object.values(tools)) t.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  return tools;
}

// Take each tool's picture once for its button, with the page's own renderer.
const POSE = { // turn (x, y, z), and how tall the view is
  chisel: [[-0.95, 0.75, 0.15], 2.0],
  hammer: [[0.25, -0.95, -0.62], 3.15],
  tnt: [[0.12, -0.42, -0.14], 2.2],
};
export function drawIcons(renderer, env, tools, canvases) {
  const S = 400;
  const scene = new THREE.Scene();
  scene.environment = env;
  scene.environmentIntensity = 0.9;
  // The same kinds of light as the page has, so the same materials serve both.
  const sun = new THREE.DirectionalLight(0xffffff, 2.6);
  sun.position.set(3, 5, 6);
  sun.castShadow = true;
  sun.shadow.intensity = 0;
  sun.shadow.mapSize.set(64, 64);
  scene.add(sun, new THREE.HemisphereLight(0xffffff, 0xffffff, 0));
  const dpr = renderer.getPixelRatio();
  const alpha = renderer.getClearAlpha();
  renderer.setClearAlpha(0);
  for (const [name, canvas] of Object.entries(canvases)) {
    const [[rx, ry, rz], tall] = POSE[name];
    const holder = new THREE.Group();
    const model = tools[name].clone();
    model.position.set(0, 0, 0);
    model.quaternion.identity();
    model.visible = true;
    holder.add(model);
    holder.rotation.set(rx, ry, rz);
    scene.add(holder);
    const mid = new THREE.Box3().setFromObject(holder, true).getCenter(new THREE.Vector3());
    const cam = new THREE.OrthographicCamera(-tall / 2, tall / 2, tall / 2, -tall / 2, 0.1, 40);
    cam.position.set(mid.x, mid.y, mid.z + 15);
    renderer.setViewport(0, 0, S / dpr, S / dpr);
    renderer.setScissor(0, 0, S / dpr, S / dpr);
    renderer.setScissorTest(true);
    renderer.render(scene, cam);
    canvas.width = canvas.height = S;
    canvas.getContext('2d').drawImage(renderer.domElement, 0, renderer.domElement.height - S, S, S, 0, 0, S, S);
    // Its shadow: the tool itself drawn out of sight, so only the blurred shape lands.
    const shade = canvas.previousElementSibling;
    shade.width = shade.height = S;
    const x = shade.getContext('2d');
    x.shadowColor = '#0C0A08';
    x.shadowBlur = 26;
    x.shadowOffsetX = S * 2;
    x.drawImage(canvas, -S * 2, 0);
    scene.remove(holder);
  }
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, innerWidth, innerHeight);
  renderer.setClearAlpha(alpha);
}
