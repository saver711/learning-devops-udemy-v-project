'use strict';

/**
 * Unit tests for the pure logic: registration validation, profile mapping,
 * the Redis cache-aside read, and HTML escaping.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const users = require('../src/users');
const { escapeHtml } = require('../src/app');
const config = require('../src/config');
const helpers = require('./helpers');

test('config defaults match the Vagrant/Ansible topology hostnames', () => {
  assert.equal(config.db.host, process.env.DB_HOST || 'db01');
  assert.equal(config.cache.host, process.env.REDIS_HOST || 'redis01');
  assert.equal(config.storage.endPoint, process.env.MINIO_ENDPOINT || 'nfs01');
  assert.equal(config.mq.host, process.env.RABBITMQ_HOST || 'rmq01');
  assert.equal(config.cache.ttlSeconds, Number(process.env.CACHE_TTL_SECONDS || 900));
  assert.equal(config.upload.maxBytes, Number(process.env.UPLOAD_MAX_BYTES || 131072));
});

test('validateRegistration requires a username and password', async () => {
  const errors = await users.validateRegistration({ username: '', password: '', passwordConfirm: '' }, async () => null);
  assert.equal(errors.username, 'This field is required.');
  assert.equal(errors.password, 'This field is required.');
});

test('validateRegistration enforces the 6-32 and 8-32 length rules', async () => {
  const errors = await users.validateRegistration(
    { username: 'abc', password: 'short', passwordConfirm: 'short' },
    async () => null
  );
  assert.equal(errors.username, 'Please use between 6 and 32 characters.');
  assert.equal(errors.password, 'Try one with at least 8 characters.');
});

test('validateRegistration rejects a username that already exists', async () => {
  const errors = await users.validateRegistration(
    { username: 'admin_vp', password: 'secret123', passwordConfirm: 'secret123' },
    async () => ({ id: 7 })
  );
  assert.equal(errors.username, 'User has already taken this Username.');
});

test('validateRegistration rejects mismatched passwords', async () => {
  const errors = await users.validateRegistration(
    { username: 'newuser', password: 'secret123', passwordConfirm: 'secret124' },
    async () => null
  );
  assert.equal(errors.passwordConfirm, "These passwords don't match.");
});

test('validateRegistration passes a valid form', async () => {
  const errors = await users.validateRegistration(
    { username: 'newuser', password: 'secret123', passwordConfirm: 'secret123' },
    async () => null
  );
  assert.deepEqual(errors, {});
});

test('buildNewUser trims input and maps every profile field', () => {
  const user = users.buildNewUser({
    username: '  newuser  ',
    userEmail: ' new@example.com ',
    password: 'secret123',
    skills: ' Node.js ',
    phoneNumber: '01000000000',
  });
  assert.equal(user.username, 'newuser');
  assert.equal(user.userEmail, 'new@example.com');
  assert.equal(user.skills, 'Node.js');
  assert.equal(user.phoneNumber, '01000000000');
  assert.equal(user.password, 'secret123');
});

test('applyProfileUpdate keeps the id and overwrites submitted fields', () => {
  const updated = users.applyProfileUpdate(
    { id: 7, username: 'admin_vp', skills: 'Java' },
    { username: 'admin_vp', skills: 'Node.js', gender: 'male' }
  );
  assert.equal(updated.id, 7);
  assert.equal(updated.skills, 'Node.js');
  assert.equal(updated.gender, 'male');
});

test('getUserWithCache reports a miss, a fill and a hit', async () => {
  const db = helpers.createFakeDb([{ id: 7, username: 'admin_vp' }]);
  const cache = helpers.createFakeCache();

  const miss = await users.getUserWithCache(7, { db, cache });
  assert.equal(miss.result, 'Data is From DB and Data Inserted In Cache !!');
  assert.equal(miss.user.username, 'admin_vp');

  const hit = await users.getUserWithCache(7, { db, cache });
  assert.equal(hit.result, 'Data is From Cache');
});

test('getUserWithCache returns a null user for an unknown id', async () => {
  const db = helpers.createFakeDb();
  const cache = helpers.createFakeCache();
  const result = await users.getUserWithCache(404, { db, cache });
  assert.equal(result.user, null);
});

test('escapeHtml neutralises markup', () => {
  assert.equal(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(0), '0');
});
