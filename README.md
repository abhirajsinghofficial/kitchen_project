# Kitchen Ledger

Local kitchen renovation manager. Phase 1 includes expense categories and receipts, labour records, and a budget dashboard. Records are stored in `data/kitchen.sqlite`; receipts are in `data/receipts/`.

## Open the app

1. Install Node.js 20 or newer.
2. Run `npm install` in this folder once.
3. Run `npm run dev`.
4. Open http://127.0.0.1:5173 in your browser.

Keep the terminal running while using the app. Press Ctrl+C to stop it. Back up the `data` folder to preserve records.

Start in Settings to enter the budget and create expense categories. Add expenses and labour days. The dashboard updates automatically. Dates display as DD/MM/YYYY and amounts use Indian Rupees.

Phase 2 (project tracking, contractors and Excel reports) and Phase 3 (design planner and AI visuals) are planned. Core Phase 1 features use no paid service. AI visuals would require a separately configured image generation provider and may incur charges.

For optional free-plan hosting with Vercel and Supabase, see `DEPLOY.md`. Local mode needs no cloud account.
