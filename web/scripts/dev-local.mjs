import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, "..");
const brokerScript = path.join(__dirname, "mqtt-broker.mjs");
const viteBin = path.join(webRoot, "node_modules", "vite", "bin", "vite.js");
const webPort = process.env.VITE_PORT || "5173";

const children = [];
let exiting = false;

function startProcess(label, args) {
  const child = spawn(process.execPath, args, {
    cwd: webRoot,
    stdio: "inherit",
    env: process.env,
  });

  child.on("exit", (code, signal) => {
    if (exiting) return;
    exiting = true;
    const reason = signal ? `sinal ${signal}` : `codigo ${code ?? 0}`;
    console.log(`[dev:local] ${label} encerrado (${reason}). Parando demais processos...`);
    for (const c of children) {
      if (c !== child && !c.killed) {
        c.kill("SIGTERM");
      }
    }
    process.exit(code ?? 0);
  });

  children.push(child);
  return child;
}

startProcess("Broker MQTT", [brokerScript]);
startProcess("Vite", [viteBin, "--host", "--port", webPort]);

function handleSignal(sig) {
  if (exiting) return;
  exiting = true;
  for (const c of children) {
    if (!c.killed) {
      c.kill(sig);
    }
  }
  setTimeout(() => process.exit(0), 1500).unref();
}

process.on("SIGINT", () => handleSignal("SIGINT"));
process.on("SIGTERM", () => handleSignal("SIGTERM"));
