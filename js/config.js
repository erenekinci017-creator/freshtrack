/* FreshTrack — shared configuration
 * Every page loads this file first. All other scripts read their settings from FT.config.
 */
window.FT = window.FT || {};

FT.config = {
  appName: 'FreshTrack',

  // Product categories committed in the proposal (FR-05)
  categories: ['Dairy', 'Bakery', 'Beverages', 'Packaged', 'Produce'],

  // Urgency rule from the proposal:
  // daysLeft < 0 → Expired | 0–3 → Critical | 4–7 → Warning | > 7 → Safe
  thresholds: { critical: 3, warning: 7 },

  urgencyLevels: {
    expired:  { label: 'Expired',        short: 'Expired',  className: 'expired'  },
    critical: { label: 'Critical (≤3d)', short: 'Critical', className: 'critical' },
    warning:  { label: 'Warning (≤7d)',  short: 'Warning',  className: 'warning'  },
    safe:     { label: 'Safe',           short: 'Safe',     className: 'safe'     }
  },

  batchStatuses: {
    active:     { label: 'Active' },
    discounted: { label: 'Discounted' },
    disposed:   { label: 'Disposed' }
  },

  // Form rules — the database (sql/schema.sql) checks the same patterns
  patterns: {
    barcode: /^\d{8,14}$/,                       // EAN-8 … EAN-14, digits only
    aisle: /^[A-Za-z]{2,15}-[A-Za-z0-9]{1,4}$/,   // Area-Shelf, e.g. Dairy-A2
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  },

  discountOptions: [20, 30, 50, 70],
  disposalReasons: ['Expired', 'Damaged packaging', 'Quality issue', 'Recalled'],

  // Bootstrap Icons used for each category
  categoryIcons: {
    Dairy: 'bi-cup-straw',
    Bakery: 'bi-basket',
    Beverages: 'bi-cup-hot',
    Packaged: 'bi-box-seam',
    Produce: 'bi-flower1'
  },

  // Part 1 used browser storage; from Part 2 on the data lives in Supabase.
  dataSource: 'supabase'
};
