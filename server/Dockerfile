# Built from a staging folder that mirrors the repository: server/ and the files of src/ the server
# imports (src/core, the product's rules). `npm run deploy` (scripts/deploy.mjs) makes it.
FROM node:22-alpine AS build
WORKDIR /repo/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY server/tsconfig.json ./
COPY server/src ./src
COPY src /repo/src
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
# Which commit this is, for GET /health. Empty is unknown.
ARG MAYORLY_COMMIT=""
ENV MAYORLY_COMMIT=$MAYORLY_COMMIT
COPY --from=build /repo/server/node_modules ./node_modules
COPY --from=build /repo/server/dist ./dist
COPY server/package.json ./
COPY server/site ./site
# Mayorly in a browser, built by scripts/deploy.mjs.
COPY server/web ./web
COPY server/home ./home
USER node
EXPOSE 8080
CMD ["node", "--enable-source-maps", "dist/index.js"]
