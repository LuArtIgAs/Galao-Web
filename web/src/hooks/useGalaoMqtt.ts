import { useCallback, useEffect, useRef, useState } from "react";
import mqtt, { type MqttClient } from "mqtt";
import {
  DEFAULT_SETTINGS,
  type EventLogEntry,
  type FaultType,
  type GalaoSettings,
  type HistorySample,
  type LogLevel,
  type MqttConnectionState,
  type NormalizedTelemetry,
  type StagePaletteKey,
  type ThemeMode,
  getTopics,
  sanitizePrefix,
} from "@/lib/mqttTypes";

const STORAGE_KEY = "galao_iot_mqtt_settings_v1";
const THEME_STORAGE_KEY = "galao_iot_theme_v1";

function unpackSensors(mask: number): [number, number, number, number] {
  const clean = mask & 0x0f;
  return [
    (clean & 0x01) !== 0 ? 1 : 0,
    (clean & 0x02) !== 0 ? 1 : 0,
    (clean & 0x04) !== 0 ? 1 : 0,
    (clean & 0x08) !== 0 ? 1 : 0,
  ];
}

function packSensors(s1: number, s2: number, s3: number, s4: number): number {
  return (
    (s1 ? 0x01 : 0x00) |
    (s2 ? 0x02 : 0x00) |
    (s3 ? 0x04 : 0x00) |
    (s4 ? 0x08 : 0x00)
  );
}

function levelLabel(levelIndex: number): string {
  switch (levelIndex) {
    case 0:
      return "Vazio (0%)";
    case 1:
      return "Baixo (~25%)";
    case 2:
      return "Médio (~50%)";
    case 3:
      return "Alto (~75%)";
    case 4:
      return "Cheio (100%)";
    default:
      return "Vazio (0%)";
  }
}

export function resolveStageLedKey(
  leds: NormalizedTelemetry["leds"] | null | undefined,
  ledMode: "auto" | "off"
): StagePaletteKey {
  if (!leds || ledMode === "off") return "idle";
  const { red: r, yellow: y, green: g } = leds;
  if (r && !y && !g) return "red";
  if (r && y && !g) return "orange";
  if (!r && y && !g) return "yellow";
  if (!r && y && g) return "lime";
  if (!r && !y && g) return "green";
  return "idle";
}

function normalizeTelemetry(raw: unknown): NormalizedTelemetry | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;

  const rawArr: [number, number, number, number] =
    Array.isArray(obj.sensors_raw) && obj.sensors_raw.length === 4
      ? [
          obj.sensors_raw[0] ? 1 : 0,
          obj.sensors_raw[1] ? 1 : 0,
          obj.sensors_raw[2] ? 1 : 0,
          obj.sensors_raw[3] ? 1 : 0,
        ]
      : unpackSensors(Number(obj.raw_mask) || 0);

  const corrArr: [number, number, number, number] =
    Array.isArray(obj.sensors_corrected) && obj.sensors_corrected.length === 4
      ? [
          obj.sensors_corrected[0] ? 1 : 0,
          obj.sensors_corrected[1] ? 1 : 0,
          obj.sensors_corrected[2] ? 1 : 0,
          obj.sensors_corrected[3] ? 1 : 0,
        ]
      : [rawArr[0], rawArr[1], rawArr[2], rawArr[3]];

  const levelIdx = Math.max(0, Math.min(4, Number(obj.level_index) || 0));
  const volumeLiters = Number.isFinite(Number(obj.volume_liters))
    ? Number(obj.volume_liters)
    : levelIdx * 5;
  const percent = Number.isFinite(Number(obj.percent))
    ? Number(obj.percent)
    : levelIdx * 25;

  const eccObj =
    obj.ecc && typeof obj.ecc === "object"
      ? (obj.ecc as Record<string, unknown>)
      : {};

  const parseFault = (v: unknown): FaultType => {
    const s = String(v);
    if (s === "false_negative" || s === "false_positive") return s;
    return "none";
  };

  const faultTypes: [FaultType, FaultType, FaultType, FaultType] =
    Array.isArray(eccObj.fault_types) && eccObj.fault_types.length === 4
      ? [
          parseFault(eccObj.fault_types[0]),
          parseFault(eccObj.fault_types[1]),
          parseFault(eccObj.fault_types[2]),
          parseFault(eccObj.fault_types[3]),
        ]
      : ["none", "none", "none", "none"];

  const ledsObj =
    obj.leds && typeof obj.leds === "object"
      ? (obj.leds as Record<string, unknown>)
      : {};
  const ledModeStr = obj.led_mode === "off" ? "off" : "auto";

  return {
    volume_liters: volumeLiters,
    percent,
    level_index: levelIdx,
    level_label:
      typeof obj.level_label === "string" && obj.level_label
        ? obj.level_label
        : levelLabel(levelIdx),
    sensors_raw: rawArr,
    sensors_corrected: corrArr,
    raw_mask: Number.isFinite(Number(obj.raw_mask))
      ? Number(obj.raw_mask) & 0x0f
      : packSensors(rawArr[0], rawArr[1], rawArr[2], rawArr[3]),
    corrected_mask: Number.isFinite(Number(obj.corrected_mask))
      ? Number(obj.corrected_mask) & 0x0f
      : packSensors(corrArr[0], corrArr[1], corrArr[2], corrArr[3]),
    leds: {
      red: Boolean(ledsObj.red),
      yellow: Boolean(ledsObj.yellow),
      green: Boolean(ledsObj.green),
    },
    led_mode: ledModeStr,
    ecc: {
      enabled: eccObj.enabled !== undefined ? Boolean(eccObj.enabled) : true,
      was_corrected: Boolean(eccObj.was_corrected),
      sequence_valid:
        eccObj.sequence_valid !== undefined
          ? Boolean(eccObj.sequence_valid)
          : true,
      severity:
        eccObj.severity === "critical" || eccObj.severity === "corrected"
          ? eccObj.severity
          : "none",
      total_corrections: Number(eccObj.total_corrections) || 0,
      fault_types: faultTypes,
      message:
        typeof eccObj.message === "string"
          ? eccObj.message
          : "Telemetria recebida",
    },
    uptime_s: Number(obj.uptime_s) || 0,
    rssi: Number.isFinite(Number(obj.rssi)) ? Number(obj.rssi) : 0,
    publish_interval_ms: Number(obj.publish_interval_ms) || 2000,
  };
}

function loadSettings(): GalaoSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<GalaoSettings>;
    return {
      brokerUrl:
        typeof parsed.brokerUrl === "string" && parsed.brokerUrl.trim()
          ? parsed.brokerUrl.trim()
          : DEFAULT_SETTINGS.brokerUrl,
      topicPrefix: sanitizePrefix(parsed.topicPrefix || ""),
      username: typeof parsed.username === "string" ? parsed.username : "",
      password: typeof parsed.password === "string" ? parsed.password : "",
      alertThreshold: parsed.alertThreshold === 0 ? 0 : 5,
      soundEnabled: Boolean(parsed.soundEnabled),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function loadTheme(): ThemeMode {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

function playAlertTone(enabled: boolean) {
  if (!enabled) return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [660, 520].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.16);
      gain.gain.setValueAtTime(0.08, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.16 + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.15);
    });
  } catch {
    // Ignore browser autoplay restrictions
  }
}

export function useGalaoMqtt() {
  const [settings, setSettings] = useState<GalaoSettings>(loadSettings);
  const [theme, setTheme] = useState<ThemeMode>(loadTheme);
  const [mqttState, setMqttState] = useState<MqttConnectionState>("disconnected");
  const [espOnline, setEspOnline] = useState<boolean | null>(null);
  const [espIp, setEspIp] = useState("");
  const [telemetry, setTelemetry] = useState<NormalizedTelemetry | null>(null);
  const [lastValidLiters, setLastValidLiters] = useState<number | null>(null);
  const [history, setHistory] = useState<HistorySample[]>([]);
  const [eventLog, setEventLog] = useState<EventLogEntry[]>([]);
  const [alertAckForLevel, setAlertAckForLevel] = useState<number | null>(null);
  const [waterPaused, setWaterPaused] = useState<boolean>(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false
  );

  const clientRef = useRef<MqttClient | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const alertAckRef = useRef(alertAckForLevel);
  alertAckRef.current = alertAckForLevel;
  const lastEpisodeKeyRef = useRef<string | null>(null);
  const lastLogSigRef = useRef("");
  const logSeqRef = useRef(1);

  const addLog = useCallback((text: string, level: LogLevel = "info") => {
    const now = new Date();
    const time = [now.getHours(), now.getMinutes(), now.getSeconds()]
      .map((n) => String(n).padStart(2, "0"))
      .join(":");
    const id = logSeqRef.current++;
    setEventLog((prev) => [{ id, time, level, text }, ...prev].slice(0, 80));
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage failures
    }
  }, [theme]);

  const persistSettings = useCallback((next: GalaoSettings) => {
    settingsRef.current = next;
    setSettings(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage failures
    }
  }, []);

  const sendCommand = useCallback(
    (cmdObj: Record<string, unknown>, silentLog = false) => {
      const client = clientRef.current;
      if (!client || !client.connected) {
        addLog("Não foi possível enviar comando: MQTT desconectado.", "warn");
        return;
      }
      const topics = getTopics(settingsRef.current.topicPrefix);
      const json = JSON.stringify(cmdObj);
      client.publish(topics.cmd, json, { qos: 1, retain: false });
      if (!silentLog) {
        addLog("Comando enviado para /cmd: " + json, "info");
      }
    },
    [addLog]
  );

  const disconnectMqtt = useCallback(
    (quiet = false) => {
      if (clientRef.current) {
        try {
          clientRef.current.end(true);
        } catch {
          // Ignore teardown errors
        }
        clientRef.current = null;
      }
      setMqttState("disconnected");
      setEspOnline(null);
      setEspIp("");
      if (!quiet) {
        addLog("Conexão MQTT encerrada.", "info");
      }
    },
    [addLog]
  );

  const connectMqtt = useCallback(
    (overrideSettings?: GalaoSettings) => {
      const activeSettings = overrideSettings ?? settingsRef.current;
      disconnectMqtt(true);
      setMqttState("connecting");
      setEspOnline(null);
      setEspIp("");

      const topics = getTopics(activeSettings.topicPrefix);
      const clientId = "web-galao-" + Math.random().toString(16).slice(2, 10);

      const opts: Record<string, unknown> = {
        clientId,
        clean: true,
        reconnectPeriod: 4000,
        connectTimeout: 8000,
        timerVariant: "native",
      };
      if (activeSettings.username) {
        opts.username = activeSettings.username;
        opts.password = activeSettings.password || "";
      }

      addLog(`Conectando a ${activeSettings.brokerUrl}…`, "info");

      try {
        const client = mqtt.connect(activeSettings.brokerUrl, opts);
        clientRef.current = client;

        client.on("connect", () => {
          setMqttState("connected");
          addLog("Conectado ao broker MQTT.", "ok");
          client.subscribe(
            [topics.telemetry, topics.status],
            { qos: 0 },
            (err) => {
              if (err) {
                addLog(`Erro ao assinar tópicos: ${err.message}`, "err");
              } else {
                addLog(
                  `Inscrito em ${topics.telemetry} e /status.`,
                  "info"
                );
                sendCommand({ action: "refresh" }, true);
              }
            }
          );
        });

        client.on("reconnect", () => {
          setMqttState("connecting");
        });

        client.on("close", () => {
          setMqttState("disconnected");
        });

        client.on("error", (err) => {
          setMqttState("error");
          addLog(
            `Erro MQTT: ${err && err.message ? err.message : "falha na conexão"}`,
            "err"
          );
        });

        client.on("message", (topic, payloadBuffer) => {
          const text = payloadBuffer ? payloadBuffer.toString() : "";
          let parsed: unknown;
          try {
            parsed = JSON.parse(text);
          } catch {
            addLog(`Payload JSON inválido recebido em ${topic}`, "warn");
            return;
          }

          if (topic === topics.status) {
            const st = (parsed ?? {}) as { online?: unknown; ip?: unknown };
            const isOnline = Boolean(st.online);
            const ipStr = typeof st.ip === "string" ? st.ip : "";
            setEspOnline(isOnline);
            setEspIp(ipStr);
            addLog(
              isOnline
                ? `ESP32 conectada (${ipStr || "IP desconhecido"}).`
                : "ESP32 ficou offline (LWT).",
              isOnline ? "ok" : "err"
            );
            return;
          }

          if (topic === topics.telemetry) {
            const t = normalizeTelemetry(parsed);
            if (!t) return;

            setTelemetry(t);
            if (t.ecc.sequence_valid) {
              setLastValidLiters(t.volume_liters);
            }

            setHistory((prev) =>
              [
                ...prev,
                {
                  ts: Date.now(),
                  volumeLiters: t.volume_liters,
                  wasCorrected: t.ecc.was_corrected,
                  severity: t.ecc.severity,
                },
              ].slice(-60)
            );

            const isLow = t.volume_liters <= settingsRef.current.alertThreshold;
            if (!isLow) {
              setAlertAckForLevel(null);
              lastEpisodeKeyRef.current = null;
            } else {
              const epKey = String(t.volume_liters);
              if (lastEpisodeKeyRef.current !== epKey) {
                lastEpisodeKeyRef.current = epKey;
                if (alertAckRef.current !== t.volume_liters) {
                  playAlertTone(settingsRef.current.soundEnabled);
                }
              }
            }

            const sig = [
              t.raw_mask,
              t.corrected_mask,
              t.ecc.severity,
              t.ecc.enabled ? 1 : 0,
              t.led_mode,
            ].join("|");

            if (sig !== lastLogSigRef.current) {
              lastLogSigRef.current = sig;
              if (t.ecc.severity === "critical") {
                addLog(t.ecc.message, "err");
              } else if (t.ecc.was_corrected || !t.ecc.sequence_valid) {
                addLog(t.ecc.message, "warn");
              } else if (isLow) {
                addLog(
                  `Nível crítico: ${t.volume_liters} L (${t.level_label})`,
                  "warn"
                );
              } else {
                addLog(
                  `Nível atualizado: ${t.volume_liters} L (${t.level_label})`,
                  "ok"
                );
              }
            }
          }
        });
      } catch (err) {
        setMqttState("error");
        const msg = err instanceof Error ? err.message : String(err);
        addLog(`Falha ao inicializar cliente MQTT: ${msg}`, "err");
      }
    },
    [addLog, disconnectMqtt, sendCommand]
  );

  useEffect(() => {
    addLog("Painel iniciado. Conectando ao broker MQTT…", "info");
    connectMqtt();
    return () => {
      disconnectMqtt(true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const acknowledgeLowAlert = useCallback(() => {
    if (!telemetry) return;
    setAlertAckForLevel(telemetry.volume_liters);
    addLog(
      `Alerta de nível baixo silenciado para ${telemetry.volume_liters} L.`,
      "info"
    );
  }, [addLog, telemetry]);

  const clearHistory = useCallback(() => setHistory([]), []);
  const clearEventLog = useCallback(() => setEventLog([]), []);

  const stagePaletteKey: StagePaletteKey = resolveStageLedKey(
    telemetry?.leds,
    telemetry?.led_mode ?? "auto"
  );

  return {
    settings,
    persistSettings,
    theme,
    setTheme,
    mqttState,
    espOnline,
    espIp,
    telemetry,
    lastValidLiters,
    history,
    eventLog,
    alertAckForLevel,
    acknowledgeLowAlert,
    clearHistory,
    clearEventLog,
    connectMqtt,
    disconnectMqtt,
    sendCommand,
    stagePaletteKey,
    waterPaused,
    setWaterPaused,
  };
}
