# La imagen del agente y de su firmante. Se usa desde deploy/docker-compose.yml.
FROM node:24-slim
WORKDIR /app

# Las versiones de package-lock.json y ninguna otra, y sin que ningún paquete ejecute nada al instalarse.
ENV npm_config_update_notifier=false
COPY package.json package-lock.json ./
RUN echo 'ignore-scripts=true' > .npmrc && npm ci --omit=dev --no-audit --no-fund

COPY tsconfig.json logo.* ./
COPY src ./src

# Dos usuarios que solo comparten la carpeta del socket: 10001 es el agente y 10002 el firmante. El
# código es de root, así que ninguno de los dos lo puede cambiar.
RUN mkdir /datos /cuentas /firma \
  && chown 10001:10001 /datos \
  && chown 10002:10001 /cuentas /firma \
  && chmod 700 /datos /cuentas \
  && chmod 750 /firma
