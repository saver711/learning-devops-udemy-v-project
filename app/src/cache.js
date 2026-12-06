'use strict';

/**
 * Redis cache. Replaces MemcachedUtils (spymemcached) from the Java app.
 *
 * Same contract as before: a user record is cached under the user id for
 * CACHE_TTL_SECONDS (the Java code used 900s), and any cache problem is
 * logged and treated as a miss instead of failing the request - the old code
 * fell back from the active to the standby Memcached node; Redis is a single
 * logical node here, so the fallback is "go to the database".
 */

const { createClient } = require('redis');
const defaultConfig = require('./config');
const createLogger = require('./logger');

class Cache {
  constructor(cfg = defaultConfig.cache, logger = createLogger()) {
    this.cfg = cfg;
    this.log = logger.child ? logger.child('redis') : logger;
    this.client = null;
    this.ready = false;
  }

  key(id) {
    return `${this.cfg.keyPrefix}${id}`;
  }

  async init() {
    this.client = createClient({
      socket: {
        host: this.cfg.host,
        port: this.cfg.port,
        connectTimeout: this.cfg.connectTimeout || 5000,
        reconnectStrategy: (retries) => Math.min(1000 + retries * 200, 5000),
      },
      password: this.cfg.password,
      database: this.cfg.db || 0,
    });
    this.client.on('error', (error) => {
      this.ready = false;
      this.log.warn('redis error:', error.message);
    });
    this.client.on('ready', () => {
      this.ready = true;
      this.log.info(`connected to redis://${this.cfg.host}:${this.cfg.port}/${this.cfg.db || 0}`);
    });
    await this.client.connect();
    this.ready = true;
    return this;
  }

  async get(id) {
    if (!this.client || !this.ready) return null;
    try {
      const raw = await this.client.get(this.key(id));
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (error) {
      this.log.warn(`cache read failed for ${id}:`, error.message);
      return null;
    }
  }

  /**
   * @returns {Promise<boolean>} true when the value really landed in Redis.
   */
  async set(id, value, ttlSeconds = this.cfg.ttlSeconds) {
    if (!this.client || !this.ready) return false;
    try {
      await this.client.set(this.key(id), JSON.stringify(value), { EX: ttlSeconds });
      return true;
    } catch (error) {
      this.log.warn(`cache write failed for ${id}:`, error.message);
      return false;
    }
  }

  async del(id) {
    if (!this.client || !this.ready) return false;
    try {
      await this.client.del(this.key(id));
      return true;
    } catch (error) {
      this.log.warn(`cache delete failed for ${id}:`, error.message);
      return false;
    }
  }

  async ping() {
    if (!this.client) return false;
    try {
      return (await this.client.ping()) === 'PONG';
    } catch (error) {
      return false;
    }
  }

  async close() {
    if (this.client) {
      try {
        await this.client.quit();
      } catch (error) {
        this.client.disconnect();
      }
    }
    this.client = null;
    this.ready = false;
  }
}

module.exports = Cache;
module.exports.Cache = Cache;
