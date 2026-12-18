/* FreshTrack — Waste reports (Screen D, FR-06) — managers only
 * KPI counters, category chart, weekly disposal chart, reasons, disposal log + CSV export.
 */
(async function () {
  const user = await FT.ui.initPage({ page: 'waste', managerOnly: true });
  if (!user) return;

  const esc = FT.utils.escapeHtml;
  const fmt = FT.utils.formatNumber;
  const logBody = document.getElementById('logBody');
  const logCategory = document.getElementById('logCategory');
  const COLORS = { active: '#9EDC8F', disposed: '#FF7A66', grid: 'rgba(255,255,255,0.08)', text: '#B9BDB6' };
  let summary = null;
  const charts = {};

  FT.config.categories.forEach(c => logCategory.insertAdjacentHTML('beforeend', `<option value="${esc(c)}">${esc(c)}</option>`));

  async function load() {
    logBody.innerHTML = FT.ui.loadingRow(6);
    try {
      summary = await FT.store.getWasteSummary();
      renderKpis();
      renderCategories();
      renderTrend();
      renderReasons();
      renderLog();
    } catch (err) {
      logBody.innerHTML = FT.ui.emptyRow(6, 'bi-wifi-off', err.message);
    }
  }

  function renderKpis() {
    const active = summary.byCategory.reduce((s, c) => s + c.active_units, 0);
    const disposed = summary.byCategory.reduce((s, c) => s + c.disposed_units, 0);
    const total = active + disposed;
    document.getElementById('kpiActive').textContent = fmt(active);
    document.getElementById('kpiDisposed').textContent = fmt(disposed);
    document.getElementById('kpiRate').textContent = total ? `${(disposed / total * 100).toFixed(1)}%` : '0%';
    const top = summary.byCategory.slice().sort((a, b) => b.disposed_units - a.disposed_units)[0];
    document.getElementById('kpiTop').textContent = top && top.disposed_units ? top.category : '—';
  }

  /* Chart.js defaults shared by both charts */
  function baseOptions(stacked) {
    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? false : { duration: 500 },
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 12, boxHeight: 12, color: COLORS.text } },
        tooltip: { callbacks: { label: (ctx) => ` ${ctx.dataset.label}: ${fmt(ctx.parsed.y)} units` } }
      },
      scales: {
        x: { stacked, grid: { display: false }, ticks: { color: COLORS.text }, border: { color: 'rgba(255,255,255,0.12)' } },
        y: { stacked, beginAtZero: true, grid: { color: COLORS.grid }, ticks: { color: COLORS.text, precision: 0 }, border: { display: false } }
      }
    };
  }

  function drawChart(id, config) {
    if (!window.Chart) return false;          // CDN blocked → the number lists below still show the data
    if (charts[id]) charts[id].destroy();
    charts[id] = new Chart(document.getElementById(id), config);
    return true;
  }

  function renderCategories() {
    const cats = summary.byCategory;
    const drawn = drawChart('categoryChart', {
      type: 'bar',
      data: {
        labels: cats.map(c => c.category),
        datasets: [
          { label: 'Active', data: cats.map(c => c.active_units), backgroundColor: COLORS.active, borderRadius: 4 },
          { label: 'Disposed', data: cats.map(c => c.disposed_units), backgroundColor: COLORS.disposed, borderRadius: 4 }
        ]
      },
      options: baseOptions(true)
    });
    if (!drawn) document.getElementById('categoryChart').closest('.ft-chart-box').classList.add('d-none');

    // Numbers under the chart (also the accessible version of the chart)
    document.getElementById('categoryList').innerHTML = `
      <table class="table table-sm small mb-0">
        <thead><tr><th scope="col">Category</th><th scope="col" class="text-end">Active</th><th scope="col" class="text-end">Disposed</th><th scope="col" class="text-end">Waste rate</th></tr></thead>
        <tbody>${cats.map(c => {
          const total = c.active_units + c.disposed_units;
          return `<tr><td><i class="bi ${FT.config.categoryIcons[c.category]} me-1 text-success" aria-hidden="true"></i>${esc(c.category)}</td>
                    <td class="text-end">${fmt(c.active_units)}</td>
                    <td class="text-end text-danger fw-semibold">${fmt(c.disposed_units)}</td>
                    <td class="text-end">${total ? (c.disposed_units / total * 100).toFixed(1) : '0.0'}%</td></tr>`;
        }).join('')}</tbody>
      </table>`;
  }

  /* Disposed units grouped into the last 8 weeks (Monday–Sunday) */
  function weeklyBuckets() {
    const DAY = 86400000;
    const today = FT.utils.todayUTC();
    const weekday = (new Date(today).getUTCDay() + 6) % 7;           // Monday = 0
    const thisMonday = today - weekday * DAY;
    const buckets = [];
    for (let i = 7; i >= 0; i--) {
      const start = thisMonday - i * 7 * DAY;
      buckets.push({ start, end: start + 7 * DAY, units: 0,
        label: new Date(start).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) });
    }
    summary.log.forEach(b => {
      if (!b.disposed_at) return;
      const d = new Date(b.disposed_at);
      const day = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
      const bucket = buckets.find(x => day >= x.start && day < x.end);
      if (bucket) bucket.units += Number(b.quantity);
    });
    return buckets;
  }

  function renderTrend() {
    const weeks = weeklyBuckets();
    const options = baseOptions(false);
    options.plugins.legend.display = false;
    options.plugins.tooltip.callbacks.title = (items) => `Week of ${items[0].label}`;
    const drawn = drawChart('trendChart', {
      type: 'bar',
      data: {
        labels: weeks.map(w => w.label),
        datasets: [{ label: 'Disposed', data: weeks.map(w => w.units), backgroundColor: COLORS.disposed, borderRadius: 4, maxBarThickness: 28 }]
      },
      options
    });
    if (!drawn) document.getElementById('trendChart').closest('.ft-chart-box').classList.add('d-none');
  }

  function renderReasons() {
    const counts = {};
    summary.log.forEach(b => { const r = b.disposal_reason || 'Other'; counts[r] = (counts[r] || 0) + Number(b.quantity); });
    const total = Object.values(counts).reduce((s, n) => s + n, 0);
    const box = document.getElementById('reasonList');
    if (!total) { box.innerHTML = '<p class="small text-muted mb-0">No disposals yet.</p>'; return; }
    box.innerHTML = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([reason, units]) => `
      <div class="d-flex justify-content-between align-items-center small mb-2">
        <span>${esc(reason)}</span>
        <span class="d-flex align-items-center gap-2">
          <span class="ft-bar" style="width:90px"><span class="ft-bar-disposed" style="width:${units / total * 100}%"></span></span>
          <span class="text-muted text-end" style="min-width:5.5rem">${fmt(units)} units · ${Math.round(units / total * 100)}%</span>
        </span>
      </div>`).join('');
  }

  function filteredLog() {
    const cat = logCategory.value;
    return summary.log.filter(b => !cat || (b.product && b.product.category === cat));
  }

  function renderLog() {
    const rows = filteredLog();
    if (!rows.length) {
      logBody.innerHTML = FT.ui.emptyRow(6, 'bi-recycle', 'No disposals recorded yet.');
      return;
    }
    logBody.innerHTML = rows.map(b => `
      <tr>
        <td data-label="Date" class="text-nowrap">${FT.utils.formatDate(b.disposed_at)}</td>
        <td class="ft-cell-product">${FT.ui.productCell(b)}</td>
        <td data-label="Aisle"><span class="ft-aisle">${esc(b.aisle_code)}</span></td>
        <td data-label="Qty" class="text-end">${fmt(b.quantity)}</td>
        <td data-label="Reason">${esc(b.disposal_reason || '—')}</td>
        <td data-label="By" class="small">${esc(b.disposed_by_name || '—')}</td>
      </tr>`).join('');
  }

  document.getElementById('exportBtn').addEventListener('click', () => {
    if (!summary) return;
    const rows = filteredLog();
    if (!rows.length) { FT.ui.toast('Nothing to export.', 'info'); return; }
    const header = ['Disposed on', 'Barcode', 'Product', 'Brand', 'Category', 'Aisle', 'Quantity', 'Expiry date', 'Reason', 'Disposed by'];
    FT.utils.downloadCSV(`freshtrack-waste-log-${FT.utils.todayISO()}.csv`, header, rows.map(b => {
      const p = b.product || {};
      return [String(b.disposed_at || '').slice(0, 10), p.barcode, p.name, p.brand || '', p.category, b.aisle_code,
              b.quantity, b.expiry_date, b.disposal_reason || '', b.disposed_by_name || ''];
    }));
  });

  logCategory.addEventListener('change', renderLog);
  document.getElementById('printBtn').addEventListener('click', () => window.print());
  load();
})();
