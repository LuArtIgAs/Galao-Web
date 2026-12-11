import http from "node:http";
import net from "node:net";
import os from "node:os";
import { Aedes } from "aedes";
import { WebSocketServer, createWebSocketStream } from "ws";

const TCP_PORT = Number(process.env.MQTT_TCP_PORT || 1883);
const WS_PORT = Number(process.env.MQTT_WS_PORT || 9001);
const WEB_PORT = Number(process.env.VITE_PORT || 5173);
const HOST = process.env.MQTT_BIND_HOST || "0.0.0.0";

function getLocalIPv4Addresses() {
  const nets = os.networkInterfaces();
  const list = [];
  for (const [name, addrs] of Object.entries(nets)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family !== "IPv4" || addr.internal) continue;
      if (addr.address.startsWith("169.254.")) continue;
      list.push({ name, address: addr.address });
    }
  }
  // Prioriza IPs da sub-rede padrao do AP da ESP32 (192.168.4.x)
  list.sort((a, b) => {
    const aAp = a.address.startsWith("192.168.4.") ? 0 : 1;
    const bAp = b.address.startsWith("192.168.4.") ? 0 : 1;
    return aAp - bAp;
  });
  return list;
}

const broker = await Aedes.createBroker();

broker.on("clientReady", (client) => {
  console.log(`[MQTT] Cliente conectado: ${client?.id || "desconhecido"}`);
});

broker.on("clientDisconnect", (client) => {
  console.log(`[MQTT] Cliente desconectado: ${client?.id || "desconhecido"}`);
});

broker.on("clientError", (client, err) => {
  console.warn(
    `[MQTT] Erro no cliente ${client?.id || "desconhecido"}: ${err?.message || err}`
  );
});

const tcpServer = net.createServer((socket) => {
  socket.on("error", () => {
    // Evita queda do processo por reset abrupto de socket TCP (ex.: ESP32 reiniciando)
  });
  broker.handle(socket);
});

const httpServer = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Galao 20L MQTT WebSocket Broker ativo.\n");
});

const wsServer = new WebSocketServer({ server: httpServer });

wsServer.on("connection", (ws, req) => {
  const stream = createWebSocketStream(ws);

  // Aedes v2 chama conn.read(null) uma unica vez por evento 'readable';
  // quando o cliente WebSocket envia um pacote MQTT em multiplos frames
  // no mesmo tick, read(null) do Node retorna apenas o primeiro chunk.
  // Drenar os chunks pendentes garante entrega completa ao parser do Aedes.
  const origRead = stream.read.bind(stream);
  stream.read = (size) => {
    if (size !== undefined && size !== null) {
      return origRead(size);
    }
    const first = origRead();
    if (first === null || stream.readableLength === 0) {
      return first;
    }
    const chunks = [first];
    let next = origRead();
    while (next !== null) {
      chunks.push(next);
      next = origRead();
    }
    return Buffer.concat(chunks);
  };

  ws.on("error", () => {
    stream.destroy();
  });
  stream.on("error", () => {
    ws.terminate();
  });
  broker.handle(stream, req);
});

function handleListenError(label, port) {
  return (err) => {
    if (err && err.code === "EADDRINUSE") {
      console.error(
        `[MQTT] Erro: a porta ${port} (${label}) ja esta em uso (verifique se o Mosquitto ou outro broker ja esta rodando).`
      );
    } else {
      console.error(`[MQTT] Erro ao iniciar ${label} na porta ${port}:`, err);
    }
    process.exit(1);
  };
}

tcpServer.on("error", handleListenError("TCP", TCP_PORT));
httpServer.on("error", handleListenError("WebSocket", WS_PORT));

await Promise.all([
  new Promise((resolve) => tcpServer.listen(TCP_PORT, HOST, resolve)),
  new Promise((resolve) => httpServer.listen(WS_PORT, HOST, resolve)),
]);

const ips = getLocalIPv4Addresses();
const espSubnetIp = ips.find((entry) => entry.address.startsWith("192.168.4."));

console.log("====================================================================");
console.log("  Broker MQTT Local (Galao 20L - Modo AP ESP32)");
console.log(`  TCP (ESP32)     : mqtt://${HOST}:${TCP_PORT}`);
console.log(`  WebSocket (Web) : ws://${HOST}:${WS_PORT}`);
if (espSubnetIp) {
  console.log(
    `  Rede AP ESP32   : ${espSubnetIp.address} (${espSubnetIp.name})`
  );
  console.log(`  Abrir nos cel.  : http://${espSubnetIp.address}:${WEB_PORT}/`);
  console.log(`  Broker Web      : ws://${espSubnetIp.address}:${WS_PORT}`);
} else if (ips.length > 0) {
  console.log("  Interfaces IPv4 detectadas (conecte no Wi-Fi 'Galao-20L' da ESP32):");
  for (const entry of ips) {
    console.log(`    - ${entry.address} (${entry.name})`);
  }
}
console.log("====================================================================");

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log("\n[MQTT] Encerrando broker local...");
  wsServer.close();
  httpServer.close();
  tcpServer.close();
  broker.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 1500).unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
