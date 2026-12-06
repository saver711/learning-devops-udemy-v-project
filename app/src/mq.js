'use strict';

/**
 * RabbitMQ producer + consumer. Replaces spring-rabbit's RabbitTemplate and
 * the @RabbitListener consumer, keeping the same topology the Java app used:
 * one fanout exchange called "messages", anonymous exclusive queues.
 */

const amqp = require('amqplib');
const defaultConfig = require('./config');
const createLogger = require('./logger');

class MessageBroker {
  constructor(cfg = defaultConfig.mq, logger = createLogger()) {
    this.cfg = cfg;
    this.log = logger.child ? logger.child('rabbitmq') : logger;
    this.connection = null;
    this.channel = null;
    this.queueName = null;
    this.consumed = 0;
  }

  async init() {
    await this.connect();
    return this;
  }

  async connect() {
    this.connection = await amqp.connect({
      protocol: 'amqp',
      hostname: this.cfg.host,
      port: this.cfg.port,
      username: this.cfg.user,
      password: this.cfg.password,
      heartbeat: this.cfg.heartbeat || 30,
    });
    this.connection.on('error', (error) => this.log.warn('connection error:', error.message));
    this.connection.on('close', () => {
      this.log.warn('connection closed');
      this.channel = null;
    });
    this.channel = await this.connection.createChannel();
    await this.channel.assertExchange(this.cfg.exchange, 'fanout', { durable: false });
    this.log.info(`connected to amqp://${this.cfg.host}:${this.cfg.port}, exchange "${this.cfg.exchange}"`);
    return this.connection;
  }

  async ensureChannel() {
    if (this.channel) return this.channel;
    await this.connect();
    return this.channel;
  }

  isConnected() {
    return Boolean(this.connection && this.channel);
  }

  /**
   * Publishes a message on the fanout exchange (ProducerServiceImpl).
   */
  async publish(message) {
    const channel = await this.ensureChannel();
    const payload = Buffer.from(String(message));
    const ok = channel.publish(this.cfg.exchange, '', payload);
    if (!ok) await new Promise((resolve) => channel.once('drain', resolve));
    this.log.info(`sent "${message}"`);
    return true;
  }

  /**
   * Consumes from an anonymous, exclusive queue bound to the fanout exchange
   * (ConsumerServiceImpl). The callback mirrors the old println, and the count
   * is exposed for the /user/rabbit status page.
   */
  async startConsumer(onMessage) {
    const channel = await this.ensureChannel();
    const queue = await channel.assertQueue('', { exclusive: true });
    this.queueName = queue.queue;
    await channel.bindQueue(queue.queue, this.cfg.exchange, '');
    await channel.consume(
      queue.queue,
      (msg) => {
        if (!msg) return;
        this.consumed += 1;
        const text = msg.content.toString();
        this.log.info(`consumed "${text}"`);
        if (typeof onMessage === 'function') onMessage(text, msg);
      },
      { noAck: true }
    );
    this.log.info(`consumer bound to queue ${queue.queue}`);
    return queue.queue;
  }

  /**
   * Real broker numbers for the RabbitMQ page: the management API when it is
   * reachable (rabbitmq:management plugin), otherwise the facts this process
   * can see itself.
   */
  async stats() {
    try {
      const auth = Buffer.from(`${this.cfg.user}:${this.cfg.password}`).toString('base64');
      const response = await fetch(
        `http://${this.cfg.host}:${this.cfg.managementPort}/api/overview`,
        { headers: { Authorization: `Basic ${auth}` }, signal: AbortSignal.timeout(3000) }
      );
      if (response.ok) {
        const body = await response.json();
        const totals = body.object_totals || {};
        return {
          source: 'management-api',
          connections: totals.connections ?? 0,
          channels: totals.channels ?? 0,
          exchanges: totals.exchanges ?? 0,
          queues: totals.queues ?? 0,
          version: body.rabbitmq_version,
        };
      }
    } catch (error) {
      this.log.debug('management API unavailable:', error.message);
    }
    return {
      source: 'client',
      connections: this.isConnected() ? 1 : 0,
      channels: this.channel ? 1 : 0,
      exchanges: 1,
      queues: this.queueName ? 1 : 0,
    };
  }

  async ping() {
    return this.isConnected();
  }

  async close() {
    try {
      if (this.channel) await this.channel.close();
    } catch (error) {
      /* ignore */
    }
    try {
      if (this.connection) await this.connection.close();
    } catch (error) {
      /* ignore */
    }
    this.channel = null;
    this.connection = null;
  }
}

module.exports = MessageBroker;
module.exports.MessageBroker = MessageBroker;
