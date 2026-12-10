'use strict';

/**
 * Express application. This is the Node.js replacement for:
 *   - web.xml + Spring MVC DispatcherServlet (routing)
 *   - UserController / FileUploadController / RabbitMqController / ElasticSearchController
 *   - appconfig-security.xml (session login, ROLE_USER gate, logout)
 *   - InternalResourceViewResolver + JSP views  ->  EJS views in src/views
 *
 * Every external dependency is injected so the app can be exercised in tests
 * with in-memory fakes.
 */

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const multer = require('multer');

const defaultConfig = require('./config');
const auth = require('./auth');
const userService = require('./users');
const createLogger = require('./logger');

const VIEWS_DIR = path.join(__dirname, 'views');
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createApp({ config = defaultConfig, db, cache, storage, mq, search, sessionStore, logger } = {}) {
  if (!db) throw new Error('createApp requires a db');
  const log = logger && logger.child ? logger.child('http') : logger || createLogger(config.logLevel);
  const app = express();

  app.set('view engine', 'ejs');
  app.set('views', VIEWS_DIR);
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(express.urlencoded({ extended: true, limit: '256kb' }));
  app.use(express.json({ limit: '256kb' }));

  // <mvc:resources mapping="/resources/**" location="/resources/"/>
  app.use(
    '/resources',
    express.static(path.join(PUBLIC_DIR, 'resources'), { maxAge: '1h', fallthrough: true })
  );

  app.use(
    session({
      name: config.session.name,
      secret: config.session.secret,
      store: sessionStore,
      resave: false,
      saveUninitialized: false,
      rolling: true,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.session.secure,
        maxAge: config.session.ttlSeconds * 1000,
      },
    })
  );

  // Locals every view can rely on (JSP had the JSTL implicit objects).
  app.use((req, res, next) => {
    res.locals.esc = escapeHtml;
    res.locals.currentUser = auth.currentUser(req);
    res.locals.avatarUrl = '/resources/Images/user/user.png';
    res.locals.form = {};
    res.locals.errors = {};
    res.locals.user = null;
    res.locals.users = [];
    res.locals.result = '';
    res.locals.res = '';
    res.locals.stats = {};
    res.locals.error = null;
    res.locals.message = null;
    res.locals.errorMessage = '';
    next();
  });

  async function avatarFor(username) {
    try {
      const user = await db.findByUsername(username);
      if (user && user.profileImg) return `/media/${encodeURIComponent(user.profileImg)}`;
    } catch (error) {
      log.debug('avatar lookup failed:', error.message);
    }
    return '/resources/Images/user/user.png';
  }

  // ---------------------------------------------------------------- login ---
  // GET "/" rendered the login view in the original controller; the security
  // config redirected unauthenticated visitors to /login, which is the same page.
  app.get('/', (req, res) => {
    res.render('login', {
      error: req.query.error !== undefined ? 'Your username and password is invalid.' : null,
      message: req.query.logout !== undefined ? 'You have been logged out successfully.' : null,
    });
  });

  app.get('/login', (req, res) => {
    res.render('login', {
      error: req.query.error !== undefined ? 'Your username and password is invalid.' : null,
      message: req.query.logout !== undefined ? 'You have been logged out successfully.' : null,
    });
  });

  app.post('/login', async (req, res, next) => {
    const username = (req.body.username || '').trim();
    const password = req.body.password || '';
    try {
      const user = username ? await db.findByUsername(username) : null;
      if (!user || !(await auth.verifyPassword(password, user.password))) {
        // AuthenticationFailureHandler -> "/login?error"
        return res.redirect('/login?error');
      }
      await auth.login(req, user);
      return res.redirect('/welcome');
    } catch (error) {
      return next(error);
    }
  });

  async function doLogout(req, res) {
    await auth.logout(req);
    res.clearCookie(config.session.name);
    res.redirect('/login?logout');
  }

  app.get('/logout', doLogout);
  app.post('/logout', doLogout);

  // --------------------------------------------------------- registration ---
  app.get('/registration', (req, res) => {
    res.render('registration', { form: {}, errors: {} });
  });

  app.post('/registration', async (req, res, next) => {
    const form = req.body || {};
    try {
      const errors = await userService.validateRegistration(form, (username) => db.findByUsername(username));
      if (Object.keys(errors).length > 0) {
        return res.status(200).render('registration', { form, errors });
      }
      const newUser = userService.buildNewUser(form);
      newUser.password = await auth.hashPassword(form.password, config.bcryptRounds);
      const id = await db.insertUser(newUser);
      const created = await db.findById(id);
      await auth.login(req, created);
      return res.redirect('/welcome');
    } catch (error) {
      return next(error);
    }
  });

  // -------------------------------------------------------------- pages ----
  app.get('/welcome', auth.requireRole('ROLE_USER'), async (req, res) => {
    res.render('welcome', { avatarUrl: await avatarFor(auth.currentUser(req)) });
  });

  app.get('/index', (req, res) => {
    res.render('index_home', {});
  });

  app.get('/users', async (req, res, next) => {
    try {
      const list = await db.listUsers();
      res.render('userList', { users: list });
    } catch (error) {
      next(error);
    }
  });

  // GET /users/{id} - cache-aside read through Redis (was Memcached)
  app.get('/users/:id', async (req, res, next) => {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) {
      return res.status(404).render('error/404', { errorMessage: 'User not found' });
    }
    try {
      const { user, result } = await userService.getUserWithCache(id, { db, cache });
      if (!user) {
        return res.status(404).render('error/404', { errorMessage: 'User not found' });
      }
      return res.render('user', { user, result });
    } catch (error) {
      return next(error);
    }
  });

  // ----------------------------------------------------------- rabbitmq ----
  app.get('/user/rabbit', async (req, res) => {
    try {
      if (!mq || !mq.isConnected()) throw new Error('RabbitMQ connection is closed');
      const stats = await mq.stats();
      return res.render('rabbitmq', { stats });
    } catch (error) {
      log.warn('rabbitmq status check failed:', error.message);
      return res.render('rabbitmq-error', {});
    }
  });

  // Publishes test messages (the Java app had this behind a commented-out
  // controller method); it makes the producer/consumer path demonstrable.
  app.post('/user/rabbit/publish', auth.requireAuth, async (req, res) => {
    try {
      if (!mq || !mq.isConnected()) throw new Error('RabbitMQ connection is closed');
      const count = Math.min(Number.parseInt(req.body.count, 10) || 20, 100);
      for (let i = 0; i < count; i += 1) {
        await mq.publish(`uuid = ${crypto.randomUUID()}`);
      }
      const stats = await mq.stats();
      return res.render('rabbitmq', { stats });
    } catch (error) {
      log.warn('rabbitmq publish failed:', error.message);
      return res.render('rabbitmq-error', {});
    }
  });

  // ------------------------------------------------------- elasticsearch ---
  app.get('/user/elasticsearch', async (req, res, next) => {
    try {
      const list = await db.listUsers();
      for (const item of list) {
        const full = await db.findById(item.id);
        await search.indexUser(full);
      }
      return res.render('elasticeSearchRes', { result: 'Users indexed successfully' });
    } catch (error) {
      return next(error);
    }
  });

  app.get('/rest/users/view/:id', async (req, res, next) => {
    try {
      const document = await search.getUser(req.params.id);
      return res.render('elasticeSearchRes', { res: document ? document.name : 'not found' });
    } catch (error) {
      return next(error);
    }
  });

  app.get('/rest/users/update/:id', async (req, res, next) => {
    try {
      const status = await search.updateUser(req.params.id, { gender: 'male' });
      return res.render('elasticeSearchRes', { res: status });
    } catch (error) {
      return next(error);
    }
  });

  app.get('/rest/users/delete/:id', async (req, res, next) => {
    try {
      const status = await search.deleteUser(req.params.id);
      return res.render('elasticeSearchRes', { res: status });
    } catch (error) {
      return next(error);
    }
  });

  // ------------------------------------------------------- profile update ---
  app.get('/user/:username', auth.requireAuth, async (req, res, next) => {
    try {
      const user = await db.findByUsername(req.params.username);
      if (!user) return res.status(404).render('error/404', { errorMessage: 'User not found' });
      return res.render('userUpdate', { user });
    } catch (error) {
      return next(error);
    }
  });

  app.post('/user/:username', auth.requireAuth, async (req, res, next) => {
    try {
      const user = await db.findByUsername(req.params.username);
      if (!user) return res.status(404).render('error/404', { errorMessage: 'User not found' });
      const updated = userService.applyProfileUpdate(user, req.body || {});
      await db.updateUser(updated);
      await cache.del(user.id); // the Java app never invalidated; stale reads were possible
      if (req.session && req.session.user && req.session.user.id === user.id) {
        req.session.user.username = updated.username;
      }
      return res.render('welcome', { avatarUrl: await avatarFor(updated.username) });
    } catch (error) {
      return next(error);
    }
  });

  // ------------------------------------------------------------- upload ----
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.upload.maxBytes, files: 1 },
  });

  app.get('/upload', auth.requireAuth, (req, res) => {
    res.render('upload', {});
  });

  app.post('/uploadFile', auth.requireAuth, (req, res, next) => {
    upload.single('file')(req, res, async (uploadError) => {
      const name = (req.body && req.body.name ? req.body.name : '').trim() || 'upload';
      const fileName = `${name}${config.upload.extension}`;
      if (uploadError) {
        if (uploadError.code === 'LIMIT_FILE_SIZE') {
          return res
            .status(413)
            .type('text/plain')
            .send(
              `You failed to upload ${fileName} because the file is larger than ${Math.round(
                config.upload.maxBytes / 1024
              )} KB.`
            );
        }
        return next(uploadError);
      }
      if (!req.file || !req.file.size) {
        return res.status(400).type('text/plain').send(`You failed to upload ${fileName} because the file was empty.`);
      }
      const userName = (req.body.userName || '').trim() || auth.currentUser(req);
      try {
        const user = await db.findByUsername(userName);
        if (!user) {
          return res.status(404).type('text/plain').send(`You failed to upload ${fileName} => user ${userName} not found`);
        }
        // MinIO replaces the NFS/shared "tmpFiles" directory
        const objectPath = await storage.put(fileName, req.file.buffer, req.file.mimetype || 'image/png');
        await db.updateProfileImage(user.id, fileName, objectPath);
        await cache.del(user.id);
        log.info(`stored ${fileName} for ${userName} at ${objectPath}`);
        return res.type('text/plain').send(`You successfully uploaded file=${fileName}`);
      } catch (error) {
        log.warn('upload failed:', error.message);
        return res.status(500).type('text/plain').send(`You failed to upload ${fileName} => ${error.message}`);
      }
    });
  });

  // GET /media/{key} - hands out a short-lived presigned MinIO URL
  app.get('/media/:key', async (req, res, next) => {
    try {
      const url = await storage.presignedGet(req.params.key);
      return res.redirect(302, url);
    } catch (error) {
      return next(error);
    }
  });

  // ------------------------------------------------------------- health ----
  app.get('/healthz', async (req, res) => {
    const services = { db: false, redis: false, minio: false, rabbitmq: false, elasticsearch: false };
    const checks = [
      ['db', () => db.ping()],
      ['redis', () => (cache ? cache.ping() : false)],
      ['minio', () => (storage ? storage.ping() : false)],
      ['rabbitmq', () => (mq ? mq.ping() : false)],
      ['elasticsearch', () => (search ? search.ping() : false)],
    ];
    await Promise.all(
      checks.map(async ([name, fn]) => {
        try {
          services[name] = Boolean(await fn());
        } catch (error) {
          services[name] = false;
        }
      })
    );
    const healthy = services.db;
    res.status(healthy ? 200 : 503).json({ status: healthy ? 'ok' : 'degraded', services });
  });

  // ------------------------------------------------------------- errors ----
  app.use((req, res) => {
    res.status(404).render('error/404', { errorMessage: `Page ${req.path} not found` });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    log.error('request failed:', error.message);
    const isDatabaseError =
      ['ECONNREFUSED', 'PROTOCOL_CONNECTION_LOST', 'ER_ACCESS_DENIED_ERROR', 'ETIMEDOUT', 'ENOTFOUND'].includes(
        error.code
      ) || /connect ECONNREFUSED|Access denied for user/i.test(error.message || '');
    if (isDatabaseError) {
      return res.status(500).render('error/database-error', { errorMessage: error.message });
    }
    return res.status(500).render('error/500', { errorMessage: error.message });
  });

  return app;
}

module.exports = createApp;
module.exports.createApp = createApp;
module.exports.escapeHtml = escapeHtml;
