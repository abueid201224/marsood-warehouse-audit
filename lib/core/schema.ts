/** مخطط SQLite: الجداول والـ Views (انظر engine.ts للاستخدام). */
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS imports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_name TEXT NOT NULL,
  imported_at TEXT NOT NULL,
  row_count INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  import_id INTEGER,
  src_row INTEGER,
  order_no TEXT NOT NULL,
  order_key TEXT NOT NULL,
  invoice_no TEXT NOT NULL DEFAULT '',
  invoice_key TEXT NOT NULL DEFAULT '',
  item_code TEXT NOT NULL,
  item_key TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT '',
  item_desc TEXT NOT NULL DEFAULT '',
  qty REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lines_order ON lines(order_key, item_key);
CREATE INDEX IF NOT EXISTS idx_lines_invoice ON lines(invoice_key);
CREATE TABLE IF NOT EXISTS invoice_state (
  order_key TEXT PRIMARY KEY NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  opened_at TEXT,
  closed_at TEXT,
  posted_at TEXT,
  scanned_ref TEXT
);
CREATE TABLE IF NOT EXISTS scans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_key TEXT,
  item_key TEXT,
  code TEXT NOT NULL,
  kind TEXT NOT NULL,
  at TEXT NOT NULL,
  operator TEXT
);
CREATE INDEX IF NOT EXISTS idx_scans_order ON scans(order_key, item_key, kind);
CREATE INDEX IF NOT EXISTS idx_scans_at ON scans(at);
CREATE INDEX IF NOT EXISTS idx_scans_kind ON scans(kind, code);
CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY NOT NULL, value TEXT);
CREATE TABLE IF NOT EXISTS operators (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'operator',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  operator TEXT,
  event TEXT NOT NULL,
  ref TEXT,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at);
CREATE TABLE IF NOT EXISTS diag_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  source TEXT NOT NULL,
  message TEXT NOT NULL,
  stack TEXT
);
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
CREATE TABLE IF NOT EXISTS print_files (
  ref_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  uri TEXT NOT NULL,
  PRIMARY KEY (ref_key, kind)
);
CREATE TABLE IF NOT EXISTS count_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mode TEXT NOT NULL,
  item_code TEXT NOT NULL,
  cartons INTEGER NOT NULL DEFAULT 0,
  boxes INTEGER NOT NULL DEFAULT 0,
  loose INTEGER NOT NULL DEFAULT 0,
  pieces INTEGER NOT NULL,
  main_unit TEXT NOT NULL,
  main_qty REAL NOT NULL,
  rule_name TEXT,
  operator TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_count_item ON count_lines (mode, item_code);
CREATE TABLE IF NOT EXISTS print_jobs (
  order_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  detail TEXT,
  file_name TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (order_key, kind)
);

DROP VIEW IF EXISTS v_invoice_stats;
DROP VIEW IF EXISTS v_item_progress;
DROP VIEW IF EXISTS v_items;
DROP VIEW IF EXISTS v_orders;

-- الطلبات/الفواتير: صف لكل رقم طلب (كما في البوليصة) مع أرقام فواتيره
CREATE VIEW v_orders AS
SELECT order_key,
       MIN(order_no) AS order_no,
       group_concat(DISTINCT NULLIF(invoice_no, '')) AS invoices
FROM lines
GROUP BY order_key;

-- بنود كل طلب: تُجمع الأسطر المتكررة لنفس الكود
CREATE VIEW v_items AS
SELECT order_key, item_key,
       MIN(id) AS seq,
       MIN(item_code) AS item_code,
       group_concat(DISTINCT NULLIF(unit, '')) AS unit,
       MIN(NULLIF(item_desc, '')) AS item_desc,
       SUM(qty) AS qty
FROM lines
GROUP BY order_key, item_key;

-- تقدم كل بند: عدد المسحات المقبولة (ok + over)
CREATE VIEW v_item_progress AS
SELECT i.order_key, i.item_key, i.seq, i.item_code, i.unit, i.item_desc, i.qty,
       COALESCE(s.scanned, 0) AS scanned
FROM v_items i
LEFT JOIN (
  SELECT order_key, item_key, COUNT(*) AS scanned
  FROM scans WHERE kind IN ('ok', 'over')
  GROUP BY order_key, item_key
) s ON s.order_key = i.order_key AND s.item_key = i.item_key;

-- إحصاءات كل فاتورة
CREATE VIEW v_invoice_stats AS
SELECT o.order_key, o.order_no, o.invoices,
       COALESCE(st.status, 'new') AS status,
       st.opened_at, st.closed_at, st.posted_at,
       COUNT(p.item_key) AS item_count,
       COALESCE(SUM(p.qty), 0) AS total_qty,
       COALESCE(SUM(MIN(p.scanned, p.qty)), 0) AS done_qty,
       COALESCE(SUM(CASE WHEN p.scanned >= p.qty THEN 1 ELSE 0 END), 0) AS done_items,
       COALESCE(SUM(CASE WHEN p.scanned < p.qty THEN 1 ELSE 0 END), 0) AS short_items,
       COALESCE(SUM(CASE WHEN p.scanned > p.qty THEN 1 ELSE 0 END), 0) AS over_items,
       (SELECT COUNT(*) FROM scans x WHERE x.order_key = o.order_key AND x.kind = 'wrong') AS wrong_scans,
       (SELECT COUNT(*) FROM scans x WHERE x.order_key = o.order_key AND x.kind = 'over') AS over_scans
FROM v_orders o
LEFT JOIN invoice_state st ON st.order_key = o.order_key
LEFT JOIN v_item_progress p ON p.order_key = o.order_key
GROUP BY o.order_key;
`;
