<div align="center">

**UNIVERSIDADE FEDERAL DA PARAÍBA**  
**CENTRO DE INFORMÁTICA**  
**CURSO DE ENGENHARIA DA COMPUTAÇÃO**

</div>

**DISCIPLINA:**  
SISTEMAS EMBARCADOS I

**DISCENTES:**  
EDUARDO ASFURI CARVALHO  
IGOR DA COSTA GOUVEIA  
LUCAS HENRIQUE VIEIRA DA SILVA  
PEDRO HENRIQUE ARAUJO DE CARVALHO

**DOCENTE:**  
VERONICA MARIA LIMA SILVA

<div align="center">

### Relatório Semanal: Comunicação MQTT, Correção de Erros e Monitoramento Remoto

JOÃO PESSOA  
24 de novembro de 2026

</div>

---

## 1. Introdução

No relatório anterior (*Integração final do circuito e Estrutura*, 12 de novembro de 2026), o sistema de monitoramento de nível para galão de água de 20 litros realizava a leitura dos quatro sensores capacitivos **XKC-Y25-V** na placa **ESP32-S3-DevKit**, indicando cinco faixas de volume (`0 L` a `20 L`) localmente pelos três grupos de LEDs e pela porta serial, além de contar com a base mecânica de suporte invertido. Naquele documento, definiu-se como próximo passo enviar as medições pelo Wi-Fi para uma aplicação remota com alerta de nível baixo e aprimorar o tratamento de leituras fora de sequência.

Esta etapa apresenta as melhorias implementadas para tornar o sistema conectado via **MQTT**:

- **Comunicação MQTT bidirecional**: envio contínuo de telemetria em JSON, monitoramento de presença da placa via *Last Will and Testament* (LWT) e recebimento de comandos remotos;
- **Confiabilidade da telemetria**: filtragem temporal por maioria (*debouncing*) e Código de Correção de Erros (ECC) sequencial para evitar que ruídos ou falhas individuais de sensores gerem leituras erradas na rede;
- **Monitoramento e controle remoto**: painel em tempo real exibindo volume, status individual dos sensores, alertas de reposição, diagnóstico ECC e controle remoto de parâmetros da placa (incluindo chave para ligar ou desligar os LEDs físicos).

---

## 2. Arquitetura de Comunicação MQTT

A comunicação entre a placa embarcada e o cliente de monitoramento utiliza o padrão *publish/subscribe* sobre o protocolo **MQTT**, desacoplando o hardware da interface de visualização:

```text
+-----------------------+       TCP :1883        +--------------------+       WSS :8084        +------------------------+
|   ESP32-S3-DevKit     |  ===================>  |   Broker MQTT      |  ===================>  |  Aplicação de          |
|  Sensores + ECC/LEDs  |  <===================  | (broker.emqx.io)   |  <===================  |  Monitoramento Remoto  |
+-----------------------+   /telemetry, /status  +--------------------+         /cmd           +------------------------+
                                  e /cmd
```

- **Operação não-bloqueante**: a leitura dos sensores e o acionamento dos LEDs locais operam de forma independente da rede, mantendo o controle físico ativo mesmo durante quedas temporárias de Wi-Fi ou de conexão com o broker;
- **Mensagens retidas (`retain = true`)**: tanto a última telemetria quanto o status de presença ficam armazenados no broker, garantindo que qualquer cliente que se conecte receba o estado mais recente de imediato;
- **Detecção de presença via LWT**: ao conectar ao broker, a ESP32-S3 registra um *Last Will and Testament* no tópico de status (`{"online":false}`), permitindo identificar automaticamente quedas abruptas de energia ou rede.

### 2.1 Tópicos e Contrato JSON

Todos os tópicos operam sob o prefixo configurável `ufpb/embarcados/galao20l`:

| Tópico | Fluxo | Retenção / QoS | Finalidade |
| --- | --- | --- | --- |
| `<prefixo>/telemetry` | ESP32 → Cliente | `retain = true`, QoS `0` | Telemetria completa com volume (`0` a `20 L`), percentual, vetores bruto e corrigido dos 4 sensores, estado dos LEDs, diagnóstico ECC, `uptime_s` e `rssi`. |
| `<prefixo>/status` | ESP32 → Cliente | `retain = true`, QoS `1` | Estado de presença da placa: publica `{"online":true,"ip":"...","rssi":...,"fw":"2.0.0"}` na conexão e `{"online":false}` via LWT em caso de perda de conexão. |
| `<prefixo>/cmd` | Cliente → ESP32 | `retain = false`, QoS `1` | Comandos remotos em JSON para alternar `led_mode` (`"auto"` / `"off"`), habilitar/desabilitar ECC (`ecc_enabled`), ajustar `publish_interval_ms` e acionar `action` (`"refresh"` / `"reset_counters"`). |

Exemplo de payload publicado em `ufpb/embarcados/galao20l/telemetry`:

```json
{
  "volume_liters": 0,
  "percent": 0,
  "level_index": 0,
  "level_label": "Vazio (0%)",
  "low_alert": true,
  "empty_alert": true,
  "sensors_raw": [0, 0, 0, 0],
  "sensors_corrected": [0, 0, 0, 0],
  "raw_mask": 0,
  "corrected_mask": 0,
  "leds": { "red": 1, "yellow": 0, "green": 0 },
  "led_mode": "auto",
  "ecc": {
    "enabled": true,
    "was_corrected": false,
    "sequence_valid": true,
    "severity": "none",
    "total_corrections": 0,
    "fault_types": ["none", "none", "none", "none"],
    "message": "Leitura sequencial valida [0000] - 0 L (Vazio (0%))"
  },
  "uptime_s": 565,
  "rssi": -60,
  "publish_interval_ms": 2000
}
```

Exemplo de comandos aceitos em `ufpb/embarcados/galao20l/cmd` (podendo ser enviados em conjunto ou individualmente):

```json
{
  "led_mode": "off",
  "ecc_enabled": true,
  "publish_interval_ms": 1000,
  "action": "refresh"
}
```

---

## 3. Confiabilidade da Telemetria: Filtragem e Correção de Erros (ECC)

Para evitar que oscilações elétricas ou falhas pontuais de um sensor produzam alertas falsos ou saltos no nível reportado via MQTT, a aquisição de dados passou a contar com duas camadas de proteção antes da publicação.

### 3.1 Filtragem Temporal e Envio Orientado a Eventos

- **Amostragem e votação majoritária**: os quatro sensores são lidos a cada `40 ms` em uma janela deslizante de `5` amostras (`200 ms`). Um sensor só muda de estado após concordância de pelo menos `3` das `5` amostras, eliminando picos transitórios;
- **Publicação imediata e periódica**: qualquer alteração relevante no nível corrigido, na máscara bruta, no diagnóstico ECC ou no estado dos LEDs dispara uma publicação MQTT imediata. Em regime estável, a placa envia atualizações periódicas a cada `2000 ms` (configurável remotamente entre `250 ms` e `60 000 ms`).

### 3.2 Código de Correção de Erros (ECC) Sequencial

Como os sensores `S1` (5 L), `S2` (10 L), `S3` (15 L) e `S4` (20 L) estão dispostos verticalmente de baixo para cima, apenas **5 padrões binários monotônicos** são fisicamente válidos dentre os 16 possíveis: `0000` (0 L), `1000` (5 L), `1100` (10 L), `1110` (15 L) e `1111` (20 L), na ordem `[S1 S2 S3 S4]`.

As demais 11 combinações são resolvidas pelo algoritmo de correção antes do envio ao broker, registrando no objeto `ecc` da telemetria se houve correção, a severidade (`none`, `corrected` ou `critical`), o tipo de falha por sensor (`false_negative` ou `false_positive`) e o total acumulado de eventos corrigidos (sem incrementar repetidamente enquanto a mesma falha persistir):

| Bruto `[S1 S2 S3 S4]` | Hex | Saída ECC `[S1 S2 S3 S4]` | Volume | Severidade | Diagnóstico Enviado via MQTT |
| --- | --- | --- | --- | --- | --- |
| `0000` | `0x00` | `0000` | 0 L | `none` | Leitura sequencial válida (Vazio) |
| `1000` | `0x01` | `1000` | 5 L | `none` | Leitura sequencial válida (Baixo) |
| `1100` | `0x03` | `1100` | 10 L | `none` | Leitura sequencial válida (Médio) |
| `1110` | `0x07` | `1110` | 15 L | `none` | Leitura sequencial válida (Alto) |
| `1111` | `0x0F` | `1111` | 20 L | `none` | Leitura sequencial válida (Cheio) |
| `1010` | `0x05` | `1110` | 15 L | `corrected` | `S2` falso negativo (lacuna interna preenchida) |
| `1101` | `0x0B` | `1111` | 20 L | `corrected` | `S3` falso negativo (lacuna interna preenchida) |
| `1011` | `0x0D` | `1111` | 20 L | `corrected` | `S2` falso negativo (distância de Hamming 1) |
| `0111` | `0x0E` | `1111` | 20 L | `corrected` | `S1` falso negativo (distância de Hamming 1) |
| `0110` | `0x06` | `1110` | 15 L | `corrected` | `S1` falso negativo (distância de Hamming 1) |
| `0010` | `0x04` | `0000` | 0 L | `corrected` | `S3` falso positivo isolado rejeitado |
| `0001` | `0x08` | `0000` | 0 L | `corrected` | `S4` falso positivo isolado rejeitado |
| `1001` | `0x09` | `1000` | 5 L | `corrected` | `S4` falso positivo rejeitado |
| `0100` | `0x02` | `1100` / `0000` | 10 L / 0 L | `corrected` | Empate: `10 L` se último válido $\ge 2$; senão `0 L` |
| `0101` | `0x0A` | `0000` / `1100` / `1111` | 0 / 10 / 20 L | `critical` | Falha dupla crítica (mais próximo do último válido) |
| `0011` | `0x0C` | `1111` / `0000` | 20 L / 0 L | `critical` | Falha dupla crítica (`20 L` se último válido $\ge 3$; senão `0 L`) |

O envio de `{"ecc_enabled": false}` no tópico `/cmd` também permite desativar a correção remotamente para fins de inspeção bruta dos sensores, mantendo a sinalização de sequência inconsistente na telemetria.

---

## 4. Monitoramento e Controle Remoto via MQTT

A interface de monitoramento conecta-se diretamente ao broker via MQTT sobre WebSockets (`wss://`), exibindo exclusivamente os dados reais recebidos da placa física e destacando o nível atual do reservatório:

- **Tela principal de medição em tempo real**: ocupa toda a janela com o galão de 20 litros centralizado e o volume em destaque (`L` e `%`), além do status de conexão MQTT e presença da placa via LWT (`Online` com endereço IP) no canto superior esquerdo. O fundo da tela assume dinamicamente a cor do LED ativo na placa (por exemplo, tonalidade vermelha no estado crítico/vazio, âmbar no nível baixo e verde nos níveis adequados), acompanhado de barra de alerta para reposição (`<= 5 L` ou `0 L`);
- **Menu de Configurações e controles via `/cmd`**: acessível pelo botão de engrenagem no canto superior direito, reúne os parâmetros do broker (endereço, prefixo de tópicos e credenciais), dados da placa (`RSSI` e `Uptime`) e os comandos remotos enviados em JSON para a ESP32-S3: **chave única para ligar ou desligar os LEDs físicos da placa** (`"auto"` / `"off"`), ativação/desativação do ECC, ajuste do intervalo de publicação da telemetria, solicitação de atualização imediata (`"refresh"`) e zeragem dos contadores de falhas (`"reset_counters"`);
- **Painel secundário de Sensores, ECC e Histórico**: ao rolar a página principal para baixo, um painel secundário sobrepõe a visualização inicial apresentando a tabela diagnóstica de cada sensor (`S4` a `S1`) com comparação entre leitura bruta e saída corrigida pelo ECC, contagem acumulada de correções, gráfico histórico do volume com limiar de alerta e marcação de falhas ECC, além do botão **Mostrar registro de eventos** para expandir ou ocultar o log cronológico das leituras e comandos enviados.

![Tela principal conectada ao vivo à ESP32-S3 via MQTT](C:/Users/Asfuri/.gemini/antigravity/brain/cf22e127-f3a2-4a63-86d7-2d8c71bb4a5d/browser_evidence/34c29ef1-936f-4a63-86d7-2d8c71bb4a5d/final_step_2.png)

*Figura 1: Tela principal conectada ao vivo à ESP32-S3 (`IP 192.168.1.238`) via MQTT, exibindo a medição centralizada (`0 L`), o alerta de galão vazio, o fundo colorido conforme o LED ativo (vermelho) e o botão de configurações no canto superior direito.*

![Painel de sensores, correção ECC, histórico de volume e controle de registro de eventos](C:/Users/Asfuri/.gemini/antigravity/brain/cf22e127-f3a2-4a63-86d7-2d8c71bb4a5d/browser_evidence/34c29ef1-936f-4a63-86d7-2d8c71bb4a5d/final_step_10.png)

*Figura 2: Painel secundário sobreposto após rolagem da tela principal, apresentando o diagnóstico por sensor (`S4` a `S1`), o gráfico histórico de volume (`21` amostras ao vivo em `0 L`) e o botão para exibir ou ocultar o registro de eventos.*

---

## 5. Testes e Resultados

- **Validação lógica do ECC e parser de comandos**: foram verificadas todas as **80 combinações** (`5` níveis prévios $\times$ `16` padrões de sensores), confirmando o preenchimento de lacunas (como `1010 → 1110`), a rejeição de falsos positivos isolados, o filtro temporal de maioria, a deduplicação do contador de correções e a rejeição segura de comandos JSON inválidos.
- **Operação na ESP32-S3**: após gravação na placa (`968.432 bytes` de flash, `73%`, e `48.544 bytes` de RAM, `14%`), a ESP32-S3 conectou-se à rede Wi-Fi de `2,4 GHz` (IP `192.168.1.238`, RSSI entre `-54` e `-62 dBm`) e manteve publicação contínua de telemetria a cada `2 s` no broker `broker.emqx.io`, com status `online: true` confirmado em `/status`.
- **Comunicação bidirecional ao vivo**: a interface remota recebeu em tempo real as mensagens de `/status` e `/telemetry` e enviou comandos para `/cmd`, validando ao vivo o desligamento e a reativação dos LEDs da placa por meio dos payloads `{"led_mode":"off"}` e `{"led_mode":"auto"}`.

---

## 6. Conclusão e Próximos Passos

Com a integração da pilha MQTT, da filtragem temporal e do Código de Correção de Erros (ECC) sequencial, o sistema passou a oferecer telemetria confiável em tempo real, detecção automática de falhas de sensores, monitoramento de presença via LWT e controle remoto bidirecional sem comprometer a autonomia do acionamento local na placa.

Como próximos passos para a finalização em bancada, restam fixar definitivamente o chicote de cabos e a placa na estrutura mecânica de madeira e executar o ensaio completo de esvaziamento com o galão cheio (`20 L` até `0 L`) acompanhando a curva de nível no gráfico histórico via MQTT.
