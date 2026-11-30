# Pôr a Sintonia no ar

Três partes, nesta ordem:

1. **Servidor** numa VPS com HTTPS (é ele que todo mundo usa).
2. **Spotify** (opcional): liga a rádio das salas de voz.
3. **App desktop**: gerar o instalador uma vez e, daí em diante, publicar
   versões novas que **se instalam sozinhas** no PC dos seus amigos.

---

## 1. Servidor

Qualquer VPS Linux pequena serve (1 vCPU, 1 GB de RAM). O servidor só
apresenta as pessoas e guarda as mensagens. A voz e o vídeo vão direto de PC
para PC, então o tráfego dele é baixo.

**Antes de começar:** um domínio (ou subdomínio) apontando para o IP da VPS,
ex.: `sintonia.seudominio.com`. O HTTPS não é opcional: microfone e câmera no
navegador, e a atualização automática do app, só funcionam com ele.

Na VPS, com Docker instalado:

```bash
git clone https://github.com/<você>/elo-2.1.git elo && cd elo/deploy
cp ../.env.example .env        # edite: ELO_DOMAIN, SPOTIFY_CLIENT_ID, TURN_*
docker compose up -d --build
```

O Caddy tira o certificado sozinho na primeira subida. Para testar, abra
`https://sintonia.seudominio.com/api/health`: deve aparecer `{"ok":true,...}`.

- **Dados:** o banco (`elo.db`) e as versões publicadas do app ficam no
  volume `elo-data`. Backup: `docker compose cp elo:/data ./backup-elo`.
- **Atualizar o servidor:** `git pull && docker compose up -d --build`.
- **Fechar cadastro** depois que a galera entrou: `REGISTRATION=closed` no `.env`.

### TURN (recomendado)

Sem TURN, a voz não conecta em algumas redes, como CGNAT de operadora e redes
de faculdade. O jeito mais rápido é a [Metered](https://dashboard.metered.ca/signup),
de graça até 20 GB/mês: crie as credenciais e preencha `TURN_URLS`,
`TURN_USERNAME` e `TURN_CREDENTIAL` no `.env`. As credenciais ficam só no
servidor, que as entrega a quem estiver logado.

---

## 2. Spotify: rádio da sala

A fila é da sala e vive no servidor da Sintonia. O som sai do **Spotify de cada
pessoa**, sincronizado: a Sintonia só manda o Spotify de cada um tocar a mesma
faixa, no mesmo ponto. A música não passa pela chamada. O Spotify não permite
isso, e daria eco.

1. Entre em [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard)
   e clique em **Create app**. Desde 2026, a conta **dona do app precisa ter
   Premium** para ele funcionar.
2. Em **Redirect URIs**, coloque exatamente `http://127.0.0.1/callback`,
   **sem porta** (o Spotify aceita qualquer porta em loopback quando
   registrado assim).
3. Em **Which API/SDKs**, marque **Web API**.
4. Em **Settings → User Management**, adicione o e-mail da conta Spotify de
   cada amigo. No modo de desenvolvimento, o limite é de **5 pessoas**.
5. Copie o **Client ID** para `SPOTIFY_CLIENT_ID` no `.env` do servidor e
   reinicie (`docker compose up -d`). Não existe client secret: o login é
   PKCE.

Depois, cada pessoa abre uma sala de voz, clica no botão **♪ Rádio** e em
**Conectar Spotify**. Para *ouvir junto*, ela precisa de Premium e do Spotify
aberto em algum aparelho (PC ou celular). Sem Premium, ainda dá para buscar e
montar a fila.

---

## 3. App desktop e atualização automática

### Uma vez só: apontar o app para o seu servidor

Crie um `.env.production` na raiz do projeto:

```
VITE_DEFAULT_SERVER=https://sintonia.seudominio.com
```

Assim o app já abre conectado ao seu servidor, e seus amigos não precisam
digitar nada.

### Publicar uma versão

```bash
# 1. aumente "version" no package.json (3.1.0 → 3.1.1)
# 2. gere o instalador e copie para server/updates/
npm run release:win
# 3. mande os arquivos para o servidor
scp server/updates/* usuario@vps:/tmp/elo-updates/
ssh usuario@vps 'cd elo/deploy && docker compose cp /tmp/elo-updates/. elo:/data/updates/'
```

Quem estiver com a Sintonia aberta vê **"Atualizar para 3.1.1"** na barra de cima
em segundos (o servidor avisa na hora). Quem estiver fechado vê ao abrir. A
pessoa clica, o app baixa, reinicia e já está na versão nova. Se ela estiver
numa call, a Sintonia espera ela escolher a hora de reiniciar.

O instalador também fica disponível para baixar em
`https://sintonia.seudominio.com/updates/Sintonia-Setup-<versão>.exe`. Mande esse link
para quem ainda não tem a Sintonia.

> **Uma vez só:** quem está numa versão anterior à 3.1.0 não tem o atualizador
> e precisa instalar a 3.1.0 manualmente. Daí em diante é automático.

**Observações**

- Só no Windows. No macOS, a atualização automática exige o app assinado pela
  Apple (US$ 99/ano).
- O instalador não é assinado, então o Windows mostra "Editor desconhecido" na
  **primeira** instalação (*Mais informações → Executar assim mesmo*). As
  atualizações seguintes rodam sem essa tela.
- O app só aceita atualização por HTTPS (ou da rede local, para teste). Assim
  ninguém troca o instalador no meio do caminho.

---

## Rodar tudo no seu PC (desenvolvimento)

```bash
npm install
npm run dev          # servidor :3000 + Vite :5173 + app Electron
npm test             # testes do servidor
```

Para testar a rádio localmente, crie um `.env` na raiz com
`SPOTIFY_CLIENT_ID=<seu id>` (o git ignora esse arquivo). O `npm run dev` e o
`npm run server` leem esse arquivo sozinhos.
