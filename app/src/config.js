'use strict';

/**
 * Central configuration. Every value comes from the environment so the same
 * image/artifact runs on Vagrant, Docker Compose, or bare metal.
 * Defaults match the hostnames used by the Vagrant/Ansible topology.
 */

function toInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toBool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

const config = {
  env: process.env.NODE_ENV || 'development',
  port: toInt(process.env.PORT, 8080),
  logLevel: (process.env.LOG_LEVEL || 'info').toLowerCase(),

  // MySQL - replaces the JDBC datasource (db01:3306/accounts)
  db: {
    host: process.env.DB_HOST || 'db01',
    port: toInt(process.env.DB_PORT, 3306),
    user: process.env.DB_USER || 'admin',
    password: process.env.DB_PASSWORD || 'admin123',
    database: process.env.DB_NAME || 'accounts',
    connectionLimit: toInt(process.env.DB_POOL_SIZE, 10),
    connectTimeout: toInt(process.env.DB_CONNECT_TIMEOUT_MS, 10000),
  },

  // Redis - replaces Memcached (redis01:11211 -> redis01:6379)
  cache: {
    host: process.env.REDIS_HOST || 'redis01',
    port: toInt(process.env.REDIS_PORT, 6379),
    password: process.env.REDIS_PASSWORD || undefined,
    db: toInt(process.env.REDIS_DB, 0),
    keyPrefix: process.env.REDIS_KEY_PREFIX || 'vprofile:user:',
    ttlSeconds: toInt(process.env.CACHE_TTL_SECONDS, 900),
    connectTimeout: toInt(process.env.REDIS_CONNECT_TIMEOUT_MS, 5000),
  },

  // MinIO - replaces the shared NFS mount (nfs01:9000)
  storage: {
    endPoint: process.env.MINIO_ENDPOINT || 'nfs01',
    port: toInt(process.env.MINIO_PORT, 9000),
    useSSL: toBool(process.env.MINIO_USE_SSL, false),
    accessKey: process.env.MINIO_ACCESS_KEY || 'minioadmin',
    secretKey: process.env.MINIO_SECRET_KEY || 'minioadmin',
    bucket: process.env.MINIO_BUCKET || 'vprofile-uploads',
    region: process.env.MINIO_REGION || 'us-east-1',
    presignExpirySeconds: toInt(process.env.MINIO_PRESIGN_SECONDS, 3600),
  },

  // RabbitMQ - unchanged broker, new client (rmq01:5672)
  mq: {
    host: process.env.RABBITMQ_HOST || 'rmq01',
    port: toInt(process.env.RABBITMQ_PORT, 5672),
    user: process.env.RABBITMQ_USER || 'test',
    password: process.env.RABBITMQ_PASSWORD || 'test',
    exchange: process.env.RABBITMQ_EXCHANGE || 'messages',
    managementPort: toInt(process.env.RABBITMQ_MANAGEMENT_PORT, 15672),
    heartbeat: toInt(process.env.RABBITMQ_HEARTBEAT, 30),
  },

  // Elasticsearch - optional search index (es01:9200)
  search: {
    url: process.env.ELASTICSEARCH_URL || 'http://es01:9200',
    index: process.env.ELASTICSEARCH_INDEX || 'users',
    enabled: toBool(process.env.ELASTICSEARCH_ENABLED, true),
    timeoutMs: toInt(process.env.ELASTICSEARCH_TIMEOUT_MS, 5000),
  },

  session: {
    secret: process.env.SESSION_SECRET || 'vprofile-session-secret-change-me',
    name: process.env.SESSION_COOKIE_NAME || 'VPROFILE_SESSION',
    ttlSeconds: toInt(process.env.SESSION_TTL_SECONDS, 1800),
    secure: toBool(process.env.SESSION_COOKIE_SECURE, false),
  },

  upload: {
    // Spring's multipart limit in the original app was 128 KB
    maxBytes: toInt(process.env.UPLOAD_MAX_BYTES, 131072),
    // Original code always saved the file as "<name>.png"
    extension: process.env.UPLOAD_EXTENSION || '.png',
  },

  bcryptRounds: toInt(process.env.BCRYPT_ROUNDS, 11),
};

module.exports = config;
