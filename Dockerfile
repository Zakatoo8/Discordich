FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install && pnpm db:generate

FROM base AS runtime
ENV NODE_ENV=production
EXPOSE 3001 3000
CMD ["pnpm","dev:api"]
