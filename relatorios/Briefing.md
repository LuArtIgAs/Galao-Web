### Briefing Técnico do Projeto: Monitoramento IoT de Galão de Água (20 L)

#### 1. Objetivo do Sistema

Monitorar discretamente o volume de água de um galão de 20 litros em 5 faixas (0 L, 5 L, 10 L, 15 L e 20 L), exibindo o status localmente por meio de LEDs e enviando os dados em tempo real via Wi-Fi da **ESP32-S3-DevKit** para uma interface Web com alertas de reposição.

---

#### 2. Hardware e Pinagem (`ESP32-S3-DevKit`)

* **Alimentação dos Sensores:** Os 4 sensores capacitivos sem contato **XKC-Y25-V** são alimentados em paralelo pelo pino **3,3 V** (`3V3` e `GND`) da ESP32-S3-DevKit. Cada sensor consome ~5 mA (~20 mA no total) e entrega saída digital diretamente em nível lógico de 3,3 V (dispensando divisores de tensão)[cite: 3, 16].


* **Entradas Digitais (configuradas como `INPUT_PULLDOWN`):**


* **Sensor 1 (5 L / 25% — base):** `GPIO 4`


* **Sensor 2 (10 L / 50%):** `GPIO 5`


* **Sensor 3 (15 L / 75%):** `GPIO 6`


* **Sensor 4 (20 L / 100% — topo):** `GPIO 7`




* **Saídas Digitais (3 grupos de 3 LEDs em paralelo, cada grupo com resistor de 330 Ω e catodos no `GND`):**


* **LEDs Vermelhos:** `GPIO 48` *(observação: verificar na placa física entre GPIO 48 da tabela de montagem e GPIO 47 do rascunho de código)*


* **LEDs Amarelos:** `GPIO 38`


* **LEDs Verdes:** `GPIO 1`





---

#### 3. Lógica de Níveis e Indicação Local

O firmware lê os 4 pinos digitais a cada 200 ms, soma quantos estão em nível alto (`HIGH`) e define o estado do galão (com saída serial a 115200 baud):

| Sensores Ativos | Volume Estimado | Nível (%) | LED Vermelho | LED Amarelo | LED Verde |
| --- | --- | --- | --- | --- | --- |
| Nenhum (0) | 0 L | 0% (Vazio) | Aceso | Apagado | Apagado |
| Sensor 1 | 5 L | 25% (Baixo) | Aceso | Aceso | Apagado |
| Sensores 1 e 2 | 10 L | 50% (Médio) | Apagado | Aceso | Apagado |
| Sensores 1, 2 e 3 | 15 L | 75% (Alto) | Apagado | Aceso | Aceso |
| Sensores 1 a 4 | 20 L | 100% (Cheio) | Apagado | Apagado | Aceso |

(Nota: Caso um sensor superior acione sem que os inferiores estejam ativos, tratar como falha de leitura ou mau posicionamento na haste).

---

#### 4. Estrutura Mecânica Já Construída

* **Base de Suporte:** Plataforma de madeira sobre 4 pés metálicos (47 cm de comprimento × 29 cm de largura × 19 cm de altura) com furo central de 14 cm de diâmetro.


* **Fixação e Escoamento:** O galão de 20 L fica na **posição invertida**, travado por uma cinta metálica superior com fecho de engate rápido, com o gargalo encaixado no furo central e conectado a uma mangueira flexível com registro.


* **Suporte dos Sensores:** Haste metálica vertical fixada na lateral da base com 4 suportes ajustáveis por parafusos, pressionando cada sensor XKC-Y25-V contra a parede externa do galão nas cotas de 5 L, 10 L, 15 L e 20 L.



---

#### 5. Tarefas Pendentes para Desenvolvimento

1. **Conectividade Wi-Fi e Telemetria:** Adicionar pilha Wi-Fi no firmware da `ESP32-S3-DevKit` (WebServer local HTTP/WebSockets ou cliente MQTT/API) enviando JSON com volume em litros, porcentagem, estado individual dos 4 GPIOs e flag de alerta de nível baixo.


2. **Interface Web (Dashboard):** Conectar o frontend Web (visualização do galão, medidores em litros/porcentagem, status dos pinos GPIO e alerta visual/notificação quando atingir $\le 5\text{ L}$ ou $0\text{ L}$) aos dados reais da placa.


3. **Finalização Física:** Organizar e fixar o chicote de cabos e a placa na estrutura mecânica da base.