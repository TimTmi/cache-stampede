FROM node:22.20.0-alpine

WORKDIR /usr/src/app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY app ./app

EXPOSE 3000

CMD ["node", "app/src/server.js"]
