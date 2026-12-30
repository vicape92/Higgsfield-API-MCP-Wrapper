# syntax=docker/dockerfile:1

# --- Stage 1: Compilación TypeScript (Debian 13 / glibc) ---
FROM node:22-trixie-slim AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then \
      npm ci --ignore-scripts --no-audit --no-fund; \
    else \
      npm install --ignore-scripts --no-audit --no-fund; \
    fi

COPY tsconfig.json ./
COPY src ./src
RUN npm run build \
    && find dist -name '*.map' -delete \
    && chmod -R a+rX,go-w /app/dist

# --- Stage 2: Dependencias solo de producción (Debian 13 / glibc) ---
FROM node:22-trixie-slim AS prod-deps
WORKDIR /app

COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then \
      npm ci --omit=dev --ignore-scripts --no-audit --no-fund; \
    else \
      npm install --omit=dev --ignore-scripts --no-audit --no-fund; \
    fi \
    && npm cache clean --force \
    && chmod -R a+rX,go-w /app/package.json /app/node_modules

# --- Stage 3: Runtime mínimo con Google Distroless (sin shell, sin npm, nonroot) ---
FROM gcr.io/distroless/nodejs22-debian13:nonroot AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000

# Archivos propiedad de root:root (solo lectura para UID 65532/nonroot)
COPY --from=prod-deps --chown=0:0 /app/package.json ./package.json
COPY --from=prod-deps --chown=0:0 /app/node_modules ./node_modules
COPY --from=builder --chown=0:0 /app/dist ./dist

# UID/GID numérico de nonroot en Distroless (compatible con Kubernetes runAsNonRoot)
USER 65532:65532
EXPOSE 3000

# Exec-form obligatorio en Distroless (no existe /bin/sh y /nodejs/bin no está en PATH)
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["/nodejs/bin/node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT || 3000}/health`, { signal: AbortSignal.timeout(4000) }).then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

ENTRYPOINT ["/nodejs/bin/node"]
CMD ["dist/main.js"]
