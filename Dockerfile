FROM node:26-alpine AS montagem
WORKDIR /app
COPY . .
RUN node scripts/build.cjs

FROM nginxinc/nginx-unprivileged:stable-alpine
COPY infra/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=montagem /app/public /usr/share/nginx/html
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --start-interval=1s \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/
