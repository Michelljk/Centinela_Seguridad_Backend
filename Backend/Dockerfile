FROM node:20-alpine

WORKDIR /app

ENV NODE_ENV=produccion

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server.js ./
COPY src ./src
COPY sql ./sql

EXPOSE 4000

USER node

CMD ["node", "server.js"]
