# Imagem única do Mentary: API + interface compilada.
# Uso: docker compose --profile app up -d --build   (veja o README)

# 1) Interface React
FROM node:24-bookworm-slim AS frontend
WORKDIR /app/src/frontend
COPY src/frontend/package.json src/frontend/package-lock.json ./
RUN npm ci
COPY src/frontend/ ./
RUN mkdir -p ../backend/public && npm run build

# 2) Backend TypeScript
FROM node:24-bookworm-slim AS backend
WORKDIR /app/src/backend
COPY src/backend/package.json src/backend/package-lock.json ./
RUN npm ci
COPY src/backend/tsconfig.json ./
COPY src/backend/src ./src
RUN npm run build

# 3) Execução: só dependências de produção
FROM node:24-bookworm-slim
ENV NODE_ENV=production \
    PORT=3000 \
    MENTARY_HOST=0.0.0.0
WORKDIR /app/src/backend
COPY src/backend/package.json src/backend/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=backend /app/src/backend/dist ./dist
COPY --from=frontend /app/src/backend/public ./public
COPY src/backend/por.traineddata ./
# As migrações e o catálogo BNCC são lidos de /app/database.
COPY database/migrations /app/database/migrations
COPY database/bncc-mec.json /app/database/bncc-mec.json
RUN mkdir -p uploads && chown -R node:node uploads /app/src/backend
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
