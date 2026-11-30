# Comece aqui

O roteiro curto para pôr a Sintonia nas mãos dos seus amigos. Os detalhes estão no
[DEPLOY.md](DEPLOY.md).

1. **Servidor no ar.** VPS + domínio + `docker compose up -d --build` na
   pasta `deploy/`. Confira em `https://seu-dominio/api/health`.
2. **TURN** no `.env` do servidor, senão a voz falha em algumas redes.
3. **Spotify (opcional):** crie o app no painel do Spotify, adicione o seu
   e-mail (o do DJ) e ponha `SPOTIFY_CLIENT_ID` e `SPOTIFY_CLIENT_SECRET` no
   `.env`. Quem só ouve o DJ pela chamada não precisa de nada.
4. **`.env.production`** na raiz com `VITE_DEFAULT_SERVER=https://seu-dominio`.
5. **`npm run release:win`** e mande o `server/updates/` para o servidor.
6. **Mande o link** `https://seu-dominio/updates/Sintonia-Setup-<versão>.exe` para
   a galera. Eles instalam uma vez; daí em diante o app se atualiza sozinho.

Toda versão nova é só: aumentar `version` no `package.json`, rodar
`npm run release:win` e subir o `server/updates/`.
