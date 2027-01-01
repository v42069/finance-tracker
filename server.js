'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const DATA_FILE = path.join(DATA_DIR, 'financials.json');
const MAX_BODY_BYTES = 10 * 1024 * 1024; // 10 MB

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const PAYMENT_METHODS = [
  'UPI',
  'Credit Card',
  'Debit Card',
  'Net Banking',
  'Cash',
  'Wallet',
  'Auto-Debit',
];

function uid(prefix = 'id') {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatMonth(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
}

function shiftMonth(monthStr, delta) {
  const [y, m] = monthStr.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return formatMonth(d);
}

function daysInMonth(monthStr) {
  const [y, m] = monthStr.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

function safeDate(monthStr, day) {
  const maxD = daysInMonth(monthStr);
  const d = Math.max(1, Math.min(Number(day) || 1, maxD));
  return `${monthStr}-${pad2(d)}`;
}

function isValidDate(str) {
  return typeof str === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(str) && !Number.isNaN(Date.parse(str));
}

function isValidMonth(str) {
  return typeof str === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(str);
}

const ENTRY_KINDS = ['standard', 'investment', 'settlement', 'transfer', 'reimbursement'];

function defaultCategories() {
  return [
    // Expense categories
    { id: 'cat_housing', name: 'Rent & Housing', type: 'expense', icon: '🏠', color: '#4F46E5', defaultBudget: 0 },
    { id: 'cat_family', name: 'Parents / Family', type: 'expense', icon: '👨‍👩‍👦', color: '#0891B2', defaultBudget: 0 },
    { id: 'cat_groceries', name: 'Groceries', type: 'expense', icon: '🛒', color: '#059669', defaultBudget: 0 },
    { id: 'cat_dining', name: 'Dining & Food', type: 'expense', icon: '🍽️', color: '#D97706', defaultBudget: 0 },
    { id: 'cat_transport', name: 'Transport & Fuel', type: 'expense', icon: '🚗', color: '#0284C7', defaultBudget: 0 },
    { id: 'cat_utilities', name: 'Bills & Utilities', type: 'expense', icon: '⚡', color: '#7C3AED', defaultBudget: 0 },
    { id: 'cat_mobile', name: 'Mobile / Internet', type: 'expense', icon: '📱', color: '#6366F1', defaultBudget: 0 },
    { id: 'cat_insurance', name: 'Insurance', type: 'expense', icon: '🛡️', color: '#0F766E', defaultBudget: 0 },
    { id: 'cat_emi', name: 'EMI / Debt Payments', type: 'expense', icon: '📅', color: '#B45309', defaultBudget: 0 },
    { id: 'cat_shopping', name: 'Shopping', type: 'expense', icon: '🛍️', color: '#DB2777', defaultBudget: 0 },
    { id: 'cat_health', name: 'Health & Fitness', type: 'expense', icon: '💊', color: '#E11D48', defaultBudget: 0 },
    { id: 'cat_entertainment', name: 'Entertainment', type: 'expense', icon: '🎬', color: '#EA580C', defaultBudget: 0 },
    { id: 'cat_subscriptions', name: 'Subscriptions', type: 'expense', icon: '🔁', color: '#9333EA', defaultBudget: 0 },
    { id: 'cat_education', name: 'Education', type: 'expense', icon: '📚', color: '#1D4ED8', defaultBudget: 0 },
    { id: 'cat_travel', name: 'Travel', type: 'expense', icon: '✈️', color: '#2563EB', defaultBudget: 0 },
    { id: 'cat_gifts', name: 'Gifts / Donations', type: 'expense', icon: '🎁', color: '#BE185D', defaultBudget: 0 },
    { id: 'cat_sip', name: 'Savings & SIP', type: 'expense', icon: '📈', color: '#0D9488', defaultBudget: 0 },
    { id: 'cat_other_exp', name: 'Other', type: 'expense', icon: '📦', color: '#64748B', defaultBudget: 0 },
    // Income categories
    { id: 'cat_salary', name: 'Salary', type: 'income', icon: '💼', color: '#059669', defaultBudget: 0 },
    { id: 'cat_bonus', name: 'Bonus / Incentive', type: 'income', icon: '🎯', color: '#16A34A', defaultBudget: 0 },
    { id: 'cat_freelance', name: 'Freelance', type: 'income', icon: '💻', color: '#0284C7', defaultBudget: 0 },
    { id: 'cat_dividends', name: 'Interest & Returns', type: 'income', icon: '🏦', color: '#7C3AED', defaultBudget: 0 },
    { id: 'cat_reimbursement', name: 'Reimbursement', type: 'income', icon: '↩️', color: '#0891B2', defaultBudget: 0 },
    { id: 'cat_other_inc', name: 'Other Income', type: 'income', icon: '💰', color: '#64748B', defaultBudget: 0 },
  ];
}

function buildEmptyData() {
  const currentMonth = formatMonth(new Date());
  return {
    meta: {
      version: 2,
      isSampleData: false,
      updatedAt: new Date().toISOString(),
    },
    settings: {
      currency: 'INR',
      locale: 'en-IN',
      theme: 'light',
      monthlySavingsGoal: 0,
    },
    categories: defaultCategories(),
    budgets: {
      [currentMonth]: {
        overall: 0,
        categories: {},
      },
    },
    trips: [],
    emis: [],
    balances: {},
    recurring: [],
    transactions: [],
  };
}

function buildSampleData() {
  const now = new Date();
  const currentMonth = formatMonth(now);
  const categories = defaultCategories();

  const baseCategoryBudgets = {
    cat_housing: 24000,
    cat_groceries: 9000,
    cat_dining: 6500,
    cat_transport: 5000,
    cat_utilities: 4500,
    cat_shopping: 7000,
    cat_health: 3500,
    cat_entertainment: 3000,
    cat_sip: 15000,
    cat_travel: 6000,
    cat_other_exp: 2500,
  };

  const budgets = {};
  for (let i = 5; i >= 0; i--) {
    const m = shiftMonth(currentMonth, -i);
    budgets[m] = {
      overall: 86000,
      categories: { ...baseCategoryBudgets },
    };
  }

  const recurring = [
    { id: 'rec_salary', description: 'Monthly Salary', type: 'income', categoryId: 'cat_salary', amount: 118000, paymentMethod: 'Net Banking', frequency: 'monthly', dayOfMonth: 1, active: true, notes: 'Employer direct credit' },
    { id: 'rec_rent', description: 'Apartment Rent', type: 'expense', categoryId: 'cat_housing', amount: 22000, paymentMethod: 'UPI', frequency: 'monthly', dayOfMonth: 2, active: true, notes: '2BHK flat rent' },
    { id: 'rec_sip', description: 'Nifty 50 Index SIP', type: 'expense', categoryId: 'cat_sip', amount: 15000, paymentMethod: 'Auto-Debit', frequency: 'monthly', dayOfMonth: 5, active: true, notes: 'Mutual fund auto-debit' },
    { id: 'rec_broadband', description: 'Fiber Broadband', type: 'expense', categoryId: 'cat_utilities', amount: 999, paymentMethod: 'Auto-Debit', frequency: 'monthly', dayOfMonth: 10, active: true, notes: 'Airtel / Jio Fiber' },
    { id: 'rec_gym', description: 'Gym Membership', type: 'expense', categoryId: 'cat_health', amount: 1800, paymentMethod: 'Credit Card', frequency: 'monthly', dayOfMonth: 7, active: true, notes: 'Monthly renewal' },
    { id: 'rec_stream', description: 'Streaming Subscriptions', type: 'expense', categoryId: 'cat_entertainment', amount: 649, paymentMethod: 'Credit Card', frequency: 'monthly', dayOfMonth: 14, active: true, notes: 'Video & music bundle' },
  ];

  const trips = [
    {
      id: 'trip_current',
      name: 'Coorg Weekend Trip',
      location: 'Madikeri, Karnataka',
      startDate: safeDate(currentMonth, Math.min(18, now.getDate())),
      endDate: safeDate(currentMonth, Math.min(20, now.getDate())),
      budget: 12000,
      notes: 'Quick 3-day getaway with friends',
    },
    {
      id: 'trip_autumn',
      name: 'Jaipur Mini Break',
      location: 'Jaipur, Rajasthan',
      startDate: safeDate(shiftMonth(currentMonth, -3), 12),
      endDate: safeDate(shiftMonth(currentMonth, -3), 14),
      budget: 15000,
      notes: 'Heritage forts & local food tour',
    },
  ];

  const transactions = [];
  const pushTx = (month, day, type, categoryId, description, amount, paymentMethod, notes = '', recurringId = null, tripId = null) => {
    const date = safeDate(month, day);
    // Avoid future dates in the current month if we're earlier in the month
    if (month === currentMonth && Number(date.slice(8, 10)) > now.getDate()) {
      return;
    }
    transactions.push({
      id: uid('tx'),
      date,
      type,
      categoryId,
      description,
      amount: Math.round(amount * 100) / 100,
      paymentMethod,
      notes,
      tags: [],
      recurringId,
      tripId,
      createdAt: new Date(`${date}T10:00:00+05:30`).toISOString(),
    });
  };

  // Seed 6 months of realistic Indian household / salaried professional data
  const monthSpecs = [
    { offset: 5, bonus: 0, freelance: 12000, extraTravel: 4500, diningMod: 5200, shopMod: 4200, elec: 2450, grocMod: 7800, healthMod: 0 },
    { offset: 4, bonus: 0, freelance: 8500, extraTravel: 0, diningMod: 6100, shopMod: 5600, elec: 2780, grocMod: 8200, healthMod: 1200 },
    { offset: 3, bonus: 15000, freelance: 0, extraTravel: 7200, diningMod: 6800, shopMod: 8400, elec: 2600, grocMod: 8700, healthMod: 650 },
    { offset: 2, bonus: 0, freelance: 18000, extraTravel: 3200, diningMod: 5900, shopMod: 9200, elec: 2150, grocMod: 9400, healthMod: 0 },
    { offset: 1, bonus: 0, freelance: 6500, extraTravel: 0, diningMod: 6400, shopMod: 6100, elec: 1980, grocMod: 8500, healthMod: 900 },
    { offset: 0, bonus: 0, freelance: 14500, extraTravel: 3800, diningMod: 5750, shopMod: 6450, elec: 2120, grocMod: 7650, healthMod: 1450 },
  ];

  for (const spec of monthSpecs) {
    const m = shiftMonth(currentMonth, -spec.offset);
    // Income
    pushTx(m, 1, 'income', 'cat_salary', 'Monthly Salary', 118000, 'Net Banking', 'Employer direct credit', 'rec_salary');
    if (spec.freelance > 0) {
      pushTx(m, 16, 'income', 'cat_freelance', 'UI Consulting Project', spec.freelance, 'Net Banking', 'Side project invoice');
    }
    if (spec.bonus > 0) {
      pushTx(m, 22, 'income', 'cat_other_inc', 'Quarterly Performance Bonus', spec.bonus, 'Net Banking', 'Q3 bonus payout');
    }
    if (spec.offset % 2 === 1) {
      pushTx(m, 26, 'income', 'cat_dividends', 'Savings Account Interest', 1420, 'Net Banking', 'Quarterly bank interest');
    }

    // Fixed recurring expenses
    pushTx(m, 2, 'expense', 'cat_housing', 'Apartment Rent', 22000, 'UPI', '2BHK flat rent', 'rec_rent');
    pushTx(m, 3, 'expense', 'cat_housing', 'Society Maintenance', 2200, 'UPI', 'Monthly society dues');
    pushTx(m, 5, 'expense', 'cat_sip', 'Nifty 50 Index SIP', 15000, 'Auto-Debit', 'Mutual fund auto-debit', 'rec_sip');
    pushTx(m, 7, 'expense', 'cat_health', 'Gym Membership', 1800, 'Credit Card', 'Monthly renewal', 'rec_gym');
    pushTx(m, 10, 'expense', 'cat_utilities', 'Fiber Broadband', 999, 'Auto-Debit', 'Unlimited plan', 'rec_broadband');
    pushTx(m, 12, 'expense', 'cat_utilities', 'Electricity Bill', spec.elec, 'UPI', 'State power board');
    pushTx(m, 13, 'expense', 'cat_utilities', 'Mobile Postpaid', 599, 'Auto-Debit', '5G family plan');
    pushTx(m, 14, 'expense', 'cat_entertainment', 'Streaming Subscriptions', 649, 'Credit Card', 'Video & music bundle', 'rec_stream');

    // Variable expenses spread across the month
    pushTx(m, 4, 'expense', 'cat_groceries', 'DMart Monthly Grocery', Math.round(spec.grocMod * 0.55), 'UPI', 'Pantry & staples');
    pushTx(m, 15, 'expense', 'cat_groceries', 'Blinkit Fresh Produce', Math.round(spec.grocMod * 0.25), 'UPI', 'Vegetables, milk & fruits');
    pushTx(m, 24, 'expense', 'cat_groceries', 'Local Kirana & Dairy', Math.round(spec.grocMod * 0.2), 'Cash', 'Weekly refill');

    pushTx(m, 6, 'expense', 'cat_dining', 'Weekend Dinner Out', Math.round(spec.diningMod * 0.35), 'Credit Card', 'With friends');
    pushTx(m, 11, 'expense', 'cat_dining', 'Swiggy Orders', Math.round(spec.diningMod * 0.28), 'UPI', 'Weekday lunches');
    pushTx(m, 19, 'expense', 'cat_dining', 'Café & Coffee', Math.round(spec.diningMod * 0.17), 'UPI', 'Third Wave / Starbucks');
    pushTx(m, 25, 'expense', 'cat_dining', 'Zomato Dinner', Math.round(spec.diningMod * 0.2), 'Credit Card', 'Family takeaway');

    pushTx(m, 8, 'expense', 'cat_transport', 'Petrol Refill', 2400, 'Credit Card', 'HPCL pump');
    pushTx(m, 17, 'expense', 'cat_transport', 'Uber & Auto Rides', 1480, 'UPI', 'Office commute');
    pushTx(m, 27, 'expense', 'cat_transport', 'Metro Card Top-up', 800, 'Wallet', 'Monthly pass');

    pushTx(m, 9, 'expense', 'cat_shopping', 'Myntra Apparel', Math.round(spec.shopMod * 0.58), 'Credit Card', 'Seasonal wear');
    pushTx(m, 21, 'expense', 'cat_shopping', 'Amazon Home Essentials', Math.round(spec.shopMod * 0.42), 'Credit Card', 'Kitchen & desk items');

    if (spec.healthMod > 0) {
      pushTx(m, 18, 'expense', 'cat_health', 'Pharmacy & Lab Checkup', spec.healthMod, 'UPI', 'Apollo Pharmacy');
    }

    pushTx(m, 20, 'expense', 'cat_entertainment', 'Movie Tickets & Snacks', 1120, 'UPI', 'PVR IMAX evening show');

    if (spec.extraTravel > 0) {
      if (spec.offset === 0) {
        pushTx(m, 18, 'expense', 'cat_travel', 'Coorg Bus & Local Cab', 2800, 'UPI', 'Round-trip travel', null, 'trip_current');
        pushTx(m, 19, 'expense', 'cat_travel', 'Coffee Estate Homestay', 4600, 'Credit Card', '2 nights stay', null, 'trip_current');
        pushTx(m, 19, 'expense', 'cat_dining', 'Coorg Local Cafe & Meals', 2150, 'UPI', 'Kodava dinner & lunch', null, 'trip_current');
        pushTx(m, 20, 'expense', 'cat_entertainment', 'Abbey Falls & Viewpoint Entry', 650, 'Cash', 'Tickets & parking', null, 'trip_current');
      } else if (spec.offset === 3) {
        pushTx(m, 12, 'expense', 'cat_travel', 'Jaipur Train Tickets', 3200, 'UPI', 'Express round-trip', null, 'trip_autumn');
        pushTx(m, 13, 'expense', 'cat_travel', 'Haveli Boutique Stay', 6400, 'Credit Card', '2 nights', null, 'trip_autumn');
        pushTx(m, 13, 'expense', 'cat_dining', 'Chokhi Dhani Dinner', 2400, 'Credit Card', 'Traditional thali', null, 'trip_autumn');
        pushTx(m, 14, 'expense', 'cat_entertainment', 'Amber Fort & City Palace Pass', 1100, 'Cash', 'Entry & guide', null, 'trip_autumn');
      } else {
        pushTx(m, 23, 'expense', 'cat_travel', 'Weekend Getaway Booking', spec.extraTravel, 'Credit Card', 'Train / hotel booking');
      }
    }

    pushTx(m, 28, 'expense', 'cat_other_exp', 'Laundry & Misc Errands', 950, 'Cash', 'Household odds & ends');
  }

  transactions.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  return {
    meta: {
      version: 1,
      isSampleData: true,
      updatedAt: new Date().toISOString(),
    },
    settings: {
      currency: 'INR',
      locale: 'en-IN',
      theme: 'light',
      monthlySavingsGoal: 32000,
    },
    categories,
    budgets,
    trips,
    emis: [],
    balances: {},
    recurring,
    transactions,
  };
}

function ensureDataFile() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) {
    writeStore(buildSampleData());
  }
}

function readStore() {
  ensureDataFile();
  const raw = fs.readFileSync(DATA_FILE, 'utf8');
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed.trips)) parsed.trips = [];
  if (!Array.isArray(parsed.emis)) parsed.emis = [];
  if (!parsed.balances || typeof parsed.balances !== 'object') parsed.balances = {};
  if (!Array.isArray(parsed.recurring)) parsed.recurring = [];
  if (!Array.isArray(parsed.transactions)) parsed.transactions = [];
  // Ensure new default categories exist without overwriting user edits
  const existingIds = new Set((parsed.categories || []).map((c) => c.id));
  for (const defCat of defaultCategories()) {
    if (!existingIds.has(defCat.id)) {
      parsed.categories.push(defCat);
    }
  }
  // Ensure entryKind exists on legacy transactions (mark SIP category as investment)
  for (const tx of parsed.transactions) {
    if (!tx.entryKind) {
      tx.entryKind = tx.categoryId === 'cat_sip' ? 'investment' : 'standard';
    }
  }
  return parsed;
}

function writeStore(store) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  store.meta = store.meta || { version: 1, isSampleData: false };
  store.meta.updatedAt = new Date().toISOString();
  const tmpFile = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpFile, DATA_FILE);
  return store;
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Request payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function csvEscape(val) {
  const s = val == null ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function sanitizeTransactionInput(input, store, existing = null) {
  const type = input.type ?? existing?.type;
  if (type !== 'income' && type !== 'expense') {
    throw new Error('Transaction type must be "income" or "expense"');
  }
  const amount = Number(input.amount ?? existing?.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Amount must be a positive number');
  }
  const date = input.date ?? existing?.date;
  if (!isValidDate(date)) {
    throw new Error('Date must be in YYYY-MM-DD format');
  }
  const description = String(input.description ?? existing?.description ?? '').trim();
  if (!description) {
    throw new Error('Description is required');
  }
  const categoryId = input.categoryId ?? existing?.categoryId;
  const cat = store.categories.find((c) => c.id === categoryId && c.type === type)
    || store.categories.find((c) => c.type === type);
  if (!cat) {
    throw new Error('Valid category is required');
  }
  const paymentMethod = String(input.paymentMethod ?? existing?.paymentMethod ?? 'UPI').trim() || 'UPI';
  const notes = String(input.notes ?? existing?.notes ?? '').trim();
  const tags = Array.isArray(input.tags)
    ? input.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 10)
    : existing?.tags || [];

  const rawTripId = input.tripId === undefined ? existing?.tripId : input.tripId;
  const tripId = rawTripId && store.trips?.some((t) => t.id === rawTripId) ? rawTripId : null;
  const rawEmiId = input.emiId === undefined ? existing?.emiId : input.emiId;
  const emiId = rawEmiId && store.emis?.some((e) => e.id === rawEmiId) ? rawEmiId : null;
  const rawKind = input.entryKind ?? existing?.entryKind;
  let entryKind = ENTRY_KINDS.includes(rawKind) ? rawKind : 'standard';
  if (!rawKind && cat.id === 'cat_sip' && type === 'expense') entryKind = 'investment';
  if (!rawKind && cat.id === 'cat_reimbursement' && type === 'income') entryKind = 'reimbursement';

  return {
    id: existing?.id || uid('tx'),
    date,
    type,
    entryKind,
    categoryId: cat.id,
    description: description.slice(0, 160),
    amount: Math.round(amount * 100) / 100,
    paymentMethod: PAYMENT_METHODS.includes(paymentMethod) ? paymentMethod : paymentMethod.slice(0, 40),
    notes: notes.slice(0, 500),
    tags,
    recurringId: input.recurringId ?? existing?.recurringId ?? null,
    tripId,
    emiId,
    createdAt: existing?.createdAt || new Date().toISOString(),
  };
}

async function handleApi(req, res, urlObj) {
  const method = req.method;
  const pathname = urlObj.pathname;

  try {
    // GET /api/state
    if (method === 'GET' && pathname === '/api/state') {
      return sendJson(res, 200, readStore());
    }

    // GET /api/export/csv
    if (method === 'GET' && pathname === '/api/export/csv') {
      const store = readStore();
      const catMap = new Map(store.categories.map((c) => [c.id, c.name]));
      const tripMap = new Map((store.trips || []).map((t) => [t.id, t.name]));
      const header = ['Date', 'Type', 'Entry Kind', 'Category', 'Description', 'Amount (INR)', 'Payment Method', 'Trip', 'Notes'];
      const rows = store.transactions
        .slice()
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((tx) => [
          tx.date,
          tx.type,
          tx.entryKind || 'standard',
          catMap.get(tx.categoryId) || 'Other',
          tx.description,
          tx.amount.toFixed(2),
          tx.paymentMethod,
          tx.tripId ? tripMap.get(tx.tripId) || '' : '',
          tx.notes || '',
        ]);
      const csv = [header, ...rows].map((r) => r.map(csvEscape).join(',')).join('\n');
      const stamp = new Date().toISOString().slice(0, 10);
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="ledger-transactions-${stamp}.csv"`,
        'Cache-Control': 'no-store',
      });
      return res.end(csv);
    }

    // GET /api/export/json
    if (method === 'GET' && pathname === '/api/export/json') {
      const store = readStore();
      const stamp = new Date().toISOString().slice(0, 10);
      const body = JSON.stringify(store, null, 2);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="ledger-backup-${stamp}.json"`,
        'Cache-Control': 'no-store',
      });
      return res.end(body);
    }

    // POST /api/transactions
    if (method === 'POST' && pathname === '/api/transactions') {
      const body = await readBody(req);
      const store = readStore();
      const tx = sanitizeTransactionInput(body, store);
      store.transactions.unshift(tx);
      store.transactions.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
      writeStore(store);
      return sendJson(res, 201, { transaction: tx, state: store });
    }

    // POST /api/transactions/bulk
    if (method === 'POST' && pathname === '/api/transactions/bulk') {
      const body = await readBody(req);
      if (!Array.isArray(body.transactions) || body.transactions.length === 0) {
        return sendError(res, 400, 'transactions array is required');
      }
      const store = readStore();
      const added = [];
      const errors = [];
      body.transactions.forEach((raw, idx) => {
        try {
          const tx = sanitizeTransactionInput(raw, store);
          added.push(tx);
        } catch (err) {
          errors.push({ row: idx + 1, error: err.message });
        }
      });
      if (added.length > 0) {
        store.transactions.push(...added);
        store.transactions.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
        if (body.markRealData !== false) {
          store.meta.isSampleData = false;
        }
        writeStore(store);
      }
      return sendJson(res, 201, { importedCount: added.length, errors, state: store });
    }

    // PUT /api/transactions/:id
    const txMatch = pathname.match(/^\/api\/transactions\/([^/]+)$/);
    if (txMatch && method === 'PUT') {
      const id = decodeURIComponent(txMatch[1]);
      const body = await readBody(req);
      const store = readStore();
      const idx = store.transactions.findIndex((t) => t.id === id);
      if (idx === -1) return sendError(res, 404, 'Transaction not found');
      const updated = sanitizeTransactionInput(body, store, store.transactions[idx]);
      store.transactions[idx] = updated;
      store.transactions.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
      writeStore(store);
      return sendJson(res, 200, { transaction: updated, state: store });
    }

    // DELETE /api/transactions/:id
    if (txMatch && method === 'DELETE') {
      const id = decodeURIComponent(txMatch[1]);
      const store = readStore();
      const idx = store.transactions.findIndex((t) => t.id === id);
      if (idx === -1) return sendError(res, 404, 'Transaction not found');
      const [removed] = store.transactions.splice(idx, 1);
      writeStore(store);
      return sendJson(res, 200, { removed, state: store });
    }

    // POST /api/categories
    if (method === 'POST' && pathname === '/api/categories') {
      const body = await readBody(req);
      const name = String(body.name || '').trim();
      const type = body.type === 'income' ? 'income' : 'expense';
      if (!name) return sendError(res, 400, 'Category name is required');
      const store = readStore();
      const cat = {
        id: uid('cat'),
        name: name.slice(0, 40),
        type,
        icon: String(body.icon || (type === 'income' ? '💰' : '🏷️')).slice(0, 8),
        color: /^#[0-9a-fA-F]{6}$/.test(body.color) ? body.color : '#4F46E5',
        defaultBudget: type === 'expense' ? Math.max(0, Number(body.defaultBudget) || 0) : 0,
      };
      store.categories.push(cat);
      writeStore(store);
      return sendJson(res, 201, { category: cat, state: store });
    }

    // PUT/DELETE /api/categories/:id
    const catMatch = pathname.match(/^\/api\/categories\/([^/]+)$/);
    if (catMatch && method === 'PUT') {
      const id = decodeURIComponent(catMatch[1]);
      const body = await readBody(req);
      const store = readStore();
      const cat = store.categories.find((c) => c.id === id);
      if (!cat) return sendError(res, 404, 'Category not found');
      if (body.name !== undefined) {
        const trimmed = String(body.name).trim();
        if (!trimmed) return sendError(res, 400, 'Category name cannot be empty');
        cat.name = trimmed.slice(0, 40);
      }
      if (body.icon !== undefined) cat.icon = String(body.icon).slice(0, 8) || cat.icon;
      if (body.color !== undefined && /^#[0-9a-fA-F]{6}$/.test(body.color)) cat.color = body.color;
      if (body.defaultBudget !== undefined && cat.type === 'expense') {
        cat.defaultBudget = Math.max(0, Number(body.defaultBudget) || 0);
      }
      writeStore(store);
      return sendJson(res, 200, { category: cat, state: store });
    }

    if (catMatch && method === 'DELETE') {
      const id = decodeURIComponent(catMatch[1]);
      const store = readStore();
      const cat = store.categories.find((c) => c.id === id);
      if (!cat) return sendError(res, 404, 'Category not found');
      const fallback = store.categories.find((c) => c.type === cat.type && c.id !== id);
      if (!fallback) return sendError(res, 400, 'Cannot delete the last category of this type');
      store.transactions.forEach((tx) => {
        if (tx.categoryId === id) tx.categoryId = fallback.id;
      });
      store.recurring.forEach((r) => {
        if (r.categoryId === id) r.categoryId = fallback.id;
      });
      Object.values(store.budgets).forEach((b) => {
        if (b && b.categories && b.categories[id] !== undefined) {
          delete b.categories[id];
        }
      });
      store.categories = store.categories.filter((c) => c.id !== id);
      writeStore(store);
      return sendJson(res, 200, { state: store });
    }

    // POST /api/budgets/:month/copy-from/:sourceMonth
    const copyBudgetMatch = pathname.match(/^\/api\/budgets\/([^/]+)\/copy-from\/([^/]+)$/);
    if (copyBudgetMatch && method === 'POST') {
      const targetMonth = decodeURIComponent(copyBudgetMatch[1]);
      const sourceMonth = decodeURIComponent(copyBudgetMatch[2]);
      if (!isValidMonth(targetMonth) || !isValidMonth(sourceMonth)) {
        return sendError(res, 400, 'Invalid month format (expected YYYY-MM)');
      }
      const store = readStore();
      const src = store.budgets[sourceMonth];
      if (!src) return sendError(res, 404, `No budget saved for ${sourceMonth}`);
      store.budgets[targetMonth] = {
        overall: Number(src.overall) || 0,
        categories: { ...(src.categories || {}) },
      };
      writeStore(store);
      return sendJson(res, 200, { budget: store.budgets[targetMonth], state: store });
    }

    // PUT /api/budgets/:month
    const budgetMatch = pathname.match(/^\/api\/budgets\/([^/]+)$/);
    if (budgetMatch && method === 'PUT') {
      const month = decodeURIComponent(budgetMatch[1]);
      if (!isValidMonth(month)) return sendError(res, 400, 'Invalid month format (expected YYYY-MM)');
      const body = await readBody(req);
      const store = readStore();
      const cleanCategories = {};
      if (body.categories && typeof body.categories === 'object') {
        for (const [catId, val] of Object.entries(body.categories)) {
          const num = Number(val);
          if (Number.isFinite(num) && num >= 0) {
            cleanCategories[catId] = Math.round(num * 100) / 100;
          }
        }
      }
      const overall = Math.max(0, Number(body.overall) || 0);
      store.budgets[month] = {
        overall: Math.round(overall * 100) / 100,
        categories: cleanCategories,
      };
      writeStore(store);
      return sendJson(res, 200, { budget: store.budgets[month], state: store });
    }

    // POST /api/trips
    if (method === 'POST' && pathname === '/api/trips') {
      const body = await readBody(req);
      const name = String(body.name || '').trim();
      if (!name) return sendError(res, 400, 'Trip name is required');
      const startDate = body.startDate;
      const endDate = body.endDate || startDate;
      if (!isValidDate(startDate) || !isValidDate(endDate)) {
        return sendError(res, 400, 'Valid start and end dates are required (YYYY-MM-DD)');
      }
      if (endDate < startDate) {
        return sendError(res, 400, 'End date cannot be before start date');
      }
      const store = readStore();
      const trip = {
        id: uid('trip'),
        name: name.slice(0, 80),
        location: String(body.location || '').trim().slice(0, 80),
        startDate,
        endDate,
        budget: Math.max(0, Math.round((Number(body.budget) || 0) * 100) / 100),
        notes: String(body.notes || '').trim().slice(0, 400),
      };
      store.trips.push(trip);
      store.trips.sort((a, b) => b.startDate.localeCompare(a.startDate));
      writeStore(store);
      return sendJson(res, 201, { trip, state: store });
    }

    // PUT/DELETE /api/trips/:id
    const tripMatch = pathname.match(/^\/api\/trips\/([^/]+)$/);
    if (tripMatch && method === 'PUT') {
      const id = decodeURIComponent(tripMatch[1]);
      const body = await readBody(req);
      const store = readStore();
      const trip = store.trips.find((t) => t.id === id);
      if (!trip) return sendError(res, 404, 'Trip not found');
      if (body.name !== undefined) {
        const trimmed = String(body.name).trim();
        if (!trimmed) return sendError(res, 400, 'Trip name cannot be empty');
        trip.name = trimmed.slice(0, 80);
      }
      if (body.location !== undefined) trip.location = String(body.location).trim().slice(0, 80);
      const nextStart = body.startDate !== undefined ? body.startDate : trip.startDate;
      const nextEnd = body.endDate !== undefined ? body.endDate : trip.endDate;
      if (!isValidDate(nextStart) || !isValidDate(nextEnd)) {
        return sendError(res, 400, 'Valid start and end dates are required');
      }
      if (nextEnd < nextStart) {
        return sendError(res, 400, 'End date cannot be before start date');
      }
      trip.startDate = nextStart;
      trip.endDate = nextEnd;
      if (body.budget !== undefined) trip.budget = Math.max(0, Math.round((Number(body.budget) || 0) * 100) / 100);
      if (body.notes !== undefined) trip.notes = String(body.notes).trim().slice(0, 400);
      store.trips.sort((a, b) => b.startDate.localeCompare(a.startDate));
      writeStore(store);
      return sendJson(res, 200, { trip, state: store });
    }

    if (tripMatch && method === 'DELETE') {
      const id = decodeURIComponent(tripMatch[1]);
      const store = readStore();
      const exists = store.trips.some((t) => t.id === id);
      if (!exists) return sendError(res, 404, 'Trip not found');
      store.trips = store.trips.filter((t) => t.id !== id);
      // Unlink transactions instead of deleting financial history
      store.transactions.forEach((tx) => {
        if (tx.tripId === id) tx.tripId = null;
      });
      writeStore(store);
      return sendJson(res, 200, { state: store });
    }

    // POST /api/emis
    if (method === 'POST' && pathname === '/api/emis') {
      const body = await readBody(req);
      const name = String(body.name || '').trim();
      if (!name) return sendError(res, 400, 'EMI / loan name is required');
      const emiAmount = Number(body.emiAmount);
      if (!Number.isFinite(emiAmount) || emiAmount <= 0) {
        return sendError(res, 400, 'EMI amount must be a positive number');
      }
      const remainingInstalments = Math.max(0, Math.round(Number(body.remainingInstalments) || 0));
      const dayOfMonth = Math.max(1, Math.min(31, Math.round(Number(body.dayOfMonth) || 1)));
      const store = readStore();
      const item = {
        id: uid('emi'),
        name: name.slice(0, 80),
        lender: String(body.lender || '').trim().slice(0, 60),
        originalPrincipal: Math.max(0, Math.round((Number(body.originalPrincipal) || 0) * 100) / 100),
        outstandingBalance: Math.max(0, Math.round((Number(body.outstandingBalance) || 0) * 100) / 100),
        emiAmount: Math.round(emiAmount * 100) / 100,
        interestRate: Math.max(0, Math.round((Number(body.interestRate) || 0) * 100) / 100),
        remainingInstalments,
        dayOfMonth,
        endDate: isValidDate(body.endDate) ? body.endDate : '',
        paymentMethod: String(body.paymentMethod || 'Auto-Debit').slice(0, 40),
        paidBy: body.paidBy === 'family' ? 'family' : 'me',
        active: body.active !== false,
        notes: String(body.notes || '').trim().slice(0, 300),
      };
      store.emis.push(item);
      writeStore(store);
      return sendJson(res, 201, { item, state: store });
    }

    // POST /api/emis/:id/log
    const emiLogMatch = pathname.match(/^\/api\/emis\/([^/]+)\/log$/);
    if (emiLogMatch && method === 'POST') {
      const id = decodeURIComponent(emiLogMatch[1]);
      const body = await readBody(req);
      const month = body.month;
      if (!isValidMonth(month)) return sendError(res, 400, 'Invalid month format (expected YYYY-MM)');
      const store = readStore();
      const emi = store.emis.find((e) => e.id === id);
      if (!emi) return sendError(res, 404, 'EMI not found');
      const alreadyLogged = store.transactions.some(
        (tx) => tx.emiId === emi.id && tx.date.startsWith(month)
      );
      if (alreadyLogged) return sendError(res, 409, `EMI "${emi.name}" is already logged for ${month}`);
      const emiCat = store.categories.find((c) => c.id === 'cat_emi')
        || store.categories.find((c) => c.type === 'expense');
      const tx = {
        id: uid('tx'),
        date: safeDate(month, emi.dayOfMonth),
        type: 'expense',
        entryKind: 'standard',
        categoryId: emiCat.id,
        description: `EMI: ${emi.name}`,
        amount: emi.emiAmount,
        paymentMethod: emi.paymentMethod || 'Auto-Debit',
        notes: emi.lender ? `${emi.lender} (${emi.remainingInstalments} left before this)` : 'EMI instalment',
        tags: ['emi'],
        recurringId: null,
        tripId: null,
        emiId: emi.id,
        createdAt: new Date().toISOString(),
      };
      store.transactions.push(tx);
      store.transactions.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
      if (body.decrementRemaining !== false && emi.remainingInstalments > 0) {
        emi.remainingInstalments -= 1;
        if (emi.outstandingBalance > 0) {
          emi.outstandingBalance = Math.max(0, Math.round((emi.outstandingBalance - emi.emiAmount) * 100) / 100);
        }
        if (emi.remainingInstalments === 0) emi.active = false;
      }
      writeStore(store);
      return sendJson(res, 201, { transaction: tx, emi, state: store });
    }

    // PUT/DELETE /api/emis/:id
    const emiMatch = pathname.match(/^\/api\/emis\/([^/]+)$/);
    if (emiMatch && method === 'PUT') {
      const id = decodeURIComponent(emiMatch[1]);
      const body = await readBody(req);
      const store = readStore();
      const emi = store.emis.find((e) => e.id === id);
      if (!emi) return sendError(res, 404, 'EMI not found');
      if (body.name !== undefined) {
        const trimmed = String(body.name).trim();
        if (!trimmed) return sendError(res, 400, 'EMI name cannot be empty');
        emi.name = trimmed.slice(0, 80);
      }
      if (body.lender !== undefined) emi.lender = String(body.lender).trim().slice(0, 60);
      if (body.originalPrincipal !== undefined) emi.originalPrincipal = Math.max(0, Math.round((Number(body.originalPrincipal) || 0) * 100) / 100);
      if (body.outstandingBalance !== undefined) emi.outstandingBalance = Math.max(0, Math.round((Number(body.outstandingBalance) || 0) * 100) / 100);
      if (body.emiAmount !== undefined && Number(body.emiAmount) > 0) emi.emiAmount = Math.round(Number(body.emiAmount) * 100) / 100;
      if (body.interestRate !== undefined) emi.interestRate = Math.max(0, Math.round((Number(body.interestRate) || 0) * 100) / 100);
      if (body.remainingInstalments !== undefined) emi.remainingInstalments = Math.max(0, Math.round(Number(body.remainingInstalments) || 0));
      if (body.dayOfMonth !== undefined) emi.dayOfMonth = Math.max(1, Math.min(31, Math.round(Number(body.dayOfMonth) || 1)));
      if (body.endDate !== undefined) emi.endDate = isValidDate(body.endDate) ? body.endDate : '';
      if (body.paymentMethod !== undefined) emi.paymentMethod = String(body.paymentMethod).slice(0, 40);
      if (body.paidBy === 'me' || body.paidBy === 'family') emi.paidBy = body.paidBy;
      if (body.active !== undefined) emi.active = Boolean(body.active);
      if (body.notes !== undefined) emi.notes = String(body.notes).trim().slice(0, 300);
      writeStore(store);
      return sendJson(res, 200, { item: emi, state: store });
    }

    if (emiMatch && method === 'DELETE') {
      const id = decodeURIComponent(emiMatch[1]);
      const store = readStore();
      const exists = store.emis.some((e) => e.id === id);
      if (!exists) return sendError(res, 404, 'EMI not found');
      store.emis = store.emis.filter((e) => e.id !== id);
      store.transactions.forEach((tx) => {
        if (tx.emiId === id) tx.emiId = null;
      });
      writeStore(store);
      return sendJson(res, 200, { state: store });
    }

    // PUT /api/balances/:month
    const balMatch = pathname.match(/^\/api\/balances\/([^/]+)$/);
    if (balMatch && method === 'PUT') {
      const month = decodeURIComponent(balMatch[1]);
      if (!isValidMonth(month)) return sendError(res, 400, 'Invalid month format (expected YYYY-MM)');
      const body = await readBody(req);
      const store = readStore();
      const num = (v) => Math.max(0, Math.round((Number(v) || 0) * 100) / 100);
      store.balances[month] = {
        openingBank: num(body.openingBank),
        closingBank: num(body.closingBank),
        cash: num(body.cash),
        fixedDeposits: num(body.fixedDeposits),
        investments: num(body.investments),
        gold: num(body.gold),
        otherAssets: num(body.otherAssets),
        emergencyTarget: num(body.emergencyTarget),
        cardStatementBalance: num(body.cardStatementBalance),
        cardRevolvingDebt: num(body.cardRevolvingDebt),
        otherLoans: num(body.otherLoans),
        notes: String(body.notes || '').trim().slice(0, 500),
      };
      writeStore(store);
      return sendJson(res, 200, { balance: store.balances[month], state: store });
    }

    // POST /api/recurring
    if (method === 'POST' && pathname === '/api/recurring') {
      const body = await readBody(req);
      const store = readStore();
      const type = body.type === 'income' ? 'income' : 'expense';
      const amount = Number(body.amount);
      if (!Number.isFinite(amount) || amount <= 0) return sendError(res, 400, 'Amount must be positive');
      const description = String(body.description || '').trim();
      if (!description) return sendError(res, 400, 'Description is required');
      const cat = store.categories.find((c) => c.id === body.categoryId && c.type === type)
        || store.categories.find((c) => c.type === type);
      const item = {
        id: uid('rec'),
        description: description.slice(0, 120),
        type,
        categoryId: cat.id,
        amount: Math.round(amount * 100) / 100,
        paymentMethod: String(body.paymentMethod || 'Auto-Debit').slice(0, 40),
        frequency: ['monthly', 'weekly', 'yearly'].includes(body.frequency) ? body.frequency : 'monthly',
        dayOfMonth: Math.max(1, Math.min(31, Number(body.dayOfMonth) || 1)),
        active: body.active !== false,
        notes: String(body.notes || '').trim().slice(0, 300),
      };
      store.recurring.push(item);
      writeStore(store);
      return sendJson(res, 201, { item, state: store });
    }

    // POST /api/recurring/apply
    if (method === 'POST' && pathname === '/api/recurring/apply') {
      const body = await readBody(req);
      const month = body.month;
      if (!isValidMonth(month)) return sendError(res, 400, 'Invalid month format');
      const store = readStore();
      const filterIds = Array.isArray(body.ids) ? new Set(body.ids) : null;
      const added = [];
      for (const rule of store.recurring) {
        if (!rule.active && !filterIds) continue;
        if (filterIds && !filterIds.has(rule.id)) continue;
        const alreadyLogged = store.transactions.some(
          (tx) => tx.recurringId === rule.id && tx.date.startsWith(month)
        );
        if (alreadyLogged) continue;
        const tx = {
          id: uid('tx'),
          date: safeDate(month, rule.dayOfMonth),
          type: rule.type,
          entryKind: rule.categoryId === 'cat_sip' ? 'investment' : 'standard',
          categoryId: rule.categoryId,
          description: rule.description,
          amount: rule.amount,
          paymentMethod: rule.paymentMethod,
          notes: rule.notes || 'Auto-logged from recurring rule',
          tags: ['recurring'],
          recurringId: rule.id,
          tripId: null,
          emiId: null,
          createdAt: new Date().toISOString(),
        };
        store.transactions.push(tx);
        added.push(tx);
      }
      if (added.length > 0) {
        store.transactions.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
        writeStore(store);
      }
      return sendJson(res, 200, { addedCount: added.length, added, state: store });
    }

    // PUT/DELETE /api/recurring/:id
    const recMatch = pathname.match(/^\/api\/recurring\/([^/]+)$/);
    if (recMatch && method === 'PUT') {
      const id = decodeURIComponent(recMatch[1]);
      const body = await readBody(req);
      const store = readStore();
      const rule = store.recurring.find((r) => r.id === id);
      if (!rule) return sendError(res, 404, 'Recurring item not found');
      if (body.description !== undefined) rule.description = String(body.description).trim().slice(0, 120) || rule.description;
      if (body.type === 'income' || body.type === 'expense') rule.type = body.type;
      if (body.categoryId !== undefined) rule.categoryId = body.categoryId;
      if (body.amount !== undefined && Number(body.amount) > 0) rule.amount = Math.round(Number(body.amount) * 100) / 100;
      if (body.paymentMethod !== undefined) rule.paymentMethod = String(body.paymentMethod).slice(0, 40);
      if (['monthly', 'weekly', 'yearly'].includes(body.frequency)) rule.frequency = body.frequency;
      if (body.dayOfMonth !== undefined) rule.dayOfMonth = Math.max(1, Math.min(31, Number(body.dayOfMonth) || 1));
      if (body.active !== undefined) rule.active = Boolean(body.active);
      if (body.notes !== undefined) rule.notes = String(body.notes).trim().slice(0, 300);
      writeStore(store);
      return sendJson(res, 200, { item: rule, state: store });
    }

    if (recMatch && method === 'DELETE') {
      const id = decodeURIComponent(recMatch[1]);
      const store = readStore();
      const next = store.recurring.filter((r) => r.id !== id);
      if (next.length === store.recurring.length) return sendError(res, 404, 'Recurring item not found');
      store.recurring = next;
      writeStore(store);
      return sendJson(res, 200, { state: store });
    }

    // PUT /api/settings
    if (method === 'PUT' && pathname === '/api/settings') {
      const body = await readBody(req);
      const store = readStore();
      if (body.theme === 'light' || body.theme === 'dark') store.settings.theme = body.theme;
      if (body.monthlySavingsGoal !== undefined) {
        store.settings.monthlySavingsGoal = Math.max(0, Number(body.monthlySavingsGoal) || 0);
      }
      writeStore(store);
      return sendJson(res, 200, { settings: store.settings, state: store });
    }

    // POST /api/data/clear
    if (method === 'POST' && pathname === '/api/data/clear') {
      const body = await readBody(req);
      let next;
      if (body.keepCategoriesAndBudgets) {
        const current = readStore();
        next = buildEmptyData();
        next.categories = current.categories;
        next.budgets = current.budgets;
        next.settings = current.settings;
      } else {
        next = buildEmptyData();
      }
      writeStore(next);
      return sendJson(res, 200, { state: next });
    }

    // POST /api/data/seed
    if (method === 'POST' && pathname === '/api/data/seed') {
      const next = buildSampleData();
      writeStore(next);
      return sendJson(res, 200, { state: next });
    }

    // POST /api/data/restore
    if (method === 'POST' && pathname === '/api/data/restore') {
      const body = await readBody(req);
      if (!body || !Array.isArray(body.categories) || !Array.isArray(body.transactions)) {
        return sendError(res, 400, 'Invalid backup format');
      }
      const next = {
        meta: {
          version: 1,
          isSampleData: Boolean(body.meta?.isSampleData),
          updatedAt: new Date().toISOString(),
        },
        settings: {
          currency: 'INR',
          locale: 'en-IN',
          theme: body.settings?.theme === 'dark' ? 'dark' : 'light',
          monthlySavingsGoal: Math.max(0, Number(body.settings?.monthlySavingsGoal) || 0),
        },
        categories: body.categories,
        budgets: body.budgets && typeof body.budgets === 'object' ? body.budgets : {},
        trips: Array.isArray(body.trips) ? body.trips : [],
        emis: Array.isArray(body.emis) ? body.emis : [],
        balances: body.balances && typeof body.balances === 'object' ? body.balances : {},
        recurring: Array.isArray(body.recurring) ? body.recurring : [],
        transactions: body.transactions,
      };
      writeStore(next);
      return sendJson(res, 200, { state: next });
    }

    return sendError(res, 404, 'API endpoint not found');
  } catch (err) {
    return sendError(res, 400, err.message || 'Bad request');
  }
}

function serveStatic(req, res, urlObj) {
  let reqPath = decodeURIComponent(urlObj.pathname);
  if (reqPath === '/') reqPath = '/index.html';

  const resolved = path.normalize(path.join(PUBLIC_DIR, reqPath));
  if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== PUBLIC_DIR) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.stat(resolved, (err, stats) => {
    if (err || !stats.isFile()) {
      // SPA fallback to index.html for unknown non-asset paths
      if (!path.extname(reqPath)) {
        const indexPath = path.join(PUBLIC_DIR, 'index.html');
        fs.readFile(indexPath, (e2, content) => {
          if (e2) {
            res.writeHead(404);
            return res.end('Not found');
          }
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(content);
        });
        return;
      }
      res.writeHead(404);
      return res.end('Not found');
    }

    const ext = path.extname(resolved).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'no-store',
    });
    fs.createReadStream(resolved).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || `${HOST}:${PORT}`}`);
  if (urlObj.pathname.startsWith('/api/')) {
    handleApi(req, res, urlObj);
  } else {
    serveStatic(req, res, urlObj);
  }
});

ensureDataFile();
server.listen(PORT, HOST, () => {
  console.log(`\n  Ledger (Personal Finance · INR) is running at http://${HOST}:${PORT}\n  Data file: ${DATA_FILE}\n`);
});
