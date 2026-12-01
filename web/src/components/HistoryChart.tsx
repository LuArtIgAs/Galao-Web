import { useEffect, useRef } from "react";
import type { HistorySample, ThemeMode } from "@/lib/mqttTypes";

interface HistoryChartProps {
  samples: HistorySample[];
  alertThreshold: 0 | 5;
  theme: ThemeMode;
}

function readVar(name: string, fallback: string): string {
  const val = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return val || fallback;
}

export function HistoryChart({
  samples,
  alertThreshold,
  theme,
}: HistoryChartProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    function draw() {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(280, Math.floor(rect.width));
      const height = 228;

      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }

      const colRule = readVar("--chart-rule", "rgba(148,163,184,0.35)");
      const colMuted = readVar("--chart-muted", "#64748b");
      const colAccent = readVar("--chart-accent", "#0284c7");
      const colWaterTop = readVar("--chart-water-top", "rgba(56,189,248,0.38)");
      const colWaterBottom = readVar(
        "--chart-water-bottom",
        "rgba(56,189,248,0.02)"
      );
      const colBad = readVar("--chart-bad", "#dc2626");
      const colWarn = readVar("--chart-warn", "#d97706");
      const colCrit = readVar("--chart-crit", "#ef4444");
      const colPaper = readVar("--chart-paper", "#ffffff");
      const fontBody = readVar("--font-sans", "sans-serif");

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const pad = { top: 14, right: 14, bottom: 28, left: 42 };
      const plotW = width - pad.left - pad.right;
      const plotH = height - pad.top - pad.bottom;

      const yForLiters = (liters: number) =>
        pad.top + plotH - (liters / 20) * plotH;

      ctx.font = `500 12px ${fontBody}`;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";

      [0, 5, 10, 15, 20].forEach((liters) => {
        const y = yForLiters(liters);
        ctx.strokeStyle = colRule;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(pad.left + plotW, y);
        ctx.stroke();

        ctx.fillStyle = colMuted;
        ctx.fillText(`${liters} L`, pad.left - 8, y);
      });

      const alertY = yForLiters(alertThreshold);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = colBad;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(pad.left, alertY);
      ctx.lineTo(pad.left + plotW, alertY);
      ctx.stroke();
      ctx.restore();

      if (samples.length === 0) {
        ctx.font = `500 13px ${fontBody}`;
        ctx.fillStyle = colMuted;
        ctx.textAlign = "center";
        ctx.fillText(
          "Aguardando leituras via MQTT…",
          pad.left + plotW / 2,
          pad.top + plotH * 0.375
        );
        ctx.restore();
        return;
      }

      const stepX = samples.length > 1 ? plotW / (samples.length - 1) : 0;
      const xForIndex = (idx: number) =>
        samples.length === 1 ? pad.left + plotW : pad.left + idx * stepX;

      const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
      grad.addColorStop(0, colWaterTop);
      grad.addColorStop(1, colWaterBottom);

      ctx.beginPath();
      ctx.moveTo(xForIndex(0), yForLiters(0));
      ctx.lineTo(xForIndex(0), yForLiters(samples[0].volumeLiters));
      for (let i = 1; i < samples.length; i++) {
        const prevY = yForLiters(samples[i - 1].volumeLiters);
        const currX = xForIndex(i);
        const currY = yForLiters(samples[i].volumeLiters);
        ctx.lineTo(currX, prevY);
        ctx.lineTo(currX, currY);
      }
      ctx.lineTo(xForIndex(samples.length - 1), yForLiters(0));
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(xForIndex(0), yForLiters(samples[0].volumeLiters));
      for (let i = 1; i < samples.length; i++) {
        const prevY = yForLiters(samples[i - 1].volumeLiters);
        const currX = xForIndex(i);
        const currY = yForLiters(samples[i].volumeLiters);
        ctx.lineTo(currX, prevY);
        ctx.lineTo(currX, currY);
      }
      ctx.strokeStyle = colAccent;
      ctx.lineWidth = 2.25;
      ctx.stroke();

      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        if (s.severity === "critical" || s.wasCorrected) {
          const cx = xForIndex(i);
          const cy = yForLiters(s.volumeLiters);
          ctx.beginPath();
          ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = s.severity === "critical" ? colCrit : colWarn;
          ctx.fill();
          ctx.strokeStyle = colPaper;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }

      // Marcador da leitura mais recente
      const last = samples[samples.length - 1];
      const lx = xForIndex(samples.length - 1);
      const ly = yForLiters(last.volumeLiters);
      ctx.beginPath();
      ctx.arc(lx, ly, 4, 0, Math.PI * 2);
      ctx.fillStyle = colAccent;
      ctx.fill();
      ctx.strokeStyle = colPaper;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.font = `500 12px ${fontBody}`;
      ctx.fillStyle = colMuted;
      ctx.textAlign = "left";
      ctx.fillText(
        `Amostras recentes (${samples.length}/60)`,
        pad.left,
        height - 9
      );

      ctx.restore();
    }

    draw();
    window.addEventListener("resize", draw);
    return () => window.removeEventListener("resize", draw);
  }, [samples, alertThreshold, theme]);

  return (
    <div className="w-full rounded-xl border border-white/35 bg-white/40 p-2.5 dark:border-white/10 dark:bg-black/25">
      <canvas
        ref={canvasRef}
        id="history-chart"
        aria-label="Gráfico histórico do volume de água em litros"
        className="block h-[228px] w-full"
      />
    </div>
  );
}
