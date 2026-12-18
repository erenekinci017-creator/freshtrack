-- =====================================================================
-- FreshTrack — RESET demo data (run before the presentation)
-- Supabase → SQL Editor → paste → Run.
--
-- What it does:
--   * deletes ALL products and batches (user accounts and roles are kept)
--   * loads a clean demo set: 16 products, 23 batches on the shelf,
--     8 disposed batches for the waste report
--   * expiry dates are relative to TODAY, so the dashboard always shows
--     Expired / Critical / Warning / Safe batches
-- Safe to run as often as you like: the result is always the same.
-- The demo batches are recorded as added by the first manager account.
-- =====================================================================

begin;

truncate table public.stock_batches, public.products restart identity;

insert into public.products (barcode, name, brand, category) values
  ('8690504000011', 'Whole Milk 1L',           'Sütaş',        'Dairy'),
  ('8690504000028', 'Strained Yogurt 500g',    'Sütaş',        'Dairy'),
  ('8690526000017', 'White Cheese 400g',       'Pınar',        'Dairy'),
  ('8690526000024', 'Ayran 300ml',             'Pınar',        'Dairy'),
  ('8692971000016', 'Whole Wheat Bread',       'Uno',          'Bakery'),
  ('8692971000023', 'Butter Croissant 6-pack', 'Uno',          'Bakery'),
  ('8690000000017', 'Simit (fresh)',           'Local Bakery', 'Bakery'),
  ('8690632000016', 'Orange Juice 1L',         'Cappy',        'Beverages'),
  ('8690632000023', 'Iced Tea Peach 1L',       'Fuse Tea',     'Beverages'),
  ('8690558000014', 'Mineral Water 6x200ml',   'Beypazarı',    'Beverages'),
  ('8690637000013', 'Penne Pasta 500g',        'Filiz',        'Packaged'),
  ('8690637000020', 'Tomato Paste 830g',       'Tat',          'Packaged'),
  ('8690637000037', 'Chocolate Wafer 6-pack',  'Ülker',        'Packaged'),
  ('8690000000024', 'Baby Spinach 250g',       'Local Farm',   'Produce'),
  ('8690000000031', 'Cherry Tomatoes 500g',    'Local Farm',   'Produce'),
  ('8690000000048', 'Strawberries 400g',       'Local Farm',   'Produce')
on conflict (barcode) do nothing;

with me as (
  select id from public.profiles where role = 'manager' order by created_at limit 1
),
rows (barcode, aisle, qty, days, status, pct, reason) as (values
  ('8690504000011', 'Dairy-A2',   24,   2, 'active',     null::int, null),
  ('8690504000011', 'Dairy-A2',   36,   9, 'active',     null, null),
  ('8690504000028', 'Dairy-A3',   18,   1, 'discounted', 30,   null),
  ('8690504000028', 'Dairy-A3',   20,  15, 'active',     null, null),
  ('8690526000017', 'Dairy-B1',   12,  -1, 'active',     null, null),
  ('8690526000017', 'Dairy-B1',   15,  21, 'active',     null, null),
  ('8690526000024', 'Dairy-A1',   48,   5, 'active',     null, null),
  ('8692971000016', 'Bakery-C1',  14,   0, 'active',     null, null),
  ('8692971000016', 'Bakery-C1',  20,   3, 'active',     null, null),
  ('8692971000023', 'Bakery-C2',  10,   6, 'active',     null, null),
  ('8690000000017', 'Bakery-C1',  30,  -2, 'active',     null, null),
  ('8690632000016', 'Bev-D1',     24,  12, 'active',     null, null),
  ('8690632000016', 'Bev-D1',     16,   4, 'active',     null, null),
  ('8690632000023', 'Bev-D2',     30,  45, 'active',     null, null),
  ('8690558000014', 'Bev-D3',     40, 120, 'active',     null, null),
  ('8690637000013', 'Pack-E1',    60, 240, 'active',     null, null),
  ('8690637000020', 'Pack-E2',    25, 180, 'active',     null, null),
  ('8690637000037', 'Pack-E3',    40,  30, 'active',     null, null),
  ('8690637000037', 'Pack-E3',    22,   8, 'active',     null, null),
  ('8690000000024', 'Produce-F1', 15,   2, 'active',     null, null),
  ('8690000000031', 'Produce-F1', 20,   5, 'active',     null, null),
  ('8690000000048', 'Produce-F2', 18,   1, 'active',     null, null),
  ('8690000000048', 'Produce-F2', 25,  10, 'active',     null, null),
  -- already disposed → fills the Waste Report
  ('8690504000011', 'Dairy-A2',    6,  -4, 'disposed',   null, 'Expired'),
  ('8690504000028', 'Dairy-A3',    4,  -9, 'disposed',   null, 'Expired'),
  ('8692971000016', 'Bakery-C1',   9,  -3, 'disposed',   null, 'Expired'),
  ('8690000000017', 'Bakery-C1',  15,  -6, 'disposed',   null, 'Expired'),
  ('8690632000016', 'Bev-D1',      3,  20, 'disposed',   null, 'Damaged packaging'),
  ('8690000000024', 'Produce-F1',  7,  -2, 'disposed',   null, 'Quality issue'),
  ('8690000000048', 'Produce-F2', 10,  -5, 'disposed',   null, 'Expired'),
  ('8690637000037', 'Pack-E3',     2,  60, 'disposed',   null, 'Damaged packaging')
)
insert into public.stock_batches
  (product_id, added_by, aisle_code, quantity, expiry_date, status, discount_percent,
   disposed_at, disposal_reason, disposed_by)
select p.id,
       (select id from me),
       r.aisle,
       r.qty,
       current_date + r.days,
       r.status,
       r.pct,
       case when r.status = 'disposed' then now() - ((abs(r.days) + 1) || ' days')::interval end,
       r.reason,
       case when r.status = 'disposed' then (select id from me) end
from rows r
join public.products p on p.barcode = r.barcode;

commit;
