import express from 'express'
import Database from 'better-sqlite3'
import multer from 'multer'
import fs from 'node:fs'
import path from 'node:path'

fs.mkdirSync('data/receipts', { recursive: true })
const db = new Database('data/kitchen.sqlite')
db.pragma('journal_mode = WAL')
db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE IF NOT EXISTS categories (name TEXT PRIMARY KEY); CREATE TABLE IF NOT EXISTS expenses (id INTEGER PRIMARY KEY, date TEXT, category TEXT, supplier TEXT, estimated REAL, amount REAL, paid REAL, receipt TEXT); CREATE TABLE IF NOT EXISTS labour (id INTEGER PRIMARY KEY, date TEXT, workerType TEXT, workers INTEGER, rate REAL, paid REAL);`)
if (!db.prepare('PRAGMA table_info(expenses)').all().some(column => column.name === 'description')) db.exec("ALTER TABLE expenses ADD COLUMN description TEXT NOT NULL DEFAULT ''")
const app = express()
app.use(express.json())
const upload = multer({ dest: 'data/receipts/', limits: { fileSize: 10_000_000 } })
const labourRates = { 'Chief carpenter': 1000, Carpenter: 900, Helper: 600, Advance: 0 }
const bad = (res, message) => res.status(400).json({ error: message })
app.get('/api/data', (_req, res) => res.json({ budget: Number(db.prepare("SELECT value FROM settings WHERE key='budget'").get()?.value || 0), categories: db.prepare('SELECT name FROM categories ORDER BY name').all().map(row => row.name), expenses: db.prepare('SELECT * FROM expenses ORDER BY date DESC, id DESC').all(), labour: db.prepare('SELECT * FROM labour ORDER BY date DESC, id DESC').all() }))
app.put('/api/budget', (req, res) => { const value = Number(req.body.budget); if (!Number.isFinite(value) || value < 0) return bad(res, 'Enter a valid budget'); db.prepare("INSERT INTO settings VALUES ('budget', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(value); res.json({ ok: true }) })
app.post('/api/categories', (req, res) => { const name = String(req.body.name || '').trim(); if (!name) return bad(res, 'Enter a category'); db.prepare('INSERT OR IGNORE INTO categories VALUES (?)').run(name); res.json({ ok: true }) })
app.put('/api/categories/:name', (req, res) => {
  const oldName = req.params.name
  const name = String(req.body.name || '').trim()
  if (!name) return bad(res, 'Enter a category name')
  if (!db.prepare('SELECT 1 FROM categories WHERE name=?').get(oldName)) return res.status(404).json({ error: 'Category not found' })
  if (name !== oldName && db.prepare('SELECT 1 FROM categories WHERE name=?').get(name)) return bad(res, 'That category already exists')
  db.transaction(() => {
    db.prepare('UPDATE categories SET name=? WHERE name=?').run(name, oldName)
    db.prepare('UPDATE expenses SET category=? WHERE category=?').run(name, oldName)
  })()
  res.json({ ok: true })
})
app.delete('/api/categories/:name', (req, res) => {
  const name = req.params.name
  if (!db.prepare('SELECT 1 FROM categories WHERE name=?').get(name)) return res.status(404).json({ error: 'Category not found' })
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM expenses WHERE category=? LIMIT 1').get(name)) {
      const replacement = name === 'Uncategorised' ? 'Other' : 'Uncategorised'
      db.prepare('INSERT OR IGNORE INTO categories VALUES (?)').run(replacement)
      db.prepare('UPDATE expenses SET category=? WHERE category=?').run(replacement, name)
    }
    db.prepare('DELETE FROM categories WHERE name=?').run(name)
  })()
  res.json({ ok: true })
})
app.post('/api/expenses', upload.single('receipt'), (req, res) => { const { id, date, category, supplier } = req.body; const description = String(req.body.description || '').trim(); const estimated = Number(req.body.estimated || 0), amount = Number(req.body.amount), paid = Number(req.body.paid); if (!date || !category || !supplier || ![estimated, amount, paid].every(Number.isFinite) || Math.min(estimated, amount, paid) < 0 || paid > amount) return bad(res, 'Check expense fields and payment amount'); const receipt = req.file?.filename || (id ? db.prepare('SELECT receipt FROM expenses WHERE id=?').get(id)?.receipt : null); if (id && Number(id)) db.prepare('UPDATE expenses SET date=?, category=?, supplier=?, estimated=?, amount=?, paid=?, receipt=?, description=? WHERE id=?').run(date, category, supplier, estimated, amount, paid, receipt, description, id); else db.prepare('INSERT INTO expenses (date,category,supplier,estimated,amount,paid,receipt,description) VALUES (?,?,?,?,?,?,?,?)').run(date, category, supplier, estimated, amount, paid, receipt, description); res.json({ ok: true }) })
app.delete('/api/expenses/:id', (req, res) => { db.prepare('DELETE FROM expenses WHERE id=?').run(req.params.id); res.json({ ok: true }) })
app.post('/api/labour', (req, res) => { const { id, date } = req.body; const workerType = String(req.body.workerType || '').trim(); const workers = Number(req.body.workers), paid = Number(req.body.paid); if (!Object.hasOwn(labourRates, workerType) || !date || !Number.isInteger(workers) || workers < 0 || !Number.isFinite(paid) || paid < 0 || (workers === 0 && paid === 0) || (workerType === 'Advance' && workers !== 0)) return bad(res, 'Choose a worker type and enter workers or an advance payment'); const rate = labourRates[workerType]; if (id && Number(id)) db.prepare('UPDATE labour SET date=?, workerType=?, workers=?, rate=?, paid=? WHERE id=?').run(date, workerType, workers, rate, paid, id); else db.prepare('INSERT INTO labour (date,workerType,workers,rate,paid) VALUES (?,?,?,?,?)').run(date, workerType, workers, rate, paid); res.json({ ok: true }) })
app.post('/api/labour/batch', (req, res) => {
  const { date, rows } = req.body
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date)) || !Array.isArray(rows) || rows.length === 0) return bad(res, 'Enter a date and at least one worker type')
  const entries = rows.map(row => ({ workerType: String(row.workerType || '').trim(), workers: Number(row.workers), paid: Number(row.paid) }))
  if (entries.some(row => !Object.hasOwn(labourRates, row.workerType) || row.workerType === 'Advance' || !Number.isInteger(row.workers) || row.workers < 1 || !Number.isFinite(row.paid) || row.paid < 0) || new Set(entries.map(row => row.workerType)).size !== entries.length) return bad(res, 'Check worker counts and payments')
  db.transaction(() => { for (const row of entries) db.prepare('INSERT INTO labour (date,workerType,workers,rate,paid) VALUES (?,?,?,?,?)').run(date, row.workerType, row.workers, labourRates[row.workerType], row.paid) })()
  res.json({ ok: true })
})
app.delete('/api/labour/:id', (req, res) => { db.prepare('DELETE FROM labour WHERE id=?').run(req.params.id); res.json({ ok: true }) })
app.get('/api/receipts/:name', (req, res) => res.sendFile(path.resolve('data/receipts', path.basename(req.params.name))))
const port = Number(process.env.PORT || 3001)
app.listen(port, '127.0.0.1', () => console.log(`Kitchen API running at http://localhost:${port}`))
