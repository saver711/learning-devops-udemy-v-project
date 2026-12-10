'use strict';

/**
 * Elasticsearch integration. The Java app used the REST high-level client
 * against index "users", document type "_doc". This module keeps the same
 * index/document layout but talks plain HTTP (global fetch), so it works with
 * Elasticsearch 7 and 8 without a heavyweight client.
 *
 * Search is optional: when ELASTICSEARCH_ENABLED=false or the cluster is
 * unreachable the app keeps working and the page reports the error.
 */

const defaultConfig = require('./config');
const createLogger = require('./logger');

class Search {
  constructor(cfg = defaultConfig.search, logger = createLogger()) {
    this.cfg = cfg;
    this.log = logger.child ? logger.child('elasticsearch') : logger;
  }

  get baseUrl() {
    return this.cfg.url.replace(/\/$/, '');
  }

  async request(path, options = {}) {
    const response = await fetch(`${this.baseUrl}${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      signal: AbortSignal.timeout(this.cfg.timeoutMs || 5000),
    });
    const text = await response.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch (error) {
      body = { raw: text };
    }
    if (!response.ok) {
      const reason = body && body.error ? JSON.stringify(body.error) : `HTTP ${response.status}`;
      throw new Error(`elasticsearch ${path} failed: ${reason}`);
    }
    return body;
  }

  async indexUser(user) {
    const document = {
      name: user.username,
      DOB: user.dateOfBirth,
      fatherName: user.fatherName,
      motherName: user.motherName,
      gender: user.gender,
      nationality: user.nationality,
      phoneNumber: user.phoneNumber,
    };
    const result = await this.request(`/${this.cfg.index}/_doc/${user.id}`, {
      method: 'PUT',
      body: JSON.stringify(document),
    });
    return result.result || 'indexed';
  }

  async getUser(id) {
    const result = await this.request(`/${this.cfg.index}/_doc/${id}`, { method: 'GET' });
    return result._source || null;
  }

  async updateUser(id, patch) {
    const result = await this.request(`/${this.cfg.index}/_update/${id}`, {
      method: 'POST',
      body: JSON.stringify({ doc: patch }),
    });
    return result.result || 'updated';
  }

  async deleteUser(id) {
    const result = await this.request(`/${this.cfg.index}/_doc/${id}`, { method: 'DELETE' });
    return result.result || 'deleted';
  }

  async ping() {
    if (!this.cfg.enabled) return false;
    try {
      await this.request('/_cluster/health');
      return true;
    } catch (error) {
      return false;
    }
  }
}

module.exports = Search;
module.exports.Search = Search;
