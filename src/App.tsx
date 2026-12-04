import { useEffect, useState } from 'react'
import { apiFetch, auth } from './hosted'
import './App.css'
type Expense = { id: number; date: string; category: string; supplier: string; description: string; estimated: number; amount: number; paid: number; receipt: string | null }
type Labour = { id: number; date: string; workerType: string; workers: number; rate: number; paid: number }
type Data = { budget: number; categories: string[]; expenses: Expense[]; labour: Labour[] }
const labourRates: Record<string, number> = { 'Chief carpenter': 1000, Carpenter: 900, Helper: 600, Advance: 0 }
const workTypes = ['Chief carpenter', 'Carpenter', 'Helper']
function BatchLabourForm({ onSaved, onError, onCancel }: { onSaved: () => void; onError: (message: string) => void; onCancel: () => void }) {
  const [date, setDate] = useState(today)
  const [rows, setRows] = useState<Record<string, { workers: string; paid: string }>>(() => Object.fromEntries(workTypes.map(type => [type, { workers: '0', paid: '0' }])))
  const changeCount = (type: string, workers: string) => setRows(current => ({ ...current, [type]: { workers, paid: String(Number(workers || 0) * labourRates[type]) } }))
  const total = workTypes.reduce((sum, type) => sum + Number(rows[type].workers || 0) * labourRates[type], 0)
  const paid = workTypes.reduce((sum, type) => sum + Number(rows[type].paid || 0), 0)
  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    const entries = workTypes.filter(type => Number(rows[type].workers) > 0).map(workerType => ({ workerType, workers: Number(rows[workerType].workers), paid: Number(rows[workerType].paid) }))
    if (!entries.length) return onError('Enter at least one worker')
    const response = await apiFetch('/api/labour/batch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date, rows: entries }) })
    if (!response.ok) return onError((await response.json()).error)
    setRows(Object.fromEntries(workTypes.map(type => [type, { workers: '0', paid: '0' }]))); onSaved()
  }
  return <section><h3>Add all worker types for one date</h3><p>Enter how many worked. Paid amounts fill in automatically; change them if you paid a different amount.</p><form className="batch-form" onSubmit={save}><label>Date<input type="date" value={date} onChange={event => setDate(event.target.value)} required /></label><div className="batch-rows">{workTypes.map(type => <div className="batch-row" key={type}><strong>{type} · {rupees(labourRates[type])}/day</strong><label>Workers<input type="number" min="0" step="1" value={rows[type].workers} onChange={event => changeCount(type, event.target.value)} required /></label><label>Paid ₹<input type="number" min="0" step="0.01" value={rows[type].paid} onChange={event => setRows(current => ({ ...current, [type]: { ...current[type], paid: event.target.value } }))} required /></label></div>)}</div><div className="batch-total">Labour cost: <b>{rupees(total)}</b> · Paid: <b>{rupees(paid)}</b></div><div className="form-actions"><button className="primary">Save all worker types</button><button type="button" className="secondary" onClick={() => { setDate(today); setRows(Object.fromEntries(workTypes.map(type => [type, { workers: "0", paid: "0" }]))); onCancel() }}>Cancel</button></div></form></section>
}
function LabourFields({ entry }: { entry: Record<string, string | number> | undefined }) {
  const [workerType, setWorkerType] = useState(String(entry?.workerType || '').trim())
  const [workers, setWorkers] = useState(String(entry?.workers ?? ''))
  const rate = labourRates[workerType] ?? 0
  return <><label>Worker type<select name="workerType" required value={workerType} onChange={event => { setWorkerType(event.target.value); if (event.target.value === 'Advance') setWorkers('0') }}><option value="">Select worker type</option><option value="Chief carpenter">Chief carpenter — ₹1,000/day</option><option value="Carpenter">Carpenter — ₹900/day</option><option value="Helper">Helper — ₹600/day</option><option value="Advance">Advance payment only</option></select></label><label>Number of workers<input name="workers" type="number" min="0" step="1" required value={workers} onChange={event => setWorkers(event.target.value)} readOnly={workerType === 'Advance'} /></label><label>Daily rate per worker ₹<input name="rate" type="number" value={rate} readOnly /></label><div>Day's labour cost: <b>{rupees(Number(workers || 0) * rate)}</b></div></>
}
function CategoryList({ categories, onChange, onError }: { categories: string[]; onChange: () => void; onError: (message: string) => void }) {
  const [editing, setEditing] = useState<string | null>(null)
  const [name, setName] = useState('')
  const save = async (oldName: string) => {
    const response = await apiFetch(`/api/categories/${encodeURIComponent(oldName)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) })
    if (!response.ok) return onError((await response.json()).error)
    setEditing(null); onChange()
  }
  const remove = async (category: string) => {
    if (!confirm(`Delete category "${category}"? Its expenses will move to Uncategorised.`)) return
    const response = await apiFetch(`/api/categories/${encodeURIComponent(category)}`, { method: 'DELETE' })
    if (!response.ok) return onError((await response.json()).error)
    onChange()
  }
  return <div className="category-list">{categories.map(category => <div className="category-item" key={category}>{editing === category ? <><input aria-label="Category name" value={name} onChange={event => setName(event.target.value)} /><button onClick={() => save(category)}>Save</button><button onClick={() => setEditing(null)}>Cancel</button></> : <><span>{category}</span><button onClick={() => { setEditing(category); setName(category) }}>Edit</button><button onClick={() => remove(category)}>Delete</button></>}</div>)}</div>
}
const rupees = (number: number) => `₹${number.toLocaleString('en-IN')}`
const displayDate = (date: string) => date.split('-').reverse().join('/')
const today = new Date().toISOString().slice(0, 10)
function KitchenApp() {
  const [data, setData] = useState<Data>({ budget: 0, categories: [], expenses: [], labour: [] })
  const [page, setPage] = useState('Dashboard')
  const [editing, setEditing] = useState<{ kind: string; record: Record<string, string | number> } | null>(null)
  const [formRevision, setFormRevision] = useState(0)
  const [error, setError] = useState('')
  const load = async () => { try { const response = await apiFetch('/api/data'); if (!response.ok) throw new Error((await response.json()).error || 'Could not load data'); setData(await response.json()); setError('') } catch (error) { setError(error instanceof Error ? error.message : 'Could not load data') } }
  useEffect(() => { load() }, [])
  const submit = async (event: React.FormEvent<HTMLFormElement>, kind: string) => {
    event.preventDefault(); const formElement = event.currentTarget; const form = new FormData(formElement)
    const response = await apiFetch(`/api/${kind}`, { method: 'POST', body: kind === 'expenses' ? form : JSON.stringify(Object.fromEntries(form)), headers: kind === 'labour' || kind === 'categories' ? { 'Content-Type': 'application/json' } : undefined })
    if (!response.ok) { setError((await response.json()).error); return }
    formElement.reset(); setEditing(null); load()
  }
  const deleteRecord = async (kind: string, id: number) => { if (!confirm('Delete this entry?')) return; await apiFetch(`/api/${kind}/${id}`, { method: 'DELETE' }); load() }
  const openReceipt = async (name: string) => {
    if (!auth) { window.open(`/api/receipts/${encodeURIComponent(name)}`, '_blank', 'noopener'); return }
    const tab = window.open('', '_blank')
    try {
      const response = await apiFetch(`/api/receipts/${encodeURIComponent(name)}`)
      if (!response.ok) throw new Error((await response.json()).error || 'Could not open receipt')
      const url = (await response.json()).url
      if (tab) { tab.opener = null; tab.location.href = url } else window.location.href = url
    } catch (error) { tab?.close(); setError(error instanceof Error ? error.message : 'Could not open receipt') }
  }
  const cancelEntry = () => { setEditing(null); setFormRevision(value => value + 1); setError(''); setPage('Dashboard') }
  const materials = data.expenses.reduce((sum, item) => sum + item.amount, 0)
  const labour = data.labour.reduce((sum, item) => sum + item.workers * item.rate, 0)
  const spent = materials + labour
  const labourPaid = data.labour.reduce((sum, item) => sum + item.paid, 0)
  const labourPending = Math.max(0, labour - labourPaid)
  const pending = data.expenses.reduce((sum, item) => sum + item.amount - item.paid, 0) + labourPending
  const field = (name: string, label: string, type = 'text', required = true) => <label key={name}>{label}<input name={name} type={type} min={type === 'number' ? 0 : undefined} step={type === 'number' ? '0.01' : undefined} required={required} defaultValue={editing?.record[name] ?? (name === 'date' ? today : '')} /></label>
  const actions = (kind: string, item: Expense | Labour) => <><button onClick={() => { setEditing({ kind, record: item as unknown as Record<string, string | number> }); scrollTo(0, 0) }}>Edit</button><button onClick={() => deleteRecord(kind, item.id)}>Delete</button></>
  const summary = (monthly: boolean) => Object.entries(data.labour.reduce<Record<string, number>>((totals, item) => { const day = new Date(`${item.date}T00:00:00`); if (!monthly) day.setDate(day.getDate() - (day.getDay() + 6) % 7); const key = monthly ? item.date.slice(0, 7) : day.toISOString().slice(0, 10); totals[key] = (totals[key] || 0) + item.workers * item.rate; return totals }, {}))
  return <div className="app"><aside><h2>◈ Kitchen Ledger</h2><p>RENOVATION MANAGER</p>{['Dashboard', 'Expenses', 'Labour', 'Settings'].map(name => <button className={page === name ? 'active' : ''} onClick={() => { setPage(name); setEditing(null) }} key={name}>{name}</button>)}{auth && <button onClick={() => auth?.auth.signOut()}>Sign out</button>}</aside><main><header><span>YOUR KITCHEN PROJECT</span><h1>{page}</h1><p>Keep every rupee and workday in view.</p></header>{error && <div className="alert">{error}</div>}
  {page === 'Dashboard' && <><div className="cards">{[['Total budget', data.budget], ['Total spent', spent], ['Remaining', data.budget - spent], ['Pending payments', pending], ['Labour paid / advances', labourPaid]].map(([name, value]) => <section key={name}><span>{name}</span><strong>{rupees(Number(value))}</strong></section>)}</div>{spent > data.budget && <div className="alert">Budget exceeded by {rupees(spent - data.budget)}</div>}<div className="columns"><section><h3>Category spending</h3>{data.categories.map(name => { const amount = data.expenses.filter(item => item.category === name).reduce((sum, item) => sum + item.amount, 0); return <p key={name}>{name} <b>{rupees(amount)}</b><i style={{ width: `${materials ? amount / materials * 100 : 0}%` }} /></p> })}</section><section><h3>Cost breakdown</h3><p>Materials <b>{rupees(materials)}</b></p><p>Labour cost <b>{rupees(labour)}</b></p><p>Labour paid (including advances) <b>{rupees(labourPaid)}</b></p><p>Labour still to pay <b>{rupees(labourPending)}</b></p><p>Estimated materials <b>{rupees(data.expenses.reduce((sum, item) => sum + item.estimated, 0))}</b></p></section></div></>}
  {page === 'Expenses' && <><section><h3>{editing ? 'Edit expense' : 'Add expense'}</h3><p>Enter an estimate now. You can edit the amount and attach an invoice later.</p><form key={`${editing?.record.id || "new"}-${formRevision}`} onSubmit={event => submit(event, 'expenses')}><input type="hidden" name="id" value={editing?.record.id || 0} />{field('date', 'Date', 'date')}<label>Category<select name="category" required defaultValue={editing?.record.category || ''}><option value="">Select category</option>{data.categories.map(name => <option key={name}>{name}</option>)}</select></label>{field('supplier', 'Supplier')}<label className="description-field">Remarks / description<textarea name="description" rows={3} placeholder="What was purchased or agreed?" defaultValue={editing?.record.description || ''} /></label>{field('estimated', 'Estimated ₹', 'number', false)}{field('amount', 'Actual ₹ (optional)', 'number', false)}{field('paid', 'Paid ₹ (optional)', 'number', false)}<label>Invoice or receipt (optional)<input name="receipt" type="file" accept="image/*,.pdf" /></label><div className="form-actions"><button className="primary">{editing ? "Save changes" : "Save expense"}</button><button type="button" className="secondary" onClick={event => { event.currentTarget.form?.reset(); cancelEntry() }}>Cancel</button></div></form></section><section><h3>Expenses</h3><div className="scroll"><table><thead><tr>{['Date', 'Category', 'Supplier', 'Remarks / description', 'Estimate', 'Actual', 'Pending', 'Receipt', ''].map(name => <th key={name}>{name}</th>)}</tr></thead><tbody>{data.expenses.map(item => <tr key={item.id}><td>{displayDate(item.date)}</td><td>{item.category}</td><td>{item.supplier}</td><td className="description-cell">{item.description || '—'}</td><td>{rupees(item.estimated)}</td><td>{item.amount ? rupees(item.amount) : 'Awaiting actual'}</td><td>{rupees(item.amount - item.paid)}</td><td>{item.receipt && <button type="button" onClick={() => openReceipt(item.receipt!)}>View</button>}</td><td>{actions('expenses', item)}</td></tr>)}</tbody></table></div></section></>}
  {page === 'Labour' && <><BatchLabourForm onSaved={load} onError={setError} onCancel={cancelEntry} /><section><h3>{editing ? 'Edit labour day' : 'Record labour day'}</h3><p>Select a worker type to use its fixed daily rate. For an advance, select “Advance payment only” and enter the amount paid.</p><form key={`${editing?.record.id || "new"}-${formRevision}`} onSubmit={event => submit(event, 'labour')}><input type="hidden" name="id" value={editing?.record.id || 0} />{field('date', 'Date', 'date')}<LabourFields entry={editing?.record} />{field('paid', 'Paid ₹', 'number')}<div className="form-actions"><button className="primary">Save labour day</button><button type="button" className="secondary" onClick={event => { event.currentTarget.form?.reset(); cancelEntry() }}>Cancel</button></div></form></section><div className="columns">{[false, true].map(monthly => <section key={String(monthly)}><h3>{monthly ? 'Monthly' : 'Weekly'} totals</h3>{summary(monthly).map(([key, value]) => <p key={key}>{monthly ? key.split('-').reverse().join('/') : displayDate(key)} <b>{rupees(value)}</b></p>)}</section>)}</div><section><h3>Labour entries</h3><div className="scroll"><table><thead><tr>{['Date', 'Type', 'Workers', 'Rate', 'Total', 'Paid', 'Outstanding', 'Advance', ''].map(name => <th key={name}>{name}</th>)}</tr></thead><tbody>{data.labour.map(item => <tr key={item.id}><td>{displayDate(item.date)}</td><td>{item.workerType}</td><td>{item.workers}</td><td>{rupees(item.rate)}</td><td>{rupees(item.workers * item.rate)}</td><td>{rupees(item.paid)}</td><td>{rupees(Math.max(0, item.workers * item.rate - item.paid))}</td><td>{rupees(Math.max(0, item.paid - item.workers * item.rate))}</td><td>{actions('labour', item)}</td></tr>)}</tbody></table></div></section></>}
  {page === 'Settings' && <div className="columns"><section><h3>Project budget</h3><form onSubmit={async event => { event.preventDefault(); const value = Number((event.currentTarget.elements.namedItem('budget') as HTMLInputElement).value); await apiFetch('/api/budget', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ budget: value }) }); load() }}><label>Budget ₹<input name="budget" type="number" min="0" step="0.01" required defaultValue={data.budget} /></label><div className="form-actions"><button className="primary">Save budget</button><button type="button" className="secondary" onClick={event => { event.currentTarget.form?.reset(); cancelEntry() }}>Cancel</button></div></form></section><section><h3>Expense categories</h3><form onSubmit={async event => { event.preventDefault(); const form = event.currentTarget; const name = (form.elements.namedItem('name') as HTMLInputElement).value; await apiFetch('/api/categories', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) }); form.reset(); load() }}><label>New category<input name="name" required /></label><div className="form-actions"><button className="primary">Add category</button><button type="button" className="secondary" onClick={event => { event.currentTarget.form?.reset(); cancelEntry() }}>Cancel</button></div></form><CategoryList categories={data.categories} onChange={load} onError={setError} /></section></div>}</main></div>
}

export default function App() {
  const [signedIn, setSignedIn] = useState<boolean | null>(auth ? null : true)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  useEffect(() => {
    if (!auth) return
    auth.auth.getSession().then(({ data }) => setSignedIn(Boolean(data.session)))
    const { data } = auth.auth.onAuthStateChange((_event, session) => setSignedIn(Boolean(session)))
    return () => data.subscription.unsubscribe()
  }, [])
  if (signedIn === null) return <div className="login"><section>Opening Kitchen Ledger…</section></div>
  if (signedIn) return <KitchenApp />
  const signIn = async (event: React.FormEvent) => {
    event.preventDefault()
    setMessage('')
    const result = await auth!.auth.signInWithPassword({ email, password })
    if (result.error) setMessage(result.error.message)
  }
  return <div className="login"><section><h1>◈ Kitchen Ledger</h1><p>Sign in to your private renovation records.</p><form onSubmit={signIn}><label>Email<input type="email" value={email} onChange={event => setEmail(event.target.value)} required /></label><label>Password<input type="password" value={password} onChange={event => setPassword(event.target.value)} required /></label><button className="primary">Sign in</button></form>{message && <div className="alert">{message}</div>}</section></div>
}
