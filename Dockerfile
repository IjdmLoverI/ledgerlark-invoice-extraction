FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
# better-sqlite3 compiles its native module during npm ci.
RUN apt-get -o Acquire::Retries=5 update && apt-get -o Acquire::Retries=5 install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
# A dropped connection should not fail the build: npm retries each file, and the cache mount keeps what arrived.
RUN --mount=type=cache,target=/root/.npm \
  npm config set fetch-retries 6 && \
  (npm ci --no-audit --no-fund || (sleep 10 && npm ci --no-audit --no-fund) || (sleep 30 && npm ci --no-audit --no-fund))
COPY . .
RUN NEXT_OUTPUT=standalone npm run build
# Reads the 12 samples (OCR included) once, so a demo container opens with them ready.
RUN DEMO_MODE=true npm run demo:template

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3203
# The server needs neither npm nor yarn.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /opt/yarn-* /usr/local/bin/yarn* \
  && chown node:node /app
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/.data ./.data
COPY --from=build --chown=node:node /app/.cache ./.cache
USER node
EXPOSE 3203
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=6 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3203/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server.js"]
