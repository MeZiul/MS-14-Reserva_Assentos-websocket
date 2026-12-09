FROM node:24-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY --chown=node:node . .
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build npm run prisma:generate
ENV PORT=5000
EXPOSE 5000
USER node
CMD ["npm", "start"]
