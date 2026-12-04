
import express from 'express'
import multer from 'multer'
import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

const app = express()

app.use((req, _res, next) => {
  const route = new URL(req.url, 'http://localhost').searchParams.get('route')
  if (route) req.url = `/api/${route}`
  next()
})

app.use(express.json())

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4_000_000 }
})

const rates = {
  'Chief carpenter': 1000,
  Carpenter: 900,
  Helper: 600,
  Advance: 0
}

const required = [
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'ALLOWED_EMAIL'
]

const missing = required.filter(name => !process.env[name])

const clientOptions = {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false
  }
}

// Dedicated privileged database client
const db = missing.length ? null : createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  clientOptions
)

// Separate authentication client
const authClient = missing.length ? null : createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  clientOptions
)

const fail = (res, error, status = 400) =>
  res.status(status).json({
    error: error?.message || String(error)
  })

const check = (error) => {
  if (error) throw error
}

// Authentication middleware
app.use('/api', async (req, res, next) => {
  if (!db || !authClient) {
    return fail(res, 'Hosted app configuration is incomplete', 503)
  }

  const token = /^Bearer (.+)$/i.exec(
    req.headers.authorization || ''
  )?.[1]

  if (!token) return fail(res, 'Please sign in', 401)

  const { data, error } = await authClient.auth.getUser(token)

  if (
    error ||
    data.user?.email?.toLowerCase() !==
    process.env.ALLOWED_EMAIL.toLowerCase()
  ) {
    return fail(res, 'Access denied', 403)
  }

  next()
})

// Retrieve application data
app.get('/api/data', async (_req, res, next) => {
  try {
    const [settings, categories, expenses, labour] =
      await Promise.all([
        db.from('settings')
          .select('value')
          .eq('key', 'budget')
          .maybeSingle(),

        db.from('categories')
          .select('name')
          .order('name'),

        db.from('expenses')
          .select('*')
          .order('date', { ascending: false })
          .order('id', { ascending: false }),

        db.from('labour')
          .select('*')
          .order('date', { ascending: false })
          .order('id', { ascending: false })
      ])

    for (const result of [
      settings, categories, expenses, labour
    ]) {
      check(result.error)
    }

    res.json({
      budget: Number(settings.data?.value || 0),

      categories: categories.data.map(row => row.name),

      expenses: expenses.data.map(row => ({
        ...row,
        estimated: Number(row.estimated),
        amount: Number(row.amount),
        paid: Number(row.paid)
      })),

      labour: labour.data.map(row => ({
        ...row,
        workers: Number(row.workers),
        rate: Number(row.rate),
        paid: Number(row.paid)
      }))
    })
  } catch (error) {
    next(error)
  }
})

// Update budget
app.put('/api/budget', async (req, res, next) => {
  try {
    const budget = Number(req.body.budget)

    if (!Number.isFinite(budget) || budget < 0) {
      return fail(res, 'Enter a valid budget')
    }

    check((await db.from('settings').upsert({
      key: 'budget',
      value: String(budget)
    })).error)

    res.json({ ok: true })
  } catch (error) {
    next(error)
  }
})

// Add category
app.post('/api/categories', async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim()

    if (!name) return fail(res, 'Enter a category')

    check((await db.from('categories').upsert(
      { name },
      { onConflict: 'name', ignoreDuplicates: true }
    )).error)

    res.json({ ok: true })
  } catch (error) {
    next(error)
  }
})

// Rename category
app.put('/api/categories/:name', async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim()

    if (!name) return fail(res, 'Enter a category name')

    check((await db.rpc('rename_category', {
      old_name: req.params.name,
      new_name: name
    })).error)

    res.json({ ok: true })
  } catch (error) {
    next(error)
  }
})

// Delete category
app.delete('/api/categories/:name', async (req, res, next) => {
  try {
    check((await db.rpc('delete_category', {
      category_name: req.params.name
    })).error)

    res.json({ ok: true })
  } catch (error) {
    next(error)
  }
})

// Add or update expense
app.post('/api/expenses', upload.single('receipt'),
  async (req, res, next) => {
    try {
      const { id, date, category, supplier } = req.body

      const estimated = Number(req.body.estimated || 0)
      const amount = Number(req.body.amount || 0)
      const paid = Number(req.body.paid || 0)

      if (
        !date ||
        !category ||
        !supplier ||
        ![estimated, amount, paid].every(Number.isFinite) ||
        Math.min(estimated, amount, paid) < 0 ||
        paid > amount
      ) {
        return fail(res, 'Check expense fields and payment amount')
      }

      let receipt = null

      if (id && Number(id)) {
        const result = await db.from('expenses')
          .select('receipt')
          .eq('id', Number(id))
          .single()

        check(result.error)
        receipt = result.data.receipt
      }

      let uploaded = null

      if (req.file) {
        if (
          req.file.mimetype !== 'application/pdf' &&
          !req.file.mimetype.startsWith('image/')
        ) {
          return fail(res, 'Upload a PDF or image receipt')
        }

        uploaded = randomUUID()

        check((await db.storage.from('receipts').upload(
          uploaded,
          req.file.buffer,
          {
            contentType: req.file.mimetype,
            upsert: false
          }
        )).error)

        receipt = uploaded
      }

      const record = {
        date,
        category,
        supplier,
        estimated,
        amount,
        paid,
        receipt,
        description: String(req.body.description || '').trim()
      }

      try {
        const result = id && Number(id)
          ? await db.from('expenses')
              .update(record)
              .eq('id', Number(id))
          : await db.from('expenses').insert(record)

        check(result.error)
      } catch (error) {
        if (uploaded) {
          await db.storage.from('receipts').remove([uploaded])
        }
        throw error
      }

      res.json({ ok: true })
    } catch (error) {
      next(error)
    }
  }
)

// Delete expense
app.delete('/api/expenses/:id', async (req, res, next) => {
  try {
    const result = await db.from('expenses')
      .delete()
      .eq('id', Number(req.params.id))

    check(result.error)
    res.json({ ok: true })
  } catch (error) {
    next(error)
  }
})

// Add or update labour
app.post('/api/labour', async (req, res, next) => {
  try {
    const { id, date } = req.body
    const workerType = String(req.body.workerType || '').trim()
    const workers = Number(req.body.workers)
    const paid = Number(req.body.paid)

    if (
      !Object.hasOwn(rates, workerType) ||
      !date ||
      !Number.isInteger(workers) ||
      workers < 0 ||
      !Number.isFinite(paid) ||
      paid < 0 ||
      (workers === 0 && paid === 0) ||
      (workerType === 'Advance' && workers !== 0)
    ) {
      return fail(
        res,
        'Choose a worker type and enter workers or an advance payment'
      )
    }

    const record = {
      date,
      workerType,
      workers,
      rate: rates[workerType],
      paid
    }

    const result = id && Number(id)
      ? await db.from('labour')
          .update(record)
          .eq('id', Number(id))
      : await db.from('labour').insert(record)

    check(result.error)
    res.json({ ok: true })
  } catch (error) {
    next(error)
  }
})

// Add multiple labour entries
app.post('/api/labour/batch', async (req, res, next) => {
  try {
    const { date, rows } = req.body

    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(String(date)) ||
      !Array.isArray(rows) ||
      !rows.length
    ) {
      return fail(res, 'Enter a date and at least one worker type')
    }

    const entries = rows.map(row => ({
      date,
      workerType: String(row.workerType || '').trim(),
      workers: Number(row.workers),
      paid: Number(row.paid)
    }))

    if (
      entries.some(row =>
        !Object.hasOwn(rates, row.workerType) ||
        row.workerType === 'Advance' ||
        !Number.isInteger(row.workers) ||
        row.workers < 1 ||
        !Number.isFinite(row.paid) ||
        row.paid < 0
      ) ||
      new Set(entries.map(row => row.workerType)).size !== entries.length
    ) {
      return fail(res, 'Check worker counts and payments')
    }

    check((await db.from('labour').insert(
      entries.map(row => ({
        ...row,
        rate: rates[row.workerType]
      }))
    )).error)

    res.json({ ok: true })
  } catch (error) {
    next(error)
  }
})

// Delete labour entry
app.delete('/api/labour/:id', async (req, res, next) => {
  try {
    check((await db.from('labour')
      .delete()
      .eq('id', Number(req.params.id))).error)

    res.json({ ok: true })
  } catch (error) {
    next(error)
  }
})

// Secure receipt access
app.get('/api/receipts/:name', async (req, res, next) => {
  try {
    const receipt = await db.from('expenses')
      .select('id')
      .eq('receipt', req.params.name)
      .maybeSingle()

    check(receipt.error)

    if (!receipt.data) {
      return fail(res, 'Receipt not found', 404)
    }

    const result = await db.storage
      .from('receipts')
      .createSignedUrl(req.params.name, 60)

    check(result.error)
    res.json({ url: result.data.signedUrl })
  } catch (error) {
    next(error)
  }
})

// Central error handler
app.use((error, _req, res, _next) => {
  console.error('Kitchen Ledger API error:', {
    code: error?.code,
    message: error?.message,
    details: error?.details,
    hint: error?.hint
  })

  return fail(res, error, 500)
})

export const config = {
  api: { bodyParser: false }
}

export default app
