// The photo studio around a parked car, for the menu, the garages and the car page: soft light
// boxes for the paint to reflect, and a polished floor that mirrors the car.
import * as THREE from 'three';

/**
 * Reflections of a dark studio with big soft lights. Returns a render target: use its
 * .texture as scene.environment and free the target with dispose().
 * wall: colour of the room; accent: a coloured strip behind the car.
 */
export function studioEnvironment(renderer, { wall = 0x1b202a, floor = 0x0d0f12, accent = 0xff5a1f, power = 1 } = {}) {
  const scene = new THREE.Scene();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { uWall: { value: new THREE.Color(wall) }, uFloor: { value: new THREE.Color(floor) }, uAccent: { value: new THREE.Color(accent) }, uPower: { value: power } },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */`
      uniform vec3 uWall, uFloor, uAccent; uniform float uPower; varying vec3 vD;
      // a soft-edged light box facing the middle of the room: n = direction to it, u = its long side
      float box(vec3 d, vec3 n, vec3 u, vec2 half_, float soft) {
        n = normalize(n); u = normalize(u - n * dot(u, n)); float k = dot(d, n); if (k <= 0.02) return 0.0;
        vec3 p = d / k; vec2 q = abs(vec2(dot(p, u), dot(p, cross(n, u)))) - half_;
        return (1.0 - smoothstep(-soft, soft, q.x)) * (1.0 - smoothstep(-soft, soft, q.y));
      }
      void main() {
        vec3 d = normalize(vD);
        vec3 c = d.y > 0.0 ? mix(uWall * 1.25, uWall * 0.35, smoothstep(0.0, 0.7, d.y)) : mix(uWall * 0.8, uFloor, smoothstep(0.0, -0.18, d.y));
        c += vec3(1.0, 0.98, 0.95) * 6.0 * box(d, vec3(0.1, 1.0, 0.05), vec3(0, 0, 1), vec2(0.26, 1.0), 0.05);        // over the car
        c += vec3(0.86, 0.93, 1.0) * 4.2 * box(d, vec3(-1.0, 0.42, 0.25), vec3(0, 0, 1), vec2(1.0, 0.12), 0.04);       // long strips down both sides
        c += vec3(1.0, 0.97, 0.92) * 3.4 * box(d, vec3(1.0, 0.34, 0.1), vec3(0, 0, 1), vec2(1.15, 0.09), 0.035);
        c += vec3(0.95, 0.97, 1.0) * 2.4 * box(d, vec3(0.25, 0.3, 1.0), vec3(1, 0, 0), vec2(0.7, 0.10), 0.05);         // front
        c += mix(vec3(0.9, 0.95, 1.0), uAccent, 0.25) * 1.5 * box(d, vec3(-0.2, 0.16, -1.0), vec3(1, 0, 0), vec2(1.3, 0.035), 0.03);                      // a thin line behind
        gl_FragColor = vec4(c * uPower, 1.0);
      }`,
  });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), mat);
  scene.add(ball);
  const pm = new THREE.PMREMGenerator(renderer), rt = pm.fromScene(scene, 0);
  pm.dispose(); ball.geometry.dispose(); mat.dispose();
  return rt;
}

/**
 * A mirror image of a parked car, to stand under a see-through floor at the car's own height.
 * It shares the car's geometry and materials (nothing of its own to free) and follows its paint.
 */
export function mirrorImage(car) {
  const m = car.clone(true);
  m.userData = {};
  m.scale.y *= -1;
  m.position.y = -m.position.y - 0.012;
  const off = [];
  m.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; if (o.userData.contact) off.push(o); } });
  for (const o of off) o.removeFromParent();
  return m;
}

/** A polished floor: dark, a little see-through (the mirror image shows below it), fading into the room. */
export function studioFloor({ color = 0x15171d, radius = 30, mirror = 0.2, roughness = 0.42 } = {}) {
  const mat = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, transparent: true, opacity: 1 - mirror });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec2 vFloor;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFloor = position.xy;');
    sh.fragmentShader = 'varying vec2 vFloor;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
  float fr = length(vFloor);
  diffuseColor.a = mix(diffuseColor.a, 1.0, smoothstep(${(radius > 5 ? 3.6 : 9).toFixed(1)}, ${(radius > 5 ? 5.2 : 10).toFixed(1)}, fr));`)
      // the light boxes would show as glare on the floor: leave it a sheen
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n  radiance *= 0.08; iblIrradiance *= 0.5;');
  };
  mat.customProgramCacheKey = () => 'studio-floor' + (radius > 5);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(radius, 72), mat);
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; floor.renderOrder = 1;
  return floor;
}
