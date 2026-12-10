'use strict';

/**
 * HTTP-level tests for the Express app. All backing services are in-memory
 * fakes, so these run anywhere (no MySQL/Redis/MinIO/RabbitMQ needed).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const ejs = require('ejs');
const request = require('supertest');

const createApp = require('../src/app');
const helpers = require('./helpers');

const silentLogger = {
  error() {},
  warn() {},
  info() {},
  debug() {},
  child() {
    return silentLogger;
  },
};

function build(overrides = {}) {
  const db = overrides.db || helpers.createFakeDb();
  const cache = overrides.cache || helpers.createFakeCache();
  const storage = overrides.storage || helpers.createFakeStorage();
  const mq = overrides.mq || helpers.createFakeMq();
  const search = overrides.search || helpers.createFakeSearch();
  const app = createApp({
    config: overrides.config || helpers.testConfig(),
    db,
    cache,
    storage,
    mq,
    search,
    logger: silentLogger,
  });
  return { app, db, cache, storage, mq, search };
}

async function loggedInAgent(app, username = 'admin_vp', password = 'secret123') {
  const agent = request.agent(app);
  await agent.post('/login').type('form').send({ username, password }).expect(302);
  return agent;
}

test('GET / renders the login page', async () => {
  const { app } = build();
  const response = await request(app).get('/').expect(200);
  assert.match(response.text, /Login/);
  assert.match(response.text, /Type your username/);
});

test('GET /login?error shows the authentication failure message', async () => {
  const { app } = build();
  const response = await request(app).get('/login?error').expect(200);
  assert.match(response.text, /Your username and password is invalid/);
});

test('GET /login?logout shows the logout confirmation', async () => {
  const { app } = build();
  const response = await request(app).get('/login?logout').expect(200);
  assert.match(response.text, /logged out successfully/);
});

test('GET /welcome redirects anonymous visitors to /login', async () => {
  const { app } = build();
  const response = await request(app).get('/welcome').expect(302);
  assert.equal(response.headers.location, '/login');
});

test('POST /login with a bad password redirects to /login?error', async () => {
  const user = await helpers.seedUser();
  const { app } = build({ db: helpers.createFakeDb([user]) });
  const response = await request(app).post('/login').type('form').send({ username: 'admin_vp', password: 'nope' });
  assert.equal(response.status, 302);
  assert.equal(response.headers.location, '/login?error');
});

test('POST /login authenticates and /welcome greets the user', async () => {
  const user = await helpers.seedUser();
  const { app } = build({ db: helpers.createFakeDb([user]) });
  const agent = await loggedInAgent(app);
  const welcome = await agent.get('/welcome').expect(200);
  assert.match(welcome.text, /Welcome, admin_vp!/);
});

test('GET /registration renders the sign up form', async () => {
  const { app } = build();
  const response = await request(app).get('/registration').expect(200);
  assert.match(response.text, /Sign Up/);
});

test('POST /registration rejects a short username and a mismatched password', async () => {
  const { app } = build();
  const response = await request(app)
    .post('/registration')
    .type('form')
    .send({ username: 'abc', userEmail: 'a@b.c', password: 'short', passwordConfirm: 'other' })
    .expect(200);
  assert.match(response.text, /Please use between 6 and 32 characters/);
  assert.match(response.text, /Try one with at least 8 characters/);
  assert.match(response.text, /These passwords don&#39;t match|These passwords don't match/);
});

test('POST /registration rejects a duplicate username', async () => {
  const user = await helpers.seedUser();
  const { app } = build({ db: helpers.createFakeDb([user]) });
  const response = await request(app)
    .post('/registration')
    .type('form')
    .send({ username: 'admin_vp', password: 'secret123', passwordConfirm: 'secret123' })
    .expect(200);
  assert.match(response.text, /User has already taken this Username/);
});

test('POST /registration creates the user, logs in and redirects to /welcome', async () => {
  const { app, db } = build();
  const agent = request.agent(app);
  const response = await agent
    .post('/registration')
    .type('form')
    .send({ username: 'newuser', userEmail: 'new@example.com', password: 'secret123', passwordConfirm: 'secret123' })
    .expect(302);
  assert.equal(response.headers.location, '/welcome');
  assert.equal(db.calls.insertUser, 1);
  const welcome = await agent.get('/welcome').expect(200);
  assert.match(welcome.text, /Welcome, newuser!/);
});

test('GET /users lists every user', async () => {
  const first = await helpers.seedUser();
  const second = await helpers.seedUser({ id: 8, username: 'Abrar Nirban' });
  const { app } = build({ db: helpers.createFakeDb([first, second]) });
  const response = await request(app).get('/users').expect(200);
  assert.match(response.text, /admin_vp/);
  assert.match(response.text, /Abrar Nirban/);
});

test('GET /users/:id is served from MySQL first, then from Redis', async () => {
  const user = await helpers.seedUser();
  const { app, cache } = build({ db: helpers.createFakeDb([user]) });

  const first = await request(app).get('/users/7').expect(200);
  assert.match(first.text, /Data is From DB and Data Inserted In Cache/);
  assert.ok(cache.store.has('vprofile:user:7'));

  const second = await request(app).get('/users/7').expect(200);
  assert.match(second.text, /Data is From Cache/);
});

test('GET /users/:id reports a Redis failure instead of crashing', async () => {
  const user = await helpers.seedUser();
  const cache = helpers.createFakeCache();
  cache.set = async () => false;
  const { app } = build({ db: helpers.createFakeDb([user]), cache });
  const response = await request(app).get('/users/7').expect(200);
  assert.match(response.text, /Redis Connection Failure/);
});

test('GET /users/:id returns the not-found page for an unknown id', async () => {
  const { app } = build();
  const response = await request(app).get('/users/9999').expect(404);
  assert.match(response.text, /User Not Found/);
});

test('GET /user/:username requires a login and renders the profile form', async () => {
  const user = await helpers.seedUser();
  const { app } = build({ db: helpers.createFakeDb([user]) });
  await request(app).get('/user/admin_vp').expect(302);
  const agent = await loggedInAgent(app);
  const response = await agent.get('/user/admin_vp').expect(200);
  assert.match(response.text, /Update User Profile/);
  assert.match(response.text, /value="admin_vp"/);
});

test('POST /user/:username updates the profile and drops the cached copy', async () => {
  const user = await helpers.seedUser();
  const { app, db, cache } = build({ db: helpers.createFakeDb([user]) });
  const agent = await loggedInAgent(app);
  await agent.get('/users/7').expect(200);
  assert.ok(cache.store.has('vprofile:user:7'));

  const response = await agent
    .post('/user/admin_vp')
    .type('form')
    .send({ username: 'admin_vp', userEmail: 'changed@example.com', skills: 'Node.js' })
    .expect(200);
  assert.match(response.text, /Welcome, admin_vp!/);
  assert.equal(db.calls.updateUser, 1);
  assert.ok(!cache.store.has('vprofile:user:7'), 'cached user should be invalidated');
});

test('POST /uploadFile stores the image in MinIO and records it on the user', async () => {
  const user = await helpers.seedUser();
  const { app, db, storage } = build({ db: helpers.createFakeDb([user]) });
  const agent = await loggedInAgent(app);
  const response = await agent
    .post('/uploadFile')
    .field('name', 'avatar')
    .field('userName', 'admin_vp')
    .attach('file', Buffer.from('89504e470d0a1a0a', 'hex'), 'avatar.png')
    .expect(200);
  assert.match(response.text, /You successfully uploaded file=avatar.png/);
  assert.ok(storage.objects.has('avatar.png'));
  assert.equal(db.calls.updateProfileImage, 1);
  const stored = db._users().find((candidate) => candidate.id === 7);
  assert.equal(stored.profileImg, 'avatar.png');
  assert.match(stored.profileImgPath, /^minio:\/\/vprofile-uploads\/avatar\.png$/);
});

test('POST /uploadFile rejects a file larger than the configured limit', async () => {
  const user = await helpers.seedUser();
  const { app } = build({ db: helpers.createFakeDb([user]) });
  const agent = await loggedInAgent(app);
  const response = await agent
    .post('/uploadFile')
    .field('name', 'big')
    .field('userName', 'admin_vp')
    .attach('file', Buffer.alloc(4096, 1), 'big.png')
    .expect(413);
  assert.match(response.text, /larger than 1 KB/);
});

test('POST /uploadFile rejects an empty file', async () => {
  const user = await helpers.seedUser();
  const { app } = build({ db: helpers.createFakeDb([user]) });
  const agent = await loggedInAgent(app);
  const response = await agent
    .post('/uploadFile')
    .field('name', 'empty')
    .field('userName', 'admin_vp')
    .attach('file', Buffer.alloc(0), 'empty.png')
    .expect(400);
  assert.match(response.text, /because the file was empty/);
});

test('GET /media/:key redirects to a presigned MinIO URL', async () => {
  const { app } = build();
  const response = await request(app).get('/media/avatar.png').expect(302);
  assert.match(response.headers.location, /X-Amz-Signature/);
});

test('GET /user/rabbit renders broker stats when RabbitMQ is up', async () => {
  const { app } = build({ mq: helpers.createFakeMq() });
  const response = await request(app).get('/user/rabbit').expect(200);
  assert.match(response.text, /RabbitMQ Initiated/);
});

test('GET /user/rabbit renders the error page when RabbitMQ is down', async () => {
  const { app } = build({ mq: helpers.createFakeMq({ connected: false }) });
  const response = await request(app).get('/user/rabbit').expect(200);
  assert.match(response.text, /RabbitMQ server is off/);
});

test('POST /user/rabbit/publish publishes messages on the fanout exchange', async () => {
  const user = await helpers.seedUser();
  const mq = helpers.createFakeMq();
  const { app } = build({ db: helpers.createFakeDb([user]), mq });
  const agent = await loggedInAgent(app);
  await agent.post('/user/rabbit/publish').type('form').send({ count: '3' }).expect(200);
  assert.equal(mq.published.length, 3);
  assert.match(mq.published[0], /^uuid = /);
});

test('Elasticsearch endpoints index, read, update and delete a user document', async () => {
  const user = await helpers.seedUser();
  const search = helpers.createFakeSearch();
  const { app } = build({ db: helpers.createFakeDb([user]), search });

  const indexed = await request(app).get('/user/elasticsearch').expect(200);
  assert.match(indexed.text, /Users indexed successfully/);

  const viewed = await request(app).get('/rest/users/view/7').expect(200);
  assert.match(viewed.text, /admin_vp/);

  await request(app).get('/rest/users/update/7').expect(200);
  const deleted = await request(app).get('/rest/users/delete/7').expect(200);
  assert.match(deleted.text, /deleted/);
});

test('GET /healthz reports the state of every dependency', async () => {
  const { app } = build();
  const response = await request(app).get('/healthz').expect(200);
  assert.equal(response.body.status, 'ok');
  assert.deepEqual(Object.keys(response.body.services).sort(), [
    'db',
    'elasticsearch',
    'minio',
    'rabbitmq',
    'redis',
  ]);
});

test('unknown routes render the 404 page', async () => {
  const { app } = build();
  const response = await request(app).get('/does-not-exist').expect(404);
  assert.match(response.text, /User Not Found/);
});

test('a database outage renders the database error page', async () => {
  const db = helpers.createFakeDb();
  db.listUsers = async () => {
    const error = new Error('connect ECONNREFUSED 192.168.56.15:3306');
    error.code = 'ECONNREFUSED';
    throw error;
  };
  const { app } = build({ db });
  const response = await request(app).get('/users').expect(500);
  assert.match(response.text, /Database Connection Error/);
});

test('every EJS view compiles and renders with sample data', async () => {
  const viewsDir = path.join(__dirname, '..', 'src', 'views');
  const sampleUser = {
    id: 7,
    username: 'admin_vp',
    userEmail: 'admin@visualpathit.com',
    fatherName: 'A',
    motherName: 'B',
    gender: 'male',
    maritalStatus: 'unMarried',
    language: 'english',
    profileImg: null,
  };
  const locals = {
    esc: (value) => (value === null || value === undefined ? '' : String(value)),
    currentUser: 'admin_vp',
    avatarUrl: '/resources/Images/user/user.png',
    form: {},
    errors: {},
    user: sampleUser,
    users: [{ id: 7, username: 'admin_vp' }],
    result: 'Users indexed successfully',
    res: 'created',
    stats: { connections: 1, channels: 1, exchanges: 1, queues: 1, source: 'client' },
    error: null,
    message: null,
    errorMessage: 'sample',
  };
  const files = [
    'login.ejs',
    'registration.ejs',
    'welcome.ejs',
    'index_home.ejs',
    'user.ejs',
    'userList.ejs',
    'userUpdate.ejs',
    'upload.ejs',
    'rabbitmq.ejs',
    'rabbitmq-error.ejs',
    'elasticeSearchRes.ejs',
    'error/404.ejs',
    'error/500.ejs',
    'error/database-error.ejs',
  ];
  for (const file of files) {
    const html = await ejs.renderFile(path.join(viewsDir, file), locals, { async: true });
    assert.ok(html.length > 50, `${file} should render content`);
  }
});
