'use strict';

/**
 * Service wiring. The Java app got these objects from the Spring context;
 * here they are created once and injected into the Express app.
 *
 * Startup policy:
 *   - MySQL is required for a useful app, but the process still starts if it is
 *     not up yet (Docker Compose / Vagrant boot ordering) and keeps retrying.
 *   - Redis, MinIO, RabbitMQ and Elasticsearch are degradable: the app boots,
 *     logs the problem, and the affected page reports it.
 */

const Database = require('./db');
const Cache = require('./cache');
const Storage = require('./storage');
const MessageBroker = require('./mq');
const Search = require('./search');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withRetry(label, fn, { attempts = 10, delayMs = 3000, log } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await fn();
      return true;
    } catch (error) {
      lastError = error;
      log.warn(`${label} not ready (attempt ${attempt}/${attempts}): ${error.message}`);
      if (attempt < attempts) await sleep(delayMs);
    }
  }
  log.error(`${label} unavailable after ${attempts} attempts: ${lastError.message}`);
  return false;
}

async function createServices({ config, log }) {
  const db = new Database(config.db, log);
  const cache = new Cache(config.cache, log);
  const storage = new Storage(config.storage, log);
  const mq = new MessageBroker(config.mq, log);
  const search = new Search(config.search, log);

  await withRetry('MySQL', () => db.init(), { log, attempts: 15, delayMs: 2000 });
  await withRetry('Redis', () => cache.init(), { log, attempts: 5, delayMs: 2000 });
  await withRetry('MinIO', () => storage.init(), { log, attempts: 5, delayMs: 2000 });

  const mqReady = await withRetry('RabbitMQ', () => mq.init(), { log, attempts: 5, delayMs: 2000 });
  if (mqReady) {
    try {
      await mq.startConsumer();
    } catch (error) {
      log.warn('RabbitMQ consumer could not start:', error.message);
    }
  }

  if (config.search.enabled) {
    const searchReady = await withRetry('Elasticsearch', () => search.request('/_cluster/health'), {
      log,
      attempts: 2,
      delayMs: 1000,
    });
    if (!searchReady) log.warn('Elasticsearch is optional; /user/elasticsearch will return an error page');
  }

  return { db, cache, storage, mq, search };
}

module.exports = { createServices, withRetry };
