import { AlertTriangle, VolumeX } from "lucide-react";
import { AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { GlassAlert } from "@/components/ui/glasscn/glass-alert";
import { GlassBadge } from "@/components/ui/glasscn/glass-badge";
import { GlassButton } from "@/components/ui/glasscn/glass-button";
import { LiquidGlass } from "@/components/ui/glasscn/liquid-glass";
import type {
  FaultType,
  NormalizedTelemetry,
  StagePaletteKey,
} from "@/lib/mqttTypes";
import { cn } from "@/lib/utils";

interface GallonHeroProps {
  telemetry: NormalizedTelemetry | null;
  stagePaletteKey: StagePaletteKey;
  alertThreshold: 0 | 5;
  alertAckForLevel: number | null;
  onAcknowledgeLowAlert: () => void;
  scrollProgress: number;
  reducedMotion: boolean;
}

const SENSOR_MARKERS = [
  { idx: 3, litersLabel: "20 L", topPct: 17.7 },
  { idx: 2, litersLabel: "15 L", topPct: 33.7 },
  { idx: 1, litersLabel: "10 L", topPct: 49.7 },
  { idx: 0, litersLabel: "5 L", topPct: 65.7 },
] as const;

function getMarkerState(
  fault: FaultType | undefined,
  active: number | undefined
): "active" | "corrected" | "rejected" | "dry" {
  if (fault === "false_negative") return "corrected";
  if (fault === "false_positive") return "rejected";
  if (active) return "active";
  return "dry";
}

export function GallonHero({
  telemetry,
  stagePaletteKey,
  alertThreshold,
  alertAckForLevel,
  onAcknowledgeLowAlert,
  scrollProgress,
  reducedMotion,
}: GallonHeroProps) {
  const liters = telemetry ? telemetry.volume_liters : null;
  const percentText = telemetry ? `${telemetry.percent}%` : "--%";
  const levelText = telemetry
    ? telemetry.level_label
    : "Aguardando telemetria…";

  const waterY = telemetry ? 286 - (telemetry.volume_liters / 20) * 224 : 286;
  const isLow = telemetry !== null && telemetry.volume_liters <= alertThreshold;
  const showLowBanner =
    isLow && telemetry !== null && alertAckForLevel !== telemetry.volume_liters;

  const showEccBanner =
    telemetry !== null &&
    (telemetry.ecc.was_corrected || !telemetry.ecc.sequence_valid);

  const heroT = Math.min(1, Math.max(0, scrollProgress / 0.55));
  const heroEase = 1 - Math.pow(1 - heroT, 3);
  const heroOpacity = Math.max(0, 1 - heroEase);
  const heroScale = reducedMotion ? 1 : 1 - heroT * 0.12;
  const heroY = reducedMotion ? 0 : -heroT * 26;

  return (
    <section
      id="refract-stage"
      data-stage={stagePaletteKey}
      aria-label="Medição do galão"
      aria-hidden={scrollProgress >= 0.65}
      className="refract-stage absolute inset-0 z-10 grid place-items-center overflow-hidden px-5 py-8 sm:px-10"
      style={{
        opacity: heroOpacity,
        transform: `translate3d(0, ${heroY.toFixed(1)}px, 0) scale(${heroScale.toFixed(4)})`,
        pointerEvents: scrollProgress >= 0.45 ? "none" : "auto",
      }}
    >
      {/* Profundidade optica monumental sutil atras do galao */}
      <span
        aria-hidden="true"
        className="font-display num pointer-events-none absolute inset-x-0 top-1/2 -z-10 -translate-y-1/2 text-center text-[clamp(8rem,26vw,21rem)] leading-none font-bold tracking-[-0.06em] text-foreground/[0.065] select-none dark:text-white/[0.06]"
      >
        {liters !== null ? `${liters} L` : "20 L"}
      </span>

      <div className="relative z-20 flex w-full max-w-4xl flex-col items-center justify-center gap-5">
        {/* Galao 20 L ampliado e centralizado, sem fundo branco e sem marcacoes internas */}
        <div className="relative flex items-stretch justify-center pl-1 sm:pl-4">
          <svg
            id="gallon-svg"
            viewBox="0 0 232 350"
            role="img"
            aria-label="Galão de água de 20 litros"
            className="h-[340px] w-auto drop-shadow-[0_28px_46px_rgba(15,23,42,0.22)] sm:h-[410px] lg:h-[445px] dark:drop-shadow-[0_28px_52px_rgba(0,0,0,0.58)]"
          >
            <defs>
              <clipPath id="gallon-body-clip">
                <path d="M40 36 Q40 18 60 18 L168 18 Q188 18 188 36 L188 228 Q188 254 146 272 L146 286 L82 286 L82 272 Q40 254 40 228 Z" />
              </clipPath>
              <linearGradient id="gallon-poly-body" x1="0" y1="0" x2="1" y2="0.4">
                <stop offset="0%" stopColor="rgba(255,255,255,0.50)" />
                <stop offset="28%" stopColor="rgba(255,255,255,0.12)" />
                <stop offset="72%" stopColor="rgba(255,255,255,0.08)" />
                <stop offset="100%" stopColor="rgba(255,255,255,0.34)" />
              </linearGradient>
              <linearGradient id="gallon-water-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="rgba(56, 189, 248, 0.78)" />
                <stop offset="45%" stopColor="rgba(2, 132, 199, 0.84)" />
                <stop offset="100%" stopColor="rgba(12, 74, 110, 0.92)" />
              </linearGradient>
              <linearGradient id="walnut-stand" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#9a5c32" />
                <stop offset="100%" stopColor="#5e3418" />
              </linearGradient>
            </defs>

            {/* Base estrutural e tubulacao */}
            <rect x="30" y="294" width="11" height="44" rx="3" className="fill-slate-700/85 dark:fill-slate-300/75" />
            <rect x="187" y="294" width="11" height="44" rx="3" className="fill-slate-700/85 dark:fill-slate-300/75" />
            <rect x="16" y="284" width="196" height="14" rx="3.5" fill="url(#walnut-stand)" stroke="rgba(45,22,8,0.45)" strokeWidth="1.2" />
            <rect x="99" y="286" width="30" height="22" rx="3" className="fill-white/60 stroke-slate-600/45 dark:fill-slate-700/75" strokeWidth="1.2" />
            <path
              d="M114 308 L114 330 Q114 338 128 338 L148 338"
              fill="none"
              className="stroke-slate-500/85 dark:stroke-slate-400/85"
              strokeWidth="8"
              strokeLinecap="round"
            />
            <rect x="122" y="314" width="17" height="8" rx="2.5" className="fill-orange-500" />

            {/* Corpo policarbonato translucido (sem fundo branco e sem marcacoes internas) */}
            <path
              d="M40 36 Q40 18 60 18 L168 18 Q188 18 188 36 L188 228 Q188 254 146 272 L146 286 L82 286 L82 272 Q40 254 40 228 Z"
              fill="url(#gallon-poly-body)"
            />

            {/* Anel estrutural sutil de rigidez do galao (sem marca de volume) */}
            <path
              d="M42 132 Q114 139 186 132"
              fill="none"
              stroke="rgba(255,255,255,0.28)"
              strokeWidth="2"
            />

            {/* Coluna dinamica de agua dentro do galao */}
            <g clipPath="url(#gallon-body-clip)">
              <g
                id="water-level-group"
                transform={`translate(0, ${waterY.toFixed(1)})`}
                style={{
                  transition:
                    "transform 480ms cubic-bezier(0.22, 1, 0.36, 1)",
                }}
              >
                <rect
                  x="30"
                  y="0"
                  width="170"
                  height="300"
                  fill="url(#gallon-water-grad)"
                />
                <ellipse
                  cx="114"
                  cy="0"
                  rx="78"
                  ry="5.5"
                  fill="rgba(224,242,254,0.65)"
                />
                <line
                  x1="30"
                  y1="0"
                  x2="200"
                  y2="0"
                  stroke="rgba(255,255,255,0.9)"
                  strokeWidth="2.2"
                />
              </g>
            </g>

            {/* Brilhos especulares duplos de policarbonato */}
            <path
              d="M50 38 Q50 26 62 26 L71 26 Q60 26 60 38 L60 226 Q60 246 80 260 L72 264 Q50 248 50 226 Z"
              fill="rgba(255,255,255,0.42)"
            />
            <path
              d="M172 34 L177 34 L177 224 Q177 240 164 252 L160 249 Q172 238 172 224 Z"
              fill="rgba(255,255,255,0.2)"
            />

            {/* Contorno fino */}
            <path
              d="M40 36 Q40 18 60 18 L168 18 Q188 18 188 36 L188 228 Q188 254 146 272 L146 286 L82 286 L82 272 Q40 254 40 228 Z"
              fill="none"
              className="stroke-slate-900/40 dark:stroke-white/50"
              strokeWidth="1.8"
            />

            {/* Haste externa dos sensores capacitivos */}
            <rect x="202" y="24" width="6" height="260" rx="2.5" className="fill-slate-700/80 dark:fill-slate-300/75" />
            <rect x="198" y="278" width="14" height="6" rx="1.5" className="fill-slate-800/80 dark:fill-slate-400/80" />

            {SENSOR_MARKERS.map((m) => {
              const cy = m.idx === 3 ? 62 : m.idx === 2 ? 118 : m.idx === 1 ? 174 : 230;
              const state = getMarkerState(
                telemetry?.ecc.fault_types[m.idx],
                telemetry?.sensors_corrected[m.idx]
              );
              const ledFill =
                state === "active"
                  ? "fill-sky-500"
                  : state === "corrected"
                    ? "fill-amber-500"
                    : state === "rejected"
                      ? "fill-rose-500"
                      : "fill-slate-400/75";
              return (
                <g key={m.idx} transform={`translate(188, ${cy - 10})`}>
                  <rect
                    x="0"
                    y="4"
                    width="22"
                    height="12"
                    rx="3"
                    className="fill-white/80 stroke-slate-500/50 dark:fill-slate-800/85 dark:stroke-white/30"
                    strokeWidth="1"
                  />
                  <circle cx="9" cy="10" r="4" className={ledFill} />
                </g>
              );
            })}
          </svg>

          {/* Marcacoes externas em formato de botao liquid glass (nao clicaveis) */}
          <div
            aria-hidden="true"
            className="pointer-events-none relative ml-2.5 w-[76px] select-none sm:ml-3 sm:w-[86px]"
          >
            {SENSOR_MARKERS.map((m) => {
              const st = getMarkerState(
                telemetry?.ecc.fault_types[m.idx],
                telemetry?.sensors_corrected[m.idx]
              );
              const dotClass =
                st === "active"
                  ? "bg-sky-500 shadow-[0_0_8px_rgba(14,165,233,0.8)]"
                  : st === "corrected"
                    ? "bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.8)]"
                    : st === "rejected"
                      ? "bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.8)]"
                      : "bg-slate-400/70 dark:bg-slate-500/70";
              const tintClass =
                st === "active"
                  ? "bg-sky-500/20 text-foreground dark:bg-sky-400/22 dark:text-white"
                  : st === "corrected"
                    ? "bg-amber-500/20 text-amber-950 dark:bg-amber-400/22 dark:text-amber-100"
                    : st === "rejected"
                      ? "bg-rose-500/20 text-rose-950 dark:bg-rose-400/22 dark:text-rose-100"
                      : "bg-white/30 text-foreground dark:bg-white/12 dark:text-slate-100";

              return (
                <div
                  key={m.idx}
                  style={{ top: `${m.topPct}%` }}
                  className="pointer-events-none absolute left-0 -translate-y-1/2 select-none"
                >
                  <LiquidGlass
                    blur={3}
                    refraction={14}
                    className={cn(
                      "pointer-events-none flex h-8 min-w-[70px] items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-medium shadow-[0_8px_20px_-8px_rgba(15,23,42,0.28)] sm:h-9 sm:min-w-[78px] sm:text-sm",
                      tintClass
                    )}
                  >
                    <span className={cn("size-2 rounded-full", dotClass)} />
                    <span className="num">{m.litersLabel}</span>
                  </LiquidGlass>
                </div>
              );
            })}
          </div>
        </div>

        {/* Medicao principal centralizada logo abaixo do galao, sem chips decorativos */}
        <div className="flex flex-col items-center gap-1.5 text-center [text-shadow:0_2px_16px_rgba(255,255,255,0.52)] dark:[text-shadow:0_2px_18px_rgba(0,0,0,0.58)]">
          <div className="flex items-baseline justify-center gap-2">
            <span
              id="kpi-liters"
              className={cn(
                "font-display num text-[clamp(3.75rem,6.5vw,5.25rem)] leading-[0.92] font-semibold text-foreground",
                liters !== null ? "tracking-[-0.045em]" : "tracking-[0.08em]"
              )}
            >
              {liters !== null ? liters : "--"}
            </span>
            <span className="font-display text-2xl font-medium text-foreground/85 sm:text-3xl">
              L
            </span>
          </div>

          <div className="flex flex-wrap items-baseline justify-center gap-2.5 text-base font-medium text-foreground/85 sm:text-lg">
            <span id="kpi-percent" className="num font-semibold text-foreground">
              {percentText}
            </span>
            <span id="kpi-label">{levelText}</span>
          </div>
        </div>

        {/* Alertas acionaveis ancorados no horizonte inferior */}
        {(showLowBanner || showEccBanner) && (
          <section
            id="alert-stack"
            aria-live="polite"
            className="flex w-full max-w-2xl flex-col gap-2"
          >
            {showLowBanner && telemetry && (
              <GlassAlert
                id="banner-low-water"
                glassVariant="frosted"
                className="flex items-center justify-between gap-3 rounded-2xl border-rose-500/35 bg-white/80 px-4 py-3 text-rose-950 shadow-lg dark:border-rose-400/25 dark:bg-slate-950/78 dark:text-rose-100"
              >
                <AlertTriangle className="size-4 shrink-0 text-rose-600 dark:text-rose-400" />
                <div className="min-w-0 flex-1">
                  <AlertTitle id="low-water-title" className="text-[15px] font-semibold">
                    {telemetry.volume_liters === 0
                      ? "Galão vazio (0 L)"
                      : `Nível baixo (${telemetry.volume_liters} L)`}
                  </AlertTitle>
                  <AlertDescription id="low-water-desc" className="text-[13px] text-rose-900/90 dark:text-rose-200/90">
                    {telemetry.volume_liters === 0
                      ? "Nenhum sensor detectando água. Substitua o galão imediatamente."
                      : `Volume restante em ${telemetry.percent}%. Providencie a reposição em breve.`}
                  </AlertDescription>
                </div>
                <AlertAction className="static shrink-0">
                  <GlassButton
                    id="btn-ack-alert"
                    type="button"
                    size="sm"
                    glassVariant="clear"
                    className="text-[13px]"
                    onClick={onAcknowledgeLowAlert}
                  >
                    <VolumeX className="size-3.5" />
                    Silenciar alerta
                  </GlassButton>
                </AlertAction>
              </GlassAlert>
            )}

            {showEccBanner && telemetry && (
              <GlassAlert
                id="banner-ecc-fault"
                glassVariant="frosted"
                className="flex items-center justify-between gap-3 rounded-2xl border-amber-500/35 bg-white/80 px-4 py-3 text-amber-950 shadow-lg dark:border-amber-400/25 dark:bg-slate-950/78 dark:text-amber-100"
              >
                <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <div className="min-w-0 flex-1">
                  <AlertTitle id="ecc-banner-title" className="text-[15px] font-semibold">
                    {telemetry.ecc.severity === "critical"
                      ? "Falha múltipla crítica nos sensores"
                      : telemetry.ecc.enabled
                        ? "Correção ECC aplicada"
                        : "Leitura fora de sequência (ECC desativado)"}
                  </AlertTitle>
                  <AlertDescription id="ecc-banner-desc" className="text-[13px] text-amber-900/90 dark:text-amber-200/90">
                    {telemetry.ecc.message}
                  </AlertDescription>
                </div>
                <GlassBadge
                  glassVariant="clear"
                  className="shrink-0 text-[13px] font-medium"
                >
                  {telemetry.ecc.severity === "critical"
                    ? "Crítico"
                    : telemetry.ecc.enabled
                      ? "Corrigido"
                      : "Sem ECC"}
                </GlassBadge>
              </GlassAlert>
            )}
          </section>
        )}
      </div>
    </section>
  );
}
