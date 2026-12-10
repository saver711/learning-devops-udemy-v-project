'use strict';

/**
 * VProfile web app - Node.js entrypoint.
 *
 *   MySQL (db01)        -> accounts database
 *   Redis (redis01)        -> user cache + session store      (was Memcached)
 *   MinIO (nfs01)       -> uploaded profile images         (was NFS)
 *   RabbitMQ (rmq01)    -> "messages" fanout exchange
 *   Elasticsearch (es01)-> optional user search index
 *   Nginx (web01)       -> load balancer in front of app01/app02
 */

const http = require('http');
const config = require('./src/config');
const createLogger = require('./src/logger');
const createApp = require('./src/app');
const { createServices } = require('./src/bootstrap');

async function start() {
  const log = createLogger(config.logLevel);
  log.info(`starting vprofile ${config.env} on port ${config.port}`);

  const services = await createServices({ config, log });

  let sessionStore;
  if (services.cache && services.cache.ready && services.cache.client) {
    try {
      const RedisStore = require('connect-redis').default;
      sessionStore = new RedisStore({ client: services.cache.client, prefix: 'vprofile:sess:' });
      log.info('sessions stored in Redis');
    } catch (error) {
      log.warn('Redis session store unavailable, using in-memory sessions:', error.message);
    }
  }
  if (!sessionStore) {
    log.warn('in-memory sessions in use: run more than one app node behind the load balancer only with Redis up');
  }

  const app = createApp({ config, logger: log, sessionStore, ...services });
  const server = http.createServer(app);

  server.listen(config.port, () => {
    log.info(`listening on http://0.0.0.0:${config.port}`);
  });

  const shutdown = async (signal) => {
    log.info(`${signal} received, shutting down`);
    server.close(async () => {
      await Promise.allSettled([
        services.db.close(),
        services.cache.close(),
        services.mq.close(),
      ]);
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 15000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  return { server, services };
}

if (require.main === module) {
  start().catch((error) => {
    console.error('fatal startup error:', error);
    process.exit(1);
  });
}

module.exports = { start };
