import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import mqtt, { type MqttClient } from "mqtt";
import {
  DEFAULT_DEVICE,
  DEFAULT_SETTINGS,
  type DeviceRuntimeState,
  type DiscoveredDevice,
  type FaultType,
  type GalaoDevice,
  type GalaoSettings,
  type LogLevel,
  type MqttConnectionState,
  type NormalizedTelemetry,
  type StagePaletteKey,
  type ThemeMode,
  createEmptyDeviceState,
  getDefaultLocalBrokerUrl,
  getParentNamespace,
  getTopics,
  sanitizePrefix,
} from "@/lib/mqttTypes";

const STORAGE_KEY = "galao_iot_mqtt_settings_v2";
const LEGACY_STORAGE_KEY = "galao_iot_mqtt_settings_v1";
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

function normalizeDevicesList(
  rawDevices: unknown,
  fallbackPrefix: string
): GalaoDevice[] {
  const seenIds = new Set<string>();
  const clean: GalaoDevice[] = [];
  if (Array.isArray(rawDevices)) {
    for (const item of rawDevices) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      const id =
        typeof obj.id === "string" && obj.id.trim()
          ? obj.id.trim()
          : `galao-${clean.length + 1}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      const name =
        typeof obj.name === "string" && obj.name.trim()
          ? obj.name.trim()
          : `Galão ${clean.length + 1}`;
      const prefix = sanitizePrefix(
        typeof obj.topicPrefix === "string" ? obj.topicPrefix : ""
      );
      clean.push({ id, name, topicPrefix: prefix });
    }
  }
  if (clean.length === 0) {
    clean.push({
      id: DEFAULT_DEVICE.id,
      name: DEFAULT_DEVICE.name,
      topicPrefix: sanitizePrefix(fallbackPrefix),
    });
  }
  return clean;
}

function loadSettings(): GalaoSettings {
  const defaultBrokerUrl = getDefaultLocalBrokerUrl();
  try {
    const rawV2 = localStorage.getItem(STORAGE_KEY);
    const rawLegacy = rawV2 ? null : localStorage.getItem(LEGACY_STORAGE_KEY);
    const raw = rawV2 ?? rawLegacy;
    if (!raw) {
      return {
        ...DEFAULT_SETTINGS,
        brokerUrl: defaultBrokerUrl,
        devices: [{ ...DEFAULT_DEVICE }],
      };
    }
    const parsed = JSON.parse(raw) as Partial<GalaoSettings>;
    const legacyPrefix = sanitizePrefix(parsed.topicPrefix || "");
    const devices = normalizeDevicesList(parsed.devices, legacyPrefix);
    const selected =
      devices.find((d) => d.id === parsed.selectedDeviceId) || devices[0];

    const brokerUrl =
      rawV2 && typeof parsed.brokerUrl === "string" && parsed.brokerUrl.trim()
        ? parsed.brokerUrl.trim()
        : defaultBrokerUrl;

    return {
      brokerUrl,
      topicPrefix: selected.topicPrefix,
      username: rawV2 && typeof parsed.username === "string" ? parsed.username : "",
      password: rawV2 && typeof parsed.password === "string" ? parsed.password : "",
      alertThreshold: parsed.alertThreshold === 0 ? 0 : 5,
      soundEnabled: Boolean(parsed.soundEnabled),
      rippleOnClick:
        typeof parsed.rippleOnClick === "boolean"
          ? parsed.rippleOnClick
          : DEFAULT_SETTINGS.rippleOnClick,
      rippleOnHover:
        typeof parsed.rippleOnHover === "boolean"
          ? parsed.rippleOnHover
          : DEFAULT_SETTINGS.rippleOnHover,
      devices,
      selectedDeviceId: selected.id,
    };
  } catch {
    return {
      ...DEFAULT_SETTINGS,
      brokerUrl: defaultBrokerUrl,
      devices: [{ ...DEFAULT_DEVICE }],
    };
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

function buildDesiredTopics(devices: readonly GalaoDevice[]): string[] {
  const topics = new Set<string>();
  const parents = new Set<string>();
  for (const d of devices) {
    const t = getTopics(d.topicPrefix);
    topics.add(t.telemetry);
    topics.add(t.status);
    const parent = getParentNamespace(d.topicPrefix);
    if (parent) parents.add(`${parent}/+/status`);
  }
  for (const p of parents) topics.add(p);
  return Array.from(topics);
}

function formatNowTime(): string {
  const now = new Date();
  return [now.getHours(), now.getMinutes(), now.getSeconds()]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

export function useGalaoMqtt() {
  const [settings, setSettings] = useState<GalaoSettings>(loadSettings);
  const [theme, setTheme] = useState<ThemeMode>(loadTheme);
  const [mqttState, setMqttState] = useState<MqttConnectionState>("disconnected");
  const [deviceStates, setDeviceStates] = useState<
    Record<string, DeviceRuntimeState>
  >(() => {
    const initial: Record<string, DeviceRuntimeState> = {};
    for (const d of settings.devices) {
      initial[d.id] = createEmptyDeviceState();
    }
    return initial;
  });
  const [discoveredDevices, setDiscoveredDevices] = useState<
    DiscoveredDevice[]
  >([]);
  const [waterPaused, setWaterPaused] = useState<boolean>(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false
  );

  const clientRef = useRef<MqttClient | null>(null);
  const subscribedTopicsRef = useRef<Set<string>>(new Set());
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const logSeqRef = useRef(1);

  const selectedDevice = useMemo(
    () =>
      settings.devices.find((d) => d.id === settings.selectedDeviceId) ||
      settings.devices[0],
    [settings.devices, settings.selectedDeviceId]
  );

  const activeState =
    deviceStates[selectedDevice.id] || createEmptyDeviceState();

  const addLogToDevices = useCallback(
    (deviceIds: readonly string[], text: string, level: LogLevel = "info") => {
      if (deviceIds.length === 0) return;
      const time = formatNowTime();
      setDeviceStates((prev) => {
        const next = { ...prev };
        for (const id of deviceIds) {
          const cur = next[id] || createEmptyDeviceState();
          const entry = { id: logSeqRef.current++, time, level, text };
          next[id] = {
            ...cur,
            eventLog: [entry, ...cur.eventLog].slice(0, 80),
          };
        }
        return next;
      });
    },
    []
  );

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

  const persistSettings = useCallback((nextInput: GalaoSettings) => {
    const devices = normalizeDevicesList(
      nextInput.devices,
      nextInput.topicPrefix
    );
    const selected =
      devices.find((d) => d.id === nextInput.selectedDeviceId) || devices[0];
    const next: GalaoSettings = {
      ...nextInput,
      devices,
      selectedDeviceId: selected.id,
      topicPrefix: selected.topicPrefix,
    };

    settingsRef.current = next;
    setSettings(next);

    setDeviceStates((prev) => {
      const updated: Record<string, DeviceRuntimeState> = {};
      for (const d of next.devices) {
        updated[d.id] = prev[d.id] || createEmptyDeviceState();
      }
      return updated;
    });

    const registeredPrefixes = new Set(
      next.devices.map((d) => sanitizePrefix(d.topicPrefix))
    );
    setDiscoveredDevices((prev) =>
      prev.filter((item) => !registeredPrefixes.has(item.topicPrefix))
    );

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage failures
    }
  }, []);

  const syncSubscriptions = useCallback(
    (devices: readonly GalaoDevice[]) => {
      const client = clientRef.current;
      if (!client || !client.connected) return;

      const desired = new Set(buildDesiredTopics(devices));
      const toRemove: string[] = [];
      const toAdd: string[] = [];

      for (const topic of subscribedTopicsRef.current) {
        if (!desired.has(topic)) toRemove.push(topic);
      }
      for (const topic of desired) {
        if (!subscribedTopicsRef.current.has(topic)) toAdd.push(topic);
      }

      if (toRemove.length > 0) {
        client.unsubscribe(toRemove);
        for (const t of toRemove) subscribedTopicsRef.current.delete(t);
      }

      if (toAdd.length > 0) {
        client.subscribe(toAdd, { qos: 0 }, (err) => {
          if (err) {
            addLogToDevices(
              [settingsRef.current.selectedDeviceId],
              `Erro ao assinar tópicos: ${err.message}`,
              "err"
            );
            return;
          }
          for (const t of toAdd) subscribedTopicsRef.current.add(t);

          // Solicita estado atual aos dispositivos recem-assinados
          const addedPrefixes = new Set<string>();
          for (const t of toAdd) {
            if (t.endsWith("/telemetry") && !t.includes("+")) {
              addedPrefixes.add(t.slice(0, -"/telemetry".length));
            }
          }
          for (const prefix of addedPrefixes) {
            client.publish(
              `${prefix}/cmd`,
              JSON.stringify({ action: "refresh" }),
              { qos: 1, retain: false }
            );
          }
        });
      }
    },
    [addLogToDevices]
  );

  useEffect(() => {
    syncSubscriptions(settings.devices);
  }, [settings.devices, syncSubscriptions]);

  const sendCommandToPrefix = useCallback(
    (
      topicPrefix: string,
      cmdObj: Record<string, unknown>,
      logDeviceId?: string,
      silentLog = false
    ) => {
      const client = clientRef.current;
      const targetLogId = logDeviceId || settingsRef.current.selectedDeviceId;
      if (!client || !client.connected) {
        addLogToDevices(
          [targetLogId],
          "Não foi possível enviar comando: MQTT desconectado.",
          "warn"
        );
        return false;
      }
      const topics = getTopics(topicPrefix);
      const json = JSON.stringify(cmdObj);
      client.publish(topics.cmd, json, { qos: 1, retain: false });
      if (!silentLog) {
        addLogToDevices([targetLogId], `Comando enviado para /cmd: ${json}`, "info");
      }
      return true;
    },
    [addLogToDevices]
  );

  const sendCommand = useCallback(
    (cmdObj: Record<string, unknown>, silentLog = false) => {
      const activeId = settingsRef.current.selectedDeviceId;
      const activeDev =
        settingsRef.current.devices.find((d) => d.id === activeId) ||
        settingsRef.current.devices[0];
      sendCommandToPrefix(activeDev.topicPrefix, cmdObj, activeDev.id, silentLog);
    },
    [sendCommandToPrefix]
  );

  const identifyDevice = useCallback(
    (topicPrefix: string, deviceId?: string) => {
      const targetLogId = deviceId || settingsRef.current.selectedDeviceId;
      const sent = sendCommandToPrefix(
        topicPrefix,
        { action: "identify" },
        targetLogId,
        true
      );
      if (sent) {
        addLogToDevices(
          [targetLogId],
          `Comando piscar LEDs (5 s) enviado para ${sanitizePrefix(topicPrefix)}.`,
          "info"
        );
      }
    },
    [addLogToDevices, sendCommandToPrefix]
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
      subscribedTopicsRef.current.clear();
      setMqttState("disconnected");
      setDeviceStates((prev) => {
        const next: Record<string, DeviceRuntimeState> = {};
        for (const id of Object.keys(prev)) {
          next[id] = { ...prev[id], espOnline: null, espIp: "" };
        }
        return next;
      });
      if (!quiet) {
        addLogToDevices(
          [settingsRef.current.selectedDeviceId],
          "Conexão MQTT encerrada.",
          "info"
        );
      }
    },
    [addLogToDevices]
  );

  const connectMqtt = useCallback(
    (overrideSettings?: GalaoSettings) => {
      const activeSettings = overrideSettings ?? settingsRef.current;
      disconnectMqtt(true);
      setMqttState("connecting");
      setDiscoveredDevices([]);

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

      addLogToDevices(
        activeSettings.devices.map((d) => d.id),
        `Conectando a ${activeSettings.brokerUrl}…`,
        "info"
      );

      try {
        const client = mqtt.connect(activeSettings.brokerUrl, opts);
        clientRef.current = client;

        client.on("connect", () => {
          setMqttState("connected");
          subscribedTopicsRef.current.clear();
          const allIds = settingsRef.current.devices.map((d) => d.id);
          addLogToDevices(allIds, "Conectado ao broker MQTT.", "ok");
          syncSubscriptions(settingsRef.current.devices);
        });

        client.on("reconnect", () => {
          setMqttState("connecting");
        });

        client.on("close", () => {
          setMqttState("disconnected");
        });

        client.on("error", (err) => {
          setMqttState("error");
          const msg = err && err.message ? err.message : "falha na conexão";
          addLogToDevices(
            [settingsRef.current.selectedDeviceId],
            `Erro MQTT: ${msg}`,
            "err"
          );
        });

        client.on("message", (topic, payloadBuffer) => {
          const text = payloadBuffer ? payloadBuffer.toString() : "";
          let parsed: unknown;
          try {
            parsed = JSON.parse(text);
          } catch {
            addLogToDevices(
              [settingsRef.current.selectedDeviceId],
              `Payload JSON inválido recebido em ${topic}`,
              "warn"
            );
            return;
          }

          if (topic.endsWith("/status")) {
            const cleanPrefix = sanitizePrefix(
              topic.slice(0, -"/status".length)
            );
            const st = (parsed ?? {}) as {
              online?: unknown;
              ip?: unknown;
              name?: unknown;
              device_name?: unknown;
              mac?: unknown;
              wifi_ssid?: unknown;
              fw?: unknown;
            };
            const isOnline = Boolean(st.online);
            const ipStr = typeof st.ip === "string" ? st.ip : "";
            const nameStr =
              typeof st.name === "string" && st.name.trim()
                ? st.name.trim()
                : typeof st.device_name === "string" && st.device_name.trim()
                  ? st.device_name.trim()
                  : "";
            const macStr = typeof st.mac === "string" ? st.mac.trim() : "";
            const wifiSsidStr =
              typeof st.wifi_ssid === "string" ? st.wifi_ssid.trim() : "";
            const fwStr = typeof st.fw === "string" ? st.fw.trim() : "";

            const matched = settingsRef.current.devices.filter(
              (d) => sanitizePrefix(d.topicPrefix) === cleanPrefix
            );

            if (matched.length === 0) {
              setDiscoveredDevices((prev) => {
                const exists = prev.find((x) => x.topicPrefix === cleanPrefix);
                if (!isOnline && !exists) return prev;
                const entry: DiscoveredDevice = {
                  topicPrefix: cleanPrefix,
                  online: isOnline,
                  ip: ipStr,
                  name: nameStr || exists?.name || "",
                  mac: macStr || exists?.mac || "",
                  wifiSsid: wifiSsidStr || exists?.wifiSsid || "",
                  fw: fwStr || exists?.fw || "",
                };
                if (!exists) return [...prev, entry];
                return prev.map((x) =>
                  x.topicPrefix === cleanPrefix ? entry : x
                );
              });
              return;
            }

            const time = formatNowTime();
            const logText = isOnline
              ? `ESP32 conectada (${ipStr || "IP desconhecido"}).`
              : "ESP32 ficou offline (LWT).";
            const level: LogLevel = isOnline ? "ok" : "err";

            setDeviceStates((prev) => {
              const next = { ...prev };
              for (const dev of matched) {
                const cur = next[dev.id] || createEmptyDeviceState();
                const entry = {
                  id: logSeqRef.current++,
                  time,
                  level,
                  text: logText,
                };
                next[dev.id] = {
                  ...cur,
                  espOnline: isOnline,
                  espIp: ipStr || (isOnline ? cur.espIp : ""),
                  espName: nameStr || cur.espName,
                  espMac: macStr || cur.espMac,
                  espWifiSsid: wifiSsidStr || cur.espWifiSsid,
                  espFw: fwStr || cur.espFw,
                  eventLog: [entry, ...cur.eventLog].slice(0, 80),
                };
              }
              return next;
            });
            return;
          }

          if (topic.endsWith("/telemetry")) {
            const cleanPrefix = sanitizePrefix(
              topic.slice(0, -"/telemetry".length)
            );
            const matched = settingsRef.current.devices.filter(
              (d) => sanitizePrefix(d.topicPrefix) === cleanPrefix
            );
            if (matched.length === 0) return;

            const t = normalizeTelemetry(parsed);
            if (!t) return;

            const threshold = settingsRef.current.alertThreshold;
            const isLow = t.volume_liters <= threshold;
            const sig = [
              t.raw_mask,
              t.corrected_mask,
              t.ecc.severity,
              t.ecc.enabled ? 1 : 0,
              t.led_mode,
            ].join("|");
            const time = formatNowTime();

            let shouldBeep = false;

            setDeviceStates((prev) => {
              const next = { ...prev };
              for (const dev of matched) {
                const cur = next[dev.id] || createEmptyDeviceState();
                let nextAck = cur.alertAckForLevel;
                let nextEpKey = cur.lastAlertEpisodeKey;

                if (!isLow) {
                  nextAck = null;
                  nextEpKey = null;
                } else {
                  const epKey = String(t.volume_liters);
                  if (cur.lastAlertEpisodeKey !== epKey) {
                    nextEpKey = epKey;
                    if (
                      cur.alertAckForLevel !== t.volume_liters &&
                      dev.id === settingsRef.current.selectedDeviceId
                    ) {
                      shouldBeep = true;
                    }
                  }
                }

                let nextLog = cur.eventLog;
                let nextSig = cur.lastLoggedSignature;
                if (sig !== cur.lastLoggedSignature) {
                  nextSig = sig;
                  let msg = `Nível atualizado: ${t.volume_liters} L (${t.level_label})`;
                  let lvl: LogLevel = "ok";
                  if (t.ecc.severity === "critical") {
                    msg = t.ecc.message;
                    lvl = "err";
                  } else if (t.ecc.was_corrected || !t.ecc.sequence_valid) {
                    msg = t.ecc.message;
                    lvl = "warn";
                  } else if (isLow) {
                    msg = `Nível crítico: ${t.volume_liters} L (${t.level_label})`;
                    lvl = "warn";
                  }
                  nextLog = [
                    { id: logSeqRef.current++, time, level: lvl, text: msg },
                    ...cur.eventLog,
                  ].slice(0, 80);
                }

                next[dev.id] = {
                  ...cur,
                  telemetry: t,
                  lastValidLiters: t.ecc.sequence_valid
                    ? t.volume_liters
                    : cur.lastValidLiters,
                  history: [
                    ...cur.history,
                    {
                      ts: Date.now(),
                      volumeLiters: t.volume_liters,
                      wasCorrected: t.ecc.was_corrected,
                      severity: t.ecc.severity,
                    },
                  ].slice(-60),
                  alertAckForLevel: nextAck,
                  lastAlertEpisodeKey: nextEpKey,
                  lastLoggedSignature: nextSig,
                  eventLog: nextLog,
                };
              }
              return next;
            });

            if (shouldBeep) {
              playAlertTone(settingsRef.current.soundEnabled);
            }
          }
        });
      } catch (err) {
        setMqttState("error");
        const msg = err instanceof Error ? err.message : String(err);
        addLogToDevices(
          [settingsRef.current.selectedDeviceId],
          `Falha ao inicializar cliente MQTT: ${msg}`,
          "err"
        );
      }
    },
    [addLogToDevices, disconnectMqtt, syncSubscriptions]
  );

  useEffect(() => {
    addLogToDevices(
      [settingsRef.current.selectedDeviceId],
      "Painel iniciado. Conectando ao broker MQTT…",
      "info"
    );
    connectMqtt();
    return () => {
      disconnectMqtt(true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectDevice = useCallback(
    (id: string) => {
      const target = settingsRef.current.devices.find((d) => d.id === id);
      if (!target) return;
      persistSettings({
        ...settingsRef.current,
        selectedDeviceId: target.id,
        topicPrefix: target.topicPrefix,
      });
    },
    [persistSettings]
  );

  const addDevice = useCallback(
    (nameInput: string, prefixInput: string): { ok: boolean; error?: string } => {
      const cleanName = nameInput.trim();
      const rawPrefix = prefixInput.trim().replace(/^\/+|\/+$/g, "");
      if (!cleanName) {
        return { ok: false, error: "Informe um nome para o galão." };
      }
      if (!rawPrefix || rawPrefix.includes("+") || rawPrefix.includes("#")) {
        return {
          ok: false,
          error: "Prefixo MQTT inválido (sem wildcards + ou #).",
        };
      }
      const duplicate = settingsRef.current.devices.some(
        (d) => sanitizePrefix(d.topicPrefix) === rawPrefix
      );
      if (duplicate) {
        return {
          ok: false,
          error: "Já existe um galão cadastrado com esse prefixo.",
        };
      }
      const newDev: GalaoDevice = {
        id: `galao-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        name: cleanName,
        topicPrefix: rawPrefix,
      };
      persistSettings({
        ...settingsRef.current,
        devices: [...settingsRef.current.devices, newDev],
        selectedDeviceId: newDev.id,
        topicPrefix: newDev.topicPrefix,
      });
      return { ok: true };
    },
    [persistSettings]
  );

  const updateDevice = useCallback(
    (id: string, patch: { name?: string; topicPrefix?: string }) => {
      const nextDevices = settingsRef.current.devices.map((d) => {
        if (d.id !== id) return d;
        return {
          ...d,
          name:
            typeof patch.name === "string" && patch.name.trim()
              ? patch.name.trim()
              : d.name,
          topicPrefix:
            typeof patch.topicPrefix === "string" && patch.topicPrefix.trim()
              ? sanitizePrefix(patch.topicPrefix)
              : d.topicPrefix,
        };
      });
      const sel =
        nextDevices.find(
          (d) => d.id === settingsRef.current.selectedDeviceId
        ) || nextDevices[0];
      persistSettings({
        ...settingsRef.current,
        devices: nextDevices,
        selectedDeviceId: sel.id,
        topicPrefix: sel.topicPrefix,
      });
    },
    [persistSettings]
  );

  const removeDevice = useCallback(
    (id: string) => {
      if (settingsRef.current.devices.length <= 1) return;
      const filtered = settingsRef.current.devices.filter((d) => d.id !== id);
      const nextSelected =
        settingsRef.current.selectedDeviceId === id
          ? filtered[0]
          : filtered.find(
              (d) => d.id === settingsRef.current.selectedDeviceId
            ) || filtered[0];
      persistSettings({
        ...settingsRef.current,
        devices: filtered,
        selectedDeviceId: nextSelected.id,
        topicPrefix: nextSelected.topicPrefix,
      });
    },
    [persistSettings]
  );

  const acknowledgeLowAlert = useCallback(() => {
    const devId = settingsRef.current.selectedDeviceId;
    const t = deviceStates[devId]?.telemetry;
    if (!t) return;
    setDeviceStates((prev) => {
      const cur = prev[devId] || createEmptyDeviceState();
      return {
        ...prev,
        [devId]: {
          ...cur,
          alertAckForLevel: t.volume_liters,
        },
      };
    });
    addLogToDevices(
      [devId],
      `Alerta de nível baixo silenciado para ${t.volume_liters} L.`,
      "info"
    );
  }, [addLogToDevices, deviceStates]);

  const clearHistory = useCallback(() => {
    const devId = settingsRef.current.selectedDeviceId;
    setDeviceStates((prev) => {
      const cur = prev[devId] || createEmptyDeviceState();
      return { ...prev, [devId]: { ...cur, history: [] } };
    });
  }, []);

  const clearEventLog = useCallback(() => {
    const devId = settingsRef.current.selectedDeviceId;
    setDeviceStates((prev) => {
      const cur = prev[devId] || createEmptyDeviceState();
      return { ...prev, [devId]: { ...cur, eventLog: [] } };
    });
  }, []);

  const stagePaletteKey: StagePaletteKey = resolveStageLedKey(
    activeState.telemetry?.leds,
    activeState.telemetry?.led_mode ?? "auto"
  );

  return {
    settings,
    persistSettings,
    theme,
    setTheme,
    mqttState,
    devices: settings.devices,
    selectedDevice,
    selectedDeviceId: selectedDevice.id,
    deviceStates,
    discoveredDevices,
    selectDevice,
    addDevice,
    updateDevice,
    removeDevice,
    espOnline: activeState.espOnline,
    espIp: activeState.espIp,
    espName: activeState.espName,
    espMac: activeState.espMac,
    espWifiSsid: activeState.espWifiSsid,
    espFw: activeState.espFw,
    telemetry: activeState.telemetry,
    lastValidLiters: activeState.lastValidLiters,
    history: activeState.history,
    eventLog: activeState.eventLog,
    alertAckForLevel: activeState.alertAckForLevel,
    acknowledgeLowAlert,
    clearHistory,
    clearEventLog,
    connectMqtt,
    disconnectMqtt,
    sendCommand,
    identifyDevice,
    stagePaletteKey,
    waterPaused,
    setWaterPaused,
  };
}
