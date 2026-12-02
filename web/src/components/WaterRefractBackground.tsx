import { useEffect, useRef, useState } from "react";
import type { StagePaletteKey, ThemeMode } from "@/lib/mqttTypes";
import { cn } from "@/lib/utils";

interface WaterRefractBackgroundProps {
  stagePaletteKey: StagePaletteKey;
  theme: ThemeMode;
  paused: boolean;
  rippleOnClick: boolean;
  rippleOnHover: boolean;
}

type Rgb = [number, number, number];

interface FluidPalette {
  shallow: Rgb;
  deep: Rgb;
  caustic: Rgb;
  strength: number;
}

function oklchToRgb(str: string): Rgb {
  const m = str.match(/oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)/);
  if (!m) return [1, 1, 1];
  const L = Number(m[1]) / 100;
  const C = Number(m[2]);
  const h = (Number(m[3]) * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3;
  const mm = m_ ** 3;
  const s = s_ ** 3;
  const lin: Rgb = [
    4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s,
  ];
  return [
    Math.min(1, Math.max(0, lin[0])) <= 0.0031308
      ? 12.92 * Math.min(1, Math.max(0, lin[0]))
      : 1.055 * Math.min(1, Math.max(0, lin[0])) ** (1 / 2.4) - 0.055,
    Math.min(1, Math.max(0, lin[1])) <= 0.0031308
      ? 12.92 * Math.min(1, Math.max(0, lin[1]))
      : 1.055 * Math.min(1, Math.max(0, lin[1])) ** (1 / 2.4) - 0.055,
    Math.min(1, Math.max(0, lin[2])) <= 0.0031308
      ? 12.92 * Math.min(1, Math.max(0, lin[2]))
      : 1.055 * Math.min(1, Math.max(0, lin[2])) ** (1 / 2.4) - 0.055,
  ];
}

const LIGHT_FLUID_PALETTES: Record<StagePaletteKey, FluidPalette> = {
  idle: {
    shallow: oklchToRgb("oklch(89% 0.055 212)"),
    deep: oklchToRgb("oklch(75% 0.085 224)"),
    caustic: [0.98, 1.0, 1.0],
    strength: 0.62,
  },
  red: {
    shallow: oklchToRgb("oklch(86% 0.088 22)"),
    deep: oklchToRgb("oklch(72% 0.115 20)"),
    caustic: [1.0, 0.96, 0.95],
    strength: 0.62,
  },
  orange: {
    shallow: oklchToRgb("oklch(87% 0.088 58)"),
    deep: oklchToRgb("oklch(74% 0.11 52)"),
    caustic: [1.0, 0.98, 0.94],
    strength: 0.62,
  },
  yellow: {
    shallow: oklchToRgb("oklch(90% 0.092 94)"),
    deep: oklchToRgb("oklch(77% 0.11 88)"),
    caustic: [1.0, 0.99, 0.93],
    strength: 0.6,
  },
  lime: {
    shallow: oklchToRgb("oklch(88% 0.088 128)"),
    deep: oklchToRgb("oklch(75% 0.105 128)"),
    caustic: [0.98, 1.0, 0.95],
    strength: 0.62,
  },
  green: {
    shallow: oklchToRgb("oklch(86% 0.082 154)"),
    deep: oklchToRgb("oklch(73% 0.105 158)"),
    caustic: [0.96, 1.0, 0.98],
    strength: 0.62,
  },
};

const DARK_FLUID_PALETTES: Record<StagePaletteKey, FluidPalette> = {
  idle: {
    shallow: oklchToRgb("oklch(31% 0.068 218)"),
    deep: oklchToRgb("oklch(18% 0.065 232)"),
    caustic: [0.68, 0.94, 1.0],
    strength: 0.56,
  },
  red: {
    shallow: oklchToRgb("oklch(31% 0.095 22)"),
    deep: oklchToRgb("oklch(17% 0.075 18)"),
    caustic: [1.0, 0.72, 0.72],
    strength: 0.54,
  },
  orange: {
    shallow: oklchToRgb("oklch(32% 0.088 55)"),
    deep: oklchToRgb("oklch(18% 0.07 48)"),
    caustic: [1.0, 0.84, 0.66],
    strength: 0.54,
  },
  yellow: {
    shallow: oklchToRgb("oklch(34% 0.085 90)"),
    deep: oklchToRgb("oklch(20% 0.07 84)"),
    caustic: [1.0, 0.93, 0.68],
    strength: 0.52,
  },
  lime: {
    shallow: oklchToRgb("oklch(32% 0.082 128)"),
    deep: oklchToRgb("oklch(18% 0.068 128)"),
    caustic: [0.82, 0.98, 0.68],
    strength: 0.54,
  },
  green: {
    shallow: oklchToRgb("oklch(30% 0.08 156)"),
    deep: oklchToRgb("oklch(17% 0.068 160)"),
    caustic: [0.7, 0.98, 0.84],
    strength: 0.54,
  },
};

const SIM_RES = 256;
const CPU_RES = 128;
const STEP_DT = 1 / 60;
const PERTURBANCE = 0.035;

const SIM_VERT_SHADER = `
attribute vec2 p;
varying vec2 vCoord;
void main() {
  vCoord = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const DROP_FRAG_SHADER = `
precision highp float;
const float PI = 3.141592653589793;
uniform sampler2D uTex;
uniform vec2 uCenter;
uniform float uRadius;
uniform float uStrength;
varying vec2 vCoord;
void main() {
  vec4 info = texture2D(uTex, vCoord);
  float drop = max(0.0, 1.0 - length(uCenter * 0.5 + 0.5 - vCoord) / uRadius);
  drop = 0.5 - cos(drop * PI) * 0.5;
  info.r += drop * uStrength;
  gl_FragColor = info;
}
`;

const UPDATE_FRAG_SHADER = `
precision highp float;
uniform sampler2D uTex;
uniform vec2 uDelta;
varying vec2 vCoord;
void main() {
  vec4 info = texture2D(uTex, vCoord);
  vec2 dx = vec2(uDelta.x, 0.0);
  vec2 dy = vec2(0.0, uDelta.y);
  float average = (
    texture2D(uTex, vCoord - dx).r +
    texture2D(uTex, vCoord - dy).r +
    texture2D(uTex, vCoord + dx).r +
    texture2D(uTex, vCoord + dy).r
  ) * 0.25;
  info.g += (average - info.r) * 2.0;
  info.g *= 0.995;
  info.r += info.g;
  gl_FragColor = info;
}
`;

const VERT_SHADER =
  "attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }";

const FRAG_SHADER = `
precision highp float;
uniform vec2 uRes;
uniform float uDpr;
uniform float uTime;
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform vec3 uCaustic;
uniform float uStrength;
uniform sampler2D uRipples;
uniform vec2 uRipDelta;
uniform float uPerturbance;
uniform float uRipEncoded;

float hash(vec2 p){
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p){
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.02;
    a *= 0.5;
  }
  return v;
}

vec2 fluidWarp(vec2 p, float t){
  return vec2(
    fbm(p * 0.65 + vec2(t * 0.07, -t * 0.04)),
    fbm(p * 0.65 + vec2(4.7 - t * 0.05, t * 0.06))
  ) - 0.5;
}

float filamentWeb(vec2 p, float t){
  vec2 q = p * 2.05 - 110.0;
  vec2 i = q;
  float c = 1.0;
  float inten = 0.0052;
  for (int n = 0; n < 4; n++) {
    float tt = t * (1.0 - 3.2 / float(n + 1));
    i = q + vec2(
      cos(tt - i.x) + sin(tt + i.y),
      sin(tt - i.y) + cos(tt + i.x)
    );
    c += 1.0 / length(vec2(
      q.x / (sin(i.x + tt) / inten),
      q.y / (cos(i.y + tt) / inten)
    ));
  }
  c /= 4.0;
  c = 1.15 - pow(c, 1.35);
  return pow(max(0.0, c), 7.5);
}

float waterCaustic(vec2 p, float t){
  vec2 w = fluidWarp(p, t);
  vec2 warped = p + w * 0.72;
  float c1 = filamentWeb(warped, t * 0.44 + 17.0);
  float c2 = filamentWeb(warped * 1.45 + vec2(3.1, -2.4), -t * 0.34 + 9.0);
  float mask = 0.55 + 0.55 * smoothstep(0.22, 0.82, fbm(warped * 1.1 + vec2(t * 0.04, 0.0)));
  return min((c1 * 1.15 + c2 * 0.48) * mask, 1.45);
}

float readHeight(vec2 uv) {
  float raw = texture2D(uRipples, clamp(uv, 0.0, 1.0)).r;
  return mix(raw, raw * 2.0 - 1.0, uRipEncoded);
}

void main(){
  vec2 px = gl_FragCoord.xy / uDpr;
  vec2 size = uRes / uDpr;
  float longestSide = max(1.0, max(size.x, size.y));
  vec2 containerRatio = size / longestSide;
  vec2 ndc = (gl_FragCoord.xy / max(vec2(1.0), uRes)) * 2.0 - 1.0;
  vec2 ripplesCoord = ndc * containerRatio * 0.5 + 0.5;
  float t = uTime;

  float h = readHeight(ripplesCoord);
  float hX = readHeight(ripplesCoord + vec2(uRipDelta.x, 0.0));
  float hY = readHeight(ripplesCoord + vec2(0.0, uRipDelta.y));

  vec3 dx = vec3(uRipDelta.x, hX - h, 0.0);
  vec3 dy = vec3(0.0, hY - h, uRipDelta.y);
  vec3 nCross = cross(dy, dx);
  float nLen = length(nCross);
  vec2 offset = nLen > 0.0000001 ? -(nCross / nLen).xz : vec2(0.0);
  float specular = pow(max(0.0, dot(offset, normalize(vec2(-0.6, 1.0)))), 4.0);

  vec2 refractedPx = px + offset * (uPerturbance * longestSide);
  vec2 uvRefracted = refractedPx / max(1.0, min(size.x, size.y));
  vec2 flow = refractedPx / 156.0;
  vec2 disp = vec2(0.022, 0.014);
  vec3 c = vec3(
    waterCaustic(flow + disp, t),
    waterCaustic(flow, t),
    waterCaustic(flow - disp, t)
  );

  // Correntes liquidas suaves de profundidade sem azulejos
  float current = fbm(uvRefracted * 2.2 + fluidWarp(uvRefracted * 1.6, t) * 0.9 + vec2(t * 0.03, -t * 0.02));
  vec3 waterBody = mix(uDeep, uShallow, smoothstep(0.22, 0.82, current));

  // Feixe suave de luz diagonal vindo de cima
  float sunAngle = 0.78 + 0.34 * smoothstep(0.0, 1.0, (px.x / max(1.0, size.x)) * 0.45 + (px.y / max(1.0, size.y)) * 0.75);
  float radialGlow = 1.0 - smoothstep(0.0, 1.0, length((px / max(vec2(1.0), size)) - vec2(0.5, 0.48)) * 0.72);

  vec3 col = waterBody * (0.94 + 0.08 * radialGlow);
  col *= 1.0 - clamp(-h * 0.45, 0.0, 0.14);
  col += uCaustic * c * uStrength * sunAngle;
  col += mix(vec3(1.0), uCaustic, 0.35) * specular * 0.72;

  gl_FragColor = vec4(min(col, vec3(1.0)), 1.0);
}
`;

function lerp(a: number, b: number, k: number): number {
  return a + (b - a) * k;
}

function lerpRgb(curr: Rgb, target: Rgb, k: number): Rgb {
  return [
    lerp(curr[0], target[0], k),
    lerp(curr[1], target[1], k),
    lerp(curr[2], target[2], k),
  ];
}

function linkProgram(
  gl: WebGLRenderingContext,
  vertSrc: string,
  fragSrc: string
): { prog: WebGLProgram; vs: WebGLShader; fs: WebGLShader } | null {
  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  };

  const vs = compile(gl.VERTEX_SHADER, vertSrc);
  const fs = compile(gl.FRAGMENT_SHADER, fragSrc);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }

  const prog = gl.createProgram();
  if (!prog) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }

  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }

  return { prog, vs, fs };
}

export function WaterRefractBackground({
  stagePaletteKey,
  theme,
  paused,
  rippleOnClick,
  rippleOnHover,
}: WaterRefractBackgroundProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isReady, setIsReady] = useState(false);

  const propsRef = useRef({
    stagePaletteKey,
    theme,
    paused,
    rippleOnClick,
    rippleOnHover,
  });
  propsRef.current = {
    stagePaletteKey,
    theme,
    paused,
    rippleOnClick,
    rippleOnHover,
  };

  const currentPaletteRef = useRef<FluidPalette>({
    shallow: [...LIGHT_FLUID_PALETTES[stagePaletteKey].shallow] as Rgb,
    deep: [...LIGHT_FLUID_PALETTES[stagePaletteKey].deep] as Rgb,
    caustic: [...LIGHT_FLUID_PALETTES[stagePaletteKey].caustic] as Rgb,
    strength: LIGHT_FLUID_PALETTES[stagePaletteKey].strength,
  });

  const redrawRef = useRef<((snapPalette?: boolean) => void) | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext("webgl", {
      premultipliedAlpha: true,
      antialias: false,
      alpha: true,
    });
    if (!gl) return;

    const mainBundle = linkProgram(gl, VERT_SHADER, FRAG_SHADER);
    if (!mainBundle) return;
    const dropBundle = linkProgram(gl, SIM_VERT_SHADER, DROP_FRAG_SHADER);
    const updateBundle = linkProgram(gl, SIM_VERT_SHADER, UPDATE_FRAG_SHADER);

    const buf = gl.createBuffer();
    if (!buf) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );

    const bindQuadAttrib = (prog: WebGLProgram) => {
      const loc = gl.getAttribLocation(prog, "p");
      if (loc >= 0) {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      }
    };

    const uniforms = {
      uRes: gl.getUniformLocation(mainBundle.prog, "uRes"),
      uDpr: gl.getUniformLocation(mainBundle.prog, "uDpr"),
      uTime: gl.getUniformLocation(mainBundle.prog, "uTime"),
      uShallow: gl.getUniformLocation(mainBundle.prog, "uShallow"),
      uDeep: gl.getUniformLocation(mainBundle.prog, "uDeep"),
      uCaustic: gl.getUniformLocation(mainBundle.prog, "uCaustic"),
      uStrength: gl.getUniformLocation(mainBundle.prog, "uStrength"),
      uRipples: gl.getUniformLocation(mainBundle.prog, "uRipples"),
      uRipDelta: gl.getUniformLocation(mainBundle.prog, "uRipDelta"),
      uPerturbance: gl.getUniformLocation(mainBundle.prog, "uPerturbance"),
      uRipEncoded: gl.getUniformLocation(mainBundle.prog, "uRipEncoded"),
    };

    const dropUniforms = dropBundle
      ? {
          uTex: gl.getUniformLocation(dropBundle.prog, "uTex"),
          uCenter: gl.getUniformLocation(dropBundle.prog, "uCenter"),
          uRadius: gl.getUniformLocation(dropBundle.prog, "uRadius"),
          uStrength: gl.getUniformLocation(dropBundle.prog, "uStrength"),
        }
      : null;

    const updateUniforms = updateBundle
      ? {
          uTex: gl.getUniformLocation(updateBundle.prog, "uTex"),
          uDelta: gl.getUniformLocation(updateBundle.prog, "uDelta"),
        }
      : null;

    const pingTextures: (WebGLTexture | null)[] = [null, null];
    const pingFbos: (WebGLFramebuffer | null)[] = [null, null];
    let useGpuSim = false;
    let simReadIdx = 0;

    const createSimTarget = (texType: number, linearFilter: boolean) => {
      const filter = linearFilter ? gl.LINEAR : gl.NEAREST;
      for (let i = 0; i < 2; i++) {
        const tex = gl.createTexture();
        const fbo = gl.createFramebuffer();
        if (!tex || !fbo) {
          if (tex) gl.deleteTexture(tex);
          if (fbo) gl.deleteFramebuffer(fbo);
          return false;
        }
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          SIM_RES,
          SIM_RES,
          0,
          gl.RGBA,
          texType,
          null
        );

        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(
          gl.FRAMEBUFFER,
          gl.COLOR_ATTACHMENT0,
          gl.TEXTURE_2D,
          tex,
          0
        );

        if (
          gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE
        ) {
          gl.deleteTexture(tex);
          gl.deleteFramebuffer(fbo);
          for (let j = 0; j < i; j++) {
            if (pingTextures[j]) gl.deleteTexture(pingTextures[j]);
            if (pingFbos[j]) gl.deleteFramebuffer(pingFbos[j]);
            pingTextures[j] = null;
            pingFbos[j] = null;
          }
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          return false;
        }

        pingTextures[i] = tex;
        pingFbos[i] = fbo;
      }

      for (let i = 0; i < 2; i++) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, pingFbos[i]);
        gl.viewport(0, 0, SIM_RES, SIM_RES);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return true;
    };

    if (dropBundle && updateBundle) {
      const floatExt = gl.getExtension("OES_texture_float");
      if (floatExt) {
        const floatLinear = Boolean(gl.getExtension("OES_texture_float_linear"));
        useGpuSim = createSimTarget(gl.FLOAT, floatLinear);
      }
      if (!useGpuSim) {
        const halfExt = gl.getExtension("OES_texture_half_float");
        if (halfExt) {
          const halfLinear = Boolean(
            gl.getExtension("OES_texture_half_float_linear")
          );
          useGpuSim = createSimTarget(halfExt.HALF_FLOAT_OES, halfLinear);
        }
      }
    }

    // Fallback CPU 128x128 caso FBO float/half-float nao seja renderizavel
    let cpuTex: WebGLTexture | null = null;
    let cpuH: Float32Array | null = null;
    let cpuV: Float32Array | null = null;
    let cpuPixels: Uint8Array | null = null;

    if (!useGpuSim) {
      cpuH = new Float32Array(CPU_RES * CPU_RES);
      cpuV = new Float32Array(CPU_RES * CPU_RES);
      cpuPixels = new Uint8Array(CPU_RES * CPU_RES * 4);
      for (let i = 0; i < CPU_RES * CPU_RES; i++) {
        const o = i * 4;
        cpuPixels[o] = 128;
        cpuPixels[o + 1] = 128;
        cpuPixels[o + 2] = 0;
        cpuPixels[o + 3] = 255;
      }
      cpuTex = gl.createTexture();
      if (cpuTex) {
        gl.bindTexture(gl.TEXTURE_2D, cpuTex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          CPU_RES,
          CPU_RES,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          cpuPixels
        );
      }
    }

    const activeDelta = useGpuSim ? 1 / SIM_RES : 1 / CPU_RES;

    const dropSim = (
      centerX: number,
      centerY: number,
      radiusNorm: number,
      strength: number
    ) => {
      if (radiusNorm <= 0) return;

      if (useGpuSim && dropBundle && dropUniforms) {
        const writeIdx = 1 - simReadIdx;
        gl.bindFramebuffer(gl.FRAMEBUFFER, pingFbos[writeIdx]);
        gl.viewport(0, 0, SIM_RES, SIM_RES);
        gl.useProgram(dropBundle.prog);
        bindQuadAttrib(dropBundle.prog);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, pingTextures[simReadIdx]);
        gl.uniform1i(dropUniforms.uTex, 0);
        gl.uniform2f(dropUniforms.uCenter, centerX, centerY);
        gl.uniform1f(dropUniforms.uRadius, radiusNorm);
        gl.uniform1f(dropUniforms.uStrength, strength);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        simReadIdx = writeIdx;
        return;
      }

      if (cpuH) {
        const cx = centerX * 0.5 + 0.5;
        const cy = centerY * 0.5 + 0.5;
        const minX = Math.max(0, Math.floor((cx - radiusNorm) * CPU_RES));
        const maxX = Math.min(CPU_RES - 1, Math.ceil((cx + radiusNorm) * CPU_RES));
        const minY = Math.max(0, Math.floor((cy - radiusNorm) * CPU_RES));
        const maxY = Math.min(CPU_RES - 1, Math.ceil((cy + radiusNorm) * CPU_RES));

        for (let py = minY; py <= maxY; py++) {
          const v = (py + 0.5) / CPU_RES;
          for (let px = minX; px <= maxX; px++) {
            const u = (px + 0.5) / CPU_RES;
            const dist = Math.hypot(cx - u, cy - v);
            const drop = Math.max(0, 1 - dist / radiusNorm);
            if (drop > 0) {
              const bell = 0.5 - Math.cos(drop * Math.PI) * 0.5;
              cpuH[py * CPU_RES + px] += bell * strength;
            }
          }
        }
      }
    };

    const stepSim = () => {
      if (useGpuSim && updateBundle && updateUniforms) {
        const writeIdx = 1 - simReadIdx;
        gl.bindFramebuffer(gl.FRAMEBUFFER, pingFbos[writeIdx]);
        gl.viewport(0, 0, SIM_RES, SIM_RES);
        gl.useProgram(updateBundle.prog);
        bindQuadAttrib(updateBundle.prog);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, pingTextures[simReadIdx]);
        gl.uniform1i(updateUniforms.uTex, 0);
        gl.uniform2f(updateUniforms.uDelta, 1 / SIM_RES, 1 / SIM_RES);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        simReadIdx = writeIdx;
        return;
      }

      if (cpuH && cpuV && cpuPixels && cpuTex) {
        for (let y = 0; y < CPU_RES; y++) {
          const yUp = y > 0 ? y - 1 : 0;
          const yDn = y < CPU_RES - 1 ? y + 1 : CPU_RES - 1;
          for (let x = 0; x < CPU_RES; x++) {
            const xLt = x > 0 ? x - 1 : 0;
            const xRt = x < CPU_RES - 1 ? x + 1 : CPU_RES - 1;
            const idx = y * CPU_RES + x;
            const avg =
              (cpuH[y * CPU_RES + xLt] +
                cpuH[yUp * CPU_RES + x] +
                cpuH[y * CPU_RES + xRt] +
                cpuH[yDn * CPU_RES + x]) *
              0.25;
            cpuV[idx] = (cpuV[idx] + (avg - cpuH[idx]) * 2.0) * 0.995;
          }
        }
        for (let i = 0; i < CPU_RES * CPU_RES; i++) {
          cpuH[i] += cpuV[i];
          const encoded = Math.max(
            0,
            Math.min(255, Math.round((cpuH[i] * 0.5 + 0.5) * 255))
          );
          cpuPixels[i * 4] = encoded;
        }
        gl.bindTexture(gl.TEXTURE_2D, cpuTex);
        gl.texSubImage2D(
          gl.TEXTURE_2D,
          0,
          0,
          0,
          CPU_RES,
          CPU_RES,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          cpuPixels
        );
      }
    };

    let dpr = 1;
    let width = 0;
    let height = 0;
    let drawn = false;

    const reduce =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const nextDpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const nextW = Math.max(1, Math.round(rect.width * nextDpr));
      const nextH = Math.max(1, Math.round(rect.height * nextDpr));
      if (nextW !== width || nextH !== height || nextDpr !== dpr) {
        canvas.width = nextW;
        canvas.height = nextH;
        width = nextW;
        height = nextH;
        dpr = nextDpr;
      }
    };

    const getTargetPalette = () => {
      const { stagePaletteKey: k, theme: m } = propsRef.current;
      return m === "dark" ? DARK_FLUID_PALETTES[k] : LIGHT_FLUID_PALETTES[k];
    };

    const draw = (timeSec: number, dt: number, snapPalette = false) => {
      if (width === 0 || height === 0) return;

      const target = getTargetPalette();
      const curr = currentPaletteRef.current;
      if (snapPalette) {
        curr.shallow = [...target.shallow];
        curr.deep = [...target.deep];
        curr.caustic = [...target.caustic];
        curr.strength = target.strength;
      } else {
        const k = Math.min(1, Math.max(0.08, dt * 5.0));
        curr.shallow = lerpRgb(curr.shallow, target.shallow, k);
        curr.deep = lerpRgb(curr.deep, target.deep, k);
        curr.caustic = lerpRgb(curr.caustic, target.caustic, k);
        curr.strength = lerp(curr.strength, target.strength, k);
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
      gl.useProgram(mainBundle.prog);
      bindQuadAttrib(mainBundle.prog);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(
        gl.TEXTURE_2D,
        useGpuSim ? pingTextures[simReadIdx] : cpuTex
      );
      gl.uniform1i(uniforms.uRipples, 0);
      gl.uniform2f(uniforms.uRipDelta, activeDelta, activeDelta);
      gl.uniform1f(uniforms.uPerturbance, PERTURBANCE);
      gl.uniform1f(uniforms.uRipEncoded, useGpuSim ? 0.0 : 1.0);

      gl.uniform2f(uniforms.uRes, width, height);
      gl.uniform1f(uniforms.uDpr, dpr);
      gl.uniform1f(uniforms.uTime, timeSec);
      gl.uniform3fv(uniforms.uShallow, curr.shallow);
      gl.uniform3fv(uniforms.uDeep, curr.deep);
      gl.uniform3fv(uniforms.uCaustic, curr.caustic);
      gl.uniform1f(uniforms.uStrength, curr.strength);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (!drawn) {
        drawn = true;
        setIsReady(true);
      }
    };

    const start = performance.now();
    let rafId = 0;
    let lastNow = start;
    let frozenTime = 12;
    let simAccum = 0;

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
      simAccum += dt;
      let steps = 0;
      while (simAccum >= STEP_DT && steps < 2) {
        stepSim();
        simAccum -= STEP_DT;
        steps++;
      }
      if (steps === 2 && simAccum > STEP_DT) {
        simAccum = 0;
      }

      const t = 12 + ((now - start) / 1000) * 0.45;
      frozenTime = t;
      draw(t, dt, false);
      if (!reduce && !propsRef.current.paused && !document.hidden) {
        rafId = requestAnimationFrame(frame);
      } else {
        rafId = 0;
      }
    };

    redrawRef.current = (snap = false) => {
      resize();
      if (reduce || propsRef.current.paused) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        draw(reduce ? 12 : frozenTime, 0.016, snap);
      } else if (!rafId && !document.hidden) {
        lastNow = performance.now();
        simAccum = 0;
        rafId = requestAnimationFrame(frame);
      }
    };

    resize();
    draw(12, 0.016, true);
    if (!reduce && !propsRef.current.paused && !document.hidden) {
      rafId = requestAnimationFrame(frame);
    }

    const dropAtClient = (
      clientX: number,
      clientY: number,
      radiusPx: number,
      strength: number
    ) => {
      if (reduce || propsRef.current.paused) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const x = clientX - rect.left;
      const y = rect.bottom - clientY;
      if (x < 0 || y < 0 || x > rect.width || y > rect.height) return;

      const longestSide = Math.max(rect.width, rect.height);
      const centerX = (2 * x - rect.width) / longestSide;
      const centerY = (2 * y - rect.height) / longestSide;
      const radiusNorm = radiusPx / longestSide;
      dropSim(centerX, centerY, radiusNorm, strength);
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (!propsRef.current.rippleOnClick) return;
      dropAtClient(e.clientX, e.clientY, 30, 0.14);
    };

    let lastHoverTs = 0;
    let lastHoverX = -999;
    let lastHoverY = -999;
    const handlePointerMove = (e: PointerEvent) => {
      if (!propsRef.current.rippleOnHover) return;
      const now = performance.now();
      const dx = e.clientX - lastHoverX;
      const dy = e.clientY - lastHoverY;
      if (now - lastHoverTs < 14 && dx * dx + dy * dy < 9) return;
      lastHoverTs = now;
      lastHoverX = e.clientX;
      lastHoverY = e.clientY;
      dropAtClient(e.clientX, e.clientY, 20, 0.014);
    };

    const handleVisibilityChange = () => {
      if (reduce || propsRef.current.paused) return;
      if (document.hidden) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!rafId) {
        lastNow = performance.now();
        simAccum = 0;
        rafId = requestAnimationFrame(frame);
      }
    };

    let resizeTimer = 0;
    const handleResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resize();
        if (reduce || propsRef.current.paused) {
          draw(reduce ? 12 : frozenTime, 0.016, true);
        }
      }, 80);
    };

    window.addEventListener("pointerdown", handlePointerDown, { passive: true });
    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("resize", handleResize);

    return () => {
      redrawRef.current = null;
      if (rafId) cancelAnimationFrame(rafId);
      window.clearTimeout(resizeTimer);
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("resize", handleResize);

      for (let i = 0; i < 2; i++) {
        if (pingTextures[i]) gl.deleteTexture(pingTextures[i]);
        if (pingFbos[i]) gl.deleteFramebuffer(pingFbos[i]);
      }
      if (cpuTex) gl.deleteTexture(cpuTex);
      gl.deleteBuffer(buf);

      const cleanupBundle = (
        bundle: { prog: WebGLProgram; vs: WebGLShader; fs: WebGLShader } | null
      ) => {
        if (!bundle) return;
        gl.deleteProgram(bundle.prog);
        gl.deleteShader(bundle.vs);
        gl.deleteShader(bundle.fs);
      };
      cleanupBundle(mainBundle);
      cleanupBundle(dropBundle);
      cleanupBundle(updateBundle);
    };
  }, []);

  useEffect(() => {
    redrawRef.current?.(paused);
  }, [stagePaletteKey, theme, paused]);

  const fallbackStyle =
    theme === "dark"
      ? {
          background:
            "radial-gradient(circle at 60% 25%, oklch(31% 0.068 218), oklch(17% 0.065 232))",
        }
      : {
          background:
            "radial-gradient(circle at 60% 25%, oklch(89% 0.055 212), oklch(75% 0.085 224))",
        };

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 -z-10 overflow-hidden pointer-events-none"
      style={fallbackStyle}
    >
      <canvas
        ref={canvasRef}
        id="refract-water-canvas"
        className={cn(
          "block h-full w-full transition-opacity duration-700 ease-out",
          isReady ? "opacity-100" : "opacity-0"
        )}
      />
    </div>
  );
}
