// The car showroom page (showroom.html): every car on a turntable.
import * as THREE from 'three';
import { CARS, PLAYER_COLORS, PAINT_NAMES } from './data.js';
import { buildCarMesh } from './car.js';
import { buildCarLite, disposeCarMesh } from './carmodels.js';
import { setupRenderer } from './look.js';
import { studioEnvironment, studioFloor, mirrorImage } from './studio.js';

const q = new URLSearchParams(location.search);
if (q.has('shot')) document.body.classList.add('shot');
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
setupRenderer(renderer);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x12151c);
scene.fog = new THREE.Fog(0x12151c, 14, 38);
scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x30343c, 0.2));
const sun = new THREE.DirectionalLight(0xfff4e6, 1.7);
sun.position.set(4, 10, 5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.01;
Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5 });
scene.add(sun);
scene.add(studioFloor({ color: 0x1b1e25, radius: 60 }));
scene.environment = studioEnvironment(renderer, { wall: 0x222936 }).texture;
let twin = null;

const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 200);
let yaw = +(q.get('yaw') ?? 0.75), pitch = +(q.get('pitch') ?? 0.22), dist = +(q.get('dist') ?? 9.5);
let carId = q.get('car') || 'super';
let color = q.has('color') ? parseInt(q.get('color'), 16) : null;   // null: each car in its factory colour
let mesh = null;

function show() {
  if (mesh) { scene.remove(mesh, twin); disposeCarMesh(mesh); }
  const def = CARS.find((c) => c.id === carId || c.shape === carId) || CARS[0];
  const paint = color ?? PLAYER_COLORS[def.paint], quality = q.get('quality') || 'high';   // ?quality=low, or far for the one-piece car
  mesh = quality === 'far' ? buildCarLite(def.shape, paint) : buildCarMesh(def.shape, paint, quality);
  twin = mirrorImage(mesh);
  scene.add(mesh, twin);
  const car = CARS.find(c => c.id === carId);
  document.querySelector('#info h1').textContent = car ? car.name : carId;
  document.querySelector('#info p').textContent = car ? car.desc : '';
  document.querySelectorAll('#bar button').forEach((b) => { const on = b.dataset.id === carId; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
}
const bar = document.getElementById('bar');
for (const c of CARS) { const b = document.createElement('button'); b.textContent = c.name; b.dataset.id = c.id; b.onclick = () => { carId = c.id; show(); }; bar.appendChild(b); }
const cols = document.getElementById('colors');
PLAYER_COLORS.forEach((c, n) => { const i = document.createElement('button'); i.type = 'button'; i.title = PAINT_NAMES[n]; i.setAttribute('aria-label', PAINT_NAMES[n]); i.style.background = '#' + c.toString(16).padStart(6, '0'); i.onclick = () => { color = c; show(); }; cols.appendChild(i); });
show();

let drag = null;
addEventListener('pointerdown', e => { if (e.target.tagName === 'CANVAS') drag = [e.clientX, e.clientY]; });
addEventListener('pointerup', () => drag = null);
addEventListener('pointermove', e => { if (!drag) return; yaw -= (e.clientX - drag[0]) * 0.008; pitch = Math.max(0.02, Math.min(1.3, pitch + (e.clientY - drag[1]) * 0.006)); drag = [e.clientX, e.clientY]; });
addEventListener('wheel', e => { dist = Math.max(4, Math.min(20, dist * (1 + e.deltaY * 0.001))); });
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
const spinning = !q.has('shot') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
let last = performance.now();
renderer.setAnimationLoop((t) => {
  const dt = (t - last) / 1000; last = t;
  if (spinning && !drag) yaw += dt * 0.15;
  const ty = +(q.get('ty') ?? 0.55);
  camera.position.set(Math.sin(yaw) * Math.cos(pitch) * dist, ty + Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist);
  camera.lookAt(0, ty, 0);
  renderer.render(scene, camera);
});
// Scripted views (used for screenshots): setView({ car, color, yaw, pitch, dist, ty })
window.setView = (v) => new Promise((res) => {
  if (v.car !== undefined && v.car !== carId || v.color !== undefined && v.color !== color) { carId = v.car ?? carId; color = v.color ?? color; show(); }
  yaw = v.yaw ?? yaw; pitch = v.pitch ?? pitch; dist = v.dist ?? dist; q.set('ty', v.ty ?? 0.55);
  requestAnimationFrame(() => requestAnimationFrame(res));
});
window.__ready = true;
