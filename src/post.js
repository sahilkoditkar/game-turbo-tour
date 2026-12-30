// The last step of a picture on High: the scene is drawn with its full range of brightness,
// lamps, neon and the sun spill a soft glow over their surroundings, and then the picture is
// developed with the tone curve from look.js. On the other levels scenes draw straight to
// the screen and none of this is created.
import * as THREE from 'three';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const pass = (uniforms, frag, extra) => new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: 'varying vec2 vUv;\n' + frag, depthTest: false, depthWrite: false, ...extra });
const LEVELS = 5;

export class Post {
  /** @returns {boolean} whether this device can do it */
  static supported(renderer) { return !!renderer.extensions.has('EXT_color_buffer_float') || !!renderer.extensions.has('EXT_color_buffer_half_float'); }

  constructor(renderer) {
    this.renderer = renderer;
    this.size = new THREE.Vector2();
    this.hdr = null; this.mips = [];
    this.cam = new THREE.Camera();
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null);
    this.quad.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(this.quad);
    this.down = pass({ t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } }, /* glsl */`
      uniform sampler2D t; uniform vec2 px; uniform float first;
      vec3 tap(vec2 o) { vec3 c = min(texture2D(t, vUv + o * px).rgb, vec3(24.0));
        if (first > 0.5) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(0.85, 1.7, l); c /= 1.0 + l * 0.12; }   // only what is really bright; single hot pixels count less
        return c; }
      void main() { gl_FragColor = vec4(tap(vec2(0.0)) * 0.36 + (tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0))) * 0.16, 1.0); }`);
    this.up = pass({ t: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 1 } }, /* glsl */`
      uniform sampler2D t; uniform vec2 px; uniform float k;
      void main() { vec3 c = texture2D(t, vUv).rgb * 0.25;
        c += (texture2D(t, vUv + vec2(px.x, 0.0)).rgb + texture2D(t, vUv - vec2(px.x, 0.0)).rgb + texture2D(t, vUv + vec2(0.0, px.y)).rgb + texture2D(t, vUv - vec2(0.0, px.y)).rgb) * 0.125;
        c += (texture2D(t, vUv + px).rgb + texture2D(t, vUv - px).rgb + texture2D(t, vUv + vec2(px.x, -px.y)).rgb + texture2D(t, vUv + vec2(-px.x, px.y)).rgb) * 0.0625;
        gl_FragColor = vec4(c * k, 1.0); }`, { blending: THREE.AdditiveBlending, transparent: true });
    this.develop = pass({ t: { value: null }, glow: { value: null }, amount: { value: 0.16 } }, /* glsl */`
      uniform sampler2D t, glow; uniform float amount;
      void main() { gl_FragColor = vec4(texture2D(t, vUv).rgb + texture2D(glow, vUv).rgb * amount, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`);
    this.develop.toneMapped = true;
  }

  _resize() {
    const s = this.renderer.getDrawingBufferSize(this.size);
    if (this.hdr && this.hdr.width === s.x && this.hdr.height === s.y) return;
    this._free();
    this.hdr = new THREE.WebGLRenderTarget(s.x, s.y, { type: THREE.HalfFloatType, samples: 4 });
    for (let i = 0, w = s.x, h = s.y; i < LEVELS; i++) {
      w = Math.max(2, w >> 1); h = Math.max(2, h >> 1);
      this.mips.push(new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false }));
    }
  }

  _pass(mat, src, dst) {
    mat.uniforms.t.value = src.texture;
    if (mat.uniforms.px) mat.uniforms.px.value.set(1 / src.width, 1 / src.height);
    this.quad.material = mat;
    this.renderer.setRenderTarget(dst); this.renderer.render(this.scene, this.cam);
  }

  /** Draw views [{ scene, camera, x, y, w, h }] (CSS pixels from the bottom left) and finish the picture. */
  render(views) {
    const r = this.renderer, auto = r.autoClear;
    this._resize();
    const ratio = r.getPixelRatio(), t = this.hdr;
    r.info.autoReset = false; r.info.reset();
    t.scissorTest = views.length > 1;
    for (const v of views) {
      const x = Math.floor(v.x * ratio), y = Math.floor(v.y * ratio), w = Math.floor(v.w * ratio), h = Math.floor(v.h * ratio);
      t.viewport.set(x, y, w, h); t.scissor.set(x, y, w, h);
      r.setRenderTarget(t);
      r.render(v.scene, v.camera);
    }
    r.setScissorTest(false); r.setViewport(0, 0, this.size.x / ratio, this.size.y / ratio);
    this.down.uniforms.first.value = 1;
    this._pass(this.down, t, this.mips[0]);
    this.down.uniforms.first.value = 0;
    for (let i = 1; i < LEVELS; i++) this._pass(this.down, this.mips[i - 1], this.mips[i]);
    r.autoClear = false;
    for (let i = LEVELS - 1; i > 0; i--) this._pass(this.up, this.mips[i], this.mips[i - 1]);
    this.develop.uniforms.glow.value = this.mips[0].texture;
    this._pass(this.develop, t, null);
    r.autoClear = auto; r.info.autoReset = true;
  }

  _free() { if (this.hdr) this.hdr.dispose(); for (const m of this.mips) m.dispose(); this.hdr = null; this.mips.length = 0; }
  dispose() { this._free(); this.quad.geometry.dispose(); this.down.dispose(); this.up.dispose(); this.develop.dispose(); }
}

let post = null;
/** Turn the finishing step on or off. */
export function setFinish(renderer, on) {
  if (on && !post && Post.supported(renderer)) post = new Post(renderer);
  else if (!on && post) { post.dispose(); post = null; }
}

/**
 * Compile a scene's shaders the way they will be drawn (the finishing step needs its own
 * versions). Where the browser cannot do that in the background, waiting for them is split
 * up, with `tick(share done)` awaited in between, so that the page does not freeze.
 */
export async function compile(renderer, scene, camera, tick) {
  if (post) { post._resize(); renderer.setRenderTarget(post.hdr); }
  const done = renderer.compileAsync(scene, camera);
  renderer.setRenderTarget(null);
  await done;
  let t = performance.now();
  for (const p of [...renderer.info.programs]) {
    p.getUniforms();      // waits until this one is linked
    if (performance.now() - t > 30) { await tick(0); t = performance.now(); }
  }
  await firstDraws(renderer, scene, camera, tick);
}

/** Wait until the graphics card has caught up, without holding up the page. */
export async function drawn(renderer) {
  const gl = renderer.getContext(), fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!fence) return;
  gl.flush();
  for (const t = performance.now(); performance.now() - t < 5000;) {
    if (gl.clientWaitSync(fence, 0, 0) !== gl.TIMEOUT_EXPIRED) break;      // done, or the context is gone
    await new Promise((r) => setTimeout(r, 4));
  }
  gl.deleteSync(fence);
}

/**
 * A graphics driver finishes a shader only when something is drawn with it. So draw one object of
 * each kind, a few at a time, or the first picture would do all of that at once and freeze.
 */
async function firstDraws(renderer, scene, camera, tick) {
  const LAYER = 31, one = new Map(), lights = [], eye = camera.layers.mask, auto = renderer.shadowMap.autoUpdate;
  scene.traverse((o) => {
    if (o.isLight) { lights.push(o); return; }
    for (const m of [].concat(o.material || [])) for (const p of renderer.properties.get(m).programs?.values() || []) if (!one.has(p.id)) one.set(p.id, o);
  });
  const objects = [...new Set(one.values())], had = objects.map((o) => o.frustumCulled);
  for (const l of lights) l.layers.enable(LAYER);
  camera.layers.set(LAYER);
  try {
    renderer.shadowMap.autoUpdate = false;
    for (let i = 0; i < objects.length; i += 3) {
      const some = objects.slice(i, i + 3);
      for (const o of some) { o.layers.enable(LAYER); o.frustumCulled = false; }
      if (post) renderer.setRenderTarget(post.hdr);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      for (const o of some) o.layers.disable(LAYER);
      await drawn(renderer);
      await tick(Math.min(1, (i + 3) / objects.length));
    }
  } finally {
    objects.forEach((o, i) => { o.layers.disable(LAYER); o.frustumCulled = had[i]; });
    for (const l of lights) l.layers.disable(LAYER);
    camera.layers.mask = eye; renderer.shadowMap.autoUpdate = auto;
    renderer.setRenderTarget(null);
  }
}

/** Draw views [{ scene, camera, x, y, w, h }] with the finishing step, or straight to the screen without it. */
export function drawViews(renderer, views) {
  if (post) { post.render(views); return; }
  renderer.setScissorTest(views.length > 1);
  for (const v of views) {
    renderer.setViewport(v.x, v.y, v.w, v.h);
    if (views.length > 1) renderer.setScissor(v.x, v.y, v.w, v.h);
    renderer.render(v.scene, v.camera);
  }
  renderer.setScissorTest(false);
}
