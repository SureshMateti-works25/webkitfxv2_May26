FROM node:22-alpine

WORKDIR /app

RUN apk add --no-cache git

COPY package.json ./
RUN npm install

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

ENV PORT=8080
ENV AUTH_DIR=/app/auth_info

EXPOSE 8080

CMD ["npm", "start"]
