/* FreshTrack — helper functions (dates, urgency rule, formatting) */
window.FT = window.FT || {};

FT.utils = (function () {
  const DAY_MS = 24 * 60 * 60 * 1000;

  /* Today's calendar date as a UTC midnight timestamp.
   * We take the store's local calendar day (e.g. 16 Dec in Istanbul) and compare it
   * with the expiry DATE at UTC midnight, so time zones and daylight saving
   * can never shift the countdown by one day (proposal: "normalize to UTC calendar days"). */
  function todayUTC() {
    const now = new Date();
    return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  }

  function parseISODate(iso) {
    const [y, m, d] = String(iso).split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  }

  /* 'YYYY-MM-DD' for today + n days (local calendar) */
  function isoDateFromToday(n) {
    const t = new Date(todayUTC() + n * DAY_MS);
    return t.toISOString().slice(0, 10);
  }

  function todayISO() {
    return isoDateFromToday(0);
  }

  function daysLeft(expiryISO) {
    return Math.round((parseISODate(expiryISO) - todayUTC()) / DAY_MS);
  }

  /* The rule-based urgency tier (FR-06) */
  function urgencyOf(days) {
    const t = FT.config.thresholds;
    if (days < 0) return 'expired';
    if (days <= t.critical) return 'critical';
    if (days <= t.warning) return 'warning';
    return 'safe';
  }

  function daysLabel(days) {
    if (days < 0) return Math.abs(days) === 1 ? 'Expired 1 day ago' : `Expired ${Math.abs(days)} days ago`;
    if (days === 0) return 'Expires today';
    if (days === 1) return '1 day left';
    return `${days} days left`;
  }

  function formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(parseISODate(String(iso).slice(0, 10)));
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }

  function formatNumber(n) {
    return Number(n || 0).toLocaleString('en-US');
  }

  /* Escape any text before putting it into innerHTML (prevents XSS) */
  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getQueryParam(name) {
    return new URLSearchParams(window.location.search).get(name);
  }

  /* Adds daysLeft + urgency to a batch object for rendering */
  function enrichBatch(batch) {
    const days = daysLeft(batch.expiry_date);
    const soldOut = batch.status !== 'disposed' && Number(batch.quantity) === 0;
    return Object.assign({}, batch, { daysLeft: days, urgency: urgencyOf(days), soldOut });
  }

  /* Downloads rows as a CSV file that opens correctly in Excel (also with Turkish characters).
   * Semicolon separator = what Excel expects on Turkish/European systems. */
  function downloadCSV(filename, header, rows) {
    const cell = (v) => {
      const text = String(v ?? '');
      return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const lines = [header, ...rows].map(r => r.map(cell).join(';'));
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* "Sell first" (FEFO = first expired, first out): when the same product has more than one
   * batch on the shelf, the batch with the nearest expiry date should be sold first. */
  function markSellFirst(batches) {
    const groups = {};
    batches.forEach(b => {
      const onShelf = b.status !== 'disposed' && Number(b.quantity) > 0;
      const key = b.product_id ?? (b.product && (b.product.id ?? b.product.barcode));
      if (onShelf && key != null) (groups[key] = groups[key] || []).push(b);
    });
    const firstIds = new Map();
    Object.values(groups).forEach(list => {
      if (list.length < 2) return;
      const first = sortByExpiry(list)[0];
      firstIds.set(first, list.length);
    });
    return batches.map(b => firstIds.has(b)
      ? Object.assign({}, b, { sellFirst: true, sameProductCount: firstIds.get(b) })
      : Object.assign({}, b, { sellFirst: false }));
  }

  function sortByExpiry(batches) {
    return batches.slice().sort((a, b) => parseISODate(a.expiry_date) - parseISODate(b.expiry_date));
  }

  return {
    todayUTC, todayISO, isoDateFromToday, daysLeft, urgencyOf, daysLabel,
    formatDate, formatNumber, escapeHtml, getQueryParam, enrichBatch, sortByExpiry, markSellFirst, downloadCSV
  };
})();
