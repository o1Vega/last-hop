# Last Hop: фронтенд собирается в dist/, Fastify-сервер раздаёт и сайт, и API на одном порту.
# Ключ ИИ и остальные настройки передаются переменными окружения (см. server/.env.example).

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# В собранной сборке API и сайт на одном домене: относительный путь /api.
ENV VITE_API_URL=/api
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV STATIC_DIR=/app/dist
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules ./node_modules
COPY package.json server/ src/ ./
ENV HOST=0.0.0.0
EXPOSE 3000
CMD ["npx", "tsx", "server/src/index.ts"]
