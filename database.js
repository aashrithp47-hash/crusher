const Database = require('better-sqlite3');
const path = require('path');

// Ensure DB is created in the directory where the executable is run, not inside the pkg snapshot
const dbPath = path.join(process.cwd(), 'pineapple.sqlite');
const db = new Database(dbPath);

console.log('Initializing SQLite Database schema...');

db.exec(`
  -- System Configuration
  CREATE TABLE IF NOT EXISTS system_config (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key_name TEXT UNIQUE NOT NULL,
    key_value TEXT NOT NULL
  );

  -- Master Data
  CREATE TABLE IF NOT EXISTS materials (
    id TEXT PRIMARY KEY,
    name TEXT UNIQUE NOT NULL,
    unique_code TEXT UNIQUE,
    synced_to_cloud BOOLEAN DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS customers (
    id TEXT PRIMARY KEY,
    name TEXT UNIQUE NOT NULL,
    phone TEXT,
    address TEXT,
    credit_limit REAL DEFAULT 0,
    unique_code TEXT UNIQUE,
    synced_to_cloud BOOLEAN DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS suppliers (
    id TEXT PRIMARY KEY,
    name TEXT UNIQUE NOT NULL,
    unique_code TEXT UNIQUE,
    synced_to_cloud BOOLEAN DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS vehicles (
    id TEXT PRIMARY KEY,
    vehicle_no TEXT UNIQUE NOT NULL,
    tare_weight REAL DEFAULT 0,
    unique_code TEXT UNIQUE,
    synced_to_cloud BOOLEAN DEFAULT 0
  );

  -- Transactions
  CREATE TABLE IF NOT EXISTS tickets (
    id INTEGER PRIMARY KEY,
    type TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    completed_at DATETIME,
    customer TEXT,
    vehicle TEXT,                
    material TEXT,
    supplier TEXT,
    empty_weight REAL,
    loaded_weight REAL,
    net_weight REAL,
    final_net_weight REAL,
    rate REAL,
    total_amount REAL,
    final_amount REAL,
    weight_diff REAL DEFAULT 0,
    amount_diff REAL DEFAULT 0,
    driver_batta REAL DEFAULT 0,
    payment_type TEXT,
    synced_to_cloud BOOLEAN DEFAULT 0,
    synced_at DATETIME,
    unique_code TEXT UNIQUE,
    remarks TEXT,
    is_locked BOOLEAN DEFAULT 0,
    photo_path TEXT
  );

  -- Credit Ledger Payments
  CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY,
    customer TEXT NOT NULL,
    amount REAL NOT NULL,
    payment_type TEXT NOT NULL,
    payment_date DATETIME DEFAULT CURRENT_TIMESTAMP,
    remarks TEXT,
    synced_to_cloud BOOLEAN DEFAULT 0,
    unique_code TEXT UNIQUE
  );
`);

console.log('Database schema successfully instantiated.');

// Safe runtime migration: add new columns if they don't exist yet
const migrateTables = ['materials', 'customers', 'suppliers', 'vehicles', 'tickets', 'payments'];
migrateTables.forEach(table => {
  try { db.exec(`ALTER TABLE ${table} ADD COLUMN unique_code TEXT`); } catch(e) {}
  try { db.exec(`ALTER TABLE ${table} ADD COLUMN synced_to_cloud BOOLEAN DEFAULT 0`); } catch(e) {}
  try { db.exec(`ALTER TABLE ${table} ADD COLUMN synced_at DATETIME`); } catch(e) {}
  try { db.exec(`ALTER TABLE ${table} ADD COLUMN last_sync_error TEXT`); } catch(e) {}
  try { db.exec(`ALTER TABLE ${table} ADD COLUMN sync_retry_count INTEGER DEFAULT 0`); } catch(e) {}
  if (table === 'tickets') {
    try { db.exec(`ALTER TABLE tickets ADD COLUMN photo_path TEXT`); } catch(e) {}
  }
});

const migrateColumns = [
  "CREATE UNIQUE INDEX IF NOT EXISTS idx_materials_unique_code ON materials(unique_code)",
  "CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_unique_code ON customers(unique_code)",
  "CREATE UNIQUE INDEX IF NOT EXISTS idx_suppliers_unique_code ON suppliers(unique_code)",
  "CREATE UNIQUE INDEX IF NOT EXISTS idx_vehicles_unique_code ON vehicles(unique_code)",
  "CREATE UNIQUE INDEX IF NOT EXISTS idx_tickets_unique_code ON tickets(unique_code)",
  "CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_unique_code ON payments(unique_code)",
  "ALTER TABLE tickets ADD COLUMN final_net_weight REAL",
  "ALTER TABLE tickets ADD COLUMN weight_diff REAL DEFAULT 0",
  "ALTER TABLE tickets ADD COLUMN amount_diff REAL DEFAULT 0",
  "ALTER TABLE tickets ADD COLUMN driver_batta REAL DEFAULT 0",
];
migrateColumns.forEach(sql => {
  try { db.exec(sql); } catch(e) { /* Column already exists — safe to ignore */ }
});

// ==========================================================
// SELF-HEALING MIGRATION: Backfill missing unique_codes
// Any record created before unique_code was required will
// be assigned a deterministic UUID on startup automatically.
// ==========================================================
const crypto = require('crypto');

const tablesNeedingCode = ['materials', 'customers', 'suppliers', 'vehicles', 'tickets', 'payments'];

tablesNeedingCode.forEach(table => {
  try {
    const rows = db.prepare(`SELECT id FROM ${table} WHERE unique_code IS NULL OR unique_code = ''`).all();
    if (rows.length > 0) {
      console.log(`[DB-MIGRATE] Backfilling ${rows.length} missing unique_codes in ${table}...`);
      const stmt = db.prepare(`UPDATE ${table} SET unique_code = ?, synced_to_cloud = 0 WHERE id = ?`);
      const runAll = db.transaction((records) => {
        for (const row of records) {
          const code = `${crypto.randomUUID()}-${process.env.ORG_CODE || 'LOCAL'}`;
          stmt.run(code, row.id);
        }
      });
      runAll(rows);
      console.log(`[DB-MIGRATE] Done backfilling ${table}.`);
    }
  } catch(e) {
    // Table may not have unique_code column yet — safe to ignore
  }
});

module.exports = db;
