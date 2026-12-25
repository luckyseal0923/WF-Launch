FROM node:24-alpine
WORKDIR /srv/wf-launch
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit
COPY packages/ ./packages/
COPY apps/ ./apps/
USER node
EXPOSE 3100
CMD ["node","apps/web/server.mjs"]
