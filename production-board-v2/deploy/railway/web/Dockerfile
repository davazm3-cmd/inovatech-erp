FROM node:22-alpine@sha256:0a7108bf6c7bf5de370ffb1a3ed6be93d405b43ff159f681a8d18c0e2bc2e402 AS build
WORKDIR /app
COPY . .
RUN npm ci --ignore-scripts --no-audit --no-fund \
    && npm run build --prefix apps/web

FROM nginx:1.30.5-alpine@sha256:0985e772fb9f729e6fa0980da05fca5d9c468e870eed43071545afa9d2e27d94
ENV PORT=8080 \
    NGINX_ENVSUBST_FILTER='^(PORT|API_UPSTREAM|OIDC_ORIGIN|DNS_RESOLVER)$'
COPY --from=build /app/dist/apps/web/ /usr/share/nginx/html/
COPY deploy/railway/web/default.conf.template /etc/nginx/templates/default.conf.template
COPY deploy/railway/web/05-validate-env.envsh /docker-entrypoint.d/05-validate-env.envsh
# The base image sees host CPUs rather than this Railway service's allocation.
RUN chmod +x /docker-entrypoint.d/05-validate-env.envsh \
    && sed -i 's/^worker_processes  auto;/worker_processes  2;/' /etc/nginx/nginx.conf \
    && grep -q '^worker_processes  2;' /etc/nginx/nginx.conf
EXPOSE 8080
