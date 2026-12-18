/* FreshTrack — data service (Part 2: Supabase + Open Food Facts)
 *
 * Every page talks to the data ONLY through FT.store. The function names and return
 * values are the same as in Part 1, so the page scripts barely changed.
 *
 *   Supabase Auth        → sign in / register / sign out (FR-01)
 *   Supabase PostgreSQL  → products, stock_batches, profiles (FR-02, FR-04, FR-06)
 *   Open Food Facts API  → barcode lookup (FR-03)
 *
 * Security is enforced by the database (RLS policies + triggers in sql/schema.sql);
 * the checks here only give friendlier error messages.
 */
window.FT = window.FT || {};

FT.store = (function () {
  const cfg = FT.supabaseConfig || {};
  if (!window.supabase || !cfg.url || !cfg.publishableKey) {
    console.error('FreshTrack: Supabase SDK or js/supabase-config.js is missing.');
  }
  const db = window.supabase
    ? window.supabase.createClient(cfg.url, cfg.publishableKey, {
        auth: { persistSession: true, autoRefreshToken: true }
      })
    : null;

  const OFF_URL = 'https://world.openfoodfacts.org/api/v2/product/';
  const BATCH_SELECT = `
    id, product_id, added_by, aisle_code, quantity, expiry_date, status,
    discount_percent, disposed_at, disposal_reason, disposed_by, created_at, updated_at,
    product:products ( id, barcode, name, brand, category, image_url ),
    adder:profiles!stock_batches_added_by_fkey ( full_name ),
    disposer:profiles!stock_batches_disposed_by_fkey ( full_name )`;

  let profileCache = null;   // { id, email, full_name, role, approved } of the signed-in user
  const PENDING_MESSAGE = 'Your account is waiting for a manager\'s approval. Ask your store manager to approve you on the Team page.';

  /* ---------- helpers ---------- */
  function ensureClient() {
    if (!db) throw new Error('Cannot connect to the database. Check your internet connection and js/supabase-config.js.');
  }

  /* Turns Supabase / PostgreSQL errors into short messages for the user */
  function friendly(error) {
    const msg = (error && (error.message || error.error_description)) || 'Something went wrong.';
    const map = [
      [/Invalid login credentials/i, 'Incorrect email or password.'],
      [/User already registered/i, 'An account with this email already exists.'],
      [/Email not confirmed/i, 'Please confirm your email address first (check your inbox).'],
      [/Password should be at least/i, 'Password must be at least 6 characters.'],
      [/rate limit/i, 'Too many attempts. Please wait a minute and try again.'],
      [/Only managers can apply clearance discounts/i, 'Only managers can apply clearance discounts.'],
      [/Disposed batches cannot be changed/i, 'This batch is already disposed and cannot be changed.'],
      [/row-level security/i, 'You do not have permission to do this.'],
      [/Only managers can change roles/i, 'Only managers can change roles.'],
      [/cannot remove your own manager role/i, 'You cannot remove your own manager role.'],
      [/Only managers can approve/i, 'Only managers can approve members.'],
      [/cannot remove your own access/i, 'You cannot remove your own access.'],
      [/function public\.approve_user|approve_user.*does not exist|Could not find the function/i, 'Run sql/approval.sql in Supabase first.'],
      [/aisle_code_check/i, 'Aisle code must look like Dairy-A2.'],
      [/barcode_check/i, 'Barcode must be 8 to 14 digits.'],
      [/Failed to fetch|NetworkError|Load failed/i, 'No connection to the server. Check your internet connection.'],
      [/JWT expired|invalid JWT|refresh_token/i, 'Your session has ended. Please sign in again.']
    ];
    const hit = map.find(([re]) => re.test(msg));
    return new Error(hit ? hit[1] : msg);
  }

  function check({ data, error }) {
    if (error) throw friendly(error);
    return data;
  }

  /* Supabase row → the same shape the pages used in Part 1 */
  function shapeBatch(row) {
    const out = Object.assign({}, row);
    out.added_by_name = row.adder ? row.adder.full_name : 'Unknown';
    out.disposed_by_name = row.disposer ? row.disposer.full_name : null;
    delete out.adder;
    delete out.disposer;
    return out;
  }

  async function requireUser() {
    const user = await getCurrentUser();
    if (!user) throw new Error('Your session has ended. Please sign in again.');
    return user;
  }

  async function requireManager() {
    const user = await requireUser();
    if (user.role !== 'manager') throw new Error('Only managers can do this.');
    return user;
  }

  /* ---------- authentication (FR-01) ---------- */

  /* Returns { id, email, full_name, role } or null when nobody is signed in */
  async function getCurrentUser() {
    ensureClient();
    const { data: { session } } = await db.auth.getSession();
    if (!session) {
      profileCache = null;
      return null;
    }
    if (profileCache && profileCache.id === session.user.id) return profileCache;
    const { data: profile, error } = await db
      .from('profiles').select('*').eq('id', session.user.id).maybeSingle();
    if (error) throw friendly(error);
    const role = (profile && profile.role) || 'staff';
    profileCache = {
      id: session.user.id,
      email: session.user.email,
      full_name: (profile && profile.full_name) || session.user.email,
      role,
      // New sign-ups wait until a manager approves them (sql/approval.sql). Managers are always approved.
      approved: role === 'manager' || !profile || profile.approved !== false
    };
    return profileCache;
  }

  async function signIn(email, password) {
    ensureClient();
    profileCache = null;
    check(await db.auth.signInWithPassword({ email: String(email).trim(), password }));
    const user = await getCurrentUser();
    if (user && !user.approved) {
      await signOut();
      throw new Error(PENDING_MESSAGE);
    }
    return user;
  }

  /* New accounts are always 'staff' (enforced by the handle_new_user trigger) and start unapproved.
   * Returns the user (with pending: true while it waits for a manager),
   * or null if Supabase still asks for email confirmation. */
  async function signUp({ full_name, email, password }) {
    ensureClient();
    profileCache = null;
    const data = check(await db.auth.signUp({
      email: String(email).trim(),
      password,
      options: { data: { full_name: full_name.trim() } }
    }));
    if (!data.session) return null;          // "Confirm email" is switched on in Supabase
    const user = await getCurrentUser();
    if (user && !user.approved) {
      await signOut();                        // no access until a manager approves the account
      return Object.assign({}, user, { pending: true });
    }
    return user;
  }

  async function signOut() {
    ensureClient();
    profileCache = null;
    await db.auth.signOut();
    return true;
  }

  /* ---------- barcode lookup (FR-03) ---------- */

  /* Maps Open Food Facts category tags to our 5 categories */
  function mapCategory(tags) {
    const t = (tags || []).join(' ').toLowerCase();
    if (!t) return '';
    // Order matters: the first matching rule wins
    if (/en:dairies|en:milks\b|yogurt|yoghurt|cheese|kefir|ayran|en:butters\b|en:creams\b/.test(t)) return 'Dairy';
    if (/bread|bakery|pastr|viennoiser|croissant|en:cakes\b|en:buns\b|simit/.test(t)) return 'Bakery';
    if (/beverage|en:drinks|en:waters\b|juice|soda|en:teas\b|iced-tea|coffee|nectar/.test(t)) return 'Beverages';
    if (/snack|chocolate|biscuit|cookie|confectioner|candies|pasta|sauce|cereal|canned|spread|condiment/.test(t)) return 'Packaged';
    if (/fresh-fruit|fresh-vegetable|fruits-and-vegetables|salad|herbs/.test(t)) return 'Produce';
    return 'Packaged';
  }

  async function fetchOpenFoodFacts(code) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const fields = 'product_name,product_name_en,product_name_tr,brands,image_front_small_url,image_url,categories_tags';
      const res = await fetch(`${OFF_URL}${encodeURIComponent(code)}.json?fields=${fields}`, { signal: controller.signal });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Open Food Facts returned ${res.status}`);
      const json = await res.json();
      if (json.status !== 1 || !json.product) return null;
      const p = json.product;
      const name = p.product_name || p.product_name_en || p.product_name_tr || '';
      if (!name) return null;
      return {
        barcode: code,
        name: name.trim(),
        brand: (p.brands || '').split(',')[0].trim() || null,
        category: mapCategory(p.categories_tags),
        image_url: p.image_front_small_url || p.image_url || null
      };
    } catch (err) {
      if (err.name === 'AbortError') throw new Error('Open Food Facts did not answer in time');
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  /* 1) our own products table  2) Open Food Facts  3) not found → manual entry */
  async function lookupBarcode(barcode) {
    ensureClient();
    const code = String(barcode).trim();
    const saved = check(await db.from('products').select('*').eq('barcode', code).maybeSingle());
    if (saved) return { found: true, source: 'database', product: saved };
    const fromApi = await fetchOpenFoodFacts(code);
    if (fromApi) return { found: true, source: 'openfoodfacts', product: fromApi };
    return { found: false, source: 'none', product: null };
  }

  /* ---------- batches (FR-02, FR-04) ---------- */
  async function listBatches({ includeDisposed = false } = {}) {
    ensureClient();
    let q = db.from('stock_batches').select(BATCH_SELECT).order('expiry_date', { ascending: true });
    if (!includeDisposed) q = q.neq('status', 'disposed');
    return check(await q).map(shapeBatch);
  }

  async function getBatch(id) {
    ensureClient();
    const row = check(await db.from('stock_batches').select(BATCH_SELECT).eq('id', Number(id)).maybeSingle());
    if (!row) throw new Error('Batch not found.');
    return shapeBatch(row);
  }

  /* Finds the product by barcode or creates it */
  async function findOrCreateProduct(data) {
    const existing = check(await db.from('products').select('*').eq('barcode', data.barcode).maybeSingle());
    if (existing) return existing;
    const { data: created, error } = await db.from('products').insert({
      barcode: data.barcode,
      name: data.name,
      brand: data.brand || null,
      category: data.category,
      image_url: data.image_url || null
    }).select().single();
    if (!error) return created;
    if (error.code === '23505') {   // someone else added the same barcode a moment ago
      return check(await db.from('products').select('*').eq('barcode', data.barcode).single());
    }
    throw friendly(error);
  }

  /* data: { barcode, name, brand, category, image_url, aisle_code, quantity, expiry_date } */
  async function createBatch(data) {
    ensureClient();
    await requireUser();
    const product = await findOrCreateProduct(data);
    const row = check(await db.from('stock_batches').insert({
      product_id: product.id,
      aisle_code: data.aisle_code,
      quantity: Number(data.quantity),
      expiry_date: data.expiry_date
    }).select(BATCH_SELECT).single());
    return shapeBatch(row);
  }

  /* changes: any of { aisle_code, quantity, expiry_date, name, brand, category } */
  async function updateBatch(id, changes) {
    ensureClient();
    const user = await requireUser();
    const current = await getBatch(id);
    const p = current.product || {};

    const productChanges = {};
    ['name', 'brand', 'category'].forEach(k => {
      if (changes[k] !== undefined && (changes[k] || null) !== (p[k] || null)) productChanges[k] = changes[k] || null;
    });
    if (Object.keys(productChanges).length) {
      if (user.role !== 'manager') throw new Error('Only managers can change product name, brand or category.');
      check(await db.from('products').update(productChanges).eq('id', p.id));
    }

    const batchChanges = {};
    ['aisle_code', 'expiry_date'].forEach(k => { if (changes[k] !== undefined) batchChanges[k] = changes[k]; });
    if (changes.quantity !== undefined) batchChanges.quantity = Number(changes.quantity);
    const rows = check(await db.from('stock_batches').update(batchChanges).eq('id', Number(id)).select(BATCH_SELECT));
    if (!rows.length) throw new Error('You do not have permission to change this batch.');
    return shapeBatch(rows[0]);
  }

  /* Clearance discount — managers only (also enforced by a database trigger) */
  async function applyDiscount(id, percent) {
    ensureClient();
    await requireManager();
    const rows = check(await db.from('stock_batches')
      .update({ status: 'discounted', discount_percent: Number(percent) })
      .eq('id', Number(id)).neq('status', 'disposed').select(BATCH_SELECT));
    if (!rows.length) throw new Error('This batch could not be discounted (it may already be disposed).');
    return shapeBatch(rows[0]);
  }

  /* Move a batch to the waste log — managers and staff.
   * disposed_by is filled in by the database trigger. */
  async function disposeBatch(id, reason) {
    ensureClient();
    await requireUser();
    const rows = check(await db.from('stock_batches')
      .update({ status: 'disposed', disposal_reason: reason, disposed_at: new Date().toISOString() })
      .eq('id', Number(id)).select(BATCH_SELECT));
    if (!rows.length) throw new Error('This batch could not be disposed.');
    return shapeBatch(rows[0]);
  }

  /* Permanent delete — managers only (RLS) */
  async function deleteBatch(id) {
    ensureClient();
    await requireManager();
    const rows = check(await db.from('stock_batches').delete().eq('id', Number(id)).select('id'));
    if (!rows.length) throw new Error('This batch could not be deleted.');
    return true;
  }

  /* ---------- waste summary (FR-06) — managers only ---------- */
  async function getWasteSummary() {
    ensureClient();
    await requireManager();
    const [summaryRes, logRes] = await Promise.all([
      db.rpc('category_waste_summary'),
      db.from('stock_batches').select(BATCH_SELECT).eq('status', 'disposed').order('disposed_at', { ascending: false })
    ]);
    const summaryRows = check(summaryRes) || [];
    const log = check(logRes).map(shapeBatch);
    const byCategory = FT.config.categories.map(category => {
      const r = summaryRows.find(x => x.category === category) || {};
      return {
        category,
        active_units: Number(r.active_units || 0),
        disposed_units: Number(r.disposed_units || 0),
        disposed_batches: Number(r.disposed_batches || 0)
      };
    });
    return { byCategory, log };
  }

  /* Quick stock update from the inventory table (FR-04). 0 = sold out. */
  async function updateQuantity(id, quantity) {
    ensureClient();
    await requireUser();
    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty < 0 || qty > 9999) throw new Error('Quantity must be a whole number between 0 and 9,999.');
    const rows = check(await db.from('stock_batches').update({ quantity: qty }).eq('id', Number(id)).select(BATCH_SELECT));
    if (!rows.length) throw new Error('You do not have permission to change this batch.');
    return shapeBatch(rows[0]);
  }

  /* ---------- team (FR-01: staff overview & access) — managers only ---------- */
  async function listTeam() {
    ensureClient();
    await requireManager();
    const [profilesRes, batchesRes] = await Promise.all([
      db.from('profiles').select('*').order('full_name', { ascending: true }),
      db.from('stock_batches').select('added_by, disposed_by, status, quantity')
    ]);
    const profiles = check(profilesRes);
    const batches = check(batchesRes);
    return profiles.map(p => ({
      id: p.id,
      full_name: p.full_name || '(no name)',
      email: p.email || '—',
      role: p.role,
      approved: p.role === 'manager' || p.approved !== false,
      created_at: p.created_at,
      batches_added: batches.filter(b => b.added_by === p.id).length,
      disposals: batches.filter(b => b.status === 'disposed' && b.disposed_by === p.id).length
    }));
  }

  /* Uses the set_user_role() database function, which only managers may run */
  async function setUserRole(userId, role) {
    ensureClient();
    await requireManager();
    check(await db.rpc('set_user_role', { target_user: userId, new_role: role }));
    return true;
  }

  /* Managers approve a new sign-up (approve = true) or take access away again (false).
   * Uses the approve_user() database function, which only managers may run. */
  async function approveUser(userId, approve = true) {
    ensureClient();
    await requireManager();
    check(await db.rpc('approve_user', { target_user: userId, approve }));
    return true;
  }

  /* Number of sign-ups waiting for approval (badge on the Team link). 0 if the column does not exist yet. */
  async function countPending() {
    if (!db) return 0;
    try {
      const { count, error } = await db.from('profiles').select('id', { count: 'exact', head: true }).eq('approved', false);
      return error ? 0 : (count || 0);
    } catch (e) {
      return 0;
    }
  }

  /* ---------- realtime: call back when any batch changes ---------- */
  function subscribeToBatches(callback) {
    if (!db || !db.channel) return () => {};
    let timer = null;
    const channel = db.channel('stock-batches-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_batches' }, () => {
        clearTimeout(timer);                    // several changes at once → one refresh
        timer = setTimeout(callback, 400);
      })
      .subscribe();
    return () => { clearTimeout(timer); db.removeChannel(channel); };
  }

  /* Pages can react when the session ends in another tab */
  function onSignedOut(callback) {
    if (!db) return;
    db.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        profileCache = null;
        callback();
      }
    });
  }

  return {
    getCurrentUser, signIn, signUp, signOut, onSignedOut,
    lookupBarcode,
    listBatches, getBatch, createBatch, updateBatch, updateQuantity, applyDiscount, disposeBatch, deleteBatch,
    getWasteSummary, listTeam, setUserRole, approveUser, countPending, subscribeToBatches,
    _mapCategory: mapCategory
  };
})();
