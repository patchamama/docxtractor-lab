FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
RUN mkdir -p runtime
ENV LAB_MODE=docker DX_ROOT=/app/runtime/docxtractor
EXPOSE 8080
CMD ["node", "scripts/docker-serve.mjs"]
