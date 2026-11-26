FROM node:20-alpine

WORKDIR /app

ENV NODE_ENV=produccion \
    PUERTO=4100 \
    DIRECTORIO_ARCHIVOS=/datos/uploads

COPY package.json package-lock.json ./
# --ignore-scripts: ninguna dependencia ejecuta código de instalación en la imagen.
RUN npm ci --omit=dev --ignore-scripts

COPY server.js ./
COPY src ./src
COPY sql ./sql

# Directorio de imágenes subidas: pertenece al usuario sin privilegios que ejecuta el proceso.
RUN mkdir -p /datos/uploads && chown -R node:node /datos

USER node

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PUERTO}/api/health" || exit 1

CMD ["node", "server.js"]
