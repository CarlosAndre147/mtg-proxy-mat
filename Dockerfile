FROM node:26-alpine AS montagem
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN node scripts/build.cjs && npm prune --omit=dev --no-audit --no-fund

FROM node:26-alpine
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/dados
COPY --from=montagem /app/node_modules ./node_modules
COPY --from=montagem /app/package.json ./
COPY --from=montagem /app/src/core/core.js ./src/core/core.js
COPY --from=montagem /app/server ./server
COPY --from=montagem /app/public ./public
# O volume nomeado nasce com o dono desta pasta.
RUN mkdir /dados && chown node:node /dados
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --start-interval=1s \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/api/health
CMD ["node", "server/index.cjs"]
