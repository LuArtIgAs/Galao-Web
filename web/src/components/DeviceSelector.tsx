import { type FormEvent, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Lightbulb, Plus, Radio, Trash2 } from "lucide-react";
import { GlassBadge } from "@/components/ui/glasscn/glass-badge";
import { GlassButton } from "@/components/ui/glasscn/glass-button";
import { GlassInput } from "@/components/ui/glasscn/glass-input";
import { GlassPopoverContent } from "@/components/ui/glasscn/glass-popover";
import { GlassSeparator } from "@/components/ui/glasscn/glass-separator";
import { LiquidGlass } from "@/components/ui/glasscn/liquid-glass";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import type {
  DeviceRuntimeState,
  DiscoveredDevice,
  GalaoDevice,
} from "@/lib/mqttTypes";
import { cn } from "@/lib/utils";

interface DeviceSelectorProps {
  devices: readonly GalaoDevice[];
  selectedDevice: GalaoDevice;
  deviceStates: Record<string, DeviceRuntimeState>;
  discoveredDevices: readonly DiscoveredDevice[];
  alertThreshold: 0 | 5;
  onSelectDevice: (id: string) => void;
  onAddDevice: (name: string, topicPrefix: string) => { ok: boolean; error?: string };
  onRemoveDevice: (id: string) => void;
  onIdentifyPrefix: (topicPrefix: string, deviceId?: string) => void;
}

function getDeviceDotClass(
  rt: DeviceRuntimeState | undefined,
  alertThreshold: 0 | 5
): string {
  if (!rt) return "bg-amber-400";
  if (rt.espOnline === false) return "bg-rose-500";
  if (rt.telemetry && rt.telemetry.volume_liters <= alertThreshold) {
    return "bg-rose-500";
  }
  if (rt.espOnline === true) return "bg-emerald-500";
  return "bg-amber-400";
}

export function DeviceSelector({
  devices,
  selectedDevice,
  deviceStates,
  discoveredDevices,
  alertThreshold,
  onSelectDevice,
  onAddDevice,
  onRemoveDevice,
  onIdentifyPrefix,
}: DeviceSelectorProps) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [prefixInput, setPrefixInput] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [identifyingPrefix, setIdentifyingPrefix] = useState<string | null>(null);
  const identifyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (identifyTimerRef.current !== null) {
        window.clearTimeout(identifyTimerRef.current);
      }
    };
  }, []);

  function triggerIdentify(prefix: string, deviceId?: string) {
    onIdentifyPrefix(prefix, deviceId);
    setIdentifyingPrefix(prefix);
    if (identifyTimerRef.current !== null) {
      window.clearTimeout(identifyTimerRef.current);
    }
    identifyTimerRef.current = window.setTimeout(() => {
      setIdentifyingPrefix(null);
    }, 2500);
  }

  const selectedState = deviceStates[selectedDevice.id];
  const triggerDotClass = getDeviceDotClass(selectedState, alertThreshold);

  function resetAddForm() {
    setAdding(false);
    setNameInput("");
    setPrefixInput("");
    setErrorMsg(null);
  }

  function handleAddSubmit(ev: FormEvent) {
    ev.preventDefault();
    const res = onAddDevice(nameInput, prefixInput);
    if (!res.ok) {
      setErrorMsg(res.error || "Não foi possível adicionar o galão.");
      return;
    }
    resetAddForm();
    setOpen(false);
  }

  function handleQuickAddDiscovered(disc: DiscoveredDevice) {
    const slug = disc.topicPrefix.split("/").pop() || "esp";
    const defaultName =
      disc.name || (disc.mac ? `Galão ${disc.mac}` : `ESP (${slug})`);
    const res = onAddDevice(defaultName, disc.topicPrefix);
    if (res.ok) {
      setOpen(false);
    }
  }

  return (
    <div className="fixed top-5 left-5 z-40 max-w-[calc(100vw-6.5rem)]">
      <Popover
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (!nextOpen) resetAddForm();
        }}
      >
        <PopoverTrigger
          id="btn-device-selector"
          aria-label={`Selecionar galão (ESP32). Atual: ${selectedDevice.name}`}
          className="cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
          render={
            <button
              type="button"
              className="max-w-full rounded-full border-0 bg-transparent p-0 outline-none"
            />
          }
        >
          <LiquidGlass
            blur={3}
            refraction={14}
            className="flex h-11 max-w-full items-center gap-2 rounded-full px-3.5 text-sm font-medium text-foreground shadow-[0_10px_28px_-10px_rgba(15,23,42,0.28)] transition-transform duration-150 hover:scale-[1.02]"
          >
            <span
              className={cn("size-2.5 shrink-0 rounded-full", triggerDotClass)}
            />
            <span className="truncate">{selectedDevice.name}</span>
            <ChevronDown
              className={cn(
                "size-4 shrink-0 text-foreground/70 transition-transform duration-200",
                open && "rotate-180"
              )}
              aria-hidden="true"
            />
          </LiquidGlass>
        </PopoverTrigger>

        <GlassPopoverContent
          id="device-selector-popover"
          align="start"
          side="bottom"
          sideOffset={10}
          glassVariant="frosted"
          className="w-[min(22rem,calc(100vw-2.5rem))] rounded-2xl border-white/55 bg-white/84 p-3.5 text-foreground shadow-2xl backdrop-blur-2xl dark:border-white/15 dark:bg-slate-900/88"
        >
          <div className="flex items-center justify-between gap-2 px-0.5">
            <span className="font-display text-base font-medium tracking-tight">
              Galões (ESP32)
            </span>
            <GlassBadge glassVariant="subtle" className="num px-2.5 py-0.5 text-[13px]">
              {devices.length}
            </GlassBadge>
          </div>

          <GlassSeparator glassVariant="frosted" />

          {/* Lista de galoes cadastrados */}
          <ul
            id="device-selector-list"
            className="no-scrollbar flex max-h-60 flex-col gap-1.5 overflow-y-auto"
          >
            {devices.map((dev) => {
              const rt = deviceStates[dev.id];
              const isSelected = dev.id === selectedDevice.id;
              const dotCls = getDeviceDotClass(rt, alertThreshold);
              const volLabel = rt?.telemetry
                ? `${rt.telemetry.volume_liters} L`
                : "-- L";

              return (
                <li
                  key={dev.id}
                  className={cn(
                    "flex items-center gap-1.5 rounded-xl border transition-colors duration-150",
                    isSelected
                      ? "border-primary/35 bg-primary/10 dark:border-primary/40 dark:bg-primary/15"
                      : "border-transparent bg-white/40 hover:bg-white/65 dark:bg-white/5 dark:hover:bg-white/10"
                  )}
                >
                  <button
                    type="button"
                    data-select-device-id={dev.id}
                    onClick={() => {
                      onSelectDevice(dev.id);
                      setOpen(false);
                    }}
                    className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={cn("size-2.5 shrink-0 rounded-full", dotCls)}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-foreground">
                          {dev.name}
                        </div>
                        <div className="num truncate text-[13px] text-muted-foreground">
                          {dev.topicPrefix}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="num text-[13px] font-semibold text-foreground/85">
                        {volLabel}
                      </span>
                      {isSelected && (
                        <Check className="size-4 text-primary" aria-hidden="true" />
                      )}
                    </div>
                  </button>

                  <button
                    type="button"
                    data-identify-device-id={dev.id}
                    aria-label={`Piscar LEDs de ${dev.name}`}
                    title="Piscar LEDs (identificar placa)"
                    onClick={() => triggerIdentify(dev.topicPrefix, dev.id)}
                    className={cn(
                      "inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors duration-150",
                      devices.length === 1 && "mr-1.5",
                      identifyingPrefix === dev.topicPrefix
                        ? "bg-amber-400/25 text-amber-600 dark:text-amber-300"
                        : "text-muted-foreground hover:bg-amber-400/15 hover:text-amber-600 dark:hover:text-amber-300"
                    )}
                  >
                    <Lightbulb
                      className={cn(
                        "size-3.5",
                        identifyingPrefix === dev.topicPrefix && "animate-pulse"
                      )}
                      aria-hidden="true"
                    />
                  </button>

                  {devices.length > 1 && (
                    <button
                      type="button"
                      data-remove-device-id={dev.id}
                      aria-label={`Remover ${dev.name}`}
                      title={`Remover ${dev.name}`}
                      onClick={() => onRemoveDevice(dev.id)}
                      className="mr-1.5 inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors duration-150 hover:bg-rose-500/15 hover:text-rose-600 dark:hover:text-rose-400"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>

          {/* Descoberta automatica no mesmo namespace MQTT */}
          {discoveredDevices.length > 0 && (
            <>
              <GlassSeparator glassVariant="subtle" />
              <div className="flex flex-col gap-1.5">
                <span className="flex items-center gap-1.5 px-0.5 text-[13px] font-medium text-muted-foreground">
                  <Radio className="size-3.5" aria-hidden="true" />
                  Detectados no broker
                </span>
                <div className="flex flex-col gap-1">
                  {discoveredDevices.map((disc) => (
                    <div
                      key={disc.topicPrefix}
                      className="flex items-center justify-between gap-2 rounded-xl bg-white/40 px-2.5 py-1.5 dark:bg-white/5"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-medium">
                          {disc.name || disc.topicPrefix}
                        </div>
                        <div className="num truncate text-[12px] text-muted-foreground">
                          {disc.name ? `${disc.topicPrefix} · ` : ""}
                          {disc.online
                            ? disc.ip
                              ? `Online (${disc.ip})`
                              : "Online"
                            : "Offline"}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          data-identify-discovered={disc.topicPrefix}
                          aria-label={`Piscar LEDs de ${disc.name || disc.topicPrefix}`}
                          title="Piscar LEDs (identificar placa)"
                          onClick={() => triggerIdentify(disc.topicPrefix)}
                          className={cn(
                            "inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors duration-150",
                            identifyingPrefix === disc.topicPrefix
                              ? "bg-amber-400/25 text-amber-600 dark:text-amber-300"
                              : "text-muted-foreground hover:bg-amber-400/15 hover:text-amber-600 dark:hover:text-amber-300"
                          )}
                        >
                          <Lightbulb
                            className={cn(
                              "size-3.5",
                              identifyingPrefix === disc.topicPrefix &&
                                "animate-pulse"
                            )}
                            aria-hidden="true"
                          />
                        </button>
                        <GlassButton
                          type="button"
                          size="sm"
                          glassVariant="clear"
                          className="h-7 shrink-0 px-2.5 text-[13px]"
                          onClick={() => handleQuickAddDiscovered(disc)}
                        >
                          Adicionar
                        </GlassButton>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          <GlassSeparator glassVariant="frosted" />

          {!adding ? (
            <GlassButton
              id="btn-show-add-device"
              type="button"
              size="sm"
              glassVariant="clear"
              className="w-full justify-center text-[13px]"
              onClick={() => setAdding(true)}
            >
              <Plus className="size-3.5" aria-hidden="true" />
              Adicionar galão
            </GlassButton>
          ) : (
            <form
              id="form-add-device"
              onSubmit={handleAddSubmit}
              className="flex flex-col gap-2.5"
            >
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="input-new-device-name"
                  className="text-[13px] font-medium text-muted-foreground"
                >
                  Nome do galão
                </label>
                <GlassInput
                  id="input-new-device-name"
                  glassVariant="clear"
                  type="text"
                  required
                  value={nameInput}
                  onChange={(e) => {
                    setNameInput(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  placeholder="Ex: Galão Copa"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="input-new-device-prefix"
                  className="text-[13px] font-medium text-muted-foreground"
                >
                  Prefixo MQTT da ESP32
                </label>
                <GlassInput
                  id="input-new-device-prefix"
                  glassVariant="clear"
                  type="text"
                  required
                  value={prefixInput}
                  onChange={(e) => {
                    setPrefixInput(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  placeholder="ufpb/embarcados/galao20l_2"
                />
              </div>

              {errorMsg && (
                <p
                  role="alert"
                  className="text-[13px] font-medium text-rose-600 dark:text-rose-400"
                >
                  {errorMsg}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-0.5">
                <GlassButton
                  id="btn-cancel-add-device"
                  type="button"
                  size="sm"
                  glassVariant="clear"
                  className="text-[13px]"
                  onClick={resetAddForm}
                >
                  Cancelar
                </GlassButton>
                <GlassButton
                  id="btn-confirm-add-device"
                  type="submit"
                  size="sm"
                  glassVariant="liquid-refract"
                  className="bg-primary text-[13px] text-primary-foreground hover:bg-primary/90"
                >
                  Salvar
                </GlassButton>
              </div>
            </form>
          )}
        </GlassPopoverContent>
      </Popover>
    </div>
  );
}
