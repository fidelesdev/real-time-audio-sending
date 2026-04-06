# Real-time call — áudio ao vivo (SFU mediasoup)

Monorepo com **NestJS + mediasoup** (SFU), **React** (operador envia áudio) e **Flutter** (painéis recebem). Sinalização via **Socket.IO** (WebSocket + fallback polling).

## Requisitos

- Node.js **20+** e [pnpm](https://pnpm.io) 9+
- Ferramentas de build do mediasoup (worker pré-compilado é baixado no `pnpm install` na maioria dos ambientes Linux x64)
- Flutter **3.24+** / Dart **3.5+** (apenas para `apps/flutter-panel`)

## Instalação

```bash
cd /caminho/para/real-time-call
pnpm install
pnpm --filter @rtc/shared-types build
```

## Desenvolvimento

Em um terminal, suba o backend e o web sender:

```bash
pnpm dev
```

- API + Socket.IO: **http://127.0.0.1:3000** (porta configurável com `PORT`)
- Web sender (Vite): **http://127.0.0.1:5173** — use “Start streaming” após permitir o microfone

Ou separado:

```bash
pnpm dev:backend
pnpm dev:web
```

### Painel Flutter

1. Gere os projetos de plataforma se ainda não existirem:

   ```bash
   cd apps/flutter-panel
   flutter create . --project-name flutter_panel
   ```

2. **Android (emulador):** o host da máquina é `10.0.2.2`. Na URL do app, use `http://10.0.2.2:3000` em vez de `127.0.0.1`.

3. **iOS:** use o IP da sua máquina na LAN (ex.: `http://192.168.1.x:3000`).

4. Rode:

   ```bash
   cd apps/flutter-panel
   flutter pub get
   flutter run
   ```

Use o mesmo **roomId** que no web sender (padrão `demo-room`).

### Variáveis úteis (backend / mediasoup)

| Variável | Descrição |
|----------|-----------|
| `PORT` | Porta HTTP + Socket.IO (default `3000`) |
| `MEDIASOUP_ANNOUNCED_IP` | IP anunciado nos candidatos ICE (default `127.0.0.1`; em LAN use seu IP) |
| `MEDIASOUP_MIN_PORT` / `MEDIASOUP_MAX_PORT` | Faixa UDP do worker (defaults `40000`–`49999`) |

### Web sender (Vite)

`apps/web-sender` faz proxy de `/socket.io` para o backend em dev. Para apontar para outro host:

```bash
VITE_SIGNAL_URL=http://192.168.1.10:3000 pnpm --filter @rtc/web-sender dev
```

## Arquitetura

- **1 produtor de áudio** por sala (um operador); **N consumidores** (painéis) no mesmo `roomId`.
- Fluxo WebRTC: `get-rtp-capabilities` → `create-transport` → `connect-transport` → `produce` (sender) ou `consume` (painel).
- Eventos Socket.IO: `join-room`, `get-rtp-capabilities`, `create-transport`, `connect-transport`, `produce`, `consume`, mais `new-producer` e `producer-closed` para os painéis.

## Pacotes

| Pacote | Conteúdo |
|--------|----------|
| `@rtc/shared-types` | Tipos de contrato de sinalização (TypeScript) |
| `@rtc/config` | `tsconfig` base compartilhado |

## Build de produção

```bash
pnpm build
```

Saídas: `apps/backend/dist`, `apps/web-sender/dist`, `packages/shared-types/dist`.

## Licença

Uso interno / exemplo — ajuste conforme seu projeto.
