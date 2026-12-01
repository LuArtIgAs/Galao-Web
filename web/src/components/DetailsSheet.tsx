import { useState } from "react";
import {
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { GlassBadge } from "@/components/ui/glasscn/glass-badge";
import { GlassButton } from "@/components/ui/glasscn/glass-button";
import { GlassCard } from "@/components/ui/glasscn/glass-card";
import { GlassItem } from "@/components/ui/glasscn/glass-item";
import { GlassSeparator } from "@/components/ui/glasscn/glass-separator";
import { ItemContent, ItemTitle } from "@/components/ui/item";
import {
  type EventLogEntry,
  type HistorySample,
  type NormalizedTelemetry,
  SENSOR_GPIOS,
  SENSOR_LABELS,
  type ThemeMode,
  formatBitsSpaced,
} from "@/lib/mqttTypes";
import { cn } from "@/lib/utils";
import { HistoryChart } from "./HistoryChart";
import { TiltParallaxCard } from "./TiltParallaxCard";

interface DetailsSheetProps {
  telemetry: NormalizedTelemetry | null;
  lastValidLiters: number | null;
  history: HistorySample[];
  eventLog: EventLogEntry[];
  alertThreshold: 0 | 5;
  theme: ThemeMode;
  onClearHistory: () => void;
  onClearLog: () => void;
  scrollProgress: number;
  reducedMotion: boolean;
}

export function DetailsSheet({
  telemetry,
  lastValidLiters,
  history,
  eventLog,
  alertThreshold,
  theme,
  onClearHistory,
  onClearLog,
  scrollProgress,
  reducedMotion,
}: DetailsSheetProps) {
  const [showEventLog, setShowEventLog] = useState(false);

  const eccStatus = !telemetry
    ? { label: "Aguardando", cls: "bg-slate-500/15 text-muted-foreground" }
    : !telemetry.ecc.enabled && !telemetry.ecc.sequence_valid
      ? {
          label: "Sequência inconsistente",
          cls: "bg-amber-500/20 text-amber-900 dark:text-amber-100",
        }
      : telemetry.ecc.severity === "critical"
        ? {
            label: "Falha crítica",
            cls: "bg-rose-500/20 text-rose-900 dark:text-rose-100",
          }
        : telemetry.ecc.was_corrected
          ? {
              label: "Corrigido pelo ECC",
              cls: "bg-amber-500/20 text-amber-900 dark:text-amber-100",
            }
          : {
              label: "Sequência válida",
              cls: "bg-emerald-500/20 text-emerald-950 dark:text-emerald-100",
            };

  const cardT = Math.min(1, Math.max(0, (scrollProgress - 0.14) / 0.74));
  const eased = 1 - Math.pow(1 - cardT, 3);
  const rem = 1 - eased;
  const cardScale = reducedMotion ? 1 : 0.84 + eased * 0.16;

  // Card esquerdo: gira vindo do canto inferior esquerdo (-X, +Y, -rot)
  const leftTx = reducedMotion ? 0 : -rem * 92;
  const leftTy = reducedMotion ? 0 : rem * 58;
  const leftRot = reducedMotion ? 0 : -rem * 20;

  // Card direito: gira vindo do canto superior direito (+X, -Y, +rot)
  const rightTx = reducedMotion ? 0 : rem * 92;
  const rightTy = reducedMotion ? 0 : -rem * 58;
  const rightRot = reducedMotion ? 0 : rem * 20;

  const logT = Math.min(1, Math.max(0, (scrollProgress - 0.42) / 0.48));
  const logEased = 1 - Math.pow(1 - logT, 3);
  const logY = reducedMotion ? 0 : (1 - logEased) * 26;

  return (
    <div
      aria-hidden={scrollProgress < 0.35}
      className="details-sheet no-scrollbar absolute inset-0 z-20 flex flex-col overflow-y-auto px-5 py-16 sm:px-10 sm:py-10"
      style={{
        pointerEvents: scrollProgress >= 0.45 ? "auto" : "none",
      }}
    >
      <div className="mx-auto my-auto flex w-full max-w-6xl flex-col gap-5">
        {/* Grade editorial assimetrica: canto inferior esquerdo + canto superior direito */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
          {/* Esquerda: Sensores e correcao ECC (gira do canto inferior esquerdo) */}
          <div
            data-parallax-lane="left"
            className="lg:col-span-7"
            style={{
              opacity: eased,
              transform: reducedMotion
                ? "none"
                : `translate3d(${leftTx.toFixed(2)}%, ${leftTy.toFixed(2)}%, 0) rotate(${leftRot.toFixed(2)}deg) scale(${cardScale.toFixed(4)})`,
            }}
          >
            <TiltParallaxCard
              cardId="ecc-sensors"
              cardTilt={22}
              bgShift={28}
              contentShift={16}
              disabled={reducedMotion}
            >
              <GlassCard
                glassVariant="frosted"
                className="rounded-2xl border-white/60 bg-white/64 shadow-none backdrop-blur-xl dark:border-white/15 dark:bg-slate-950/60"
              >
                <CardHeader className="items-center">
                  <CardTitle>
                    <h2 className="font-display text-2xl font-medium tracking-tight">
                      Sensores e correção ECC
                    </h2>
                  </CardTitle>
                  <CardAction>
                    <GlassBadge
                      id="ecc-status-badge"
                      glassVariant="clear"
                      className={cn(
                        "px-3 py-1 text-[13px] font-medium",
                        eccStatus.cls
                      )}
                    >
                      {eccStatus.label}
                    </GlassBadge>
                  </CardAction>
                </CardHeader>

                <GlassSeparator glassVariant="frosted" />

                <CardContent className="flex flex-col gap-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[13px] font-medium text-muted-foreground">
                        Leitura bruta [S1..S4]
                      </span>
                      <span
                        id="raw-mask-bits"
                        className="num font-display text-2xl font-medium"
                      >
                        {telemetry
                          ? formatBitsSpaced(telemetry.sensors_raw)
                          : "- - - -"}
                      </span>
                    </div>

                    <div className="flex flex-col gap-0.5">
                      <span className="text-[13px] font-medium text-muted-foreground">
                        Saída ECC [S1..S4]
                      </span>
                      <span
                        id="corr-mask-bits"
                        className="num font-display text-2xl font-medium"
                      >
                        {telemetry
                          ? formatBitsSpaced(telemetry.sensors_corrected)
                          : "- - - -"}
                      </span>
                    </div>
                  </div>

                  <GlassSeparator glassVariant="subtle" />

                  <div className="no-scrollbar overflow-x-auto">
                    <table className="w-full border-collapse text-[15px]">
                      <thead>
                        <tr className="border-b border-border/70 text-left text-[13px] font-medium text-muted-foreground">
                          <th className="py-2 pr-3 font-medium">Sensor</th>
                          <th className="py-2 pr-3 font-medium">GPIO</th>
                          <th className="py-2 pr-3 font-medium">Bruto</th>
                          <th className="py-2 pr-3 font-medium">Corrigido</th>
                          <th className="py-2 font-medium">Diagnóstico</th>
                        </tr>
                      </thead>
                      <tbody id="sensor-table-body">
                        {[3, 2, 1, 0].map((idx) => {
                          const rawVal = telemetry
                            ? telemetry.sensors_raw[idx]
                            : null;
                          const corrVal = telemetry
                            ? telemetry.sensors_corrected[idx]
                            : null;
                          const fault = telemetry
                            ? telemetry.ecc.fault_types[idx]
                            : "none";

                          const rowTint =
                            fault === "false_negative"
                              ? "bg-amber-500/10"
                              : fault === "false_positive"
                                ? "bg-rose-500/10"
                                : "";

                          const diagBadge = !telemetry
                            ? {
                                text: "Aguardando",
                                cls: "bg-slate-500/15 text-muted-foreground",
                              }
                            : fault === "false_negative"
                              ? {
                                  text: "Falso negativo (corrigido)",
                                  cls: "bg-amber-500/20 text-amber-900 dark:text-amber-100",
                                }
                              : fault === "false_positive"
                                ? {
                                    text: "Falso positivo (rejeitado)",
                                    cls: "bg-rose-500/20 text-rose-900 dark:text-rose-100",
                                  }
                                : {
                                    text: "Normal",
                                    cls: "bg-slate-500/10 text-foreground/85",
                                  };

                          return (
                            <tr
                              key={idx}
                              className={cn(
                                "border-b border-border/50 last:border-b-0",
                                rowTint
                              )}
                            >
                              <td className="py-2 pr-3 whitespace-nowrap">
                                {SENSOR_LABELS[idx]}
                              </td>
                              <td className="num py-2 pr-3 whitespace-nowrap">
                                {SENSOR_GPIOS[idx]}
                              </td>
                              <td className="num py-2 pr-3 whitespace-nowrap">
                                {rawVal === null
                                  ? "--"
                                  : rawVal
                                    ? "HIGH (1)"
                                    : "LOW (0)"}
                              </td>
                              <td className="num py-2 pr-3 whitespace-nowrap">
                                {corrVal === null
                                  ? "--"
                                  : corrVal
                                    ? "Ativo (1)"
                                    : "Seco (0)"}
                              </td>
                              <td className="py-2 whitespace-nowrap">
                                <GlassBadge
                                  glassVariant="subtle"
                                  className={cn(
                                    "px-2.5 py-0.5 text-[13px]",
                                    diagBadge.cls
                                  )}
                                >
                                  {diagBadge.text}
                                </GlassBadge>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <p
                    id="ecc-diagnostic-msg"
                    className="text-[15px] leading-relaxed text-muted-foreground"
                  >
                    {telemetry
                      ? telemetry.ecc.message
                      : "Aguardando dados da ESP32-S3…"}
                  </p>
                </CardContent>
              </GlassCard>
            </TiltParallaxCard>
          </div>

          {/* Direita: Historico de volume e metricas ECC (gira do canto superior direito) */}
          <div
            data-parallax-lane="right"
            className="lg:col-span-5"
            style={{
              opacity: eased,
              transform: reducedMotion
                ? "none"
                : `translate3d(${rightTx.toFixed(2)}%, ${rightTy.toFixed(2)}%, 0) rotate(${rightRot.toFixed(2)}deg) scale(${cardScale.toFixed(4)})`,
            }}
          >
            <TiltParallaxCard
              cardId="volume-history"
              cardTilt={22}
              bgShift={28}
              contentShift={16}
              disabled={reducedMotion}
            >
              <GlassCard
                glassVariant="frosted"
                className="rounded-2xl border-white/60 bg-white/64 shadow-none backdrop-blur-xl dark:border-white/15 dark:bg-slate-950/60"
              >
                <CardHeader className="items-center">
                  <CardTitle>
                    <h2 className="font-display text-2xl font-medium tracking-tight">
                      Histórico de volume
                    </h2>
                  </CardTitle>
                  <CardAction>
                    <GlassButton
                      id="btn-clear-history"
                      type="button"
                      size="sm"
                      glassVariant="clear"
                      className="text-[13px]"
                      onClick={onClearHistory}
                    >
                      Limpar histórico
                    </GlassButton>
                  </CardAction>
                </CardHeader>

                <GlassSeparator glassVariant="frosted" />

                <CardContent className="flex flex-col gap-3.5">
                  <div className="flex flex-wrap gap-x-4 gap-y-2 text-[13px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5">
                      <i className="inline-block size-2.5 rounded-full bg-sky-600 dark:bg-sky-400" />
                      Volume (L)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <i className="inline-block size-2.5 rounded-full bg-rose-600 dark:bg-rose-400" />
                      Limiar de alerta
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <i className="inline-block size-2.5 rounded-full bg-amber-600 dark:bg-amber-400" />
                      Correção ECC
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <i className="inline-block size-2.5 rounded-full bg-red-600 dark:bg-red-400" />
                      Falha crítica
                    </span>
                  </div>

                  <HistoryChart
                    samples={history}
                    alertThreshold={alertThreshold}
                    theme={theme}
                  />

                  <GlassSeparator glassVariant="subtle" />

                  <div className="grid grid-cols-3 gap-3">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[13px] font-medium text-muted-foreground">
                        Estado do ECC
                      </span>
                      <strong
                        id="ecc-enabled-text"
                        className="text-[15px] font-semibold"
                      >
                        {telemetry
                          ? telemetry.ecc.enabled
                            ? "Ativado"
                            : "Desativado"
                          : "--"}
                      </strong>
                    </div>

                    <div className="flex flex-col gap-0.5">
                      <span className="text-[13px] font-medium text-muted-foreground">
                        Correções
                      </span>
                      <strong
                        id="ecc-total-corrections"
                        className="num text-[15px] font-semibold"
                      >
                        {telemetry ? telemetry.ecc.total_corrections : 0}
                      </strong>
                    </div>

                    <div className="flex flex-col gap-0.5">
                      <span className="text-[13px] font-medium text-muted-foreground">
                        Último válido
                      </span>
                      <strong
                        id="ecc-last-valid"
                        className="num text-[15px] font-semibold"
                      >
                        {lastValidLiters !== null ? `${lastValidLiters} L` : "--"}
                      </strong>
                    </div>
                  </div>
                </CardContent>
              </GlassCard>
            </TiltParallaxCard>
          </div>
        </div>

        {/* Botao Mostrar / Ocultar registro de eventos + Card de registro */}
        <div
          className="flex flex-col gap-4"
          style={{
            opacity: logEased,
            transform: `translate3d(0, ${logY.toFixed(1)}px, 0)`,
          }}
        >
          <div className="flex justify-start">
            <GlassButton
              id="btn-toggle-log"
              type="button"
              glassVariant="liquid-refract"
              className="text-[15px]"
              aria-expanded={showEventLog}
              aria-controls="event-log-panel"
              onClick={() => setShowEventLog((prev) => !prev)}
            >
              {showEventLog
                ? "Ocultar registro de eventos"
                : "Mostrar registro de eventos"}
            </GlassButton>
          </div>

          {showEventLog && (
            <TiltParallaxCard
              cardId="event-log"
              cardTilt={12}
              bgShift={20}
              contentShift={10}
              disabled={reducedMotion}
            >
              <GlassCard
                id="event-log-panel"
                glassVariant="frosted"
                className="rounded-2xl border-white/60 bg-white/64 shadow-none backdrop-blur-xl dark:border-white/15 dark:bg-slate-950/60"
              >
                <CardHeader className="items-center">
                  <CardTitle>
                    <h2 className="font-display text-2xl font-medium tracking-tight">
                      Registro de eventos
                    </h2>
                  </CardTitle>
                  <CardAction>
                    <GlassButton
                      id="btn-clear-log"
                      type="button"
                      size="sm"
                      glassVariant="clear"
                      className="text-[13px]"
                      onClick={onClearLog}
                    >
                      Limpar registro
                    </GlassButton>
                  </CardAction>
                </CardHeader>

                <GlassSeparator glassVariant="frosted" />

                <CardContent>
                  {eventLog.length === 0 ? (
                    <p className="text-[15px] text-muted-foreground">
                      Nenhum evento registrado ainda.
                    </p>
                  ) : (
                    <ul
                      id="event-log-list"
                      aria-live="polite"
                      className="no-scrollbar flex max-h-52 flex-col gap-2 overflow-y-auto"
                    >
                      {eventLog.map((entry) => {
                        const tagInfo =
                          entry.level === "ok"
                            ? {
                                label: "Ok",
                                cls: "bg-emerald-500/15 text-emerald-900 dark:text-emerald-200",
                              }
                            : entry.level === "warn"
                              ? {
                                  label: "Aviso",
                                  cls: "bg-amber-500/15 text-amber-900 dark:text-amber-200",
                                }
                              : entry.level === "err"
                                ? {
                                    label: "Erro",
                                    cls: "bg-rose-500/15 text-rose-900 dark:text-rose-200",
                                  }
                                : {
                                    label: "Info",
                                    cls: "bg-sky-500/15 text-sky-900 dark:text-sky-200",
                                  };
                        return (
                          <li key={entry.id}>
                            <GlassItem
                              glassVariant="subtle"
                              size="xs"
                              className="rounded-xl px-3.5 py-2"
                            >
                              <ItemContent className="flex-row flex-wrap items-center gap-2.5">
                                <span className="num text-[13px] text-muted-foreground">
                                  {entry.time}
                                </span>
                                <GlassBadge
                                  glassVariant="clear"
                                  className={cn(
                                    "px-2.5 py-0.5 text-[13px]",
                                    tagInfo.cls
                                  )}
                                >
                                  {tagInfo.label}
                                </GlassBadge>
                                <ItemTitle className="text-[15px] font-normal">
                                  {entry.text}
                                </ItemTitle>
                              </ItemContent>
                            </GlassItem>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </CardContent>
              </GlassCard>
            </TiltParallaxCard>
          )}
        </div>
      </div>
    </div>
  );
}
