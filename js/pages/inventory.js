/* FreshTrack — Inventory list
 * Search & multi-filter (FR-05), sortable columns, quick quantity update (FR-04),
 * CSV export and live refresh.
 */
(async function () {
  const user = await FT.ui.initPage({ page: 'inventory' });
  if (!user) return;

  const esc = FT.utils.escapeHtml;
  const fmt = FT.utils.formatNumber;
  const body = document.getElementById('inventoryBody');
  const els = {
    search: document.getElementById('search'),
    category: document.getElementById('category'),
    urgency: document.getElementById('urgency'),
    status: document.getElementById('status')
  };
  let batches = [];
  let visible = [];
  let sort = { key: 'expiry', dir: 'asc' };
  let editingQtyId = null;   // while a quantity is being edited, live refresh waits

  // Fill category options from config
  FT.config.categories.forEach(c => els.category.insertAdjacentHTML('beforeend', `<option value="${esc(c)}">${esc(c)}</option>`));

  // Filters and sorting can arrive in the URL, e.g. inventory.html?urgency=critical (dashboard KPI links)
  const params = new URLSearchParams(window.location.search);
  Object.keys(els).forEach(k => { if (params.get(k)) els[k].value = params.get(k); });
  if (params.get('sort')) sort = { key: params.get('sort'), dir: params.get('dir') === 'desc' ? 'desc' : 'asc' };

  async function load(silent = false) {
    if (silent && editingQtyId !== null) return;
    if (!silent) body.innerHTML = FT.ui.loadingRow(7);
    try {
      const rows = await FT.store.listBatches({ includeDisposed: true });
      batches = FT.utils.markSellFirst(rows.map(FT.utils.enrichBatch));
      render();
    } catch (err) {
      body.innerHTML = FT.ui.emptyRow(7, 'bi-wifi-off', err.message);
    }
  }

  /* ---------- filtering ---------- */
  function currentFilters() {
    return {
      search: els.search.value.trim().toLowerCase(),
      category: els.category.value,
      urgency: els.urgency.value,
      status: els.status.value
    };
  }

  function matches(b, f) {
    const p = b.product || {};
    if (f.status === 'soldout') {
      if (!b.soldOut) return false;
    } else if (f.status) {
      if (b.status !== f.status || b.soldOut) return false;
    } else if (b.status === 'disposed') {
      return false; // default view: only what is on the shelf (sold-out batches included)
    }
    if (f.category && p.category !== f.category) return false;
    if (f.urgency && b.urgency !== f.urgency) return false;
    if (f.search) {
      const text = `${p.name || ''} ${p.brand || ''} ${p.barcode || ''}`.toLowerCase();
      if (!text.includes(f.search)) return false;
    }
    return true;
  }

  /* ---------- sorting ---------- */
  const sorters = {
    name: b => (b.product && b.product.name || '').toLowerCase(),
    category: b => (b.product && b.product.category || '').toLowerCase(),
    aisle: b => (b.aisle_code || '').toLowerCase(),
    quantity: b => Number(b.quantity),
    expiry: b => b.expiry_date
  };

  function sortList(list) {
    const get = sorters[sort.key] || sorters.expiry;
    const dir = sort.dir === 'desc' ? -1 : 1;
    return list.slice().sort((a, b) => {
      const x = get(a), y = get(b);
      if (x < y) return -1 * dir;
      if (x > y) return 1 * dir;
      return a.expiry_date < b.expiry_date ? -1 : a.expiry_date > b.expiry_date ? 1 : 0;   // tie → nearest expiry first
    });
  }

  function renderSortHeaders() {
    document.querySelectorAll('th[data-sort]').forEach(th => {
      const active = th.dataset.sort === sort.key;
      th.setAttribute('aria-sort', active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none');
      const icon = th.querySelector('.bi');
      icon.className = 'bi ' + (!active ? 'bi-arrow-down-up' : sort.dir === 'asc' ? 'bi-sort-up' : 'bi-sort-down');
    });
  }

  function syncUrl(f) {
    const q = new URLSearchParams();
    Object.entries(f).forEach(([k, v]) => { if (v) q.set(k, k === 'search' ? els.search.value.trim() : v); });
    if (sort.key !== 'expiry' || sort.dir !== 'asc') { q.set('sort', sort.key); q.set('dir', sort.dir); }
    window.history.replaceState(null, '', q.toString() ? `?${q}` : window.location.pathname);
  }

  /* ---------- rendering ---------- */
  function qtyCell(b) {
    if (b.status === 'disposed') return fmt(b.quantity);
    return `<button type="button" class="ft-qty-btn" data-qty="${b.id}" title="Update quantity"
              aria-label="Quantity ${b.quantity}. Click to update">${fmt(b.quantity)}<i class="bi bi-pencil"></i></button>`;
  }

  function render() {
    const f = currentFilters();
    syncUrl(f);
    renderSortHeaders();
    visible = sortList(batches.filter(b => matches(b, f)));
    const shelfTotal = batches.filter(b => b.status !== 'disposed').length;
    document.getElementById('resultCount').textContent = f.status === 'disposed'
      ? `${visible.length} disposed batch${visible.length === 1 ? '' : 'es'} in the waste log`
      : `Showing ${visible.length} of ${shelfTotal} batches on shelf`;

    if (!visible.length) {
      body.innerHTML = FT.ui.emptyRow(7, 'bi-search', 'No batches match these filters.');
      return;
    }
    body.innerHTML = visible.map(b => {
      const disposed = b.status === 'disposed';
      const showUrgency = !disposed && !b.soldOut;
      return `
      <tr class="${showUrgency && b.urgency === 'expired' ? 'ft-row-expired' : ''}">
        <td class="ft-cell-product">${FT.ui.productCell(b)}</td>
        <td data-label="Category">${esc(b.product ? b.product.category : '—')}</td>
        <td data-label="Aisle"><span class="ft-aisle">${esc(b.aisle_code)}</span></td>
        <td data-label="Qty" class="text-end" data-qty-cell="${b.id}">${qtyCell(b)}</td>
        <td data-label="Expiry">
          <div>${showUrgency ? FT.ui.urgencyBadge(b) : '<span class="text-muted small">—</span>'}</div>
          <div class="small text-muted mt-1">${FT.utils.formatDate(b.expiry_date)}</div>
        </td>
        <td data-label="Status">${FT.ui.statusBadge(b)}${disposed ? `<div class="small text-muted mt-1">${FT.utils.formatDate(b.disposed_at)}</div>` : ''}</td>
        <td data-label="Actions" class="text-end">${disposed ? '<span class="small text-muted">In waste log</span>' : FT.ui.actionButtons(b, user, { showEdit: true })}</td>
      </tr>`;
    }).join('');
  }

  /* ---------- quick quantity update ---------- */
  function openQtyEditor(id) {
    const b = batches.find(x => x.id === id);
    const cell = body.querySelector(`[data-qty-cell="${id}"]`);
    if (!b || !cell) return;
    editingQtyId = id;
    cell.innerHTML = `
      <form class="ft-qty-edit" novalidate>
        <label class="visually-hidden" for="qty-${id}">New quantity for ${esc(b.product.name)}</label>
        <input type="number" class="form-control form-control-sm text-end" id="qty-${id}" min="0" max="9999" step="1" value="${b.quantity}">
        <button type="submit" class="btn btn-sm btn-primary" title="Save"><i class="bi bi-check-lg"></i><span class="visually-hidden">Save</span></button>
        <button type="button" class="btn btn-sm btn-light border" data-cancel title="Cancel"><i class="bi bi-x-lg"></i><span class="visually-hidden">Cancel</span></button>
      </form>`;
    const form = cell.querySelector('form');
    const input = form.querySelector('input');
    input.focus();
    input.select();

    const close = () => { editingQtyId = null; cell.innerHTML = qtyCell(b); };
    form.querySelector('[data-cancel]').addEventListener('click', close);
    input.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const value = Number(input.value);
      if (!Number.isInteger(value) || value < 0 || value > 9999) {
        input.classList.add('is-invalid');
        FT.ui.toast('Quantity must be a whole number between 0 and 9,999.', 'warning');
        return;
      }
      if (value === b.quantity) { close(); return; }
      form.querySelectorAll('button, input').forEach(el => { el.disabled = true; });
      try {
        await FT.store.updateQuantity(id, value);
        editingQtyId = null;
        FT.ui.toast(value === 0
          ? `${b.product.name} (${b.aisle_code}) marked as sold out.`
          : `${b.product.name}: quantity updated to ${fmt(value)}.`, 'success');
        await load(true);
      } catch (err) {
        FT.ui.toast(err.message, 'danger');
        form.querySelectorAll('button, input').forEach(el => { el.disabled = false; });
      }
    });
  }

  body.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-qty]');
    if (btn && editingQtyId === null) openQtyEditor(Number(btn.dataset.qty));
  });

  /* ---------- CSV export (what is on screen, in the same order) ---------- */
  document.getElementById('exportBtn').addEventListener('click', () => {
    if (!visible.length) { FT.ui.toast('Nothing to export with these filters.', 'info'); return; }
    const header = ['Barcode', 'Product', 'Brand', 'Category', 'Aisle', 'Quantity', 'Expiry date', 'Days left', 'Urgency', 'Status', 'Discount %', 'Added by'];
    const rows = visible.map(b => {
      const p = b.product || {};
      const status = b.status === 'disposed' ? 'Disposed' : b.soldOut ? 'Sold out' : b.status === 'discounted' ? 'Discounted' : 'Active';
      return [p.barcode, p.name, p.brand || '', p.category, b.aisle_code, b.quantity, b.expiry_date,
              b.status === 'disposed' ? '' : b.daysLeft, FT.config.urgencyLevels[b.urgency].short, status,
              b.discount_percent || '', b.added_by_name];
    });
    FT.utils.downloadCSV(`freshtrack-inventory-${FT.utils.todayISO()}.csv`, header, rows);
  });

  /* ---------- events ---------- */
  let searchTimer;
  els.search.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(render, 150); });
  ['category', 'urgency', 'status'].forEach(k => els[k].addEventListener('change', render));
  document.getElementById('filterForm').addEventListener('submit', e => { e.preventDefault(); render(); });
  document.getElementById('resetFilters').addEventListener('click', () => {
    Object.values(els).forEach(el => { el.value = ''; });
    sort = { key: 'expiry', dir: 'asc' };
    render();
    els.search.focus();
  });
  document.querySelectorAll('th[data-sort] .ft-sort').forEach(btn => btn.addEventListener('click', () => {
    const key = btn.closest('th').dataset.sort;
    sort = sort.key === key ? { key, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' };
    render();
  }));

  FT.ui.bindActions(body, id => batches.find(b => b.id === id), () => load(true));
  await load();
  FT.ui.keepFresh(() => load(true));
})();
