'use strict';

/**
 * User domain logic. Replaces UserServiceImpl, UserValidator and the caching
 * half of UserController.
 */

// Same strings the Java app resolved from validation.properties.
const MESSAGES = {
  required: 'This field is required.',
  usernameSize: 'Please use between 6 and 32 characters.',
  usernameTaken: 'User has already taken this Username.',
  passwordSize: 'Try one with at least 8 characters.',
  passwordMismatch: "These passwords don't match.",
};

const CACHE_MESSAGES = {
  hit: 'Data is From Cache',
  miss: 'Data is From DB and Data Inserted In Cache !!',
  cacheFailure: 'Redis Connection Failure !!',
  notFound: 'User not found',
};

const PROFILE_FIELDS = [
  'userEmail',
  'dateOfBirth',
  'fatherName',
  'motherName',
  'gender',
  'maritalStatus',
  'permanentAddress',
  'tempAddress',
  'primaryOccupation',
  'secondaryOccupation',
  'skills',
  'phoneNumber',
  'secondaryPhoneNumber',
  'nationality',
  'language',
  'workingExperience',
];

function clean(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Mirrors UserValidator: username required, 6-32 chars, unique;
 * password required, 8-32 chars; passwordConfirm must match.
 *
 * @param {object} form
 * @param {(username: string) => Promise<object|null>} findUser
 */
async function validateRegistration(form, findUser) {
  const errors = {};
  const username = clean(form.username);
  const password = form.password || '';
  const confirm = form.passwordConfirm || '';

  if (!username) errors.username = MESSAGES.required;
  else if (username.length < 6 || username.length > 32) errors.username = MESSAGES.usernameSize;
  else if (await findUser(username)) errors.username = MESSAGES.usernameTaken;

  if (!password) errors.password = MESSAGES.required;
  else if (password.length < 8 || password.length > 32) errors.password = MESSAGES.passwordSize;

  if (confirm !== password) errors.passwordConfirm = MESSAGES.passwordMismatch;

  return errors;
}

function buildNewUser(form) {
  const user = {
    username: clean(form.username),
    userEmail: clean(form.userEmail) || null,
    password: form.password,
  };
  for (const field of PROFILE_FIELDS) {
    if (field === 'userEmail') continue;
    if (form[field] !== undefined) user[field] = clean(form[field]) || null;
  }
  return user;
}

/**
 * Copies the editable profile fields from a submitted form onto a user row,
 * the same field list UserController.updateUserDetails used.
 */
function applyProfileUpdate(user, form) {
  const updated = { ...user };
  if (form.username !== undefined && clean(form.username)) updated.username = clean(form.username);
  for (const field of PROFILE_FIELDS) {
    if (form[field] !== undefined) updated[field] = clean(form[field]);
  }
  return updated;
}

/**
 * Cache-aside read used by GET /users/:id.
 *
 * @returns {Promise<{user: object|null, result: string}>}
 */
async function getUserWithCache(id, { db, cache }) {
  const cached = await cache.get(id);
  if (cached) {
    return { user: cached, result: CACHE_MESSAGES.hit };
  }
  const user = await db.findById(id);
  if (!user) return { user: null, result: CACHE_MESSAGES.notFound };
  const stored = await cache.set(id, user);
  return { user, result: stored ? CACHE_MESSAGES.miss : CACHE_MESSAGES.cacheFailure };
}

module.exports = {
  MESSAGES,
  CACHE_MESSAGES,
  PROFILE_FIELDS,
  validateRegistration,
  buildNewUser,
  applyProfileUpdate,
  getUserWithCache,
};
