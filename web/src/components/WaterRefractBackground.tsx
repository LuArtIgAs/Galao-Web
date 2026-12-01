import { useEffect, useRef, useState } from "react";
import type { StagePaletteKey, ThemeMode } from "@/lib/mqttTypes";
import { cn } from "@/lib/utils";

interface WaterRefractBackgroundProps {
  stagePaletteKey: StagePaletteKey;
  theme: ThemeMode;
  paused: boolean;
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
uniform vec3 uRip[8];
uniform float uClock;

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

void main(){
  vec2 px = gl_FragCoord.xy / uDpr;
  vec2 size = uRes / uDpr;
  vec2 uv = px / max(1.0, min(size.x, size.y));
  float t = uTime;

  vec2 bend = vec2(0.0);
  float glint = 0.0;
  for (int i = 0; i < 8; i++) {
    vec3 r = uRip[i];
    float age = uClock - r.z;
    if (r.z > 0.0 && age < 3.4) {
      vec2 dv = px - r.xy;
      float d = length(dv) + 0.001;
      float front = d - age * 235.0;
      float envelope = exp(-(front * front) / 9600.0) * exp(-age * 1.05) * exp(-d / 640.0);
      float ring = sin(front * 0.085) * envelope;
      bend += (dv / d) * ring;
      glint += max(0.0, ring);
    }
  }

  vec2 flow = (px + bend * 38.0) / 156.0;
  vec2 disp = vec2(0.022, 0.014);
  vec3 c = vec3(
    waterCaustic(flow + disp, t),
    waterCaustic(flow, t),
    waterCaustic(flow - disp, t)
  );

  // Correntes liquidas suaves de profundidade sem azulejos
  float current = fbm(uv * 2.2 + fluidWarp(uv * 1.6, t) * 0.9 + vec2(t * 0.03, -t * 0.02));
  vec3 waterBody = mix(uDeep, uShallow, smoothstep(0.22, 0.82, current));

  // Feixe suave de luz diagonal vindo de cima
  float sunAngle = 0.78 + 0.34 * smoothstep(0.0, 1.0, (px.x / max(1.0, size.x)) * 0.45 + (px.y / max(1.0, size.y)) * 0.75);
  float radialGlow = 1.0 - smoothstep(0.0, 1.0, length((px / max(vec2(1.0), size)) - vec2(0.5, 0.48)) * 0.72);

  vec3 col = waterBody * (0.94 + 0.08 * radialGlow + glint * 0.14);
  col += uCaustic * c * uStrength * sunAngle;
  col += uCaustic * (glint * 0.16);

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

export function WaterRefractBackground({
  stagePaletteKey,
  theme,
  paused,
}: WaterRefractBackgroundProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isReady, setIsReady] = useState(false);

  const propsRef = useRef({ stagePaletteKey, theme, paused });
  propsRef.current = { stagePaletteKey, theme, paused };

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

    const compileShader = (type: number, source: string) => {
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

    const vs = compileShader(gl.VERTEX_SHADER, VERT_SHADER);
    const fs = compileShader(gl.FRAGMENT_SHADER, FRAG_SHADER);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return;
    }

    const prog = gl.createProgram();
    if (!prog) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return;
    }

    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return;
    }

    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW
    );

    const posLoc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const uniforms = {
      uRes: gl.getUniformLocation(prog, "uRes"),
      uDpr: gl.getUniformLocation(prog, "uDpr"),
      uTime: gl.getUniformLocation(prog, "uTime"),
      uShallow: gl.getUniformLocation(prog, "uShallow"),
      uDeep: gl.getUniformLocation(prog, "uDeep"),
      uCaustic: gl.getUniformLocation(prog, "uCaustic"),
      uStrength: gl.getUniformLocation(prog, "uStrength"),
      uRip: gl.getUniformLocation(prog, "uRip"),
      uClock: gl.getUniformLocation(prog, "uClock"),
    };

    const rip = new Float32Array(24);
    let ripN = 0;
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
        gl.viewport(0, 0, width, height);
      }
    };

    const getTargetPalette = () => {
      const { stagePaletteKey: k, theme: m } = propsRef.current;
      return m === "dark" ? DARK_FLUID_PALETTES[k] : LIGHT_FLUID_PALETTES[k];
    };

    const draw = (timeSec: number, dt: number, snapPalette = false) => {
      if (!gl || width === 0 || height === 0) return;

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

      gl.uniform2f(uniforms.uRes, width, height);
      gl.uniform1f(uniforms.uDpr, dpr);
      gl.uniform1f(uniforms.uTime, timeSec);
      gl.uniform3fv(uniforms.uShallow, curr.shallow);
      gl.uniform3fv(uniforms.uDeep, curr.deep);
      gl.uniform3fv(uniforms.uCaustic, curr.caustic);
      gl.uniform1f(uniforms.uStrength, curr.strength);
      gl.uniform1f(uniforms.uClock, performance.now() / 1000);
      gl.uniform3fv(uniforms.uRip, rip);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (!drawn) {
        drawn = true;
        setIsReady(true);
      }
    };

    const start = performance.now();
    let rafId = 0;
    let lastNow = start;
    let frozenTime = 12;

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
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
        rafId = requestAnimationFrame(frame);
      }
    };

    resize();
    draw(12, 0.016, true);
    if (!reduce && !propsRef.current.paused && !document.hidden) {
      rafId = requestAnimationFrame(frame);
    }

    const dropRipple = (e: PointerEvent) => {
      if (reduce || propsRef.current.paused) return;
      const now = performance.now();
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = rect.bottom - e.clientY;
      if (x < 0 || y < 0 || x > rect.width || y > rect.height) return;
      const idx = (ripN++ % 8) * 3;
      rip[idx] = x;
      rip[idx + 1] = y;
      rip[idx + 2] = now / 1000;
    };

    const handlePointerDown = (e: PointerEvent) => dropRipple(e);

    const handleVisibilityChange = () => {
      if (reduce || propsRef.current.paused) return;
      if (document.hidden) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (!rafId) {
        lastNow = performance.now();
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
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("resize", handleResize);

    return () => {
      redrawRef.current = null;
      if (rafId) cancelAnimationFrame(rafId);
      window.clearTimeout(resizeTimer);
      window.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("resize", handleResize);
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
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
