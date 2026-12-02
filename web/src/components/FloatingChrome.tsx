import { Settings } from "lucide-react";
import { GlassIcon } from "@/components/ui/glasscn/glass-icon";
import { LiquidGlass } from "@/components/ui/glasscn/liquid-glass";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type {
  DeviceRuntimeState,
  DiscoveredDevice,
  GalaoDevice,
  MqttConnectionState,
} from "@/lib/mqttTypes";
import { cn } from "@/lib/utils";
import { DeviceSelector } from "./DeviceSelector";

interface FloatingChromeProps {
  mqttState: MqttConnectionState;
  espOnline: boolean | null;
  espIp: string;
  devices: readonly GalaoDevice[];
  selectedDevice: GalaoDevice;
  deviceStates: Record<string, DeviceRuntimeState>;
  discoveredDevices: readonly DiscoveredDevice[];
  alertThreshold: 0 | 5;
  onSelectDevice: (id: string) => void;
  onAddDevice: (
    name: string,
    topicPrefix: string
  ) => { ok: boolean; error?: string };
  onRemoveDevice: (id: string) => void;
  onIdentifyPrefix: (topicPrefix: string, deviceId?: string) => void;
  onOpenSettings: () => void;
}

export function FloatingChrome({
  mqttState,
  espOnline,
  espIp,
  devices,
  selectedDevice,
  deviceStates,
  discoveredDevices,
  alertThreshold,
  onSelectDevice,
  onAddDevice,
  onRemoveDevice,
  onIdentifyPrefix,
  onOpenSettings,
}: FloatingChromeProps) {
  const mqttLabel =
    mqttState === "connected"
      ? "MQTT conectado"
      : mqttState === "connecting"
        ? "Conectando MQTT…"
        : "MQTT desconectado";

  const espLabel =
    espOnline === true
      ? espIp
        ? `ESP32: Online (${espIp})`
        : "ESP32: Online"
      : espOnline === false
        ? "ESP32: Offline"
        : "ESP32: Aguardando";

  const isAllOk = mqttState === "connected" && espOnline === true;
  const isError =
    mqttState === "disconnected" ||
    mqttState === "error" ||
    espOnline === false;

  const dotColorClass = isAllOk
    ? "bg-emerald-500 shadow-[0_0_12px_rgba(16,185,129,0.75)]"
    : isError
      ? "bg-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.75)]"
      : "bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.75)]";

  const mqttDotClass =
    mqttState === "connected"
      ? "bg-emerald-500"
      : mqttState === "connecting"
        ? "bg-amber-400"
        : "bg-rose-500";

  const espDotClass =
    espOnline === true
      ? "bg-emerald-500"
      : espOnline === false
        ? "bg-rose-500"
        : "bg-amber-400";

  return (
    <>
      {/* Seletor multi-galao no canto superior esquerdo */}
      <DeviceSelector
        devices={devices}
        selectedDevice={selectedDevice}
        deviceStates={deviceStates}
        discoveredDevices={discoveredDevices}
        alertThreshold={alertThreshold}
        onSelectDevice={onSelectDevice}
        onAddDevice={onAddDevice}
        onRemoveDevice={onRemoveDevice}
        onIdentifyPrefix={onIdentifyPrefix}
      />

      {/* Botao fixo de Configuracoes no canto superior direito */}
      <div className="fixed top-5 right-5 z-40">
        <GlassIcon
          id="btn-open-settings"
          size="md"
          glassVariant="liquid-refract"
          aria-label="Configurações"
          title="Configurações"
          onClick={onOpenSettings}
          surfaceClassName="shadow-[0_10px_28px_-10px_rgba(15,23,42,0.28)]"
        >
          <Settings className="size-5" aria-hidden="true" />
        </GlassIcon>
      </div>

      {/* Bolinha unica de status no canto inferior direito com tooltip ao passar o mouse */}
      <div className="fixed right-5 bottom-5 z-40">
        <TooltipProvider delay={80}>
          <Tooltip>
            <TooltipTrigger
              id="status-orb-trigger"
              aria-label={`${selectedDevice.name}, ${mqttLabel}, ${espLabel}`}
              className="cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
              render={
                <button
                  type="button"
                  className="rounded-full border-0 bg-transparent p-0 outline-none"
                />
              }
            >
              <LiquidGlass
                blur={3}
                refraction={14}
                className="flex size-11 items-center justify-center rounded-full shadow-[0_10px_28px_-10px_rgba(15,23,42,0.3)] transition-transform duration-150 hover:scale-105"
              >
                <span
                  id="status-orb-dot"
                  className={cn(
                    "block size-3.5 rounded-full transition-colors duration-300",
                    dotColorClass
                  )}
                />
              </LiquidGlass>
            </TooltipTrigger>

            <TooltipContent
              side="top"
              align="end"
              sideOffset={10}
              showArrow={false}
              className="flex flex-col items-start gap-1.5 rounded-2xl border border-white/45 bg-white/84 px-3.5 py-2.5 text-[13px] text-foreground shadow-xl backdrop-blur-xl dark:border-white/15 dark:bg-slate-900/88 dark:text-slate-100"
            >
              <div className="font-semibold whitespace-nowrap text-foreground">
                {selectedDevice.name}
              </div>
              <div className="flex items-center gap-2 font-medium whitespace-nowrap">
                <span className={cn("size-2 rounded-full", mqttDotClass)} />
                <span id="mqtt-status-text">{mqttLabel}</span>
              </div>
              <div className="num flex items-center gap-2 font-medium whitespace-nowrap">
                <span className={cn("size-2 rounded-full", espDotClass)} />
                <span id="esp-status-text">{espLabel}</span>
              </div>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>
    </>
  );
}
