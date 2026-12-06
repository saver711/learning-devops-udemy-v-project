'use strict';

/**
 * Authentication helpers. Replaces Spring Security's form login, BCrypt
 * password encoder and SecurityContext.
 */

const bcrypt = require('bcryptjs');
const defaultConfig = require('./config');

async function hashPassword(plain, rounds = defaultConfig.bcryptRounds) {
  return bcrypt.hash(plain, rounds);
}

async function verifyPassword(plain, hash) {
  if (!hash) return false;
  return bcrypt.compare(plain, hash);
}

/**
 * Session payload - the Node equivalent of the SecurityContext principal.
 */
function sessionUser(user) {
  return {
    id: user.id,
    username: user.username,
    roles: Array.isArray(user.roles) ? user.roles : [],
  };
}

function isAuthenticated(req) {
  return Boolean(req.session && req.session.user);
}

function currentUser(req) {
  return req.session && req.session.user ? req.session.user.username : null;
}

function hasRole(req, role) {
  const user = req.session && req.session.user;
  return Boolean(user && Array.isArray(user.roles) && user.roles.includes(role));
}

/**
 * Same gate as <intercept-url access="hasRole('ROLE_USER')">: unauthenticated
 * visitors are redirected to the login page.
 */
function requireAuth(req, res, next) {
  if (isAuthenticated(req)) return next();
  return res.redirect('/login');
}

function requireRole(role) {
  return function roleGuard(req, res, next) {
    if (!isAuthenticated(req)) return res.redirect('/login');
    if (hasRole(req, role)) return next();
    return res.status(403).render('error/500', { errorMessage: 'You are not allowed to view this page.' });
  };
}

function login(req, user) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((error) => {
      if (error) return reject(error);
      req.session.user = sessionUser(user);
      req.session.save((saveError) => (saveError ? reject(saveError) : resolve()));
    });
  });
}

function logout(req) {
  return new Promise((resolve, reject) => {
    if (!req.session) return resolve();
    req.session.destroy((error) => (error ? reject(error) : resolve()));
  });
}

module.exports = {
  hashPassword,
  verifyPassword,
  sessionUser,
  isAuthenticated,
  currentUser,
  hasRole,
  requireAuth,
  requireRole,
  login,
  logout,
};
