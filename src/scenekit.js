// Scene pieces shared by the circuit races and the open world: sun with a
// player-following shadow camera, a cheap procedural environment map, and the
// third-person chase camera.
import * as THREE from 'three';
import { TIERS } from './quality.js';

const clamp = THREE.MathUtils.clamp;
const SUN_DIR = new THREE.Vector3(120, 180, 80);

/** Hemisphere + directional sun. Returns the sun (its target is added to the scene too). */
export function buildSun(scene, th, castShadow, size = 90, quality = 'high') {
  scene.add(new THREE.HemisphereLight(th.sky, th.ground, th.ambient * 2.4));
  const sun = new THREE.DirectionalLight(th.night ? 0x9fb0ff : 0xfff4e0, th.sun * 3.0);
  sun.position.copy(SUN_DIR);
  sun.castShadow = castShadow;
  const res = (TIERS[quality] || TIERS.high).shadow || 1024;
  sun.shadow.mapSize.set(res, res);
  sun.shadow.camera.near = 10; sun.shadow.camera.far = 600;
  sun.shadow.camera.left = -size; sun.shadow.camera.right = size;
  sun.shadow.camera.top = size; sun.shadow.camera.bottom = -size;
  sun.shadow.bias = -0.0008;
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun);
  scene.add(sun.target);
  return sun;
}

/** Point the sun's shadow camera at `focus`, snapped to the shadow map's texel grid so edges don't shimmer. */
export function aimSun(sun, focus) {
  if (!sun.userData.basis) {
    const dir = SUN_DIR.clone().normalize();
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize();
    const up = new THREE.Vector3().crossVectors(dir, right).normalize();
    sun.userData.basis = { right, up, dir };
  }
  const b = sun.userData.basis;
  const cam = sun.shadow.camera;
  const texel = (cam.right - cam.left) / sun.shadow.mapSize.x;
  const r = focus.dot(b.right), u = focus.dot(b.up), d = focus.dot(b.dir);
  const rs = Math.round(r / texel) * texel, us = Math.round(u / texel) * texel;
  focus.set(0, 0, 0).addScaledVector(b.right, rs).addScaledVector(b.up, us).addScaledVector(b.dir, d);
  sun.position.set(focus.x + SUN_DIR.x, focus.y + SUN_DIR.y, focus.z + SUN_DIR.z);
  sun.target.position.copy(focus);
}

/** Cheap procedural environment map so paint and glass have reflections. Free it with disposeEnvironment(). */
export function buildEnvironment(renderer, th) {
  const env = new THREE.Scene();
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { top: { value: new THREE.Color(th.sky) }, bottom: { value: new THREE.Color(th.ground) }, horizon: { value: new THREE.Color(th.fog) } },
    vertexShader: 'varying vec3 vW; void main(){ vW = (modelMatrix * vec4(position,1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 bottom; uniform vec3 horizon; varying vec3 vW; void main(){ float h = normalize(vW).y; vec3 c = h > 0.0 ? mix(horizon, top, pow(h, 0.6)) : mix(horizon, bottom, pow(-h, 0.5)); gl_FragColor = vec4(c, 1.0); }',
  });
  env.add(new THREE.Mesh(new THREE.SphereGeometry(50, 16, 8), skyMat));
  const sunDisc = new THREE.Mesh(new THREE.SphereGeometry(4, 8, 8), new THREE.MeshBasicMaterial({ color: th.night ? 0x334466 : 0xffffff }));
  sunDisc.position.set(20, 30, 14);
  env.add(sunDisc);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(env, 0.04);
  pmrem.dispose();
  env.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  rt.texture.userData.renderTarget = rt;   // free it with disposeEnvironment(): the texture alone can't release a render target
  return rt.texture;
}

let FLUSH = null;
/**
 * three.js (r170) shares one depth material between all shadow casters and keeps the last
 * textured caster's texture in its uniforms: drawing a caster without a texture does not
 * clear it. So a texture freed when a scene is torn down is uploaded again by the next
 * scene's shadow pass and is never freed. Drawing one tiny caster with a permanent 1×1
 * texture into a 1×1 target replaces that reference. Call after disposing a scene.
 */
export function releaseShadowTextures(renderer) {
  if (!FLUSH) {
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    tex.needsUpdate = true;
    const scene = new THREE.Scene();
    const light = new THREE.DirectionalLight(0xffffff, 1);
    light.castShadow = true; light.shadow.mapSize.set(1, 1); light.position.set(0, 1, 0);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex }));
    mesh.castShadow = true; mesh.frustumCulled = false;
    scene.add(light, light.target, mesh);
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    cam.position.set(0, 0, 5);
    FLUSH = { scene, cam, rt: new THREE.WebGLRenderTarget(1, 1) };
  }
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(FLUSH.rt);
  renderer.render(FLUSH.scene, FLUSH.cam);
  renderer.setRenderTarget(prev);
}

/**
 * Free everything a scene holds on the GPU when a race or the open world closes: geometry,
 * every texture a material uses (map, emissiveMap, ...), the materials, and the lights'
 * shadow maps. Shared car-model geometry freed here is simply uploaded again when next used.
 */
export function disposeScene(root) {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.isLight && o.dispose) o.dispose();
    if (!o.material) return;
    for (const m of [].concat(o.material)) {
      for (const k of Object.keys(m)) if (m[k] && m[k].isTexture) m[k].dispose();
      if (m.uniforms) for (const u of Object.values(m.uniforms)) if (u && u.value && u.value.isTexture) u.value.dispose();
      m.dispose();
    }
  });
}

/** Free an environment map from buildEnvironment (its render target, not just the texture). */
export function disposeEnvironment(tex) {
  if (!tex) return;
  if (tex.userData.renderTarget) tex.userData.renderTarget.dispose(); else tex.dispose();
}

/** The views the camera button steps through. dist/height in metres at a standstill, + what speed adds. */
export const VIEWS = [
  { name: 'Chase', dist: 7.5, distV: 2.5, height: 3.0, heightV: 0.7, look: 6, lookY: 0.9 },
  { name: 'Far', dist: 11.5, distV: 3.5, height: 4.6, heightV: 1.0, look: 7, lookY: 0.7 },
  { name: 'Bumper', dist: -2.35, distV: 0, height: 0.85, heightV: 0, look: 14, lookY: 0.8 },
];
/** Player's camera preferences, shared by every view: set from Settings. */
export const cameraPrefs = { view: 0, shake: true, calm: false };

/**
 * Chase camera. Position is rigidly attached to the car; only the heading eases toward the
 * car's heading, and vertical tracking is low-passed so crests and dips don't shake the view.
 * The bonnet view turns with the car. `cameraPrefs.calm` (reduced motion) keeps the field of
 * view still and leaves out the shake. `tmp` is a scratch Vector3.
 */
export function updateChaseCamera(cam, car, dt, tmp) {
  const ud = cam.userData, V = VIEWS[cameraPrefs.view] || VIEWS[0], onCar = V.dist < 0;
  if (ud.heading === undefined) ud.heading = car.heading;
  let d = car.heading - ud.heading;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  ud.heading += d * (onCar ? 1 : 1 - Math.exp(-dt * 6.3));
  const h = ud.heading;
  const speedF = clamp(car.speed / 60, 0, 1), calm = cameraPrefs.calm;
  const dist = V.dist + (calm ? 0.5 : speedF) * V.distV;
  const height = V.height + (calm ? 0.5 : speedF) * V.heightV;
  const fx = Math.sin(h), fz = Math.cos(h);
  const ky = 1 - Math.exp(-dt * (onCar ? 22 : 7));
  if (ud.y === undefined || dt >= 1) { ud.y = car.pos.y; ud.lookY = car.pos.y; }
  ud.y += (car.pos.y - ud.y) * ky;
  ud.lookY += (car.pos.y - ud.lookY) * ky;
  cam.position.set(car.pos.x - fx * dist, ud.y + height, car.pos.z - fz * dist);
  if (ud.shake > 0.01) {
    if (cameraPrefs.shake && !calm) {
      const k = onCar ? 0.35 : 1;
      cam.position.x += (Math.random() - 0.5) * ud.shake * k;
      cam.position.y += (Math.random() - 0.5) * ud.shake * 0.6 * k;
    }
    ud.shake *= Math.exp(-dt * 7);
  }
  const sinH = Math.sin(car.heading), cosH = Math.cos(car.heading);
  const slope = onCar ? -Math.tan(car.pitch || 0) * V.look : 0;     // over a crest the bonnet points where the road goes
  tmp.set(car.pos.x + sinH * V.look, ud.lookY + V.lookY + slope, car.pos.z + cosH * V.look);
  cam.lookAt(tmp);
  const fov = calm ? 70 : 66 + speedF * 14;
  if (Math.abs(cam.fov - fov) > 0.1) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 4); cam.updateProjectionMatrix(); }
}

/** Snap a camera to the car (no easing), e.g. after a teleport. */
export function snapChaseCamera(cam, car, tmp) {
  cam.userData.heading = car.heading;
  cam.userData.y = undefined;
  updateChaseCamera(cam, car, 1, tmp);
}
