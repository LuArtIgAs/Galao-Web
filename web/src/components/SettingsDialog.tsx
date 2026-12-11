import { type FormEvent, useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { GlassBadge } from "@/components/ui/glasscn/glass-badge";
import { GlassButton } from "@/components/ui/glasscn/glass-button";
import { GlassButtonGroup } from "@/components/ui/glasscn/glass-button-group";
import { GlassInput } from "@/components/ui/glasscn/glass-input";
import { GlassItem } from "@/components/ui/glasscn/glass-item";
import {
  GlassSelect,
  GlassSelectContent,
  GlassSelectTrigger,
} from "@/components/ui/glasscn/glass-select";
import { GlassSeparator } from "@/components/ui/glasscn/glass-separator";
import { LiquidSwitch } from "@/components/ui/glasscn/liquid-switch";
import { ItemActions, ItemContent, ItemTitle } from "@/components/ui/item";
import { SelectItem, SelectValue } from "@/components/ui/select";
import {
  LOCAL_AP_BROKER_URL,
  PUBLIC_EMQX_BROKER_URL,
  type GalaoDevice,
  type GalaoSettings,
  type NormalizedTelemetry,
  type ThemeMode,
  formatUptime,
  getDefaultLocalBrokerUrl,
  getTopics,
  sanitizePrefix,
} from "@/lib/mqttTypes";

interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: GalaoSettings;
  selectedDevice: GalaoDevice;
  espOnline: boolean | null;
  espMac: string;
  espWifiSsid: string;
  espFw: string;
  onSaveSettings: (next: GalaoSettings) => void;
  telemetry: NormalizedTelemetry | null;
  theme: ThemeMode;
  onThemeChange: (next: ThemeMode) => void;
  waterPaused: boolean;
  onToggleWaterPaused: () => void;
  onSendCommand: (cmd: Record<string, unknown>) => void;
  onIdentifyDevice: () => void;
  onReconnectMqtt: (overrideSettings?: GalaoSettings) => void;
  onDisconnectMqtt: () => void;
}

const INTERVAL_OPTIONS = [
  { value: "250", label: "250 ms" },
  { value: "500", label: "500 ms" },
  { value: "1000", label: "1000 ms (1 s)" },
  { value: "2000", label: "2000 ms (padrão)" },
  { value: "5000", label: "5000 ms (5 s)" },
  { value: "10000", label: "10000 ms (10 s)" },
] as const;

const THRESHOLD_OPTIONS = [
  { value: "5", label: "Até 5 L (baixo e vazio)" },
  { value: "0", label: "0 L (somente vazio)" },
] as const;

export function SettingsDialog({
  open,
  onOpenChange,
  settings,
  selectedDevice,
  espOnline,
  espMac,
  espWifiSsid,
  espFw,
  onSaveSettings,
  telemetry,
  theme,
  onThemeChange,
  waterPaused,
  onToggleWaterPaused,
  onSendCommand,
  onIdentifyDevice,
  onReconnectMqtt,
  onDisconnectMqtt,
}: SettingsDialogProps) {
  const [brokerUrl, setBrokerUrl] = useState(settings.brokerUrl);
  const [deviceName, setDeviceName] = useState(selectedDevice.name);
  const [topicPrefix, setTopicPrefix] = useState(selectedDevice.topicPrefix);
  const [username, setUsername] = useState(settings.username);
  const [password, setPassword] = useState(settings.password);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [wifiSsidInput, setWifiSsidInput] = useState(espWifiSsid);
  const [wifiPassInput, setWifiPassInput] = useState("");
  const [wifiFeedback, setWifiFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setBrokerUrl(settings.brokerUrl);
      setDeviceName(selectedDevice.name);
      setTopicPrefix(selectedDevice.topicPrefix);
      setUsername(settings.username);
      setPassword(settings.password);
      setWifiSsidInput(espWifiSsid);
      setWifiPassInput("");
      setWifiFeedback(null);
    }
  }, [open, settings, selectedDevice, espWifiSsid]);

  const previewTopics = getTopics(topicPrefix);
  const ledsOn = telemetry ? telemetry.led_mode !== "off" : true;
  const eccEnabled = telemetry ? telemetry.ecc.enabled : true;
  const intervalValue = String(telemetry?.publish_interval_ms ?? 2000);
  const intervalLabel =
    INTERVAL_OPTIONS.find((o) => o.value === intervalValue)?.label ??
    `${intervalValue} ms`;
  const thresholdValue = String(settings.alertThreshold);
  const thresholdLabel =
    THRESHOLD_OPTIONS.find((o) => o.value === thresholdValue)?.label ??
    "Até 5 L (baixo e vazio)";

  const rssiText =
    telemetry && telemetry.rssi ? `RSSI: ${telemetry.rssi} dBm` : "RSSI: --";
  const uptimeText = `Uptime: ${formatUptime(telemetry?.uptime_s ?? 0)}`;

  function handleCopy(key: string, text: string) {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(text).then(() => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1200);
    });
  }

  function handleSubmit(ev: FormEvent) {
    ev.preventDefault();
    const cleanPrefix = sanitizePrefix(topicPrefix);
    const cleanName = deviceName.trim() || selectedDevice.name;
    const nextDevices = settings.devices.map((d) =>
      d.id === selectedDevice.id
        ? { ...d, name: cleanName, topicPrefix: cleanPrefix }
        : d
    );
    const next: GalaoSettings = {
      ...settings,
      brokerUrl: brokerUrl.trim() || PUBLIC_EMQX_BROKER_URL,
      topicPrefix: cleanPrefix,
      devices: nextDevices,
      username: username.trim(),
      password,
    };
    onSaveSettings(next);
    if (cleanName !== selectedDevice.name && espOnline === true) {
      onSendCommand({ device_name: cleanName });
    }
    onOpenChange(false);
    onReconnectMqtt(next);
  }

  function handleEspWifiSubmit(ev: FormEvent) {
    ev.preventDefault();
    const cleanSsid = wifiSsidInput.trim();
    if (!cleanSsid) return;
    onSendCommand({ wifi_ssid: cleanSsid, wifi_pass: wifiPassInput });
    setWifiPassInput("");
    setWifiFeedback(`Wi-Fi "${cleanSsid}" enviado; o ESP32 reiniciará em seguida.`);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        id="mqtt-modal"
        className="no-scrollbar max-h-[88dvh] w-full overflow-y-auto rounded-3xl border border-white/50 bg-white/82 p-6 text-foreground shadow-2xl backdrop-blur-2xl sm:max-w-xl dark:border-white/15 dark:bg-slate-900/86"
      >
        <DialogHeader className="pr-8">
          <DialogTitle className="font-display text-2xl font-medium tracking-tight">
            Configurações
          </DialogTitle>
          <DialogDescription className="text-[15px]">
            Controles remotos de {selectedDevice.name}, aparência e parâmetros do broker MQTT.
          </DialogDescription>
        </DialogHeader>

        <GlassSeparator glassVariant="frosted" />

        {/* Secao 1: Controles da placa e aparencia */}
        <section aria-label="Controles da placa" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg font-medium tracking-tight">
              Controles da placa
            </h3>
            <GlassBadge
              id="esp-metrics-pill"
              glassVariant="subtle"
              className="num px-3 py-1 text-[13px] font-medium"
            >
              {rssiText} / {uptimeText}
            </GlassBadge>
          </div>

          <div className="flex flex-col gap-2.5">
            {/* Chave LEDs da placa */}
            <label
              htmlFor="toggle-leds-power"
              className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-white/40 bg-white/45 px-3.5 py-2.5 dark:border-white/10 dark:bg-white/5"
            >
              <span className="flex flex-col">
                <strong className="text-sm font-medium">LEDs da placa</strong>
                <small id="leds-power-hint" className="text-xs text-muted-foreground">
                  {ledsOn ? "Ligados (automático por nível)" : "Desligados"}
                </small>
              </span>
              <LiquidSwitch
                id="toggle-leds-power"
                checked={ledsOn}
                onCheckedChange={(checked) =>
                  onSendCommand({ led_mode: checked ? "auto" : "off" })
                }
              />
            </label>

            {/* Chave ECC */}
            <label
              htmlFor="toggle-ecc-remote"
              className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-white/40 bg-white/45 px-3.5 py-2.5 dark:border-white/10 dark:bg-white/5"
            >
              <span className="flex flex-col">
                <strong className="text-sm font-medium">Correção ECC</strong>
                <small className="text-xs text-muted-foreground">
                  Corrige leituras fora de sequência
                </small>
              </span>
              <LiquidSwitch
                id="toggle-ecc-remote"
                checked={eccEnabled}
                onCheckedChange={(checked) =>
                  onSendCommand({ ecc_enabled: Boolean(checked) })
                }
              />
            </label>

            {/* Chave Alerta sonoro */}
            <label
              htmlFor="toggle-sound-alert"
              className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-white/40 bg-white/45 px-3.5 py-2.5 dark:border-white/10 dark:bg-white/5"
            >
              <span className="flex flex-col">
                <strong className="text-sm font-medium">
                  Alerta sonoro no navegador
                </strong>
                <small className="text-xs text-muted-foreground">
                  Sinal sonoro ao atingir o limiar
                </small>
              </span>
              <LiquidSwitch
                id="toggle-sound-alert"
                checked={settings.soundEnabled}
                onCheckedChange={(checked) =>
                  onSaveSettings({
                    ...settings,
                    soundEnabled: Boolean(checked),
                  })
                }
              />
            </label>

            {/* Chave Tema escuro/claro */}
            <label
              htmlFor="toggle-dark-mode"
              className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-white/40 bg-white/45 px-3.5 py-2.5 dark:border-white/10 dark:bg-white/5"
            >
              <span className="flex flex-col">
                <strong className="text-sm font-medium">Modo escuro</strong>
                <small className="text-xs text-muted-foreground">
                  {theme === "dark" ? "Tema noturno ativo" : "Tema claro ativo"}
                </small>
              </span>
              <LiquidSwitch
                id="toggle-dark-mode"
                checked={theme === "dark"}
                onCheckedChange={(checked) =>
                  onThemeChange(checked ? "dark" : "light")
                }
              />
            </label>

            {/* Chave Ripple ao clicar */}
            <label
              htmlFor="toggle-ripple-click"
              className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-white/40 bg-white/45 px-3.5 py-2.5 dark:border-white/10 dark:bg-white/5"
            >
              <span className="flex flex-col">
                <strong className="text-sm font-medium">Ripple ao clicar</strong>
                <small className="text-xs text-muted-foreground">
                  Ondulação na água ao clicar na tela
                </small>
              </span>
              <LiquidSwitch
                id="toggle-ripple-click"
                checked={settings.rippleOnClick}
                onCheckedChange={(checked) =>
                  onSaveSettings({
                    ...settings,
                    rippleOnClick: Boolean(checked),
                  })
                }
              />
            </label>

            {/* Chave Ripple ao passar o mouse */}
            <label
              htmlFor="toggle-ripple-hover"
              className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-white/40 bg-white/45 px-3.5 py-2.5 dark:border-white/10 dark:bg-white/5"
            >
              <span className="flex flex-col">
                <strong className="text-sm font-medium">
                  Ripple ao passar o mouse
                </strong>
                <small className="text-xs text-muted-foreground">
                  Rastro líquido contínuo ao mover o cursor
                </small>
              </span>
              <LiquidSwitch
                id="toggle-ripple-hover"
                checked={settings.rippleOnHover}
                onCheckedChange={(checked) =>
                  onSaveSettings({
                    ...settings,
                    rippleOnHover: Boolean(checked),
                  })
                }
              />
            </label>

            {/* Seletores Intervalo e Limiar */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-muted-foreground">
                  Intervalo de telemetria
                </span>
                <GlassSelect
                  glassVariant="clear"
                  value={intervalValue}
                  onValueChange={(val) => {
                    if (val) {
                      onSendCommand({ publish_interval_ms: Number(val) });
                    }
                  }}
                >
                  <GlassSelectTrigger id="select-publish-interval" className="w-full">
                    <SelectValue>{intervalLabel}</SelectValue>
                  </GlassSelectTrigger>
                  <GlassSelectContent>
                    {INTERVAL_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </GlassSelectContent>
                </GlassSelect>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-muted-foreground">
                  Limiar de alerta
                </span>
                <GlassSelect
                  glassVariant="clear"
                  value={thresholdValue}
                  onValueChange={(val) => {
                    const nextThreshold: 0 | 5 = val === "0" ? 0 : 5;
                    onSaveSettings({
                      ...settings,
                      alertThreshold: nextThreshold,
                    });
                  }}
                >
                  <GlassSelectTrigger id="select-alert-threshold" className="w-full">
                    <SelectValue>{thresholdLabel}</SelectValue>
                  </GlassSelectTrigger>
                  <GlassSelectContent>
                    {THRESHOLD_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </GlassSelectContent>
                </GlassSelect>
              </div>
            </div>

            {/* Acoes rapidas da placa */}
            <div className="flex flex-wrap gap-2 pt-1">
              <GlassButton
                id="btn-cmd-identify"
                type="button"
                size="sm"
                glassVariant="clear"
                onClick={onIdentifyDevice}
              >
                Piscar LEDs
              </GlassButton>
              <GlassButton
                id="btn-cmd-refresh"
                type="button"
                size="sm"
                glassVariant="clear"
                onClick={() => onSendCommand({ action: "refresh" })}
              >
                Atualizar agora
              </GlassButton>
              <GlassButton
                id="btn-cmd-reset-ecc"
                type="button"
                size="sm"
                glassVariant="clear"
                onClick={() => onSendCommand({ action: "reset_counters" })}
              >
                Zerar contadores ECC
              </GlassButton>
              <GlassButton
                id="btn-light-toggle"
                type="button"
                size="sm"
                glassVariant="clear"
                onClick={onToggleWaterPaused}
              >
                {waterPaused ? "Retomar água" : "Pausar água"}
              </GlassButton>
              <GlassButton
                id="btn-mqtt-reconnect"
                type="button"
                size="sm"
                glassVariant="clear"
                onClick={() => onReconnectMqtt()}
              >
                Reconectar MQTT
              </GlassButton>
            </div>
          </div>
        </section>

        <GlassSeparator glassVariant="frosted" />

        {/* Secao 2: Wi-Fi e Provisionamento (ESP32) */}
        <section
          aria-label="Wi-Fi e Provisionamento (ESP32)"
          className="flex flex-col gap-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg font-medium tracking-tight">
              Wi-Fi e Provisionamento (ESP32)
            </h3>
            <GlassBadge
              id="esp-prov-meta-pill"
              glassVariant="subtle"
              className="num px-3 py-1 text-[12px] font-medium"
            >
              Wi-Fi: {espWifiSsid || "--"} · MAC: {espMac || "--"}
              {espFw ? ` · FW ${espFw}` : ""}
            </GlassBadge>
          </div>

          <form
            id="esp-wifi-form"
            onSubmit={handleEspWifiSubmit}
            className="flex flex-col gap-2.5"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="input-esp-wifi-ssid"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Novo SSID Wi-Fi (2.4 GHz)
                </label>
                <GlassInput
                  id="input-esp-wifi-ssid"
                  glassVariant="clear"
                  type="text"
                  required
                  value={wifiSsidInput}
                  onChange={(e) => {
                    setWifiSsidInput(e.target.value);
                    if (wifiFeedback) setWifiFeedback(null);
                  }}
                  placeholder="Nome da rede Wi-Fi"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="input-esp-wifi-pass"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Senha do Wi-Fi
                </label>
                <GlassInput
                  id="input-esp-wifi-pass"
                  glassVariant="clear"
                  type="password"
                  autoComplete="off"
                  value={wifiPassInput}
                  onChange={(e) => {
                    setWifiPassInput(e.target.value);
                    if (wifiFeedback) setWifiFeedback(null);
                  }}
                  placeholder="Vazia se rede aberta"
                />
              </div>
            </div>

            {wifiFeedback && (
              <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                {wifiFeedback}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <GlassButton
                id="btn-send-esp-wifi"
                type="submit"
                size="sm"
                glassVariant="clear"
              >
                Trocar Wi-Fi do ESP32
              </GlassButton>
              <GlassButton
                id="btn-open-esp-portal"
                type="button"
                size="sm"
                glassVariant="clear"
                onClick={() => {
                  onSendCommand({ action: "wifi_portal" });
                  setWifiFeedback(
                    "Portal AP solicitado no ESP32 (rede Galao-<MAC> -> 192.168.4.1)."
                  );
                }}
              >
                Abrir portal AP
              </GlassButton>
            </div>
          </form>

          <p className="text-xs text-muted-foreground">
            Modo AP Local (<code className="num">NETWORK_MODE_AP = 1</code>): a ESP32 cria o Wi-Fi{" "}
            <code className="num">Galao-20L</code> (<code className="num">192.168.4.1</code>) sem internet.
            Em modo STA, segure <code className="num">BOOT</code> por 3 s para abrir o portal{" "}
            <code className="num">Galao-&lt;MAC&gt;</code>.
          </p>
        </section>

        <GlassSeparator glassVariant="frosted" />

        {/* Secao 3: Conexao MQTT */}
        <section aria-label="Conexão MQTT" className="flex flex-col gap-3">
          <h3 className="font-display text-lg font-medium tracking-tight">Conexão MQTT</h3>

          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-muted-foreground">
              Atalhos de broker WebSocket
            </span>
            <GlassButtonGroup glassVariant="clear" className="flex-wrap">
              <GlassButton
                type="button"
                size="sm"
                glassVariant="clear"
                onClick={() => setBrokerUrl(PUBLIC_EMQX_BROKER_URL)}
              >
                EMQX público (WSS)
              </GlassButton>
              <GlassButton
                type="button"
                size="sm"
                glassVariant="clear"
                onClick={() => setBrokerUrl("wss://broker.hivemq.com:8884/mqtt")}
              >
                HiveMQ público (WSS)
              </GlassButton>
              <GlassButton
                type="button"
                size="sm"
                glassVariant="clear"
                onClick={() => setBrokerUrl(getDefaultLocalBrokerUrl())}
              >
                Broker local (auto)
              </GlassButton>
              <GlassButton
                type="button"
                size="sm"
                glassVariant="clear"
                onClick={() => setBrokerUrl(LOCAL_AP_BROKER_URL)}
              >
                AP ESP32 (192.168.4.2)
              </GlassButton>
            </GlassButtonGroup>
          </div>

          <form id="mqtt-settings-form" onSubmit={handleSubmit} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="input-broker-url"
                className="text-xs font-medium text-muted-foreground"
              >
                URL WebSocket do broker
              </label>
              <GlassInput
                id="input-broker-url"
                glassVariant="clear"
                type="text"
                required
                value={brokerUrl}
                onChange={(e) => setBrokerUrl(e.target.value)}
                placeholder={PUBLIC_EMQX_BROKER_URL}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="input-device-name"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Nome do galão selecionado
                </label>
                <GlassInput
                  id="input-device-name"
                  glassVariant="clear"
                  type="text"
                  required
                  value={deviceName}
                  onChange={(e) => setDeviceName(e.target.value)}
                  placeholder="Galão Principal"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="input-topic-prefix"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Prefixo dos tópicos
                </label>
                <GlassInput
                  id="input-topic-prefix"
                  glassVariant="clear"
                  type="text"
                  required
                  value={topicPrefix}
                  onChange={(e) => setTopicPrefix(e.target.value)}
                  placeholder="ufpb/embarcados/galao20l"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="input-mqtt-user"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Usuário (opcional)
                </label>
                <GlassInput
                  id="input-mqtt-user"
                  glassVariant="clear"
                  type="text"
                  autoComplete="off"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="input-mqtt-pass"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Senha (opcional)
                </label>
                <GlassInput
                  id="input-mqtt-pass"
                  glassVariant="clear"
                  type="password"
                  autoComplete="off"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            </div>

            {/* Topicos ativos */}
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">
                Tópicos ativos
              </span>
              {(
                [
                  ["telemetry", previewTopics.telemetry],
                  ["status", previewTopics.status],
                  ["cmd", previewTopics.cmd],
                ] as const
              ).map(([key, topicStr]) => (
                <GlassItem
                  key={key}
                  glassVariant="subtle"
                  size="xs"
                  className="rounded-xl px-3 py-1.5"
                >
                  <ItemContent>
                    <ItemTitle className="num text-xs font-normal break-all">
                      {topicStr}
                    </ItemTitle>
                  </ItemContent>
                  <ItemActions>
                    <GlassButton
                      type="button"
                      size="sm"
                      glassVariant="clear"
                      className="h-7 px-2.5 text-xs"
                      onClick={() => handleCopy(key, topicStr)}
                    >
                      {copiedKey === key ? "Copiado" : "Copiar"}
                    </GlassButton>
                  </ItemActions>
                </GlassItem>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <GlassButton
                id="btn-mqtt-disconnect"
                type="button"
                size="sm"
                glassVariant="clear"
                onClick={() => {
                  onDisconnectMqtt();
                  onOpenChange(false);
                }}
              >
                Desconectar
              </GlassButton>
              <div className="flex items-center gap-2">
                <GlassButton
                  id="btn-cancel-modal"
                  type="button"
                  size="sm"
                  glassVariant="clear"
                  onClick={() => onOpenChange(false)}
                >
                  Cancelar
                </GlassButton>
                <GlassButton
                  id="btn-save-mqtt"
                  type="submit"
                  size="sm"
                  glassVariant="liquid-refract"
                  className="bg-primary text-primary-foreground hover:bg-primary/90"
                >
                  Salvar e conectar
                </GlassButton>
              </div>
            </div>
          </form>
        </section>
      </DialogContent>
    </Dialog>
  );
}
