FROM node:24-bookworm-slim
WORKDIR /app
COPY --chown=node:node server.mjs backend.mjs sqlite.mjs schema.sql index.html ./
USER node
EXPOSE 3000
CMD ["node","server.mjs"]
