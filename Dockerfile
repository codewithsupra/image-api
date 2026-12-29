# The API and the worker in one small image. The website is deployed separately.
FROM node:24-slim AS build
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile --filter image-api --filter "@image-api/api..." --filter "@image-api/worker..."
RUN node scripts/bundle.ts
# Collects sharp, the one dependency that can't be bundled.
RUN pnpm --filter @image-api/images deploy --prod --legacy /sharp

FROM node:24-slim
# Image processing fragments memory with the default allocator; jemalloc avoids that.
RUN apt-get update && apt-get install -y --no-install-recommends libjemalloc2 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY --from=build /app/packages/db/migrations ./dist/migrations
COPY --from=build /sharp/node_modules ./node_modules
RUN echo '{ "type": "module" }' > package.json && chown node .
USER node

ENV NODE_ENV=production NODE_COMPILE_CACHE=/app/.compile-cache
# Loads each program once, so its compiled code is saved in the image. They then
# stop, as expected, because their settings are missing.
RUN for name in start worker; do node dist/$name.js 2>&1 | grep -q "Invalid environment variables" || exit 1; done

# Tuned for 512 MB: return memory to the system soon after each image.
ENV LD_PRELOAD=libjemalloc.so.2 \
    MALLOC_CONF=narenas:1,background_thread:true,dirty_decay_ms:500,muzzy_decay_ms:0 \
    NODE_OPTIONS=--max-old-space-size=128 \
    VIPS_CONCURRENCY=1
CMD ["node", "dist/start.js"]
