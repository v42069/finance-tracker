'use strict';

window.LedgerCharts = (function () {
  const SVG_NS = 'http://www.w3.org/2000/svg';

  function el(tag, attrs = {}, parent = null) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
    if (parent) parent.appendChild(node);
    return node;
  }

  function showTooltip(html, evt) {
    const tip = document.getElementById('chartTooltip');
    if (!tip) return;
    tip.innerHTML = html;
    tip.classList.remove('hidden');
    const pad = 12;
    const rect = tip.getBoundingClientRect();
    let x = evt.clientX + pad;
    let y = evt.clientY - rect.height - pad;
    if (x + rect.width > window.innerWidth - 10) x = evt.clientX - rect.width - pad;
    if (y < 10) y = evt.clientY + pad;
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  }

  function hideTooltip() {
    const tip = document.getElementById('chartTooltip');
    if (tip) tip.classList.add('hidden');
  }

  function getCssVar(name, fallback) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  }

  /**
   * Grouped Bar Chart: 6-month Income vs Expense
   */
  function renderCashFlowChart(container, data, activeMonth, formatCompact, formatFull, onMonthClick) {
    container.innerHTML = '';
    if (!data || data.length === 0) return;

    const width = 620;
    const height = 248;
    const margin = { top: 18, right: 16, bottom: 34, left: 60 };
    const plotW = width - margin.left - margin.right;
    const plotH = height - margin.top - margin.bottom;

    const maxVal = Math.max(
      1000,
      ...data.flatMap((d) => [d.income, d.expense])
    );
    const niceMax = Math.ceil(maxVal / 10000) * 10000 || maxVal * 1.15;

    const svg = el('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': 'Monthly income vs expenses chart' }, container);

    const gridColor = getCssVar('--border', '#e2e8f0');
    const textColor = getCssVar('--text-muted', '#64748b');
    const incomeColor = getCssVar('--income', '#059669');
    const expenseColor = getCssVar('--expense', '#dc2626');
    const activeBg = getCssVar('--accent-soft', '#eef2ff');

    // Horizontal grid lines
    const ticks = 4;
    for (let i = 0; i <= ticks; i++) {
      const val = (niceMax / ticks) * i;
      const y = margin.top + plotH - (val / niceMax) * plotH;
      el('line', {
        x1: margin.left,
        x2: width - margin.right,
        y1: y,
        y2: y,
        stroke: gridColor,
        'stroke-width': i === 0 ? 1.2 : 1,
        'stroke-dasharray': i === 0 ? '' : '3 4',
      }, svg);
      const label = el('text', {
        x: margin.left - 8,
        y: y + 4,
        'text-anchor': 'end',
        fill: textColor,
        'font-size': 11,
      }, svg);
      label.textContent = formatCompact(val);
    }

    const slotW = plotW / data.length;
    const barW = Math.min(22, Math.max(10, slotW * 0.24));
    const gap = 5;

    data.forEach((d, idx) => {
      const cx = margin.left + slotW * idx + slotW / 2;
      const isSelected = d.month === activeMonth;

      const group = el('g', { style: 'cursor: pointer;' }, svg);
      if (isSelected) {
        el('rect', {
          x: margin.left + slotW * idx + 6,
          y: margin.top - 4,
          width: slotW - 12,
          height: plotH + 8,
          rx: 8,
          fill: activeBg,
          opacity: 0.75,
        }, group);
      }

      const incH = Math.max(2, (d.income / niceMax) * plotH);
      const expH = Math.max(2, (d.expense / niceMax) * plotH);

      el('rect', {
        x: cx - barW - gap / 2,
        y: margin.top + plotH - incH,
        width: barW,
        height: d.income > 0 ? incH : 0,
        rx: 4,
        fill: incomeColor,
        opacity: isSelected ? 1 : 0.85,
      }, group);

      el('rect', {
        x: cx + gap / 2,
        y: margin.top + plotH - expH,
        width: barW,
        height: d.expense > 0 ? expH : 0,
        rx: 4,
        fill: expenseColor,
        opacity: isSelected ? 1 : 0.85,
      }, group);

      // Transparent hover hit area
      el('rect', {
        x: margin.left + slotW * idx,
        y: margin.top,
        width: slotW,
        height: plotH + margin.bottom,
        fill: 'transparent',
      }, group);

      const xLabel = el('text', {
        x: cx,
        y: height - 10,
        'text-anchor': 'middle',
        fill: isSelected ? getCssVar('--text', '#0f172a') : textColor,
        'font-size': 11.5,
        'font-weight': isSelected ? 700 : 500,
      }, group);
      xLabel.textContent = d.label;

      const net = d.income - d.expense;
      const tipHtml = `
        <div style="font-weight:700;margin-bottom:4px;">${d.fullLabel}</div>
        <div>Income: <strong>${formatFull(d.income)}</strong></div>
        <div>Expenses: <strong>${formatFull(d.expense)}</strong></div>
        <div style="border-top:1px solid rgba(148,163,184,0.3);margin-top:4px;padding-top:3px;">
          Net: <strong>${net >= 0 ? '+' : ''}${formatFull(net)}</strong>
        </div>
        <div style="font-size:10.5px;opacity:0.75;margin-top:2px;">Click to view month</div>
      `;

      group.addEventListener('mousemove', (e) => showTooltip(tipHtml, e));
      group.addEventListener('mouseleave', hideTooltip);
      group.addEventListener('click', () => {
        hideTooltip();
        if (onMonthClick) onMonthClick(d.month);
      });
    });
  }

  /**
   * Donut Chart: Spending by Category
   */
  function renderDonutChart(container, items, total, formatFull, onSliceClick) {
    container.innerHTML = '';
    const size = 180;
    const cx = size / 2;
    const cy = size / 2;
    const r = 68;
    const strokeW = 24;
    const circumference = 2 * Math.PI * r;

    const svg = el('svg', { viewBox: `0 0 ${size} ${size}`, role: 'img', 'aria-label': 'Spending by category donut chart' }, container);

    if (!total || total <= 0 || items.length === 0) {
      el('circle', {
        cx, cy, r,
        fill: 'none',
        stroke: getCssVar('--border', '#e2e8f0'),
        'stroke-width': strokeW,
      }, svg);
      const t = el('text', {
        x: cx, y: cy + 4,
        'text-anchor': 'middle',
        fill: getCssVar('--text-muted', '#64748b'),
        'font-size': 12,
      }, svg);
      t.textContent = 'No spend';
      return;
    }

    let offset = 0;
    items.forEach((item) => {
      const frac = item.amount / total;
      const segLen = Math.max(0, frac * circumference);
      const slice = el('circle', {
        cx, cy, r,
        fill: 'none',
        stroke: item.color,
        'stroke-width': strokeW,
        'stroke-dasharray': `${segLen} ${circumference - segLen}`,
        'stroke-dashoffset': -offset,
        transform: `rotate(-90 ${cx} ${cy})`,
        style: 'cursor: pointer; transition: stroke-width 0.14s ease;',
      }, svg);
      offset += segLen;

      const pct = ((item.amount / total) * 100).toFixed(1);
      const tipHtml = `
        <div style="font-weight:700;">${item.icon} ${item.name}</div>
        <div>${formatFull(item.amount)} (${pct}%)</div>
      `;
      slice.addEventListener('mouseenter', () => slice.setAttribute('stroke-width', String(strokeW + 5)));
      slice.addEventListener('mousemove', (e) => showTooltip(tipHtml, e));
      slice.addEventListener('mouseleave', () => {
        slice.setAttribute('stroke-width', String(strokeW));
        hideTooltip();
      });
      slice.addEventListener('click', () => {
        hideTooltip();
        if (onSliceClick) onSliceClick(item.categoryId);
      });
    });

    const lbl = el('text', {
      x: cx, y: cy - 6,
      'text-anchor': 'middle',
      fill: getCssVar('--text-muted', '#64748b'),
      'font-size': 10.5,
      'font-weight': 600,
    }, svg);
    lbl.textContent = 'TOTAL SPENT';

    const valText = el('text', {
      x: cx, y: cy + 14,
      'text-anchor': 'middle',
      fill: getCssVar('--text', '#0f172a'),
      'font-size': 15.5,
      'font-weight': 700,
    }, svg);
    valText.textContent = total >= 100000
      ? `₹${(total / 100000).toFixed(2)}L`
      : `₹${Math.round(total).toLocaleString('en-IN')}`;
  }

  /**
   * Area / Line Chart: Cumulative Daily Spend vs Budget Pace
   */
  function renderPaceChart(container, dailySeries, budgetLimit, formatCompact, formatFull) {
    container.innerHTML = '';
    if (!dailySeries || dailySeries.length === 0) return;

    const width = 540;
    const height = 220;
    const margin = { top: 18, right: 18, bottom: 30, left: 58 };
    const plotW = width - margin.left - margin.right;
    const plotH = height - margin.top - margin.bottom;

    const totalDays = dailySeries.length;
    const maxSpend = Math.max(...dailySeries.map((d) => d.cumulative), 0);
    const maxVal = Math.max(1000, maxSpend * 1.12, budgetLimit > 0 ? budgetLimit * 1.08 : 0);

    const svg = el('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': 'Cumulative daily spending trend' }, container);

    const gridColor = getCssVar('--border', '#e2e8f0');
    const textColor = getCssVar('--text-muted', '#64748b');
    const accent = getCssVar('--accent', '#4f46e5');
    const warn = getCssVar('--warning', '#d97706');

    const gradId = 'paceAreaGrad';
    const defs = el('defs', {}, svg);
    const lg = el('linearGradient', { id: gradId, x1: '0', y1: '0', x2: '0', y2: '1' }, defs);
    el('stop', { offset: '0%', 'stop-color': accent, 'stop-opacity': '0.24' }, lg);
    el('stop', { offset: '100%', 'stop-color': accent, 'stop-opacity': '0.02' }, lg);

    const xOf = (idx) => margin.left + (totalDays <= 1 ? 0 : (idx / (totalDays - 1)) * plotW);
    const yOf = (val) => margin.top + plotH - (val / maxVal) * plotH;

    // Gridlines
    for (let i = 0; i <= 4; i++) {
      const val = (maxVal / 4) * i;
      const y = yOf(val);
      el('line', {
        x1: margin.left, x2: width - margin.right, y1: y, y2: y,
        stroke: gridColor, 'stroke-width': i === 0 ? 1.2 : 1,
        'stroke-dasharray': i === 0 ? '' : '3 4',
      }, svg);
      const t = el('text', {
        x: margin.left - 8, y: y + 4,
        'text-anchor': 'end', fill: textColor, 'font-size': 10.5,
      }, svg);
      t.textContent = formatCompact(val);
    }

    // X labels
    const labelDays = [1, 7, 14, 21, totalDays];
    labelDays.forEach((dayNum) => {
      if (dayNum > totalDays) return;
      const t = el('text', {
        x: xOf(dayNum - 1), y: height - 9,
        'text-anchor': 'middle', fill: textColor, 'font-size': 10.5,
      }, svg);
      t.textContent = `Day ${dayNum}`;
    });

    // Budget pace dashed line
    if (budgetLimit > 0) {
      el('line', {
        x1: xOf(0), y1: yOf(0),
        x2: xOf(totalDays - 1), y2: yOf(budgetLimit),
        stroke: warn, 'stroke-width': 1.8, 'stroke-dasharray': '5 5',
      }, svg);
    }

    // Only plot actual days up to last active day
    const plotted = dailySeries.filter((d) => !d.isFuture);
    if (plotted.length > 0) {
      const pts = plotted.map((d, i) => `${xOf(i).toFixed(1)},${yOf(d.cumulative).toFixed(1)}`);
      const lineD = `M ${pts.join(' L ')}`;
      const areaD = `${lineD} L ${xOf(plotted.length - 1).toFixed(1)},${(margin.top + plotH).toFixed(1)} L ${xOf(0).toFixed(1)},${(margin.top + plotH).toFixed(1)} Z`;

      el('path', { d: areaD, fill: `url(#${gradId})` }, svg);
      el('path', {
        d: lineD,
        fill: 'none',
        stroke: accent,
        'stroke-width': 2.4,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }, svg);

      // Interactive hover points
      plotted.forEach((d, i) => {
        const cx = xOf(i);
        const cy = yOf(d.cumulative);
        const dot = el('circle', {
          cx, cy, r: i === plotted.length - 1 ? 4 : 3,
          fill: accent,
          opacity: i === plotted.length - 1 ? 1 : 0,
        }, svg);

        const hit = el('rect', {
          x: cx - plotW / totalDays / 2,
          y: margin.top,
          width: Math.max(8, plotW / totalDays),
          height: plotH,
          fill: 'transparent',
          style: 'cursor: crosshair;',
        }, svg);

        const paceVal = budgetLimit > 0 ? (budgetLimit * (i + 1)) / totalDays : 0;
        const tipHtml = `
          <div style="font-weight:700;margin-bottom:3px;">${d.dateLabel}</div>
          <div>Spent that day: <strong>${formatFull(d.daySpend)}</strong></div>
          <div>Cumulative: <strong>${formatFull(d.cumulative)}</strong></div>
          ${budgetLimit > 0 ? `<div>Budget pace: <strong>${formatFull(paceVal)}</strong></div>` : ''}
        `;
        hit.addEventListener('mouseenter', () => dot.setAttribute('opacity', '1'));
        hit.addEventListener('mousemove', (e) => showTooltip(tipHtml, e));
        hit.addEventListener('mouseleave', () => {
          dot.setAttribute('opacity', i === plotted.length - 1 ? '1' : '0');
          hideTooltip();
        });
      });
    }
  }

  return { renderCashFlowChart, renderDonutChart, renderPaceChart };
})();
