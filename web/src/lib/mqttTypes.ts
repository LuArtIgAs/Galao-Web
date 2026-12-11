export type FaultType = "none" | "false_negative" | "false_positive";
export type EccSeverity = "none" | "corrected" | "critical";
export type StagePaletteKey =
  | "idle"
  | "red"
  | "orange"
  | "yellow"
  | "lime"
  | "green";
export type MqttConnectionState =
  | "disconnected"
  | "connecting"
  | "connected"
  | "error";
export type LogLevel = "ok" | "warn" | "err" | "info";
export type ThemeMode = "light" | "dark";

export interface GalaoDevice {
  id: string;
  name: string;
  topicPrefix: string;
}

export interface GalaoSettings {
  brokerUrl: string;
  topicPrefix: string;
  username: string;
  password: string;
  alertThreshold: 0 | 5;
  soundEnabled: boolean;
  rippleOnClick: boolean;
  rippleOnHover: boolean;
  devices: GalaoDevice[];
  selectedDeviceId: string;
}

export interface NormalizedTelemetry {
  volume_liters: number;
  percent: number;
  level_index: number;
  level_label: string;
  sensors_raw: [number, number, number, number];
  sensors_corrected: [number, number, number, number];
  raw_mask: number;
  corrected_mask: number;
  leds: {
    red: boolean;
    yellow: boolean;
    green: boolean;
  };
  led_mode: "auto" | "off";
  ecc: {
    enabled: boolean;
    was_corrected: boolean;
    sequence_valid: boolean;
    severity: EccSeverity;
    total_corrections: number;
    fault_types: [FaultType, FaultType, FaultType, FaultType];
    message: string;
  };
  uptime_s: number;
  rssi: number;
  publish_interval_ms: number;
}

export interface HistorySample {
  ts: number;
  volumeLiters: number;
  wasCorrected: boolean;
  severity: EccSeverity;
}

export interface EventLogEntry {
  id: number;
  time: string;
  level: LogLevel;
  text: string;
}

export interface DeviceRuntimeState {
  espOnline: boolean | null;
  espIp: string;
  espName: string;
  espMac: string;
  espWifiSsid: string;
  espFw: string;
  telemetry: NormalizedTelemetry | null;
  lastValidLiters: number | null;
  history: HistorySample[];
  eventLog: EventLogEntry[];
  alertAckForLevel: number | null;
  lastAlertEpisodeKey: string | null;
  lastLoggedSignature: string;
}

export interface DiscoveredDevice {
  topicPrefix: string;
  online: boolean;
  ip: string;
  name: string;
  mac: string;
  wifiSsid: string;
  fw: string;
}

export const LOCAL_AP_BROKER_URL = "ws://192.168.4.2:9001";
export const PUBLIC_EMQX_BROKER_URL = "wss://broker.emqx.io:8084/mqtt";

function isPrivateNetworkHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (
    h === "localhost" ||
    h === "127.0.0.1" ||
    h === "::1" ||
    h === "[::1]" ||
    h.endsWith(".local")
  ) {
    return true;
  }
  if (h.startsWith("192.168.") || h.startsWith("10.")) return true;
  const m172 = h.match(/^172\.(\d+)\./);
  if (m172) {
    const second = Number(m172[1]);
    return second >= 16 && second <= 31;
  }
  return false;
}

export function getDefaultLocalBrokerUrl(): string {
  if (typeof window !== "undefined" && window.location.hostname) {
    if (
      window.location.protocol === "http:" &&
      isPrivateNetworkHost(window.location.hostname)
    ) {
      return `ws://${window.location.hostname}:9001`;
    }
    return PUBLIC_EMQX_BROKER_URL;
  }
  return LOCAL_AP_BROKER_URL;
}

export const DEFAULT_DEVICE: GalaoDevice = {
  id: "galao-1",
  name: "Galão Principal",
  topicPrefix: "ufpb/embarcados/galao20l",
};

export const DEFAULT_SETTINGS: GalaoSettings = {
  brokerUrl: getDefaultLocalBrokerUrl(),
  topicPrefix: DEFAULT_DEVICE.topicPrefix,
  username: "",
  password: "",
  alertThreshold: 5,
  soundEnabled: false,
  rippleOnClick: true,
  rippleOnHover: false,
  devices: [DEFAULT_DEVICE],
  selectedDeviceId: DEFAULT_DEVICE.id,
};

export const SENSOR_GPIOS = ["GPIO 4", "GPIO 5", "GPIO 6", "GPIO 7"] as const;
export const SENSOR_LABELS = [
  "S1 (5 L, 25%)",
  "S2 (10 L, 50%)",
  "S3 (15 L, 75%)",
  "S4 (20 L, 100%)",
] as const;

export function createEmptyDeviceState(): DeviceRuntimeState {
  return {
    espOnline: null,
    espIp: "",
    espName: "",
    espMac: "",
    espWifiSsid: "",
    espFw: "",
    telemetry: null,
    lastValidLiters: null,
    history: [],
    eventLog: [],
    alertAckForLevel: null,
    lastAlertEpisodeKey: null,
    lastLoggedSignature: "",
  };
}

export function sanitizePrefix(prefix: string): string {
  if (!prefix || !prefix.trim()) {
    return DEFAULT_DEVICE.topicPrefix;
  }
  return prefix.trim().replace(/^\/+|\/+$/g, "");
}

export function getParentNamespace(prefix: string): string | null {
  const parts = sanitizePrefix(prefix)
    .split("/")
    .filter(Boolean);
  if (parts.length < 3) return null;
  return parts.slice(0, -1).join("/");
}

export function getTopics(prefix: string) {
  const clean = sanitizePrefix(prefix);
  return {
    telemetry: `${clean}/telemetry`,
    status: `${clean}/status`,
    cmd: `${clean}/cmd`,
  };
}

export function formatUptime(totalSec: number): string {
  const s = Math.max(0, Math.floor(Number(totalSec) || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return [hrs, mins, secs].map((v) => String(v).padStart(2, "0")).join(":");
}

export function formatBitsSpaced(arr: readonly number[]): string {
  return arr.map((v) => (v ? "1" : "0")).join(" ");
}
