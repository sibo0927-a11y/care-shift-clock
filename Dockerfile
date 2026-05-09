FROM node:22-alpine

WORKDIR /app

COPY . .

ENV HOST=0.0.0.0
ENV NODE_ENV=production

EXPOSE 4180

CMD ["node", "server.js"]
