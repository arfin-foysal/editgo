// Zero-copy WebGPU WGSL + WebGL2 Merged Single-Pass Uber-Shader.
// Combines: Transform (Scale, Pos, Rotation) + Primary Color + 8-Channel Selective HSL
// + Warm Cinema / Custom .cube 3D LUT + Chroma Key (Spill Suppression)
// + Shape Masks (Circle, Rect, Linear) + Glitch Chromatic Split + Text Overlay.

import {
  HSL_CHANNELS,
  type AutoCutoutSpec,
  type BlendMode,
  type ChromaKeySpec,
  type ColorGradeSpec,
  type EvaluatedStickerLayer,
  type EvaluatedTextLayer,
  type HslGradingMap,
  type MaskShape,
  type MaskSpec,
  type VideoEffectKind,
  type VideoEffectSpec,
} from './timelineEngine';

export interface LayerRenderInput {
  frame: VideoFrame;
  lutIntensity: number;
  useCustomLut?: boolean;
  colorGrade?: ColorGradeSpec;
  faceRetouch?: number;
  hsl?: HslGradingMap;
  chromaKey?: ChromaKeySpec;
  autoCutout?: AutoCutoutSpec;
  videoEffect?: VideoEffectSpec;
  mask?: MaskSpec;
  blendMode?: BlendMode;
  glitchStrength?: number;
  timeSec?: number;
  scale: number;
  posX: number;
  posY: number;
  rotationDeg?: number;
  opacity: number;
}

export interface CustomLutUpload {
  width: number;
  height: number;
  size: number;
  pixels: Uint8Array;
}

export type GpuBackend = 'webgpu' | 'webgl2';

export interface GpuCompositor {
  readonly backend: GpuBackend;
  setCustomLut: (lut: CustomLutUpload | null) => void;
  renderLayers: (
    layers: LayerRenderInput[],
    textLayers?: EvaluatedTextLayer[],
    stickerLayers?: EvaluatedStickerLayer[],
    timeSec?: number,
  ) => number;
  destroy: () => void;
}

function videoEffectCode(kind?: VideoEffectKind): number {
  switch (kind) {
    case 'vhs':
      return 1;
    case 'shake':
      return 2;
    case 'chromatic':
      return 3;
    case 'bokeh_blur':
      return 4;
    case 'light_leak':
      return 5;
    default:
      return 0;
  }
}

function parseHexRgb(hex?: string): [number, number, number] {
  if (!hex || !hex.startsWith('#') || hex.length < 7) return [0.98, 0.75, 0.14];
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  return [Number.isFinite(r) ? r : 0.98, Number.isFinite(g) ? g : 0.75, Number.isFinite(b) ? b : 0.14];
}

function maskShapeCode(shape?: MaskShape): number {
  switch (shape) {
    case 'circle':
      return 1;
    case 'rect':
      return 2;
    case 'linear':
      return 3;
    default:
      return 0;
  }
}

const WGSL_SHADER = /* wgsl */ `
struct Uniforms {
  lutIntensity       : f32,
  scale              : f32,
  posX               : f32,
  posY               : f32,
  opacity            : f32,
  rotationRad        : f32,
  exposure           : f32,
  contrast           : f32,
  temperature        : f32,
  saturation         : f32,
  vignette           : f32,
  maskShape          : f32,
  maskFeather        : f32,
  maskInvert         : f32,
  hasCustomLut       : f32,
  lutSize            : f32,
  chromaEnabled      : f32,
  chromaR            : f32,
  chromaG            : f32,
  chromaB            : f32,
  chromaTol          : f32,
  chromaSpill        : f32,
  glitchStrength     : f32,
  timeSec            : f32,
  vfxType            : f32,
  vfxIntensity       : f32,
  faceRetouch        : f32,
  cutoutEnabled      : f32,
  cutoutSoftness     : f32,
  cutoutOutlineWidth : f32,
  cutoutOutlineR     : f32,
  cutoutOutlineG     : f32,
  cutoutOutlineB     : f32,
  _pad0              : f32,
  _pad1              : f32,
  _pad2              : f32,
  hslShifts          : array<vec4<f32>, 8>, // x=hue, y=sat, z=lum
};

@group(0) @binding(0) var uSampler : sampler;
@group(0) @binding(1) var uExtTex  : texture_external;
@group(0) @binding(2) var<uniform> u : Uniforms;
@group(0) @binding(3) var uLutTex  : texture_2d<f32>;

struct VsOut {
  @builtin(position) pos : vec4<f32>,
  @location(0) uv : vec2<f32>,
};

@vertex
fn vsMain(@builtin(vertex_index) vid : u32) -> VsOut {
  var positions = array<vec2<f32>, 4>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 1.0, -1.0),
    vec2<f32>(-1.0,  1.0),
    vec2<f32>( 1.0,  1.0)
  );
  var uvs = array<vec2<f32>, 4>(
    vec2<f32>(0.0, 1.0),
    vec2<f32>(1.0, 1.0),
    vec2<f32>(0.0, 0.0),
    vec2<f32>(1.0, 0.0)
  );
  var out : VsOut;
  let p = positions[vid] * u.scale;
  let c = cos(u.rotationRad);
  let s = sin(u.rotationRad);
  let rotated = vec2<f32>(p.x * c - p.y * s, p.x * s + p.y * c);
  out.pos = vec4<f32>(rotated + vec2<f32>(u.posX, u.posY), 0.0, 1.0);
  out.uv = uvs[vid];
  return out;
}

fn rgbToHsl(c : vec3<f32>) -> vec3<f32> {
  let mx = max(c.r, max(c.g, c.b));
  let mn = min(c.r, min(c.g, c.b));
  let l = 0.5 * (mx + mn);
  let d = mx - mn;
  if (d < 1e-5) { return vec3<f32>(0.0, 0.0, l); }
  let s = select(d / (2.0 - mx - mn), d / (mx + mn), l < 0.5);
  var h = 0.0;
  if (mx == c.r) {
    h = (c.g - c.b) / d + select(0.0, 6.0, c.g < c.b);
  } else if (mx == c.g) {
    h = (c.b - c.r) / d + 2.0;
  } else {
    h = (c.r - c.g) / d + 4.0;
  }
  return vec3<f32>(h / 6.0, s, l);
}

fn hueToRgb(p : f32, q : f32, tIn : f32) -> f32 {
  var t = fract(tIn);
  if (t < 1.0 / 6.0) { return p + (q - p) * 6.0 * t; }
  if (t < 0.5) { return q; }
  if (t < 2.0 / 3.0) { return p + (q - p) * (2.0 / 3.0 - t) * 6.0; }
  return p;
}

fn hslToRgb(hsl : vec3<f32>) -> vec3<f32> {
  if (hsl.y < 1e-5) { return vec3<f32>(hsl.z); }
  let q = select(hsl.z + hsl.y - hsl.z * hsl.y, hsl.z * (1.0 + hsl.y), hsl.z < 0.5);
  let p = 2.0 * hsl.z - q;
  return vec3<f32>(
    hueToRgb(p, q, hsl.x + 1.0 / 3.0),
    hueToRgb(p, q, hsl.x),
    hueToRgb(p, q, hsl.x - 1.0 / 3.0)
  );
}

fn applySelectiveHsl(rgb : vec3<f32>) -> vec3<f32> {
  var hsl = rgbToHsl(rgb);
  if (hsl.y < 0.02) { return rgb; }
  var centers = array<f32, 8>(0.0, 0.0833, 0.1667, 0.3333, 0.5, 0.6667, 0.7639, 0.8889);
  var dH = 0.0;
  var dS = 0.0;
  var dL = 0.0;
  for (var i = 0; i < 8; i = i + 1) {
    var dist = abs(hsl.x - centers[i]);
    dist = min(dist, 1.0 - dist);
    let w = max(0.0, 1.0 - dist / 0.12);
    if (w > 0.0) {
      dH = dH + u.hslShifts[i].x * w;
      dS = dS + u.hslShifts[i].y * w;
      dL = dL + u.hslShifts[i].z * w;
    }
  }
  hsl.x = fract(hsl.x + dH * 0.15);
  hsl.y = clamp(hsl.y * (1.0 + dS), 0.0, 1.0);
  hsl.z = clamp(hsl.z + dL * 0.35, 0.0, 1.0);
  return hslToRgb(hsl);
}

fn sampleCubeAtlas(rgb : vec3<f32>, n : f32) -> vec3<f32> {
  let clamped = clamp(rgb, vec3<f32>(0.0), vec3<f32>(1.0));
  let bSlice = clamped.z * (n - 1.0);
  let b0 = floor(bSlice);
  let b1 = min(n - 1.0, b0 + 1.0);
  let bFrac = bSlice - b0;
  let u0 = (b0 * n + 0.5 + clamped.x * (n - 1.0)) / (n * n);
  let u1 = (b1 * n + 0.5 + clamped.x * (n - 1.0)) / (n * n);
  let v = (0.5 + clamped.y * (n - 1.0)) / n;
  let c0 = textureSampleLevel(uLutTex, uSampler, vec2<f32>(u0, v), 0.0).rgb;
  let c1 = textureSampleLevel(uLutTex, uSampler, vec2<f32>(u1, v), 0.0).rgb;
  return mix(c0, c1, bFrac);
}

fn applyColorAndLut(rgbIn : vec3<f32>, uv : vec2<f32>) -> vec3<f32> {
  var c = rgbIn * pow(2.0, u.exposure);
  c = (c - 0.5) * u.contrast + 0.5;
  c = vec3<f32>(c.r + u.temperature * 0.12, c.g, c.b - u.temperature * 0.12);
  let luma = dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
  c = mix(vec3<f32>(luma), c, u.saturation);
  c = applySelectiveHsl(clamp(c, vec3<f32>(0.0), vec3<f32>(1.0)));

  let d = distance(uv, vec2<f32>(0.5, 0.5));
  c = c * (1.0 - smoothstep(0.35, 0.9, d) * u.vignette * 0.85);
  c = clamp(c, vec3<f32>(0.0), vec3<f32>(1.0));

  if (u.lutIntensity > 0.001) {
    var graded : vec3<f32>;
    if (u.hasCustomLut > 0.5) {
      graded = sampleCubeAtlas(c, u.lutSize);
    } else {
      let contrasted = clamp((c - 0.5) * 1.14 + 0.5, vec3<f32>(0.0), vec3<f32>(1.0));
      let gl = dot(contrasted, vec3<f32>(0.2126, 0.7152, 0.0722));
      let sm = 1.0 - smoothstep(0.0, 0.55, gl);
      let hm = smoothstep(0.35, 1.0, gl);
      graded = clamp(contrasted + vec3<f32>(-0.04, 0.02, 0.05) * sm + vec3<f32>(0.08, 0.03, -0.07) * hm, vec3<f32>(0.0), vec3<f32>(1.0));
    }
    c = mix(c, graded, u.lutIntensity);
  }
  return c;
}

fn computeMaskAlpha(uv : vec2<f32>) -> f32 {
  let shape = i32(u.maskShape + 0.5);
  if (shape == 0) { return 1.0; }
  let f = max(0.005, u.maskFeather);
  var m = 1.0;
  if (shape == 1) {
    let dist = distance(uv, vec2<f32>(0.5, 0.5));
    m = 1.0 - smoothstep(0.38 - f, 0.38 + f, dist);
  } else if (shape == 2) {
    let d = max(abs(uv.x - 0.5), abs(uv.y - 0.5));
    m = 1.0 - smoothstep(0.36 - f, 0.36 + f, d);
  } else if (shape == 3) {
    m = smoothstep(0.5 - f, 0.5 + f, uv.y);
  }
  if (u.maskInvert > 0.5) { m = 1.0 - m; }
  return m;
}

@fragment
fn fsMain(in : VsOut) -> @location(0) vec4<f32> {
  var uv = in.uv;
  let vfx = i32(u.vfxType + 0.5);
  let vfxAmt = clamp(u.vfxIntensity, 0.0, 1.0);

  if (vfx == 2 && vfxAmt > 0.01) {
    // Camera Shake
    let sx = sin(u.timeSec * 31.0) * 0.014 * vfxAmt;
    let sy = cos(u.timeSec * 23.0) * 0.014 * vfxAmt;
    uv = clamp(uv + vec2<f32>(sx, sy), vec2<f32>(0.0), vec2<f32>(1.0));
  } else if (vfx == 1 && vfxAmt > 0.01) {
    // Retro VHS scanline wobble
    let wob = sin(uv.y * 80.0 + u.timeSec * 14.0) * 0.004 * vfxAmt;
    uv = clamp(uv + vec2<f32>(wob, 0.0), vec2<f32>(0.0), vec2<f32>(1.0));
  }

  var sampled = textureSampleBaseClampToEdge(uExtTex, uSampler, uv);
  if (u.glitchStrength > 0.001 || (vfx == 3 && vfxAmt > 0.01)) {
    let off = select(0.015 * u.glitchStrength, 0.016 * vfxAmt * length(uv - vec2<f32>(0.5)), vfx == 3);
    let sR = textureSampleBaseClampToEdge(uExtTex, uSampler, uv + vec2<f32>(off, 0.0)).r;
    let sB = textureSampleBaseClampToEdge(uExtTex, uSampler, uv - vec2<f32>(off, 0.0)).b;
    sampled = vec4<f32>(sR, sampled.g, sB, sampled.a);
  } else if (vfx == 4 && vfxAmt > 0.01) {
    // Bokeh radial soft blur
    let r = 0.008 * vfxAmt;
    let b1 = textureSampleBaseClampToEdge(uExtTex, uSampler, uv + vec2<f32>(r, 0.0));
    let b2 = textureSampleBaseClampToEdge(uExtTex, uSampler, uv - vec2<f32>(r, 0.0));
    let b3 = textureSampleBaseClampToEdge(uExtTex, uSampler, uv + vec2<f32>(0.0, r));
    let b4 = textureSampleBaseClampToEdge(uExtTex, uSampler, uv - vec2<f32>(0.0, r));
    sampled = (sampled + b1 + b2 + b3 + b4) * 0.2;
  }

  var rgb = sampled.rgb;
  if (vfx == 1 && vfxAmt > 0.01) {
    let scan = 1.0 - 0.14 * vfxAmt * (0.5 + 0.5 * sin(uv.y * 280.0));
    rgb = rgb * scan;
  } else if (vfx == 5 && vfxAmt > 0.01) {
    // Warm Light Leak flare
    let leakPos = vec2<f32>(0.18 + 0.1 * sin(u.timeSec * 1.4), 0.22);
    let leak = exp(-distance(uv, leakPos) * 2.6) * vfxAmt;
    rgb = clamp(rgb + vec3<f32>(0.95, 0.45, 0.15) * leak * 0.7, vec3<f32>(0.0), vec3<f32>(1.0));
  }

  if (u.faceRetouch > 0.01) {
    // Skin-tone selective micro-smoothing & healthy lift
    let isSkin = step(0.32, rgb.r) * step(rgb.b, rgb.r * 0.92) * step(rgb.g * 0.65, rgb.r);
    let blur = (
      textureSampleBaseClampToEdge(uExtTex, uSampler, uv + vec2<f32>(0.003, 0.0)).rgb +
      textureSampleBaseClampToEdge(uExtTex, uSampler, uv - vec2<f32>(0.003, 0.0)).rgb +
      textureSampleBaseClampToEdge(uExtTex, uSampler, uv + vec2<f32>(0.0, 0.003)).rgb +
      textureSampleBaseClampToEdge(uExtTex, uSampler, uv - vec2<f32>(0.0, 0.003)).rgb
    ) * 0.25;
    rgb = mix(rgb, blur * 1.04 + vec3<f32>(0.02, 0.015, 0.01), isSkin * u.faceRetouch * 0.65);
  }

  var keyAlpha = 1.0;
  if (u.chromaEnabled > 0.5) {
    let keyCol = vec3<f32>(u.chromaR, u.chromaG, u.chromaB);
    let dist = distance(rgb, keyCol);
    keyAlpha = smoothstep(u.chromaTol * 0.65, u.chromaTol, dist);
    let maxRB = max(rgb.r, rgb.b);
    let spill = max(0.0, rgb.g - maxRB) * u.chromaSpill;
    rgb.g = rgb.g - spill;
  }

  if (u.cutoutEnabled > 0.5) {
    // Edge-aware foreground subject silhouette & background color separation (no green screen)
    let bgSample = textureSampleBaseClampToEdge(uExtTex, uSampler, vec2<f32>(0.04, 0.04)).rgb;
    let colorDiff = distance(rgb, bgSample);
    let subjCenter = vec2<f32>(0.5, 0.52);
    let ovalDist = length((uv - subjCenter) * vec2<f32>(1.55, 1.05));
    let soft = max(0.02, u.cutoutSoftness);
    let fgScore = clamp((1.0 - ovalDist) * 0.65 + colorDiff * 1.15, 0.0, 1.0);
    let fgAlpha = smoothstep(0.36 - soft * 0.5, 0.36 + soft * 0.5, fgScore);
    keyAlpha = keyAlpha * fgAlpha;
    if (u.cutoutOutlineWidth > 0.001) {
      let edgeBand = smoothstep(0.0, 0.25, fgAlpha) * (1.0 - smoothstep(0.65, 0.95, fgAlpha));
      let strokeCol = vec3<f32>(u.cutoutOutlineR, u.cutoutOutlineG, u.cutoutOutlineB);
      rgb = mix(rgb, strokeCol, clamp(edgeBand * (u.cutoutOutlineWidth * 45.0), 0.0, 1.0));
      keyAlpha = max(keyAlpha, edgeBand * 0.9);
    }
  }

  let graded = applyColorAndLut(rgb, uv);
  let alpha = sampled.a * u.opacity * computeMaskAlpha(uv) * keyAlpha;
  return vec4<f32>(graded, alpha);
}
`;

const GLSL_VS = `#version 300 es
precision highp float;
uniform float uScale;
uniform vec2 uOffset;
uniform float uRotationRad;
out vec2 vUv;
void main() {
  vec2 pos[4] = vec2[](
    vec2(-1.0, -1.0),
    vec2( 1.0, -1.0),
    vec2(-1.0,  1.0),
    vec2( 1.0,  1.0)
  );
  vec2 uv[4] = vec2[](
    vec2(0.0, 1.0),
    vec2(1.0, 1.0),
    vec2(0.0, 0.0),
    vec2(1.0, 0.0)
  );
  vUv = uv[gl_VertexID];
  vec2 p = pos[gl_VertexID] * uScale;
  float c = cos(uRotationRad);
  float s = sin(uRotationRad);
  vec2 rotated = vec2(p.x * c - p.y * s, p.x * s + p.y * c);
  gl_Position = vec4(rotated + uOffset, 0.0, 1.0);
}
`;

const GLSL_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform sampler2D uLutTex;
uniform float uLutIntensity;
uniform float uOpacity;
uniform float uExposure;
uniform float uContrast;
uniform float uTemperature;
uniform float uSaturation;
uniform float uVignette;
uniform float uMaskShape;
uniform float uMaskFeather;
uniform float uMaskInvert;
uniform float uHasCustomLut;
uniform float uLutSize;
uniform float uChromaEnabled;
uniform vec3 uChromaKey;
uniform float uChromaTol;
uniform float uChromaSpill;
uniform float uGlitchStrength;
uniform float uTimeSec;
uniform float uVfxType;
uniform float uVfxIntensity;
uniform float uFaceRetouch;
uniform float uCutoutEnabled;
uniform float uCutoutSoftness;
uniform float uCutoutOutlineWidth;
uniform vec3 uCutoutOutlineColor;
uniform vec3 uHslShifts[8];

in vec2 vUv;
out vec4 fragColor;

vec3 rgbToHsl(vec3 c) {
  float mx = max(c.r, max(c.g, c.b));
  float mn = min(c.r, min(c.g, c.b));
  float l = 0.5 * (mx + mn);
  float d = mx - mn;
  if (d < 1e-5) return vec3(0.0, 0.0, l);
  float s = l < 0.5 ? d / (mx + mn) : d / (2.0 - mx - mn);
  float h = 0.0;
  if (mx == c.r) h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0);
  else if (mx == c.g) h = (c.b - c.r) / d + 2.0;
  else h = (c.r - c.g) / d + 4.0;
  return vec3(h / 6.0, s, l);
}

float hueToRgb(float p, float q, float tIn) {
  float t = fract(tIn);
  if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t;
  if (t < 0.5) return q;
  if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
  return p;
}

vec3 hslToRgb(vec3 hsl) {
  if (hsl.y < 1e-5) return vec3(hsl.z);
  float q = hsl.z < 0.5 ? hsl.z * (1.0 + hsl.y) : hsl.z + hsl.y - hsl.z * hsl.y;
  float p = 2.0 * hsl.z - q;
  return vec3(
    hueToRgb(p, q, hsl.x + 1.0 / 3.0),
    hueToRgb(p, q, hsl.x),
    hueToRgb(p, q, hsl.x - 1.0 / 3.0)
  );
}

vec3 applySelectiveHsl(vec3 rgb) {
  vec3 hsl = rgbToHsl(rgb);
  if (hsl.y < 0.02) return rgb;
  float centers[8] = float[](0.0, 0.0833, 0.1667, 0.3333, 0.5, 0.6667, 0.7639, 0.8889);
  float dH = 0.0;
  float dS = 0.0;
  float dL = 0.0;
  for (int i = 0; i < 8; i++) {
    float dist = abs(hsl.x - centers[i]);
    dist = min(dist, 1.0 - dist);
    float w = max(0.0, 1.0 - dist / 0.12);
    if (w > 0.0) {
      dH += uHslShifts[i].x * w;
      dS += uHslShifts[i].y * w;
      dL += uHslShifts[i].z * w;
    }
  }
  hsl.x = fract(hsl.x + dH * 0.15);
  hsl.y = clamp(hsl.y * (1.0 + dS), 0.0, 1.0);
  hsl.z = clamp(hsl.z + dL * 0.35, 0.0, 1.0);
  return hslToRgb(hsl);
}

vec3 sampleCubeAtlas(vec3 rgb, float n) {
  vec3 cl = clamp(rgb, 0.0, 1.0);
  float bSlice = cl.z * (n - 1.0);
  float b0 = floor(bSlice);
  float b1 = min(n - 1.0, b0 + 1.0);
  float bFrac = bSlice - b0;
  float u0 = (b0 * n + 0.5 + cl.x * (n - 1.0)) / (n * n);
  float u1 = (b1 * n + 0.5 + cl.x * (n - 1.0)) / (n * n);
  float v = (0.5 + cl.y * (n - 1.0)) / n;
  vec3 c0 = texture(uLutTex, vec2(u0, v)).rgb;
  vec3 c1 = texture(uLutTex, vec2(u1, v)).rgb;
  return mix(c0, c1, bFrac);
}

vec3 applyColorAndLut(vec3 rgbIn, vec2 uv) {
  vec3 c = rgbIn * pow(2.0, uExposure);
  c = (c - 0.5) * uContrast + 0.5;
  c += vec3(uTemperature * 0.12, 0.0, -uTemperature * 0.12);
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(luma), c, uSaturation);
  c = applySelectiveHsl(clamp(c, 0.0, 1.0));

  float d = distance(uv, vec2(0.5, 0.5));
  c *= (1.0 - smoothstep(0.35, 0.9, d) * uVignette * 0.85);
  c = clamp(c, 0.0, 1.0);

  if (uLutIntensity > 0.001) {
    vec3 graded;
    if (uHasCustomLut > 0.5) {
      graded = sampleCubeAtlas(c, uLutSize);
    } else {
      vec3 contrasted = clamp((c - 0.5) * 1.14 + 0.5, 0.0, 1.0);
      float gl = dot(contrasted, vec3(0.2126, 0.7152, 0.0722));
      float sm = 1.0 - smoothstep(0.0, 0.55, gl);
      float hm = smoothstep(0.35, 1.0, gl);
      graded = clamp(contrasted + vec3(-0.04, 0.02, 0.05) * sm + vec3(0.08, 0.03, -0.07) * hm, 0.0, 1.0);
    }
    c = mix(c, graded, uLutIntensity);
  }
  return c;
}

float computeMaskAlpha(vec2 uv) {
  int shape = int(uMaskShape + 0.5);
  if (shape == 0) return 1.0;
  float f = max(0.005, uMaskFeather);
  float m = 1.0;
  if (shape == 1) {
    float dist = distance(uv, vec2(0.5, 0.5));
    m = 1.0 - smoothstep(0.38 - f, 0.38 + f, dist);
  } else if (shape == 2) {
    float d = max(abs(uv.x - 0.5), abs(uv.y - 0.5));
    m = 1.0 - smoothstep(0.36 - f, 0.36 + f, d);
  } else if (shape == 3) {
    m = smoothstep(0.5 - f, 0.5 + f, uv.y);
  }
  if (uMaskInvert > 0.5) m = 1.0 - m;
  return m;
}

void main() {
  vec2 uv = vUv;
  int vfx = int(uVfxType + 0.5);
  float vfxAmt = clamp(uVfxIntensity, 0.0, 1.0);

  if (vfx == 2 && vfxAmt > 0.01) {
    float sx = sin(uTimeSec * 31.0) * 0.014 * vfxAmt;
    float sy = cos(uTimeSec * 23.0) * 0.014 * vfxAmt;
    uv = clamp(uv + vec2(sx, sy), 0.0, 1.0);
  } else if (vfx == 1 && vfxAmt > 0.01) {
    float wob = sin(uv.y * 80.0 + uTimeSec * 14.0) * 0.004 * vfxAmt;
    uv = clamp(uv + vec2(wob, 0.0), 0.0, 1.0);
  }

  vec4 sampled = texture(uTex, uv);
  if (uGlitchStrength > 0.001 || (vfx == 3 && vfxAmt > 0.01)) {
    float off = (vfx == 3) ? (0.016 * vfxAmt * length(uv - vec2(0.5))) : (0.015 * uGlitchStrength);
    sampled.r = texture(uTex, uv + vec2(off, 0.0)).r;
    sampled.b = texture(uTex, uv - vec2(off, 0.0)).b;
  } else if (vfx == 4 && vfxAmt > 0.01) {
    float r = 0.008 * vfxAmt;
    vec4 b1 = texture(uTex, uv + vec2(r, 0.0));
    vec4 b2 = texture(uTex, uv - vec2(r, 0.0));
    vec4 b3 = texture(uTex, uv + vec2(0.0, r));
    vec4 b4 = texture(uTex, uv - vec2(0.0, r));
    sampled = (sampled + b1 + b2 + b3 + b4) * 0.2;
  }

  vec3 rgb = sampled.rgb;
  if (vfx == 1 && vfxAmt > 0.01) {
    float scan = 1.0 - 0.14 * vfxAmt * (0.5 + 0.5 * sin(uv.y * 280.0));
    rgb *= scan;
  } else if (vfx == 5 && vfxAmt > 0.01) {
    vec2 leakPos = vec2(0.18 + 0.1 * sin(uTimeSec * 1.4), 0.22);
    float leak = exp(-distance(uv, leakPos) * 2.6) * vfxAmt;
    rgb = clamp(rgb + vec3(0.95, 0.45, 0.15) * leak * 0.7, 0.0, 1.0);
  }

  if (uFaceRetouch > 0.01) {
    float isSkin = step(0.32, rgb.r) * step(rgb.b, rgb.r * 0.92) * step(rgb.g * 0.65, rgb.r);
    vec3 blur = (
      texture(uTex, uv + vec2(0.003, 0.0)).rgb +
      texture(uTex, uv - vec2(0.003, 0.0)).rgb +
      texture(uTex, uv + vec2(0.0, 0.003)).rgb +
      texture(uTex, uv - vec2(0.0, 0.003)).rgb
    ) * 0.25;
    rgb = mix(rgb, blur * 1.04 + vec3(0.02, 0.015, 0.01), isSkin * uFaceRetouch * 0.65);
  }

  float keyAlpha = 1.0;
  if (uChromaEnabled > 0.5) {
    float dist = distance(rgb, uChromaKey);
    keyAlpha = smoothstep(uChromaTol * 0.65, uChromaTol, dist);
    float maxRB = max(rgb.r, rgb.b);
    float spill = max(0.0, rgb.g - maxRB) * uChromaSpill;
    rgb.g -= spill;
  }

  if (uCutoutEnabled > 0.5) {
    vec3 bgSample = texture(uTex, vec2(0.04, 0.04)).rgb;
    float colorDiff = distance(rgb, bgSample);
    vec2 subjCenter = vec2(0.5, 0.52);
    float ovalDist = length((uv - subjCenter) * vec2(1.55, 1.05));
    float soft = max(0.02, uCutoutSoftness);
    float fgScore = clamp((1.0 - ovalDist) * 0.65 + colorDiff * 1.15, 0.0, 1.0);
    float fgAlpha = smoothstep(0.36 - soft * 0.5, 0.36 + soft * 0.5, fgScore);
    keyAlpha *= fgAlpha;
    if (uCutoutOutlineWidth > 0.001) {
      float edgeBand = smoothstep(0.0, 0.25, fgAlpha) * (1.0 - smoothstep(0.65, 0.95, fgAlpha));
      rgb = mix(rgb, uCutoutOutlineColor, clamp(edgeBand * (uCutoutOutlineWidth * 45.0), 0.0, 1.0));
      keyAlpha = max(keyAlpha, edgeBand * 0.9);
    }
  }

  vec3 graded = applyColorAndLut(rgb, uv);
  float alpha = sampled.a * uOpacity * computeMaskAlpha(uv) * keyAlpha;
  fragColor = vec4(graded, alpha);
}
`;

function buildTextLayerFrame(
  canvas: OffscreenCanvas,
  ctx: OffscreenCanvasRenderingContext2D,
  textLayer: EvaluatedTextLayer,
): LayerRenderInput {
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const fontSize = Math.max(20, Math.round(textLayer.style.fontSize));
  ctx.font = `800 ${fontSize}px Inter, system-ui, -apple-system, "Segoe UI Emoji", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const text = textLayer.style.text || '';
  const metrics = ctx.measureText(text);
  const padX = 28;
  const padY = 16;
  const boxW = Math.min(w - 40, metrics.width + padX * 2);
  const boxH = fontSize + padY * 2;
  const cx = w * 0.5;
  const cy = h * 0.5;

  if (textLayer.style.pillBg && textLayer.style.pillBg !== 'transparent') {
    ctx.fillStyle = textLayer.style.pillBg;
    ctx.beginPath();
    ctx.roundRect(cx - boxW * 0.5, cy - boxH * 0.5, boxW, boxH, 16);
    ctx.fill();
  }

  if (textLayer.style.strokeColor && textLayer.style.strokeColor !== 'transparent') {
    ctx.strokeStyle = textLayer.style.strokeColor;
    ctx.lineWidth = Math.max(3, Math.round(fontSize * 0.1));
    ctx.lineJoin = 'round';
    ctx.strokeText(text, cx, cy, w - 60);
  }

  ctx.fillStyle = textLayer.style.color || '#ffffff';
  ctx.fillText(text, cx, cy, w - 60);

  const frame = new VideoFrame(canvas, { timestamp: 0 });
  return {
    frame,
    lutIntensity: 0,
    scale: textLayer.scale,
    posX: textLayer.posX,
    posY: textLayer.posY,
    opacity: textLayer.opacity,
  };
}

function buildStickerLayerFrame(
  canvas: OffscreenCanvas,
  ctx: OffscreenCanvasRenderingContext2D,
  sticker: EvaluatedStickerLayer,
): LayerRenderInput {
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const size = Math.max(48, Math.round(sticker.style.size));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${size}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
  ctx.fillText(sticker.style.emoji, w * 0.5, h * 0.44);

  if (sticker.style.label) {
    ctx.font = '800 26px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#0f172a';
    const labelW = Math.min(w - 24, ctx.measureText(sticker.style.label).width + 28);
    ctx.beginPath();
    ctx.roundRect(w * 0.5 - labelW * 0.5, h * 0.68, labelW, 38, 12);
    ctx.fill();
    ctx.fillStyle = '#fbbf24';
    ctx.fillText(sticker.style.label, w * 0.5, h * 0.68 + 19);
  }

  const frame = new VideoFrame(canvas, { timestamp: 0 });
  return {
    frame,
    lutIntensity: 0,
    scale: sticker.scale,
    posX: sticker.posX,
    posY: sticker.posY,
    rotationDeg: sticker.rotationDeg,
    opacity: sticker.opacity,
  };
}

const MAX_UNIFORM_LAYERS = 12;

async function createWebGpuCompositor(
  canvas: HTMLCanvasElement | OffscreenCanvas,
): Promise<GpuCompositor | null> {
  const gpu = typeof navigator !== 'undefined' ? navigator.gpu : undefined;
  if (!gpu) return null;

  const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) return null;

  const device = await adapter.requestDevice();
  const context = canvas.getContext('webgpu') as GPUCanvasContext | null;
  if (!context) return null;

  const format = gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'premultiplied' });

  const module = device.createShaderModule({ code: WGSL_SHADER });
  const pipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module, entryPoint: 'vsMain' },
    fragment: {
      module,
      entryPoint: 'fsMain',
      targets: [
        {
          format,
          blend: {
            color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          },
        },
      ],
    },
    primitive: { topology: 'triangle-strip' },
  });

  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  // 36 scalar floats + 8 * 4 floats = 68 floats = 272 bytes per layer
  const uniformPool = Array.from({ length: MAX_UNIFORM_LAYERS }, () =>
    device.createBuffer({
      size: 272,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }),
  );
  const uniformScratch = new Float32Array(68);

  const textCanvas = new OffscreenCanvas(1280, 220);
  const textCtx = textCanvas.getContext('2d')!;
  const stickerCanvas = new OffscreenCanvas(320, 320);
  const stickerCtx = stickerCanvas.getContext('2d')!;

  let customLutSize = 0;
  let lutTex = (device as unknown as { createTexture: (d: unknown) => { createView: () => unknown; destroy: () => void } }).createTexture({
    size: [1, 1, 1],
    format: 'rgba8unorm',
    usage: 0x04 | 0x02,
  });

  return {
    backend: 'webgpu',
    setCustomLut(lut: CustomLutUpload | null) {
      if (!lut) {
        customLutSize = 0;
        return;
      }
      lutTex.destroy();
      customLutSize = lut.size;
      lutTex = (device as unknown as { createTexture: (d: unknown) => { createView: () => unknown; destroy: () => void } }).createTexture({
        size: [lut.width, lut.height, 1],
        format: 'rgba8unorm',
        usage: 0x04 | 0x02,
      });
      (device.queue as unknown as { writeTexture: (dst: unknown, data: Uint8Array, layout: unknown, size: unknown) => void }).writeTexture(
        { texture: lutTex },
        lut.pixels,
        { bytesPerRow: lut.width * 4 },
        [lut.width, lut.height, 1],
      );
    },
    renderLayers(
      layers: LayerRenderInput[],
      textLayers: EvaluatedTextLayer[] = [],
      stickerLayers: EvaluatedStickerLayer[] = [],
      timeSec = 0,
    ): number {
      const t0 = performance.now();
      const allLayers: LayerRenderInput[] = [...layers];
      for (const st of stickerLayers) {
        allLayers.push(buildStickerLayerFrame(stickerCanvas, stickerCtx, st));
      }
      for (const tl of textLayers) {
        allLayers.push(buildTextLayerFrame(textCanvas, textCtx, tl));
      }

      try {
        const encoder = device.createCommandEncoder();
        const view = context.getCurrentTexture().createView();
        const pass = encoder.beginRenderPass({
          colorAttachments: [
            {
              view,
              clearValue: { r: 0.04, g: 0.05, b: 0.08, a: 1 },
              loadOp: 'clear',
              storeOp: 'store',
            },
          ],
        });
        pass.setPipeline(pipeline);
        const lutView = lutTex.createView();

        const count = Math.min(allLayers.length, MAX_UNIFORM_LAYERS);
        for (let i = 0; i < count; i++) {
          const layer = allLayers[i];
          const cg = layer.colorGrade;
          const mk = layer.mask;
          const ck = layer.chromaKey;
          const co = layer.autoCutout;
          const ve = layer.videoEffect;
          const outRgb = parseHexRgb(co?.outlineColor);
          uniformScratch.fill(0);
          uniformScratch[0] = layer.lutIntensity;
          uniformScratch[1] = layer.scale;
          uniformScratch[2] = layer.posX;
          uniformScratch[3] = layer.posY;
          uniformScratch[4] = layer.opacity;
          uniformScratch[5] = ((layer.rotationDeg ?? 0) * Math.PI) / 180;
          uniformScratch[6] = cg?.exposure ?? 0;
          uniformScratch[7] = cg?.contrast ?? 1;
          uniformScratch[8] = cg?.temperature ?? 0;
          uniformScratch[9] = cg?.saturation ?? 1;
          uniformScratch[10] = cg?.vignette ?? 0;
          uniformScratch[11] = maskShapeCode(mk?.shape);
          uniformScratch[12] = mk?.feather ?? 0.08;
          uniformScratch[13] = mk?.invert ? 1 : 0;
          uniformScratch[14] = customLutSize > 0 && layer.useCustomLut !== false ? 1 : 0;
          uniformScratch[15] = customLutSize;
          uniformScratch[16] = ck?.enabled ? 1 : 0;
          uniformScratch[17] = ck?.keyColor[0] ?? 0.05;
          uniformScratch[18] = ck?.keyColor[1] ?? 0.72;
          uniformScratch[19] = ck?.keyColor[2] ?? 0.22;
          uniformScratch[20] = ck?.tolerance ?? 0.24;
          uniformScratch[21] = ck?.spill ?? 0.5;
          uniformScratch[22] = layer.glitchStrength ?? 0;
          uniformScratch[23] = layer.timeSec ?? timeSec;
          uniformScratch[24] = videoEffectCode(ve?.type);
          uniformScratch[25] = ve?.intensity ?? 0;
          uniformScratch[26] = layer.faceRetouch ?? 0;
          uniformScratch[27] = co?.enabled ? 1 : 0;
          uniformScratch[28] = co?.softness ?? 0.14;
          uniformScratch[29] = co?.outlineWidth ?? 0;
          uniformScratch[30] = outRgb[0];
          uniformScratch[31] = outRgb[1];
          uniformScratch[32] = outRgb[2];
          if (layer.hsl) {
            HSL_CHANNELS.forEach((ch, idx) => {
              const s = layer.hsl![ch];
              uniformScratch[36 + idx * 4] = s.hue;
              uniformScratch[36 + idx * 4 + 1] = s.sat;
              uniformScratch[36 + idx * 4 + 2] = s.lum;
            });
          }
          device.queue.writeBuffer(uniformPool[i], 0, uniformScratch);

          const extTex = device.importExternalTexture({ source: layer.frame });
          const bindGroup = device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [
              { binding: 0, resource: sampler },
              { binding: 1, resource: extTex },
              { binding: 2, resource: { buffer: uniformPool[i] } },
              { binding: 3, resource: lutView },
            ],
          });
          pass.setBindGroup(0, bindGroup);
          pass.draw(4);
        }

        pass.end();
        device.queue.submit([encoder.finish()]);
      } finally {
        for (const layer of allLayers) layer.frame.close();
      }
      return performance.now() - t0;
    },
    destroy() {
      lutTex.destroy();
      for (const buf of uniformPool) buf.destroy();
      device.destroy();
    },
  };
}

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`WebGL2 shader error: ${log}`);
  }
  return sh;
}

function applyGlBlendMode(gl: WebGL2RenderingContext, mode?: BlendMode): void {
  gl.enable(gl.BLEND);
  switch (mode) {
    case 'screen':
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
      break;
    case 'multiply':
      gl.blendFunc(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA);
      break;
    case 'overlay':
    case 'soft_light':
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      break;
    default:
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      break;
  }
}

function createWebGl2Compositor(canvas: HTMLCanvasElement | OffscreenCanvas): GpuCompositor {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    powerPreference: 'high-performance',
  }) as WebGL2RenderingContext | null;
  if (!gl) {
    throw new Error('Neither WebGPU nor WebGL2 is available on this browser');
  }

  const vs = compileShader(gl, gl.VERTEX_SHADER, GLSL_VS);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, GLSL_FS);
  const program = gl.createProgram()!;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`WebGL2 link error: ${gl.getProgramInfoLog(program)}`);
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  const vao = gl.createVertexArray()!;
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  const lutTex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, lutTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));

  let customLutSize = 0;
  const textCanvas = new OffscreenCanvas(1280, 220);
  const textCtx = textCanvas.getContext('2d')!;
  const stickerCanvas = new OffscreenCanvas(320, 320);
  const stickerCtx = stickerCanvas.getContext('2d')!;
  const hslScratch = new Float32Array(24);

  const loc = {
    uTex: gl.getUniformLocation(program, 'uTex'),
    uLutTex: gl.getUniformLocation(program, 'uLutTex'),
    uScale: gl.getUniformLocation(program, 'uScale'),
    uOffset: gl.getUniformLocation(program, 'uOffset'),
    uRotationRad: gl.getUniformLocation(program, 'uRotationRad'),
    uLutIntensity: gl.getUniformLocation(program, 'uLutIntensity'),
    uOpacity: gl.getUniformLocation(program, 'uOpacity'),
    uExposure: gl.getUniformLocation(program, 'uExposure'),
    uContrast: gl.getUniformLocation(program, 'uContrast'),
    uTemperature: gl.getUniformLocation(program, 'uTemperature'),
    uSaturation: gl.getUniformLocation(program, 'uSaturation'),
    uVignette: gl.getUniformLocation(program, 'uVignette'),
    uMaskShape: gl.getUniformLocation(program, 'uMaskShape'),
    uMaskFeather: gl.getUniformLocation(program, 'uMaskFeather'),
    uMaskInvert: gl.getUniformLocation(program, 'uMaskInvert'),
    uHasCustomLut: gl.getUniformLocation(program, 'uHasCustomLut'),
    uLutSize: gl.getUniformLocation(program, 'uLutSize'),
    uChromaEnabled: gl.getUniformLocation(program, 'uChromaEnabled'),
    uChromaKey: gl.getUniformLocation(program, 'uChromaKey'),
    uChromaTol: gl.getUniformLocation(program, 'uChromaTol'),
    uChromaSpill: gl.getUniformLocation(program, 'uChromaSpill'),
    uGlitchStrength: gl.getUniformLocation(program, 'uGlitchStrength'),
    uTimeSec: gl.getUniformLocation(program, 'uTimeSec'),
    uVfxType: gl.getUniformLocation(program, 'uVfxType'),
    uVfxIntensity: gl.getUniformLocation(program, 'uVfxIntensity'),
    uFaceRetouch: gl.getUniformLocation(program, 'uFaceRetouch'),
    uCutoutEnabled: gl.getUniformLocation(program, 'uCutoutEnabled'),
    uCutoutSoftness: gl.getUniformLocation(program, 'uCutoutSoftness'),
    uCutoutOutlineWidth: gl.getUniformLocation(program, 'uCutoutOutlineWidth'),
    uCutoutOutlineColor: gl.getUniformLocation(program, 'uCutoutOutlineColor'),
    uHslShifts: gl.getUniformLocation(program, 'uHslShifts'),
  };

  return {
    backend: 'webgl2',
    setCustomLut(lut: CustomLutUpload | null) {
      if (!lut) {
        customLutSize = 0;
        return;
      }
      customLutSize = lut.size;
      gl.bindTexture(gl.TEXTURE_2D, lutTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, lut.width, lut.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut.pixels);
    },
    renderLayers(
      layers: LayerRenderInput[],
      textLayers: EvaluatedTextLayer[] = [],
      stickerLayers: EvaluatedStickerLayer[] = [],
      timeSec = 0,
    ): number {
      const t0 = performance.now();
      const allLayers: LayerRenderInput[] = [...layers];
      for (const st of stickerLayers) {
        allLayers.push(buildStickerLayerFrame(stickerCanvas, stickerCtx, st));
      }
      for (const tl of textLayers) {
        allLayers.push(buildTextLayerFrame(textCanvas, textCtx, tl));
      }

      try {
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0.04, 0.05, 0.08, 1.0);
        gl.clear(gl.COLOR_BUFFER_BIT);

        gl.useProgram(program);
        gl.bindVertexArray(vao);
        gl.uniform1i(loc.uTex, 0);
        gl.uniform1i(loc.uLutTex, 1);

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, lutTex);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);

        for (const layer of allLayers) {
          applyGlBlendMode(gl, layer.blendMode);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, layer.frame);
          const cg = layer.colorGrade;
          const mk = layer.mask;
          const ck = layer.chromaKey;
          const co = layer.autoCutout;
          const ve = layer.videoEffect;
          const outRgb = parseHexRgb(co?.outlineColor);
          gl.uniform1f(loc.uScale, layer.scale);
          gl.uniform2f(loc.uOffset, layer.posX, layer.posY);
          gl.uniform1f(loc.uRotationRad, ((layer.rotationDeg ?? 0) * Math.PI) / 180);
          gl.uniform1f(loc.uLutIntensity, layer.lutIntensity);
          gl.uniform1f(loc.uOpacity, layer.opacity);
          gl.uniform1f(loc.uExposure, cg?.exposure ?? 0);
          gl.uniform1f(loc.uContrast, cg?.contrast ?? 1);
          gl.uniform1f(loc.uTemperature, cg?.temperature ?? 0);
          gl.uniform1f(loc.uSaturation, cg?.saturation ?? 1);
          gl.uniform1f(loc.uVignette, cg?.vignette ?? 0);
          gl.uniform1f(loc.uMaskShape, maskShapeCode(mk?.shape));
          gl.uniform1f(loc.uMaskFeather, mk?.feather ?? 0.08);
          gl.uniform1f(loc.uMaskInvert, mk?.invert ? 1 : 0);
          gl.uniform1f(loc.uHasCustomLut, customLutSize > 0 && layer.useCustomLut !== false ? 1 : 0);
          gl.uniform1f(loc.uLutSize, customLutSize);
          gl.uniform1f(loc.uChromaEnabled, ck?.enabled ? 1 : 0);
          gl.uniform3f(
            loc.uChromaKey,
            ck?.keyColor[0] ?? 0.05,
            ck?.keyColor[1] ?? 0.72,
            ck?.keyColor[2] ?? 0.22,
          );
          gl.uniform1f(loc.uChromaTol, ck?.tolerance ?? 0.24);
          gl.uniform1f(loc.uChromaSpill, ck?.spill ?? 0.5);
          gl.uniform1f(loc.uGlitchStrength, layer.glitchStrength ?? 0);
          gl.uniform1f(loc.uTimeSec, layer.timeSec ?? timeSec);
          gl.uniform1f(loc.uVfxType, videoEffectCode(ve?.type));
          gl.uniform1f(loc.uVfxIntensity, ve?.intensity ?? 0);
          gl.uniform1f(loc.uFaceRetouch, layer.faceRetouch ?? 0);
          gl.uniform1f(loc.uCutoutEnabled, co?.enabled ? 1 : 0);
          gl.uniform1f(loc.uCutoutSoftness, co?.softness ?? 0.14);
          gl.uniform1f(loc.uCutoutOutlineWidth, co?.outlineWidth ?? 0);
          gl.uniform3f(loc.uCutoutOutlineColor, outRgb[0], outRgb[1], outRgb[2]);

          hslScratch.fill(0);
          if (layer.hsl) {
            HSL_CHANNELS.forEach((ch, idx) => {
              const s = layer.hsl![ch];
              hslScratch[idx * 3] = s.hue;
              hslScratch[idx * 3 + 1] = s.sat;
              hslScratch[idx * 3 + 2] = s.lum;
            });
          }
          gl.uniform3fv(loc.uHslShifts, hslScratch);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }
      } finally {
        for (const layer of allLayers) layer.frame.close();
      }
      return performance.now() - t0;
    },
    destroy() {
      gl.deleteTexture(tex);
      gl.deleteTexture(lutTex);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
    },
  };
}

export async function createGpuCompositor(
  canvas: HTMLCanvasElement | OffscreenCanvas,
): Promise<GpuCompositor> {
  try {
    const gpu = await createWebGpuCompositor(canvas);
    if (gpu) return gpu;
  } catch {
    // Fallback to WebGL2
  }
  return createWebGl2Compositor(canvas);
}
