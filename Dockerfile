FROM node:26.13.1-slim@sha256:e6bedef217677b276c591795e169840edd9096dbf13f29df8ef8d1856b8820bc AS workspace
WORKDIR /app
COPY package.json ./
RUN npm install --global "$(node -p 'require("./package.json").packageManager')"
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY packages/db/package.json packages/db/

FROM workspace AS build
RUN pnpm install --frozen-lockfile
COPY tsconfig.base.json ./
COPY apps/web/ apps/web/
COPY packages/db/src/ packages/db/src/
RUN pnpm build

FROM workspace AS production-dependencies
RUN pnpm install --frozen-lockfile --prod

FROM node:26.13.1-slim@sha256:e6bedef217677b276c591795e169840edd9096dbf13f29df8ef8d1856b8820bc
WORKDIR /app
ARG JARGON_COMMIT=unknown
LABEL org.opencontainers.image.source="https://github.com/jargon-io/jargon" \
      org.opencontainers.image.revision="${JARGON_COMMIT}"
ENV NODE_ENV=production JARGON_COMMIT=${JARGON_COMMIT}
COPY --from=production-dependencies /app/ /app/
COPY --from=build /app/apps/web/dist/ apps/web/dist/
COPY --from=build /app/packages/db/src/ packages/db/src/
COPY --chmod=755 scripts/image-entrypoint.sh /usr/local/bin/jargon
USER node
EXPOSE 8080
ENTRYPOINT ["jargon"]
CMD ["node", "apps/web/dist/server/main.js"]
