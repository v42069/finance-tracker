'use strict';

(function () {
  const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  const AppState = {
    data: null,
    view: 'overview',
    month: getCurrentMonth(),
    txFilters: {
      search: '',
      type: 'all',
      categoryId: 'all',
      tripId: 'all',
      paymentMethod: 'all',
      range: 'month', // month | all | 3m | custom
      dateFrom: '',
      dateTo: '',
      sortBy: 'date',
      sortDir: 'desc',
    },
    csvImport: {
      headers: [],
      rows: [],
      mapping: { date: -1, description: -1, amount: -1, type: -1, category: -1, paymentMethod: -1, notes: -1 },
    },
    confirmCallback: null,
  };

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function getTodayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function getCurrentMonth() {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
  }

  function shiftMonth(monthStr, delta) {
    const [y, m] = monthStr.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
  }

  function daysInMonth(monthStr) {
    const [y, m] = monthStr.split('-').map(Number);
    return new Date(y, m, 0).getDate();
  }

  function monthLabel(monthStr, long = false) {
    const [y, m] = monthStr.split('-').map(Number);
    return `${long ? MONTHS_LONG[m - 1] : MONTHS_SHORT[m - 1]} ${y}`;
  }

  function formatDateDisplay(dateStr) {
    if (!dateStr) return '';
    const [y, m, d] = dateStr.split('-').map(Number);
    return `${d} ${MONTHS_SHORT[m - 1]} ${y}`;
  }

  function formatTripRange(startDate, endDate) {
    if (!startDate) return '';
    if (!endDate || endDate === startDate) return formatDateDisplay(startDate);
    const [sy, sm, sd] = startDate.split('-').map(Number);
    const [ey, em, ed] = endDate.split('-').map(Number);
    if (sy === ey && sm === em) {
      return `${sd}–${ed} ${MONTHS_SHORT[sm - 1]} ${sy}`;
    }
    if (sy === ey) {
      return `${sd} ${MONTHS_SHORT[sm - 1]} – ${ed} ${MONTHS_SHORT[em - 1]} ${sy}`;
    }
    return `${formatDateDisplay(startDate)} – ${formatDateDisplay(endDate)}`;
  }

  function tripDurationDays(startDate, endDate) {
    const s = new Date(`${startDate}T00:00:00`);
    const e = new Date(`${(endDate || startDate)}T00:00:00`);
    return Math.max(1, Math.round((e - s) / 86400000) + 1);
  }

  function formatINR(val, showDecimals = false) {
    const num = Number(val) || 0;
    const abs = Math.abs(num);
    const formatted = abs.toLocaleString('en-IN', {
      minimumFractionDigits: showDecimals ? 2 : 0,
      maximumFractionDigits: showDecimals ? 2 : (abs % 1 === 0 ? 0 : 2),
    });
    return `${num < 0 ? '-' : ''}₹${formatted}`;
  }

  function formatINRCompact(val) {
    const abs = Math.abs(Number(val) || 0);
    if (abs >= 10000000) return `₹${(abs / 10000000).toFixed(1)}Cr`;
    if (abs >= 100000) return `₹${(abs / 100000).toFixed(1)}L`;
    if (abs >= 1000) return `₹${(abs / 1000).toFixed(abs % 1000 === 0 ? 0 : 1)}k`;
    return `₹${Math.round(abs)}`;
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  async function api(url, options = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  function toast(message, actionLabel = null, onAction = null) {
    const stack = document.getElementById('toastStack');
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = `<span>${esc(message)}</span>`;
    if (actionLabel && onAction) {
      const btn = document.createElement('button');
      btn.textContent = actionLabel;
      btn.addEventListener('click', () => {
        onAction();
        el.remove();
      });
      el.appendChild(btn);
    }
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, actionLabel ? 5500 : 3200);
  }

  function confirmAction(title, message, okLabel, onConfirm) {
    document.getElementById('confirmTitle').textContent = title;
    document.getElementById('confirmMessage').textContent = message;
    const okBtn = document.getElementById('confirmOkBtn');
    okBtn.textContent = okLabel || 'Confirm';
    AppState.confirmCallback = onConfirm;
    openModal('confirmModal');
  }

  function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
  }

  function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
  }

  function getCategory(id) {
    return AppState.data.categories.find((c) => c.id === id) || {
      id: 'unknown', name: 'Other', icon: '📦', color: '#64748B', type: 'expense',
    };
  }

  function getTrip(id) {
    if (!id) return null;
    return (AppState.data.trips || []).find((t) => t.id === id) || null;
  }

  function getTripsForMonth(monthStr) {
    const monthStart = `${monthStr}-01`;
    const monthEnd = `${monthStr}-${pad2(daysInMonth(monthStr))}`;
    return (AppState.data.trips || []).filter((trip) => {
      const overlaps = trip.startDate <= monthEnd && (trip.endDate || trip.startDate) >= monthStart;
      const hasTxInMonth = AppState.data.transactions.some(
        (tx) => tx.tripId === trip.id && tx.date.startsWith(monthStr)
      );
      return overlaps || hasTxInMonth;
    });
  }

  function getTripSummary(trip) {
    const txs = AppState.data.transactions
      .filter((tx) => tx.tripId === trip.id)
      .sort((a, b) => b.date.localeCompare(a.date));
    const totalExpense = txs.filter((t) => t.type === 'expense' && getTxKind(t) === 'standard').reduce((s, t) => s + t.amount, 0);
    const totalRefund = txs.filter((t) => t.type === 'income' && (getTxKind(t) === 'standard' || getTxKind(t) === 'reimbursement')).reduce((s, t) => s + t.amount, 0);
    const netSpent = Math.max(0, totalExpense - totalRefund);
    const byCat = new Map();
    txs.filter((t) => t.type === 'expense' && getTxKind(t) === 'standard').forEach((t) => {
      byCat.set(t.categoryId, (byCat.get(t.categoryId) || 0) + t.amount);
    });
    const catBreakdown = Array.from(byCat.entries())
      .map(([catId, amount]) => ({ cat: getCategory(catId), amount }))
      .sort((a, b) => b.amount - a.amount);
    const days = tripDurationDays(trip.startDate, trip.endDate);
    return { txs, totalExpense, totalRefund, netSpent, catBreakdown, days, perDay: netSpent / days };
  }

  function getMonthBudget(monthStr) {
    const saved = AppState.data.budgets?.[monthStr];
    if (saved) return saved;
    const catBudgets = {};
    let sum = 0;
    AppState.data.categories.filter((c) => c.type === 'expense').forEach((c) => {
      if (c.defaultBudget > 0) {
        catBudgets[c.id] = c.defaultBudget;
        sum += c.defaultBudget;
      }
    });
    return { overall: sum, categories: catBudgets };
  }

  function getMonthTransactions(monthStr) {
    return AppState.data.transactions.filter((tx) => tx.date.startsWith(monthStr));
  }

  function getTxKind(tx) {
    if (tx.entryKind) return tx.entryKind;
    if (tx.categoryId === 'cat_sip' && tx.type === 'expense') return 'investment';
    if (tx.categoryId === 'cat_reimbursement' && tx.type === 'income') return 'reimbursement';
    return 'standard';
  }

  function entryKindBadge(tx) {
    const kind = getTxKind(tx);
    if (kind === 'investment') return '<span class="kind-badge investment">📈 Investment</span>';
    if (kind === 'settlement') return '<span class="kind-badge settlement">🧾 Card Bill Paid</span>';
    if (kind === 'transfer') return '<span class="kind-badge transfer">⇄ Transfer</span>';
    if (kind === 'reimbursement') return '<span class="kind-badge reimbursement">↩️ Reimbursement</span>';
    return '';
  }

  function summarizeTransactions(txs) {
    let income = 0;
    let expense = 0;
    let investments = 0;
    let settlements = 0;
    let transfers = 0;
    let reimbursements = 0;
    let cardPurchases = 0;
    let emiOutflow = 0;
    let familySupport = 0;

    for (const tx of txs) {
      const kind = getTxKind(tx);
      if (kind === 'settlement') {
        settlements += tx.amount;
        continue;
      }
      if (kind === 'transfer') {
        transfers += tx.amount;
        continue;
      }
      if (kind === 'investment') {
        investments += tx.amount;
        continue;
      }
      if (kind === 'reimbursement') {
        reimbursements += tx.amount;
        continue;
      }
      // standard income / consumption expense
      if (tx.type === 'income') {
        income += tx.amount;
      } else {
        expense += tx.amount;
        if (tx.paymentMethod === 'Credit Card') cardPurchases += tx.amount;
        if (tx.categoryId === 'cat_emi' || tx.emiId) emiOutflow += tx.amount;
        if (tx.categoryId === 'cat_family') familySupport += tx.amount;
      }
    }

    const net = income - expense;
    const savingsRate = income > 0 ? (net / income) * 100 : 0;
    return {
      income,
      expense,
      investments,
      settlements,
      transfers,
      reimbursements,
      cardPurchases,
      emiOutflow,
      familySupport,
      net,
      savingsRate,
    };
  }

  function getMonthBalance(monthStr) {
    const b = AppState.data.balances?.[monthStr] || {};
    return {
      openingBank: Number(b.openingBank) || 0,
      closingBank: Number(b.closingBank) || 0,
      cash: Number(b.cash) || 0,
      fixedDeposits: Number(b.fixedDeposits) || 0,
      investments: Number(b.investments) || 0,
      gold: Number(b.gold) || 0,
      otherAssets: Number(b.otherAssets) || 0,
      emergencyTarget: Number(b.emergencyTarget) || 0,
      cardStatementBalance: Number(b.cardStatementBalance) || 0,
      cardRevolvingDebt: Number(b.cardRevolvingDebt) || 0,
      otherLoans: Number(b.otherLoans) || 0,
      notes: b.notes || '',
    };
  }

  function applyTheme(theme) {
    const t = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', t);
    localStorage.setItem('ledger_theme', t);
    document.getElementById('themeIconSun').classList.toggle('hidden', t === 'dark');
    document.getElementById('themeIconMoon').classList.toggle('hidden', t !== 'dark');
  }

  function syncChrome() {
    const titleMap = {
      overview: 'Overview',
      transactions: 'Transactions',
      budgets: 'Budgets',
      trips: 'Trips',
      balances: 'Balances & EMIs',
      recurring: 'Categories & Bills',
      settings: 'Data & Settings',
    };
    document.getElementById('pageTitle').textContent = titleMap[AppState.view] || 'Overview';
    document.getElementById('monthPicker').value = AppState.month;
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === AppState.view);
    });
    document.getElementById('sampleBanner').classList.toggle('hidden', !AppState.data?.meta?.isSampleData);
  }

  function render() {
    if (!AppState.data) return;
    syncChrome();
    const root = document.getElementById('contentRoot');
    switch (AppState.view) {
      case 'overview':
        renderOverview(root);
        break;
      case 'transactions':
        renderTransactions(root);
        break;
      case 'budgets':
        renderBudgets(root);
        break;
      case 'trips':
        renderTrips(root);
        break;
      case 'balances':
        renderBalances(root);
        break;
      case 'recurring':
        renderRecurring(root);
        break;
      case 'settings':
        renderSettings(root);
        break;
    }
  }

  /* ─────────────────────────────
     Shared Trip Card Renderer
     ───────────────────────────── */
  function buildTripCardHtml(trip, highlight = false) {
    const s = getTripSummary(trip);
    const budget = Number(trip.budget) || 0;
    const pct = budget > 0 ? Math.min(100, (s.netSpent / budget) * 100) : 0;
    const statusClass = budget <= 0 ? 'accent' : s.netSpent > budget ? 'over' : s.netSpent >= budget * 0.8 ? 'warn' : 'ok';
    const statusLabel = budget <= 0 ? `${s.txs.length} items` : s.netSpent > budget ? 'Over budget' : s.netSpent >= budget * 0.8 ? 'Near limit' : 'Within budget';

    return `
      <div class="trip-card ${highlight ? 'trip-card-highlight' : ''}">
        <div class="trip-header">
          <div class="trip-title-row">
            <div class="trip-icon">✈️</div>
            <div>
              <div class="trip-name">${esc(trip.name)}</div>
              <div class="trip-meta">
                ${trip.location ? `<span>📍 ${esc(trip.location)}</span>` : ''}
                <span>📅 ${formatTripRange(trip.startDate, trip.endDate)} (${s.days} ${s.days === 1 ? 'day' : 'days'})</span>
                <span class="status-badge ${statusClass === 'accent' ? 'ok' : statusClass}">${statusLabel}</span>
              </div>
            </div>
          </div>
          <div class="row-actions">
            <button class="btn btn-sm btn-primary" data-add-trip-tx="${trip.id}">+ Add Expense</button>
            <button class="btn btn-sm btn-secondary" data-edit-trip="${trip.id}">Edit</button>
            <button class="icon-btn-sm" data-del-trip="${trip.id}" title="Delete trip">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>
            </button>
          </div>
        </div>

        ${trip.notes ? `<div class="small muted">${esc(trip.notes)}</div>` : ''}

        <div class="trip-stats">
          <div class="trip-stat-box">
            <div class="trip-stat-label">Trip Spend</div>
            <div class="trip-stat-val num">${formatINR(s.netSpent)}</div>
            ${s.totalRefund > 0 ? `<div class="small muted">Incl. ${formatINR(s.totalRefund)} refund/split</div>` : ''}
          </div>
          <div class="trip-stat-box">
            <div class="trip-stat-label">${budget > 0 ? 'Budget Remaining' : 'Avg. Per Day'}</div>
            <div class="trip-stat-val num ${budget > 0 && s.netSpent > budget ? 'negative' : ''}">
              ${budget > 0 ? formatINR(budget - s.netSpent) : formatINR(s.perDay)}
            </div>
            <div class="small muted">${budget > 0 ? `of ${formatINR(budget)} budget` : `${s.days} ${s.days === 1 ? 'day' : 'days'} trip`}</div>
          </div>
          <div class="trip-stat-box">
            <div class="trip-stat-label">Per Day Average</div>
            <div class="trip-stat-val num">${formatINR(s.perDay)}</div>
            <div class="small muted">${s.txs.length} logged ${s.txs.length === 1 ? 'entry' : 'entries'}</div>
          </div>
        </div>

        ${budget > 0 ? `
          <div>
            <div class="progress progress-sm">
              <div class="progress-fill ${statusClass}" style="width:${pct.toFixed(1)}%"></div>
            </div>
          </div>
        ` : ''}

        ${s.catBreakdown.length > 0 ? `
          <div class="trip-cats">
            ${s.catBreakdown.map((c) => `
              <span class="trip-cat-pill">
                <span>${c.cat.icon}</span>
                <span>${esc(c.cat.name)}</span>
                <strong class="num">${formatINR(c.amount)}</strong>
              </span>
            `).join('')}
          </div>
        ` : ''}

        ${s.txs.length > 0 ? `
          <div class="trip-tx-list">
            ${s.txs.map((tx) => {
              const cat = getCategory(tx.categoryId);
              return `
                <div class="tx-row-item">
                  <div class="tx-row-left">
                    <div class="cat-avatar" style="background:${cat.color}18;">${cat.icon}</div>
                    <div style="min-width:0;">
                      <div class="tx-desc">${esc(tx.description)}</div>
                      <div class="tx-meta">${formatDateDisplay(tx.date)} · ${esc(cat.name)} · ${esc(tx.paymentMethod)}</div>
                    </div>
                  </div>
                  <div class="tx-row-right">
                    <span class="tx-amount num ${tx.type}">${tx.type === 'income' ? '+' : '-'}${formatINR(tx.amount)}</span>
                    <button class="icon-btn-sm" data-edit-tx="${tx.id}" title="Edit">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>
                    </button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : `
          <div class="small muted">No expenses linked to this trip yet. Click <strong>+ Add Expense</strong> to start logging.</div>
        `}
      </div>
    `;
  }

  function bindTripCardEvents(root) {
    root.querySelectorAll('[data-add-trip-tx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const trip = getTrip(btn.dataset.addTripTx);
        openTransactionModal(null, {
          tripId: trip?.id || '',
          date: trip?.startDate || `${AppState.month}-01`,
          categoryId: 'cat_travel',
        });
      });
    });
    root.querySelectorAll('[data-edit-trip]').forEach((btn) => {
      btn.addEventListener('click', () => openTripModal(getTrip(btn.dataset.editTrip)));
    });
    root.querySelectorAll('[data-del-trip]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const trip = getTrip(btn.dataset.delTrip);
        if (!trip) return;
        confirmAction(
          'Delete Trip',
          `Delete "${trip.name}"? Linked transactions will be kept as regular transactions (just unlinked from this trip).`,
          'Delete Trip',
          async () => {
            const res = await api(`/api/trips/${encodeURIComponent(trip.id)}`, { method: 'DELETE' });
            AppState.data = res.state;
            render();
            toast(`Deleted trip "${trip.name}"`);
          }
        );
      });
    });
    root.querySelectorAll('[data-edit-tx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tx = AppState.data.transactions.find((t) => t.id === btn.dataset.editTx);
        if (tx) openTransactionModal(tx);
      });
    });
  }

  /* ─────────────────────────────
     1. OVERVIEW VIEW
     ───────────────────────────── */
  function renderOverview(root) {
    const m = AppState.month;
    const prevM = shiftMonth(m, -1);
    const curTxs = getMonthTransactions(m);
    const prevTxs = getMonthTransactions(prevM);
    const budget = getMonthBudget(m);
    const monthTrips = getTripsForMonth(m);

    const curSum = summarizeTransactions(curTxs);
    const prevSum = summarizeTransactions(prevTxs);
    const income = curSum.income;
    const expense = curSum.expense;
    const net = curSum.net;
    const savingsRate = curSum.savingsRate;

    const prevIncome = prevSum.income;
    const prevExpense = prevSum.expense;

    const overallBudget = Number(budget.overall) || 0;
    const budgetRemaining = overallBudget - expense;
    const budgetPct = overallBudget > 0 ? Math.min(100, (expense / overallBudget) * 100) : 0;
    const budgetStatus = overallBudget <= 0 ? 'accent' : expense > overallBudget ? 'over' : expense >= overallBudget * 0.8 ? 'warn' : 'ok';

    // Category spending breakdown (consumption only — excludes investments, settlements, transfers)
    const catTotals = new Map();
    curTxs.filter((t) => t.type === 'expense' && getTxKind(t) === 'standard').forEach((t) => {
      catTotals.set(t.categoryId, (catTotals.get(t.categoryId) || 0) + t.amount);
    });
    const donutItems = Array.from(catTotals.entries())
      .map(([categoryId, amount]) => {
        const c = getCategory(categoryId);
        return { categoryId, name: c.name, icon: c.icon, color: c.color, amount };
      })
      .sort((a, b) => b.amount - a.amount);

    // Budget watch list
    const budgetWatch = AppState.data.categories
      .filter((c) => c.type === 'expense')
      .map((c) => {
        const limit = Number(budget.categories?.[c.id]) || 0;
        const spent = catTotals.get(c.id) || 0;
        return { cat: c, limit, spent, ratio: limit > 0 ? spent / limit : 0 };
      })
      .filter((x) => x.limit > 0)
      .sort((a, b) => b.ratio - a.ratio)
      .slice(0, 5);

    // Delta pill helper
    function deltaHtml(curr, prev, goodWhenUp) {
      if (prev <= 0 && curr <= 0) return '<span class="delta neutral">No prior data</span>';
      if (prev <= 0) return '<span class="delta neutral">New this month</span>';
      const diffPct = ((curr - prev) / prev) * 100;
      const isUp = diffPct >= 0;
      const cls = isUp === goodWhenUp ? 'good' : 'bad';
      return `<span class="delta ${cls}">${isUp ? '↑' : '↓'} ${Math.abs(diffPct).toFixed(0)}% vs ${MONTHS_SHORT[Number(prevM.split('-')[1]) - 1]}</span>`;
    }

    // Recent transactions
    const recent = curTxs.slice(0, 6);

    // 6-month trend data (true income vs consumption expenses)
    const cashFlowData = [];
    for (let i = 5; i >= 0; i--) {
      const mm = shiftMonth(m, -i);
      const s = summarizeTransactions(getMonthTransactions(mm));
      cashFlowData.push({
        month: mm,
        label: MONTHS_SHORT[Number(mm.split('-')[1]) - 1],
        fullLabel: monthLabel(mm, true),
        income: s.income,
        expense: s.expense,
      });
    }

    // Daily spending pace series
    const totalDays = daysInMonth(m);
    const todayStr = getTodayStr();
    const isCurrentMonth = m === getCurrentMonth();
    const isFutureMonth = m > getCurrentMonth();
    const lastActiveDay = isFutureMonth ? 0 : isCurrentMonth ? new Date().getDate() : totalDays;
    let running = 0;
    const dailySeries = [];
    for (let day = 1; day <= totalDays; day++) {
      const dStr = `${m}-${pad2(day)}`;
      const daySpend = curTxs
        .filter((t) => t.type === 'expense' && getTxKind(t) === 'standard' && t.date === dStr)
        .reduce((s, t) => s + t.amount, 0);
      running += daySpend;
      dailySeries.push({
        day,
        dateLabel: formatDateDisplay(dStr),
        daySpend,
        cumulative: running,
        isFuture: day > lastActiveDay,
      });
    }

    // Total trip spend in this month (if any)
    const tripTotalThisMonth = monthTrips.reduce((s, tr) => s + getTripSummary(tr).netSpent, 0);

    root.innerHTML = `
      <!-- KPI Row -->
      <section class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">Total Income</span>
            <span class="kpi-icon income">↙</span>
          </div>
          <div class="kpi-value num positive">${formatINR(income)}</div>
          <div class="kpi-meta">${deltaHtml(income, prevIncome, true)}</div>
        </div>

        <div class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">Total Expenses</span>
            <span class="kpi-icon expense">↗</span>
          </div>
          <div class="kpi-value num">${formatINR(expense)}</div>
          <div class="kpi-meta">${deltaHtml(expense, prevExpense, false)}</div>
        </div>

        <div class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">Net Surplus</span>
            <span class="kpi-icon savings">₹</span>
          </div>
          <div class="kpi-value num ${net >= 0 ? 'positive' : 'negative'}">${net >= 0 ? '+' : ''}${formatINR(net)}</div>
          <div class="kpi-meta">
            <span>${income > 0 ? `${savingsRate.toFixed(1)}% savings rate` : 'Add income to track rate'}</span>
            ${curSum.investments > 0 ? `<span class="kind-badge investment" style="margin-left:0;">📈 ${formatINR(curSum.investments)} invested</span>` : ''}
          </div>
        </div>

        <div class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">Monthly Budget Left</span>
            <span class="kpi-icon budget">◎</span>
          </div>
          <div class="kpi-value num ${overallBudget > 0 && budgetRemaining < 0 ? 'negative' : ''}">
            ${overallBudget > 0 ? formatINR(budgetRemaining) : 'Not set'}
          </div>
          <div class="kpi-meta" style="width:100%;">
            ${overallBudget > 0 ? `
              <div class="progress progress-sm"><div class="progress-fill ${budgetStatus}" style="width:${budgetPct.toFixed(1)}%"></div></div>
              <span>${budgetPct.toFixed(0)}% of ${formatINR(overallBudget)} used</span>
            ` : `<button class="btn-text" id="goSetBudgetBtn">Set a monthly budget →</button>`}
          </div>
        </div>
      </section>

      <!-- Non-consumption allocations / exclusions strip (if any exist this month) -->
      ${(curSum.investments > 0 || curSum.settlements > 0 || curSum.transfers > 0 || curSum.reimbursements > 0 || curSum.emiOutflow > 0) ? `
        <section class="card" style="padding:12px 18px;">
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;font-size:12.5px;">
            <div style="display:flex;flex-wrap:wrap;align-items:center;gap:16px;">
              ${curSum.investments > 0 ? `<span>📈 <strong>Investments allocated:</strong> <span class="num">${formatINR(curSum.investments)}</span> <span class="muted">(excl. from expenses)</span></span>` : ''}
              ${curSum.emiOutflow > 0 ? `<span>📅 <strong>EMI outflow:</strong> <span class="num">${formatINR(curSum.emiOutflow)}</span></span>` : ''}
              ${curSum.familySupport > 0 ? `<span>👨‍👩‍👦 <strong>Parents / Family:</strong> <span class="num">${formatINR(curSum.familySupport)}</span></span>` : ''}
              ${curSum.reimbursements > 0 ? `<span>↩️ <strong>Reimbursements:</strong> <span class="num">${formatINR(curSum.reimbursements)}</span> <span class="muted">(excl. from salary)</span></span>` : ''}
              ${curSum.settlements > 0 ? `<span>🧾 <strong>Card bill settled:</strong> <span class="num">${formatINR(curSum.settlements)}</span> <span class="muted">(not double-counted)</span></span>` : ''}
              ${curSum.transfers > 0 ? `<span>⇄ <strong>Own transfers:</strong> <span class="num">${formatINR(curSum.transfers)}</span> <span class="muted">(excl.)</span></span>` : ''}
            </div>
            <button class="btn-text" id="ovViewBalancesBtn">Balances &amp; Month-End Report →</button>
          </div>
        </section>
      ` : ''}

      <!-- Conditional Trips This Month section (only rendered when this month has a trip!) -->
      ${monthTrips.length > 0 ? `
        <section class="card" id="monthlyTripsSection">
          <div class="card-header">
            <div>
              <h2 class="card-title">✈️ Trips in ${monthLabel(m, true)}</h2>
              <div class="card-subtitle">
                ${monthTrips.length} ${monthTrips.length === 1 ? 'trip' : 'trips'} logged · Total trip spend: <strong class="num">${formatINR(tripTotalThisMonth)}</strong>
                ${expense > 0 ? `(${((tripTotalThisMonth / expense) * 100).toFixed(0)}% of this month's expenses)` : ''}
              </div>
            </div>
            <div class="row-actions">
              <button class="btn btn-sm btn-secondary" id="ovAddTripBtn">+ Add Trip</button>
              <button class="btn-text" id="ovViewAllTripsBtn">All trips →</button>
            </div>
          </div>
          <div class="trips-grid">
            ${monthTrips.map((tr) => buildTripCardHtml(tr, true)).join('')}
          </div>
        </section>
      ` : ''}

      <!-- Main Charts Row -->
      <section class="dashboard-grid-main">
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Cash Flow (Last 6 Months)</h2>
              <div class="card-subtitle">Click any month bar to jump to that month</div>
            </div>
            <div class="chart-legend-inline">
              <span><i class="legend-dot" style="background:var(--income)"></i>Income</span>
              <span><i class="legend-dot" style="background:var(--expense)"></i>Expenses</span>
            </div>
          </div>
          <div class="chart-box" id="cashFlowChart"></div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Spending by Category</h2>
              <div class="card-subtitle">${monthLabel(m, true)} breakdown</div>
            </div>
            ${monthTrips.length === 0 ? `<button class="btn-text" id="ovQuickTripBtn">+ Log a trip</button>` : ''}
          </div>
          <div class="donut-layout">
            <div class="donut-wrap" id="donutChart"></div>
            <div class="donut-list" id="donutList">
              ${donutItems.length === 0 ? `<div class="small muted">No expenses recorded for this month yet.</div>` : donutItems.map((it) => `
                <div class="donut-row" data-filter-cat="${it.categoryId}">
                  <div class="donut-row-left">
                    <span class="donut-swatch" style="background:${it.color}"></span>
                    <span class="donut-name">${it.icon} ${esc(it.name)}</span>
                  </div>
                  <div class="donut-row-right">
                    <div class="donut-amt num">${formatINR(it.amount)}</div>
                    <div class="donut-pct num">${expense > 0 ? ((it.amount / expense) * 100).toFixed(1) : '0.0'}%</div>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      </section>

      <!-- Pace & Recent / Budget Watch -->
      <section class="dashboard-grid-bottom">
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Daily Spending Pace</h2>
              <div class="card-subtitle">Cumulative spend vs. ${overallBudget > 0 ? 'linear budget pace' : 'days of month'}</div>
            </div>
            <div class="chart-legend-inline">
              <span><i class="legend-dot" style="background:var(--accent)"></i>Actual</span>
              ${overallBudget > 0 ? `<span><i class="legend-dot" style="background:var(--warning)"></i>Budget pace</span>` : ''}
            </div>
          </div>
          <div class="chart-box" id="paceChart"></div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Budget Watch</h2>
              <div class="card-subtitle">Top categories by budget usage</div>
            </div>
            <button class="btn-text" id="ovManageBudgetsBtn">Edit →</button>
          </div>
          ${budgetWatch.length === 0 ? `
            <div class="empty-state" style="padding:20px;">
              <div class="small muted">No category budgets set for ${monthLabel(m, true)}.</div>
              <button class="btn btn-sm btn-secondary" style="margin-top:10px;" id="ovSetBudgetsBtn">Set Budgets</button>
            </div>
          ` : `
            <div class="budget-list">
              ${budgetWatch.map((item) => {
                const pct = Math.min(100, item.ratio * 100);
                const cls = item.ratio > 1 ? 'over' : item.ratio >= 0.8 ? 'warn' : 'ok';
                return `
                  <div class="budget-item">
                    <div class="budget-item-top">
                      <span class="budget-item-name">${item.cat.icon} ${esc(item.cat.name)}</span>
                      <span class="small num">
                        <strong>${formatINR(item.spent)}</strong> / ${formatINR(item.limit)}
                      </span>
                    </div>
                    <div class="progress progress-sm">
                      <div class="progress-fill ${cls}" style="width:${pct.toFixed(1)}%"></div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>
      </section>

      <!-- Recent Transactions -->
      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Recent Transactions</h2>
            <div class="card-subtitle">${curTxs.length} total entries in ${monthLabel(m, true)}</div>
          </div>
          <button class="btn-text" id="ovViewAllTxBtn">View all →</button>
        </div>
        ${recent.length === 0 ? `
          <div class="empty-state">
            <div class="empty-state-icon">🧾</div>
            <div class="empty-state-title">No transactions in ${monthLabel(m, true)}</div>
            <div class="small">Click <strong>Add Transaction</strong> to log your first income or expense.</div>
          </div>
        ` : `
          <div class="tx-list">
            ${recent.map((tx) => {
              const cat = getCategory(tx.categoryId);
              const trip = getTrip(tx.tripId);
              return `
                <div class="tx-row-item">
                  <div class="tx-row-left">
                    <div class="cat-avatar" style="background:${cat.color}18;">${cat.icon}</div>
                    <div style="min-width:0;">
                      <div class="tx-desc">
                        ${esc(tx.description)}
                        ${entryKindBadge(tx)}
                        ${trip ? `<span class="trip-badge">✈️ ${esc(trip.name)}</span>` : ''}
                      </div>
                      <div class="tx-meta">${formatDateDisplay(tx.date)} · ${esc(cat.name)} · ${esc(tx.paymentMethod)}</div>
                    </div>
                  </div>
                  <div class="tx-row-right">
                    <span class="tx-amount num ${tx.type}">${tx.type === 'income' ? '+' : '-'}${formatINR(tx.amount)}</span>
                    <button class="icon-btn-sm" data-edit-tx="${tx.id}" title="Edit">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>
                    </button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}
      </section>
    `;

    // Render SVG Charts
    LedgerCharts.renderCashFlowChart(
      document.getElementById('cashFlowChart'),
      cashFlowData,
      m,
      formatINRCompact,
      (v) => formatINR(v),
      (clickedMonth) => {
        AppState.month = clickedMonth;
        render();
      }
    );

    LedgerCharts.renderDonutChart(
      document.getElementById('donutChart'),
      donutItems,
      expense,
      (v) => formatINR(v),
      (catId) => {
        AppState.txFilters.categoryId = catId;
        AppState.txFilters.type = 'expense';
        AppState.txFilters.range = 'month';
        navigate('transactions');
      }
    );

    LedgerCharts.renderPaceChart(
      document.getElementById('paceChart'),
      dailySeries,
      overallBudget,
      formatINRCompact,
      (v) => formatINR(v)
    );

    // Events
    document.getElementById('goSetBudgetBtn')?.addEventListener('click', () => navigate('budgets'));
    document.getElementById('ovManageBudgetsBtn')?.addEventListener('click', () => navigate('budgets'));
    document.getElementById('ovSetBudgetsBtn')?.addEventListener('click', () => navigate('budgets'));
    document.getElementById('ovViewAllTxBtn')?.addEventListener('click', () => navigate('transactions'));
    document.getElementById('ovViewAllTripsBtn')?.addEventListener('click', () => navigate('trips'));
    document.getElementById('ovAddTripBtn')?.addEventListener('click', () => openTripModal(null));
    document.getElementById('ovQuickTripBtn')?.addEventListener('click', () => openTripModal(null));
    document.getElementById('ovViewBalancesBtn')?.addEventListener('click', () => navigate('balances'));

    root.querySelectorAll('[data-filter-cat]').forEach((row) => {
      row.addEventListener('click', () => {
        AppState.txFilters.categoryId = row.dataset.filterCat;
        AppState.txFilters.type = 'expense';
        AppState.txFilters.range = 'month';
        navigate('transactions');
      });
    });

    bindTripCardEvents(root);
  }

  /* ─────────────────────────────
     2. TRANSACTIONS VIEW
     ───────────────────────────── */
  function getFilteredTransactions() {
    const f = AppState.txFilters;
    const m = AppState.month;
    const q = f.search.trim().toLowerCase();

    return AppState.data.transactions.filter((tx) => {
      if (f.range === 'month' && !tx.date.startsWith(m)) return false;
      if (f.range === '3m') {
        const minM = shiftMonth(m, -2);
        if (tx.date < `${minM}-01` || tx.date > `${m}-31`) return false;
      }
      if (f.range === 'custom') {
        if (f.dateFrom && tx.date < f.dateFrom) return false;
        if (f.dateTo && tx.date > f.dateTo) return false;
      }
      if (f.type !== 'all' && tx.type !== f.type) return false;
      if (f.categoryId !== 'all' && tx.categoryId !== f.categoryId) return false;
      if (f.tripId === '__any__' && !tx.tripId) return false;
      if (f.tripId !== 'all' && f.tripId !== '__any__' && tx.tripId !== f.tripId) return false;
      if (f.paymentMethod !== 'all' && tx.paymentMethod !== f.paymentMethod) return false;
      if (q) {
        const cat = getCategory(tx.categoryId);
        const trip = getTrip(tx.tripId);
        const hay = `${tx.description} ${tx.notes || ''} ${cat.name} ${tx.paymentMethod} ${trip?.name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => {
      const dir = f.sortDir === 'asc' ? 1 : -1;
      if (f.sortBy === 'amount') return (a.amount - b.amount) * dir;
      if (f.sortBy === 'category') return getCategory(a.categoryId).name.localeCompare(getCategory(b.categoryId).name) * dir;
      return (a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt)) * dir;
    });
  }

  function renderTransactions(root) {
    const f = AppState.txFilters;
    const filtered = getFilteredTransactions();
    const sum = summarizeTransactions(filtered);
    const totalIn = sum.income;
    const totalOut = sum.expense;
    const net = sum.net;

    const catOptions = AppState.data.categories
      .map((c) => `<option value="${c.id}" ${f.categoryId === c.id ? 'selected' : ''}>${c.icon} ${esc(c.name)} (${c.type})</option>`)
      .join('');
    const tripOptions = (AppState.data.trips || [])
      .map((t) => `<option value="${t.id}" ${f.tripId === t.id ? 'selected' : ''}>✈️ ${esc(t.name)}</option>`)
      .join('');
    const methods = ['UPI', 'Credit Card', 'Debit Card', 'Net Banking', 'Cash', 'Wallet', 'Auto-Debit'];

    const sortArrow = (col) => f.sortBy === col ? (f.sortDir === 'asc' ? ' ↑' : ' ↓') : '';

    root.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">All Transactions</h2>
            <div class="card-subtitle">Showing ${filtered.length} ${filtered.length === 1 ? 'record' : 'records'}</div>
          </div>
          <div class="row-actions">
            <button class="btn btn-sm btn-secondary" id="openCsvImportBtn">Import CSV</button>
            <a class="btn btn-sm btn-secondary" href="/api/export/csv" style="text-decoration:none;">Export CSV</a>
          </div>
        </div>

        <div class="toolbar">
          <div class="search-box">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            <input type="text" id="txSearchInput" placeholder="Search description, category, trip, notes..." value="${esc(f.search)}" />
          </div>
          <select class="filter-select" id="txRangeFilter">
            <option value="month" ${f.range === 'month' ? 'selected' : ''}>${monthLabel(AppState.month, false)}</option>
            <option value="3m" ${f.range === '3m' ? 'selected' : ''}>Last 3 Months</option>
            <option value="all" ${f.range === 'all' ? 'selected' : ''}>All Time</option>
            <option value="custom" ${f.range === 'custom' ? 'selected' : ''}>Custom Dates</option>
          </select>
          <select class="filter-select" id="txTypeFilter">
            <option value="all" ${f.type === 'all' ? 'selected' : ''}>All Types</option>
            <option value="expense" ${f.type === 'expense' ? 'selected' : ''}>Expenses</option>
            <option value="income" ${f.type === 'income' ? 'selected' : ''}>Income</option>
          </select>
          <select class="filter-select" id="txCatFilter">
            <option value="all" ${f.categoryId === 'all' ? 'selected' : ''}>All Categories</option>
            ${catOptions}
          </select>
          <select class="filter-select" id="txTripFilter">
            <option value="all" ${f.tripId === 'all' ? 'selected' : ''}>All (incl. trips)</option>
            <option value="__any__" ${f.tripId === '__any__' ? 'selected' : ''}>✈️ Only Trip Entries</option>
            ${tripOptions}
          </select>
          <select class="filter-select" id="txMethodFilter">
            <option value="all" ${f.paymentMethod === 'all' ? 'selected' : ''}>All Methods</option>
            ${methods.map((m) => `<option value="${m}" ${f.paymentMethod === m ? 'selected' : ''}>${m}</option>`).join('')}
          </select>
          <button class="btn-text" id="resetTxFiltersBtn">Reset</button>
        </div>

        ${f.range === 'custom' ? `
          <div class="toolbar" style="margin-top:-6px;">
            <label class="small muted">From <input type="date" class="filter-select" id="txDateFrom" value="${esc(f.dateFrom)}" /></label>
            <label class="small muted">To <input type="date" class="filter-select" id="txDateTo" value="${esc(f.dateTo)}" /></label>
          </div>
        ` : ''}

        <div class="summary-strip">
          <div class="strip-box">
            <div class="strip-label">Filtered Income <span class="muted">(excl. transfers)</span></div>
            <div class="strip-value num" style="color:var(--income)">+${formatINR(totalIn)}</div>
          </div>
          <div class="strip-box">
            <div class="strip-label">Filtered Consumption Spend</div>
            <div class="strip-value num" style="color:var(--expense)">-${formatINR(totalOut)}</div>
            ${sum.investments > 0 || sum.settlements > 0 || sum.transfers > 0 ? `<div class="small muted">${sum.investments > 0 ? `📈 ${formatINR(sum.investments)} inv` : ''}${sum.settlements > 0 ? ` · 🧾 ${formatINR(sum.settlements)} settled` : ''}${sum.transfers > 0 ? ` · ⇄ ${formatINR(sum.transfers)} xfer` : ''}</div>` : ''}
          </div>
          <div class="strip-box">
            <div class="strip-label">Net Surplus</div>
            <div class="strip-value num" style="color:${net >= 0 ? 'var(--income)' : 'var(--expense)'}">${net >= 0 ? '+' : ''}${formatINR(net)}</div>
          </div>
        </div>

        ${filtered.length === 0 ? `
          <div class="empty-state">
            <div class="empty-state-icon">🔍</div>
            <div class="empty-state-title">No matching transactions</div>
            <div class="small">Try adjusting your filters or add a new transaction.</div>
          </div>
        ` : `
          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th class="sortable" data-sort="date">Date${sortArrow('date')}</th>
                  <th>Description</th>
                  <th class="sortable" data-sort="category">Category${sortArrow('category')}</th>
                  <th>Method</th>
                  <th class="right sortable" data-sort="amount">Amount${sortArrow('amount')}</th>
                  <th class="right">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${filtered.map((tx) => {
                  const cat = getCategory(tx.categoryId);
                  const trip = getTrip(tx.tripId);
                  return `
                    <tr>
                      <td class="num" style="white-space:nowrap;">${formatDateDisplay(tx.date)}</td>
                      <td>
                        <div style="font-weight:600;">
                          ${esc(tx.description)}
                          ${entryKindBadge(tx)}
                          ${trip ? `<span class="trip-badge">✈️ ${esc(trip.name)}</span>` : ''}
                        </div>
                        ${tx.notes ? `<div class="small muted">${esc(tx.notes)}</div>` : ''}
                      </td>
                      <td><span class="cat-chip">${cat.icon} ${esc(cat.name)}</span></td>
                      <td><span class="method-pill">${esc(tx.paymentMethod)}</span></td>
                      <td class="right num" style="font-weight:700;color:${tx.type === 'income' ? 'var(--income)' : 'var(--text)'};">
                        ${tx.type === 'income' ? '+' : '-'}${formatINR(tx.amount)}
                      </td>
                      <td class="right">
                        <div class="row-actions">
                          <button class="icon-btn-sm" data-edit-tx="${tx.id}" title="Edit">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>
                          </button>
                          <button class="icon-btn-sm" data-del-tx="${tx.id}" title="Delete">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>
                          </button>
                        </div>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>
    `;

    // Bind filter listeners
    const searchEl = document.getElementById('txSearchInput');
    let debounceTimer;
    searchEl.addEventListener('input', (e) => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        AppState.txFilters.search = e.target.value;
        const caret = e.target.selectionStart;
        renderTransactions(root);
        const nextInput = document.getElementById('txSearchInput');
        if (nextInput) {
          nextInput.focus();
          nextInput.setSelectionRange(caret, caret);
        }
      }, 160);
    });

    document.getElementById('txRangeFilter').addEventListener('change', (e) => {
      AppState.txFilters.range = e.target.value;
      renderTransactions(root);
    });
    document.getElementById('txTypeFilter').addEventListener('change', (e) => {
      AppState.txFilters.type = e.target.value;
      renderTransactions(root);
    });
    document.getElementById('txCatFilter').addEventListener('change', (e) => {
      AppState.txFilters.categoryId = e.target.value;
      renderTransactions(root);
    });
    document.getElementById('txTripFilter').addEventListener('change', (e) => {
      AppState.txFilters.tripId = e.target.value;
      renderTransactions(root);
    });
    document.getElementById('txMethodFilter').addEventListener('change', (e) => {
      AppState.txFilters.paymentMethod = e.target.value;
      renderTransactions(root);
    });
    document.getElementById('txDateFrom')?.addEventListener('change', (e) => {
      AppState.txFilters.dateFrom = e.target.value;
      renderTransactions(root);
    });
    document.getElementById('txDateTo')?.addEventListener('change', (e) => {
      AppState.txFilters.dateTo = e.target.value;
      renderTransactions(root);
    });
    document.getElementById('resetTxFiltersBtn').addEventListener('click', () => {
      AppState.txFilters = {
        search: '', type: 'all', categoryId: 'all', tripId: 'all',
        paymentMethod: 'all', range: 'month', dateFrom: '', dateTo: '',
        sortBy: 'date', sortDir: 'desc',
      };
      renderTransactions(root);
    });
    document.getElementById('openCsvImportBtn').addEventListener('click', () => {
      document.getElementById('csvMappingArea').classList.add('hidden');
      document.getElementById('csvImportConfirmBtn').disabled = true;
      document.getElementById('csvFileInput').value = '';
      openModal('csvModal');
    });

    root.querySelectorAll('th.sortable').forEach((th) => {
      th.addEventListener('click', () => {
        const col = th.dataset.sort;
        if (AppState.txFilters.sortBy === col) {
          AppState.txFilters.sortDir = AppState.txFilters.sortDir === 'asc' ? 'desc' : 'asc';
        } else {
          AppState.txFilters.sortBy = col;
          AppState.txFilters.sortDir = col === 'amount' ? 'desc' : 'asc';
        }
        renderTransactions(root);
      });
    });

    root.querySelectorAll('[data-edit-tx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tx = AppState.data.transactions.find((t) => t.id === btn.dataset.editTx);
        if (tx) openTransactionModal(tx);
      });
    });

    root.querySelectorAll('[data-del-tx]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.delTx;
        try {
          const res = await api(`/api/transactions/${encodeURIComponent(id)}`, { method: 'DELETE' });
          const removed = res.removed;
          AppState.data = res.state;
          render();
          toast(`Deleted "${removed.description}"`, 'Undo', async () => {
            const restored = await api('/api/transactions', {
              method: 'POST',
              body: JSON.stringify(removed),
            });
            AppState.data = restored.state;
            render();
            toast('Transaction restored');
          });
        } catch (err) {
          toast(err.message);
        }
      });
    });
  }

  /* ─────────────────────────────
     3. BUDGETS VIEW
     ───────────────────────────── */
  function renderBudgets(root) {
    const m = AppState.month;
    const prevM = shiftMonth(m, -1);
    const budget = getMonthBudget(m);
    const curTxs = getMonthTransactions(m).filter((t) => t.type === 'expense' && getTxKind(t) === 'standard');
    const totalSpent = curTxs.reduce((s, t) => s + t.amount, 0);
    const catSpent = new Map();
    curTxs.forEach((t) => catSpent.set(t.categoryId, (catSpent.get(t.categoryId) || 0) + t.amount));

    const expenseCats = AppState.data.categories.filter((c) => c.type === 'expense');
    const overall = Number(budget.overall) || 0;
    const remaining = overall - totalSpent;
    const totalDays = daysInMonth(m);
    const isCur = m === getCurrentMonth();
    const daysLeft = isCur ? Math.max(1, totalDays - new Date().getDate() + 1) : totalDays;
    const dailyAllowance = remaining > 0 ? remaining / daysLeft : 0;
    const overallPct = overall > 0 ? Math.min(100, (totalSpent / overall) * 100) : 0;
    const overallCls = overall <= 0 ? 'accent' : totalSpent > overall ? 'over' : totalSpent >= overall * 0.8 ? 'warn' : 'ok';

    root.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Monthly Budget — ${monthLabel(m, true)}</h2>
            <div class="card-subtitle">Set your overall cap and per-category targets in INR</div>
          </div>
          <div class="row-actions">
            <button class="btn btn-sm btn-secondary" id="copyPrevBudgetBtn">Copy from ${MONTHS_SHORT[Number(prevM.split('-')[1]) - 1]}</button>
            <button class="btn btn-sm btn-secondary" id="autoSumBudgetBtn">Sum Categories</button>
            <button class="btn btn-sm btn-primary" id="saveBudgetBtn">Save Budget</button>
          </div>
        </div>

        <div class="summary-strip">
          <div class="strip-box">
            <div class="strip-label">Overall Monthly Cap</div>
            <div style="display:flex;align-items:center;gap:8px;margin-top:4px;">
              <div class="budget-input-wrap">
                <span>₹</span>
                <input type="number" id="overallBudgetInput" min="0" step="500" value="${overall}" />
              </div>
            </div>
          </div>
          <div class="strip-box">
            <div class="strip-label">Spent vs Cap</div>
            <div class="strip-value num">${formatINR(totalSpent)} <span class="small muted">/ ${formatINR(overall)}</span></div>
            <div class="progress progress-sm" style="margin-top:8px;">
              <div class="progress-fill ${overallCls}" style="width:${overallPct.toFixed(1)}%"></div>
            </div>
          </div>
          <div class="strip-box">
            <div class="strip-label">${isCur ? `Daily Allowance (${daysLeft}d left)` : 'Remaining'}</div>
            <div class="strip-value num" style="color:${remaining < 0 ? 'var(--expense)' : 'var(--income)'}">
              ${isCur ? (remaining > 0 ? `${formatINR(dailyAllowance)}/day` : `Over by ${formatINR(Math.abs(remaining))}`) : formatINR(remaining)}
            </div>
            <div class="small muted">${remaining >= 0 ? `${formatINR(remaining)} remaining` : `Exceeded budget`}</div>
          </div>
        </div>

        <div class="budget-grid-edit">
          ${expenseCats.map((c) => {
            const limit = Number(budget.categories?.[c.id]) || 0;
            const spent = catSpent.get(c.id) || 0;
            const ratio = limit > 0 ? spent / limit : 0;
            const pct = Math.min(100, ratio * 100);
            const cls = limit <= 0 ? 'accent' : ratio > 1 ? 'over' : ratio >= 0.8 ? 'warn' : 'ok';
            const badgeText = limit <= 0 ? 'No limit' : ratio > 1 ? 'Over budget' : ratio >= 0.8 ? 'Near limit' : 'On track';
            const badgeCls = limit <= 0 ? '' : cls;

            return `
              <div class="budget-cat-card">
                <div class="budget-cat-head">
                  <div style="display:flex;align-items:center;gap:8px;min-width:0;">
                    <span style="font-size:18px;">${c.icon}</span>
                    <div>
                      <div style="font-weight:700;font-size:13.5px;">${esc(c.name)}</div>
                      <div class="small muted num">Spent ${formatINR(spent)}</div>
                    </div>
                  </div>
                  <div class="budget-input-wrap">
                    <span>₹</span>
                    <input type="number" min="0" step="100" data-cat-budget="${c.id}" value="${limit}" />
                  </div>
                </div>
                <div class="progress progress-sm">
                  <div class="progress-fill ${cls}" style="width:${limit > 0 ? pct.toFixed(1) : 0}%"></div>
                </div>
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <span class="status-badge ${badgeCls}">${badgeText}</span>
                  <span class="small muted num">${limit > 0 ? (spent <= limit ? `${formatINR(limit - spent)} left` : `${formatINR(spent - limit)} over`) : 'Set target'}</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;

    document.getElementById('autoSumBudgetBtn').addEventListener('click', () => {
      let sum = 0;
      root.querySelectorAll('[data-cat-budget]').forEach((inp) => {
        sum += Math.max(0, Number(inp.value) || 0);
      });
      document.getElementById('overallBudgetInput').value = sum;
      toast(`Set overall budget to ${formatINR(sum)}`);
    });

    document.getElementById('copyPrevBudgetBtn').addEventListener('click', async () => {
      try {
        const res = await api(`/api/budgets/${m}/copy-from/${prevM}`, { method: 'POST' });
        AppState.data = res.state;
        render();
        toast(`Copied budget from ${monthLabel(prevM, true)}`);
      } catch (err) {
        toast(err.message);
      }
    });

    document.getElementById('saveBudgetBtn').addEventListener('click', async () => {
      const overallVal = Math.max(0, Number(document.getElementById('overallBudgetInput').value) || 0);
      const categories = {};
      root.querySelectorAll('[data-cat-budget]').forEach((inp) => {
        categories[inp.dataset.catBudget] = Math.max(0, Number(inp.value) || 0);
      });
      try {
        const res = await api(`/api/budgets/${m}`, {
          method: 'PUT',
          body: JSON.stringify({ overall: overallVal, categories }),
        });
        AppState.data = res.state;
        render();
        toast(`Saved budget for ${monthLabel(m, true)}`);
      } catch (err) {
        toast(err.message);
      }
    });
  }

  /* ─────────────────────────────
     4. TRIPS VIEW
     ───────────────────────────── */
  function renderTrips(root) {
    const m = AppState.month;
    const allTrips = (AppState.data.trips || []).slice().sort((a, b) => b.startDate.localeCompare(a.startDate));
    const monthTrips = getTripsForMonth(m);
    const otherTrips = allTrips.filter((t) => !monthTrips.some((mt) => mt.id === t.id));
    const totalTripSpendAll = allTrips.reduce((s, t) => s + getTripSummary(t).netSpent, 0);

    root.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Trips &amp; Getaways</h2>
            <div class="card-subtitle">
              Track weekend trips and holidays separately — trips automatically appear on Overview for the month they happen.
            </div>
          </div>
          <button class="btn btn-primary" id="newTripBtn">+ New Trip</button>
        </div>

        <div class="summary-strip">
          <div class="strip-box">
            <div class="strip-label">Total Trips Logged</div>
            <div class="strip-value num">${allTrips.length}</div>
          </div>
          <div class="strip-box">
            <div class="strip-label">Trips in ${monthLabel(m, false)}</div>
            <div class="strip-value num">${monthTrips.length}</div>
          </div>
          <div class="strip-box">
            <div class="strip-label">Total Spent Across Trips</div>
            <div class="strip-value num">${formatINR(totalTripSpendAll)}</div>
          </div>
        </div>

        ${monthTrips.length > 0 ? `
          <div style="margin-bottom:20px;">
            <h3 style="margin:0 0 12px;font-size:13.5px;color:var(--text-secondary);">In ${monthLabel(m, true)}</h3>
            <div class="trips-grid">
              ${monthTrips.map((tr) => buildTripCardHtml(tr, true)).join('')}
            </div>
          </div>
        ` : `
          <div class="trip-card" style="margin-bottom:20px;text-align:center;padding:24px;">
            <div class="small muted">No trip logged for <strong>${monthLabel(m, true)}</strong>. Going somewhere? Click <strong>+ New Trip</strong> to track it!</div>
          </div>
        `}

        ${otherTrips.length > 0 ? `
          <div>
            <h3 style="margin:0 0 12px;font-size:13.5px;color:var(--text-secondary);">Other Months</h3>
            <div class="trips-grid">
              ${otherTrips.map((tr) => buildTripCardHtml(tr, false)).join('')}
            </div>
          </div>
        ` : allTrips.length === 0 ? `
          <div class="empty-state">
            <div class="empty-state-icon">✈️</div>
            <div class="empty-state-title">No trips yet</div>
            <div class="small">Create a trip like "Coorg Weekend Trip" and link transport, stay, and food expenses to it.</div>
          </div>
        ` : ''}
      </div>
    `;

    document.getElementById('newTripBtn').addEventListener('click', () => openTripModal(null));
    bindTripCardEvents(root);
  }

  /* ─────────────────────────────
     5. BALANCES, EMIs & MONTH-END REPORT
     ───────────────────────────── */
  function renderBalances(root) {
    const m = AppState.month;
    const bal = getMonthBalance(m);
    const curTxs = getMonthTransactions(m);
    const sum = summarizeTransactions(curTxs);
    const monthTrips = getTripsForMonth(m);
    const tripTotal = monthTrips.reduce((s, t) => s + getTripSummary(t).netSpent, 0);

    const emis = (AppState.data.emis || []).slice().sort((a, b) => Number(b.active) - Number(a.active) || a.dayOfMonth - b.dayOfMonth);
    const activeEmis = emis.filter((e) => e.active);
    const myActiveMonthlyEmi = activeEmis.filter((e) => e.paidBy !== 'family').reduce((s, e) => s + e.emiAmount, 0);
    const totalEmiLiability = activeEmis.reduce((s, e) => s + (e.outstandingBalance || e.emiAmount * e.remainingInstalments), 0);

    const liquidAssets = bal.closingBank + bal.cash + bal.fixedDeposits;
    const totalAssets = liquidAssets + bal.investments + bal.gold + bal.otherAssets;
    const totalLiabilities = totalEmiLiability + bal.cardRevolvingDebt + bal.otherLoans;
    const netWorth = totalAssets - totalLiabilities;
    const efPct = bal.emergencyTarget > 0 ? Math.min(100, (liquidAssets / bal.emergencyTarget) * 100) : 0;

    root.innerHTML = `
      <!-- Net Worth & Liquidity KPIs -->
      <section class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">Total Assets</span>
            <span class="kpi-icon income">◆</span>
          </div>
          <div class="kpi-value num positive">${formatINR(totalAssets)}</div>
          <div class="kpi-meta">Liquid: ${formatINR(liquidAssets)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">Total Liabilities</span>
            <span class="kpi-icon expense">◈</span>
          </div>
          <div class="kpi-value num ${totalLiabilities > 0 ? 'negative' : ''}">${formatINR(totalLiabilities)}</div>
          <div class="kpi-meta">EMIs: ${formatINR(totalEmiLiability)} · Card rev: ${formatINR(bal.cardRevolvingDebt)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">Net Worth (${MONTHS_SHORT[Number(m.split('-')[1]) - 1]})</span>
            <span class="kpi-icon savings">₹</span>
          </div>
          <div class="kpi-value num ${netWorth >= 0 ? 'positive' : 'negative'}">${formatINR(netWorth)}</div>
          <div class="kpi-meta">Assets − Liabilities</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">Monthly EMI Outflow</span>
            <span class="kpi-icon budget">📅</span>
          </div>
          <div class="kpi-value num">${formatINR(myActiveMonthlyEmi)}</div>
          <div class="kpi-meta">${activeEmis.length} active ${activeEmis.length === 1 ? 'EMI' : 'EMIs'}</div>
        </div>
      </section>

      <!-- Active EMIs & Loans -->
      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Active EMIs &amp; Loans</h2>
            <div class="card-subtitle">Track remaining instalments, payoff dates, and log monthly payments cleanly (never double-counted with purchase price)</div>
          </div>
          <button class="btn btn-sm btn-primary" id="addEmiBtn">+ Add EMI / Loan</button>
        </div>
        ${emis.length === 0 ? `
          <div class="empty-state" style="padding:22px;">
            <div class="small muted">No EMIs or loans tracked yet. Add any active EMI (e.g. AC, washing machine, loan) to track remaining instalments &amp; end dates.</div>
          </div>
        ` : `
          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Loan / Item</th>
                  <th>Paid By</th>
                  <th class="right">Monthly EMI</th>
                  <th class="right">Remaining</th>
                  <th class="right">Outstanding</th>
                  <th>Status (${MONTHS_SHORT[Number(m.split('-')[1]) - 1]})</th>
                  <th class="right">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${emis.map((e) => {
                  const logged = AppState.data.transactions.some((tx) => tx.emiId === e.id && tx.date.startsWith(m));
                  const estOut = e.outstandingBalance || e.emiAmount * e.remainingInstalments;
                  return `
                    <tr>
                      <td>
                        <div style="font-weight:600;">${esc(e.name)}</div>
                        <div class="small muted">
                          ${e.lender ? `${esc(e.lender)} · ` : ''}Day ${e.dayOfMonth}
                          ${e.endDate ? ` · Ends ${formatDateDisplay(e.endDate)}` : ''}
                          ${e.interestRate > 0 ? ` · ${e.interestRate}%` : ''}
                        </div>
                      </td>
                      <td><span class="method-pill">${e.paidBy === 'family' ? 'Family' : 'Me'}</span></td>
                      <td class="right num" style="font-weight:700;">${formatINR(e.emiAmount)}</td>
                      <td class="right num">${e.remainingInstalments} left</td>
                      <td class="right num">${formatINR(estOut)}</td>
                      <td>
                        ${!e.active
                          ? `<span class="status-badge ok">Closed</span>`
                          : logged
                            ? `<span class="status-badge ok">Logged</span>`
                            : `<button class="btn btn-sm btn-secondary" data-log-emi="${e.id}">Log EMI</button>`}
                      </td>
                      <td class="right">
                        <div class="row-actions">
                          <button class="icon-btn-sm" data-edit-emi="${e.id}" title="Edit">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>
                          </button>
                          <button class="icon-btn-sm" data-del-emi="${e.id}" title="Delete">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/></svg>
                          </button>
                        </div>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        `}
      </section>

      <!-- Monthly Balances & Snapshot Form -->
      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Monthly Balances — ${monthLabel(m, true)}</h2>
            <div class="card-subtitle">Totals only (never enter account/card numbers). Paid-in-full card statements are tracked separately from revolving debt.</div>
          </div>
          <button class="btn btn-sm btn-primary" id="saveBalanceBtn">Save Snapshot</button>
        </div>

        <form id="balanceForm">
          <div class="balance-grid">
            <label class="field"><span>Opening Bank Balance (₹)</span><input type="number" id="balOpeningBank" min="0" step="1" value="${bal.openingBank}" /></label>
            <label class="field"><span>Closing Bank Balance (₹)</span><input type="number" id="balClosingBank" min="0" step="1" value="${bal.closingBank}" /></label>
            <label class="field"><span>Cash on Hand (₹)</span><input type="number" id="balCash" min="0" step="1" value="${bal.cash}" /></label>
            <label class="field"><span>Fixed Deposits / Liquid Funds (₹)</span><input type="number" id="balFDs" min="0" step="1" value="${bal.fixedDeposits}" /></label>
            <label class="field"><span>Mutual Funds / Stocks / ETFs (₹)</span><input type="number" id="balInvestments" min="0" step="1" value="${bal.investments}" /></label>
            <label class="field"><span>Gold (current estimate, ₹)</span><input type="number" id="balGold" min="0" step="1" value="${bal.gold}" /></label>
            <label class="field"><span>Other Assets (₹)</span><input type="number" id="balOtherAssets" min="0" step="1" value="${bal.otherAssets}" /></label>
            <label class="field"><span>Emergency Fund Target (₹)</span><input type="number" id="balEmergencyTarget" min="0" step="1000" value="${bal.emergencyTarget}" /></label>
            <label class="field"><span>Card Statement (paid in full, info)</span><input type="number" id="balCardStmt" min="0" step="1" value="${bal.cardStatementBalance}" /></label>
            <label class="field"><span>Card Revolving Debt (unpaid, ₹)</span><input type="number" id="balCardRev" min="0" step="1" value="${bal.cardRevolvingDebt}" /></label>
            <label class="field"><span>Other Loans / Family Debt (₹)</span><input type="number" id="balOtherLoans" min="0" step="1" value="${bal.otherLoans}" /></label>
            <label class="field"><span>Notes</span><input type="text" id="balNotes" maxlength="500" placeholder="Optional snapshot note" value="${esc(bal.notes)}" /></label>
          </div>
        </form>

        ${bal.emergencyTarget > 0 ? `
          <div style="margin-top:16px;">
            <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:6px;">
              <span><strong>Emergency Fund Progress</strong> (liquid bank + cash + FDs)</span>
              <span class="num">${formatINR(liquidAssets)} / ${formatINR(bal.emergencyTarget)} (${efPct.toFixed(0)}%)</span>
            </div>
            <div class="progress progress-sm">
              <div class="progress-fill ${efPct >= 100 ? 'ok' : efPct >= 50 ? 'warn' : 'over'}" style="width:${efPct.toFixed(1)}%"></div>
            </div>
          </div>
        ` : ''}
      </section>

      <!-- Month-End Summary Report -->
      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Month-End Summary — ${monthLabel(m, true)}</h2>
            <div class="card-subtitle">Savings rate = (True Income − Consumption Expenses) ÷ True Income × 100</div>
          </div>
        </div>
        <div class="report-grid">
          <div>
            <div class="report-row"><span>1. True Income Received</span><strong class="num" style="color:var(--income)">+${formatINR(sum.income)}</strong></div>
            <div class="report-row"><span>2. Consumption Expenses</span><strong class="num">-${formatINR(sum.expense)}</strong></div>
            <div class="report-row"><span>3. Family / Parents Support</span><span class="num">${formatINR(sum.familySupport)}</span></div>
            <div class="report-row"><span>4. EMI Outflow (logged this month)</span><span class="num">${formatINR(sum.emiOutflow)}</span></div>
            <div class="report-row"><span>5. Credit Card Purchases</span><span class="num">${formatINR(sum.cardPurchases)}</span></div>
            <div class="report-row"><span>6. Card Bill Paid <span class="muted">(excl. settlement)</span></span><span class="num muted">${formatINR(sum.settlements)}</span></div>
            <div class="report-row total"><span>Net Cash Surplus / Deficit</span><span class="num" style="color:${sum.net >= 0 ? 'var(--income)' : 'var(--expense)'}">${sum.net >= 0 ? '+' : ''}${formatINR(sum.net)}</span></div>
          </div>
          <div>
            <div class="report-row"><span>7. Investments Allocated <span class="muted">(excl.)</span></span><span class="num">${formatINR(sum.investments)}</span></div>
            <div class="report-row"><span>8. Reimbursements Received <span class="muted">(excl.)</span></span><span class="num">${formatINR(sum.reimbursements)}</span></div>
            <div class="report-row"><span>9. Own-Account Transfers <span class="muted">(excl.)</span></span><span class="num muted">${formatINR(sum.transfers)}</span></div>
            <div class="report-row"><span>10. Trip Spend (net of splits)</span><span class="num">${formatINR(tripTotal)}</span></div>
            <div class="report-row"><span>11. Closing Bank + Cash</span><span class="num">${formatINR(bal.closingBank + bal.cash)}</span></div>
            <div class="report-row"><span>12. Total Outstanding Liabilities</span><span class="num">${formatINR(totalLiabilities)}</span></div>
            <div class="report-row total"><span>Savings Rate</span><span class="num">${sum.income > 0 ? `${sum.savingsRate.toFixed(1)}%` : '—'}</span></div>
          </div>
        </div>
      </section>
    `;

    document.getElementById('addEmiBtn').addEventListener('click', () => openEmiModal(null));
    root.querySelectorAll('[data-edit-emi]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const emi = (AppState.data.emis || []).find((x) => x.id === btn.dataset.editEmi);
        if (emi) openEmiModal(emi);
      });
    });
    root.querySelectorAll('[data-del-emi]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const emi = (AppState.data.emis || []).find((x) => x.id === btn.dataset.delEmi);
        if (!emi) return;
        confirmAction(
          'Delete EMI / Loan',
          `Remove "${emi.name}" from your active EMIs? Any previously logged EMI transactions remain in your ledger.`,
          'Delete',
          async () => {
            const res = await api(`/api/emis/${encodeURIComponent(emi.id)}`, { method: 'DELETE' });
            AppState.data = res.state;
            render();
            toast(`Deleted EMI "${emi.name}"`);
          }
        );
      });
    });
    root.querySelectorAll('[data-log-emi]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const res = await api(`/api/emis/${encodeURIComponent(btn.dataset.logEmi)}/log`, {
            method: 'POST',
            body: JSON.stringify({ month: m, decrementRemaining: true }),
          });
          AppState.data = res.state;
          render();
          toast(`Logged EMI for ${monthLabel(m, true)} (${res.emi.remainingInstalments} left)`);
        } catch (err) {
          toast(err.message);
        }
      });
    });

    document.getElementById('saveBalanceBtn').addEventListener('click', async () => {
      const payload = {
        openingBank: Number(document.getElementById('balOpeningBank').value) || 0,
        closingBank: Number(document.getElementById('balClosingBank').value) || 0,
        cash: Number(document.getElementById('balCash').value) || 0,
        fixedDeposits: Number(document.getElementById('balFDs').value) || 0,
        investments: Number(document.getElementById('balInvestments').value) || 0,
        gold: Number(document.getElementById('balGold').value) || 0,
        otherAssets: Number(document.getElementById('balOtherAssets').value) || 0,
        emergencyTarget: Number(document.getElementById('balEmergencyTarget').value) || 0,
        cardStatementBalance: Number(document.getElementById('balCardStmt').value) || 0,
        cardRevolvingDebt: Number(document.getElementById('balCardRev').value) || 0,
        otherLoans: Number(document.getElementById('balOtherLoans').value) || 0,
        notes: document.getElementById('balNotes').value.trim(),
      };
      try {
        const res = await api(`/api/balances/${m}`, { method: 'PUT', body: JSON.stringify(payload) });
        AppState.data = res.state;
        render();
        toast(`Saved balances for ${monthLabel(m, true)}`);
      } catch (err) {
        toast(err.message);
      }
    });
  }

  /* ─────────────────────────────
     6. CATEGORIES & RECURRING VIEW
     ───────────────────────────── */
  function renderRecurring(root) {
    const m = AppState.month;
    const expCats = AppState.data.categories.filter((c) => c.type === 'expense');
    const incCats = AppState.data.categories.filter((c) => c.type === 'income');
    const recurring = AppState.data.recurring || [];

    const dueCount = recurring.filter((r) => {
      if (!r.active) return false;
      return !AppState.data.transactions.some((tx) => tx.recurringId === r.id && tx.date.startsWith(m));
    }).length;

    root.innerHTML = `
      <!-- Recurring Bills & Income -->
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Recurring Bills &amp; Income</h2>
            <div class="card-subtitle">Fixed monthly entries like salary, rent, SIPs, and subscriptions</div>
          </div>
          <div class="row-actions">
            ${dueCount > 0 ? `<button class="btn btn-sm btn-secondary" id="applyAllRecBtn">Log ${dueCount} Due for ${MONTHS_SHORT[Number(m.split('-')[1]) - 1]}</button>` : ''}
            <button class="btn btn-sm btn-primary" id="addRecBtn">+ Add Rule</button>
          </div>
        </div>

        ${recurring.length === 0 ? `
          <div class="empty-state" style="padding:24px;">
            <div class="small muted">No recurring rules yet. Add rent, salary, or SIPs so you can log them in one click each month.</div>
          </div>
        ` : `
          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Day</th>
                  <th>Description</th>
                  <th>Category</th>
                  <th>Method</th>
                  <th>Status (${MONTHS_SHORT[Number(m.split('-')[1]) - 1]})</th>
                  <th class="right">Amount</th>
                  <th class="right">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${recurring.map((r) => {
                  const cat = getCategory(r.categoryId);
                  const logged = AppState.data.transactions.some((tx) => tx.recurringId === r.id && tx.date.startsWith(m));
                  return `
                    <tr>
                      <td class="num">Day ${r.dayOfMonth}</td>
                      <td>
                        <div style="font-weight:600;">${esc(r.description)}</div>
                        ${!r.active ? `<span class="small muted">Paused</span>` : ''}
                      </td>
                      <td><span class="cat-chip">${cat.icon} ${esc(cat.name)}</span></td>
                      <td><span class="method-pill">${esc(r.paymentMethod)}</span></td>
                      <td>
                        ${logged
                          ? `<span class="status-badge ok">Logged</span>`
                          : `<button class="btn btn-sm btn-secondary" data-apply-rec="${r.id}">Log now</button>`}
                      </td>
                      <td class="right num" style="font-weight:700;color:${r.type === 'income' ? 'var(--income)' : 'var(--text)'}">
                        ${r.type === 'income' ? '+' : '-'}${formatINR(r.amount)}
                      </td>
                      <td class="right">
                        <div class="row-actions">
                          <button class="icon-btn-sm" data-edit-rec="${r.id}" title="Edit">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>
                          </button>
                          <button class="icon-btn-sm" data-del-rec="${r.id}" title="Delete">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/></svg>
                          </button>
                        </div>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>

      <!-- Categories -->
      <div class="two-col">
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Expense Categories</h2>
              <div class="card-subtitle">${expCats.length} categories</div>
            </div>
            <button class="btn btn-sm btn-secondary" data-add-cat="expense">+ Add</button>
          </div>
          <div class="cat-grid">
            ${expCats.map((c) => `
              <div class="cat-card">
                <div class="cat-card-info">
                  <div class="cat-avatar" style="background:${c.color}20;">${c.icon}</div>
                  <div style="min-width:0;">
                    <div class="cat-card-name">${esc(c.name)}</div>
                    <div class="small muted num">${c.defaultBudget > 0 ? `Default ${formatINR(c.defaultBudget)}` : 'No default cap'}</div>
                  </div>
                </div>
                <div class="row-actions">
                  <button class="icon-btn-sm" data-edit-cat="${c.id}" title="Edit">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>
                  </button>
                  <button class="icon-btn-sm" data-del-cat="${c.id}" title="Delete">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/></svg>
                  </button>
                </div>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Income Categories</h2>
              <div class="card-subtitle">${incCats.length} categories</div>
            </div>
            <button class="btn btn-sm btn-secondary" data-add-cat="income">+ Add</button>
          </div>
          <div class="cat-grid">
            ${incCats.map((c) => `
              <div class="cat-card">
                <div class="cat-card-info">
                  <div class="cat-avatar" style="background:${c.color}20;">${c.icon}</div>
                  <div style="min-width:0;">
                    <div class="cat-card-name">${esc(c.name)}</div>
                    <div class="small muted">Income</div>
                  </div>
                </div>
                <div class="row-actions">
                  <button class="icon-btn-sm" data-edit-cat="${c.id}" title="Edit">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>
                  </button>
                  <button class="icon-btn-sm" data-del-cat="${c.id}" title="Delete">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/></svg>
                  </button>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    `;

    document.getElementById('addRecBtn').addEventListener('click', () => openRecModal(null));
    document.getElementById('applyAllRecBtn')?.addEventListener('click', async () => {
      const res = await api('/api/recurring/apply', { method: 'POST', body: JSON.stringify({ month: m }) });
      AppState.data = res.state;
      render();
      toast(`Logged ${res.addedCount} recurring entries for ${monthLabel(m, true)}`);
    });
    root.querySelectorAll('[data-apply-rec]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await api('/api/recurring/apply', {
          method: 'POST',
          body: JSON.stringify({ month: m, ids: [btn.dataset.applyRec] }),
        });
        AppState.data = res.state;
        render();
        toast(`Logged ${res.addedCount} entry for ${monthLabel(m, true)}`);
      });
    });
    root.querySelectorAll('[data-edit-rec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rule = AppState.data.recurring.find((r) => r.id === btn.dataset.editRec);
        if (rule) openRecModal(rule);
      });
    });
    root.querySelectorAll('[data-del-rec]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await api(`/api/recurring/${encodeURIComponent(btn.dataset.delRec)}`, { method: 'DELETE' });
        AppState.data = res.state;
        render();
        toast('Recurring rule deleted');
      });
    });

    root.querySelectorAll('[data-add-cat]').forEach((btn) => {
      btn.addEventListener('click', () => openCatModal(null, btn.dataset.addCat));
    });
    root.querySelectorAll('[data-edit-cat]').forEach((btn) => {
      btn.addEventListener('click', () => openCatModal(getCategory(btn.dataset.editCat)));
    });
    root.querySelectorAll('[data-del-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cat = getCategory(btn.dataset.delCat);
        confirmAction(
          'Delete Category',
          `Delete "${cat.name}"? Any transactions using it will be reassigned to another ${cat.type} category.`,
          'Delete',
          async () => {
            try {
              const res = await api(`/api/categories/${encodeURIComponent(cat.id)}`, { method: 'DELETE' });
              AppState.data = res.state;
              render();
              toast(`Deleted category "${cat.name}"`);
            } catch (err) {
              toast(err.message);
            }
          }
        );
      });
    });
  }

  /* ─────────────────────────────
     6. DATA & SETTINGS VIEW
     ───────────────────────────── */
  function renderSettings(root) {
    const txCount = AppState.data.transactions.length;
    const tripCount = (AppState.data.trips || []).length;
    const updated = AppState.data.meta?.updatedAt
      ? new Date(AppState.data.meta.updatedAt).toLocaleString('en-IN')
      : '—';

    root.innerHTML = `
      <div class="settings-grid">
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Backup &amp; Export</h2>
              <div class="card-subtitle">Your data lives locally in <code>data/financials.json</code></div>
            </div>
          </div>

          <div class="settings-row">
            <div>
              <div style="font-weight:600;">Export Transactions (CSV)</div>
              <div class="small muted">${txCount} records formatted for Excel / Google Sheets</div>
            </div>
            <a class="btn btn-sm btn-secondary" href="/api/export/csv" style="text-decoration:none;">Download CSV</a>
          </div>

          <div class="settings-row">
            <div>
              <div style="font-weight:600;">Full Backup (JSON)</div>
              <div class="small muted">Includes transactions, budgets, categories, trips &amp; bills</div>
            </div>
            <a class="btn btn-sm btn-secondary" href="/api/export/json" style="text-decoration:none;">Download JSON</a>
          </div>

          <div class="settings-row">
            <div>
              <div style="font-weight:600;">Restore from JSON Backup</div>
              <div class="small muted">Replaces current data with a saved Ledger backup</div>
            </div>
            <label class="btn btn-sm btn-secondary" style="cursor:pointer;">
              Choose File
              <input type="file" id="restoreJsonInput" accept=".json,application/json" style="display:none;" />
            </label>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Workspace Data</h2>
              <div class="card-subtitle">Last saved: ${esc(updated)}</div>
            </div>
          </div>

          <div class="settings-row">
            <div>
              <div style="font-weight:600;">Status</div>
              <div class="small muted">${txCount} transactions · ${tripCount} trips · ${AppState.data.categories.length} categories</div>
            </div>
            <span class="status-badge ${AppState.data.meta?.isSampleData ? 'warn' : 'ok'}">
              ${AppState.data.meta?.isSampleData ? 'Sample Data' : 'Personal Data'}
            </span>
          </div>

          <div class="settings-row">
            <div>
              <div style="font-weight:600;">Load Sample INR Data</div>
              <div class="small muted">Populate 6 months of demo entries including sample trips</div>
            </div>
            <button class="btn btn-sm btn-secondary" id="seedDataBtn">Load Demo Data</button>
          </div>

          <div class="settings-row">
            <div>
              <div style="font-weight:600;color:var(--expense);">Clear All Data &amp; Start Fresh</div>
              <div class="small muted">Deletes transactions, trips &amp; recurring rules; keeps default categories</div>
            </div>
            <button class="btn btn-sm btn-danger" id="clearAllDataBtn">Clear Data</button>
          </div>
        </div>
      </div>
    `;

    document.getElementById('restoreJsonInput').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const res = await api('/api/data/restore', { method: 'POST', body: JSON.stringify(parsed) });
        AppState.data = res.state;
        render();
        toast('Backup restored successfully');
      } catch (err) {
        toast(`Restore failed: ${err.message}`);
      }
    });

    document.getElementById('seedDataBtn').addEventListener('click', () => {
      confirmAction(
        'Load Demo Data',
        'This will replace your current records with 6 months of sample INR income, expenses, budgets, and trips.',
        'Load Demo',
        async () => {
          const res = await api('/api/data/seed', { method: 'POST' });
          AppState.data = res.state;
          render();
          toast('Sample INR data loaded');
        }
      );
    });

    document.getElementById('clearAllDataBtn').addEventListener('click', () => {
      confirmAction(
        'Clear All Data',
        'Delete all transactions, trips, and recurring rules so you can start fresh with your real INR numbers? Export a backup first if needed.',
        'Clear Everything',
        async () => {
          const res = await api('/api/data/clear', {
            method: 'POST',
            body: JSON.stringify({ keepCategoriesAndBudgets: false }),
          });
          AppState.data = res.state;
          render();
          toast('Cleared all data — ready for your real entries!');
        }
      );
    });
  }

  /* ─────────────────────────────
     Modals Logic
     ───────────────────────────── */
  function populateTxCategories(type, selectedId = null) {
    const sel = document.getElementById('txCategory');
    const cats = AppState.data.categories.filter((c) => c.type === type);
    sel.innerHTML = cats.map((c) => `<option value="${c.id}" ${c.id === selectedId ? 'selected' : ''}>${c.icon} ${esc(c.name)}</option>`).join('');
  }

  function populateTxTrips(selectedTripId = '') {
    const sel = document.getElementById('txTrip');
    const trips = (AppState.data.trips || []).slice().sort((a, b) => b.startDate.localeCompare(a.startDate));
    sel.innerHTML = `<option value="">None (regular transaction)</option>` +
      trips.map((t) => `<option value="${t.id}" ${t.id === selectedTripId ? 'selected' : ''}>✈️ ${esc(t.name)} (${formatTripRange(t.startDate, t.endDate)})</option>`).join('');
  }

  function populateTxEntryKinds(type, selectedKind = 'standard') {
    const sel = document.getElementById('txEntryKind');
    const hint = document.getElementById('txKindHint');
    const options = type === 'expense'
      ? [
          ['standard', 'Normal Expense', '(Counted in spending & budgets)'],
          ['investment', 'Investment / Savings Allocation', '(Excluded from expenses, tracked separately)'],
          ['settlement', 'Credit Card Bill Settlement', '(Not double-counted with purchases)'],
          ['transfer', 'Own-Account Transfer', '(Excluded from income & expenses)'],
        ]
      : [
          ['standard', 'Regular Income', '(Salary, bonus, freelance, interest)'],
          ['reimbursement', 'Reimbursement / Refund', '(Offsets trip/expense, excl. from salary)'],
          ['transfer', 'Own-Account Transfer', '(Excluded from income & expenses)'],
        ];
    const validKind = options.some((o) => o[0] === selectedKind) ? selectedKind : 'standard';
    sel.innerHTML = options.map(([val, label]) => `<option value="${val}" ${val === validKind ? 'selected' : ''}>${label}</option>`).join('');
    const activeOpt = options.find((o) => o[0] === validKind);
    if (hint && activeOpt) hint.textContent = activeOpt[2];
  }

  function setTxModalType(type, selectedCatId = null, selectedKind = 'standard') {
    document.querySelectorAll('[data-tx-type]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.txType === type);
    });
    populateTxCategories(type, selectedCatId);
    populateTxEntryKinds(type, selectedKind);
  }

  function openTransactionModal(tx = null, defaults = {}) {
    document.getElementById('txModalTitle').textContent = tx ? 'Edit Transaction' : 'Add Transaction';
    document.getElementById('txSubmitBtn').textContent = tx ? 'Update Transaction' : 'Save Transaction';
    document.getElementById('txId').value = tx?.id || '';
    const type = tx?.type || defaults.type || 'expense';
    const kind = tx ? getTxKind(tx) : (defaults.entryKind || 'standard');
    setTxModalType(type, tx?.categoryId || defaults.categoryId || null, kind);
    populateTxTrips(tx?.tripId || defaults.tripId || '');
    document.getElementById('txAmount').value = tx ? tx.amount : '';
    const defaultDate = AppState.month === getCurrentMonth() ? getTodayStr() : `${AppState.month}-01`;
    document.getElementById('txDate').value = tx?.date || defaults.date || defaultDate;
    document.getElementById('txDescription').value = tx?.description || '';
    document.getElementById('txPaymentMethod').value = tx?.paymentMethod || 'UPI';
    document.getElementById('txNotes').value = tx?.notes || '';
    openModal('txModal');
    setTimeout(() => document.getElementById('txAmount').focus(), 60);
  }

  function openEmiModal(emi = null) {
    document.getElementById('emiModalTitle').textContent = emi ? 'Edit EMI / Loan' : 'Add EMI / Loan';
    document.getElementById('emiSubmitBtn').textContent = emi ? 'Update EMI' : 'Save EMI';
    document.getElementById('emiId').value = emi?.id || '';
    document.getElementById('emiName').value = emi?.name || '';
    document.getElementById('emiLender').value = emi?.lender || '';
    document.getElementById('emiAmount').value = emi?.emiAmount || '';
    document.getElementById('emiRemaining').value = emi?.remainingInstalments ?? 1;
    document.getElementById('emiOutstanding').value = emi?.outstandingBalance || '';
    document.getElementById('emiPrincipal').value = emi?.originalPrincipal || '';
    document.getElementById('emiDay').value = emi?.dayOfMonth || 5;
    document.getElementById('emiEndDate').value = emi?.endDate || '';
    document.getElementById('emiPaymentMethod').value = emi?.paymentMethod || 'Auto-Debit';
    document.getElementById('emiPaidBy').value = emi?.paidBy || 'me';
    document.getElementById('emiRate').value = emi?.interestRate || '';
    document.getElementById('emiActive').value = emi?.active === false ? 'false' : 'true';
    document.getElementById('emiNotes').value = emi?.notes || '';
    openModal('emiModal');
    setTimeout(() => document.getElementById('emiName').focus(), 60);
  }

  function openTripModal(trip = null) {
    document.getElementById('tripModalTitle').textContent = trip ? 'Edit Trip' : 'Add Trip';
    document.getElementById('tripSubmitBtn').textContent = trip ? 'Update Trip' : 'Save Trip';
    document.getElementById('tripId').value = trip?.id || '';
    document.getElementById('tripName').value = trip?.name || '';
    document.getElementById('tripLocation').value = trip?.location || '';
    document.getElementById('tripBudget').value = trip?.budget || '';
    const defaultDate = AppState.month === getCurrentMonth() ? getTodayStr() : `${AppState.month}-01`;
    document.getElementById('tripStartDate').value = trip?.startDate || defaultDate;
    document.getElementById('tripEndDate').value = trip?.endDate || defaultDate;
    document.getElementById('tripNotes').value = trip?.notes || '';
    openModal('tripModal');
    setTimeout(() => document.getElementById('tripName').focus(), 60);
  }

  function openCatModal(cat = null, defaultType = 'expense') {
    document.getElementById('catModalTitle').textContent = cat ? 'Edit Category' : 'Add Category';
    document.getElementById('catId').value = cat?.id || '';
    document.getElementById('catType').value = cat?.type || defaultType;
    document.getElementById('catType').disabled = Boolean(cat);
    document.getElementById('catIcon').value = cat?.icon || (defaultType === 'income' ? '💰' : '🏷️');
    document.getElementById('catName').value = cat?.name || '';
    document.getElementById('catColor').value = cat?.color || '#4F46E5';
    document.getElementById('catDefaultBudget').value = cat?.defaultBudget || 0;
    document.getElementById('catBudgetField').classList.toggle('hidden', (cat?.type || defaultType) === 'income');
    openModal('catModal');
  }

  function populateRecCategories(type, selectedId = null) {
    const sel = document.getElementById('recCategory');
    const cats = AppState.data.categories.filter((c) => c.type === type);
    sel.innerHTML = cats.map((c) => `<option value="${c.id}" ${c.id === selectedId ? 'selected' : ''}>${c.icon} ${esc(c.name)}</option>`).join('');
  }

  function openRecModal(rule = null) {
    document.getElementById('recModalTitle').textContent = rule ? 'Edit Recurring Rule' : 'Add Recurring Bill / Income';
    document.getElementById('recId').value = rule?.id || '';
    const type = rule?.type || 'expense';
    document.getElementById('recType').value = type;
    populateRecCategories(type, rule?.categoryId || null);
    document.getElementById('recAmount').value = rule?.amount || '';
    document.getElementById('recDescription').value = rule?.description || '';
    document.getElementById('recPaymentMethod').value = rule?.paymentMethod || 'Auto-Debit';
    document.getElementById('recDay').value = rule?.dayOfMonth || 1;
    document.getElementById('recActive').value = rule?.active === false ? 'false' : 'true';
    document.getElementById('recNotes').value = rule?.notes || '';
    openModal('recModal');
  }

  /* ─────────────────────────────
     CSV Parser & Importer
     ───────────────────────────── */
  function parseCsv(text) {
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"' && text[i + 1] === '"') {
          field += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field.trim());
        field = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(field.trim());
        if (row.some((c) => c.length > 0)) rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
    row.push(field.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
    return rows;
  }

  function normalizeDateString(raw) {
    if (!raw) return null;
    const s = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    if (dmy) return `${dmy[3]}-${pad2(dmy[2])}-${pad2(dmy[1])}`;
    const parsed = new Date(s);
    if (!Number.isNaN(parsed.getTime())) {
      return `${parsed.getFullYear()}-${pad2(parsed.getMonth() + 1)}-${pad2(parsed.getDate())}`;
    }
    return null;
  }

  function renderCsvPreview() {
    const { headers, rows, mapping } = AppState.csvImport;
    const optHtml = (selectedIdx) =>
      `<option value="-1">— Skip —</option>` +
      headers.map((h, i) => `<option value="${i}" ${i === selectedIdx ? 'selected' : ''}>${esc(h)}</option>`).join('');

    const fields = [
      ['date', 'Date *'],
      ['description', 'Description *'],
      ['amount', 'Amount *'],
      ['type', 'Type (income/expense)'],
      ['category', 'Category'],
      ['paymentMethod', 'Payment Method'],
    ];
    document.getElementById('csvMapGrid').innerHTML = fields.map(([key, label]) => `
      <label class="field">
        <span>${label}</span>
        <select data-csv-map="${key}">${optHtml(mapping[key])}</select>
      </label>
    `).join('');

    document.querySelectorAll('[data-csv-map]').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        AppState.csvImport.mapping[sel.dataset.csvMap] = Number(e.target.value);
        renderCsvPreview();
      });
    });

    const ready = mapping.date >= 0 && mapping.description >= 0 && mapping.amount >= 0;
    document.getElementById('csvImportConfirmBtn').disabled = !ready;
    document.getElementById('csvPreviewCount').textContent = `${rows.length} data rows detected (showing first 5)`;

    const sample = rows.slice(0, 5);
    document.getElementById('csvPreviewTable').innerHTML = `
      <thead><tr><th>Date</th><th>Type</th><th>Description</th><th class="right">Amount</th><th>Category</th></tr></thead>
      <tbody>
        ${sample.map((r) => `
          <tr>
            <td class="num">${esc(mapping.date >= 0 ? r[mapping.date] : '—')}</td>
            <td>${esc(mapping.type >= 0 ? r[mapping.type] : 'auto')}</td>
            <td>${esc(mapping.description >= 0 ? r[mapping.description] : '—')}</td>
            <td class="right num">${esc(mapping.amount >= 0 ? r[mapping.amount] : '—')}</td>
            <td>${esc(mapping.category >= 0 ? r[mapping.category] : 'Other')}</td>
          </tr>
        `).join('')}
      </tbody>
    `;
  }

  /* ─────────────────────────────
     Navigation & Event Wiring
     ───────────────────────────── */
  function navigate(view) {
    AppState.view = view;
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('sidebarBackdrop').classList.remove('open');
    render();
  }

  function wireGlobalEvents() {
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => navigate(btn.dataset.view));
    });

    document.getElementById('mobileMenuBtn').addEventListener('click', () => {
      document.getElementById('sidebar').classList.add('open');
      document.getElementById('sidebarBackdrop').classList.add('open');
    });
    document.getElementById('sidebarBackdrop').addEventListener('click', () => {
      document.getElementById('sidebar').classList.remove('open');
      document.getElementById('sidebarBackdrop').classList.remove('open');
    });

    document.getElementById('prevMonthBtn').addEventListener('click', () => {
      AppState.month = shiftMonth(AppState.month, -1);
      render();
    });
    document.getElementById('nextMonthBtn').addEventListener('click', () => {
      AppState.month = shiftMonth(AppState.month, 1);
      render();
    });
    document.getElementById('todayMonthBtn').addEventListener('click', () => {
      AppState.month = getCurrentMonth();
      render();
    });
    document.getElementById('monthPicker').addEventListener('change', (e) => {
      if (e.target.value) {
        AppState.month = e.target.value;
        render();
      }
    });

    document.getElementById('themeToggleBtn').addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      render(); // re-render charts with updated colors
    });

    document.getElementById('quickAddBtn').addEventListener('click', () => openTransactionModal(null));

    document.getElementById('clearSampleBtn').addEventListener('click', () => {
      confirmAction(
        'Start Fresh?',
        'This clears the demo sample data (transactions, trips, and recurring rules) so you can enter your real INR numbers.',
        'Clear Sample Data',
        async () => {
          const res = await api('/api/data/clear', {
            method: 'POST',
            body: JSON.stringify({ keepCategoriesAndBudgets: false }),
          });
          AppState.data = res.state;
          render();
          toast('Sample data cleared — add your first transaction!');
        }
      );
    });

    // Modal close buttons & backdrop click
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll('.modal-overlay').forEach((overlay) => {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) overlay.classList.add('hidden');
      });
    });

    document.getElementById('confirmOkBtn').addEventListener('click', async () => {
      closeModal('confirmModal');
      if (AppState.confirmCallback) {
        const fn = AppState.confirmCallback;
        AppState.confirmCallback = null;
        await fn();
      }
    });

    // Transaction type toggle
    document.querySelectorAll('[data-tx-type]').forEach((btn) => {
      btn.addEventListener('click', () => setTxModalType(btn.dataset.txType));
    });

    // Auto-select sensible entryKind when changing category
    document.getElementById('txCategory').addEventListener('change', (e) => {
      const catId = e.target.value;
      const activeType = document.querySelector('[data-tx-type].active')?.dataset.txType || 'expense';
      if (activeType === 'expense' && catId === 'cat_sip') {
        populateTxEntryKinds('expense', 'investment');
      } else if (activeType === 'income' && catId === 'cat_reimbursement') {
        populateTxEntryKinds('income', 'reimbursement');
      }
    });
    document.getElementById('txEntryKind').addEventListener('change', (e) => {
      const activeType = document.querySelector('[data-tx-type].active')?.dataset.txType || 'expense';
      populateTxEntryKinds(activeType, e.target.value);
    });

    // Save Transaction
    document.getElementById('txForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('txId').value;
      const activeType = document.querySelector('[data-tx-type].active')?.dataset.txType || 'expense';
      const payload = {
        type: activeType,
        entryKind: document.getElementById('txEntryKind').value || 'standard',
        amount: Number(document.getElementById('txAmount').value),
        date: document.getElementById('txDate').value,
        description: document.getElementById('txDescription').value.trim(),
        categoryId: document.getElementById('txCategory').value,
        paymentMethod: document.getElementById('txPaymentMethod').value,
        tripId: document.getElementById('txTrip').value || null,
        notes: document.getElementById('txNotes').value.trim(),
      };
      try {
        const res = id
          ? await api(`/api/transactions/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) })
          : await api('/api/transactions', { method: 'POST', body: JSON.stringify(payload) });
        AppState.data = res.state;
        closeModal('txModal');
        render();
        toast(id ? 'Transaction updated' : `Added ${formatINR(payload.amount)} ${payload.type}`);
      } catch (err) {
        toast(err.message);
      }
    });

    // Save EMI / Loan
    document.getElementById('emiForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('emiId').value;
      const payload = {
        name: document.getElementById('emiName').value.trim(),
        lender: document.getElementById('emiLender').value.trim(),
        emiAmount: Number(document.getElementById('emiAmount').value),
        remainingInstalments: Number(document.getElementById('emiRemaining').value) || 0,
        outstandingBalance: Number(document.getElementById('emiOutstanding').value) || 0,
        originalPrincipal: Number(document.getElementById('emiPrincipal').value) || 0,
        dayOfMonth: Number(document.getElementById('emiDay').value) || 5,
        endDate: document.getElementById('emiEndDate').value || '',
        paymentMethod: document.getElementById('emiPaymentMethod').value,
        paidBy: document.getElementById('emiPaidBy').value,
        interestRate: Number(document.getElementById('emiRate').value) || 0,
        active: document.getElementById('emiActive').value === 'true',
        notes: document.getElementById('emiNotes').value.trim(),
      };
      try {
        const res = id
          ? await api(`/api/emis/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) })
          : await api('/api/emis', { method: 'POST', body: JSON.stringify(payload) });
        AppState.data = res.state;
        closeModal('emiModal');
        render();
        toast(id ? 'EMI updated' : `Added EMI "${payload.name}"`);
      } catch (err) {
        toast(err.message);
      }
    });

    // Save Trip
    document.getElementById('tripForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('tripId').value;
      const payload = {
        name: document.getElementById('tripName').value.trim(),
        location: document.getElementById('tripLocation').value.trim(),
        budget: Number(document.getElementById('tripBudget').value) || 0,
        startDate: document.getElementById('tripStartDate').value,
        endDate: document.getElementById('tripEndDate').value || document.getElementById('tripStartDate').value,
        notes: document.getElementById('tripNotes').value.trim(),
      };
      try {
        const res = id
          ? await api(`/api/trips/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) })
          : await api('/api/trips', { method: 'POST', body: JSON.stringify(payload) });
        AppState.data = res.state;
        AppState.month = payload.startDate.slice(0, 7);
        closeModal('tripModal');
        render();
        toast(id ? 'Trip updated' : `Added trip "${payload.name}"`);
      } catch (err) {
        toast(err.message);
      }
    });

    // Save Category
    document.getElementById('catType').addEventListener('change', (e) => {
      document.getElementById('catBudgetField').classList.toggle('hidden', e.target.value === 'income');
    });
    document.getElementById('catForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('catId').value;
      const payload = {
        type: document.getElementById('catType').value,
        icon: document.getElementById('catIcon').value.trim() || '🏷️',
        name: document.getElementById('catName').value.trim(),
        color: document.getElementById('catColor').value,
        defaultBudget: Number(document.getElementById('catDefaultBudget').value) || 0,
      };
      try {
        const res = id
          ? await api(`/api/categories/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) })
          : await api('/api/categories', { method: 'POST', body: JSON.stringify(payload) });
        AppState.data = res.state;
        closeModal('catModal');
        render();
        toast(id ? 'Category updated' : `Added category "${payload.name}"`);
      } catch (err) {
        toast(err.message);
      }
    });

    // Save Recurring
    document.getElementById('recType').addEventListener('change', (e) => populateRecCategories(e.target.value));
    document.getElementById('recForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('recId').value;
      const payload = {
        type: document.getElementById('recType').value,
        amount: Number(document.getElementById('recAmount').value),
        description: document.getElementById('recDescription').value.trim(),
        categoryId: document.getElementById('recCategory').value,
        paymentMethod: document.getElementById('recPaymentMethod').value,
        dayOfMonth: Number(document.getElementById('recDay').value) || 1,
        active: document.getElementById('recActive').value === 'true',
        notes: document.getElementById('recNotes').value.trim(),
      };
      try {
        const res = id
          ? await api(`/api/recurring/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) })
          : await api('/api/recurring', { method: 'POST', body: JSON.stringify(payload) });
        AppState.data = res.state;
        closeModal('recModal');
        render();
        toast(id ? 'Recurring rule updated' : 'Recurring rule saved');
      } catch (err) {
        toast(err.message);
      }
    });

    // CSV Template & Import
    document.getElementById('downloadTemplateBtn').addEventListener('click', () => {
      const csv = [
        'Date,Type,Category,Description,Amount (INR),Payment Method,Notes',
        `${getTodayStr()},expense,Groceries,DMart Shopping,2450,UPI,Weekly groceries`,
        `${getTodayStr()},income,Salary,Monthly Salary,100000,Net Banking,Employer credit`,
      ].join('\n');
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'ledger-import-template.csv';
      a.click();
      URL.revokeObjectURL(url);
    });

    document.getElementById('csvFileInput').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const text = await file.text();
      const allRows = parseCsv(text);
      if (allRows.length < 2) {
        toast('CSV needs a header row and at least 1 data row');
        return;
      }
      const headers = allRows[0];
      const rows = allRows.slice(1);
      const findCol = (patterns) => headers.findIndex((h) => patterns.some((p) => p.test(h)));
      AppState.csvImport = {
        headers,
        rows,
        mapping: {
          date: findCol([/date/i, /txn/i]),
          description: findCol([/desc/i, /narration/i, /merchant/i, /particular/i, /note/i]),
          amount: findCol([/amount/i, /amt/i, /inr/i, /debit/i, /value/i]),
          type: findCol([/type/i, /cr\/dr/i]),
          category: findCol([/cat/i]),
          paymentMethod: findCol([/method/i, /mode/i, /payment/i]),
          notes: findCol([/memo/i, /remark/i]),
        },
      };
      document.getElementById('csvMappingArea').classList.remove('hidden');
      renderCsvPreview();
    });

    document.getElementById('csvImportConfirmBtn').addEventListener('click', async () => {
      const { rows, mapping } = AppState.csvImport;
      const catByName = new Map(AppState.data.categories.map((c) => [c.name.toLowerCase(), c]));
      const payload = [];
      for (const r of rows) {
        const date = normalizeDateString(r[mapping.date]);
        const desc = String(r[mapping.description] || '').trim();
        const rawAmt = String(r[mapping.amount] || '').replace(/[₹,\s]/g, '');
        const amtNum = Number(rawAmt);
        if (!date || !desc || !Number.isFinite(amtNum) || amtNum === 0) continue;

        let type = amtNum < 0 ? 'expense' : 'expense';
        if (mapping.type >= 0) {
          const tVal = String(r[mapping.type] || '').toLowerCase();
          if (tVal.includes('inc') || tVal === 'cr' || tVal.includes('credit')) type = 'income';
        }
        const rawCat = mapping.category >= 0 ? String(r[mapping.category] || '').trim().toLowerCase() : '';
        const matchedCat = catByName.get(rawCat);
        const categoryId = matchedCat && matchedCat.type === type ? matchedCat.id : undefined;

        payload.push({
          date,
          type,
          description: desc,
          amount: Math.abs(amtNum),
          categoryId,
          paymentMethod: mapping.paymentMethod >= 0 ? r[mapping.paymentMethod] || 'UPI' : 'UPI',
          notes: mapping.notes >= 0 ? r[mapping.notes] || '' : '',
        });
      }

      if (payload.length === 0) {
        toast('No valid rows found to import');
        return;
      }

      try {
        const res = await api('/api/transactions/bulk', {
          method: 'POST',
          body: JSON.stringify({ transactions: payload }),
        });
        AppState.data = res.state;
        closeModal('csvModal');
        render();
        toast(`Imported ${res.importedCount} transactions`);
      } catch (err) {
        toast(err.message);
      }
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-overlay').forEach((m) => m.classList.add('hidden'));
        return;
      }
      const tag = document.activeElement?.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (inInput) return;

      if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        openTransactionModal(null);
      } else if (e.key === '/') {
        e.preventDefault();
        navigate('transactions');
        setTimeout(() => document.getElementById('txSearchInput')?.focus(), 50);
      }
    });
  }

  async function init() {
    const savedTheme = localStorage.getItem('ledger_theme') || 'light';
    applyTheme(savedTheme);
    wireGlobalEvents();
    try {
      AppState.data = await api('/api/state');
      render();
    } catch (err) {
      document.getElementById('contentRoot').innerHTML = `
        <div class="card empty-state">
          <div class="empty-state-icon">⚠️</div>
          <div class="empty-state-title">Could not connect to local server</div>
          <div class="small">${esc(err.message)}</div>
        </div>
      `;
    }
  }

  init();
})();
