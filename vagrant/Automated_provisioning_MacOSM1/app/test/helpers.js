'use strict';

/**
 * In-memory stand-ins for MySQL, Redis, MinIO, RabbitMQ and Elasticsearch so
 * the HTTP surface can be exercised without the real services.
 */

const bcrypt = require('bcryptjs');
const defaultConfig = require('../src/config');

function clone(value) {
  return value === null || value === undefined ? value : JSON.parse(JSON.stringify(value));
}

function createFakeDb(seed = []) {
  const users = seed.map((user, index) => ({
    id: user.id || index + 1,
    username: user.username,
    password: user.password,
    userEmail: user.userEmail || null,
    profileImg: user.profileImg || null,
    profileImgPath: user.profileImgPath || null,
    dateOfBirth: null,
    fatherName: null,
    motherName: null,
    gender: null,
    maritalStatus: null,
    permanentAddress: null,
    tempAddress: null,
    primaryOccupation: null,
    secondaryOccupation: null,
    skills: null,
    phoneNumber: null,
    secondaryPhoneNumber: null,
    nationality: null,
    language: null,
    workingExperience: null,
    roles: user.roles || ['ROLE_USER'],
  }));
  let nextId = users.reduce((max, user) => Math.max(max, user.id), 0) + 1;
  const calls = { insertUser: 0, updateUser: 0, updateProfileImage: 0 };

  return {
    calls,
    async init() {
      return this;
    },
    async ping() {
      return true;
    },
    async listUsers() {
      return users.map((user) => ({
        id: user.id,
        username: user.username,
        userEmail: user.userEmail,
        profileImg: user.profileImg,
      }));
    },
    async findById(id) {
      const user = users.find((candidate) => String(candidate.id) === String(id));
      return user ? clone(user) : null;
    },
    async findByUsername(username) {
      const user = users.find((candidate) => candidate.username === username);
      return user ? clone(user) : null;
    },
    async rolesForUser() {
      return ['ROLE_USER'];
    },
    async listRoles() {
      return [
        { id: 1, name: 'ROLE_USER' },
        { id: 2, name: 'ROLE_ADMIN' },
      ];
    },
    async insertUser(user) {
      calls.insertUser += 1;
      const record = { id: nextId, roles: ['ROLE_USER'], ...clone(user) };
      nextId += 1;
      users.push(record);
      return record.id;
    },
    async updateUser(user) {
      calls.updateUser += 1;
      const index = users.findIndex((candidate) => candidate.id === user.id);
      if (index >= 0) users[index] = { ...users[index], ...clone(user) };
      return true;
    },
    async updateProfileImage(userId, imageName, imagePath) {
      calls.updateProfileImage += 1;
      const index = users.findIndex((candidate) => candidate.id === userId);
      if (index >= 0) {
        users[index].profileImg = imageName;
        users[index].profileImgPath = imagePath;
      }
      return true;
    },
    async close() {},
    _users: () => users,
  };
}

function createFakeCache() {
  const store = new Map();
  return {
    store,
    ready: true,
    async init() {
      return this;
    },
    key: (id) => `vprofile:user:${id}`,
    async get(id) {
      const raw = store.get(`vprofile:user:${id}`);
      return raw ? clone(raw) : null;
    },
    async set(id, value) {
      store.set(`vprofile:user:${id}`, clone(value));
      return true;
    },
    async del(id) {
      store.delete(`vprofile:user:${id}`);
      return true;
    },
    async ping() {
      return true;
    },
    async close() {},
  };
}

function createFakeStorage() {
  const objects = new Map();
  return {
    objects,
    async init() {
      return this;
    },
    async put(key, buffer) {
      objects.set(key, buffer);
      return `minio://vprofile-uploads/${key}`;
    },
    async stat(key) {
      return { size: objects.get(key) ? objects.get(key).length : 0 };
    },
    async presignedGet(key) {
      return `http://nfs01:9000/vprofile-uploads/${key}?X-Amz-Signature=test`;
    },
    async remove(key) {
      objects.delete(key);
    },
    async ping() {
      return true;
    },
  };
}

function createFakeMq(options = {}) {
  const connected = options.connected !== false;
  const published = [];
  return {
    published,
    isConnected: () => connected,
    async publish(message) {
      published.push(message);
      return true;
    },
    async stats() {
      return { source: 'client', connections: 1, channels: 1, exchanges: 1, queues: 1 };
    },
    async ping() {
      return connected;
    },
    async close() {},
  };
}

function createFakeSearch() {
  const documents = new Map();
  return {
    documents,
    async indexUser(user) {
      documents.set(String(user.id), { name: user.username, gender: user.gender });
      return 'created';
    },
    async getUser(id) {
      return documents.get(String(id)) || null;
    },
    async updateUser() {
      return 'updated';
    },
    async deleteUser(id) {
      documents.delete(String(id));
      return 'deleted';
    },
    async ping() {
      return true;
    },
  };
}

function testConfig(overrides = {}) {
  return {
    ...defaultConfig,
    env: 'test',
    bcryptRounds: 4,
    session: { ...defaultConfig.session, secret: 'test-secret', ttlSeconds: 600 },
    upload: { ...defaultConfig.upload, maxBytes: 1024 },
    ...overrides,
  };
}

async function seedUser(overrides = {}) {
  return {
    id: 7,
    username: 'admin_vp',
    password: await bcrypt.hash('secret123', 4),
    userEmail: 'admin@visualpathit.com',
    roles: ['ROLE_USER', 'ROLE_ADMIN'],
    ...overrides,
  };
}

module.exports = {
  createFakeDb,
  createFakeCache,
  createFakeStorage,
  createFakeMq,
  createFakeSearch,
  testConfig,
  seedUser,
};
