FROM node:26-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN node scripts/build.cjs && npm prune --omit=dev --no-audit --no-fund

FROM node:26-alpine
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./
COPY --from=build /app/src/core/core.js /app/src/core/archidekt-deck.js /app/src/core/card-facts.js ./src/core/
COPY --from=build /app/server ./server
COPY --from=build /app/public ./public
# A named volume takes the owner of this folder when it is created.
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --start-interval=1s \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/api/health
CMD ["node", "server/index.cjs"]
