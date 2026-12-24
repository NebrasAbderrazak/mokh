# El Mokh, built on your own server. Used by compose.yaml; you never need to run this by hand.
FROM node:24-slim AS build
WORKDIR /src
ENV NEXT_TELEMETRY_DISABLED=1 NODE_OPTIONS=--max-old-space-size=1536
COPY package.json package-lock.json ./
COPY web/package.json web/
COPY mokh/package.json mokh/
RUN npm ci --no-audit --no-fund
COPY mokh mokh
COPY web web
# Names this build, so an app left open on a phone notices the update.
ARG BUILD_ID=dev
# The types are checked before a version is published; doing it again here would need twice the memory.
ENV NEXT_PUBLIC_DEPLOY_ID=$BUILD_ID MOKH_TYPES_CHECKED=1
RUN cd web && npx next build \
 && cp -r .next/static .next/standalone/web/.next/static \
 && cp -r public .next/standalone/web/public \
 && cd .next/standalone \
 && rm -rf node_modules/@img node_modules/@electric-sql web/.next/node_modules/@electric-sql* web/.env*

FROM node:24-slim
LABEL app=elmokh
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
WORKDIR /app/web
COPY --from=build --chown=node:node /src/web/.next/standalone /app
USER node
CMD ["node", "server.js"]
