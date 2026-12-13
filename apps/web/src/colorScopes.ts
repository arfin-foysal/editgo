// Zero-Copy Pure-GPU Color Scopes (Luma Waveform, RGB Parade, Vectorscope, Histogram).
// Uses WebGL2 vertex-shader sampling + additive scatter & 256x1 FBO accumulation.
// Strictly zero CPU readback (no glReadPixels, no getImageData) and zero per-frame allocations.

import { HSL_CHANNELS, type ColorGradeSpec, type HslGradingMap } from './timelineEngine';

export type ScopeMode = 'waveform' | 'parade' | 'vectorscope' | 'histogram';

export interface ScopeRenderInput {
  frame: VideoFrame;
  colorGrade?: ColorGradeSpec;
  hsl?: HslGradingMap;
  lutIntensity: number;
}

const GRID_W = 128;
const GRID_H = 72;
const SAMPLE_COUNT = GRID_W * GRID_H; // 9,216 points

const COMMON_COLOR_GLSL = /* glsl */ `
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

vec3 applyGrade(vec3 rgbIn, vec2 uv) {
  vec3 c = rgbIn * pow(2.0, uExposure);
  c = (c - 0.5) * uContrast + 0.5;
  c += vec3(uTemperature * 0.12, 0.0, -uTemperature * 0.12);
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(luma), c, uSaturation);
  c = clamp(c, 0.0, 1.0);

  vec3 hsl = rgbToHsl(c);
  if (hsl.y >= 0.02) {
    float centers[8] = float[](0.0, 0.0833, 0.1667, 0.3333, 0.5, 0.6667, 0.7639, 0.8889);
    float dH = 0.0; float dS = 0.0; float dL = 0.0;
    for (int i = 0; i < 8; i++) {
      float dist = abs(hsl.x - centers[i]);
      dist = min(dist, 1.0 - dist);
      float w = max(0.0, 1.0 - dist / 0.12);
      dH += uHslShifts[i].x * w;
      dS += uHslShifts[i].y * w;
      dL += uHslShifts[i].z * w;
    }
    hsl.x = fract(hsl.x + dH * 0.15);
    hsl.y = clamp(hsl.y * (1.0 + dS), 0.0, 1.0);
    hsl.z = clamp(hsl.z + dL * 0.35, 0.0, 1.0);
    c = hslToRgb(hsl);
  }

  float d = distance(uv, vec2(0.5, 0.5));
  c *= (1.0 - smoothstep(0.35, 0.9, d) * uVignette * 0.85);
  c = clamp(c, 0.0, 1.0);
  if (uLutIntensity > 0.001) {
    vec3 contrasted = clamp((c - 0.5) * 1.14 + 0.5, 0.0, 1.0);
    float gl = dot(contrasted, vec3(0.2126, 0.7152, 0.0722));
    float sm = 1.0 - smoothstep(0.0, 0.55, gl);
    float hm = smoothstep(0.35, 1.0, gl);
    vec3 graded = clamp(contrasted + vec3(-0.04, 0.02, 0.05) * sm + vec3(0.08, 0.03, -0.07) * hm, 0.0, 1.0);
    c = mix(c, graded, uLutIntensity);
  }
  return c;
}
`;

const SCATTER_VS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform int uMode; // 0=waveform, 1=parade, 2=vectorscope, 3=hist-accum
uniform int uChannel; // 0=R, 1=G, 2=B, 3=Luma (for parade/hist)
uniform float uExposure;
uniform float uContrast;
uniform float uTemperature;
uniform float uSaturation;
uniform float uVignette;
uniform float uLutIntensity;
uniform vec3 uHslShifts[8];

out vec4 vColor;

${COMMON_COLOR_GLSL}

void main() {
  int idx = gl_VertexID;
  int gx = idx % ${GRID_W};
  int gy = idx / ${GRID_W};
  vec2 uv = vec2((float(gx) + 0.5) / float(${GRID_W}), (float(gy) + 0.5) / float(${GRID_H}));
  vec3 rgb = applyGrade(texture(uTex, uv).rgb, uv);
  float luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722));

  gl_PointSize = 1.5;

  if (uMode == 0) {
    // Luma Waveform
    float x = uv.x * 1.92 - 0.96;
    float y = luma * 1.84 - 0.92;
    gl_Position = vec4(x, y, 0.0, 1.0);
    vColor = vec4(0.10, 0.24, 0.14, 1.0);
  } else if (uMode == 1) {
    // RGB Parade
    float third = float(uChannel) / 3.0;
    float x = (third + uv.x / 3.0) * 1.92 - 0.96;
    float val = (uChannel == 0) ? rgb.r : ((uChannel == 1) ? rgb.g : rgb.b);
    float y = val * 1.84 - 0.92;
    gl_Position = vec4(x, y, 0.0, 1.0);
    if (uChannel == 0) vColor = vec4(0.26, 0.04, 0.04, 1.0);
    else if (uChannel == 1) vColor = vec4(0.04, 0.26, 0.06, 1.0);
    else vColor = vec4(0.05, 0.12, 0.28, 1.0);
  } else if (uMode == 2) {
    // BT.709 Vectorscope (Cb, Cr)
    float cb = -0.1146 * rgb.r - 0.3854 * rgb.g + 0.5 * rgb.b;
    float cr =  0.5    * rgb.r - 0.4542 * rgb.g - 0.0458 * rgb.b;
    gl_Position = vec4(cb * 1.85, cr * 1.85, 0.0, 1.0);
    vColor = vec4(rgb * 0.20 + vec3(0.03, 0.09, 0.08), 1.0);
  } else {
    // Histogram 256x1 FBO accumulation
    gl_PointSize = 1.0;
    float val = (uChannel == 0) ? rgb.r : ((uChannel == 1) ? rgb.g : ((uChannel == 2) ? rgb.b : luma));
    float x = clamp(val, 0.0, 1.0) * 2.0 - 1.0;
    gl_Position = vec4(x, 0.0, 0.0, 1.0);
    float inc = 1.0 / 96.0;
    if (uChannel == 0) vColor = vec4(inc, 0.0, 0.0, 0.0);
    else if (uChannel == 1) vColor = vec4(0.0, inc, 0.0, 0.0);
    else if (uChannel == 2) vColor = vec4(0.0, 0.0, inc, 0.0);
    else vColor = vec4(0.0, 0.0, 0.0, inc);
  }
}
`;

const SCATTER_FS = `#version 300 es
precision highp float;
in vec4 vColor;
out vec4 fragColor;
void main() {
  fragColor = vColor;
}
`;

const HIST_DISPLAY_VS = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 pos[4] = vec2[](vec2(-1.0,-1.0), vec2(1.0,-1.0), vec2(-1.0,1.0), vec2(1.0,1.0));
  vec2 uv[4] = vec2[](vec2(0.0,0.0), vec2(1.0,0.0), vec2(0.0,1.0), vec2(1.0,1.0));
  vUv = uv[gl_VertexID];
  gl_Position = vec4(pos[gl_VertexID], 0.0, 1.0);
}
`;

const HIST_DISPLAY_FS = `#version 300 es
precision highp float;
uniform sampler2D uHistTex;
in vec2 vUv;
out vec4 fragColor;
void main() {
  vec4 bins = texture(uHistTex, vec2(vUv.x, 0.5));
  float rBar = step(vUv.y, bins.r);
  float gBar = step(vUv.y, bins.g);
  float bBar = step(vUv.y, bins.b);
  float lBar = step(vUv.y, bins.a);
  vec3 col = vec3(rBar * 0.72, gBar * 0.72, bBar * 0.78) + vec3(lBar * 0.25);
  fragColor = vec4(col, 1.0);
}
`;

const LINE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
uniform vec4 uLineColor;
out vec4 vCol;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
  vCol = uLineColor;
}
`;

const LINE_FS = `#version 300 es
precision highp float;
in vec4 vCol;
out vec4 fragColor;
void main() {
  fragColor = vCol;
}
`;

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`Scope shader compile failed: ${log}`);
  }
  return sh;
}

function link(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const vs = compile(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram()!;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(`Scope link failed: ${gl.getProgramInfoLog(prog)}`);
  }
  return prog;
}

function buildGraticuleVertices(): {
  gridLines: Float32Array;
  vecCircle: Float32Array;
  skinLine: Float32Array;
} {
  // 5 horizontal IRE lines (0, 25, 50, 75, 100%)
  const grid: number[] = [];
  for (let i = 0; i <= 4; i++) {
    const y = (i / 4) * 1.84 - 0.92;
    grid.push(-0.96, y, 0.96, y);
  }
  // Vectorscope outer circle + crosshairs
  const circle: number[] = [-0.94, 0, 0.94, 0, 0, -0.94, 0, 0.94];
  const segs = 48;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    circle.push(
      Math.cos(a0) * 0.88,
      Math.sin(a0) * 0.88,
      Math.cos(a1) * 0.88,
      Math.sin(a1) * 0.88,
    );
  }
  // Skin-tone I-line (~123 deg in Cb/Cr space)
  const rad = (123 * Math.PI) / 180;
  const skinLine = new Float32Array([0, 0, Math.cos(rad) * 0.88, Math.sin(rad) * 0.88]);

  return {
    gridLines: new Float32Array(grid),
    vecCircle: new Float32Array(circle),
    skinLine,
  };
}

export class GpuScopeAnalyzer {
  private gl: WebGL2RenderingContext;
  private scatterProg: WebGLProgram;
  private histDispProg: WebGLProgram;
  private lineProg: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private lineVao: WebGLVertexArrayObject;
  private lineVbo: WebGLBuffer;
  private srcTex: WebGLTexture;
  private histTex: WebGLTexture;
  private histFbo: WebGLFramebuffer;
  private hslScratch = new Float32Array(24);
  private graticule = buildGraticuleVertices();
  private locs: Record<string, WebGLUniformLocation | null>;

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      throw new Error('WebGL2 required for GPU Color Scopes');
    }
    this.gl = gl;
    this.scatterProg = link(gl, SCATTER_VS, SCATTER_FS);
    this.histDispProg = link(gl, HIST_DISPLAY_VS, HIST_DISPLAY_FS);
    this.lineProg = link(gl, LINE_VS, LINE_FS);

    this.vao = gl.createVertexArray()!;
    this.lineVao = gl.createVertexArray()!;
    this.lineVbo = gl.createBuffer()!;

    this.srcTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    this.histTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.histTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    this.histFbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.histFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.histTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    this.locs = {
      uTex: gl.getUniformLocation(this.scatterProg, 'uTex'),
      uMode: gl.getUniformLocation(this.scatterProg, 'uMode'),
      uChannel: gl.getUniformLocation(this.scatterProg, 'uChannel'),
      uExposure: gl.getUniformLocation(this.scatterProg, 'uExposure'),
      uContrast: gl.getUniformLocation(this.scatterProg, 'uContrast'),
      uTemperature: gl.getUniformLocation(this.scatterProg, 'uTemperature'),
      uSaturation: gl.getUniformLocation(this.scatterProg, 'uSaturation'),
      uVignette: gl.getUniformLocation(this.scatterProg, 'uVignette'),
      uLutIntensity: gl.getUniformLocation(this.scatterProg, 'uLutIntensity'),
      uHslShifts: gl.getUniformLocation(this.scatterProg, 'uHslShifts'),
      uHistTex: gl.getUniformLocation(this.histDispProg, 'uHistTex'),
      uLineColor: gl.getUniformLocation(this.lineProg, 'uLineColor'),
    };
  }

  private drawLines(verts: Float32Array, r: number, g: number, b: number, a: number): void {
    const gl = this.gl;
    gl.useProgram(this.lineProg);
    gl.uniform4f(this.locs.uLineColor, r, g, b, a);
    gl.bindVertexArray(this.lineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineVbo);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.LINES, 0, verts.length / 2);
  }

  render(input: ScopeRenderInput, mode: ScopeMode): void {
    const gl = this.gl;
    try {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, input.frame);

      gl.useProgram(this.scatterProg);
      gl.bindVertexArray(this.vao);
      gl.uniform1i(this.locs.uTex, 0);

      const cg = input.colorGrade;
      gl.uniform1f(this.locs.uExposure, cg?.exposure ?? 0);
      gl.uniform1f(this.locs.uContrast, cg?.contrast ?? 1);
      gl.uniform1f(this.locs.uTemperature, cg?.temperature ?? 0);
      gl.uniform1f(this.locs.uSaturation, cg?.saturation ?? 1);
      gl.uniform1f(this.locs.uVignette, cg?.vignette ?? 0);
      gl.uniform1f(this.locs.uLutIntensity, input.lutIntensity);

      this.hslScratch.fill(0);
      if (input.hsl) {
        HSL_CHANNELS.forEach((ch, idx) => {
          const s = input.hsl![ch];
          this.hslScratch[idx * 3] = s.hue;
          this.hslScratch[idx * 3 + 1] = s.sat;
          this.hslScratch[idx * 3 + 2] = s.lum;
        });
      }
      gl.uniform3fv(this.locs.uHslShifts, this.hslScratch);

      if (mode === 'histogram') {
        // Pass 1: Accumulate 256 bins into 256x1 FBO cleanly on GPU
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.histFbo);
        gl.viewport(0, 0, 256, 1);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.uniform1i(this.locs.uMode, 3);
        for (let ch = 0; ch < 4; ch++) {
          gl.uniform1i(this.locs.uChannel, ch);
          gl.drawArrays(gl.POINTS, 0, SAMPLE_COUNT);
        }

        // Pass 2: Display Histogram bars
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, this.canvas.width, this.canvas.height);
        gl.disable(gl.BLEND);
        gl.clearColor(0.03, 0.04, 0.07, 1.0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(this.histDispProg);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.histTex);
        gl.uniform1i(this.locs.uHistTex, 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        this.drawLines(this.graticule.gridLines, 0.35, 0.45, 0.65, 0.35);
        return;
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0.03, 0.04, 0.07, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      if (mode === 'vectorscope') {
        this.drawLines(this.graticule.vecCircle, 0.32, 0.42, 0.58, 0.45);
        this.drawLines(this.graticule.skinLine, 0.96, 0.68, 0.25, 0.72);
      } else {
        this.drawLines(this.graticule.gridLines, 0.32, 0.42, 0.58, 0.40);
      }

      gl.useProgram(this.scatterProg);
      gl.bindVertexArray(this.vao);
      gl.blendFunc(gl.ONE, gl.ONE);

      if (mode === 'waveform') {
        gl.uniform1i(this.locs.uMode, 0);
        gl.uniform1i(this.locs.uChannel, 0);
        gl.drawArrays(gl.POINTS, 0, SAMPLE_COUNT);
      } else if (mode === 'parade') {
        gl.uniform1i(this.locs.uMode, 1);
        for (let ch = 0; ch < 3; ch++) {
          gl.uniform1i(this.locs.uChannel, ch);
          gl.drawArrays(gl.POINTS, 0, SAMPLE_COUNT);
        }
      } else {
        gl.uniform1i(this.locs.uMode, 2);
        gl.uniform1i(this.locs.uChannel, 0);
        gl.drawArrays(gl.POINTS, 0, SAMPLE_COUNT);
      }
    } finally {
      input.frame.close();
    }
  }

  destroy(): void {
    const gl = this.gl;
    gl.deleteTexture(this.srcTex);
    gl.deleteTexture(this.histTex);
    gl.deleteFramebuffer(this.histFbo);
    gl.deleteBuffer(this.lineVbo);
    gl.deleteVertexArray(this.vao);
    gl.deleteVertexArray(this.lineVao);
    gl.deleteProgram(this.scatterProg);
    gl.deleteProgram(this.histDispProg);
    gl.deleteProgram(this.lineProg);
  }
}

