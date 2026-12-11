import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';
import { BACKEND_DIR, getSettings } from '../config/env.js';

const { Pool } = pg;

let adapter = null;

function normalizeParam(val) {
  if (val === undefined) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (val instanceof Date) return val.toISOString();
  return val;
}

function convertPgSqlToSqlite(sql, params) {
  const orderedParams = [];
  const convertedSql = sql.replace(/\$(\d+)/g, (_match, numStr) => {
    const idx = Number.parseInt(numStr, 10) - 1;
    orderedParams.push(normalizeParam(params[idx]));
    return '?';
  });
  return { sql: convertedSql, params: orderedParams };
}

function resolveSqlitePath(databaseUrl) {
  let rawPath = databaseUrl.replace(/^sqlite:\/\/\//i, '');
  if (!rawPath || rawPath === ':memory:') {
    return ':memory:';
  }
  if (rawPath.startsWith('./') || rawPath.startsWith('.\\')) {
    return path.resolve(BACKEND_DIR, rawPath);
  }
  // Handle sqlite:////abs/path on Unix or sqlite:///C:/path on Windows
  if (process.platform === 'win32' && /^\/[a-zA-Z]:/.test(rawPath)) {
    rawPath = rawPath.slice(1);
  }
  return path.resolve(BACKEND_DIR, rawPath);
}

function normalizePgUrl(databaseUrl) {
  return databaseUrl.replace(/^postgresql\+psycopg:\/\//i, 'postgresql://');
}

function createSqliteAdapter(databaseUrl) {
  const dbPath = resolveSqlitePath(databaseUrl);
  const sqlite = new DatabaseSync(dbPath);
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec('PRAGMA busy_timeout = 5000;');

  const execSql = (sql, params = []) => {
    const { sql: s, params: p } = convertPgSqlToSqlite(sql, params);
    const stmt = sqlite.prepare(s);
    return stmt.run(...p);
  };

  const queryAll = (sql, params = []) => {
    const { sql: s, params: p } = convertPgSqlToSqlite(sql, params);
    const stmt = sqlite.prepare(s);
    return stmt.all(...p);
  };

  const queryOne = (sql, params = []) => {
    const rows = queryAll(sql, params);
    return rows.length > 0 ? rows[0] : null;
  };

  return {
    dialect: 'sqlite',
    async query(sql, params = []) {
      return queryAll(sql, params);
    },
    async queryOne(sql, params = []) {
      return queryOne(sql, params);
    },
    async execute(sql, params = []) {
      const res = execSql(sql, params);
      return { rowCount: Number(res.changes ?? 0) };
    },
    async execDDL(sql) {
      sqlite.exec(sql);
    },
    async withTransaction(fn) {
      sqlite.exec('BEGIN IMMEDIATE');
      const tx = {
        dialect: 'sqlite',
        async query(sql, params = []) {
          return queryAll(sql, params);
        },
        async queryOne(sql, params = []) {
          return queryOne(sql, params);
        },
        async execute(sql, params = []) {
          const res = execSql(sql, params);
          return { rowCount: Number(res.changes ?? 0) };
        },
      };
      try {
        const result = await fn(tx);
        sqlite.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          sqlite.exec('ROLLBACK');
        } catch {
          // Ignore rollback error if transaction already closed
        }
        throw err;
      }
    },
    async close() {
      sqlite.close();
    },
  };
}

function createPgAdapter(databaseUrl) {
  const pool = new Pool({
    connectionString: normalizePgUrl(databaseUrl),
  });

  const normalizePgParams = (params) =>
    params.map((v) => (v === undefined ? null : v));

  return {
    dialect: 'postgres',
    async query(sql, params = []) {
      const res = await pool.query(sql, normalizePgParams(params));
      return res.rows;
    },
    async queryOne(sql, params = []) {
      const res = await pool.query(sql, normalizePgParams(params));
      return res.rows[0] || null;
    },
    async execute(sql, params = []) {
      const res = await pool.query(sql, normalizePgParams(params));
      return { rowCount: res.rowCount ?? 0 };
    },
    async execDDL(sql) {
      await pool.query(sql);
    },
    async withTransaction(fn) {
      const client = await pool.connect();
      const tx = {
        dialect: 'postgres',
        async query(sql, params = []) {
          const res = await client.query(sql, normalizePgParams(params));
          return res.rows;
        },
        async queryOne(sql, params = []) {
          const res = await client.query(sql, normalizePgParams(params));
          return res.rows[0] || null;
        },
        async execute(sql, params = []) {
          const res = await client.query(sql, normalizePgParams(params));
          return { rowCount: res.rowCount ?? 0 };
        },
      };
      try {
        await client.query('BEGIN');
        const result = await fn(tx);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // Ignore rollback error
        }
        throw err;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}

export function getDb() {
  if (!adapter) {
    const settings = getSettings();
    const url = settings.DATABASE_URL;
    if (url.toLowerCase().startsWith('sqlite:')) {
      adapter = createSqliteAdapter(url);
    } else {
      adapter = createPgAdapter(url);
    }
  }
  return adapter;
}

export function isSqlite() {
  return getDb().dialect === 'sqlite';
}

export function sqlDateCmp(columnExpr, op, paramIdx) {
  if (isSqlite()) {
    return `datetime(${columnExpr}) ${op} datetime($${paramIdx})`;
  }
  return `${columnExpr} ${op} $${paramIdx}`;
}

export function sqlBool(val) {
  return isSqlite() ? (val ? 1 : 0) : Boolean(val);
}

export async function closeDb() {
  if (adapter) {
    await adapter.close();
    adapter = null;
  }
}
