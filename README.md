# Monitoramento IoT de Galão de Água (20 L) — ESP32-S3 + MQTT + ECC

Sistema completo de monitoramento de nível para galão de água de 20 litros com **4 sensores capacitivos sem contato (XKC-Y25-V)** na placa **ESP32-S3-DevKit**, equipado com:

- **Firmware C++ com Filtragem Temporal (Debounce) e Código de Correção de Erros (ECC) Sequencial**: corrige automaticamente leituras fora de sequência causadas por falsos negativos (ex.: `S1=1, S2=0, S3=1, S4=0` → `S2` preenchido para `15 L`) ou falsos positivos isolados, mantendo os LEDs locais funcionando mesmo offline.
- **Comunicação MQTT Bidirecional**: publicação de telemetria em JSON, detecção de presença via *Last Will and Testament* (LWT) e controle remoto de LEDs, ECC e intervalo de envio em tempo real (somente dados reais da placa).
- **Dashboard Web (`web/`)**: aplicação em **React + Vite + TypeScript + Tailwind CSS v4** utilizando os componentes *liquid glass* da **`glasscn`**, tipografia **`Bricolage Grotesque`** e **`DM Sans`**, plano de fundo fluido WebGL 1 colorido dinamicamente pelos LEDs da placa (com *ripples* ativados por clique e suporte a modos claro e escuro), visualização centralizada do galão de 20 L com marcadores externos em vidro líquido (`20 L` a `5 L`), transição de scroll em palco único com entrada diagonal dos cards (**Sensores e correção ECC** e **Histórico de volume**) e *parallax* 3D multi-camadas reativo ao cursor, registro de eventos recolhível, botão de configurações no canto superior direito e indicador único de status MQTT/ESP32 no canto inferior direito.
- **Documentação e Relatórios (`relatorios/`)**: especificação inicial e relatório semanal consolidado da etapa MQTT/ECC em Markdown e PDF.

---

## Estrutura do Projeto

```text
Embarcados/
├── README.md                                  # Este guia
├── relatorios/
│   ├── Briefing.md                            # Especificação técnica do projeto
│   ├── relatorio_semanal_final-1.pdf          # Relatório base da etapa anterior
│   ├── relatorio_semanal_mqtt_ecc.md          # Relatório técnico da fase MQTT + ECC
│   └── relatorio_semanal_mqtt_ecc.pdf         # Versão PDF do relatório MQTT + ECC
├── firmware/
│   └── galao_iot_mqtt/
│       ├── galao_iot_mqtt.ino                 # Sketch principal (ESP32-S3 + Wi-Fi + MQTT)
│       ├── config.example.h                   # Template de credenciais Wi-Fi/MQTT, pinagem e tempos (copiar para config.h)
│       ├── error_correction.h                 # Debouncer temporal + Motor ECC (C++11 puro)
│       └── cmd_parser.h                       # Parser JSON leve para comandos /cmd
├── web/
│   ├── package.json                           # Dependências e scripts Vite/React/Tailwind v4
│   ├── components.json                        # Configuração do registry oficial @glasscn
│   ├── vite.config.mts                        # Configuração Vite + alias @ -> ./src
│   ├── tsconfig.json                          # Configuração TypeScript do projeto
│   ├── tsconfig.app.json                      # Configuração TypeScript da aplicação
│   ├── index.html                             # Ponto de entrada e fontes Bricolage/DM Sans
│   ├── ecc.js                                 # Espelho JS do motor ECC (testes de paridade)
│   └── src/
│       ├── App.tsx                            # Estágio único de scroll-parallax + modais
│       ├── main.tsx                           # Mount da aplicação React
│       ├── index.css                          # Tokens de cor, tema claro/escuro e scroll oculto
│       ├── hooks/
│       │   └── useGalaoMqtt.ts                # Cliente MQTT (WSS), estado, histórico e log
│       ├── lib/
│       │   ├── mqttTypes.ts                   # Tipos, constantes de tópicos e utilitários
│       │   ├── glass-variants.ts              # Variantes liquid glass (glasscn)
│       │   └── utils.ts                       # Helper cn()
│       └── components/
│           ├── WaterRefractBackground.tsx     # Fundo WebGL 1 fluido/cáusticas com ripple no clique
│           ├── GallonHero.tsx                 # Galão 20 L centralizado + marcadores externos + alertas
│           ├── DetailsSheet.tsx               # Cards ECC (canto inf. esq.) e Histórico (canto sup. dir.)
│           ├── TiltParallaxCard.tsx           # Parallax 3D multi-camadas reativo ao mouse
│           ├── HistoryChart.tsx               # Gráfico temporal Canvas do volume em litros
│           ├── FloatingChrome.tsx             # Engrenagem de Configurações e orb de status MQTT/ESP32
│           ├── SettingsDialog.tsx             # Modal de controles da placa, tema e broker MQTT
│           └── ui/                            # Componentes shadcn + glasscn instalados via CLI
└── tests/
    ├── test_ecc.cpp                           # Testes unitários C++ (80 transições + parser)
    └── test_parity.js                         # Teste de paridade 1:1 entre C++ e JS
```

---

## Pinagem do Hardware (`ESP32-S3-DevKit`)

| Componente | Função | GPIO |
| --- | --- | --- |
| Sensor 1 (`IN_PIN_1`) | Base — 5 L (25%) | `GPIO 4` (`INPUT_PULLDOWN`) |
| Sensor 2 (`IN_PIN_2`) | Médio-baixo — 10 L (50%) | `GPIO 5` (`INPUT_PULLDOWN`) |
| Sensor 3 (`IN_PIN_3`) | Médio-alto — 15 L (75%) | `GPIO 6` (`INPUT_PULLDOWN`) |
| Sensor 4 (`IN_PIN_4`) | Topo — 20 L (100%) | `GPIO 7` (`INPUT_PULLDOWN`) |
| LEDs Vermelhos (×3) | Nível baixo / vazio | `GPIO 47` *(ver nota abaixo)* |
| LEDs Amarelos (×3) | Nível baixo / médio / alto | `GPIO 38` |
| LEDs Verdes (×3) | Nível alto / cheio | `GPIO 1` |

> **Nota sobre o LED Vermelho (`GPIO 47` vs `GPIO 48`)**: No relatório base (`relatorios/relatorio_semanal_final-1.pdf`), a tabela de montagem cita `GPIO 48` enquanto o código-rascunho utiliza `GPIO 47`. O arquivo `firmware/galao_iot_mqtt/config.h` usa `OUT_VERMELHO = 47` por padrão; caso sua protoboard esteja ligada no pino 48, basta alterar essa constante em `config.h`.

---

## Configuração do Firmware (Arduino IDE)

1. Instale o suporte à placa **ESP32** (Espressif Systems) no Gerenciador de Placas da Arduino IDE e selecione **ESP32S3 Dev Module** (com *USB CDC On Boot* habilitado se usar o USB nativo para o Monitor Serial a `115200` baud).
2. Instale apenas a biblioteca **`PubSubClient`** (por Nick O'Leary) no Gerenciador de Bibliotecas.
   - *Observação*: o firmware já configura `mqttClient.setBufferSize(1024)` porque os payloads JSON de telemetria ultrapassam o limite padrão de 256 bytes do `PubSubClient`.
3. Copie `firmware/galao_iot_mqtt/config.example.h` para `firmware/galao_iot_mqtt/config.h`.
   - **Modo AP Local (padrão em `config.example.h`, `NETWORK_MODE_AP 1`):** a ESP32 cria o próprio Wi-Fi **`Galao-20L`** (senha `galao1234`, IP `192.168.4.1`) sem precisar de internet, e conecta no broker MQTT rodando no notebook (`AP_MQTT_HOST` = `192.168.4.2:1883`, com *auto-scan* automático de `192.168.4.2` a `192.168.4.6` caso o notebook receba outro IP).
   - **Modo STA tradicional (`NETWORK_MODE_AP 0`):** edite `WIFI_SSID`, `WIFI_PASSWORD`, `MQTT_HOST` e `MQTT_TOPIC_PREFIX` para usar um roteador/hotspot com internet.
4. Compile e grave `firmware/galao_iot_mqtt/galao_iot_mqtt.ino` na ESP32-S3.

---

## Lógica de Correção de Erros (ECC) Sequencial

Como os 4 sensores estão montados em alturas crescentes (`S1` na base até `S4` no topo), fisicamente só existem **5 palavras-código válidas**:

| Nível | Volume | `[S1 S2 S3 S4]` | Máscara | Vermelho | Amarelo | Verde |
| --- | --- | --- | --- | --- | --- | --- |
| 0 — Vazio | 0 L (0%) | `0 0 0 0` | `0x00` | Aceso | Apagado | Apagado |
| 1 — Baixo | 5 L (25%) | `1 0 0 0` | `0x01` | Aceso | Aceso | Apagado |
| 2 — Médio | 10 L (50%) | `1 1 0 0` | `0x03` | Apagado | Aceso | Apagado |
| 3 — Alto | 15 L (75%) | `1 1 1 0` | `0x07` | Apagado | Aceso | Aceso |
| 4 — Cheio | 20 L (100%) | `1 1 1 1` | `0x0F` | Apagado | Apagado | Aceso |

Antes do ECC espacial, o firmware aplica um **debouncer temporal de maioria (3 de 5 amostras a cada 40 ms ≈ 200 ms)** para eliminar ruídos transitórios. Em seguida, o motor `WaterLevelECC` trata todas as 16 combinações possíveis de 4 bits:

| Bruto `[S1 S2 S3 S4]` | Hex | Saída ECC `[S1 S2 S3 S4]` | Nível | Severidade | Diagnóstico |
| --- | --- | --- | --- | --- | --- |
| `0000` | `0x00` | `0000` | 0 L | `none` | Leitura sequencial válida |
| `1000` | `0x01` | `1000` | 5 L | `none` | Leitura sequencial válida |
| `1100` | `0x03` | `1100` | 10 L | `none` | Leitura sequencial válida |
| `1110` | `0x07` | `1110` | 15 L | `none` | Leitura sequencial válida |
| `1111` | `0x0F` | `1111` | 20 L | `none` | Leitura sequencial válida |
| `1010` | `0x05` | `1110` | 15 L | `corrected` | **S2 Falso Negativo** (lacuna interna preenchida) |
| `1101` | `0x0B` | `1111` | 20 L | `corrected` | **S3 Falso Negativo** (lacuna interna preenchida) |
| `1011` | `0x0D` | `1111` | 20 L | `corrected` | **S2 Falso Negativo** (distância Hamming 1) |
| `0111` | `0x0E` | `1111` | 20 L | `corrected` | **S1 Falso Negativo** (distância Hamming 1) |
| `0110` | `0x06` | `1110` | 15 L | `corrected` | **S1 Falso Negativo** (distância Hamming 1) |
| `0010` | `0x04` | `0000` | 0 L | `corrected` | **S3 Falso Positivo** isolado rejeitado |
| `0001` | `0x08` | `0000` | 0 L | `corrected` | **S4 Falso Positivo** isolado rejeitado |
| `1001` | `0x09` | `1000` | 5 L | `corrected` | **S4 Falso Positivo** rejeitado |
| `0100` | `0x02` | `1100` ou `0000` | 10 L / 0 L | `corrected` | Empate: `10 L` se último válido ≥ 2; senão `0 L` (fail-safe) |
| `0101` | `0x0A` | `0000` / `1100` / `1111` | 0 / 10 / 20 L | `critical` | Falha dupla crítica (mais próximo do último válido; empate favorece menor nível) |
| `0011` | `0x0C` | `1111` ou `0000` | 20 L / 0 L | `critical` | Falha dupla crítica (`20 L` se último válido ≥ 3; senão `0 L`) |

---

## Contrato de Tópicos MQTT

Prefixo padrão configurável: `ufpb/embarcados/galao20l`

1. **`<prefixo>/telemetry`** *(ESP32 → Web, `retain=true`)*:
   ```json
   {
     "volume_liters": 15,
     "percent": 75,
     "level_index": 3,
     "level_label": "Alto (~75%)",
     "low_alert": false,
     "empty_alert": false,
     "sensors_raw": [1, 0, 1, 0],
     "sensors_corrected": [1, 1, 1, 0],
     "raw_mask": 5,
     "corrected_mask": 7,
     "leds": { "red": 0, "yellow": 1, "green": 1 },
     "led_mode": "auto",
     "ecc": {
       "enabled": true,
       "was_corrected": true,
       "sequence_valid": false,
       "severity": "corrected",
       "total_corrections": 1,
       "fault_types": ["none", "false_negative", "none", "none"],
       "message": "ECC corrigiu S2(FN): [1010] -> [1110] (15 L)"
     },
     "uptime_s": 124,
     "rssi": -58,
     "publish_interval_ms": 2000
   }
   ```

2. **`<prefixo>/status`** *(ESP32 → Web, LWT `retain=true`)*:
   - Online: `{"online":true,"ip":"192.168.1.45","rssi":-58,"fw":"2.0.0"}`
   - Offline (LWT): `{"online":false}`

3. **`<prefixo>/cmd`** *(Web → ESP32)*:
   Aceita atualizações parciais ou completas:
   ```json
   {
     "led_mode": "off",
     "ecc_enabled": true,
     "publish_interval_ms": 1000,
     "action": "refresh"
   }
   ```
   Valores suportados pelo firmware (na interface web, os LEDs usam a chave única `"auto"` / `"off"`):
   - `led_mode`: `"auto"`, `"off"`, `"manual"`
   - `action`: `"refresh"`, `"reset_counters"`
   - `publish_interval_ms`: inteiro limitado entre `250` e `60000` ms

---

## Publicação no GitHub Pages vs. Execução Local

O painel web é publicado automaticamente via `.github/workflows/pages.yml` (`web/dist/`) com padrão **EMQX público (`wss://broker.emqx.io:8084/mqtt`)**:

- **GitHub Pages (`https://...`):** exige broker com TLS (`wss://`), pois navegadores bloqueiam WebSocket sem criptografia (`ws://`, *mixed content*). Use com a ESP32 em modo STA (`NETWORK_MODE_AP 0`) conectada à internet.
- **Modo AP Local / Broker local (`ws://`):** não funciona pelo GitHub Pages (sem internet e sem TLS). Para usar o broker local na porta `9001`, rode o painel localmente em **HTTP** seguindo o passo a passo abaixo.

> Para ativar no GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

---

## Como Rodar em Modo AP Local (ESP32 como Roteador + Broker Local no Notebook)

Neste modo, **não é necessária internet** nem hotspot de celular: a própria ESP32 cria a rede Wi-Fi e o notebook hospeda o painel web e o broker MQTT local (TCP `1883` + WebSocket `9001`).

1. **Grave o firmware** com `NETWORK_MODE_AP 1` (padrão em `config.example.h`) na ESP32-S3. Ela criará a rede Wi-Fi **`Galao-20L`** (senha: `galao1234`, IP da ESP32: `192.168.4.1`).
2. **Conecte o notebook primeiro** no Wi-Fi **`Galao-20L`** (assim ele normalmente recebe o IP `192.168.4.2`).
3. **Libere as portas no Firewall do Windows** (execute uma única vez no PowerShell **como Administrador**):
   ```powershell
   New-NetFirewallRule -DisplayName "Galao IoT Local (Vite + MQTT)" -Direction Inbound -Protocol TCP -LocalPort 5173,1883,9001 -Action Allow
   ```
   *(Opcionalmente, defina o perfil da rede `Galao-20L` como **Privado** nas Configurações do Windows.)*
4. **Instale as dependências e suba o Broker MQTT local + Vite** em um único comando:
   ```powershell
   cd web
   npm install
   npm run dev:local
   ```
   - O terminal exibirá o IP do notebook na rede da ESP32 (ex.: `192.168.4.2`) e o endereço pronto para abrir nos celulares (`http://192.168.4.2:5173/`).
   - *Alternativa com Eclipse Mosquitto*: se preferir usar o Mosquitto instalado na máquina em vez do broker Node embutido, rode `mosquitto -c broker/mosquitto.conf -v` em um terminal e `npm run dev` em `web/` no outro.
5. **Conecte os celulares** no Wi-Fi **`Galao-20L`** (senha `galao1234`). Se o celular avisar *"Sem conexão com a internet"*, toque em **"Manter conectado"**.
6. **Acesse o painel** pelo navegador em **HTTP** no notebook (`http://localhost:5173/`) ou nos celulares (`http://192.168.4.2:5173/` — ou o IP exibido no terminal). Como o padrão do painel é **EMQX público (WSS)**, abra **Configurações → Conexão MQTT**, clique em **Broker local (auto)** (`ws://<host>:9001`) e em **Salvar e conectar**.

---

## Como Rodar e Fazer Build da Interface Web

1. Entre na pasta `web/` e instale as dependências (apenas na primeira vez ou após alterações em pacotes):
   ```powershell
   cd web
   npm install
   ```
2. **Modo local completo (Broker MQTT embutido + Vite)** — portas `1883` (TCP), `9001` (WS) e `5173` (Web):
   ```powershell
   npm run dev:local
   ```
   *(Ou separadamente: `npm run broker` em um terminal e `npm run dev` no outro.)*
3. **Build de produção e visualização** (checagem TypeScript `tsc -b` + empacotamento `vite build` em `web/dist/`):
   ```powershell
   npm run build
   npm run preview
   ```
4. **Uso do painel**:
   - A tela inicial exibe o galão centralizado, marcadores externos e leitura em tempo real conectada automaticamente a `wss://broker.emqx.io:8084/mqtt` no prefixo `ufpb/embarcados/galao20l`.
   - Passe o cursor sobre a **bolinha de status no canto inferior direito** para ver o estado do MQTT e da ESP32 (`Online`/`Offline`/`IP`).
   - Clique no ícone de **Configurações** (canto superior direito) para alternar LEDs da placa, ECC, taxa de telemetria, modo claro/escuro e parâmetros do broker.
   - Role a página para baixo para deslizar os cards **Sensores e correção ECC** e **Histórico de volume** sobre o fundo suavemente borrado e interagir com o *parallax* 3D e o botão **Mostrar registro de eventos**.

---

## Executando os Testes Automatizados

Os testes validam o motor ECC em C++, o debouncer temporal, o parser de comandos `/cmd`, a paridade 1:1 com `web/ecc.js` (em todas as **80 transições** possíveis e 5 níveis de LEDs) e o build completo da interface React/TypeScript:

```powershell
# Testes unitários C++ e paridade com JS (a partir da raiz do repositório)
g++ -std=c++11 -Wall -Wextra -Werror tests/test_ecc.cpp -o tests/test_ecc.exe
.\tests\test_ecc.exe
node --check web/ecc.js
node tests/test_parity.js

# Checagem TypeScript e build da interface Web
cd web
npm run build
```
