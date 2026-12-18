/* FreshTrack — shared layout: page guard, navigation bar, toasts, modals and badges */
window.FT = window.FT || {};

FT.ui = (function () {
  const esc = (v) => FT.utils.escapeHtml(v);
  const FLASH_KEY = 'freshtrack.flash';

  /* ---------- page guard + navigation (FR-07) ---------- */
  async function initPage({ page, managerOnly = false }) {
    let user = null;
    try {
      user = await FT.store.getCurrentUser();
    } catch (err) {
      document.body.insertAdjacentHTML('afterbegin',
        `<div class="alert alert-danger m-3" role="alert"><i class="bi bi-wifi-off me-2"></i>${esc(err.message)}</div>`);
      return null;
    }
    if (!user) {
      window.location.replace('index.html');
      return null;
    }
    if (!user.approved) {
      await FT.store.signOut();
      flash('Your account is waiting for a manager\'s approval.', 'warning');
      window.location.replace('index.html');
      return null;
    }
    if (managerOnly && user.role !== 'manager') {
      flash('This page is available to managers only.', 'warning');
      window.location.replace('dashboard.html');
      return null;
    }
    renderNavbar(page, user);
    showFlash();
    if (user.role === 'manager') showPendingBadge();
    // Signed out in another tab → leave this page too
    FT.store.onSignedOut(() => window.location.replace('index.html'));
    return user;
  }

  /* Managers see how many sign-ups are waiting next to the Team link */
  async function showPendingBadge() {
    const n = await FT.store.countPending();
    const link = document.querySelector('#ftNav a[href="team.html"]');
    if (!n || !link || link.querySelector('.ft-pending-dot')) return;
    link.insertAdjacentHTML('beforeend',
      ` <span class="badge rounded-pill ft-pending-dot" title="${n} new sign-up${n === 1 ? '' : 's'} waiting for approval">${n}</span>`);
  }

  function renderNavbar(page, user) {
    const host = document.getElementById('app-nav');
    if (!host) return;
    const links = [
      { id: 'dashboard', href: 'dashboard.html', icon: 'bi-speedometer2', label: 'Dashboard' },
      { id: 'inventory', href: 'inventory.html', icon: 'bi-list-ul', label: 'Inventory' },
      { id: 'batch', href: 'batch.html', icon: 'bi-plus-circle', label: 'Add Batch' }
    ];
    if (user.role === 'manager') {
      links.push({ id: 'waste', href: 'waste.html', icon: 'bi-recycle', label: 'Waste Reports' });
      links.push({ id: 'team', href: 'team.html', icon: 'bi-people', label: 'Team' });
    }
    host.innerHTML = `
      <div class="ft-nav-wrap">
        <nav class="navbar navbar-expand-lg ft-navbar" aria-label="Main">
          <div class="container-fluid">
            <a class="navbar-brand d-flex align-items-center gap-2 ft-brand" href="dashboard.html">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 21c-5-2-8-6-8-11 4 0 7 2 8 5 1-3 4-5 8-5 0 5-3 9-8 11z"></path><path d="M12 15V5"></path></svg>
              FreshTrack
            </a>
            <button class="navbar-toggler" type="button" data-bs-toggle="collapse" data-bs-target="#ftNav"
                    aria-controls="ftNav" aria-expanded="false" aria-label="Toggle navigation">
              <span class="navbar-toggler-icon"></span>
            </button>
            <div class="collapse navbar-collapse" id="ftNav">
              <ul class="navbar-nav ms-lg-3 me-auto mb-2 mb-lg-0 gap-lg-1">
                ${links.map(l => `
                  <li class="nav-item">
                    <a class="nav-link ${l.id === page ? 'active' : ''}" href="${l.href}"
                       ${l.id === page ? 'aria-current="page"' : ''}>${l.label}</a>
                  </li>`).join('')}
              </ul>
              <div class="d-flex align-items-center gap-3 ft-user">
                <span><i class="bi bi-person-circle me-1" aria-hidden="true"></i>${esc(user.full_name)}
                  <span class="badge ft-role-badge ms-1">${user.role === 'manager' ? 'Manager' : 'Staff'}</span></span>
                <button class="btn btn-sm btn-outline-light px-3" id="ftSignOut" type="button">Sign out</button>
              </div>
            </div>
          </div>
        </nav>
      </div>`;
    document.getElementById('ftSignOut').addEventListener('click', async () => {
      await FT.store.signOut();
      flash('You have been signed out.', 'success');
      window.location.href = 'index.html';
    });
  }

  /* ---------- toasts & flash messages ---------- */
  function toast(message, type = 'success') {
    let zone = document.getElementById('ftToastZone');
    if (!zone) {
      zone = document.createElement('div');
      zone.id = 'ftToastZone';
      zone.className = 'toast-container position-fixed bottom-0 end-0 p-3';
      document.body.appendChild(zone);
    }
    const icons = { success: 'bi-check-circle-fill', danger: 'bi-exclamation-octagon-fill', warning: 'bi-exclamation-triangle-fill', info: 'bi-info-circle-fill' };
    const el = document.createElement('div');
    el.className = `toast ft-toast ft-toast-${type} align-items-center border-0`;
    el.setAttribute('role', type === 'danger' ? 'alert' : 'status');
    el.setAttribute('aria-live', type === 'danger' ? 'assertive' : 'polite');
    el.innerHTML = `
      <div class="d-flex">
        <div class="toast-body"><i class="bi ${icons[type] || icons.info} me-2"></i>${esc(message)}</div>
        <button type="button" class="btn-close me-2 m-auto" data-bs-dismiss="toast" aria-label="Close"></button>
      </div>`;
    zone.appendChild(el);
    if (window.bootstrap && bootstrap.Toast) {
      const t = new bootstrap.Toast(el, { delay: 3500 });
      el.addEventListener('hidden.bs.toast', () => el.remove());
      t.show();
    } else {
      el.classList.add('show');
      setTimeout(() => el.remove(), 3500);
    }
  }

  function flash(message, type = 'success') {
    try { sessionStorage.setItem(FLASH_KEY, JSON.stringify({ message, type })); } catch (e) { /* ignore */ }
  }

  function showFlash() {
    try {
      const raw = sessionStorage.getItem(FLASH_KEY);
      if (!raw) return;
      sessionStorage.removeItem(FLASH_KEY);
      const { message, type } = JSON.parse(raw);
      toast(message, type);
    } catch (e) { /* ignore */ }
  }

  /* ---------- badges & small render helpers ---------- */
  function urgencyBadge(batch) {
    const level = FT.config.urgencyLevels[batch.urgency];
    return `<span class="ft-pill ft-pill-${level.className}" title="${esc(level.label)}">
              <span class="ft-dot"></span>${esc(FT.utils.daysLabel(batch.daysLeft))}
            </span>`;
  }

  function statusBadge(batch) {
    if (batch.status === 'discounted') {
      return `<span class="badge ft-status ft-status-discounted"><i class="bi bi-tag-fill me-1"></i>${batch.discount_percent}% off</span>`;
    }
    if (batch.status === 'disposed') {
      return `<span class="badge ft-status ft-status-disposed"><i class="bi bi-trash3 me-1"></i>Disposed</span>`;
    }
    if (Number(batch.quantity) === 0) {
      return `<span class="badge ft-status ft-status-soldout"><i class="bi bi-bag-check me-1"></i>Sold out</span>`;
    }
    return `<span class="badge ft-status ft-status-active">Active</span>`;
  }

  function productThumb(product) {
    if (product && product.image_url) {
      return `<img class="ft-thumb" src="${esc(product.image_url)}" alt="" loading="lazy">`;
    }
    const icon = FT.config.categoryIcons[product && product.category] || 'bi-box';
    return `<span class="ft-thumb ft-thumb-icon" aria-hidden="true"><i class="bi ${icon}"></i></span>`;
  }

  function productCell(batch) {
    const p = batch.product || {};
    return `
      <div class="d-flex align-items-center gap-2">
        ${productThumb(p)}
        <div class="min-w-0">
          <div class="fw-semibold text-truncate">${esc(p.name)}${batch.sellFirst
            ? ` <span class="badge ft-sellfirst" title="Oldest of ${batch.sameProductCount} batches of this product on the shelf: put it in front and sell it first"><i class="bi bi-arrow-up-circle me-1"></i>Sell first</span>`
            : ''}</div>
          <div class="small text-muted">${esc(p.brand || '—')} · <span class="font-monospace">${esc(p.barcode)}</span></div>
        </div>
      </div>`;
  }

  function loadingRow(colspan, text = 'Loading…') {
    return `<tr><td colspan="${colspan}" class="text-center text-muted py-4">
              <span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>${esc(text)}</td></tr>`;
  }

  function emptyRow(colspan, icon, text) {
    return `<tr><td colspan="${colspan}" class="text-center text-muted py-5">
              <i class="bi ${icon} fs-2 d-block mb-2"></i>${esc(text)}</td></tr>`;
  }

  /* ---------- modals (discount, dispose, confirm) ---------- */
  function modal({ title, bodyHtml, confirmText, confirmClass = 'btn-success', onConfirm }) {
    const wrap = document.createElement('div');
    wrap.className = 'modal fade';
    wrap.tabIndex = -1;
    wrap.setAttribute('aria-hidden', 'true');
    wrap.innerHTML = `
      <div class="modal-dialog modal-dialog-centered">
        <form class="modal-content" novalidate>
          <div class="modal-header">
            <h2 class="modal-title fs-5">${esc(title)}</h2>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
          <div class="modal-body">${bodyHtml}<div class="text-danger small mt-2 d-none" data-error></div></div>
          <div class="modal-footer">
            <button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button>
            <button type="submit" class="btn ${confirmClass}">${esc(confirmText)}</button>
          </div>
        </form>
      </div>`;
    document.body.appendChild(wrap);
    const bsModal = new bootstrap.Modal(wrap);
    const form = wrap.querySelector('form');
    const errorBox = wrap.querySelector('[data-error]');
    const submitBtn = form.querySelector('[type="submit"]');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      submitBtn.disabled = true;
      errorBox.classList.add('d-none');
      try {
        await onConfirm(form);
        bsModal.hide();
      } catch (err) {
        errorBox.textContent = err.message;
        errorBox.classList.remove('d-none');
      } finally {
        submitBtn.disabled = false;
      }
    });
    wrap.addEventListener('hidden.bs.modal', () => wrap.remove());
    bsModal.show();
  }

  function batchSummary(batch) {
    const p = batch.product || {};
    return `<div class="ft-modal-summary mb-3">
              <div class="fw-semibold">${esc(p.name)}</div>
              <div class="small text-muted">${esc(batch.aisle_code)} · ${FT.utils.formatNumber(batch.quantity)} units · expires ${FT.utils.formatDate(batch.expiry_date)}</div>
            </div>`;
  }

  function openDiscountModal(batch, onDone) {
    const options = FT.config.discountOptions.map((p, i) => `
      <input type="radio" class="btn-check" name="percent" id="disc${p}" value="${p}" ${p === 50 ? 'checked' : ''}>
      <label class="btn btn-outline-warning" for="disc${p}">${p}%</label>`).join('');
    modal({
      title: 'Apply clearance discount',
      bodyHtml: `${batchSummary(batch)}
        <p class="mb-2 small">Choose the markdown for this batch:</p>
        <div class="d-flex flex-wrap gap-2" role="group" aria-label="Discount percentage">${options}</div>`,
      confirmText: 'Apply discount',
      confirmClass: 'btn-warning',
      onConfirm: async (form) => {
        const percent = form.querySelector('input[name="percent"]:checked').value;
        await FT.store.applyDiscount(batch.id, percent);
        toast(`${percent}% clearance discount applied to ${batch.product.name}.`, 'success');
        onDone && onDone();
      }
    });
  }

  function openDisposeModal(batch, onDone) {
    const reasons = FT.config.disposalReasons.map(r =>
      `<option value="${esc(r)}" ${r === 'Expired' && batch.daysLeft < 0 ? 'selected' : ''}>${esc(r)}</option>`).join('');
    modal({
      title: 'Dispose batch',
      bodyHtml: `${batchSummary(batch)}
        <label class="form-label small" for="disposeReason">Reason</label>
        <select class="form-select" id="disposeReason" name="reason">${reasons}</select>
        <p class="small text-muted mt-2 mb-0"><i class="bi bi-info-circle me-1"></i>The batch moves to the waste log and leaves the active inventory.</p>`,
      confirmText: 'Dispose',
      confirmClass: 'btn-danger',
      onConfirm: async (form) => {
        const reason = form.querySelector('select').value;
        await FT.store.disposeBatch(batch.id, reason);
        toast(`${batch.product.name} moved to the waste log.`, 'success');
        onDone && onDone();
      }
    });
  }

  function openDeleteModal(batch, onDone) {
    modal({
      title: 'Delete batch permanently?',
      bodyHtml: `${batchSummary(batch)}
        <p class="mb-0 small">This removes the record completely and it will not appear in waste reports. Use <strong>Dispose</strong> for spoiled stock.</p>`,
      confirmText: 'Delete permanently',
      confirmClass: 'btn-outline-danger',
      onConfirm: async () => {
        await FT.store.deleteBatch(batch.id);
        toast('Batch deleted.', 'success');
        onDone && onDone();
      }
    });
  }

  /* Action buttons used on the dashboard and inventory tables */
  function actionButtons(batch, user, { showEdit = false } = {}) {
    const isManager = user.role === 'manager';
    const canDiscount = isManager && batch.status === 'active' && batch.daysLeft >= 0 && !batch.soldOut;
    const discountTitle = !isManager ? 'Only managers can approve discounts'
      : batch.soldOut ? 'Sold out — nothing left to discount'
      : batch.status === 'discounted' ? 'Already discounted'
      : batch.daysLeft < 0 ? 'Expired stock cannot be sold' : 'Apply clearance discount';
    return `
      <div class="btn-group btn-group-sm ft-actions" role="group" aria-label="Batch actions">
        ${showEdit ? `<a class="btn btn-outline-secondary" href="batch.html?id=${batch.id}" title="Edit batch"><i class="bi bi-pencil"></i><span class="visually-hidden">Edit</span></a>` : ''}
        <button type="button" class="btn btn-outline-warning" data-action="discount" data-id="${batch.id}"
                ${canDiscount ? '' : 'disabled'} title="${esc(discountTitle)}">
          <i class="bi bi-tag"></i><span class="d-none d-lg-inline ms-1">Discount</span><span class="visually-hidden d-lg-none">Discount</span>
        </button>
        <button type="button" class="btn btn-outline-danger" data-action="dispose" data-id="${batch.id}" title="Dispose batch">
          <i class="bi bi-trash3"></i><span class="d-none d-lg-inline ms-1">Dispose</span><span class="visually-hidden d-lg-none">Dispose</span>
        </button>
        ${isManager && showEdit ? `<button type="button" class="btn btn-outline-dark" data-action="delete" data-id="${batch.id}" title="Delete permanently"><i class="bi bi-x-lg"></i><span class="visually-hidden">Delete</span></button>` : ''}
      </div>`;
  }

  /* One click handler per table for all action buttons */
  function bindActions(container, getBatchById, refresh) {
    container.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn || btn.disabled) return;
      const batch = getBatchById(Number(btn.dataset.id));
      if (!batch) return;
      if (btn.dataset.action === 'discount') openDiscountModal(batch, refresh);
      if (btn.dataset.action === 'dispose') openDisposeModal(batch, refresh);
      if (btn.dataset.action === 'delete') openDeleteModal(batch, refresh);
    });
  }

  /* Realtime + "refresh when the tab becomes visible again" for list pages.
   * Shows a small Live badge in the element with id="liveStatus". */
  function keepFresh(reload) {
    const badge = document.getElementById('liveStatus');
    if (badge) {
      badge.innerHTML = '<span class="ft-live-dot"></span>Live';
      badge.title = 'Updates automatically when a colleague changes a batch';
      badge.classList.remove('d-none');
    }
    const stop = FT.store.subscribeToBatches(reload);
    let hiddenAt = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { hiddenAt = Date.now(); return; }
      if (hiddenAt && Date.now() - hiddenAt > 30000) reload();   // back after 30+ seconds
    });
    window.addEventListener('beforeunload', stop);
  }

  return {
    keepFresh, modal,
    initPage, toast, flash, showFlash, urgencyBadge, statusBadge, productThumb, productCell,
    loadingRow, emptyRow, actionButtons, bindActions
  };
})();
