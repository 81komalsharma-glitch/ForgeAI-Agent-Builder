FROM node:22-slim

WORKDIR /app

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY index.html tsconfig.json vite.config.ts metadata.json server.ts ./
COPY server ./server
COPY src ./src

RUN npm run build && mkdir -p /app/data

ENV NODE_ENV=production
EXPOSE 8080

CMD ["node", "server.ts"]
