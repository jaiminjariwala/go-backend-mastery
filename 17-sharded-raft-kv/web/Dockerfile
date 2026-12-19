FROM node:22-alpine AS sources
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG RAFT_API_ORIGIN=http://raft-router:8084
ENV RAFT_API_ORIGIN=$RAFT_API_ORIGIN NEXT_TELEMETRY_DISABLED=1
FROM sources AS build
RUN npm run build

# The public console is a static build. Only the session gateway handles API calls.
FROM sources AS demo-build
ENV NEXT_PUBLIC_RAFT_DEMO=1
RUN npm run build && chmod -R a+rX public

FROM scratch AS public-site
COPY --from=demo-build /app/public/ /
COPY --from=demo-build /app/.next/server/app/index.html /index.html
COPY --from=demo-build /app/.next/static/ /_next/static/

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
