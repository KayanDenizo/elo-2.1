# Servidor da Sintonia: API + WebSocket + versão web + atualizações do app.
# Não tem dependência nativa (o banco é o node:sqlite embutido no Node).

# ---- 1. gera a versão web (web-dist/) --------------------------------------
FROM node:24-alpine AS web
WORKDIR /app
COPY package.json package-lock.json ./
# --ignore-scripts: não baixa o Electron (só o app desktop precisa dele)
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build:web

# ---- 2. imagem final, só com o servidor ------------------------------------
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data \
    UPDATES_DIR=/data/updates
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY server/src ./server/src
COPY shared ./shared
COPY --from=web /app/web-dist ./web-dist

# banco (elo.db) e versões publicadas do app ficam no volume
RUN mkdir -p /data/updates && chown -R node:node /data
VOLUME /data
EXPOSE 3000
USER node
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "server/src/index.ts"]
