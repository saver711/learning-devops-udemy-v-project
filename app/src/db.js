'use strict';

/**
 * MySQL access layer. Replaces Spring Data JPA repositories:
 *   UserRepository.findById / findByUsername / findAll / save  -> methods below
 *   RoleRepository.findAll                                      -> listRoles()
 *   user_role join table                                        -> setRoles()
 */

const mysql = require('mysql2/promise');
const defaultConfig = require('./config');
const createLogger = require('./logger');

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

const SELECT_COLUMNS = [
  'id',
  'username',
  'password',
  'userEmail',
  'profileImg',
  'profileImgPath',
  ...PROFILE_FIELDS.filter((f) => f !== 'userEmail'),
].join(', ');

class Database {
  constructor(cfg = defaultConfig.db, logger = createLogger()) {
    this.cfg = cfg;
    this.log = logger.child ? logger.child('db') : logger;
    this.pool = null;
  }

  async init() {
    this.pool = mysql.createPool({
      host: this.cfg.host,
      port: this.cfg.port,
      user: this.cfg.user,
      password: this.cfg.password,
      database: this.cfg.database,
      waitForConnections: true,
      connectionLimit: this.cfg.connectionLimit || 10,
      connectTimeout: this.cfg.connectTimeout || 10000,
      charset: 'utf8mb4',
      dateStrings: true,
      multipleStatements: false,
    });
    await this.ping();
    this.log.info(`connected to mysql://${this.cfg.host}:${this.cfg.port}/${this.cfg.database}`);
    return this;
  }

  async ping() {
    const [rows] = await this.pool.query('SELECT 1 AS ok');
    return rows[0].ok === 1;
  }

  async listUsers() {
    const [rows] = await this.pool.query(
      `SELECT id, username, userEmail, profileImg FROM user ORDER BY id ASC`
    );
    return rows;
  }

  async findById(id) {
    const [rows] = await this.pool.query(`SELECT ${SELECT_COLUMNS} FROM user WHERE id = ? LIMIT 1`, [id]);
    if (!rows.length) return null;
    const user = rows[0];
    user.roles = await this.rolesForUser(user.id);
    return user;
  }

  async findByUsername(username) {
    const [rows] = await this.pool.query(
      `SELECT ${SELECT_COLUMNS} FROM user WHERE username = ? LIMIT 1`,
      [username]
    );
    if (!rows.length) return null;
    const user = rows[0];
    user.roles = await this.rolesForUser(user.id);
    return user;
  }

  async rolesForUser(userId) {
    const [rows] = await this.pool.query(
      `SELECT r.name FROM role r
         JOIN user_role ur ON ur.role_id = r.id
        WHERE ur.user_id = ?
        ORDER BY r.id`,
      [userId]
    );
    return rows.map((row) => row.name);
  }

  async listRoles() {
    const [rows] = await this.pool.query('SELECT id, name FROM role ORDER BY id');
    return rows;
  }

  /**
   * Inserts a user and, exactly like the Spring service did, grants every role
   * defined in the `role` table (ROLE_USER, ROLE_ADMIN in the shipped dump).
   */
  async insertUser(user) {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const columns = ['username', 'userEmail', 'password', 'profileImg', 'profileImgPath', ...PROFILE_FIELDS];
      const values = columns.map((column) => {
        if (column === 'userEmail') return user.userEmail || null;
        return user[column] === undefined ? null : user[column];
      });
      const [result] = await connection.query(
        `INSERT INTO user (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
        values
      );
      const userId = result.insertId;
      await connection.query(
        'INSERT INTO user_role (user_id, role_id) SELECT ?, id FROM role',
        [userId]
      );
      await connection.commit();
      return userId;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  /**
   * Updates the editable profile fields plus (optionally) the stored password
   * and profile image metadata.
   */
  async updateUser(user) {
    const columns = [...PROFILE_FIELDS, 'profileImg', 'profileImgPath'];
    const assignments = ['username = ?'];
    const values = [user.username];
    for (const column of columns) {
      if (user[column] !== undefined) {
        assignments.push(`${column} = ?`);
        values.push(user[column]);
      }
    }
    if (user.password) {
      assignments.push('password = ?');
      values.push(user.password);
    }
    values.push(user.id);
    await this.pool.query(`UPDATE user SET ${assignments.join(', ')} WHERE id = ?`, values);
    return true;
  }

  async updateProfileImage(userId, imageName, imagePath) {
    await this.pool.query('UPDATE user SET profileImg = ?, profileImgPath = ? WHERE id = ?', [
      imageName,
      imagePath,
      userId,
    ]);
  }

  async close() {
    if (this.pool) await this.pool.end();
    this.pool = null;
  }
}

module.exports = Database;
module.exports.Database = Database;
module.exports.PROFILE_FIELDS = PROFILE_FIELDS;
