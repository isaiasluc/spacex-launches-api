# syntax=docker/dockerfile:1

# 1) Build: instala tudo (inclusive devDependencies) e compila o TypeScript.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# 2) Runtime: só dependências de produção + JS compilado. Imagem menor e sem ferramentas de build.
FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist

# Não roda como root.
USER node
EXPOSE 3333
# Sem HEALTHCHECK aqui de propósito: o Railway passou a rodá-lo como sonda a cada 30 s, e essa
# resposta conta como tráfego de saída, o que impede o App Sleeping. O healthcheck do deploy fica
# no .railway/railway.ts e, no Docker local, no docker-compose.yml.

CMD ["node", "dist/server.js"]
