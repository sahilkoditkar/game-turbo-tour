// Scene pieces shared by the circuit races and the open world: sun with a
// player-following shadow camera, reflections of the scene's own sky, and the
// third-person chase camera.
import * as THREE from 'three';
import { TIERS } from './quality.js';
import { sunDirection } from './look.js';

const clamp = THREE.MathUtils.clamp;
const SUN_DIST = 230;

/** The sun and the light of the sky. Returns the sun (its target is added to the scene too). */
export function buildSun(scene, th, castShadow, size = 90, quality = 'high') {
  // the sky map lights the shade; this adds the glow thrown back up by the ground
  scene.add(new THREE.HemisphereLight(th.sky, th.ground, th.ambient));
  const sun = new THREE.DirectionalLight(th.sunLight ?? (th.night ? 0x9fb0ff : 0xffe9cb), th.sun * 3.6);
  sun.userData.dir = sunDirection(th);
  sun.position.copy(sun.userData.dir).multiplyScalar(SUN_DIST);
  sun.castShadow = castShadow;
  const res = (TIERS[quality] || TIERS.high).shadow || 1024;
  sun.shadow.mapSize.set(res, res);
  sun.shadow.camera.near = 10; sun.shadow.camera.far = 480;
  sun.shadow.camera.left = -size; sun.shadow.camera.right = size;
  sun.shadow.camera.top = size; sun.shadow.camera.bottom = -size;
  sun.shadow.bias = -0.00025; sun.shadow.normalBias = (2 * size / res) * 0.9;   // about a texel: no stripes, and shadows still touch what casts them
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun);
  scene.add(sun.target);
  return sun;
}

/** Point the sun's shadow camera at `focus`, snapped to the shadow map's texel grid so edges don't shimmer. */
export function aimSun(sun, focus) {
  if (!sun.userData.basis) {
    const dir = sun.userData.dir;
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
  sun.position.copy(focus).addScaledVector(b.dir, SUN_DIST);
  sun.target.position.copy(focus);
}

/**
 * What paint, glass and water reflect, and the soft light in the shade: the scene's own sky
 * over a ring of its land and a disc of road. Free it with disposeEnvironment().
 */
export function buildEnvironment(renderer, th, dome) {
  const env = new THREE.Scene(), land = new THREE.Color(th.ground).multiplyScalar(th.night ? 0.3 : 0.62), road = new THREE.Color(th.road ?? 0x55565a).multiplyScalar(th.night ? 0.5 : 0.9);
  const below = new THREE.Mesh(new THREE.SphereGeometry(40, 32, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthTest: false,
    uniforms: { haze: { value: new THREE.Color(th.fog) }, land: { value: land }, road: { value: road } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 haze, land, road; varying vec3 vP; void main(){ float h = -normalize(vP).y; vec3 c = mix(land, haze, exp(-h * 26.0) * 0.8); c = mix(c, road, smoothstep(0.10, 0.22, h)); gl_FragColor = vec4(c, 1.0); }',
  }));
  below.renderOrder = 1;
  const parent = dome.parent;
  env.add(dome, below);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(env, 0);
  pmrem.dispose();
  if (parent) parent.add(dome); else env.remove(dome);
  below.geometry.dispose(); below.material.dispose();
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
      for (const k of Object.keys(m)) if (m[k] && m[k].isTexture) freeTexture(m[k]);
      if (m.uniforms) for (const u of Object.values(m.uniforms)) if (u && u.value && u.value.isTexture) freeTexture(u.value);
      m.dispose();
    }
  });
}

/** Textures every scene uses (textures.js) stay; a painted one goes with its render target. */
function freeTexture(t) {
  if (t.userData.keep) return;
  if (t.userData.renderTarget) t.userData.renderTarget.dispose(); else t.dispose();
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
 * Off the road the camera tilts with the hillside, so the way ahead shows both up and down hill;
 * with `cam.userData.ground` (height of the land at x, z) it never dips under the ground.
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
  if (ud.y === undefined || dt >= 1) { ud.y = car.pos.y; ud.lookY = car.pos.y; ud.tilt = 0; }
  const tilt = onCar || car.air ? 0 : clamp(car.climb || 0, -0.7, 0.7) * (car.rough || 0) * 0.75;
  ud.tilt += (tilt - ud.tilt) * (1 - Math.exp(-dt * (car.air ? 1 : 3.5)));
  ud.y += (car.pos.y - ud.y) * ky;
  ud.lookY += (car.pos.y - ud.lookY) * ky;
  cam.position.set(car.pos.x - fx * dist, ud.y + height + dist * (onCar ? Math.tan(car.pitch || 0) : -ud.tilt), car.pos.z - fz * dist);
  if (ud.ground) cam.position.y = Math.max(cam.position.y, ud.ground(cam.position.x, cam.position.z) + (onCar ? 0.4 : 1.3));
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
  tmp.set(car.pos.x + sinH * V.look, ud.lookY + V.lookY + slope + V.look * ud.tilt, car.pos.z + cosH * V.look);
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
