# Sintonia

Servidores, canais de texto e voz, transmissão de jogo **sem eco** e uma
rádio do Spotify para ouvir junto na call. É um app desktop (Electron) com
servidor próprio.

- **Servidores e canais** de texto e voz, convite por código de 8 letras,
  donos e admins.
- **Chat** com envio instantâneo, edição, menções, markdown, "digitando…",
  marcador de mensagens novas e notificações.
- **Voz e vídeo** ponto a ponto (malha WebRTC, até 8 pessoas por sala), com
  câmera e medidor de nível. Quem está falando ganha um **balãozinho de fala**
  na própria cor, com barrinhas que seguem o volume da voz. Volume de cada
  pessoa **até 200%** (acima de 100% a voz passa por um ganho do Web Audio).
  Ligação empacada em "conectando" se refaz sozinha: primeiro procura outra
  rota e, se não der, os dois lados recomeçam do zero (`rtc.reset`; o app
  antigo vê a pessoa sair e voltar).
- **Transmissão de tela até 1080p60**. O som da transmissão é **só o do
  jogo**: um helper nativo captura o áudio por processo (API do Windows), então
  a voz dos amigos não volta para eles. No instalador, janela transmitida sai
  **sem a moldura amarela** do Windows 11 (`elo-capture-access.exe` pede a
  autorização "Borderless"). Na Store a moldura continua: com a capacidade
  `graphicsCaptureWithoutBorder` o envio travou na validação da Microsoft.
- **Sobreposição no jogo** com quem está na call. `Shift` + a tecla à esquerda
  do 1 (`"` no ABNT2) solta ela para arrastar; o lugar fica salvo.
- **Rádio da sala**: fila compartilhada do Spotify, com tocar a seguir,
  repetir e pular. Uma pessoa com Premium pode **ser o DJ**: o Spotify dela
  toca a fila e só o som dele vai pela chamada, para todo mundo (sem Premium).
  Quem dá play numa sala sem DJ vira o DJ sozinho, se puder. Sem DJ, cada
  pessoa com Premium ouve no próprio Spotify, sincronizado.
- **Jogos na chamada**: o botão **Jogos** do dock abre a lista; escolhe o
  jogo e chama alguém da sala. **Xadrez** (com ou sem relógio de 3, 5 ou 10
  minutos; a sala assiste no palco) e **pedra, papel e tesoura** (rodada
  única, melhor de 3 ou de 5). O servidor é o juiz: confere cada lance com as
  regras de `shared/chess.ts` (testadas com perft) e só mostra as jogadas do
  pedra, papel e tesoura quando as duas chegam.
- **Lista de tarefas**: um terceiro tipo de canal, ao lado de texto e voz.
  Cada linha tem uma caixinha que risca a tarefa e guarda quem fez e quando;
  clicar no texto edita. Qualquer membro adiciona e marca; editar e apagar
  ficam com quem criou a tarefa, o dono e os admins. Um canal de texto vira
  lista pelo botão direito ("Transformar em lista de tarefas"): cada mensagem,
  ou cada item de lista dentro dela, vira uma tarefa, e `[x]`, ✅ ou
  `~~riscado~~` já entram marcados. O canal de texto original fica como estava.
- **Novidades**: cada versão nova abre uma caixa contando o que mudou
  (`src/lib/whatsNew.ts`).
- **Perfil** com foto, cor, recado e bio. O editor mostra uma prévia ao vivo.
- **Temas de cor** em Configurações > Aparência: seis prontos (Portal, Válvula,
  Fósforo, Madrugada AM, Rádio de pilha e Alto contraste) ou um seu, a partir
  de cinco cores. O resto da paleta é calculado em `src/lib/theme.ts`, que
  confere o contraste do texto. Um código (`sintonia-tema:...`) passa o tema
  para os amigos.
- **Atualização automática**: você publica a versão nova no servidor e o app
  dos seus amigos oferece "Atualizar", baixa e reinicia sozinho.

## Como é por dentro

```
 app (Electron + React)  ──HTTP──▶  servidor da Sintonia (Node + Hono + SQLite)
        │      ▲                         │
        │      └────── WebSocket ────────┘  presença, mensagens ao vivo,
        │                                   sinalização WebRTC, rádio
        └──── WebRTC (P2P) ────▶ outros apps   voz, câmera, tela
```

| Pasta | O que tem |
|---|---|
| `src/` | Interface em React 19 + Zustand. `lib/voice/engine.ts` é o motor WebRTC ("perfect negotiation"). |
| `server/` | API REST (Hono + Zod), hub WebSocket, rádio, SQLite via `node:sqlite` (sem dependência nativa). |
| `shared/protocol.ts` | O contrato entre app e servidor: tipos e limites, importados pelos dois lados. |
| `electron/` | Processo principal: protocolo `elo://`, seletor de tela, captura de áudio por app, atualizador, login do Spotify. |
| `native/` | Helper em C# que captura o áudio de **um** processo (`AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK`). |

O projeto se chamava **Elo**, e por dentro o código ainda usa esse prefixo:
o protocolo `elo://`, as chaves `elo:` e `window.eloDesktop`. O nome mudou
porque já existe o app de chat elo.now e a bandeira de cartão Elo.

Algumas decisões:

- **Sem servidor de mídia.** A voz vai direto entre os PCs. O servidor só
  apresenta as pessoas e repassa a sinalização para quem está **no mesmo
  canal**.
- **Senhas com scrypt** e tokens de sessão opacos (o banco guarda só o
  SHA-256). Há rate limit no login, no cadastro e nas mensagens, e o tempo de
  resposta é constante para usuário inexistente.
- **A rádio tem um "relógio" no servidor.** Ele diz o que toca e desde quando.
  Sem DJ, cada app manda o Spotify da própria pessoa tocar o mesmo trecho
  (reprodução pessoal, dentro das regras do Spotify). Com DJ, só o Spotify do
  DJ toca, e o app dele manda o som (só do processo do Spotify) pela chamada.
  Isso é retransmitir, e o Spotify não permite oficialmente.
- **A atualização só aceita HTTPS** e confere o SHA-512 do instalador.

## Rodar

Precisa do Node 22.18 ou mais novo (ele roda `.ts` direto).

```bash
npm install
npm run dev        # servidor :3000 + Vite :5173 + Electron
npm test           # testes de ponta a ponta do servidor
npm run typecheck
npm run dev:site   # o site (landing page) em :5174
```

O **site** fica em `site/`: um projeto Vite à parte, com three.js, que usa as
cores de `src/styles/tokens.css` e as notas de `src/lib/whatsNew.ts`. O
servidor serve o site na raiz (`site-dist/`, de `npm run build:site`) e a
versão web do app em `/app/`. Sem o site buildado, o app web continua na raiz.

Para pôr no ar, ligar o Spotify e publicar atualizações, veja o
**[DEPLOY.md](DEPLOY.md)**.
