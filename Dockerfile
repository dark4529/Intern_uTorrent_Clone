# The hosted version: interface, two clients, tracker, MariaDB and MongoDB in one container.
FROM node:16.20.2-bookworm-slim AS build
WORKDIR /app
COPY server/package*.json server/
COPY client/package*.json client/
RUN npm --prefix server ci --no-audit --no-fund && npm --prefix client ci --no-audit --no-fund
COPY . .
RUN npm run build && npm --prefix server prune --omit=dev --no-audit --no-fund

FROM node:16.20.2-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl gnupg mariadb-server \
 && curl -fsSL https://pgp.mongodb.com/server-7.0.asc | gpg --dearmor -o /usr/share/keyrings/mongodb.gpg \
 && echo "deb [signed-by=/usr/share/keyrings/mongodb.gpg] https://repo.mongodb.org/apt/debian bookworm/mongodb-org/7.0 main" > /etc/apt/sources.list.d/mongodb.list \
 && apt-get update && apt-get install -y --no-install-recommends mongodb-org-server \
 && apt-get purge -y curl gnupg && apt-get autoremove -y && rm -rf /var/lib/apt/lists/* /var/lib/mysql/* \
 && mariadb-install-db --user=mysql --auth-root-authentication-method=normal --skip-test-db > /dev/null \
 && mkdir -p /data/db /run/mysqld && chown mysql:mysql /run/mysqld

WORKDIR /app
COPY package.json ./
COPY scripts scripts
COPY --from=build /app/server/package.json server/
COPY --from=build /app/server/node_modules server/node_modules
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/client/dist client/dist
RUN npm run generate -- --size 600MB --episodes 6 --out "samples/My Series"

# The databases are reachable only from inside the container, therefore root has no password.
ENV NODE_ENV=production MYSQL_HOST=127.0.0.1 MYSQL_PORT=3306 MYSQL_USER=root MONGO_URL=mongodb://127.0.0.1:27017 \
    BROWSE_ROOT=samples LOCAL_ONLY=true
EXPOSE 80
CMD ["sh", "scripts/container.sh"]
