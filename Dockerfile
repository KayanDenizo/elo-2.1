# Servidor da Sintonia: API + WebSocket + versão web + atualizações do app.
# Não tem dependência nativa (o banco é o node:sqlite embutido no Node).

# ---- 1. gera a versão web (web-dist/) e o site (site-dist/) -----------------
FROM node:24-alpine AS web
WORKDIR /app
COPY package.json package-lock.json ./
# --ignore-scripts: não baixa o Electron (só o app desktop precisa dele)
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build:web && npm run build:site

# ---- 2. imagem final, só com o servidor ------------------------------------
FROM node:24-alpine
WORKDIR /app
# su-exec: o entrypoint acerta o dono do volume e larga o root antes do servidor
RUN apk add --no-cache su-exec
ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data \
    UPDATES_DIR=/data/updates
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY server/src ./server/src
COPY shared ./shared
COPY --from=web /app/web-dist ./web-dist
COPY --from=web /app/site-dist ./site-dist

# banco (elo.db) e versões publicadas do app ficam no volume
RUN mkdir -p /data/updates && chown -R node:node /data
VOLUME /data
EXPOSE 3000
# Começa como root só para acertar o dono do volume (na Fly.io ele chega como
# root); o servidor em si roda como "node". O sed tira o CR que o Git do
# Windows possa ter posto no script.
COPY deploy/entrypoint.sh /entrypoint.sh
RUN sed -i 's/\r$//' /entrypoint.sh && chmod +x /entrypoint.sh
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
ENTRYPOINT ["/entrypoint.sh"]
CMD ["node", "--disable-warning=ExperimentalWarning", "server/src/index.ts"]
