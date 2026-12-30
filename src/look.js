// How light becomes pixels, set up once for every scene: a film-like response that keeps
// colours true when they get bright (a sunlit orange car stays orange), and haze that builds
// up the way air does. Import before anything is drawn.
import * as THREE from 'three';

const C = THREE.ShaderChunk;
C.tonemapping_pars_fragment = C.tonemapping_pars_fragment.replace(/vec3 CustomToneMapping\( vec3 color \) \{ return color; \}/, /* glsl */`
vec3 CustomToneMapping( vec3 color ) {
  color *= toneMappingExposure;
  // the brightest channel is eased towards 1 and takes the others with it, so hues do not shift
  const float KNEE = 0.52;
  float p = max( color.r, max( color.g, color.b ) );
  float q = p < KNEE ? p : KNEE + ( 1.0 - KNEE ) * ( 1.0 - exp( ( KNEE - p ) / ( 1.0 - KNEE ) ) );
  color *= q / max( p, 1e-4 );
  color = mix( color, vec3( q ), 1.0 - 1.0 / ( 0.09 * max( p - q, 0.0 ) + 1.0 ) );   // glare goes white
  color = mix( color, color * color * ( 3.0 - 2.0 * color ), 0.22 );                 // a little contrast
  return clamp( color, 0.0, 1.0 );
}`);
if (!C.tonemapping_pars_fragment.includes('KNEE')) console.warn('look: the tone curve was not installed');
// haze thickens quickly at first, then levels off, instead of starting suddenly far away
C.fog_fragment = C.fog_fragment.replace('float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );', 'float fogFactor = ( 1.0 - exp( -2.1 * clamp( ( vFogDepth - fogNear ) / ( fogFar - fogNear ), 0.0, 1.0 ) ) ) / 0.87754;');

/** Colour and shadow settings shared by the game and the showroom page. */
export function setupRenderer(renderer) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.CustomToneMapping;
  renderer.toneMappingExposure = 1.14;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
}

const SUN_AZ = Math.atan2(80, 120);
/** Direction to the sun (or moon) of a theme: the sky, the light and the shadows all use it. */
export function sunDirection(th) {
  const e = THREE.MathUtils.degToRad(th.sunElev ?? 30);
  return new THREE.Vector3(Math.cos(SUN_AZ) * Math.cos(e), Math.sin(e), Math.sin(SUN_AZ) * Math.cos(e));
}
