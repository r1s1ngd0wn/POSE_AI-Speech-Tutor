const { getServicePool } = require("../db/postgres");
const context = require("../context/requestContext");

// Inside store.transaction() every query goes to that transaction's connection; otherwise to the
// backend's own pool. Never the `authenticated` role: these tables are backend-only (see migrations).
function db() {
  return context.getStore()?.storeTx ?? getServicePool();
}

class MemoryTable {
  constructor() { this.data = new Map(); }
  async get(key) { return this.data.get(key); }
  async set(key, value) { this.data.set(key, structuredClone(value)); }
  async updateExisting(key, value) {
    if (!this.data.has(key)) return false;
    this.data.set(key, structuredClone(value));
    return true;
  }
  async insertIfAbsent(key, value) {
    if (this.data.has(key)) return false;
    this.data.set(key, structuredClone(value));
    return true;
  }

  async has(key) { return this.data.has(key); }
  async delete(key) { this.data.delete(key); }
  async values() { return [...this.data.values()].map((value) => structuredClone(value)); }
  async entries() { return [...this.data.entries()].map(([key, value]) => [key, structuredClone(value)]); }
  // Values whose top-level `field` equals `match` (a tutor table's owner lookups).
  async valuesWhere(field, match) {
    return (await this.values()).filter((value) => value[field] === match);
  }
}

class PostgresTable {
  constructor(tableName, keyColumn) {
    this.tableName = tableName;
    this.keyColumn = keyColumn;
  }

  async get(key) {
    const result = await db().query(`SELECT value FROM ${this.tableName} WHERE ${this.keyColumn} = $1`, [key]);
    return result.rows[0]?.value;
  }

  async set(key, value) {
    await db().query(
      `INSERT INTO ${this.tableName} (${this.keyColumn}, value) VALUES ($1, $2::jsonb)
       ON CONFLICT (${this.keyColumn}) DO UPDATE SET value = EXCLUDED.value`,
      [key, JSON.stringify(value)]
    );
  }

  async insertIfAbsent(key, value) {
    const result = await db().query(
      `INSERT INTO ${this.tableName} (${this.keyColumn}, value) VALUES ($1, $2::jsonb)
       ON CONFLICT (${this.keyColumn}) DO NOTHING`,
      [key, JSON.stringify(value)]
    );
    return result.rowCount === 1;
  }

  async updateExisting(key, value) {
    const result = await db().query(
      `UPDATE ${this.tableName} SET value = $2::jsonb WHERE ${this.keyColumn} = $1`,
      [key, JSON.stringify(value)]
    );
    return result.rowCount === 1;
  }

  async has(key) {
    const result = await db().query(`SELECT 1 FROM ${this.tableName} WHERE ${this.keyColumn} = $1`, [key]);
    return result.rowCount > 0;
  }

  async delete(key) {
    await db().query(`DELETE FROM ${this.tableName} WHERE ${this.keyColumn} = $1`, [key]);
  }

  async values() {
    const result = await db().query(`SELECT value FROM ${this.tableName}`);
    return result.rows.map((row) => row.value);
  }

  async valuesWhere(field, match) {
    if (!this.tableName.startsWith("tutor_")) throw new Error("valuesWhere is only available for tutor tables");
    if (!/^[A-Za-z]+$/.test(field)) throw new Error("invalid field name");
    const result = await db().query(`SELECT value FROM ${this.tableName} WHERE value->>'${field}' = $1 ORDER BY value->>'createdAt' DESC`, [match]);
    return result.rows.map((row) => row.value);
  }

  async entries() {
    const result = await db().query(`SELECT ${this.keyColumn} AS key, value FROM ${this.tableName}`);
    return result.rows.map((row) => [row.key, row.value]);
  }
}

function table(tableName, keyColumn) {
  return process.env.STORE_BACKEND === "memory"
    ? new MemoryTable()
    : new PostgresTable(tableName, keyColumn);
}

module.exports = { table, MemoryTable, PostgresTable };
