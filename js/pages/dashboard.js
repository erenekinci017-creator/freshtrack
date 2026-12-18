/* FreshTrack — Expiration dashboard (Screen B) */
(async function () {
  const user = await FT.ui.initPage({ page: 'dashboard' });
  if (!user) return;

  const esc = FT.utils.escapeHtml;
  const fmt = FT.utils.formatNumber;
  const body = document.getElementById('priorityBody');
  let batches = [];

  const firstName = (user.full_name || '').split(' ')[0];
  const hour = new Date().getHours();
  const part = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  document.getElementById('greeting').innerHTML = `${part}, <em>${esc(firstName)}</em>`;
  document.getElementById('todayLabel').textContent = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  async function load(silent = false) {
    if (!silent) body.innerHTML = FT.ui.loadingRow(6);
    try {
      const rows = await FT.store.listBatches();
      // Sold-out batches (quantity 0) are no longer on the shelf → not counted on the dashboard
      batches = FT.utils.sortByExpiry(FT.utils.markSellFirst(rows.map(FT.utils.enrichBatch)).filter(b => !b.soldOut));
      renderKpis();
      renderPriority();
      renderAisles();
    } catch (err) {
      body.innerHTML = FT.ui.emptyRow(6, 'bi-wifi-off', err.message);
    }
  }

  function renderKpis() {
    ['expired', 'critical', 'warning', 'safe'].forEach(level => {
      const list = batches.filter(b => b.urgency === level);
      const units = list.reduce((s, b) => s + b.quantity, 0);
      const key = level.charAt(0).toUpperCase() + level.slice(1);
      document.getElementById('kpi' + key).textContent = fmt(list.length);
      document.getElementById('kpi' + key + 'Units').textContent = `${list.length === 1 ? 'batch' : 'batches'} · ${fmt(units)} units`;
    });
  }

  function renderPriority() {
    const urgent = batches.filter(b => b.urgency !== 'safe');
    document.getElementById('priorityCount').textContent = `${urgent.length} batch${urgent.length === 1 ? '' : 'es'} need attention`;
    if (!urgent.length) {
      body.innerHTML = FT.ui.emptyRow(6, 'bi-emoji-smile', 'Nothing expires in the next 7 days. Shelves are healthy!');
      return;
    }
    body.innerHTML = urgent.map(b => `
      <tr class="${b.urgency === 'expired' ? 'ft-row-expired' : ''}">
        <td class="ft-cell-product">${FT.ui.productCell(b)}</td>
        <td data-label="Aisle"><span class="ft-aisle">${esc(b.aisle_code)}</span></td>
        <td data-label="Qty" class="text-end">${fmt(b.quantity)}</td>
        <td data-label="Expiry">
          <div>${FT.ui.urgencyBadge(b)}</div>
          <div class="small text-muted mt-1">${FT.utils.formatDate(b.expiry_date)}</div>
        </td>
        <td data-label="Status">${FT.ui.statusBadge(b)}</td>
        <td data-label="Actions" class="text-end">${FT.ui.actionButtons(b, user)}</td>
      </tr>`).join('');
  }

  function renderAisles() {
    const box = document.getElementById('aisleList');
    const urgent = batches.filter(b => b.urgency === 'expired' || b.urgency === 'critical');
    if (!urgent.length) {
      box.innerHTML = '<p class="text-muted small mb-0 pt-2">No aisle has expired or critical stock.</p>';
      return;
    }
    const byAisle = {};
    urgent.forEach(b => {
      const a = byAisle[b.aisle_code] || (byAisle[b.aisle_code] = { expired: 0, critical: 0 });
      a[b.urgency] += 1;
    });
    box.innerHTML = Object.entries(byAisle)
      .sort((x, y) => (y[1].expired * 10 + y[1].critical) - (x[1].expired * 10 + x[1].critical))
      .map(([aisle, c]) => `
        <div class="ft-aisle-item">
          <span class="ft-aisle">${esc(aisle)}</span>
          <span class="d-flex gap-1">
            ${c.expired ? `<span class="ft-pill ft-pill-expired">${c.expired} expired</span>` : ''}
            ${c.critical ? `<span class="ft-pill ft-pill-critical">${c.critical} critical</span>` : ''}
          </span>
        </div>`).join('');
  }

  FT.ui.bindActions(body, id => batches.find(b => b.id === id), load);
  await load();
  FT.ui.keepFresh(() => load(true));   // refresh automatically when a colleague changes a batch
})();
