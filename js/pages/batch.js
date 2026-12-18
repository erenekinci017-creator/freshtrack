/* FreshTrack — Add / Edit product batch (Screen C, FR-02, FR-03, FR-04) */
(async function () {
  const user = await FT.ui.initPage({ page: 'batch' });
  if (!user) return;

  const esc = FT.utils.escapeHtml;
  const form = document.getElementById('batchForm');
  const f = {
    barcode: document.getElementById('barcode'),
    name: document.getElementById('name'),
    brand: document.getElementById('brand'),
    category: document.getElementById('category'),
    aisle: document.getElementById('aisle'),
    quantity: document.getElementById('quantity'),
    expiry: document.getElementById('expiry')
  };
  const fetchBtn = document.getElementById('fetchBtn');
  const manualToggle = document.getElementById('manualToggle');
  const preview = document.getElementById('preview');
  const urgencyPreview = document.getElementById('urgencyPreview');
  const formError = document.getElementById('formError');

  const BARCODE_RE = FT.config.patterns.barcode;
  const AISLE_RE = FT.config.patterns.aisle;

  const editId = FT.utils.getQueryParam('id');
  let editing = null;          // the batch being edited (edit mode)
  let lookedUpImage = null;    // image_url returned by the barcode lookup

  FT.config.categories.forEach(c => f.category.insertAdjacentHTML('beforeend', `<option value="${esc(c)}">${esc(c)}</option>`));

  /* ---------- helpers ---------- */
  function mark(input, ok) {
    input.classList.toggle('is-invalid', !ok);
    return ok;
  }

  function setManual(on) {
    manualToggle.checked = on;
    f.name.readOnly = !on;
    f.brand.readOnly = !on;
  }

  function setPreview(state, html) {
    preview.classList.remove('is-found', 'is-missing');
    if (state) preview.classList.add(state);
    preview.innerHTML = html;
  }

  function showProductPreview(product, sourceLabel) {
    setPreview('is-found', `
      ${FT.ui.productThumb(product)}
      <div class="min-w-0">
        <div class="fw-semibold">${esc(product.name)}</div>
        <div class="small text-muted">${esc(product.brand || 'No brand')} · ${esc(product.category || 'Uncategorised')}</div>
        <div class="small text-success mt-1"><i class="bi bi-check-circle me-1"></i>${esc(sourceLabel)}</div>
      </div>`);
  }

  function updateUrgencyPreview() {
    if (!f.expiry.value) {
      urgencyPreview.className = 'ft-preview mt-4';
      urgencyPreview.innerHTML = `<span class="ft-thumb ft-thumb-icon"><i class="bi bi-hourglass-split"></i></span>
        <div class="small text-muted">The urgency tier appears here after you pick a date.</div>`;
      return;
    }
    const b = FT.utils.enrichBatch({ expiry_date: f.expiry.value });
    const level = FT.config.urgencyLevels[b.urgency];
    urgencyPreview.className = 'ft-preview mt-4 is-found';
    urgencyPreview.innerHTML = `
      <span class="ft-thumb ft-thumb-icon"><i class="bi bi-calendar-event"></i></span>
      <div>
        <div class="mb-1">${FT.ui.urgencyBadge(b)}</div>
        <div class="small text-muted">This batch will be listed as <strong>${esc(level.label)}</strong>${b.urgency === 'safe' ? '' : ' on the dashboard'}.</div>
      </div>`;
  }

  /* ---------- barcode lookup ---------- */
  async function fetchProduct() {
    const code = f.barcode.value.trim();
    formError.classList.add('d-none');
    if (!mark(f.barcode, BARCODE_RE.test(code))) {
      f.barcode.focus();
      return;
    }
    fetchBtn.disabled = true;
    fetchBtn.querySelector('.spinner-border').classList.remove('d-none');
    setPreview(null, `<span class="ft-thumb ft-thumb-icon"><span class="spinner-border spinner-border-sm"></span></span>
      <div class="small text-muted">Looking up ${esc(code)}…</div>`);
    try {
      const result = await FT.store.lookupBarcode(code);
      if (result.found) {
        const p = result.product;
        f.name.value = p.name || '';
        f.brand.value = p.brand || '';
        if (p.category && FT.config.categories.includes(p.category)) f.category.value = p.category;
        lookedUpImage = p.image_url || null;
        setManual(false);
        f.name.classList.remove('is-invalid');
        f.category.classList.remove('is-invalid');
        showProductPreview(p, result.source === 'database' ? 'Already in your product list' : 'Found on Open Food Facts');
        f.aisle.focus();
      } else {
        // Proposal mitigation: non-blocking notice + manual input fallback
        f.name.value = '';
        f.brand.value = '';
        lookedUpImage = null;
        setManual(true);
        setPreview('is-missing', `
          <span class="ft-thumb ft-thumb-icon"><i class="bi bi-question-lg"></i></span>
          <div class="small"><div class="fw-semibold">No product found for this barcode</div>
          <div class="text-muted">Local or regional item? Enter the name, brand and category manually below.</div></div>`);
        f.name.focus();
      }
    } catch (err) {
      setManual(true);
      setPreview('is-missing', `<span class="ft-thumb ft-thumb-icon"><i class="bi bi-wifi-off"></i></span>
        <div class="small">Lookup failed (${esc(err.message)}). You can enter the details manually.</div>`);
    } finally {
      fetchBtn.disabled = false;
      fetchBtn.querySelector('.spinner-border').classList.add('d-none');
    }
  }

  fetchBtn.addEventListener('click', fetchProduct);

  /* ---------- camera barcode scan (phone or laptop camera) ---------- */
  const SCANNER_SRC = 'https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js';
  const scanBtn = document.getElementById('scanBtn');
  let scannerLib = null;

  function loadScannerLib() {
    if (window.Html5Qrcode) return Promise.resolve();
    if (scannerLib) return scannerLib;
    scannerLib = new Promise((resolve, reject) => {
      const tag = document.createElement('script');
      tag.src = SCANNER_SRC;
      tag.onload = () => resolve();
      tag.onerror = () => { scannerLib = null; reject(new Error('The scanner could not be loaded. Check the internet connection or type the barcode.')); };
      document.head.appendChild(tag);
    });
    return scannerLib;
  }

  /* Short "beep" like a store scanner (Web Audio, no sound file needed) + a vibration on phones */
  let audioCtx = null;
  function primeBeep() {          // must run inside the click, browsers only allow sound after a user action
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC && !audioCtx) audioCtx = new AC();
      if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    } catch (e) { audioCtx = null; }
  }
  function beep() {
    try {
      if (audioCtx) {
        // Store-scanner style "BEEP": a bright ~2.7 kHz tone, hard attack, 170 ms,
        // pushed through a compressor so it sounds as loud as the device volume allows.
        const t = audioCtx.currentTime;
        const comp = audioCtx.createDynamicsCompressor();
        comp.threshold.value = -20; comp.knee.value = 0; comp.ratio.value = 12;
        comp.attack.value = 0; comp.release.value = 0.05;
        const master = audioCtx.createGain();
        master.gain.value = 1.6;
        comp.connect(master).connect(audioCtx.destination);

        const env = audioCtx.createGain();
        env.gain.setValueAtTime(0.0001, t);
        env.gain.linearRampToValueAtTime(1, t + 0.004);
        env.gain.setValueAtTime(1, t + 0.15);
        env.gain.linearRampToValueAtTime(0.0001, t + 0.17);
        env.connect(comp);

        [['square', 2700, 0.55], ['sine', 2700, 1], ['sine', 5400, 0.25]].forEach(([type, freq, level]) => {
          const osc = audioCtx.createOscillator();
          const g = audioCtx.createGain();
          osc.type = type;
          osc.frequency.value = freq;
          g.gain.value = level;
          osc.connect(g).connect(env);
          osc.start(t);
          osc.stop(t + 0.18);
        });
      }
      if (navigator.vibrate) navigator.vibrate(80);
    } catch (e) { /* sound is optional */ }
  }

  function openScanner() {
    primeBeep();
    const wrap = document.createElement('div');
    wrap.className = 'modal fade';
    wrap.tabIndex = -1;
    wrap.innerHTML = `
      <div class="modal-dialog modal-dialog-centered">
        <div class="modal-content">
          <div class="modal-header">
            <h2 class="modal-title fs-5">Scan barcode</h2>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
          <div class="modal-body">
            <div id="ftScanReader"></div>
            <p class="small text-muted mt-2 mb-0" data-scan-msg>Starting the camera… Hold the barcode inside the box.</p>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-light" data-bs-dismiss="modal">Cancel</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    const msg = wrap.querySelector('[data-scan-msg]');
    const bsModal = new bootstrap.Modal(wrap);
    let scanner = null;
    let done = false;

    const stop = async () => {
      if (scanner) {
        try { if (scanner.isScanning) await scanner.stop(); scanner.clear(); } catch (e) { /* already stopped */ }
        scanner = null;
      }
    };
    const fail = (text) => { msg.classList.remove('text-muted'); msg.classList.add('text-danger'); msg.textContent = text; };

    wrap.addEventListener('hidden.bs.modal', async () => { await stop(); wrap.remove(); });
    wrap.addEventListener('shown.bs.modal', async () => {
      try {
        await loadScannerLib();
        const F = window.Html5QrcodeSupportedFormats;
        scanner = new window.Html5Qrcode('ftScanReader', {
          verbose: false,
          formatsToSupport: [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E],
          experimentalFeatures: { useBarCodeDetectorIfSupported: true }
        });
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 260, height: 120 } },
          async (text) => {
            const code = String(text).trim();
            if (done || !FT.config.patterns.barcode.test(code)) return;
            done = true;
            beep();
            await stop();
            bsModal.hide();
            f.barcode.value = code;
            f.barcode.dispatchEvent(new Event('input'));
            FT.ui.toast(`Scanned ${code}`, 'success');
            fetchProduct();
          },
          () => { /* no barcode in this frame yet */ }
        );
        msg.textContent = 'Hold the barcode inside the box. It is read automatically.';
      } catch (err) {
        const text = String((err && (err.name || err.message)) || err);
        if (/NotAllowed|Permission/i.test(text)) fail('Camera permission was denied. Allow the camera in the address bar, or type the barcode.');
        else if (/NotFound|Requested device not found|no camera/i.test(text)) fail('No camera was found on this device. Type the barcode instead.');
        else if (/NotReadable/i.test(text)) fail('The camera is being used by another app. Close it and try again.');
        else fail(err && err.message ? err.message : 'The camera could not be started. Type the barcode instead.');
      }
    });
    bsModal.show();
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    scanBtn.classList.add('d-none');   // very old browser or insecure page: keep keyboard entry only
  } else {
    scanBtn.addEventListener('click', openScanner);
  }
  f.barcode.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); fetchProduct(); }   // barcode scanners send Enter
  });
  f.barcode.addEventListener('input', () => {
    f.barcode.value = f.barcode.value.replace(/\D/g, '');
    f.barcode.classList.remove('is-invalid');
    // A new barcode means the previously fetched product no longer applies
    if (!editing && !manualToggle.checked && f.name.value) {
      f.name.value = '';
      f.brand.value = '';
      lookedUpImage = null;
      setPreview(null, `<span class="ft-thumb ft-thumb-icon"><i class="bi bi-upc-scan"></i></span>
        <div class="small text-muted">Barcode changed. Press <strong>Fetch product info</strong> again.</div>`);
    }
  });
  document.querySelectorAll('[data-sample]').forEach(btn => btn.addEventListener('click', () => {
    f.barcode.value = btn.dataset.sample;
    fetchProduct();
  }));
  manualToggle.addEventListener('change', () => {
    setManual(manualToggle.checked);
    if (manualToggle.checked) f.name.focus();
  });
  f.expiry.addEventListener('change', updateUrgencyPreview);
  f.expiry.addEventListener('input', updateUrgencyPreview);
  Object.values(f).forEach(el => el.addEventListener('input', () => el.classList.remove('is-invalid')));
  f.category.addEventListener('change', () => f.category.classList.remove('is-invalid'));

  /* ---------- validation ---------- */
  function validate() {
    const todayIso = FT.utils.todayISO();
    const expiryFeedback = document.getElementById('expiryFeedback');
    let expiryOk = Boolean(f.expiry.value);
    expiryFeedback.textContent = 'Choose the expiration date.';
    if (expiryOk && !editing && f.expiry.value < todayIso) {
      expiryOk = false;
      expiryFeedback.textContent = 'A new delivery cannot already be expired.';
    }
    const qty = Number(f.quantity.value);
    const checks = [
      mark(f.barcode, BARCODE_RE.test(f.barcode.value.trim())),
      mark(f.name, f.name.value.trim().length > 0),
      mark(f.category, Boolean(f.category.value)),
      mark(f.aisle, AISLE_RE.test(f.aisle.value.trim())),
      mark(f.quantity, Number.isInteger(qty) && qty >= (editing ? 0 : 1) && qty <= 9999),   // 0 = sold out (edit only)
      mark(f.expiry, expiryOk)
    ];
    if (!f.name.value.trim() && !manualToggle.checked && !editing) {
      formError.textContent = 'Fetch the product info first, or switch on "Enter product details manually".';
      formError.classList.remove('d-none');
    }
    return checks.every(Boolean);
  }

  /* ---------- save ---------- */
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    formError.classList.add('d-none');
    if (!validate()) {
      const firstBad = form.querySelector('.is-invalid');
      if (firstBad) firstBad.focus();
      return;
    }
    const saveBtn = document.getElementById('saveBtn');
    saveBtn.disabled = true;
    saveBtn.querySelector('.spinner-border').classList.remove('d-none');

    const data = {
      barcode: f.barcode.value.trim(),
      name: f.name.value.trim(),
      brand: f.brand.value.trim() || null,
      category: f.category.value,
      image_url: lookedUpImage,
      aisle_code: f.aisle.value.trim(),
      quantity: Number(f.quantity.value),
      expiry_date: f.expiry.value
    };
    try {
      if (editing) {
        await FT.store.updateBatch(editing.id, data);
        FT.ui.flash(`${data.name} (${data.aisle_code}) updated.`, 'success');
      } else {
        await FT.store.createBatch(data);
        FT.ui.flash(`${data.quantity} × ${data.name} added to ${data.aisle_code}.`, 'success');
      }
      window.location.href = 'inventory.html';
    } catch (err) {
      formError.textContent = err.message;
      formError.classList.remove('d-none');
      saveBtn.disabled = false;
      saveBtn.querySelector('.spinner-border').classList.add('d-none');
    }
  });

  /* ---------- edit mode ---------- */
  async function loadForEdit() {
    try {
      const batch = await FT.store.getBatch(editId);
      if (batch.status === 'disposed') {
        FT.ui.flash('Disposed batches cannot be edited.', 'warning');
        window.location.replace('inventory.html');
        return;
      }
      editing = batch;
      document.title = 'Edit batch · FreshTrack';
      document.getElementById('crumb').textContent = 'Edit batch';
      document.getElementById('pageTitle').textContent = 'Edit product batch';
      document.getElementById('pageIntro').textContent = 'Update the quantity, shelf location or expiry date of this batch.';
      document.getElementById('saveLabel').textContent = 'Save changes';
      const p = batch.product || {};
      f.barcode.value = p.barcode || '';
      f.barcode.readOnly = true;
      fetchBtn.classList.add('d-none');
      scanBtn.classList.add('d-none');
      document.querySelectorAll('[data-sample]').forEach(b => b.closest('.form-text').classList.add('d-none'));
      f.name.value = p.name || '';
      f.brand.value = p.brand || '';
      f.category.value = p.category || '';
      f.aisle.value = batch.aisle_code;
      f.quantity.value = batch.quantity;
      f.quantity.min = '0';
      document.querySelector('#quantity + .invalid-feedback').textContent = 'Enter a whole number between 0 (sold out) and 9,999.';
      f.expiry.value = batch.expiry_date;
      lookedUpImage = p.image_url || null;
      showProductPreview(p, 'Editing an existing batch');
      updateUrgencyPreview();
      // Product details (name, brand, category) are shared by all batches → managers only
      if (user.role !== 'manager') {
        f.category.disabled = true;
        manualToggle.closest('.form-check').classList.add('d-none');
        document.getElementById('preview').insertAdjacentHTML('afterend',
          '<p class="small text-muted mb-3"><i class="bi bi-lock me-1"></i>Only managers can change the product name, brand or category.</p>');
      } else {
        setManual(true);
      }
    } catch (err) {
      FT.ui.flash(err.message, 'danger');
      window.location.replace('inventory.html');
    }
  }

  if (editId) {
    loadForEdit();
  } else {
    f.expiry.min = FT.utils.todayISO();
    f.barcode.focus();
  }
})();
