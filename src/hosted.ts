import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY
export const auth = url && key ? createClient(url, key) : null

export async function apiFetch(input: string, init: RequestInit = {}) {
  if (!auth) return fetch(input, init)
  const { data } = await auth.auth.getSession()
  if (!data.session) throw new Error('Please sign in again')
  const headers = new Headers(init.headers)
  headers.set('Authorization', `Bearer ${data.session.access_token}`)
  return fetch(input, { ...init, headers })
}
