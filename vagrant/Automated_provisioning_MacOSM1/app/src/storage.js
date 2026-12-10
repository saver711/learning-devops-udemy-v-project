'use strict';

/**
 * MinIO object storage. Replaces the shared NFS directory that the Java app
 * wrote to (System.getProperty("catalina.home") + "/tmpFiles").
 *
 * Object key layout is the same flat file name the old code used
 * ("<name>.png"); profileImg keeps the file name and profileImgPath now holds
 * a durable object reference (minio://bucket/key) instead of a local path.
 */

const Minio = require('minio');
const defaultConfig = require('./config');
const createLogger = require('./logger');

class Storage {
  constructor(cfg = defaultConfig.storage, logger = createLogger()) {
    this.cfg = cfg;
    this.log = logger.child ? logger.child('minio') : logger;
    this.client = null;
    this.bucketReady = false;
  }

  objectPath(key) {
    return `minio://${this.cfg.bucket}/${key}`;
  }

  async init() {
    this.client = new Minio.Client({
      endPoint: this.cfg.endPoint,
      port: this.cfg.port,
      useSSL: this.cfg.useSSL,
      accessKey: this.cfg.accessKey,
      secretKey: this.cfg.secretKey,
      region: this.cfg.region,
    });
    await this.ensureBucket();
    this.log.info(`using bucket ${this.cfg.bucket} on ${this.cfg.endPoint}:${this.cfg.port}`);
    return this;
  }

  async ensureBucket() {
    const exists = await this.client.bucketExists(this.cfg.bucket);
    if (!exists) {
      await this.client.makeBucket(this.cfg.bucket, this.cfg.region);
      this.log.info(`created bucket ${this.cfg.bucket}`);
    }
    this.bucketReady = true;
    return true;
  }

  async put(key, buffer, contentType = 'image/png') {
    await this.client.putObject(this.cfg.bucket, key, buffer, buffer.length, {
      'Content-Type': contentType,
    });
    return this.objectPath(key);
  }

  async stat(key) {
    return this.client.statObject(this.cfg.bucket, key);
  }

  async presignedGet(key, expirySeconds = this.cfg.presignExpirySeconds) {
    return this.client.presignedGetObject(this.cfg.bucket, key, expirySeconds);
  }

  async remove(key) {
    await this.client.removeObject(this.cfg.bucket, key);
  }

  async ping() {
    if (!this.client) return false;
    try {
      return await this.client.bucketExists(this.cfg.bucket);
    } catch (error) {
      return false;
    }
  }
}

module.exports = Storage;
module.exports.Storage = Storage;
