// Ramp Rock: the concrete Ramp logo built in Blender (logo_concrete_v3.blend),
// baked to a GLB (colour + normal maps), pre-broken into 71 chunks, pebbles to
// slabs (fracture_glb_v2.py) and shown with three.js. Rapier does the physics.
// Drag to turn it round, scroll or pinch to zoom, click or tap to use the tool
// you've picked (1 chisel, 2 hammer, 3 TNT). It puts itself back afterwards.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { HorizontalBlurShader } from 'three/addons/shaders/HorizontalBlurShader.js';
import { VerticalBlurShader } from 'three/addons/shaders/VerticalBlurShader.js';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';
import RAPIER from 'https://cdn.jsdelivr.net/npm/@dimforge/rapier3d-compat@0.14.0/rapier.es.js';

import { makeTools, drawIcons, burnFuse, cloneTNT, GRIP } from './tools.js?v=3';

const BG = 0xF9F8F5; // Surface Gray
const FLOOR = { color: 0xE2E1DD, near: 12, far: 90 }; // greyer floor, melting into the page colour far off
const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const EMBEDDED = document.documentElement.classList.contains('embedded');

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); // alpha: for the button pictures
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
renderer.debug.checkShaderErrors = location.search.includes('debug'); // checking makes them build one at a time
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.VSMShadowMap; // soft-edged, no hard slivers
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(BG);
// Soft studio reflections, a touch of grey bounce, like the Blender render.
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;

const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.1, 200);

// Key light high in the sky behind the camera, off to the right, so the
// shadow falls behind the stone and a little to the left. It stays put when you turn
// the view.
const key = new THREE.DirectionalLight(0xffffff, 2.3);
const KEY_ELEV = THREE.MathUtils.degToRad(58); // height of the light
const KEY_SWING = THREE.MathUtils.degToRad(35); // a little to the camera's right
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024); // lower res blurs wider
key.shadow.radius = 24;
key.shadow.blurSamples = 25;
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.02;
Object.assign(key.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 80 });
scene.add(key);
scene.add(new THREE.HemisphereLight(0xffffff, 0x9d9d9a, 0.45));

// The floor's own grey: a wide sweep, like a studio cove, with no hard horizon.
const cove = new THREE.Mesh(
  new THREE.CircleGeometry(FLOOR.far, 64).rotateX(-Math.PI / 2),
  new THREE.ShaderMaterial({
    uniforms: { col: { value: new THREE.Color(FLOOR.color) }, near: { value: FLOOR.near }, far: { value: FLOOR.far } },
    vertexShader: 'varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 col; uniform float near, far; varying vec2 vP;
      float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        float a = 1.0 - smoothstep(near, far, length(vP));
        gl_FragColor = vec4(col, a + (h(gl_FragCoord.xy) - 0.5) * 0.03); // a little noise, so the fade doesn't band
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false,
  }),
);
cove.position.y = -0.01;
cove.renderOrder = -2;
scene.add(cove);

// On top of it, a floor that only shows the shadow.
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(80, 80),
  new THREE.ShadowMaterial({ opacity: 0.12 }),
);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

// Contact shadow: the stone seen from below as a dark silhouette, blurred,
// laid on the floor. Soft ambient grounding that doesn't depend on the light.
const CS = { size: 16, res: 512, height: 2.2, blur: 3.2, darkness: 2.2, opacity: 0.32 };
const csGroup = new THREE.Group();
scene.add(csGroup);
const csTarget = new THREE.WebGLRenderTarget(CS.res, CS.res);
csTarget.texture.generateMipmaps = false;
const csBlurTarget = new THREE.WebGLRenderTarget(CS.res, CS.res);
csBlurTarget.texture.generateMipmaps = false;
const csPlane = new THREE.Mesh(
  new THREE.PlaneGeometry(CS.size, CS.size).rotateX(Math.PI / 2),
  new THREE.MeshBasicMaterial({ map: csTarget.texture, opacity: CS.opacity, transparent: true, depthWrite: false }),
);
csPlane.renderOrder = 1;
csPlane.scale.y = -1;
csPlane.position.y = 0.002;
csGroup.add(csPlane);
const csBlurPlane = new THREE.Mesh(csPlane.geometry);
csBlurPlane.visible = false;
csGroup.add(csBlurPlane);
const csCam = new THREE.OrthographicCamera(-CS.size / 2, CS.size / 2, CS.size / 2, -CS.size / 2, 0, CS.height);
csCam.rotation.x = Math.PI / 2; // look up from the floor
csGroup.add(csCam);
const csDepth = new THREE.MeshDepthMaterial();
csDepth.userData.darkness = { value: CS.darkness };
csDepth.onBeforeCompile = (sh) => {
  sh.uniforms.darkness = csDepth.userData.darkness;
  sh.fragmentShader = 'uniform float darkness;\n' + sh.fragmentShader.replace(
    'gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );',
    'gl_FragColor = vec4( vec3( 0.0 ), ( 1.0 - fragCoordZ ) * darkness );',
  );
};
csDepth.depthTest = false;
csDepth.depthWrite = false;
const hBlur = new THREE.ShaderMaterial(HorizontalBlurShader);
const vBlur = new THREE.ShaderMaterial(VerticalBlurShader);
hBlur.depthTest = vBlur.depthTest = false;

function blurShadow(amount) {
  csBlurPlane.visible = true;
  csBlurPlane.material = hBlur;
  hBlur.uniforms.tDiffuse.value = csTarget.texture;
  hBlur.uniforms.h.value = amount / 256;
  renderer.setRenderTarget(csBlurTarget);
  renderer.render(csBlurPlane, csCam);
  csBlurPlane.material = vBlur;
  vBlur.uniforms.tDiffuse.value = csBlurTarget.texture;
  vBlur.uniforms.v.value = amount / 256;
  renderer.setRenderTarget(csTarget);
  renderer.render(csBlurPlane, csCam);
  csBlurPlane.visible = false;
}

// Drawn once at rest; redrawn every frame while chunks are moving.
function bakeContactShadow() {
  const bg = scene.background;
  scene.background = null;
  floor.visible = cove.visible = csPlane.visible = false;
  fx.visible = hand.visible = false; // dust and the tool in your hand don't cast a contact shadow
  scene.overrideMaterial = csDepth;
  const clear = renderer.getClearAlpha();
  renderer.setClearAlpha(0);
  renderer.setRenderTarget(csTarget);
  renderer.clear();
  renderer.render(scene, csCam);
  scene.overrideMaterial = null;
  blurShadow(CS.blur);
  blurShadow(CS.blur * 0.4); // second, finer pass smooths the banding
  renderer.setRenderTarget(null);
  renderer.setClearAlpha(clear);
  scene.background = bg;
  floor.visible = true;
  csPlane.visible = true;
  cove.visible = true;
  fx.visible = hand.visible = true;
}

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.enablePan = false;
controls.maxPolarAngle = Math.PI * 0.49; // never under the floor
controls.minDistance = 8;
controls.maxDistance = 45;


// ---------------------------------------------------------------- breaking

// What each tool does. wear: how much of the whole a hit uses up (15 brings it
// down). hurt: damage to the chunk you hit; splash and spill: how far it reaches
// round that, and how strongly. chips, big, dust: what flies off.
const WEAR_TO_BREAK = 15;
const TOOLS = {
  chisel: { wear: 0.2, hurt: 0.5, splash: 0, spill: 0, chips: 5, big: 0.1, dust: 4, shake: 0.02, scar: 0.34, nudge: 0.4 },
  hammer: { wear: 1, hurt: 1, splash: 1.7, spill: 0.55, chips: 11, big: 0.3, dust: 12, shake: 0.07, scar: 0.8, nudge: 1 },
  tnt: {},
};
const GRAVITY = 22;         // a bit more than real, so it falls with weight
const BREAK_AT = [0.9, 1.4];  // damage an average chunk takes before it drops out; small ones take less, slabs more
const BASE_BREAK = 1.7;     // chunks on the floor are tougher
const NUDGE = 0.035;        // how far a hit knocks a chunk back: opens the cracks
const MAX_SHARDS = 260;
const MAX_SCARS = 48;
const FRAME = 1 / 24;       // one held frame

const fx = new THREE.Group(); // dust and shards
scene.add(fx);
const hand = new THREE.Group(); // the tool you're holding
scene.add(hand);

let world;
const chunks = [];     // { obj, body, home, homeQ, off, rot, dmg, breakAt, loose, nb, grounded, mats }
let wear = 0;
let state = 'loading'; // 'intact' | 'broken' | 'rebuilding'
let unsettled = false; // anything off home, so the contact shadow is redrawn
let shake = 0;
const shards = [];
const dust = [];

const v3 = () => new THREE.Vector3();
const rand = (a, b) => a + Math.random() * (b - a);

// Soft round dust puff texture.
const dustTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.5, 'rgba(255,255,255,0.45)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
// Chips: five lumpy stones, drawn in batches so a blast's worth stays quick.
const shardMat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
const stones = [0, 1, 2, 3, 4].map((k) => {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const pos = g.attributes.position;
  const at = {}; // the same corner moves the same way in every face it belongs to
  for (let i = 0; i < pos.count; i++) {
    const key = [pos.getX(i), pos.getY(i), pos.getZ(i)].map((v) => v.toFixed(3)).join();
    const r = (at[key] ||= 0.62 + Math.random() * 0.5);
    pos.setXYZ(i, pos.getX(i) * r, pos.getY(i) * r * (0.55 + k * 0.11), pos.getZ(i) * r * (1.15 - k * 0.08));
  }
  const m = new THREE.InstancedMesh(g, shardMat, MAX_SHARDS);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.setColorAt(0, new THREE.Color(1, 1, 1));
  m.count = 0;
  m.castShadow = m.receiveShadow = true;
  m.frustumCulled = false;
  scene.add(m); // not in fx: the stones do get a contact shadow
  return m;
});
// Dust for the big one: the same softness, but lumpy.
const smokeTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 22; i++) {
    const a = rand(0, 6.28), d = rand(0, 34), r = rand(12, 28);
    const x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d;
    const b = g.createRadialGradient(x, y, 0, x, y, r);
    b.addColorStop(0, 'rgba(255,255,255,0.4)');
    b.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = b;
    g.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(c);
})();
const TINT = new THREE.Color(0x8f8f8c); // colour a chunk darkens toward as it weakens

// The furthest points of a chunk in 42 directions: plenty for it to tumble on,
// and far quicker than a hull with every bump in it.
const LOOKS = (() => {
  const a = new THREE.IcosahedronGeometry(1, 1).attributes.position, seen = new Map();
  for (let i = 0; i < a.count; i++) { const v = v3().fromBufferAttribute(a, i); seen.set(v.toArray().map((x) => x.toFixed(3)).join(), v); }
  return [...seen.values()];
})();
function outermost(pts) {
  const keep = new Set();
  for (const l of LOOKS) {
    let best = -Infinity, at = 0;
    for (let i = 0; i < pts.length; i += 3) {
      const d = pts[i] * l.x + pts[i + 1] * l.y + pts[i + 2] * l.z;
      if (d > best) { best = d; at = i; }
    }
    keep.add(at);
  }
  return new Float32Array([...keep].flatMap((i) => [pts[i], pts[i + 1], pts[i + 2]]));
}

Promise.all([
  RAPIER.init(),
  new GLTFLoader().loadAsync('logo_concrete_chunks.glb?v=2'),
]).then(async ([, gltf]) => {
  world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = 1 / 60;
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(60, 0.5, 60).setTranslation(0, -0.5, 0).setFriction(0.9).setRestitution(0.05),
  );

  // Centre the whole stone on the floor.
  const box = new THREE.Box3().setFromObject(gltf.scene);
  const c = box.getCenter(v3());
  const shift = new THREE.Vector3(-c.x, -box.min.y, -c.z);
  const byName = {};
  for (const node of [...gltf.scene.children]) {
    const obj = node;
    obj.position.add(shift);
    scene.add(obj);
    const mats = [];
    const pts = [];
    obj.updateMatrixWorld(true);
    const inv = obj.matrixWorld.clone().invert();
    obj.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      // Own copy of the material so each chunk can darken on its own.
      o.material = o.material.clone();
      o.material.envMapIntensity = 0.5;
      if (o.material.name === 'inside') roughCut(o.material);
      o.material.userData.base = o.material.color.clone();
      mats.push(o.material);
      o.userData.chunk = chunks.length;
      meshList.push(o);
      const pos = o.geometry.attributes.position;
      const m = inv.clone().multiply(o.matrixWorld);
      for (let i = 0; i < pos.count; i++) {
        const p = v3().fromBufferAttribute(pos, i).applyMatrix4(m);
        pts.push(p.x, p.y, p.z);
      }
    });
    const wb = new THREE.Box3().setFromObject(obj);
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(obj.position.x, obj.position.y, obj.position.z),
    );
    const desc = RAPIER.ColliderDesc.convexHull(outermost(pts));
    const col = desc && world.createCollider(desc.setDensity(2.2).setFriction(0.8).setRestitution(0.08), body);
    byName[obj.name] = chunks.length;
    chunks.push({
      obj, body, mats,
      home: obj.position.clone(),
      homeQ: obj.quaternion.clone(),
      off: v3(), rot: v3(),
      dmg: 0, breakAt: 0, loose: false,
      size: Math.cbrt(col ? col.volume() : 0.1), // swapped for size against the middle chunk, below
      nb: [],
      grounded: wb.min.y < 0.12,
    });
  }
  // Neighbours: chunks that share a cut face have vertices in the same spot.
  // Bucket every vertex on a small grid and link chunks that share a bucket.
  const CELL = 0.04;
  const grid = new Map();
  chunks.forEach((ch, i) => {
    ch.obj.updateMatrixWorld(true);
    ch.obj.traverse((o) => {
      if (!o.isMesh) return;
      const pos = o.geometry.attributes.position;
      const p = v3();
      for (let k = 0; k < pos.count; k++) {
        p.fromBufferAttribute(pos, k).applyMatrix4(o.matrixWorld);
        const key = `${Math.round(p.x / CELL)},${Math.round(p.y / CELL)},${Math.round(p.z / CELL)}`;
        let set = grid.get(key);
        if (!set) grid.set(key, (set = new Set()));
        set.add(i);
      }
    });
  });
  const link = new Map(); // "i,j" -> shared buckets
  for (const set of grid.values()) {
    if (set.size < 2) continue;
    const a = [...set];
    for (let x = 0; x < a.length; x++) for (let y = x + 1; y < a.length; y++) {
      const k = a[x] < a[y] ? `${a[x]},${a[y]}` : `${a[y]},${a[x]}`;
      link.set(k, (link.get(k) || 0) + 1);
    }
  }
  for (const [k, n] of link) {
    if (n < 6) continue; // a few stray verts isn't a shared face
    const [i, j] = k.split(',').map(Number);
    chunks[i].nb.push(j);
    chunks[j].nb.push(i);
  }
  const mid = chunks.map((ch) => ch.size).sort((a, b) => a - b)[chunks.length >> 1];
  for (const ch of chunks) ch.size /= mid;
  resetDamage();

  const h = box.max.y - box.min.y;
  controls.target.set(0, h * 0.45, 0);
  // Opening framing, pulled back so the stone fills about 65% of what it did.
  // Front on, eye level with a touch of height.
  const SHOT = 1 / 0.65;
  const dist = h * 2.85 * SHOT * Math.max(1, 0.76 / camera.aspect); // further back on a phone, so it all fits
  const camAz = 0; // straight on
  const camEl = THREE.MathUtils.degToRad(5); // looking a hair down
  camera.position.set(
    Math.sin(camAz) * Math.cos(camEl) * dist,
    h * 0.45 + Math.sin(camEl) * dist,
    Math.cos(camAz) * Math.cos(camEl) * dist,
  );
  key.target.position.set(0, h * 0.3, 0);
  scene.add(key.target);
  controls.update();
  placeKey();
  await warmUp();
  bakeContactShadow();
  state = 'intact';
  document.getElementById('load').style.opacity = 0;
  window.ready = true;
});

// Cut faces: plain grey from Blender, turned into broken concrete here:
// stones (aggregate) in a mix of greys and warm tones set in a sandy matrix,
// with air-bubble pits, and a bump so it all catches the light. Built from the
// chunk's own coordinates, so every face of it lines up.
const CUT_GLSL = `
varying vec3 vCutPos;
float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
vec3 h33(vec3 p) { return vec3(h3(p), h3(p + 19.19), h3(p + 47.7)); }
float n3(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
// Nearest cell point: distance and that cell's id.
vec2 vor(vec3 x, out vec3 cid) {
  vec3 i = floor(x); vec3 f = fract(x); float best = 9.0; cid = i;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int xx = -1; xx <= 1; xx++) {
    vec3 g = vec3(float(xx), float(y), float(z));
    vec3 o = h33(i + g);
    float d = length(g + o - f);
    if (d < best) { best = d; cid = i + g; }
  }
  return vec2(best, h3(cid));
}
// Colour and height of the broken surface at p.
void cutSurf(vec3 p, inout vec3 col, out float hgt) {
  vec3 base = col;
  float blot = n3(p * 2.5) * 0.6 + n3(p * 7.0) * 0.4;
  float sand = n3(p * 28.0) * 0.6 + n3(p * 55.0) * 0.4;
  col = base * (0.84 + 0.2 * blot + 0.1 * (sand - 0.5));
  hgt = 0.0;
  // Aggregate: about half the cells hold a stone, each its own size and colour.
  vec3 cid;
  vec3 warp = vec3(n3(p * 3.0), n3(p * 3.0 + 11.0), n3(p * 3.0 + 23.0)) - 0.5;
  vec2 v = vor(p * 6.5 + warp * 1.1, cid);
  // Lumpy, angular-ish edges rather than neat circles.
  v.x *= 0.8 + 0.45 * n3(p * 26.0 + cid * 1.7);
  float r = 0.38 + 0.22 * h3(cid + 3.1);
  if (v.y > 0.22) {
    float k = h3(cid + 9.7);
    vec3 stone = k < 0.3 ? vec3(0.22, 0.22, 0.22) : k < 0.55 ? vec3(0.42, 0.36, 0.29)
               : k < 0.8 ? vec3(0.62, 0.6, 0.56) : vec3(0.3, 0.27, 0.24);
    stone *= 0.92 + 0.16 * n3(p * 18.0 + cid);
    float in_ = 1.0 - smoothstep(r - 0.03, r, v.x);
    float rim = smoothstep(r - 0.06, r - 0.02, v.x) * in_;
    col = mix(col, stone, in_);
    col *= 1.0 - 0.35 * rim;               // a dark line where stone meets mortar
    hgt += in_ * (0.5 + 0.3 * (1.0 - v.x / r)); // stones stand proud
  }
  // Air bubbles: small round pits, darker inside.
  vec3 bid;
  vec2 b = vor(p * 24.0, bid);
  if (b.y > 0.8) {
    float br = 0.16 + 0.12 * h3(bid + 5.0);
    float pit = 1.0 - smoothstep(br - 0.05, br, b.x);
    col *= 1.0 - 0.35 * pit;
    hgt -= pit * 0.5;
  }
}
`;
const CUT_BUMP = 0.005; // how deep the bump reads

// grain: scales the pattern, for shapes drawn at another size (the chips).
// scar: a chipped patch on the skin, with a ragged edge cut out of its square.
function roughCut(mat, { grain = 1, scar = false } = {}) {
  mat.defines = { ...mat.defines, CUT_GRAIN: grain.toFixed(3) };
  if (scar) mat.defines.SCAR = '';
  mat.flatShading = true;
  mat.color.set(0xc6c4be); // mortar
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCutPos;\n#ifdef SCAR\nvarying vec2 vScar;\n#endif')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vCutPos = position * CUT_GRAIN;
#ifdef SCAR
vScar = uv * 2.0 - 1.0;
#endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n#ifdef SCAR\nvarying vec2 vScar;\n#endif\n' + CUT_GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
float cutH;
{ vec3 c = diffuseColor.rgb; cutSurf(vCutPos, c, cutH);
#ifdef SCAR
  // Ragged outline, dark just inside the lip, dished toward the middle.
  float rr = length(vScar) + (n3(vCutPos * 5.0) - 0.5) * 0.7 + (n3(vCutPos * 17.0) - 0.5) * 0.28;
  if (rr > 0.72) discard;
  c *= mix(0.62, 1.0, smoothstep(0.72, 0.5, rr));
  cutH -= 2.2 * smoothstep(0.72, 0.1, rr);
#endif
  diffuseColor.rgb = c; }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  // Bump from the height: tilt the normal by how the height changes on screen.
  vec3 sp = -vViewPosition;
  vec3 dx = dFdx(sp), dy = dFdy(sp);
  float hx = dFdx(cutH), hy = dFdy(cutH);
  vec3 r1 = cross(dy, normal), r2 = cross(normal, dx);
  float det = dot(dx, r1);
  vec3 grad = sign(det) * (hx * r1 + hy * r2) * ${CUT_BUMP.toFixed(4)} * 40.0;
  normal = normalize(abs(det) * normal - grad);
}`);
  };
}

roughCut(shardMat, { grain: 0.2 });
const scarMat = new THREE.MeshStandardMaterial({ roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, envMapIntensity: 0.5 });
roughCut(scarMat, { scar: true });

function resetDamage() {
  wear = 0;
  for (const ch of chunks) {
    ch.dmg = 0;
    ch.loose = false;
    ch.off.set(0, 0, 0);
    ch.rot.set(0, 0, 0);
    ch.breakAt = THREE.MathUtils.clamp(rand(BREAK_AT[0], BREAK_AT[1]) * ch.size, 0.45, 1.75);
    if (ch.grounded) ch.breakAt = Math.max(ch.breakAt, BASE_BREAK);
    for (const m of ch.mats) m.color.copy(m.userData.base);
  }
}

// ---------------------------------------------------------------- hitting

const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const meshList = [];

function pickAt(x, y) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(meshList, false)[0];
  if (!hit) return null;
  const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
  if (n.dot(ray.ray.direction) > 0) n.negate(); // the side facing you
  return { p: hit.point, n, dir: ray.ray.direction.clone(), mesh: hit.object, chunk: hit.object.userData.chunk };
}
const playable = () => state === 'intact' || state === 'broken';

let down = null;
const pointer = { x: 0, y: 0, over: false, moved: false }; // the mouse; a finger has no hover
const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', (e) => {
  down = { x: e.clientX, y: e.clientY, t: performance.now() };
});
canvas.addEventListener('pointerup', (e) => {
  if (!down || state === 'loading') return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  const quick = performance.now() - down.t < 400;
  down = null;
  pointer.moved = true;
  if (moved > 6 || !quick) return; // that was a drag
  if (!playable()) return;
  const hit = pickAt(e.clientX, e.clientY);
  if (hit) use(hit, e.pointerType !== 'mouse');
});
canvas.addEventListener('pointercancel', () => { down = null; });
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  Object.assign(pointer, { x: e.clientX, y: e.clientY, over: true, moved: true });
});
canvas.addEventListener('pointerleave', () => { pointer.over = false; pointer.moved = true; });

// ---------------------------------------------------------------- the toolkit

let tools = null;      // the models, once loaded
let tool = 'hammer';   // the one picked
let aim = null;        // where the mouse meets the stone
let swing = null;      // { hit, t, landed, touch }
const SWING = { down: 0.07, stay: FRAME, back: 0.26 }; // quick in, one frame on the stone, easing back
const RAISE = 0.62;    // how far back the hammer is held (radians)
const DRAW = 0.45;     // and the chisel (units)
const heldP = new THREE.Vector3();
const heldQ = new THREE.Quaternion();
let heldOn = false;

const CLICK = matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click';
const HINTS = {
  chisel: CLICK + ' to pick pieces out one at a time. Drag to turn it.',
  hammer: CLICK + ' to smash it. 15 hits brings it down. Drag to turn it.',
  tnt: CLICK + ' to stick it on, then stand back. Drag to turn it.',
};
function setUpTools() {
  const buttons = [...document.querySelectorAll('.kit button')];
  drawIcons(renderer, scene.environment, tools, Object.fromEntries(buttons.map((b) => [b.dataset.tool, b.querySelector('.tool')])));
  const choose = (name) => {
    tool = name;
    heldOn = false;
    swing = null;
    pointer.moved = true;
    for (const b of buttons) b.setAttribute('aria-pressed', b.dataset.tool === name);
    document.getElementById('hint').textContent = HINTS[name];
  };
  for (const b of buttons) b.addEventListener('click', () => choose(b.dataset.tool));
  addEventListener('keydown', (e) => {
    const b = !e.metaKey && !e.ctrlKey && !e.altKey && buttons[+e.key - 1];
    if (b) choose(b.dataset.tool);
  });
  choose(tool);
}

// Draw one of everything behind the loading screen. The graphics card builds
// each material the first time it's seen, and that would freeze the first hit.
// Asked for together, it builds them side by side, so this stays short.
async function warmUp() {
  if (EMBEDDED) return renderer.compileAsync(scene, camera);
  tools = makeTools();
  for (const t of Object.values(tools)) { t.position.copy(controls.target); hand.add(t); }
  const patch = new THREE.Mesh(new THREE.PlaneGeometry(0.01, 0.01), scarMat);
  patch.receiveShadow = true;
  patch.position.copy(controls.target);
  scene.add(patch);
  const tiny = new THREE.Matrix4().makeScale(0.001, 0.001, 0.001);
  for (const m of stones) { m.setMatrixAt(0, tiny); m.count = 1; }
  await renderer.compileAsync(scene, camera);
  bakeContactShadow();
  renderer.render(scene, camera);
  for (const t of Object.values(tools)) t.visible = false;
  for (const m of stones) m.count = 0;
  scene.remove(patch);
  setUpTools();
}

// Use the tool on that spot. A click during a swing lands that one first, so
// no click is ever lost.
function use(hit, touch) {
  if (tool === 'tnt') return plant(hit);
  if (swing && !swing.landed) land();
  swing = { hit, t: 0, landed: false, touch, tool };
}
function land() {
  swing.landed = true;
  if (playable()) strike(swing.hit, TOOLS[swing.tool]);
}

// How the tool is held at a spot: which way it pushes, and which way is up.
const sx = new THREE.Vector3(), sy = new THREE.Vector3(), sz = new THREE.Vector3(), basis = new THREE.Matrix4();
function holdAt(hit, name, outP, outQ) {
  const f = hit.dir, r = sx.set(1, 0, 0).applyQuaternion(camera.quaternion), u = sy.set(0, 1, 0).applyQuaternion(camera.quaternion);
  const z = sz;
  if (name === 'tnt') z.copy(hit.n).multiplyScalar(0.6).addScaledVector(f, -0.8);
  else if (name === 'hammer') z.copy(f).multiplyScalar(-0.62).addScaledVector(r, 0.72).addScaledVector(u, 0.12);
  else z.copy(f).multiplyScalar(-0.6).addScaledVector(r, 0.62).addScaledVector(u, 0.62);
  z.normalize();
  const up = u.clone();
  if (name === 'tnt') up.addScaledVector(r, 0.16);
  if (name === 'hammer') { // handle toward you, more so near the floor, so it never goes through it
    const high = THREE.MathUtils.smoothstep(hit.p.y, 0.6, 3);
    up.multiplyScalar(high).addScaledVector(f, 3 - 1.6 * high).addScaledVector(r, -1);
  }
  const x = up.cross(z).normalize();
  const y = z.clone().cross(x);
  outQ.setFromRotationMatrix(basis.makeBasis(x, y, z));
  outP.copy(hit.p);
}
const toP = new THREE.Vector3(), toQ = new THREE.Quaternion(), tilt = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0);
const easeBack = (u) => 1 - Math.pow(1 - u, 3);

function stepHand(dt) {
  if (!tools) return;
  // Look again at what's under the mouse when it, or the stone, has moved.
  if (pointer.moved || (pointer.over && unsettled)) {
    pointer.moved = false;
    aim = pointer.over && !down && playable() ? pickAt(pointer.x, pointer.y) : null;
    canvas.style.cursor = aim ? (tool === 'tnt' ? 'none' : 'crosshair') : '';
  }
  let back = 1; // 1 held back ready, 0 on the stone
  let at = aim;
  if (swing) {
    swing.t += dt;
    const t = swing.t;
    if (!swing.landed && t >= SWING.down) land();
    if (t < SWING.down) back = 1 - (t / SWING.down) ** 2;
    else back = easeBack(Math.min(1, Math.max(0, t - SWING.down - SWING.stay) / SWING.back));
    if (back < 0.5 || swing.touch) at = swing.hit;
    if (t >= SWING.down + SWING.stay + SWING.back) { if (swing.touch) at = null; swing = null; }
  }
  for (const k in tools) tools[k].visible = !!at && k === tool;
  if (!at) { heldOn = false; return; }
  holdAt(at, tool, toP, toQ);
  // Stick to the mouse, but roll smoothly over the bumps.
  if (heldOn) { heldP.lerp(toP, 1 - Math.exp(-50 * dt)); heldQ.slerp(toQ, 1 - Math.exp(-16 * dt)); } else { heldP.copy(toP); heldQ.copy(toQ); }
  heldOn = true;
  const t = tools[tool];
  t.position.copy(heldP);
  t.quaternion.copy(heldQ);
  if (tool === 'hammer') { // swings from the grip
    tilt.setFromAxisAngle(X, RAISE * back);
    t.position.add(GRIP.clone().sub(GRIP.clone().applyQuaternion(tilt)).applyQuaternion(heldQ));
    t.quaternion.multiply(tilt);
  } else if (tool === 'chisel') t.translateZ(DRAW * back - 0.1 * (1 - back));
}

// ---------------------------------------------------------------- damage

function strike(hit, T) {
  const ch = chunks[hit.chunk];
  const { p, n, dir } = hit;
  spray(p, n, T);
  shake = Math.min(shake + T.shake, 0.14);
  unsettled = true;

  if (ch.loose) { // already down: just knock it about
    const m = ch.body.mass();
    ch.body.applyImpulseAtPoint(dir.clone().multiplyScalar(m * 3 * T.nudge), p, true);
    return;
  }
  scar(hit, T.scar);
  wear += T.wear;
  if (wear >= WEAR_TO_BREAK - 1e-6) return collapse(p, dir);

  // Damage: the chunk hit, and less for those around it.
  chunks.forEach((o, i) => {
    if (o.loose) return;
    const k = o === ch ? T.hurt : T.splash && Math.max(0, 1 - o.obj.position.distanceTo(p) / T.splash) * T.spill;
    if (!k) return;
    o.dmg += k;
    // Knocked back a touch, so the cracks open up as it weakens.
    const g = k * T.nudge;
    o.off.addScaledVector(dir, NUDGE * g * rand(0.7, 1.3));
    o.rot.x += rand(-1, 1) * 0.02 * g;
    o.rot.y += rand(-1, 1) * 0.02 * g;
    o.rot.z += rand(-1, 1) * 0.02 * g;
    const w = Math.min(1, o.dmg / o.breakAt);
    for (const m of o.mats) m.color.copy(m.userData.base).lerp(TINT, w * w * 0.55);
    if (o.dmg < o.breakAt) return;
    if (T === TOOLS.chisel) release(i, n.clone().multiplyScalar(rand(2, 3.2)).add(new THREE.Vector3(0, 0.8, 0)), 1.2); // prised out toward you
    else release(i, knock(o, dir, p), 1);
  });
  dropUnsupported(dir, p);
  // Nothing much left standing: call it done, so it rebuilds.
  const up = chunks.reduce((v, o) => v + (o.loose ? 0 : o.size ** 3), 0);
  if (up < 0.06 * chunks.reduce((v, o) => v + o.size ** 3, 0)) { state = 'broken'; brokenT = 0; }
}

// Away from the hit, and the way it was going.
const knock = (ch, dir, p, k = 1) => dir.clone().multiplyScalar(2.2)
  .add(ch.obj.position.clone().sub(p).normalize().multiplyScalar(1.6)).add(new THREE.Vector3(0, 1.2, 0)).multiplyScalar(k);

// Let a chunk go, with a push (speed) and a spin.
function release(i, push, spin) {
  const ch = chunks[i];
  if (ch.loose) return;
  ch.loose = true;
  const b = ch.body;
  b.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
  const m = b.mass();
  b.applyImpulse(push.multiplyScalar(m), true);
  const s = m * 0.6 * spin;
  b.applyTorqueImpulse({ x: rand(-1, 1) * s, y: rand(-1, 1) * s, z: rand(-1, 1) * s }, true);
}

// Anything no longer joined to a chunk on the floor falls.
function dropUnsupported(dir, p) {
  const held = new Set();
  const queue = [];
  chunks.forEach((ch, i) => { if (!ch.loose && ch.grounded) { held.add(i); queue.push(i); } });
  while (queue.length) {
    const i = queue.pop();
    for (const j of chunks[i].nb) {
      if (!held.has(j) && !chunks[j].loose) { held.add(j); queue.push(j); }
    }
  }
  chunks.forEach((ch, i) => { if (!ch.loose && !held.has(i)) release(i, knock(ch, dir, p, 0.25), 0.25); });
}

const REBUILD_AFTER = 4; // seconds lying in pieces before it puts itself back
let brokenT = 0;
function collapse(p, dir) {
  // Everything goes: knocked outward from the middle so it spreads across
  // the floor rather than heaping up.
  const mid = new THREE.Vector3(0, p.y * 0.5, 0);
  chunks.forEach((ch, i) => {
    release(i, knock(ch, dir, p, 0.6), 0.6);
    const b = ch.body;
    const out = ch.obj.position.clone().sub(mid).setY(0).normalize();
    const m = b.mass();
    b.applyImpulse(out.multiplyScalar(m * rand(2.5, 4.5)).add(new THREE.Vector3(0, m * rand(0.5, 2), 0)), true);
  });
  shake = 0.3;
  state = 'broken';
  brokenT = 0;
}

// The mark a hit leaves: a ragged chip out of the skin, showing the inside.
const scars = [];
function scar(hit, size) {
  const z = hit.n.clone().multiplyScalar(0.7).addScaledVector(hit.dir, -0.3).normalize(); // steadier than the bumpy skin alone
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), z)
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rand(0, 6.28)));
  const s = size * rand(0.8, 1.3);
  const g = new DecalGeometry(hit.mesh, hit.p, new THREE.Euler().setFromQuaternion(q), new THREE.Vector3(s, s * rand(0.65, 1), s));
  const obj = chunks[hit.chunk].obj;
  g.applyMatrix4(obj.matrixWorld.clone().invert());
  const m = new THREE.Mesh(g, scarMat);
  m.receiveShadow = true;
  obj.add(m);
  scars.push(m);
  if (scars.length > MAX_SCARS) dropScar(scars.shift());
}
function dropScar(m) {
  m.removeFromParent();
  m.geometry.dispose();
}

// ---------------------------------------------------------------- TNT

const FUSE = 1.6;       // seconds to stand back
const bombs = [];       // { obj, t, wisp }

function plant(hit) {
  if (bombs.length >= 6) return;
  const obj = cloneTNT(tools.tnt);
  obj.visible = true;
  holdAt(hit, 'tnt', obj.position, obj.quaternion);
  scene.add(obj);
  obj.updateMatrixWorld(true);
  chunks[hit.chunk].obj.attach(obj); // rides on the piece it's stuck to
  bombs.push({ obj, t: 0, wisp: 0 });
  unsettled = true;
}

const fuseEnd = new THREE.Vector3();
function stepBombs(dt) {
  for (const b of [...bombs]) {
    if (!bombs.includes(b)) continue;
    b.t += dt;
    const at = burnFuse(b.obj, Math.min(1, b.t / FUSE));
    b.obj.updateWorldMatrix(true, false);
    fuseEnd.copy(at).applyMatrix4(b.obj.matrixWorld);
    // The fuse just shortens, with a thin wisp of smoke off the end.
    for (b.wisp += dt * 22; b.wisp > 1; b.wisp--) {
      puff(fuseEnd, new THREE.Vector3(rand(-0.15, 0.15), rand(0.5, 1), rand(-0.15, 0.15)), { life: rand(0.5, 0.9), size: rand(0.1, 0.2), color: 0xb4b3af, opacity: 0.5, drag: 1.5 });
    }
    if (b.t >= FUSE) blast(b);
  }
}

function blast(b) {
  bombs.splice(bombs.indexOf(b), 1);
  const p = b.obj.getWorldPosition(v3());
  const inward = new THREE.Vector3(0, 0, -1).applyQuaternion(b.obj.getWorldQuaternion(new THREE.Quaternion()));
  b.obj.removeFromParent();
  b.obj.getObjectByName('fuse').geometry.dispose();
  for (const o of bombs) o.t = Math.max(o.t, FUSE - rand(0.06, 0.22)); // it sets the others off

  // Centred a little inside the stone, so pieces come at you as well.
  const c = p.clone().addScaledVector(inward, 0.7);
  c.y = Math.max(0.3, c.y - 0.3);
  chunks.forEach((ch, i) => {
    const away = ch.obj.position.clone().sub(c);
    const d = away.length();
    if (away.y < 0) away.y *= -0.6; // the floor throws the bottom ones back up
    away.setLength(1);
    release(i, new THREE.Vector3(), 0);
    const v = (5.5 + 12 * Math.exp(-d / 3.2)) * rand(0.75, 1.25) / (0.65 + 0.4 * ch.size); // small ones go furthest
    const was = ch.body.linvel();
    ch.body.setLinvel({ x: was.x + away.x * v, y: was.y + away.y * v + rand(2, 5.5), z: was.z + away.z * v }, true);
    const w = 9 / (0.5 + ch.size);
    ch.body.setAngvel({ x: rand(-w, w), y: rand(-w, w), z: rand(-w, w) }, true);
  });
  // Rubble from all through it, quickest near the middle.
  for (let i = 0; i < 150; i++) {
    const from = i < 60 ? c : chunks[Math.floor(Math.random() * chunks.length)].obj.position;
    const out = new THREE.Vector3().randomDirection();
    out.y = Math.abs(out.y) * 0.8 + 0.1;
    chip(from.clone().addScaledVector(out, 0.35), out.multiplyScalar(rand(4, 17)), stoneSize(0.42), rand(2.6, 4.6));
  }
  bigDust(c);
  shake = 0.35;
  unsettled = true;
  wear = WEAR_TO_BREAK;
  state = 'broken';
  brokenT = 0;
}

// ---------------------------------------------------------------- rebuilding

let rebuildT = 0;
function rebuild() {
  state = 'rebuilding';
  rebuildT = 0;
  for (const ch of chunks) {
    ch.from = ch.obj.position.clone();
    ch.fromQ = ch.obj.quaternion.clone();
    ch.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    ch.delay = ch.home.y * 0.12 + Math.random() * 0.2; // bottom first, then up
  }
  for (const s of shards) s.life = Math.min(s.life, 0.4);
  while (scars.length) dropScar(scars.pop());
}
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function stepRebuild(dt) {
  rebuildT += dt;
  let done = true;
  for (const ch of chunks) {
    const t = Math.min(1, Math.max(0, (rebuildT - ch.delay) / 1.7));
    if (t < 1) done = false;
    const e = ease(t);
    const pos = ch.from.clone().lerp(ch.home, e);
    pos.y += Math.sin(Math.PI * e) * 0.8; // little arc up and in
    const q = ch.fromQ.clone().slerp(ch.homeQ, e);
    ch.body.setNextKinematicTranslation(pos);
    ch.body.setNextKinematicRotation(q);
  }
  if (done) {
    resetDamage();
    state = 'intact';
    pointer.moved = true;
  }
}

// ---------------------------------------------------------------- effects

// Chip sizes: mostly grit, some pebbles, now and then a proper lump.
const stoneSize = (big) => 0.025 + (big - 0.025) * Math.pow(Math.random(), 3.4);

function chip(at, v, r, life) {
  if (shards.length >= MAX_SHARDS) world.removeRigidBody(shards.shift().body);
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(at.x, Math.max(r, at.y), at.z).setLinearDamping(0.1).setAngularDamping(0.3),
  );
  world.createCollider(RAPIER.ColliderDesc.ball(r * 0.75).setDensity(2.2).setRestitution(0.3).setFriction(0.7), body);
  body.setLinvel(v, true);
  const w = Math.min(16, 1.6 / r);
  body.setAngvel({ x: rand(-w, w), y: rand(-w, w), z: rand(-w, w) }, true);
  const tone = rand(0.72, 1.12);
  shards.push({
    body, life, kind: Math.floor(Math.random() * stones.length),
    size: new THREE.Vector3(r * rand(0.75, 1.35), r * rand(0.6, 1.1), r * rand(0.75, 1.35)),
    tone: new THREE.Color(0xc6c4be).multiplyScalar(tone),
  });
}

function spray(p, out, T) {
  for (let i = 0; i < T.chips; i++) {
    const v = out.clone().multiplyScalar(rand(3, 6))
      .add(new THREE.Vector3(rand(-2.5, 2.5), rand(1, 4.5), rand(-2.5, 2.5)));
    const r = stoneSize(T.big);
    if (r > 0.12) v.multiplyScalar(0.7); // lumps are heavy
    chip(p.clone().addScaledVector(out, 0.08 + r), v, r, rand(3, 4.5));
  }
  for (let i = 0; i < T.dust; i++) {
    puff(p.clone().addScaledVector(out, 0.1),
      out.clone().multiplyScalar(rand(0.8, 2.4)).add(new THREE.Vector3(rand(-1, 1), rand(-0.2, 1.2), rand(-1, 1)).multiplyScalar(0.9)),
      { life: rand(0.9, 1.6), size: rand(0.35, 0.8) * (T.dust < 8 ? 0.6 : 1) });
  }
}

// Dust: a soft puff that slows, spreads and thins.
function puff(at, v, { life, size, color = 0xd9d9d5, opacity = 0.55, drag = 3.2, rise = 0.25, map = dustTex, rotation = 0 }) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, rotation, color, transparent: true, depthWrite: false, opacity: 0 }));
  s.position.copy(at);
  fx.add(s);
  dust.push({ s, v, t: 0, life, size, opacity, drag, rise });
}
// One always on stage (invisible), so the dust shader is never thrown away and rebuilt mid-game.
const keepWarm = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustTex, transparent: true, depthWrite: false, opacity: 0 }));
keepWarm.scale.setScalar(0.001);
keepWarm.position.y = 2;
fx.add(keepWarm);

// The big one: concrete dust rolling out, low and wide. Nothing but dust.
function bigDust(c) {
  for (let i = 0; i < 60; i++) {
    const out = new THREE.Vector3().randomDirection();
    out.y = Math.abs(out.y) * 0.6;
    puff(c.clone().addScaledVector(out, rand(0.2, 1.6)), out.multiplyScalar(rand(4, 18)), {
      life: rand(0.9, 2.2), size: rand(0.9, 2.3), opacity: rand(0.35, 0.7), drag: 3.2, rise: rand(0.2, 0.8),
      map: smokeTex, rotation: rand(0, 6.28), color: new THREE.Color(0xdcdbd7).lerp(new THREE.Color(0xb3b1ac), Math.random()),
    });
  }
}

const im = new THREE.Matrix4(), iq = new THREE.Quaternion(), ip = new THREE.Vector3(), is = new THREE.Vector3();
function stepEffects(dt) {
  for (const m of stones) m.count = 0;
  for (let i = shards.length - 1; i >= 0; i--) {
    const sh = shards[i];
    sh.life -= dt;
    if (sh.life <= 0) {
      world.removeRigidBody(sh.body);
      shards.splice(i, 1);
      continue;
    }
    const m = stones[sh.kind];
    im.compose(ip.copy(sh.body.translation()), iq.copy(sh.body.rotation()), is.copy(sh.size).multiplyScalar(Math.min(1, sh.life / 0.4)));
    m.setMatrixAt(m.count, im);
    m.setColorAt(m.count, sh.tone);
    m.count++;
  }
  for (const m of stones) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
  for (let i = dust.length - 1; i >= 0; i--) {
    const d = dust[i];
    d.t += dt;
    const u = d.t / d.life;
    d.v.multiplyScalar(Math.exp(-d.drag * dt));
    d.v.y += d.rise * dt; // drifts up a little
    d.s.position.addScaledVector(d.v, dt);
    d.s.scale.setScalar(d.size * (0.5 + 1.6 * (1 - Math.pow(1 - u, 2))));
    d.s.material.opacity = d.opacity * Math.min(1, u * 8) * (1 - u);
    if (u >= 1) drop(dust, i);
  }
}
function drop(list, i) {
  fx.remove(list[i].s);
  list[i].s.material.dispose();
  list.splice(i, 1);
}

// ---------------------------------------------------------------- loop

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

function placeKey() {
  const t = key.target.position;
  const az = Math.atan2(camera.position.x - t.x, camera.position.z - t.z) + KEY_SWING;
  const d = 30;
  key.position.set(
    t.x + Math.sin(az) * Math.cos(KEY_ELEV) * d,
    t.y + Math.sin(KEY_ELEV) * d,
    t.z + Math.cos(az) * Math.cos(KEY_ELEV) * d,
  );
}

const clock = new THREE.Clock();
const shakeOff = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
let acc = 0;
let bakeT = 1;
renderer.setAnimationLoop(() => {
  if (state === 'loading') return;
  const dt = Math.min(clock.getDelta(), 1 / 20);
  camera.position.sub(shakeOff);
  controls.update();

  if (world && state !== 'loading') {
    if (state === 'broken' && (brokenT += dt) > REBUILD_AFTER && !bombs.length) rebuild();
    if (state === 'rebuilding') stepRebuild(dt);
    else {
      // Loosened chunks sit a little off home.
      for (const ch of chunks) {
        if (ch.loose) continue;
        ch.body.setNextKinematicTranslation(ch.home.clone().add(ch.off));
        tmpQ.setFromEuler(tmpE.set(ch.rot.x, ch.rot.y, ch.rot.z)).premultiply(ch.homeQ);
        ch.body.setNextKinematicRotation(tmpQ);
      }
    }
    acc += dt;
    while (acc >= world.timestep) {
      world.step();
      acc -= world.timestep;
    }
    for (const ch of chunks) {
      const t = ch.body.translation();
      ch.obj.position.set(t.x, t.y, t.z);
      const q = ch.body.rotation();
      ch.obj.quaternion.set(q.x, q.y, q.z, q.w);
    }
    scene.updateMatrixWorld();
    stepBombs(dt);
    stepHand(dt);
    stepEffects(dt);
    const rest = state === 'intact' && wear === 0 && !shards.length && !dust.length && !bombs.length;
    if (unsettled && (rest || (bakeT += dt) >= 1 / 31)) { bakeContactShadow(); bakeT = 0; } // blurry enough that 30 a second is plenty
    if (rest) unsettled = false;
  }

  // Camera shake on a hit, decaying fast.
  shake *= Math.exp(-(shake > 0.14 ? 5 : 9) * dt);
  shakeOff.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(CALM ? 0 : shake);
  camera.position.add(shakeOff);
  renderer.render(scene, camera);
});

window.rockState = () => ({ state, wear: +wear.toFixed(2), tool, bombs: bombs.length, scars: scars.length, dust: dust.length, loose: chunks.filter((c) => c.loose).length, chunks: chunks.length, shards: shards.length });
window.rockAim = () => {
  // Debug/test: screen points of chunks still standing.
  const r = renderer.domElement.getBoundingClientRect();
  return chunks.filter((c) => !c.loose).map((c) => {
    const p = c.obj.position.clone().project(camera);
    return [r.left + (p.x + 1) / 2 * r.width, r.top + (1 - p.y) / 2 * r.height];
  });
};
