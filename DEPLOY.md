# Deploy Kitchen Ledger without a paid plan

The local app continues to use `data/kitchen.sqlite` and `data/receipts/`. The hosted app uses Supabase for records, private receipts and sign-in, with Vercel serving the site and API. Your local data is copied, not removed.

**Keep the Git repository private.** An earlier commit contains the local SQLite database. The current working tree stops tracking it for future commits, but the old commit still contains that file. Do not make this repository public or import a public copy into Vercel until the Git history has been cleaned.

## 1. Create the free accounts

Create a Supabase Free project and a Vercel Hobby account. In Supabase, open **SQL Editor**, paste `supabase/schema.sql`, and run it once. In **Authentication → Users**, create one user with your email and a strong password. The hosted API permits only the email you set in `ALLOWED_EMAIL`.

Supabase's project dashboard shows its **Project URL**, **publishable/anon key**, and **service role/secret key**. Keep the service role key private. Never put it in a `VITE_` variable or send it in chat.

## 2. Set Vercel environment variables

Import this private project into Vercel (or use the Vercel CLI). Select the Vite framework, with `npm run build` and `dist` as the output folder. Add these variables under **Project Settings → Environment Variables**, for Production and Preview:

| Variable | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | Supabase Project URL |
| `VITE_SUPABASE_ANON_KEY` | Supabase publishable or anon key |
| `SUPABASE_URL` | Same Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase secret or service role key |
| `ALLOWED_EMAIL` | Email of the user created above |

Redeploy after adding variables. The site will show a sign-in page. The hosted app starts empty until you run the copy step below.

## 3. Copy existing records

On your own computer, in this project folder, set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the terminal environment, then run:

```sh
node scripts/migrate-to-supabase.mjs
```

This copies the budget, categories, expenses, labour and existing receipts. It preserves the local database and does not overwrite existing hosted records with the same ID. Do not run it after creating unrelated hosted records with matching IDs; copy your local data first.

## 4. Check the hosted app

Sign in at the Vercel URL. Confirm the budget and record counts, then add a small test entry and remove it. New receipts in the hosted app must be PDF or image files, under 4 MB each. The local app still works through `npm run dev` at `http://127.0.0.1:5173`.

Both providers have free-plan usage limits, so check their dashboards. Supabase Free projects can pause after inactivity; this app does not provide an automated backup of the hosted database. Continue backing up the local `data` folder.
