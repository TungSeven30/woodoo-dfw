import * as THREE from "three";

/** Full-screen steps: ambient shadow and tone, averaging of still passes, and the final picture. */

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const TONE = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform mat4 uProj;
uniform mat4 uProjInv;
uniform vec2 uSize;
uniform float uExposure;
uniform float uSeed;
uniform float uAlpha;
uniform float uAO;

vec3 viewPos(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  vec4 p = uProjInv * vec4(vec3(uv, d) * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
float noise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

float occlusion() {
  vec3 p = viewPos(vUv);
  vec2 e = 1.0 / uSize;
  // Take the nearer neighbour on each axis, so edges do not smear.
  vec3 r = viewPos(vUv + vec2(e.x, 0.0)) - p, l = p - viewPos(vUv - vec2(e.x, 0.0));
  vec3 t = viewPos(vUv + vec2(0.0, e.y)) - p, b = p - viewPos(vUv - vec2(0.0, e.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));
  // Even taps look 34 cm around for room corners, odd taps 5 cm around for door recesses and gaps.
  float a0 = uSeed > 0.5 ? fract(noise(gl_FragCoord.xy + 5.588238 * floor(uSeed * 0.125)) + uSeed * 0.75487767) * 6.2831853 : 0.6;
  float j = uSeed > 0.5 ? fract(noise(gl_FragCoord.yx + 17.0 + 5.588238 * floor(uSeed * 0.125)) + uSeed * 0.56984029) : 0.5;
  vec2 sum = vec2(0.0);
  for (int i = 0; i < AO_TAPS; i++) {
    bool wide = (i & 1) == 0;
    float R = wide ? 0.34 : 0.05;
    float px = R * uProj[1][1] * 0.5 / -p.z;
    float f = (floor(float(i) * 0.5) + j) / float(AO_TAPS / 2);
    float a = a0 + float(i) * 2.3999632;
    vec2 o = vec2(cos(a), sin(a)) * f * px;
    o.x *= uSize.y / uSize.x;
    vec3 v = viewPos(vUv + o) - p;
    float vv = dot(v, v);
    float c = max(0.0, dot(v, n) - (wide ? 0.004 : 0.0008) - 0.0006 * -p.z) * max(0.0, 1.0 - vv / (R * R));
    if (wide) sum.x += c / (vv + 0.004);
    else sum.y += c / (vv + 0.0001);
  }
  sum *= 2.0 / float(AO_TAPS);
  return clamp(1.0 - uAO * sum.x, 0.0, 1.0) * clamp(1.0 - 0.055 * sum.y, 0.35, 1.0);
}

vec3 agxContrast(vec3 x) {
  vec3 x2 = x * x, x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
vec3 tone(vec3 c) {
  const mat3 toRec2020 = mat3(0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.0880, 0.0433, 0.0113, 0.8956);
  const mat3 fromRec2020 = mat3(1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187);
  const mat3 inset = mat3(0.856627153315983, 0.137318972929847, 0.11189821299995, 0.0951212405381588, 0.761241990602591, 0.0767994186031903, 0.0482516061458583, 0.101439036467562, 0.811302368396859);
  const mat3 outset = mat3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826, -0.11060664309660323, 1.157823702216272, -0.11060664309660294, -0.016493938717834573, -0.016493938717834257, 1.2519364065950405);
  c = inset * (toRec2020 * c);
  c = clamp((log2(max(c, 1e-10)) + 12.47393) / (4.026069 + 12.47393), 0.0, 1.0);
  c = agxContrast(c);
  // A little more contrast and color than the flat default, close to a camera's own picture.
  c = pow(max(c, 0.0), vec3(1.5)) * 1.07;
  c = outset * c;
  c = fromRec2020 * pow(max(c, 0.0), vec3(2.2));
  return clamp(c, 0.0, 1.0);
}
void main() {
  vec4 src = texture2D(tColor, vUv);
  vec3 c = src.rgb;
  // Lights and the view outside do not take ambient shadow.
  float lum = max(c.r, max(c.g, c.b));
  float ao = mix(occlusion(), 1.0, smoothstep(1.6, 2.6, lum));
  c *= ao;
  gl_FragColor = vec4(tone(c * uExposure * 1.24), uAlpha);
}`;

const SHOW = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tA;
uniform sampler2D tB;
uniform float uMix;
uniform float uSeed;
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec3 c = mix(texture2D(tA, vUv).rgb, texture2D(tB, vUv).rgb, uMix);
  #ifdef TO_SCREEN
  c = srgb(c);
  float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)) + uSeed) * 43758.5453);
  c += (n - 0.5) / 255.0;
  #endif
  gl_FragColor = vec4(c, 1.0);
}`;

export class Passes {
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  readonly tone: THREE.ShaderMaterial;
  private show: THREE.ShaderMaterial;
  private copy: THREE.ShaderMaterial;

  constructor(private r: THREE.WebGLRenderer, taps: number) {
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.scene.matrixWorldAutoUpdate = false;
    this.tone = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: TONE, depthTest: false, depthWrite: false, toneMapped: false, transparent: true,
      defines: { AO_TAPS: taps },
      uniforms: {
        tColor: { value: null }, tDepth: { value: null }, uProj: { value: new THREE.Matrix4() }, uProjInv: { value: new THREE.Matrix4() },
        uSize: { value: new THREE.Vector2() }, uExposure: { value: 1 }, uSeed: { value: 0 }, uAlpha: { value: 1 }, uAO: { value: 0.8 },
      },
    });
    const show = (defines: Record<string, string>) =>
      new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: SHOW, depthTest: false, depthWrite: false, toneMapped: false, defines, uniforms: { tA: { value: null }, tB: { value: null }, uMix: { value: 0 }, uSeed: { value: 0 } } });
    this.show = show({ TO_SCREEN: "1" });
    this.copy = show({});
  }

  private draw(m: THREE.Material, to: THREE.WebGLRenderTarget | null): void {
    this.quad.material = m;
    this.r.setRenderTarget(to);
    this.r.render(this.scene, this.cam);
  }

  /** alpha is the weight of this pass in the running average held by `to`. */
  toneTo(src: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget, cam: THREE.PerspectiveCamera, exposure: number, seed: number, alpha: number): void {
    const u = this.tone.uniforms;
    u.tColor.value = src.texture;
    u.tDepth.value = src.depthTexture;
    u.uProj.value.copy(cam.projectionMatrix);
    u.uProjInv.value.copy(cam.projectionMatrixInverse);
    u.uSize.value.set(src.width, src.height);
    u.uExposure.value = exposure;
    u.uSeed.value = seed;
    u.uAlpha.value = alpha;
    this.draw(this.tone, to);
  }
  mixTo(a: THREE.WebGLRenderTarget, b: THREE.WebGLRenderTarget, mix: number, to: THREE.WebGLRenderTarget | null, seed = 0): void {
    const m = to ? this.copy : this.show;
    m.uniforms.tA.value = a.texture;
    m.uniforms.tB.value = b.texture;
    m.uniforms.uMix.value = mix;
    m.uniforms.uSeed.value = seed;
    this.draw(m, to);
  }
  dispose(): void {
    this.quad.geometry.dispose();
    for (const m of [this.tone, this.show, this.copy]) m.dispose();
  }
}
