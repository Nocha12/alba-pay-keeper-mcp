FROM node:22-alpine

# Remove bundled package managers not needed at runtime (zero runtime dependencies)
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules /opt/yarn* \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/yarn /usr/local/bin/yarnpkg /usr/local/bin/corepack

WORKDIR /app

COPY package.json ./
COPY src ./src

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8000

EXPOSE 8000

USER node

CMD ["node", "src/mcp-server.js", "--http"]
