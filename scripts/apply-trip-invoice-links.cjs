// Apply the additive schema upgrades in prisma/sql (idempotent, no data backfill), in filename order.
const { loadEnvConfig } = require('@next/env')
const { Client } = require('pg')
const { readFileSync, readdirSync } = require('node:fs')
const { resolve } = require('node:path')
loadEnvConfig(process.cwd(), true, { info() {}, error() {} })
const client = new Client({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, connectionTimeoutMillis: 15000 })
// One marker column per upgrade file; --check fails the build if any is missing.
const REQUIRED = [['Trip', 'partyBillId'], ['PartyBill', 'tripLinked'], ['PartyBill', 'draft'], ['Transporter', 'trialEndsAt'], ['User', 'phone'], ['ExpenseDraft', 'items']]
async function main() {
  await client.connect()
  try {
    if (process.argv.includes('--check')) {
      const result = await client.query(
        "SELECT table_name || '.' || column_name AS col FROM information_schema.columns WHERE table_schema = current_schema() AND table_name || '.' || column_name = ANY($1)",
        [REQUIRED.map(([t, c]) => t + '.' + c)])
      if (result.rowCount !== REQUIRED.length) {
        const error = new Error('Database schema is not ready')
        error.code = 'SCHEMA_NOT_READY'
        throw error
      }
      console.log('Database schema verified.')
      return
    }
    await client.query('BEGIN')
    await client.query("SET LOCAL lock_timeout = '5s'")
    await client.query("SET LOCAL statement_timeout = '30s'")
    for (const file of readdirSync(resolve('prisma/sql')).filter(f => f.endsWith('.sql')).sort()) {
      await client.query(readFileSync(resolve('prisma/sql', file), 'utf8'))
    }
    await client.query('COMMIT')
    console.log('Schema upgrades applied. Existing records were not modified.')
  } catch (error) {
    if (!process.argv.includes('--check')) await client.query('ROLLBACK')
    throw error
  } finally {
    await client.end()
  }
}
main().catch(error => { console.error(`Schema upgrade failed (${error.code || 'unknown error'}).`); process.exitCode = 1 })
