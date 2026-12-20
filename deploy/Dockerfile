# DOOM cloud backend — Docker image (works on Railway, Fly.io, VPS, Google Cloud Run, Koyeb …)
FROM node:20-alpine AS web
WORKDIR /web
COPY web/package*.json ./
RUN npm install --no-audit --no-fund
COPY web/ ./
RUN npm run build

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY backend/package*.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY backend/src ./src
COPY --from=web /web/dist /web/dist
EXPOSE 3000
CMD ["node", "src/index.js"]
