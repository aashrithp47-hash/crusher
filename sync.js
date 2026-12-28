const cron = require('node-cron');
const dns = require('dns');
const db = require('./database.js');
const { createClient } = require('@supabase/supabase-js');

// Guard: Skip Supabase setup if credentials are not configured
const SUPABASE_CONFIGURED = !!(process.env.SUPABASE_URL && process.env.SUPABASE_KEY);

if (!SUPABASE_CONFIGURED) {
  console.log('[SYNC] Supabase not configured. Cloud sync is DISABLED.');
  console.log('[SYNC] Set SUPABASE_URL and SUPABASE_KEY in .env to enable sync.');
}

const supabase = SUPABASE_CONFIGURED
  ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY)
  : null;

/**
 * Check if the server is online by looking up Supabase
 */
async function isOnline() {
  return new Promise((resolve) => {
    dns.lookup('supabase.co', (err) => {
      resolve(!err);
    });
  });
}

/**
 * Calculate if a record is eligible for retry based on exponential backoff
 */
function shouldRetry(retryCount, lastAttemptAt) {
  if (!lastAttemptAt) return true;
  if (retryCount === 0) return true;
  
  const now = Date.now();
  const lastAt = new Date(lastAttemptAt).getTime();
  const diffMs = now - lastAt;

  if (retryCount === 1) return diffMs >= 30000;      // 30s
  if (retryCount === 2) return diffMs >= 60000;      // 1m
  return diffMs >= 300000;                           // 5m
}

/**
 * Synchronize a specific table from local SQLite to Supabase Cloud
 */
async function syncTable(localTable, cloudTable, excludeColumns = []) {
  try {
    const unsynced = db.prepare(
      `SELECT * FROM ${localTable} WHERE synced_to_cloud = 0`
    ).all();

    if (!unsynced.length) return;

    console.log(`[SYNC] ${cloudTable}: Checking ${unsynced.length} unsynced records...`);

    for (const row of unsynced) {
      // 1. Exponential Backoff Check
      if (!shouldRetry(row.sync_retry_count || 0, row.synced_at)) {
        continue; 
      }

      const clean = { ...row };
      
      // Sanitization: Convert empty strings to null for numeric columns
      const numericCols = [
        'empty_weight', 'loaded_weight', 'net_weight', 'final_net_weight', 
        'rate', 'total_amount', 'final_amount', 'weight_diff', 
        'amount_diff', 'driver_batta', 'amount'
      ];
      
      numericCols.forEach(col => {
        if (clean[col] === "") clean[col] = null;
      });

      // Remove local-only tracking columns
      delete clean.synced_to_cloud;
      delete clean.synced_at;
      delete clean.last_sync_error;
      delete clean.sync_retry_count;
      
      // Remove any requested excluded columns
      excludeColumns.forEach(col => delete clean[col]);
      
      // Ensure we have a unique_code for the upsert
      if (!clean.unique_code) {
        console.warn(`[SYNC] Record ${row.id} in ${localTable} missing unique_code. Skipping.`);
        continue;
      }

      // 2. Individual Upsert
      const { error } = await supabase
        .from(cloudTable)
        .upsert(clean, { onConflict: 'unique_code' });

      if (!error) {
        // Success: Reset error tracking
        db.prepare(
          `UPDATE ${localTable} SET synced_to_cloud = 1, synced_at = CURRENT_TIMESTAMP, last_sync_error = NULL, sync_retry_count = 0 WHERE id = ?`
        ).run(row.id);
      } else {
        // Failure: Log error and increment retry count
        console.error(`[SYNC] Record ${row.id} in ${cloudTable} failed:`, error.message);
        db.prepare(
          `UPDATE ${localTable} SET synced_at = CURRENT_TIMESTAMP, last_sync_error = ?, sync_retry_count = IFNULL(sync_retry_count, 0) + 1 WHERE id = ?`
        ).run(error.message, row.id);
      }
    }
  } catch (err) {
    console.error(`[SYNC] ${cloudTable} Fatal Error:`, err.message);
  }
}

/**
 * Main Sync Loop
 */
async function runSync() {
  if (!SUPABASE_CONFIGURED) return; // No-op if Supabase not configured

  const online = await isOnline();
  if (!online) {
    console.log('[SYNC] System is offline. Sync skipped.');
    return;
  }

  console.log('[SYNC] Starting background sync...');
  
  // Sync Master Data first
  await syncTable('vehicles', 'vehicles');
  await syncTable('customers', 'customers');
  await syncTable('suppliers', 'suppliers');
  await syncTable('materials', 'materials');

  // Sync Transactions
  await syncTable('tickets', 'tickets', ['photo_path']); // Files remain local for now
  await syncTable('payments', 'payments');

  console.log('[SYNC] Background sync cycle completed.');
}

/**
 * Cleanup old synced data (Retention Policy: 180 days)
 * Only deletes records confirmed synced to cloud — safe to run locally.
 */
function runCleanup() {
    if (!SUPABASE_CONFIGURED) return; // Don't clean up if sync is not enabled
    console.log('[CLEANUP] Starting 180-day retention cleanup...');
    try {
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - 180);
        const cutoffStr = cutoff.toISOString().split('T')[0];

        const resTickets = db.prepare(`DELETE FROM tickets WHERE synced_to_cloud = 1 AND date(created_at) < ?`).run(cutoffStr);
        const resPayments = db.prepare(`DELETE FROM payments WHERE synced_to_cloud = 1 AND date(payment_date) < ?`).run(cutoffStr);

        console.log(`[CLEANUP] Deleted ${resTickets.changes} old tickets and ${resPayments.changes} old payments.`);
    } catch (err) {
        console.error('[CLEANUP] Error during retention cleanup:', err.message);
    }
}

// Schedule Sync: Every 1 minute
cron.schedule('*/1 * * * *', runSync);

// Schedule Cleanup: Every day at midnight
cron.schedule('0 0 * * *', runCleanup);

module.exports = { runSync, runCleanup, supabase };
