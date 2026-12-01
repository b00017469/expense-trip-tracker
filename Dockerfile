FROM node:24-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install \
  && npx playwright install --with-deps chromium

COPY . .

EXPOSE 3001 5173

CMD ["npm", "run", "dev"]
