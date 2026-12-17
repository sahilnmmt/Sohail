// Fizz Rush: an original 3D street runner.
// The hero stays near z = 0 and faces -z; the world scrolls toward +z.
import * as THREE from 'three';
import { Sound } from './sound.js';

const LANES = [-2.2, 0, 2.2];
const SPAWN_Z = -210;     // where new rows appear
const DESPAWN_Z = 14;     // objects past the camera are removed
const MAX_HEARTS = 3;
const GRAVITY = 38;
const JUMP_V = 13.5;
const SLIDE_TIME = 0.75;
const $ = (id) => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// ---------------------------------------------------------------- renderer
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const SKY = 0x9ad8ff;
const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 70, 200);

const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 400);

scene.add(new THREE.HemisphereLight(0xffffff, 0x4f7a32, 1.7));
const sun = new THREE.DirectionalLight(0xfff4e0, 2.4);
sun.position.set(5, 14, 4);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -12, near: 1, far: 40 });
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // Portrait phones need a wider view to see the lanes ahead.
  camera.fov = camera.aspect < 1 ? 72 : 60;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- textures
function canvasTex(w, h, draw, repeatX = 1, repeatY = 1) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}
function noise(g, w, h, n, colors) {
  for (let i = 0; i < n; i++) { g.fillStyle = pick(colors); g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
}

const ROAD_W = 7.2, ROAD_LEN = 260, TILE = 8;
const roadTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#5d6168'; g.fillRect(0, 0, w, h);
  noise(g, w, h, 2500, ['#53575e', '#686c73', '#4c5057']);
  g.fillStyle = '#f4f4f4';
  for (const x of [0.042, 0.958]) g.fillRect(x * w - 3, 0, 6, h);       // edge lines
  g.fillStyle = '#ffd23f';
  for (const x of [0.347, 0.653]) g.fillRect(x * w - 3, 0, 6, h * 0.5); // dashed lane lines
}, 1, ROAD_LEN / TILE);
const walkTex = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#cfcac0'; g.fillRect(0, 0, w, h);
  noise(g, w, h, 600, ['#c3beb4', '#d9d4ca']);
  g.fillStyle = '#a9a49a'; g.fillRect(0, 0, w, 3); g.fillRect(w / 2 - 1, 0, 2, h);
}, 1, ROAD_LEN / 2.4);
const grassTex = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#5fae3e'; g.fillRect(0, 0, w, h);
  noise(g, w, h, 1500, ['#559f37', '#6cbd48', '#4e9532']);
}, 30, ROAD_LEN / 6);
const fenceTex = canvasTex(128, 128, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#ffffff';
  g.fillRect(0, h * 0.35, w, 10); g.fillRect(0, h * 0.75, w, 10);
  for (let i = 0; i < 4; i++) {
    const x = i * 32 + 6;
    g.beginPath(); g.moveTo(x, h); g.lineTo(x, 14); g.lineTo(x + 10, 0); g.lineTo(x + 20, 14); g.lineTo(x + 20, h); g.fill();
  }
}, ROAD_LEN / 2.2, 1);
const hazardTex = canvasTex(128, 32, (g, w, h) => {
  g.fillStyle = '#ffcf1a'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#1b1f2e';
  for (let x = -h; x < w; x += 32) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 16, h); g.lineTo(x + 16 + h, 0); g.lineTo(x + h, 0); g.fill(); }
});
const redWhiteTex = canvasTex(128, 32, (g, w, h) => {
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#e83a3a';
  for (let x = 0; x < w; x += 32) g.fillRect(x, 0, 16, h);
});
const checkerTex = canvasTex(128, 32, (g, w, h) => {
  for (let y = 0; y < 2; y++) for (let x = 0; x < 8; x++) {
    g.fillStyle = (x + y) % 2 ? '#1b1f2e' : '#ffffff'; g.fillRect(x * 16, y * 16, 16, 16);
  }
}, 4, 1);

// ---------------------------------------------------------------- ground
const ROAD_Z = DESPAWN_Z + 6 - ROAD_LEN / 2;
function strip(width, tex, x, y, color = 0xffffff) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(width, ROAD_LEN), new THREE.MeshStandardMaterial({ map: tex, color, roughness: 0.95 }));
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, y, ROAD_Z);
  m.receiveShadow = true;
  scene.add(m);
  return m;
}
strip(ROAD_W, roadTex, 0, 0);
strip(2.4, walkTex, -ROAD_W / 2 - 1.2, 0.12);
strip(2.4, walkTex, ROAD_W / 2 + 1.2, 0.12);
strip(120, grassTex, 0, -0.02);
const curbGeo = new THREE.BoxGeometry(0.2, 0.14, ROAD_LEN);
const curbMat = new THREE.MeshStandardMaterial({ color: 0xe8e4dc });
for (const s of [-1, 1]) { const c = new THREE.Mesh(curbGeo, curbMat); c.position.set(s * (ROAD_W / 2 + 0.05), 0.07, ROAD_Z); scene.add(c); }
const fences = [-1, 1].map((s) => {
  const t = fenceTex.clone(); t.needsUpdate = true;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_LEN, 1.1),
    new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.5, side: THREE.DoubleSide }));
  m.rotation.y = s < 0 ? Math.PI / 2 : -Math.PI / 2;
  m.position.set(s * 6.6, 0.55, ROAD_Z);
  scene.add(m);
  return { tex: t, dir: s < 0 ? 1 : -1 };
});

// ---------------------------------------------------------------- scenery
const SCENERY_SPAN = 250;
const scenery = [];
const trunkGeo = new THREE.CylinderGeometry(0.22, 0.3, 2.2, 7);
const crownGeo = new THREE.IcosahedronGeometry(1.7, 0);
const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7a5232, flatShading: true });
const crownMats = [0x3e8f3a, 0x4fa043, 0x2f7d34].map((c) => new THREE.MeshStandardMaterial({ color: c, flatShading: true }));
const houseGeo = new THREE.BoxGeometry(8, 4.6, 7);
const roofGeo = new THREE.ConeGeometry(6.2, 2.8, 4);
const doorGeo = new THREE.BoxGeometry(1.2, 2.1, 0.1);
const winGeo = new THREE.BoxGeometry(1.3, 1.1, 0.1);
const roofMats = [0x8a3b2e, 0x3d4a6b, 0x5a5048].map((c) => new THREE.MeshStandardMaterial({ color: c, flatShading: true }));
const doorMat = new THREE.MeshStandardMaterial({ color: 0x6b4428 });
const winMat = new THREE.MeshStandardMaterial({ color: 0xbfe6ff, emissive: 0x2a4a5a, roughness: 0.2 });
const HOUSE_COLORS = [0xf7efe2, 0xffe3b3, 0xd8ecf7, 0xf6d5d5, 0xe2f2d8, 0xfff6c9];
const poleGeo = new THREE.CylinderGeometry(0.07, 0.09, 5, 6);
const armGeo = new THREE.BoxGeometry(1.2, 0.08, 0.08);
const lampGeo = new THREE.BoxGeometry(0.45, 0.14, 0.3);
const poleMat = new THREE.MeshStandardMaterial({ color: 0x6d7078, metalness: 0.5, roughness: 0.4 });
const lampMat = new THREE.MeshStandardMaterial({ color: 0xffffee, emissive: 0xfff2b0, emissiveIntensity: 0.6 });

function makeTree() {
  const g = new THREE.Group();
  const t = new THREE.Mesh(trunkGeo, trunkMat); t.position.y = 1.1;
  const c = new THREE.Mesh(crownGeo, pick(crownMats)); c.position.y = 3.2;
  g.add(t, c);
  g.userData.reroll = () => { c.material = pick(crownMats); const s = rand(0.8, 1.3); g.scale.set(s, s, s); c.rotation.y = rand(0, 6); };
  return g;
}
function makeHouse(side) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: pick(HOUSE_COLORS) });
  const body = new THREE.Mesh(houseGeo, mat); body.position.y = 2.3;
  const roof = new THREE.Mesh(roofGeo, pick(roofMats)); roof.position.y = 6.0; roof.rotation.y = Math.PI / 4; roof.scale.set(1, 1, 0.88);
  const face = -side * 4.05; // the side facing the road
  const door = new THREE.Mesh(doorGeo, doorMat); door.rotation.y = Math.PI / 2; door.position.set(face, 1.05, 0);
  const w1 = new THREE.Mesh(winGeo, winMat); w1.rotation.y = Math.PI / 2; w1.position.set(face, 2.6, -2.2);
  const w2 = w1.clone(); w2.position.z = 2.2;
  g.add(body, roof, door, w1, w2);
  g.userData.reroll = () => { mat.color.setHex(pick(HOUSE_COLORS)); roof.material = pick(roofMats); };
  return g;
}
function makeLamp(side) {
  const g = new THREE.Group();
  const p = new THREE.Mesh(poleGeo, poleMat); p.position.y = 2.5;
  const a = new THREE.Mesh(armGeo, poleMat); a.position.set(-side * 0.55, 4.95, 0);
  const l = new THREE.Mesh(lampGeo, lampMat); l.position.set(-side * 1.05, 4.85, 0);
  g.add(p, a, l);
  return g;
}
function addScenery(make, x, spacing, jitter) {
  for (let z = DESPAWN_Z; z > DESPAWN_Z - SCENERY_SPAN; z -= spacing) {
    for (const side of [-1, 1]) {
      const o = make(side);
      o.position.set(side * x + rand(-jitter, jitter) * 0.3, 0, z + rand(-jitter, jitter));
      o.userData.reroll?.();
      scene.add(o); scenery.push(o);
    }
  }
}
addScenery(makeTree, 8.4, 11, 3);
addScenery(makeHouse, 15.5, 21, 2);
addScenery(makeLamp, 4.9, 31, 0);

// ---------------------------------------------------------------- hero: Bolt
const hero = (() => {
  const orange = new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.35, metalness: 0.35 });
  const lime = new THREE.MeshStandardMaterial({ color: 0xa6ff3d, roughness: 0.4, emissive: 0x1d3a00 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1d2230, roughness: 0.5, metalness: 0.4 });
  const glow = new THREE.MeshStandardMaterial({ color: 0x8cff3a, emissive: 0x6cff1a, emissiveIntensity: 1.2 });
  const root = new THREE.Group();   // lane position and jump height
  const body = new THREE.Group();   // lean, slide and bob
  root.add(body);
  const mesh = (geo, mat, x, y, z, parent = body) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
  };
  mesh(new THREE.CapsuleGeometry(0.36, 0.5, 6, 14), orange, 0, 1.28, 0);
  mesh(new THREE.TorusGeometry(0.37, 0.06, 8, 20), dark, 0, 1.05, 0).rotation.x = Math.PI / 2;
  const head = new THREE.Group(); head.position.set(0, 1.98, 0); body.add(head);
  mesh(new THREE.SphereGeometry(0.3, 18, 14), lime, 0, 0, 0, head);
  mesh(new THREE.BoxGeometry(0.44, 0.13, 0.2), dark, 0, 0.02, -0.2, head);           // visor (front, -z)
  mesh(new THREE.BoxGeometry(0.34, 0.05, 0.05), glow, 0, 0.02, -0.31, head);         // visor light
  mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.35, 5), dark, 0.14, 0.38, 0.05, head);
  mesh(new THREE.SphereGeometry(0.06, 8, 6), glow, 0.14, 0.57, 0.05, head);
  // The fizz tank on the back is what the camera sees most.
  mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.62, 14), lime, -0.13, 1.35, 0.36);
  mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.62, 14), orange, 0.13, 1.35, 0.36);
  mesh(new THREE.BoxGeometry(0.56, 0.08, 0.1), dark, 0, 1.6, 0.36);
  const limb = (x, y, len, mat) => {
    const pivot = new THREE.Group(); pivot.position.set(x, y, 0); body.add(pivot);
    mesh(new THREE.CapsuleGeometry(0.11, len, 4, 10), mat, 0, -len / 2 - 0.05, 0, pivot);
    return pivot;
  };
  const legL = limb(-0.17, 0.86, 0.52, dark), legR = limb(0.17, 0.86, 0.52, dark);
  for (const leg of [legL, legR]) mesh(new THREE.BoxGeometry(0.22, 0.14, 0.36), orange, 0, -0.74, -0.06, leg);
  const armL = limb(-0.5, 1.58, 0.46, orange), armR = limb(0.5, 1.58, 0.46, orange);
  for (const arm of [armL, armR]) mesh(new THREE.SphereGeometry(0.12, 10, 8), lime, 0, -0.68, 0, arm);
  scene.add(root);
  return { root, body, head, legL, legR, armL, armR };
})();

// ---------------------------------------------------------------- shared props
const M = {
  hazard: new THREE.MeshStandardMaterial({ map: hazardTex }),
  redWhite: new THREE.MeshStandardMaterial({ map: redWhiteTex }),
  post: new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.6, roughness: 0.4 }),
  cone: new THREE.MeshStandardMaterial({ color: 0xff5a1f }),
  white: new THREE.MeshStandardMaterial({ color: 0xffffff }),
  crate: new THREE.MeshStandardMaterial({ color: 0xb8864b, roughness: 0.9 }),
  crateDark: new THREE.MeshStandardMaterial({ color: 0x7d5a30 }),
  yellow: new THREE.MeshStandardMaterial({ color: 0xffc21a, roughness: 0.5, metalness: 0.2 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x23252b, roughness: 0.9 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x9fd8ff, roughness: 0.1, metalness: 0.3 }),
  checker: new THREE.MeshStandardMaterial({ map: checkerTex }),
  canBody: new THREE.MeshStandardMaterial({ color: 0xff7a1a, metalness: 0.7, roughness: 0.25, emissive: 0x401800 }),
  canBand: new THREE.MeshStandardMaterial({ color: 0xa6ff3d, metalness: 0.4, roughness: 0.3, emissive: 0x1d4000 }),
  canTop: new THREE.MeshStandardMaterial({ color: 0xdfe3ea, metalness: 0.9, roughness: 0.2 }),
};
const CAR_COLORS = [0x2e86ff, 0xe8413a, 0x9b5cff, 0x1fbf8f, 0xffffff, 0x333842];
const G = {
  box: new THREE.BoxGeometry(1, 1, 1),
  post: new THREE.CylinderGeometry(0.07, 0.07, 1, 8),
  cone: new THREE.ConeGeometry(0.32, 0.8, 12),
  coneBase: new THREE.BoxGeometry(0.7, 0.08, 0.7),
  wheel: new THREE.CylinderGeometry(0.38, 0.38, 0.3, 14),
  canBody: new THREE.CylinderGeometry(0.22, 0.22, 0.56, 16),
  canBand: new THREE.CylinderGeometry(0.225, 0.225, 0.18, 16),
  canTop: new THREE.CylinderGeometry(0.18, 0.2, 0.05, 16),
};
function box(mat, w, h, d, x, y, z, parent) {
  const m = new THREE.Mesh(G.box, mat); m.scale.set(w, h, d); m.position.set(x, y, z);
  m.castShadow = true; parent.add(m); return m;
}
function post(x, h, parent) {
  const m = new THREE.Mesh(G.post, M.post); m.scale.y = h; m.position.set(x, h / 2, 0); parent.add(m); return m;
}

// Obstacles. type: 'low' = jump over, 'high' = slide under, 'block' = change lane.
function lowBarrier(width) {
  const g = new THREE.Group();
  box(M.hazard, width, 0.32, 0.12, 0, 0.62, 0, g);
  box(M.hazard, width, 0.12, 0.1, 0, 0.25, 0, g);
  for (const s of [-1, 1]) box(M.post, 0.12, 0.8, 0.5, s * (width / 2 - 0.1), 0.4, 0, g);
  M.hazard.map.repeat.set(1, 1);
  return { g, type: 'low', half: 0.3 };
}
function cones(width) {
  const g = new THREE.Group();
  const n = Math.max(2, Math.round(width / 0.8));
  for (let i = 0; i < n; i++) {
    const x = -width / 2 + 0.4 + (i * (width - 0.8)) / (n - 1);
    const c = new THREE.Mesh(G.cone, M.cone); c.position.set(x, 0.44, 0); c.castShadow = true; g.add(c);
    const b = new THREE.Mesh(G.coneBase, M.cone); b.position.set(x, 0.04, 0); g.add(b);
    const s = new THREE.Mesh(G.cone, M.white); s.scale.set(0.72, 0.18, 0.72); s.position.set(x, 0.5, 0); g.add(s);
  }
  return { g, type: 'low', half: 0.4 };
}
function highBar(width) {
  const g = new THREE.Group();
  box(M.redWhite, width, 0.75, 0.14, 0, 2.0, 0, g);
  for (const s of [-1, 1]) post(s * (width / 2 + 0.05), 2.4, g);
  return { g, type: 'high', half: 0.3 };
}
function crates() {
  const g = new THREE.Group();
  box(M.crate, 1.5, 1.3, 1.4, 0, 0.65, 0, g);
  box(M.crateDark, 1.55, 0.12, 1.45, 0, 1.0, 0, g);
  box(M.crate, 1.2, 1.1, 1.1, rand(-0.12, 0.12), 1.85, 0, g).rotation.y = rand(-0.3, 0.3);
  return { g, type: 'block', half: 0.8 };
}
function digger() {
  const g = new THREE.Group();
  box(M.rubber, 1.9, 0.6, 3.0, 0, 0.3, 0, g);
  box(M.yellow, 1.7, 0.8, 2.2, 0, 1.0, 0.2, g);
  box(M.yellow, 1.2, 1.2, 1.1, 0.2, 2.0, 0.6, g);
  box(M.glass, 1.0, 0.7, 0.05, 0.2, 2.15, 0.04, g);
  const arm = box(M.yellow, 0.3, 0.3, 2.4, -0.45, 2.0, -1.3, g); arm.rotation.x = -0.5;
  box(M.yellow, 0.9, 0.6, 0.5, -0.45, 0.8, -2.4, g);
  return { g, type: 'block', half: 1.6 };
}
function car() {
  const g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: pick(CAR_COLORS), metalness: 0.5, roughness: 0.3 });
  box(paint, 1.8, 0.75, 3.8, 0, 0.75, 0, g);
  box(paint, 1.6, 0.6, 1.9, 0, 1.4, 0.2, g);
  box(M.glass, 1.5, 0.45, 0.05, 0, 1.4, -0.76, g).rotation.x = -0.35;
  for (const [x, z] of [[-0.85, -1.2], [0.85, -1.2], [-0.85, 1.2], [0.85, 1.2]]) {
    const w = new THREE.Mesh(G.wheel, M.rubber); w.rotation.z = Math.PI / 2; w.position.set(x, 0.38, z); g.add(w);
  }
  for (const x of [-0.6, 0.6]) box(M.canTop, 0.3, 0.15, 0.05, x, 0.85, -1.92, g);
  return { g, type: 'block', half: 1.9, extraSpeed: 5 };
}
function finishArch() {
  const g = new THREE.Group();
  for (const s of [-1, 1]) post(s * 3.7, 4.4, g).scale.x = 3;
  box(M.checker, 7.6, 0.9, 0.15, 0, 4.0, 0, g);
  return g;
}
function makeCan() {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(G.canBody, M.canBody), new THREE.Mesh(G.canBand, M.canBand));
  const top = new THREE.Mesh(G.canTop, M.canTop); top.position.y = 0.3; g.add(top);
  g.children.forEach((m) => { m.castShadow = true; });
  g.rotation.z = 0.25;
  return g;
}

// ---------------------------------------------------------------- game state
const sound = new Sound();
let state = 'title';
let obstacles = [], cans = [], finish = null;
let stage = 1, stageLen = 0, dist = 0, speed = 0, baseSpeed = 0;
let stageCans = 0, totalCans = 0, hearts = MAX_HEARTS, stageTime = 0, totalTime = 0, totalDist = 0;
let nextRowAt = 0, rowHistory = [], reservedLane = -1;
const player = { lane: 1, x: 0, y: 0, vy: 0, slide: 0, invuln: 0, phase: 0, stumble: 0 };
let shake = 0, timeOfDay = 0;
let best = Number(localStorage.getItem('fizzrush.best') || 0);

function laneOf(x) { return LANES.reduce((b, l, i) => (Math.abs(l - x) < Math.abs(LANES[b] - x) ? i : b), 0); }

function clearWorld() {
  for (const o of obstacles) scene.remove(o.g);
  for (const c of cans) scene.remove(c.g);
  if (finish) scene.remove(finish);
  obstacles = []; cans = []; finish = null;
}

function startStage(n) {
  clearWorld();
  stage = n;
  stageLen = 700 + (n - 1) * 250;
  baseSpeed = Math.min(16 + (n - 1) * 2.5, 30);
  speed = baseSpeed * 0.6;
  dist = 0; stageCans = 0; stageTime = 0;
  nextRowAt = 45; rowHistory = []; reservedLane = -1;
  Object.assign(player, { lane: 1, x: 0, y: 0, vy: 0, slide: 0, invuln: 0, stumble: 0 });
  $('stageLbl').textContent = `STAGE ${n}`;
  updateHud();
  toast(`STAGE ${n}`, 1.3);
}

function addObstacle(o, lane, z, laneSpan = 1) {
  o.g.position.set(lane === null ? 0 : LANES[lane], 0, z);
  o.z = z; o.lanes = lane === null ? [0, 1, 2] : [lane];
  if (laneSpan === 3) o.lanes = [0, 1, 2];
  o.g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  scene.add(o.g);
  obstacles.push(o);
}
function addCans(lane, z, count, gap = 2.4, arc = 0) {
  for (let i = 0; i < count; i++) {
    const g = makeCan();
    const t = count > 1 ? i / (count - 1) : 0.5;
    const y = 0.75 + arc * Math.sin(Math.PI * t);
    g.position.set(LANES[lane], y, z - i * gap);
    scene.add(g);
    cans.push({ g, lane, spin: Math.random() * 6 });
  }
}

// One "row" of the street: a pattern that always leaves a way through.
function spawnRow(z) {
  const hard = Math.min(1, (stage - 1) * 0.18 + dist / stageLen * 0.35);
  const free = [0, 1, 2].filter((l) => l !== reservedLane);
  const used = new Set();
  const r = Math.random();
  const narrowLow = () => (Math.random() < 0.5 ? lowBarrier(2.0) : cones(2.0));
  const single = () => { const t = Math.random(); return t < 0.4 ? narrowLow() : t < 0.65 ? highBar(2.0) : Math.random() < 0.5 ? crates() : digger(); };

  if (r < 0.12 && reservedLane < 0) {
    // Full-width barrier: everyone jumps (with a can arc over it).
    addObstacle(lowBarrier(7.0), null, z, 3);
    addCans(pick([0, 1, 2]), z + 5, 5, 2.5, 1.9);
    [0, 1, 2].forEach((l) => used.add(l));
  } else if (r < 0.22 && reservedLane < 0) {
    addObstacle(highBar(7.0), null, z, 3);
    [0, 1, 2].forEach((l) => used.add(l));
  } else if (r < 0.32 + hard * 0.1 && stage > 1 || (r < 0.3 && stage === 1 && dist > 200)) {
    // A car drives toward you; keep its lane clear of recent rows.
    const recent = new Set(rowHistory.slice(-3).flat());
    const lanes = free.filter((l) => !recent.has(l));
    if (lanes.length) {
      const l = pick(lanes);
      addObstacle(car(), l, z);
      used.add(l);
      const other = pick([0, 1, 2].filter((x) => x !== l));
      addCans(other, z, 4);
      reservedLane = l;
      rowHistory.push([...used]);
      return;
    }
  } else if (r < 0.6 + hard * 0.15) {
    // Two lanes blocked, one open with cans.
    const open = pick([0, 1, 2]);
    for (const l of [0, 1, 2]) if (l !== open && free.includes(l)) { addObstacle(single(), l, z); used.add(l); }
    addCans(open, z + 3, 4);
  } else if (r < 0.85) {
    const l = pick(free);
    const o = single();
    addObstacle(o, l, z); used.add(l);
    if (o.type === 'low') addCans(l, z + 5, 5, 2.5, 1.9);
    else addCans(pick([0, 1, 2].filter((x) => x !== l)), z + 2, 5);
  } else {
    addCans(pick(free), z, 7, 2.2);
  }
  reservedLane = -1;
  rowHistory.push([...used]);
  if (rowHistory.length > 6) rowHistory.shift();
}

// ---------------------------------------------------------------- input
const keys = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', Space: 'up', ArrowDown: 'down', KeyS: 'down' };
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' || e.code === 'KeyP') { togglePause(); return; }
  if (keys[e.code]) { e.preventDefault(); act(keys[e.code]); }
});
let touch = null;
canvas.addEventListener('pointerdown', (e) => { touch = { x: e.clientX, y: e.clientY, done: false }; });
canvas.addEventListener('pointermove', (e) => {
  if (!touch || touch.done) return;
  const dx = e.clientX - touch.x, dy = e.clientY - touch.y;
  const min = Math.max(24, window.innerWidth * 0.05);
  if (Math.max(Math.abs(dx), Math.abs(dy)) < min) return;
  touch.done = true;
  if (Math.abs(dx) > Math.abs(dy)) act(dx < 0 ? 'left' : 'right'); else act(dy < 0 ? 'up' : 'down');
});
canvas.addEventListener('pointerup', () => { touch = null; });
canvas.addEventListener('pointercancel', () => { touch = null; });

function act(a) {
  if (state !== 'play') return;
  if (a === 'left' && player.lane > 0) { player.lane--; sound.swish(); }
  if (a === 'right' && player.lane < 2) { player.lane++; sound.swish(); }
  if (a === 'up' && player.y <= 0.001) { player.vy = JUMP_V; player.slide = 0; sound.jump(); }
  if (a === 'down') {
    if (player.y > 0.001) player.vy = Math.min(player.vy, -18); // fast-fall into a slide
    player.slide = SLIDE_TIME; sound.slide();
  }
}

// ---------------------------------------------------------------- HUD and screens
const fmt = (t) => {
  const m = Math.floor(t / 60), s = Math.floor(t % 60), c = Math.floor((t * 100) % 100);
  return `${m}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
};
function updateHud() {
  $('cans').textContent = totalCans;
  $('time').textContent = fmt(stageTime);
  $('prog').style.width = `${Math.min(100, (dist / stageLen) * 100)}%`;
  $('hearts').textContent = '♥'.repeat(Math.max(0, hearts)) + '♡'.repeat(Math.max(0, MAX_HEARTS - hearts));
}
let toastTimer = 0;
function toast(text, secs) { $('toast').textContent = text; $('toast').classList.add('on'); toastTimer = secs; }
function show(id) {
  for (const s of ['title', 'paused', 'clear', 'over']) $(s).classList.toggle('on', s === id);
  $('hud').style.display = id === 'title' ? 'none' : 'block';
}
const score = () => totalCans * 10 + Math.floor(totalDist / 10);
function renderBest() { $('best').textContent = best ? `Best score: ${best}` : ''; }
renderBest();

function newGame() {
  sound.unlock();
  totalCans = 0; totalTime = 0; totalDist = 0; hearts = MAX_HEARTS;
  startStage(1);
  state = 'play';
  show(null);
  sound.startMusic();
}
function togglePause() {
  if (state === 'play') { state = 'paused'; show('paused'); sound.stopMusic(); }
  else if (state === 'paused') { state = 'play'; show(null); sound.startMusic(); }
}
function toTitle() { clearWorld(); state = 'title'; show('title'); renderBest(); sound.stopMusic(); }
function stageClear() {
  state = 'clear';
  sound.stopMusic(); sound.fanfare();
  hearts = Math.min(MAX_HEARTS, hearts + 1);
  $('clearTitle').textContent = `STAGE ${stage} CLEAR!`;
  $('clearStats').innerHTML = `Cans this stage: <b>${stageCans}</b><br>Time: <b>${fmt(stageTime)}</b><br>Total time: <b>${fmt(totalTime)}</b><br>Score: <b>${score()}</b>`;
  show('clear');
}
function gameOver() {
  state = 'over';
  sound.stopMusic(); sound.over();
  const s = score();
  const isBest = s > best;
  if (isBest) { best = s; localStorage.setItem('fizzrush.best', String(best)); }
  $('overStats').innerHTML = `Reached stage <b>${stage}</b><br>Cans: <b>${totalCans}</b><br>Total time: <b>${fmt(totalTime)}</b><br>Score: <b>${s}</b>${isBest ? '<br><b>New best!</b>' : `<br>Best: ${best}`}`;
  show('over');
}

$('playBtn').onclick = newGame;
$('againBtn').onclick = newGame;
$('homeBtn').onclick = toTitle;
$('pauseBtn').onclick = togglePause;
$('resumeBtn').onclick = togglePause;
$('quitBtn').onclick = toTitle;
$('nextBtn').onclick = () => { startStage(stage + 1); state = 'play'; show(null); sound.startMusic(); };
$('soundBtn').onclick = () => { sound.unlock(); sound.setMuted(!sound.muted); $('soundBtn').textContent = `Sound: ${sound.muted ? 'off' : 'on'}`; };
$('soundBtn').textContent = `Sound: ${sound.muted ? 'off' : 'on'}`;
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'play') togglePause(); });
// The Android wrapper calls this on the system back gesture; true means "handled".
window.onAndroidBack = () => {
  if (state === 'play' || state === 'paused') { togglePause(); return true; }
  if (state === 'clear' || state === 'over') { toTitle(); return true; }
  return false;
};

// ---------------------------------------------------------------- update
function hit() {
  hearts--;
  player.invuln = 1.6; player.stumble = 0.45;
  speed *= 0.55; shake = 0.35;
  sound.hit();
  navigator.vibrate?.(120);
  $('flash').style.opacity = 0.45; setTimeout(() => { $('flash').style.opacity = 0; }, 90);
  updateHud();
  if (hearts <= 0) gameOver();
}

function update(dt) {
  const playing = state === 'play';
  const worldSpeed = playing ? speed : state === 'title' ? 7 : 0;
  const dz = worldSpeed * dt;

  if (playing) {
    stageTime += dt; totalTime += dt; dist += dz; totalDist += dz;
    const target = baseSpeed + Math.min(6, dist / 120);
    speed += (target - speed) * Math.min(1, dt * (player.stumble > 0 ? 0.3 : 0.9));
    while (nextRowAt < stageLen - 40 && nextRowAt - dist < -SPAWN_Z) {
      spawnRow(-(nextRowAt - dist));
      nextRowAt += Math.max(17, 30 - stage * 1.8) + rand(0, 9);
    }
    if (!finish && stageLen - dist < -SPAWN_Z) {
      finish = finishArch(); finish.position.z = -(stageLen - dist); scene.add(finish);
    }
  }

  // scroll the ground
  roadTex.offset.y += dz / TILE;
  walkTex.offset.y += dz / 2.4;
  grassTex.offset.y += dz / 6;
  for (const f of fences) f.tex.offset.x += (f.dir * dz) / 2.2;
  for (const o of scenery) {
    o.position.z += dz;
    if (o.position.z > DESPAWN_Z + 4) { o.position.z -= SCENERY_SPAN; o.userData.reroll?.(); }
  }
  if (finish) {
    finish.position.z += dz;
    if (playing && finish.position.z >= 0) { stageClear(); }
  }

  // hero movement
  const targetX = LANES[player.lane];
  player.x += (targetX - player.x) * Math.min(1, dt * 14);
  if (player.y > 0 || player.vy > 0) {
    player.vy -= GRAVITY * dt;
    player.y = Math.max(0, player.y + player.vy * dt);
    if (player.y === 0) player.vy = 0;
  }
  player.slide = Math.max(0, player.slide - dt);
  player.invuln = Math.max(0, player.invuln - dt);
  player.stumble = Math.max(0, player.stumble - dt);

  // obstacles and collisions
  const px = player.x, pLane = laneOf(px);
  for (let i = obstacles.length - 1; i >= 0; i--) {
    const o = obstacles[i];
    o.z += dz + (playing && o.extraSpeed ? o.extraSpeed * dt : 0);
    o.g.position.z = o.z;
    if (playing && !o.done && player.invuln === 0 && Math.abs(o.z) < o.half + 0.35 && o.lanes.includes(pLane)
        && Math.abs(LANES[pLane] - px) < 1.2) {
      const blocked = o.type === 'block' || (o.type === 'low' && player.y < 0.8) || (o.type === 'high' && player.slide === 0);
      if (blocked) { o.done = true; hit(); }
    }
    if (o.z > DESPAWN_Z) { scene.remove(o.g); obstacles.splice(i, 1); }
  }
  for (let i = cans.length - 1; i >= 0; i--) {
    const c = cans[i];
    c.g.position.z += dz;
    c.spin += dt * 4; c.g.rotation.y = c.spin;
    if (c.got) {
      c.t += dt; c.g.position.y += dt * 6; c.g.scale.setScalar(Math.max(0.01, 1 - c.t * 4));
      if (c.t > 0.25) { scene.remove(c.g); cans.splice(i, 1); }
      continue;
    }
    if (playing && Math.abs(c.g.position.z) < 0.9 && Math.abs(c.g.position.x - px) < 0.9
        && Math.abs(c.g.position.y - (player.y + (player.slide > 0 ? 0.5 : 1.0))) < 1.15) {
      c.got = true; c.t = 0; stageCans++; totalCans++;
      sound.coin();
      const pill = $('canPill'); pill.classList.remove('bump'); void pill.offsetWidth; pill.classList.add('bump');
    }
    if (c.g.position.z > DESPAWN_Z) { scene.remove(c.g); cans.splice(i, 1); }
  }

  // hero animation
  const sliding = player.slide > 0 && player.y === 0;
  player.phase += dt * (worldSpeed * 0.55 + (state === 'title' ? 3 : 0));
  const s = Math.sin(player.phase);
  const { root, body, legL, legR, armL, armR, head } = hero;
  root.position.set(px, player.y, 0);
  root.rotation.y = state === 'title' ? Math.PI + Math.sin(timeOfDay * 0.6) * 0.3 : (targetX - px) * -0.12;
  if (sliding) {
    // Feet-first slide: lean back about the hips, body low to the road.
    body.rotation.x += (1.2 - body.rotation.x) * Math.min(1, dt * 18);
    body.position.y = 0.2; body.position.z = -0.85;
    legL.rotation.x = legR.rotation.x = -0.25; armL.rotation.x = armR.rotation.x = 0.6;
  } else if (player.y > 0) {
    body.rotation.x += (-0.15 - body.rotation.x) * Math.min(1, dt * 12);
    body.position.y = 0; body.position.z = 0;
    legL.rotation.x = -0.9; legR.rotation.x = 0.5; armL.rotation.x = 2.4; armR.rotation.x = 2.1;
  } else {
    body.rotation.x += (-0.2 - body.rotation.x) * Math.min(1, dt * 12);
    body.position.y = Math.abs(s) * 0.1; body.position.z = 0;
    legL.rotation.x = s * 0.95; legR.rotation.x = -s * 0.95;
    armL.rotation.x = -s * 0.9; armR.rotation.x = s * 0.9;
  }
  head.rotation.z = player.stumble > 0 ? Math.sin(timeOfDay * 40) * 0.3 : 0;
  root.visible = player.invuln === 0 || Math.floor(player.invuln * 12) % 2 === 0;

  // camera
  shake = Math.max(0, shake - dt);
  const sx = shake ? rand(-1, 1) * shake * 0.6 : 0, sy = shake ? rand(-1, 1) * shake * 0.4 : 0;
  if (state === 'title') {
    camera.position.set(Math.sin(timeOfDay * 0.25) * 1.2 + 0.8, 2.2, -5.2);
    camera.lookAt(0, 1.4, 0);
  } else {
    const camY = 3.7 + player.y * 0.35;
    camera.position.set(px * 0.55 + sx, camY + sy, 6.6);
    camera.lookAt(px * 0.4, 1.3 + player.y * 0.25, -8);
  }
  sun.position.set(px + 5, 14, 4);
  sun.target.position.set(px, 0, -3);

  if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) $('toast').classList.remove('on'); }
  if (playing) updateHud();
}

// ---------------------------------------------------------------- loop
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now; timeOfDay += dt;
  update(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Small hook for automated tests.
window.__fizz = { get state() { return state; }, act, newGame, get dist() { return dist; }, get hearts() { return hearts; }, get cans() { return totalCans; }, warp() { dist = stageLen - 60; } };
