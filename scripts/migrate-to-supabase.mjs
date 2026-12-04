import Database from 'better-sqlite3'
import { createClient } from '@supabase/supabase-js'
import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY before migrating')
const source = new Database('data/kitchen.sqlite', { readonly: true })
const remote = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
const check = (result) => { if (result.error) throw result.error; return result.data }
const categories = source.prepare('SELECT name FROM categories').all()
const expenses = source.prepare('SELECT * FROM expenses ORDER BY id').all()
const labour = source.prepare('SELECT * FROM labour ORDER BY id').all()
const budget = source.prepare("SELECT value FROM settings WHERE key='budget'").get()

for (const category of categories) check(await remote.from('categories').upsert(category, { onConflict: 'name', ignoreDuplicates: true }))
if (budget) check(await remote.from('settings').upsert({ key: 'budget', value: budget.value }, { onConflict: 'key', ignoreDuplicates: true }))
for (const expense of expenses) {
  if (expense.receipt) {
    const file = path.join('data/receipts', expense.receipt)
    if (!existsSync(file)) throw new Error(`Missing local receipt: ${file}`)
    const bytes = readFileSync(file)
    const mime = bytes.subarray(0, 4).toString() === '%PDF' ? 'application/pdf' : bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg' : bytes.subarray(1, 4).toString() === 'PNG' ? 'image/png' : bytes.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : 'application/octet-stream'
    const result = await remote.storage.from('receipts').upload(expense.receipt, bytes, { contentType: mime, upsert: false })
    if (result.error && result.error.statusCode !== '409') throw result.error
  }
  check(await remote.from('expenses').upsert(expense, { onConflict: 'id', ignoreDuplicates: true }))
}
for (const entry of labour) check(await remote.from('labour').upsert(entry, { onConflict: 'id', ignoreDuplicates: true }))
check(await remote.rpc('bump_sequences'))
source.close()
console.log(`Copied ${categories.length} categories, ${expenses.length} expenses and ${labour.length} labour entries. Local data was not changed.`)
