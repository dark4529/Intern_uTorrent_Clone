#!/bin/sh
# Start command of the container: both databases, then the application.
# Everything lives inside this one container and starts empty again when Vercel replaces it.
mariadbd --user=mysql --bind-address=127.0.0.1 --port=3306 --innodb-buffer-pool-size=48M --performance-schema=off --skip-log-bin &
mongod --bind_ip 127.0.0.1 --dbpath /data/db --wiredTigerCacheSizeGB 0.25 --logpath /dev/null &
GATEWAY=true exec node scripts/start.mjs
