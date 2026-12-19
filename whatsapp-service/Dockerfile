FROM node:20-bookworm-slim

ENV NODE_ENV=production \
    PORT=3001 \
    WWEBJS_AUTH_PATH=/app/.wwebjs_auth

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev

COPY src ./src

RUN mkdir -p /app/.wwebjs_auth

EXPOSE 3001

CMD ["node", "src/index.js"]
