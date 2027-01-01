# Ledger — Personal Finance Tracker (INR)

A local-first, zero-dependency personal finance web app for tracking **income, expenses, monthly budgets, recurring bills, and trips** in **Indian Rupees (₹)**.

## Features

- **Overview Dashboard**: Monthly KPIs (Income, Expenses, Net Surplus, Budget Remaining), a clickable 6-month Cash Flow bar chart, Spending by Category donut chart, Daily Spending Pace chart, Budget Watch, and Recent Transactions.
- **Trips Section**: Dedicated **Trips** tab plus an automatic **Trips in \<Month\>** highlight card right on the Overview whenever a month has a trip. Track trip dates, location, optional trip budget, per-day average, category breakdown, and itemized trip expenses.
- **Balances & EMIs**: Track active EMIs/loans (remaining instalments, payoff dates, one-click monthly logging), monthly liquid balances & emergency fund progress, net worth (`Assets − Liabilities`), and a Month-End Summary report.
- **No Double-Counting**: Built-in **Entry Classification** separates normal consumption expenses from **Investment/Savings allocations**, **Credit Card Bill Settlements**, **Own-Account Transfers**, and **Reimbursements/Refunds**.
- **Transactions**: Searchable and filterable ledger (by type, category, trip, payment method, and date range), quick add (`N`), keyboard search (`/`), edit, undoable delete, **CSV Import** (with column mapping preview), and **CSV Export**.
- **Budgets**: Overall monthly cap and per-category budgets with real-time status bars, copy from previous month, and suggested daily allowance.
- **Categories & Bills**: Custom income/expense categories and recurring monthly rules (salary, rent, SIPs, utilities, insurance) with one-click logging.
- **Local Storage & Privacy**: Zero external dependencies or cloud sync. All personal data is stored locally in `data/financials.json` (git-ignored) with full JSON backup & restore. A clean dummy dataset is included at `data/sample-demo.json`.
- **Light & Dark Mode**.

## Run Locally

```bash
npm start
```

Then open [http://127.0.0.1:3000](http://127.0.0.1:3000).

> Note: On first launch, the app seeds 6 months of sample INR data (including sample trips) so you can explore the charts immediately. Click **Start fresh (clear data)** in the top banner or under **Data & Settings** whenever you're ready to enter your own numbers.

## Project Structure

- `server.js` — Zero-dependency Node.js HTTP server & REST API (`data/financials.json`)
- `public/index.html` — App shell & modals
- `public/styles.css` — Responsive light/dark design system
- `public/charts.js` — Interactive SVG charts (cash flow, donut, spending pace)
- `public/app.js` — Views, state management, trips logic, and CSV import/export
