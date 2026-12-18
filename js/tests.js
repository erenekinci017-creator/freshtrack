/* FreshTrack — automated tests (open tests.html)
 * A tiny test runner: each test calls expect(actual).toBe(expected).
 * Covers FR-05/FR-06 business rules and the form validation rules.
 */
(function () {
  const U = FT.utils;
  const P = FT.config.patterns;
  const esc = U.escapeHtml;
  const suites = [];

  function suite(name, icon, fn) { suites.push({ name, icon, fn }); }

  function expect(actual) {
    return {
      toBe(expected) {
        if (actual !== expected) throw new Error(`expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
      }
    };
  }

  /* ---------- the tests ---------- */
  suite('Urgency rule (FR-06)', 'bi-alarm', (it) => {
    const cases = [[-30, 'expired'], [-1, 'expired'], [0, 'critical'], [1, 'critical'], [3, 'critical'],
                   [4, 'warning'], [7, 'warning'], [8, 'safe'], [365, 'safe']];
    cases.forEach(([days, tier]) => it(`${days} day(s) left → ${tier}`, () => expect(U.urgencyOf(days)).toBe(tier)));
    it('thresholds are 3 and 7 days', () => { expect(FT.config.thresholds.critical).toBe(3); expect(FT.config.thresholds.warning).toBe(7); });
  });

  suite('Date math (calendar days, time-zone safe)', 'bi-calendar-check', (it) => {
    [-10, -1, 0, 1, 3, 7, 30, 365].forEach(n =>
      it(`expiry ${n >= 0 ? '+' : ''}${n} days from today → daysLeft = ${n}`, () => expect(U.daysLeft(U.isoDateFromToday(n))).toBe(n)));
    it('today is formatted as YYYY-MM-DD', () => expect(/^\d{4}-\d{2}-\d{2}$/.test(U.todayISO())).toBe(true));
    it('month and year boundaries: 31 Dec → 1 Jan is 1 day', () => {
      const a = Date.UTC(2026, 11, 31), b = Date.UTC(2027, 0, 1);
      expect(Math.round((b - a) / 86400000)).toBe(1);
    });
    it('formatDate("2026-12-17") → "17 Dec 2026"', () => expect(U.formatDate('2026-12-17')).toBe('17 Dec 2026'));
    it('daysLabel(-1) → "Expired 1 day ago"', () => expect(U.daysLabel(-1)).toBe('Expired 1 day ago'));
    it('daysLabel(0) → "Expires today"', () => expect(U.daysLabel(0)).toBe('Expires today'));
    it('daysLabel(1) → "1 day left"', () => expect(U.daysLabel(1)).toBe('1 day left'));
    it('daysLabel(5) → "5 days left"', () => expect(U.daysLabel(5)).toBe('5 days left'));
  });

  suite('Batch status', 'bi-box-seam', (it) => {
    it('quantity 0 on shelf → sold out', () => expect(U.enrichBatch({ expiry_date: U.todayISO(), quantity: 0, status: 'active' }).soldOut).toBe(true));
    it('quantity 5 → not sold out', () => expect(U.enrichBatch({ expiry_date: U.todayISO(), quantity: 5, status: 'active' }).soldOut).toBe(false));
    it('disposed batch is never "sold out"', () => expect(U.enrichBatch({ expiry_date: U.todayISO(), quantity: 0, status: 'disposed' }).soldOut).toBe(false));
    it('markSellFirst flags only the oldest batch of a product with several batches on the shelf', () => {
      const list = U.markSellFirst([
        { id: 1, product_id: 7, expiry_date: '2027-01-10', quantity: 5, status: 'active' },
        { id: 2, product_id: 7, expiry_date: '2026-12-20', quantity: 5, status: 'active' },
        { id: 3, product_id: 7, expiry_date: '2026-12-01', quantity: 0, status: 'active' },     // sold out: ignored
        { id: 4, product_id: 7, expiry_date: '2026-11-01', quantity: 3, status: 'disposed' },   // disposed: ignored
        { id: 5, product_id: 9, expiry_date: '2026-12-25', quantity: 4, status: 'active' }      // only batch: no badge
      ]);
      const flagged = list.filter(b => b.sellFirst).map(b => b.id);
      expect(flagged.join(',')).toBe('2');
      expect(list.find(b => b.id === 2).sameProductCount).toBe(2);
    });

    it('sortByExpiry puts the nearest date first', () => {
      const list = U.sortByExpiry([{ expiry_date: '2027-01-05' }, { expiry_date: '2026-12-01' }, { expiry_date: '2026-12-20' }]);
      expect(list.map(b => b.expiry_date).join(',')).toBe('2026-12-01,2026-12-20,2027-01-05');
    });
  });

  suite('Form validation', 'bi-ui-checks', (it) => {
    ['8690504000011', '12345678', '5449000000996'].forEach(v => it(`barcode "${v}" is valid`, () => expect(P.barcode.test(v)).toBe(true)));
    ['1234567', '123456789012345', '12a45678', ''].forEach(v => it(`barcode "${v}" is rejected`, () => expect(P.barcode.test(v)).toBe(false)));
    ['Dairy-A2', 'Bev-D1', 'Produce-F12'].forEach(v => it(`aisle "${v}" is valid`, () => expect(P.aisle.test(v)).toBe(true)));
    ['Dairy A2', 'D-A2', 'Dairy-', 'Dairy-ABCDE'].forEach(v => it(`aisle "${v}" is rejected`, () => expect(P.aisle.test(v)).toBe(false)));
    it('email "eren@gmail.com" is valid', () => expect(P.email.test('eren@gmail.com')).toBe(true));
    it('email "eren@gmail" is rejected', () => expect(P.email.test('eren@gmail')).toBe(false));
  });

  suite('Security helpers', 'bi-shield-lock', (it) => {
    it('escapeHtml neutralises <script> tags', () => expect(esc('<script>alert(1)</script>')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;'));
    it('escapeHtml escapes quotes and &', () => expect(esc(`"a" & 'b'`)).toBe('&quot;a&quot; &amp; &#39;b&#39;'));
    it('escapeHtml turns null into an empty string', () => expect(esc(null)).toBe(''));
  });

  suite('Open Food Facts category mapping (FR-03)', 'bi-upc-scan', (it) => {
    const map = FT.store._mapCategory;
    it('Coca-Cola tags → Beverages', () => expect(map(['en:beverages', 'en:sodas', 'en:colas'])).toBe('Beverages'));
    it('Nutella tags → Packaged', () => expect(map(['en:spreads', 'en:sweet-spreads', 'en:chocolate-spreads'])).toBe('Packaged'));
    it('Yogurt tags → Dairy', () => expect(map(['en:dairies', 'en:fermented-milk-products', 'en:yogurts'])).toBe('Dairy'));
    it('Bread tags → Bakery', () => expect(map(['en:breads', 'en:white-breads'])).toBe('Bakery'));
    it('Bread with "cereals" tag → still Bakery', () => expect(map(['en:plant-based-foods', 'en:cereals-and-potatoes', 'en:breads'])).toBe('Bakery'));
    it('Milk chocolate → Packaged (not Dairy)', () => expect(map(['en:snacks', 'en:sweet-snacks', 'en:chocolates', 'en:milk-chocolates'])).toBe('Packaged'));
    it('Canned vegetables → Packaged (not Produce)', () => expect(map(['en:plant-based-foods', 'en:fruits-and-vegetables-based-foods', 'en:canned-vegetables'])).toBe('Packaged'));
    it('Fresh fruit tags → Produce', () => expect(map(['en:plant-based-foods', 'en:fresh-fruits'])).toBe('Produce'));
    it('No tags → empty (user picks the category)', () => expect(map([])).toBe(''));
  });

  /* ---------- runner ---------- */
  function run() {
    let passed = 0, failed = 0;
    const host = document.getElementById('suites');
    host.innerHTML = '';
    suites.forEach(s => {
      const rows = [];
      s.fn((name, fn) => {
        try { fn(); passed++; rows.push(`<div class="ft-test"><span class="ok">✓</span><span>${esc(name)}</span></div>`); }
        catch (err) { failed++; rows.push(`<div class="ft-test"><span class="fail">✗</span><span>${esc(name)}<br><code class="text-danger">${esc(err.message)}</code></span></div>`); }
      });
      host.insertAdjacentHTML('beforeend', `
        <section class="col-lg-6">
          <div class="ft-card h-100">
            <div class="ft-card-header"><h2><i class="bi ${s.icon} me-1 text-success"></i>${esc(s.name)}</h2><span class="small text-muted">${rows.length} tests</span></div>
            <div class="ft-card-body py-2">${rows.join('')}</div>
          </div>
        </section>`);
    });
    const total = passed + failed;
    document.getElementById('summary').innerHTML = failed
      ? `<span class="ft-pill ft-pill-expired fs-6"><span class="ft-dot"></span>${failed} failed</span><span>${passed} of ${total} tests passed</span>`
      : `<span class="ft-pill ft-pill-safe fs-6"><span class="ft-dot"></span>All ${total} tests passed</span><span class="text-muted small">${new Date().toLocaleTimeString('en-GB')}</span>`;
    document.title = `${failed ? '✗' : '✓'} ${passed}/${total} · FreshTrack tests`;
  }

  document.getElementById('runBtn').addEventListener('click', run);
  run();
})();
