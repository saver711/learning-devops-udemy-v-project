'use strict';

/**
 * Tiny dependency-free logger. Keeps the log format readable in `journalctl`
 * and in `docker logs`, and honours LOG_LEVEL.
 */

const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };

function createLogger(level = 'info') {
  const threshold = LEVELS[level] !== undefined ? LEVELS[level] : LEVELS.info;

  function write(kind, args) {
    if (LEVELS[kind] > threshold) return;
    const line = `${new Date().toISOString()} [${kind.toUpperCase()}]`;
    if (kind === 'error') console.error(line, ...args);
    else if (kind === 'warn') console.warn(line, ...args);
    else console.log(line, ...args);
  }

  return {
    error: (...args) => write('error', args),
    warn: (...args) => write('warn', args),
    info: (...args) => write('info', args),
    debug: (...args) => write('debug', args),
    child(prefix) {
      const inner = createLogger(level);
      return {
        error: (...a) => inner.error(`[${prefix}]`, ...a),
        warn: (...a) => inner.warn(`[${prefix}]`, ...a),
        info: (...a) => inner.info(`[${prefix}]`, ...a),
        debug: (...a) => inner.debug(`[${prefix}]`, ...a),
        child: (p) => inner.child(`${prefix}:${p}`),
      };
    },
  };
}

module.exports = createLogger;
module.exports.createLogger = createLogger;
