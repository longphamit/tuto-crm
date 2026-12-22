import csv
import io
import json
import mimetypes
import os
import re
import sqlite3
import sys
import unicodedata
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

from seed_data import SEED_ITEMS, SEED_TRANSACTIONS
from xlsx_parser import parse_xlsx_bytes

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(BASE_DIR, "static")
DB_PATH = os.path.join(BASE_DIR, "warehouse.db")


def strip_accents(text: str) -> str:
    if not text:
        return ""
    text = text.replace("đ", "d").replace("Đ", "D")
    nfkd = unicodedata.normalize("NFKD", text)
    return "".join(ch for ch in nfkd if not unicodedata.combining(ch)).lower()


def _extract_m_size(text_norm: str):
    m = re.search(r"\bm(\d+(?:\.\d+)?)\b", text_norm)
    if not m:
        m = re.search(r"\bm(\d+(?:\.\d+)?)x", text_norm)
    if m:
        try:
            return float(m.group(1))
        except ValueError:
            return None
    return None


# Real warehouse floorplan layout matching user's diagram (12 racks, 799 bins)
WAREHOUSE_RACKS = [
    {"id": "A1", "label": "Kệ A1 (5×1)", "rows": 5, "cols": 1, "zone": "Tường trên trái", "desc": "Hàng lớn / Máy trạm / Thiết bị HH"},
    {"id": "A2", "label": "Kệ A2 (4×5)", "rows": 4, "cols": 5, "zone": "Tường trái trên", "desc": "Bản lề, Khóa, Tay nắm, Kẹp"},
    {"id": "A3", "label": "Kệ A3 (12×20)", "rows": 12, "cols": 20, "zone": "Tường trái dưới", "desc": "Bulong Inox & Bulong Pake"},
    {"id": "B1", "label": "Kệ B1 (3×4)", "rows": 3, "cols": 4, "zone": "Cạnh A3 trên", "desc": "Vòng bi, Phớt, Lò xo, Giảm chấn"},
    {"id": "B2", "label": "Kệ B2 (3×4)", "rows": 3, "cols": 4, "zone": "Cạnh A3 dưới", "desc": "Khớp nối, Cùm, Ống, Khí nén"},
    {"id": "C1", "label": "Kệ C1 (10×14)", "rows": 10, "cols": 14, "zone": "Dãy giữa trái trên", "desc": "Bulong Thép đen & Mạ kẽm"},
    {"id": "C2", "label": "Kệ C2 (10×10)", "rows": 10, "cols": 10, "zone": "Dãy giữa trái dưới", "desc": "Lục giác chìm, Vít, Ốc, Ty ren"},
    {"id": "D1", "label": "Kệ D1 (10×14)", "rows": 10, "cols": 14, "zone": "Dãy giữa phải trên", "desc": "Tán & Lông đền (Inox / Thép)"},
    {"id": "D2", "label": "Kệ D2 (10×10)", "rows": 10, "cols": 10, "zone": "Dãy giữa phải dưới", "desc": "Rivet, Đinh tán, Chốt, Phe, Tắc kê"},
    {"id": "E1", "label": "Kệ E1 (5×1)", "rows": 5, "cols": 1, "zone": "Tường phải trên 1", "desc": "Kho Công Cụ Dụng Cụ (CCDC)"},
    {"id": "E2", "label": "Kệ E2 (5×1)", "rows": 5, "cols": 1, "zone": "Tường phải trên 2", "desc": "NVL - Kho hàng gửi gia công"},
    {"id": "E3", "label": "Kệ E3 (4×5)", "rows": 4, "cols": 5, "zone": "Tường phải dưới", "desc": "Vật tư nội bộ, Đóng gói & Thiết bị điện"},
]
RACK_BY_ID = {r["id"]: r for r in WAREHOUSE_RACKS}


def _pick_rack_id(code: str, name: str, warehouse: str, category: str = "") -> str:
    c = (code or "").strip().upper()
    n = strip_accents(name or "")
    wh = strip_accents(warehouse or "")
    cat = (category or "").strip().upper()

    if cat == "DV" or c.startswith("DV") or c in ("CPMH", "LPXD", "THUEMAYVITINH"):
        return "DV"
    if "gia cong" in wh:
        return "E2"
    if "cong cu" in wh or cat == "CCDC" or c.startswith("CC"):
        return "E1"
    if "noi bo" in wh or (cat == "NVL" and not c.startswith("VT")):
        return "E3"

    is_inox = "inox" in n or "sus" in n
    if "bulong" in n or "bu long" in n:
        return "A3" if is_inox else "C1"
    if any(k in n for k in ("luc giac chim", "luc giac tru", "vit ", "oc ", "ty ren", "guzong")):
        return "C2"
    if n.startswith("tan ") or "dai oc" in n or "con tan" in n or "long den" in n or "vong dem" in n:
        return "D1"
    if any(k in n for k in ("rivet", "dinh tan", "chot ", "then ", "phe ", "ren cay", "tac ke")):
        return "D2"
    if any(k in n for k in ("ban le", "khoa ", "tay nam", "cam kep", "kep gai", "chong cua")):
        return "A2"
    if any(k in n for k in ("vong bi", "o bi", "phot ", "giam chan", "lo xo", "gioang", "goi do", "bac dan", "con truot", "thanh truot", "puli", "cu roa")):
        return "B1"
    if any(k in n for k in ("khop noi", "cum ", "ma ni", "vu mo", "clamp", "co de", "mang xong", "nut bit", "cut noi", "van ", "xi lanh", "dau noi nhanh")):
        return "B2"
    if any(k in n for k in ("dell", "laptop", "workstation", "bo mach")):
        return "A1"
    return "E3"


def generate_bin_location(code: str, name: str, warehouse: str, category: str = "", slot_index: int = None) -> str:
    """
    Assign a real floorplan bin coordinate '<RackID>-T<row>-O<col>' (e.g. 'C1-T02-O05')
    within the exact dimensions (rows x cols) of the user's 12-rack warehouse layout.
    """
    rack_id = _pick_rack_id(code, name, warehouse, category)
    if rack_id == "DV":
        return "DV-PhiVatLy"

    rack = RACK_BY_ID[rack_id]
    total_cells = rack["rows"] * rack["cols"]
    if slot_index is None:
        # Deterministic hash from SKU code so single-item imports stay stable
        digits = "".join(ch for ch in (code or "") if ch.isdigit())
        seed_num = int(digits) if digits else sum(ord(ch) for ch in (code or "X"))
        slot = seed_num % total_cells
    else:
        slot = slot_index % total_cells

    row = (slot // rack["cols"]) + 1
    col = (slot % rack["cols"]) + 1
    return f"{rack_id}-T{row:02d}-O{col:02d}"


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    conn = get_db()
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE TABLE IF NOT EXISTS items (
            code TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            name_norm TEXT NOT NULL,
            item_type TEXT DEFAULT '',
            category TEXT DEFAULT '',
            unit TEXT DEFAULT 'Cái',
            stock REAL DEFAULT 0,
            min_stock REAL DEFAULT 10,
            warehouse TEXT DEFAULT '',
            bin_location TEXT DEFAULT '',
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_items_name_norm ON items(name_norm);
        CREATE INDEX IF NOT EXISTS idx_items_warehouse ON items(warehouse);
        CREATE INDEX IF NOT EXISTS idx_items_bin ON items(bin_location);

        CREATE TABLE IF NOT EXISTS transactions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            item_code TEXT NOT NULL,
            tx_type TEXT NOT NULL CHECK(tx_type IN ('IN', 'OUT')),
            quantity REAL NOT NULL,
            tx_date TEXT NOT NULL,
            partner TEXT DEFAULT '',
            note TEXT DEFAULT '',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(item_code) REFERENCES items(code) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_tx_item_date ON transactions(item_code, tx_date DESC, id DESC);

        CREATE TABLE IF NOT EXISTS orders (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            order_code TEXT UNIQUE NOT NULL,
            customer TEXT DEFAULT '',
            order_date TEXT NOT NULL,
            note TEXT DEFAULT '',
            status TEXT DEFAULT 'PENDING' CHECK(status IN ('PENDING', 'FULFILLED')),
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            fulfilled_at TEXT DEFAULT NULL
        );

        CREATE TABLE IF NOT EXISTS order_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            order_id INTEGER NOT NULL,
            item_code TEXT NOT NULL,
            quantity REAL NOT NULL,
            FOREIGN KEY(order_id) REFERENCES orders(id) ON DELETE CASCADE,
            FOREIGN KEY(item_code) REFERENCES items(code)
        );

        CREATE TABLE IF NOT EXISTS bin_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            bin_location TEXT NOT NULL,
            item_code TEXT NOT NULL,
            action TEXT NOT NULL,
            quantity REAL DEFAULT 0,
            tx_date TEXT NOT NULL,
            note TEXT DEFAULT '',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_bin_logs_bin ON bin_logs(bin_location, id DESC);

        CREATE TABLE IF NOT EXISTS receipts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            receipt_code TEXT UNIQUE NOT NULL,
            supplier TEXT DEFAULT '',
            receipt_date TEXT NOT NULL,
            reference_no TEXT DEFAULT '',
            note TEXT DEFAULT '',
            status TEXT DEFAULT 'PENDING' CHECK(status IN ('PENDING', 'COMPLETED')),
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            completed_at TEXT DEFAULT NULL
        );

        CREATE TABLE IF NOT EXISTS receipt_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            receipt_id INTEGER NOT NULL,
            item_code TEXT NOT NULL,
            quantity REAL NOT NULL,
            target_bin TEXT DEFAULT '',
            FOREIGN KEY(receipt_id) REFERENCES receipts(id) ON DELETE CASCADE,
            FOREIGN KEY(item_code) REFERENCES items(code)
        );

        CREATE TABLE IF NOT EXISTS purchase_orders (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            po_code TEXT UNIQUE NOT NULL,
            supplier TEXT DEFAULT '',
            requester TEXT DEFAULT '',
            po_date TEXT NOT NULL,
            expected_date TEXT DEFAULT '',
            note TEXT DEFAULT '',
            audit_note TEXT DEFAULT '',
            status TEXT DEFAULT 'PENDING_AUDIT' CHECK(status IN ('PENDING_AUDIT', 'APPROVED', 'CONVERTED', 'REJECTED')),
            receipt_id INTEGER DEFAULT NULL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            approved_at TEXT DEFAULT NULL
        );

        CREATE TABLE IF NOT EXISTS purchase_order_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            po_id INTEGER NOT NULL,
            item_code TEXT NOT NULL,
            quantity REAL NOT NULL,
            FOREIGN KEY(po_id) REFERENCES purchase_orders(id) ON DELETE CASCADE,
            FOREIGN KEY(item_code) REFERENCES items(code)
        );

        CREATE TABLE IF NOT EXISTS order_stage_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            order_id INTEGER NOT NULL,
            stage TEXT NOT NULL,
            note TEXT DEFAULT '',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(order_id) REFERENCES orders(id) ON DELETE CASCADE
        );
        """
    )
    # Safe migration for orders delivery tracking columns
    existing_cols = {r[1] for r in cur.execute("PRAGMA table_info(orders)").fetchall()}
    if "delivery_stage" not in existing_cols:
        cur.execute("ALTER TABLE orders ADD COLUMN delivery_stage TEXT DEFAULT 'PENDING_EXPORT'")
        cur.execute("UPDATE orders SET delivery_stage = 'HANDED_TO_SHIPPER' WHERE status = 'FULFILLED'")
    if "shipper_name" not in existing_cols:
        cur.execute("ALTER TABLE orders ADD COLUMN shipper_name TEXT DEFAULT ''")
    if "tracking_code" not in existing_cols:
        cur.execute("ALTER TABLE orders ADD COLUMN tracking_code TEXT DEFAULT ''")
    if "due_date" not in existing_cols:
        cur.execute("ALTER TABLE orders ADD COLUMN due_date TEXT DEFAULT ''")
        # Backfill existing orders: due_date = order_date + 3 days
        cur.execute("UPDATE orders SET due_date = date(order_date, '+3 days') WHERE (due_date IS NULL OR TRIM(due_date) = '') AND order_date != ''")
    if "expected_export_date" not in existing_cols:
        cur.execute("ALTER TABLE orders ADD COLUMN expected_export_date TEXT DEFAULT ''")
        cur.execute("UPDATE orders SET expected_export_date = date(order_date, '+1 days') WHERE (expected_export_date IS NULL OR TRIM(expected_export_date) = '') AND order_date != ''")

    # Safe migration for pricing & revenue columns
    item_cols = {r[1] for r in cur.execute("PRAGMA table_info(items)").fetchall()}
    if "cost_price" not in item_cols:
        cur.execute("ALTER TABLE items ADD COLUMN cost_price REAL DEFAULT 0")
    if "sale_price" not in item_cols:
        cur.execute("ALTER TABLE items ADD COLUMN sale_price REAL DEFAULT 0")
    oi_cols = {r[1] for r in cur.execute("PRAGMA table_info(order_items)").fetchall()}
    if "unit_price" not in oi_cols:
        cur.execute("ALTER TABLE order_items ADD COLUMN unit_price REAL DEFAULT 0")
    pi_cols = {r[1] for r in cur.execute("PRAGMA table_info(purchase_order_items)").fetchall()}
    if "unit_price" not in pi_cols:
        cur.execute("ALTER TABLE purchase_order_items ADD COLUMN unit_price REAL DEFAULT 0")
    conn.commit()

    count = cur.execute("SELECT COUNT(*) FROM items").fetchone()[0]
    if count == 0:
        for row in SEED_ITEMS:
            code, name, item_type, category, unit, stock, min_stock, warehouse, bin_loc = row
            cur.execute(
                """
                INSERT OR IGNORE INTO items
                (code, name, name_norm, item_type, category, unit, stock, min_stock, warehouse, bin_location)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    code,
                    name,
                    strip_accents(f"{code} {name} {bin_loc} {warehouse}"),
                    item_type,
                    category,
                    unit,
                    float(stock),
                    float(min_stock),
                    warehouse,
                    bin_loc,
                ),
            )
        for tx in SEED_TRANSACTIONS:
            item_code, tx_type, qty, tx_date, partner, note = tx
            cur.execute(
                """
                INSERT INTO transactions (item_code, tx_type, quantity, tx_date, partner, note)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (item_code, tx_type, float(qty), tx_date, partner, note),
            )
        conn.commit()

    # Backfill sensible default VND prices for items & order_items that have 0 price
    zero_price_items = cur.execute("SELECT code, name, category FROM items WHERE sale_price <= 0 OR cost_price <= 0").fetchall()
    for it in zero_price_items:
        n = strip_accents(it["name"] or "")
        if "workstation" in n or "dell precision" in n:
            sp = 22500000
        elif "laptop" in n or "zbook" in n:
            sp = 26500000
        elif "man hinh" in n:
            sp = 3200000
        elif "o cung" in n or "ultrastar" in n:
            sp = 3800000
        elif "may han" in n:
            sp = 1650000
        elif "the nho" in n:
            sp = 350000
        elif "bien dong" in n or "cam bien" in n or "xi lanh" in n:
            sp = 280000
        elif "ban le" in n or "khoa " in n or "tay nam" in n or "vong bi" in n:
            sp = 65000
        elif "bulong" in n or "bu long" in n or "ty ren" in n:
            sp = 4500
        elif "luc giac" in n or "vit " in n or "tac ke" in n:
            sp = 2500
        elif "tan " in n or "long den" in n or "rivet" in n or "phe " in n:
            sp = 1500
        else:
            sp = 35000
        cp = round(sp * 0.72)
        cur.execute(
            "UPDATE items SET sale_price = CASE WHEN sale_price <= 0 THEN ? ELSE sale_price END, cost_price = CASE WHEN cost_price <= 0 THEN ? ELSE cost_price END WHERE code = ?",
            (sp, cp, it["code"]),
        )
    cur.execute(
        """
        UPDATE order_items
        SET unit_price = COALESCE((SELECT sale_price FROM items WHERE items.code = order_items.item_code), 0)
        WHERE unit_price <= 0
        """
    )
    conn.commit()
    conn.close()


def compute_status(stock: float, min_stock: float):
    if stock < 0:
        return "negative", round(abs(stock) + max(min_stock, 0), 2)
    if stock == 0:
        return "zero", round(max(min_stock, 1), 2)
    if min_stock > 0 and stock < min_stock:
        return "low", round(min_stock - stock, 2)
    return "ok", 0.0


def enrich_items_with_tx(conn, rows):
    if not rows:
        return []
    codes = [r["code"] for r in rows]
    placeholders = ",".join("?" for _ in codes)

    tx_rows = conn.execute(
        f"""
        SELECT item_code, tx_type, quantity, tx_date, partner, note
        FROM transactions
        WHERE item_code IN ({placeholders})
        ORDER BY tx_date DESC, id DESC
        """,
        codes,
    ).fetchall()

    tx_summary = {}
    for t in tx_rows:
        c = t["item_code"]
        info = tx_summary.setdefault(
            c,
            {
                "total_in": 0.0,
                "total_out": 0.0,
                "last_in_qty": None,
                "last_in_date": None,
                "last_out_qty": None,
                "last_out_date": None,
                "tx_count": 0,
            },
        )
        info["tx_count"] += 1
        if t["tx_type"] == "IN":
            info["total_in"] += t["quantity"]
            if info["last_in_date"] is None:
                info["last_in_qty"] = t["quantity"]
                info["last_in_date"] = t["tx_date"]
        else:
            info["total_out"] += t["quantity"]
            if info["last_out_date"] is None:
                info["last_out_qty"] = t["quantity"]
                info["last_out_date"] = t["tx_date"]

    result = []
    for r in rows:
        d = dict(r)
        st, shortage = compute_status(d["stock"], d["min_stock"])
        d["status"] = st
        d["shortage_qty"] = shortage
        d["is_short"] = st in ("negative", "zero", "low")
        info = tx_summary.get(
            d["code"],
            {
                "total_in": 0.0,
                "total_out": 0.0,
                "last_in_qty": None,
                "last_in_date": None,
                "last_out_qty": None,
                "last_out_date": None,
                "tx_count": 0,
            },
        )
        d.update(info)
        d.pop("name_norm", None)
        result.append(d)
    return result


class WarehouseHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        sys.stdout.write(f"[{datetime.now().strftime('%H:%M:%S')}] {format % args}\n")

    def _send_json(self, data, status=200):
        payload = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(payload)

    def _read_json(self):
        length = int(self.headers.get("Content-Length", 0))
        raw = self.rfile.read(length) if length > 0 else b"{}"
        return json.loads(raw.decode("utf-8"))

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)

        if path == "/api/stats":
            return self.handle_stats()
        if path == "/api/dashboard":
            return self.handle_dashboard()
        if path == "/api/reports/manager":
            return self.handle_manager_report(qs)
        if path == "/api/items":
            return self.handle_list_items(qs)
        if path.startswith("/api/items/"):
            code = unquote(path[len("/api/items/"):])
            return self.handle_get_item(code)
        if path == "/api/transactions":
            return self.handle_list_transactions(qs)
        if path == "/api/bins":
            return self.handle_bins()
        if path == "/api/bins/empty":
            return self.handle_empty_bins(qs)
        if path.startswith("/api/bins/") and path.endswith("/history"):
            bin_code = unquote(path[len("/api/bins/"):-len("/history")])
            return self.handle_bin_history(bin_code)
        if path == "/api/orders":
            return self.handle_list_orders()
        if path.startswith("/api/orders/"):
            order_id = path[len("/api/orders/"):]
            return self.handle_get_order(order_id)
        if path == "/api/receipts":
            return self.handle_list_receipts()
        if path.startswith("/api/receipts/"):
            receipt_id = path[len("/api/receipts/"):]
            return self.handle_get_receipt(receipt_id)
        if path == "/api/purchase-orders":
            return self.handle_list_pos()
        if path.startswith("/api/purchase-orders/"):
            po_id = path[len("/api/purchase-orders/"):]
            return self.handle_get_po(po_id)
        if path == "/api/export-csv":
            return self.handle_export_csv()

        return self.serve_static(path)

    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)

        if path == "/api/items":
            return self.handle_create_item()
        if path == "/api/transactions":
            return self.handle_create_transaction()
        if path == "/api/bins/auto-generate":
            overwrite = qs.get("overwrite", ["true"])[0].lower() == "true"
            return self.handle_auto_generate_bins(overwrite)
        if path == "/api/bins/assign":
            return self.handle_bin_assign()
        if path == "/api/orders":
            return self.handle_create_order()
        if path.startswith("/api/orders/") and path.endswith("/fulfill"):
            order_id = path[len("/api/orders/"):-len("/fulfill")]
            return self.handle_fulfill_order(order_id)
        if path.startswith("/api/orders/") and path.endswith("/stage"):
            order_id = path[len("/api/orders/"):-len("/stage")]
            return self.handle_update_order_stage(order_id)
        if path == "/api/receipts":
            return self.handle_create_receipt()
        if path.startswith("/api/receipts/") and path.endswith("/complete"):
            receipt_id = path[len("/api/receipts/"):-len("/complete")]
            return self.handle_complete_receipt(receipt_id)
        if path == "/api/purchase-orders":
            return self.handle_create_po()
        if path == "/api/purchase-orders/check":
            return self.handle_check_po_item()
        if path.startswith("/api/purchase-orders/") and path.endswith("/approve"):
            po_id = path[len("/api/purchase-orders/"):-len("/approve")]
            return self.handle_approve_po(po_id)
        if path.startswith("/api/purchase-orders/") and path.endswith("/reject"):
            po_id = path[len("/api/purchase-orders/"):-len("/reject")]
            return self.handle_reject_po(po_id)
        if path.startswith("/api/purchase-orders/") and path.endswith("/convert-receipt"):
            po_id = path[len("/api/purchase-orders/"):-len("/convert-receipt")]
            return self.handle_convert_po_to_receipt(po_id)
        if path == "/api/import-xlsx":
            mode = qs.get("mode", ["merge"])[0]
            return self.handle_import_xlsx(mode)

        self._send_json({"error": "Not found"}, 404)

    def do_PUT(self):
        parsed = urlparse(self.path)
        path = parsed.path
        if path.startswith("/api/items/"):
            code = unquote(path[len("/api/items/"):])
            return self.handle_update_item(code)
        m_rec_item = re.match(r"^/api/receipts/(\d+)/items/(\d+)$", path)
        if m_rec_item:
            return self.handle_update_receipt_item_bin(int(m_rec_item.group(1)), int(m_rec_item.group(2)))
        m_po_item = re.match(r"^/api/purchase-orders/(\d+)/items/(\d+)$", path)
        if m_po_item:
            return self.handle_update_po_item_qty(int(m_po_item.group(1)), int(m_po_item.group(2)))
        self._send_json({"error": "Not found"}, 404)

    def do_DELETE(self):
        parsed = urlparse(self.path)
        path = parsed.path
        if path.startswith("/api/items/"):
            code = unquote(path[len("/api/items/"):])
            return self.handle_delete_item(code)
        if path.startswith("/api/transactions/"):
            tx_id = path[len("/api/transactions/"):]
            return self.handle_delete_transaction(tx_id)
        if path.startswith("/api/orders/"):
            order_id = path[len("/api/orders/"):]
            return self.handle_delete_order(order_id)
        if path.startswith("/api/receipts/"):
            receipt_id = path[len("/api/receipts/"):]
            return self.handle_delete_receipt(receipt_id)
        if path.startswith("/api/purchase-orders/"):
            po_id = path[len("/api/purchase-orders/"):]
            return self.handle_delete_po(po_id)
        self._send_json({"error": "Not found"}, 404)

    def serve_static(self, path):
        if path == "/" or path == "":
            rel = "index.html"
        else:
            rel = path.lstrip("/")
        safe_path = os.path.normpath(os.path.join(STATIC_DIR, rel))
        if not safe_path.startswith(STATIC_DIR) or not os.path.isfile(safe_path):
            # SPA fallback: serve index.html for clean client-side routes (e.g. /sales-orders, /sales-orders/83)
            _, ext = os.path.splitext(rel)
            if not ext:
                safe_path = os.path.join(STATIC_DIR, "index.html")
            else:
                self.send_error(404, "File not found")
                return
        ctype, _ = mimetypes.guess_type(safe_path)
        if not ctype:
            ctype = "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
            ctype += "; charset=utf-8"
        with open(safe_path, "rb") as f:
            content = f.read()
        if safe_path == os.path.join(STATIC_DIR, "index.html"):
            html_text = content.decode("utf-8")

            def _resolve_include(match):
                inc_rel = match.group(1).strip().lstrip("/")
                inc_path = os.path.normpath(os.path.join(STATIC_DIR, inc_rel))
                if inc_path.startswith(STATIC_DIR) and os.path.isfile(inc_path):
                    with open(inc_path, "r", encoding="utf-8") as inc_f:
                        return inc_f.read()
                return match.group(0)

            html_text = re.sub(r"<!--\s*@include\s+([^\s]+)\s*-->", _resolve_include, html_text)
            # Auto cache-bust /app.js and /styles.css by file mtime (bypasses Cloudflare & browser cache on every deploy)
            for asset in ("styles.css", "app.js"):
                asset_path = os.path.join(STATIC_DIR, asset)
                if os.path.isfile(asset_path):
                    ver = int(os.path.getmtime(asset_path))
                    html_text = html_text.replace(f'/{asset}"', f'/{asset}?v={ver}"')
            content = html_text.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def handle_stats(self):
        conn = get_db()
        rows = conn.execute("SELECT stock, min_stock, warehouse, bin_location FROM items").fetchall()
        tx_count = conn.execute("SELECT COUNT(*) FROM transactions").fetchone()[0]
        warehouses = {}
        counts = {"total": len(rows), "negative": 0, "zero": 0, "low": 0, "ok": 0, "assigned_bins": 0}
        for r in rows:
            st, _ = compute_status(r["stock"], r["min_stock"])
            counts[st] += 1
            if r["bin_location"] and r["bin_location"].strip():
                counts["assigned_bins"] += 1
            wh = r["warehouse"] or "Chưa phân kho"
            warehouses[wh] = warehouses.get(wh, 0) + 1
        counts["shortage_total"] = counts["negative"] + counts["zero"] + counts["low"]
        counts["out_of_stock"] = counts["negative"] + counts["zero"]
        counts["tx_count"] = tx_count
        counts["pending_orders"] = conn.execute(
            "SELECT COUNT(*) FROM orders WHERE status = 'PENDING'"
        ).fetchone()[0]
        counts["pending_receipts"] = conn.execute(
            "SELECT COUNT(*) FROM receipts WHERE status = 'PENDING'"
        ).fetchone()[0]
        counts["waiting_restock"] = counts["shortage_total"]
        counts["warehouses"] = [
            {"name": k, "count": v}
            for k, v in sorted(warehouses.items(), key=lambda x: -x[1])
        ]
        conn.close()
        self._send_json(counts)

    def handle_dashboard(self):
        conn = get_db()
        rows = conn.execute("SELECT * FROM items").fetchall()
        counts = {
            "total": len(rows),
            "negative": 0,
            "zero": 0,
            "low": 0,
            "ok": 0,
            "assigned_bins": 0,
        }
        out_items = []
        restock_items = []
        wh_map = {}

        for r in rows:
            st, shortage = compute_status(r["stock"], r["min_stock"])
            counts[st] += 1
            if r["bin_location"] and r["bin_location"].strip():
                counts["assigned_bins"] += 1

            wh = r["warehouse"] or "Chưa phân kho"
            w = wh_map.setdefault(wh, {"name": wh, "total": 0, "short": 0, "out": 0})
            w["total"] += 1
            if st in ("negative", "zero"):
                w["out"] += 1
                w["short"] += 1
                out_items.append({
                    "code": r["code"],
                    "name": r["name"],
                    "unit": r["unit"],
                    "stock": r["stock"],
                    "min_stock": r["min_stock"],
                    "bin_location": r["bin_location"],
                    "warehouse": wh,
                    "status": st,
                    "shortage_qty": shortage,
                })
            elif st == "low":
                w["short"] += 1

            if st in ("negative", "zero", "low"):
                restock_items.append({
                    "code": r["code"],
                    "name": r["name"],
                    "unit": r["unit"],
                    "stock": r["stock"],
                    "min_stock": r["min_stock"],
                    "bin_location": r["bin_location"],
                    "warehouse": wh,
                    "status": st,
                    "shortage_qty": shortage,
                })

        out_items.sort(key=lambda x: x["stock"])
        restock_items.sort(key=lambda x: (-x["shortage_qty"], x["stock"]))

        pending_order_rows = conn.execute(
            "SELECT * FROM orders WHERE status = 'PENDING' ORDER BY id DESC LIMIT 10"
        ).fetchall()
        pending_orders_list = [self._build_order_payload(conn, r) for r in pending_order_rows]
        pending_orders_count = conn.execute(
            "SELECT COUNT(*) FROM orders WHERE status = 'PENDING'"
        ).fetchone()[0]
        fulfilled_orders_count = conn.execute(
            "SELECT COUNT(*) FROM orders WHERE status = 'FULFILLED'"
        ).fetchone()[0]
        conn.close()

        self._send_json({
            "kpis": {
                "total": counts["total"],
                "out_of_stock": counts["negative"] + counts["zero"],
                "negative": counts["negative"],
                "zero": counts["zero"],
                "low": counts["low"],
                "ok": counts["ok"],
                "waiting_restock": counts["negative"] + counts["zero"] + counts["low"],
                "pending_orders": pending_orders_count,
                "fulfilled_orders": fulfilled_orders_count,
                "assigned_bins": counts["assigned_bins"],
            },
            "out_of_stock_items": out_items[:12],
            "waiting_restock_items": restock_items[:12],
            "pending_orders": pending_orders_list,
            "warehouses": sorted(wh_map.values(), key=lambda x: -x["total"]),
        })

    def handle_manager_report(self, qs):
        import calendar
        from datetime import timedelta

        now = datetime.now()
        today_str = qs.get("date", [now.strftime("%Y-%m-%d")])[0].strip() or now.strftime("%Y-%m-%d")
        try:
            today_dt = datetime.strptime(today_str, "%Y-%m-%d")
        except ValueError:
            today_dt = now
            today_str = now.strftime("%Y-%m-%d")

        period_key = qs.get("period", ["this_month"])[0].strip() or "this_month"
        month_param = qs.get("month", [""])[0].strip()

        if period_key == "today":
            period_start_dt = today_dt
            period_end_dt = today_dt
            period_label = f"Hôm nay ({today_dt.strftime('%d/%m/%Y')})"
            month_str = today_dt.strftime("%Y-%m")
        elif period_key == "this_week":
            period_start_dt = today_dt - timedelta(days=today_dt.weekday())
            period_end_dt = period_start_dt + timedelta(days=6)
            period_label = f"Tuần này ({period_start_dt.strftime('%d/%m')} – {period_end_dt.strftime('%d/%m/%Y')})"
            month_str = today_dt.strftime("%Y-%m")
        elif period_key == "last_week":
            this_mon = today_dt - timedelta(days=today_dt.weekday())
            period_start_dt = this_mon - timedelta(days=7)
            period_end_dt = this_mon - timedelta(days=1)
            period_label = f"Tuần trước ({period_start_dt.strftime('%d/%m')} – {period_end_dt.strftime('%d/%m/%Y')})"
            month_str = period_start_dt.strftime("%Y-%m")
        elif period_key == "last_month":
            first_this = today_dt.replace(day=1)
            last_prev = first_this - timedelta(days=1)
            period_start_dt = last_prev.replace(day=1)
            period_end_dt = last_prev
            month_str = period_start_dt.strftime("%Y-%m")
            period_label = f"Tháng trước ({period_start_dt.strftime('%m/%Y')})"
        elif period_key == "custom_month" and re.match(r"^\d{4}-\d{2}$", month_param):
            y_c, m_c = map(int, month_param.split("-"))
            d_c = calendar.monthrange(y_c, m_c)[1]
            period_start_dt = datetime(y_c, m_c, 1)
            period_end_dt = datetime(y_c, m_c, d_c)
            month_str = month_param
            period_label = f"Tháng {m_c:02d}/{y_c}"
        else:
            period_key = "this_month"
            y_c, m_c = today_dt.year, today_dt.month
            d_c = calendar.monthrange(y_c, m_c)[1]
            period_start_dt = datetime(y_c, m_c, 1)
            period_end_dt = datetime(y_c, m_c, d_c)
            month_str = f"{y_c}-{m_c:02d}"
            period_label = f"Tháng này ({m_c:02d}/{y_c})"

        year_num, month_num = map(int, month_str.split("-"))
        days_in_month = calendar.monthrange(year_num, month_num)[1]
        month_start = period_start_dt.strftime("%Y-%m-%d")
        month_end = period_end_dt.strftime("%Y-%m-%d")

        conn = get_db()

        # 1. Inventory snapshot
        item_rows = conn.execute(
            "SELECT code, name, unit, stock, min_stock, warehouse, bin_location, cost_price, sale_price FROM items ORDER BY code ASC"
        ).fetchall()

        inventory_value = 0.0
        for _ir in item_rows:
            _st = float(_ir["stock"] or 0)
            if _st > 0:
                inventory_value += _st * float(_ir["cost_price"] or 0)

        inv = {
            "total_products": len(item_rows),
            "total_positive_units": 0.0,
            "net_units": 0.0,
            "negative_count": 0,
            "zero_count": 0,
            "out_of_stock_count": 0,
            "low_stock_count": 0,
            "need_restock_count": 0,
            "suggested_restock_units": 0.0,
            "ok_count": 0,
        }

        wh_map = {}
        occupied_bins = {}
        rack_stats = {
            rk["id"]: {
                "id": rk["id"],
                "label": rk["label"],
                "desc": rk["desc"],
                "total_cells": rk["rows"] * rk["cols"],
                "used_bins": set(),
                "item_count": 0,
                "total_units": 0.0,
            }
            for rk in WAREHOUSE_RACKS
        }

        # Incoming pending receipts map per item_code
        incoming_rows = conn.execute(
            """
            SELECT r.id AS receipt_id, r.receipt_code, r.supplier, r.receipt_date, r.reference_no, r.note,
                   ri.item_code, ri.quantity, ri.target_bin,
                   i.name AS item_name, i.unit, i.stock AS current_stock, i.bin_location, i.warehouse
            FROM receipts r
            JOIN receipt_items ri ON ri.receipt_id = r.id
            LEFT JOIN items i ON i.code = ri.item_code
            WHERE r.status = 'PENDING'
            ORDER BY r.receipt_date ASC, r.id DESC
            """
        ).fetchall()

        incoming_by_code = {}
        incoming_items = []
        pending_receipt_ids = set()
        incoming_total_qty = 0.0
        for r in incoming_rows:
            d = dict(r)
            qty = float(d["quantity"] or 0)
            incoming_total_qty += qty
            pending_receipt_ids.add(d["receipt_id"])
            incoming_by_code[d["item_code"]] = incoming_by_code.get(d["item_code"], 0.0) + qty
            d["dest_bin"] = (d["target_bin"] or "").strip() or (d["bin_location"] or "").strip()
            d["item_name"] = d["item_name"] or d["item_code"]
            d["unit"] = d["unit"] or "Cái"
            d["current_stock"] = float(d["current_stock"] or 0)
            incoming_items.append(d)

        restock_list = []
        for r in item_rows:
            stock = float(r["stock"] or 0)
            min_stock = float(r["min_stock"] or 0)
            st, shortage = compute_status(stock, min_stock)

            inv["net_units"] += stock
            if stock > 0:
                inv["total_positive_units"] += stock

            if st == "negative":
                inv["negative_count"] += 1
            elif st == "zero":
                inv["zero_count"] += 1
            elif st == "low":
                inv["low_stock_count"] += 1
            else:
                inv["ok_count"] += 1

            if st in ("negative", "zero", "low"):
                inv["need_restock_count"] += 1
                inv["suggested_restock_units"] += shortage
                restock_list.append({
                    "code": r["code"],
                    "name": r["name"],
                    "unit": r["unit"] or "Cái",
                    "warehouse": r["warehouse"] or "Chưa phân kho",
                    "bin_location": r["bin_location"] or "",
                    "stock": stock,
                    "min_stock": min_stock,
                    "status": st,
                    "shortage_qty": shortage,
                    "incoming_qty": round(incoming_by_code.get(r["code"], 0.0), 2),
                })

            wh = r["warehouse"] or "Chưa phân kho"
            w = wh_map.setdefault(wh, {
                "warehouse": wh,
                "item_count": 0,
                "total_units": 0.0,
                "need_restock": 0,
                "month_in": 0.0,
                "month_out": 0.0,
            })
            w["item_count"] += 1
            if stock > 0:
                w["total_units"] += stock
            if st in ("negative", "zero", "low"):
                w["need_restock"] += 1

            bin_loc = (r["bin_location"] or "").strip()
            if bin_loc:
                occupied_bins[bin_loc] = occupied_bins.get(bin_loc, 0) + 1
                rk_prefix = bin_loc.split("-")[0].strip()
                if rk_prefix in rack_stats:
                    rack_stats[rk_prefix]["used_bins"].add(bin_loc)
                    rack_stats[rk_prefix]["item_count"] += 1
                    if stock > 0:
                        rack_stats[rk_prefix]["total_units"] += stock

        inv["out_of_stock_count"] = inv["negative_count"] + inv["zero_count"]
        inv["total_positive_units"] = round(inv["total_positive_units"], 2)
        inv["net_units"] = round(inv["net_units"], 2)
        inv["suggested_restock_units"] = round(inv["suggested_restock_units"], 2)

        status_rank = {"negative": 0, "zero": 1, "low": 2}
        restock_list.sort(key=lambda x: (status_rank.get(x["status"], 9), x["stock"], -x["shortage_qty"]))

        # 2. Today's transactions
        today_rows = conn.execute(
            """
            SELECT tx_type, COUNT(*) AS cnt, COALESCE(SUM(quantity), 0) AS qty
            FROM transactions
            WHERE tx_date = ?
            GROUP BY tx_type
            """,
            (today_str,),
        ).fetchall()
        today_stats = {"date": today_str, "in_qty": 0.0, "in_count": 0, "out_qty": 0.0, "out_count": 0}
        for tr in today_rows:
            if tr["tx_type"] == "IN":
                today_stats["in_qty"] = round(float(tr["qty"]), 2)
                today_stats["in_count"] = int(tr["cnt"])
            elif tr["tx_type"] == "OUT":
                today_stats["out_qty"] = round(float(tr["qty"]), 2)
                today_stats["out_count"] = int(tr["cnt"])
        today_stats["net_qty"] = round(today_stats["in_qty"] - today_stats["out_qty"], 2)

        # 3. Monthly transactions (totals, daily series, top movers, warehouse in/out)
        month_txs = conn.execute(
            """
            SELECT t.item_code, t.tx_type, t.quantity, t.tx_date,
                   i.name AS item_name, i.unit, i.warehouse, i.bin_location, i.stock
            FROM transactions t
            LEFT JOIN items i ON i.code = t.item_code
            WHERE t.tx_date >= ? AND t.tx_date <= ?
            """,
            (month_start, month_end),
        ).fetchall()

        month_stats = {"month": month_str, "in_qty": 0.0, "in_count": 0, "out_qty": 0.0, "out_count": 0}
        daily_map = {
            f"{month_str}-{d:02d}": {"day": d, "date": f"{month_str}-{d:02d}", "in_qty": 0.0, "out_qty": 0.0}
            for d in range(1, days_in_month + 1)
        }
        top_in_map = {}
        top_out_map = {}
        active_out_codes = set()

        for t in month_txs:
            qty = float(t["quantity"] or 0)
            wh = t["warehouse"] or "Chưa phân kho"
            d_entry = daily_map.get(t["tx_date"])
            if t["tx_type"] == "IN":
                month_stats["in_qty"] += qty
                month_stats["in_count"] += 1
                if d_entry:
                    d_entry["in_qty"] += qty
                if wh in wh_map:
                    wh_map[wh]["month_in"] += qty
                entry = top_in_map.setdefault(t["item_code"], {
                    "code": t["item_code"],
                    "name": t["item_name"] or t["item_code"],
                    "unit": t["unit"] or "Cái",
                    "bin_location": t["bin_location"] or "",
                    "qty": 0.0,
                    "tx_count": 0,
                })
                entry["qty"] += qty
                entry["tx_count"] += 1
            elif t["tx_type"] == "OUT":
                month_stats["out_qty"] += qty
                month_stats["out_count"] += 1
                active_out_codes.add(t["item_code"])
                if d_entry:
                    d_entry["out_qty"] += qty
                if wh in wh_map:
                    wh_map[wh]["month_out"] += qty
                entry = top_out_map.setdefault(t["item_code"], {
                    "code": t["item_code"],
                    "name": t["item_name"] or t["item_code"],
                    "unit": t["unit"] or "Cái",
                    "bin_location": t["bin_location"] or "",
                    "qty": 0.0,
                    "tx_count": 0,
                })
                entry["qty"] += qty
                entry["tx_count"] += 1

        month_stats["in_qty"] = round(month_stats["in_qty"], 2)
        month_stats["out_qty"] = round(month_stats["out_qty"], 2)
        month_stats["net_qty"] = round(month_stats["in_qty"] - month_stats["out_qty"], 2)
        month_stats["out_product_count"] = len(active_out_codes)
        month_stats["in_product_count"] = len(top_in_map)

        daily_series = []
        for d in range(1, days_in_month + 1):
            e = daily_map[f"{month_str}-{d:02d}"]
            e["in_qty"] = round(e["in_qty"], 2)
            e["out_qty"] = round(e["out_qty"], 2)
            daily_series.append(e)

        # 3b. 12-month comparison series for the selected year
        year_start = f"{year_num}-01-01"
        year_end = f"{year_num}-12-31"
        year_rows = conn.execute(
            """
            SELECT substr(tx_date, 1, 7) AS ym, tx_type, COALESCE(SUM(quantity), 0) AS qty
            FROM transactions
            WHERE tx_date >= ? AND tx_date <= ?
            GROUP BY ym, tx_type
            """,
            (year_start, year_end),
        ).fetchall()
        ym_map = {
            f"{year_num}-{m:02d}": {"month_num": m, "ym": f"{year_num}-{m:02d}", "label": f"T{m}", "in_qty": 0.0, "out_qty": 0.0}
            for m in range(1, 13)
        }
        for yr in year_rows:
            entry = ym_map.get(yr["ym"])
            if entry:
                if yr["tx_type"] == "IN":
                    entry["in_qty"] = round(float(yr["qty"]), 2)
                elif yr["tx_type"] == "OUT":
                    entry["out_qty"] = round(float(yr["qty"]), 2)
        monthly_series = [ym_map[f"{year_num}-{m:02d}"] for m in range(1, 13)]

        # 3c. 12-month Sales Orders vs Purchase Orders count comparison
        ym_ord_map = {
            f"{year_num}-{m:02d}": {"month_num": m, "ym": f"{year_num}-{m:02d}", "label": f"T{m}", "sales_orders": 0, "purchase_orders": 0}
            for m in range(1, 13)
        }
        for sr in conn.execute(
            "SELECT substr(order_date, 1, 7) AS ym, COUNT(*) AS cnt FROM orders WHERE order_date >= ? AND order_date <= ? GROUP BY ym",
            (year_start, year_end),
        ).fetchall():
            if sr["ym"] in ym_ord_map:
                ym_ord_map[sr["ym"]]["sales_orders"] = int(sr["cnt"])
        for pr in conn.execute(
            "SELECT substr(po_date, 1, 7) AS ym, COUNT(*) AS cnt FROM purchase_orders WHERE po_date >= ? AND po_date <= ? GROUP BY ym",
            (year_start, year_end),
        ).fetchall():
            if pr["ym"] in ym_ord_map:
                ym_ord_map[pr["ym"]]["purchase_orders"] = int(pr["cnt"])
        monthly_orders_series = [ym_ord_map[f"{year_num}-{m:02d}"] for m in range(1, 13)]

        top_in = sorted(top_in_map.values(), key=lambda x: -x["qty"])[:10]
        top_out = sorted(top_out_map.values(), key=lambda x: -x["qty"])[:10]
        for x in top_in:
            x["qty"] = round(x["qty"], 2)
        for x in top_out:
            x["qty"] = round(x["qty"], 2)

        # 4. Pending outgoing orders (including orders with out-of-stock or waiting-for-restock items)
        pending_ord_rows = conn.execute(
            """
            SELECT o.id, o.order_code, o.customer, o.order_date, o.note,
                   oi.item_code, oi.quantity,
                   i.name AS item_name, i.unit, i.stock, i.min_stock
            FROM orders o
            JOIN order_items oi ON oi.order_id = o.id
            LEFT JOIN items i ON i.code = oi.item_code
            WHERE o.status = 'PENDING'
            ORDER BY o.id DESC
            """
        ).fetchall()
        pending_orders_map = {}
        pending_order_qty = 0.0
        short_order_lines = 0
        for po in pending_ord_rows:
            oid = po["id"]
            ord_entry = pending_orders_map.setdefault(oid, {
                "id": oid,
                "order_code": po["order_code"],
                "customer": po["customer"],
                "order_date": po["order_date"],
                "note": po["note"] or "",
                "total_lines": 0,
                "total_qty": 0.0,
                "out_of_stock_lines": 0,
                "waiting_restock_lines": 0,
                "has_incoming_match": False,
                "issues": [],
            })
            ord_entry["total_lines"] += 1
            q = float(po["quantity"] or 0)
            ord_entry["total_qty"] = round(ord_entry["total_qty"] + q, 2)
            st_val = float(po["stock"] or 0)
            min_val = float(po["min_stock"] or 0)
            inc_val = round(incoming_by_code.get(po["item_code"], 0.0), 2)
            pending_order_qty += q

            is_out = st_val <= 0
            is_short_for_order = st_val < q
            is_low_stock = min_val > 0 and st_val < min_val
            is_waiting = is_short_for_order or is_low_stock or inc_val > 0

            if is_out:
                ord_entry["out_of_stock_lines"] += 1
            if is_short_for_order:
                short_order_lines += 1
            if is_waiting:
                ord_entry["waiting_restock_lines"] += 1
            if inc_val > 0:
                ord_entry["has_incoming_match"] = True

            if is_out or is_short_for_order or is_waiting:
                reason = "Hết hàng" if is_out else ("Thiếu tồn cho đơn" if is_short_for_order else "Đang chờ nhập")
                ord_entry["issues"].append({
                    "item_code": po["item_code"],
                    "item_name": po["item_name"] or po["item_code"],
                    "unit": po["unit"] or "Cái",
                    "order_qty": q,
                    "stock": st_val,
                    "missing_qty": round(max(0.0, q - max(st_val, 0.0)), 2),
                    "incoming_qty": inc_val,
                    "reason": reason,
                })

        blocked_orders = [
            o for o in pending_orders_map.values()
            if o["out_of_stock_lines"] > 0 or o["waiting_restock_lines"] > 0
        ]
        orders_with_out_of_stock = sum(1 for o in blocked_orders if o["out_of_stock_lines"] > 0)
        orders_waiting_restock = sum(1 for o in blocked_orders if o["waiting_restock_lines"] > 0)
        pending_order_ids = set(pending_orders_map.keys())

        # 4b. Order counts by delivery stage (5 stages)
        stage_defs = [
            ("PENDING_EXPORT", "Chờ xuất kho"),
            ("HANDED_TO_SHIPPER", "Đã giao shipper"),
            ("IN_TRANSIT", "Đang vận chuyển"),
            ("DELIVERED", "Đã giao tới người nhận"),
            ("COMPLETED", "Hoàn thành"),
        ]
        stage_counts = {k: {"stage": k, "label": lbl, "order_count": 0, "total_qty": 0.0} for k, lbl in stage_defs}
        all_ord_stage_rows = conn.execute(
            """
            SELECT o.id, o.order_code, o.customer, o.order_date, o.note, o.status,
                   o.delivery_stage, o.shipper_name, o.tracking_code,
                   COUNT(oi.id) AS total_lines,
                   COALESCE(SUM(oi.quantity), 0) AS qty
            FROM orders o
            LEFT JOIN order_items oi ON oi.order_id = o.id
            GROUP BY o.id
            ORDER BY o.id DESC
            LIMIT 100
            """
        ).fetchall()
        all_orders_summary = []
        for r in all_ord_stage_rows:
            st_key = r["delivery_stage"] or ("HANDED_TO_SHIPPER" if r["status"] == "FULFILLED" else "PENDING_EXPORT")
            if st_key in stage_counts:
                stage_counts[st_key]["order_count"] += 1
                stage_counts[st_key]["total_qty"] = round(stage_counts[st_key]["total_qty"] + float(r["qty"] or 0), 2)
            p_info = pending_orders_map.get(r["id"])
            all_orders_summary.append({
                "id": r["id"],
                "order_code": r["order_code"],
                "customer": r["customer"],
                "order_date": r["order_date"],
                "note": r["note"] or "",
                "status": r["status"],
                "delivery_stage": st_key,
                "shipper_name": r["shipper_name"] or "",
                "tracking_code": r["tracking_code"] or "",
                "total_lines": int(r["total_lines"] or 0),
                "total_qty": round(float(r["qty"] or 0), 2),
                "out_of_stock_lines": p_info["out_of_stock_lines"] if p_info else 0,
                "waiting_restock_lines": p_info["waiting_restock_lines"] if p_info else 0,
            })
        order_stages = [stage_counts[k] for k, _ in stage_defs]

        # 4c. Financial & Revenue summary (Doanh thu, Lợi nhuận gộp, Giá trị nhập, Top khách hàng)
        ord_fin_rows = conn.execute(
            """
            SELECT o.id, o.order_code, o.customer, o.order_date, o.status, o.delivery_stage,
                   oi.item_code, oi.quantity,
                   COALESCE(NULLIF(oi.unit_price, 0), i.sale_price, 0) AS unit_price,
                   COALESCE(i.cost_price, 0) AS cost_price
            FROM orders o
            JOIN order_items oi ON oi.order_id = o.id
            LEFT JOIN items i ON i.code = oi.item_code
            """
        ).fetchall()

        month_revenue = 0.0
        fulfilled_revenue = 0.0
        pending_revenue = 0.0
        today_revenue = 0.0
        month_cogs = 0.0
        blocked_order_ids = {o["id"] for o in blocked_orders}
        blocked_orders_revenue = 0.0
        stage_revenue = {k: 0.0 for k, _ in stage_defs}
        customer_rev_map = {}
        order_amount_map = {}
        ym_rev_map = {
            f"{year_num}-{m:02d}": {"month_num": m, "ym": f"{year_num}-{m:02d}", "label": f"T{m}", "revenue": 0.0, "order_ids": set()}
            for m in range(1, 13)
        }

        for fr in ord_fin_rows:
            qty = float(fr["quantity"] or 0)
            rev = qty * float(fr["unit_price"] or 0)
            cogs = qty * float(fr["cost_price"] or 0)
            oid = fr["id"]
            order_amount_map[oid] = order_amount_map.get(oid, 0.0) + rev
            ord_ym = (fr["order_date"] or "")[:7]
            if ord_ym in ym_rev_map:
                ym_rev_map[ord_ym]["revenue"] += rev
                ym_rev_map[ord_ym]["order_ids"].add(oid)
            st_key = fr["delivery_stage"] or ("HANDED_TO_SHIPPER" if fr["status"] == "FULFILLED" else "PENDING_EXPORT")
            if st_key in stage_revenue:
                stage_revenue[st_key] += rev
            if oid in blocked_order_ids:
                blocked_orders_revenue += rev
            if fr["order_date"] == today_str:
                today_revenue += rev
            if (fr["order_date"] or "").startswith(month_str):
                month_revenue += rev
                month_cogs += cogs
                if fr["status"] == "FULFILLED":
                    fulfilled_revenue += rev
                else:
                    pending_revenue += rev
                cust = fr["customer"] or "Khách lẻ"
                c_ent = customer_rev_map.setdefault(cust, {"customer": cust, "order_ids": set(), "total_qty": 0.0, "revenue": 0.0})
                c_ent["order_ids"].add(oid)
                c_ent["total_qty"] += qty
                c_ent["revenue"] += rev

        for st_obj in order_stages:
            st_obj["total_amount"] = round(stage_revenue.get(st_obj["stage"], 0.0), 0)
        for bo in blocked_orders:
            bo["total_amount"] = round(order_amount_map.get(bo["id"], 0.0), 0)
        for ao in all_orders_summary:
            ao["total_amount"] = round(order_amount_map.get(ao["id"], 0.0), 0)

        top_customers = sorted(
            [
                {
                    "customer": v["customer"],
                    "order_count": len(v["order_ids"]),
                    "total_qty": round(v["total_qty"], 2),
                    "revenue": round(v["revenue"], 0),
                }
                for v in customer_rev_map.values()
            ],
            key=lambda x: -x["revenue"],
        )[:8]

        month_in_cost_row = conn.execute(
            """
            SELECT COALESCE(SUM(t.quantity * COALESCE(i.cost_price, 0)), 0) AS val
            FROM transactions t
            LEFT JOIN items i ON i.code = t.item_code
            WHERE t.tx_type = 'IN' AND t.tx_date >= ? AND t.tx_date <= ?
            """,
            (month_start, month_end),
        ).fetchone()
        month_purchase_cost = round(float(month_in_cost_row["val"] or 0), 0) if month_in_cost_row else 0.0

        incoming_val_row = conn.execute(
            """
            SELECT COALESCE(SUM(ri.quantity * COALESCE(i.cost_price, 0)), 0) AS val
            FROM receipts r
            JOIN receipt_items ri ON ri.receipt_id = r.id
            LEFT JOIN items i ON i.code = ri.item_code
            WHERE r.status = 'PENDING'
            """
        ).fetchone()
        incoming_value = round(float(incoming_val_row["val"] or 0), 0) if incoming_val_row else 0.0

        month_profit = round(month_revenue - month_cogs, 0)
        gross_margin_pct = round((month_profit / month_revenue) * 100, 1) if month_revenue > 0 else 0.0

        # 4d. Actionable Bottlenecks & Stuck-Orders Month-over-Month Trend
        stuck_out_or_wait = [o for o in blocked_orders]
        ready_not_exported = [
            o for o in pending_orders_map.values()
            if o["id"] not in blocked_order_ids
        ]
        in_delivery_orders = [
            o for o in all_orders_summary
            if o["delivery_stage"] in ("HANDED_TO_SHIPPER", "IN_TRANSIT", "DELIVERED")
        ]

        # Count stuck/uncompleted orders by month for the last 6 months (ending at selected month_str)
        six_months = []
        y_cur, m_cur = year_num, month_num
        for _ in range(6):
            six_months.append(f"{y_cur}-{m_cur:02d}")
            m_cur -= 1
            if m_cur == 0:
                m_cur = 12
                y_cur -= 1
        six_months.reverse()

        all_ord_months = conn.execute(
            """
            SELECT o.id, o.order_date, o.due_date, o.status, o.delivery_stage, o.created_at, o.fulfilled_at, o.note
            FROM orders o
            """
        ).fetchall()

        stage_log_times = {}
        for lg in conn.execute(
            "SELECT order_id, stage, MIN(created_at) AS first_at FROM order_stage_logs GROUP BY order_id, stage"
        ).fetchall():
            stage_log_times.setdefault(lg["order_id"], {})[lg["stage"]] = lg["first_at"]

        def _parse_dt(val, default_time="08:00:00"):
            s = (val or "").strip()
            if not s:
                return None
            s_norm = s.replace("T", " ")[:19]
            for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
                try:
                    dt = datetime.strptime(s_norm, fmt)
                    if fmt == "%Y-%m-%d":
                        h, mi, sec = map(int, default_time.split(":"))
                        dt = dt.replace(hour=h, minute=mi, second=sec)
                    return dt
                except ValueError:
                    continue
            return None

        month_order_totals = {
            ym: {
                "ym": ym,
                "label": f"T{int(ym.split('-')[1])}",
                "total_orders": 0,
                "stuck_orders": 0,
                "overdue_orders": 0,
                "completed_orders": 0,
                "delivered_orders": 0,
                "on_time_orders": 0,
                "eval_due_orders": 0,
                "export_hours_sum": 0.0,
                "export_hours_cnt": 0,
                "delivery_hours_sum": 0.0,
                "delivery_hours_cnt": 0,
            }
            for ym in six_months
        }
        active_overdue_count = 0
        period_order_count = 0
        period_overdue_count = 0
        period_completed_count = 0
        period_delivered_count = 0
        period_exported_count = 0
        period_on_time_count = 0
        period_eval_due_count = 0
        period_export_hours = []
        period_delivery_hours = []

        for ao in all_ord_months:
            oid = ao["id"]
            odate = (ao["order_date"] or "")[:10]
            ym = odate[:7]
            st_key = ao["delivery_stage"] or ("HANDED_TO_SHIPPER" if ao["status"] == "FULFILLED" else "PENDING_EXPORT")
            is_delivered = st_key in ("DELIVERED", "COMPLETED")
            is_completed = st_key == "COMPLETED"
            is_exported = (ao["status"] == "FULFILLED") or (st_key != "PENDING_EXPORT")
            due_s = (ao["due_date"] or "")[:10]
            is_od = False
            if due_s:
                if is_delivered:
                    ref_s = (ao["fulfilled_at"] or "")[:10] or today_str
                    is_od = ref_s > due_s
                else:
                    is_od = today_str > due_s
                    if is_od:
                        active_overdue_count += 1

            # Processing lead times (order creation -> export / delivery)
            logs_map = stage_log_times.get(oid, {})
            created_raw = (ao["created_at"] or "").strip()
            if odate and created_raw.startswith(odate):
                t_start = _parse_dt(created_raw)
            else:
                t_start = _parse_dt(odate, "08:00:00")

            exp_hrs = None
            if is_exported and t_start:
                t_exp = _parse_dt(logs_map.get("HANDED_TO_SHIPPER")) or _parse_dt(ao["fulfilled_at"])
                if t_exp and t_exp >= t_start:
                    exp_hrs = (t_exp - t_start).total_seconds() / 3600.0

            del_hrs = None
            if is_delivered and t_start:
                cand_dts = [
                    dt for dt in (
                        _parse_dt(logs_map.get("DELIVERED")),
                        _parse_dt(logs_map.get("COMPLETED")),
                    ) if dt is not None
                ]
                t_del = min(cand_dts) if cand_dts else _parse_dt(ao["fulfilled_at"])
                if t_del and t_del >= t_start:
                    del_hrs = (t_del - t_start).total_seconds() / 3600.0

            if odate and month_start <= odate <= month_end:
                period_order_count += 1
                if is_od:
                    period_overdue_count += 1
                if is_completed:
                    period_completed_count += 1
                if is_delivered:
                    period_delivered_count += 1
                if is_exported:
                    period_exported_count += 1
                if is_delivered or is_od:
                    period_eval_due_count += 1
                    if is_delivered and not is_od:
                        period_on_time_count += 1
                if exp_hrs is not None:
                    period_export_hours.append(exp_hrs)
                if del_hrs is not None:
                    period_delivery_hours.append(del_hrs)

            if ym in month_order_totals:
                mt = month_order_totals[ym]
                mt["total_orders"] += 1
                notes_l = (ao["note"] or "").lower()
                had_stuck = (oid in blocked_order_ids) or (
                    ao["status"] == "FULFILLED"
                    and ("kẹt" in notes_l or "chờ nhập" in notes_l or "thiếu hàng" in notes_l)
                )
                if had_stuck:
                    mt["stuck_orders"] += 1
                if is_od:
                    mt["overdue_orders"] += 1
                if is_completed:
                    mt["completed_orders"] += 1
                if is_delivered:
                    mt["delivered_orders"] += 1
                if is_delivered or is_od:
                    mt["eval_due_orders"] += 1
                    if is_delivered and not is_od:
                        mt["on_time_orders"] += 1
                if exp_hrs is not None:
                    mt["export_hours_sum"] += exp_hrs
                    mt["export_hours_cnt"] += 1
                if del_hrs is not None:
                    mt["delivery_hours_sum"] += del_hrs
                    mt["delivery_hours_cnt"] += 1

        for mt in month_order_totals.values():
            mt["on_time_rate"] = round((mt["on_time_orders"] / mt["eval_due_orders"]) * 100, 1) if mt["eval_due_orders"] else None
            mt["completion_rate"] = round((mt["completed_orders"] / mt["total_orders"]) * 100, 1) if mt["total_orders"] else 0.0
            mt["avg_export_hours"] = round(mt["export_hours_sum"] / mt["export_hours_cnt"], 1) if mt["export_hours_cnt"] else None
            mt["avg_delivery_hours"] = round(mt["delivery_hours_sum"] / mt["delivery_hours_cnt"], 1) if mt["delivery_hours_cnt"] else None

        cur_m_stat = month_order_totals[six_months[-1]]
        prev_m_stat = month_order_totals[six_months[-2]]
        cur_stuck = cur_m_stat["stuck_orders"]
        prev_stuck = prev_m_stat["stuck_orders"]
        delta_stuck = cur_stuck - prev_stuck
        cur_stuck_rate = round((cur_stuck / cur_m_stat["total_orders"]) * 100, 1) if cur_m_stat["total_orders"] else 0.0
        prev_stuck_rate = round((prev_stuck / prev_m_stat["total_orders"]) * 100, 1) if prev_m_stat["total_orders"] else 0.0

        cur_od = cur_m_stat["overdue_orders"]
        prev_od = prev_m_stat["overdue_orders"]
        delta_od = cur_od - prev_od
        cur_od_rate = round((cur_od / cur_m_stat["total_orders"]) * 100, 1) if cur_m_stat["total_orders"] else 0.0
        prev_od_rate = round((prev_od / prev_m_stat["total_orders"]) * 100, 1) if prev_m_stat["total_orders"] else 0.0

        period_on_time_rate = round((period_on_time_count / period_eval_due_count) * 100, 1) if period_eval_due_count else None
        period_completion_rate = round((period_completed_count / period_order_count) * 100, 1) if period_order_count else 0.0
        period_exported_rate = round((period_exported_count / period_order_count) * 100, 1) if period_order_count else 0.0
        period_avg_export_hours = round(sum(period_export_hours) / len(period_export_hours), 1) if period_export_hours else None
        period_avg_delivery_hours = round(sum(period_delivery_hours) / len(period_delivery_hours), 1) if period_delivery_hours else None

        exec_kpis = {
            "on_time_rate": period_on_time_rate,
            "on_time_count": period_on_time_count,
            "eval_due_count": period_eval_due_count,
            "prev_on_time_rate": prev_m_stat["on_time_rate"],
            "completion_rate": period_completion_rate,
            "completed_count": period_completed_count,
            "delivered_count": period_delivered_count,
            "exported_count": period_exported_count,
            "exported_rate": period_exported_rate,
            "period_order_count": period_order_count,
            "prev_completion_rate": prev_m_stat["completion_rate"],
            "avg_export_hours": period_avg_export_hours,
            "avg_export_days": round(period_avg_export_hours / 24.0, 1) if period_avg_export_hours is not None else None,
            "export_sample_count": len(period_export_hours),
            "avg_delivery_hours": period_avg_delivery_hours,
            "avg_delivery_days": round(period_avg_delivery_hours / 24.0, 1) if period_avg_delivery_hours is not None else None,
            "delivery_sample_count": len(period_delivery_hours),
            "prev_avg_delivery_hours": prev_m_stat["avg_delivery_hours"],
        }

        # 5. Slow-moving stock & Inventory Aging (1m / 3m / 6m / >1y + low turnover)
        slow_moving = []
        d90_str = (today_dt - timedelta(days=90)).strftime("%Y-%m-%d")
        d365_str = (today_dt - timedelta(days=365)).strftime("%Y-%m-%d")
        item_out_stats = {}
        for tr in conn.execute(
            """
            SELECT item_code,
                   MAX(CASE WHEN tx_type = 'OUT' THEN tx_date END) AS last_out_date,
                   MAX(CASE WHEN tx_type = 'IN' THEN tx_date END) AS last_in_date,
                   SUM(CASE WHEN tx_type = 'OUT' THEN 1 ELSE 0 END) AS out_tx_count,
                   COALESCE(SUM(CASE WHEN tx_type = 'OUT' AND tx_date >= ? THEN quantity ELSE 0 END), 0) AS out_90d_qty,
                   COALESCE(SUM(CASE WHEN tx_type = 'OUT' AND tx_date >= ? THEN quantity ELSE 0 END), 0) AS out_365d_qty,
                   COALESCE(SUM(CASE WHEN tx_type = 'OUT' THEN quantity ELSE 0 END), 0) AS out_total_qty
            FROM transactions
            GROUP BY item_code
            """,
            (d90_str, d365_str),
        ).fetchall():
            item_out_stats[tr["item_code"]] = dict(tr)

        aging_buckets = {
            "1m": {"key": "1m", "label": "1 – 3 tháng", "item_count": 0, "total_units": 0.0, "total_value": 0.0},
            "3m": {"key": "3m", "label": "3 – 6 tháng", "item_count": 0, "total_units": 0.0, "total_value": 0.0},
            "6m": {"key": "6m", "label": "6 – 12 tháng", "item_count": 0, "total_units": 0.0, "total_value": 0.0},
            "1y": {"key": "1y", "label": "Trên 1 năm / Chưa xuất", "item_count": 0, "total_units": 0.0, "total_value": 0.0},
        }
        aging_items = []

        for r in item_rows:
            st_val = float(r["stock"] or 0)
            if st_val > 0 and r["code"] not in active_out_codes:
                slow_moving.append({
                    "code": r["code"],
                    "name": r["name"],
                    "unit": r["unit"] or "Cái",
                    "bin_location": r["bin_location"] or "",
                    "warehouse": r["warehouse"] or "Chưa phân kho",
                    "stock": st_val,
                })
            if st_val > 0:
                os_info = item_out_stats.get(r["code"], {})
                last_out = os_info.get("last_out_date")
                never_exported = not last_out
                if last_out:
                    try:
                        lo_dt = datetime.strptime(last_out[:10], "%Y-%m-%d")
                        days_idle = max(0, (today_dt - lo_dt).days)
                    except ValueError:
                        days_idle = 9999
                else:
                    days_idle = 9999

                if days_idle >= 365:
                    age_bucket = "1y"
                elif days_idle >= 180:
                    age_bucket = "6m"
                elif days_idle >= 90:
                    age_bucket = "3m"
                elif days_idle >= 30:
                    age_bucket = "1m"
                else:
                    age_bucket = "active"

                st_val_vnd = round(st_val * float(r["cost_price"] or 0), 0)
                if age_bucket in aging_buckets:
                    b = aging_buckets[age_bucket]
                    b["item_count"] += 1
                    b["total_units"] = round(b["total_units"] + st_val, 2)
                    b["total_value"] = round(b["total_value"] + st_val_vnd, 0)

                out_90d = round(float(os_info.get("out_90d_qty") or 0), 2)
                out_365d = round(float(os_info.get("out_365d_qty") or 0), 2)
                turnover = round(out_365d / st_val, 2) if st_val > 0 else 0.0
                aging_items.append({
                    "code": r["code"],
                    "name": r["name"],
                    "unit": r["unit"] or "Cái",
                    "bin_location": r["bin_location"] or "",
                    "warehouse": r["warehouse"] or "Chưa phân kho",
                    "stock": round(st_val, 2),
                    "stock_value": st_val_vnd,
                    "last_out_date": last_out or "",
                    "never_exported": never_exported,
                    "days_idle": None if never_exported else days_idle,
                    "age_bucket": age_bucket,
                    "out_90d_qty": out_90d,
                    "out_365d_qty": out_365d,
                    "out_tx_count": int(os_info.get("out_tx_count") or 0),
                    "turnover": turnover,
                })

        slow_moving.sort(key=lambda x: -x["stock"])
        aging_items.sort(key=lambda x: (-(9999 if x["never_exported"] else x["days_idle"]), x["turnover"], -x["stock"]))
        inventory_aging = {
            "buckets": [aging_buckets["1m"], aging_buckets["3m"], aging_buckets["6m"], aging_buckets["1y"]],
            "total_aged_items": sum(aging_buckets[k]["item_count"] for k in ("1m", "3m", "6m", "1y")),
            "total_aged_units": round(sum(aging_buckets[k]["total_units"] for k in ("1m", "3m", "6m", "1y")), 2),
            "items": aging_items,
        }

        # 5b. Purchasing statistics by Supplier (Thống kê mua hàng theo Nhà cung cấp)
        sup_map = {}
        for tr in conn.execute(
            """
            SELECT COALESCE(NULLIF(TRIM(partner), ''), 'Chưa rõ NCC') AS supplier,
                   COUNT(*) AS tx_count,
                   COALESCE(SUM(quantity), 0) AS in_qty
            FROM transactions
            WHERE tx_type = 'IN' AND tx_date >= ? AND tx_date <= ?
            GROUP BY supplier
            """,
            (month_start, month_end),
        ).fetchall():
            s = sup_map.setdefault(tr["supplier"], {
                "supplier": tr["supplier"],
                "month_in_count": 0,
                "month_in_qty": 0.0,
                "pending_receipts": 0,
                "incoming_qty": 0.0,
                "po_count": 0,
            })
            s["month_in_count"] = int(tr["tx_count"])
            s["month_in_qty"] = round(float(tr["in_qty"] or 0), 2)

        for rr in conn.execute(
            """
            SELECT COALESCE(NULLIF(TRIM(r.supplier), ''), 'Chưa rõ NCC') AS supplier,
                   COUNT(DISTINCT r.id) AS rec_cnt,
                   COALESCE(SUM(ri.quantity), 0) AS qty
            FROM receipts r
            JOIN receipt_items ri ON ri.receipt_id = r.id
            WHERE r.status = 'PENDING'
            GROUP BY supplier
            """
        ).fetchall():
            s = sup_map.setdefault(rr["supplier"], {
                "supplier": rr["supplier"],
                "month_in_count": 0,
                "month_in_qty": 0.0,
                "pending_receipts": 0,
                "incoming_qty": 0.0,
                "po_count": 0,
            })
            s["pending_receipts"] = int(rr["rec_cnt"])
            s["incoming_qty"] = round(float(rr["qty"] or 0), 2)

        for pr in conn.execute(
            """
            SELECT COALESCE(NULLIF(TRIM(supplier), ''), 'Chưa rõ NCC') AS supplier,
                   COUNT(*) AS po_cnt
            FROM purchase_orders
            WHERE status IN ('PENDING_AUDIT', 'APPROVED')
            GROUP BY supplier
            """
        ).fetchall():
            s = sup_map.setdefault(pr["supplier"], {
                "supplier": pr["supplier"],
                "month_in_count": 0,
                "month_in_qty": 0.0,
                "pending_receipts": 0,
                "incoming_qty": 0.0,
                "po_count": 0,
            })
            s["po_count"] = int(pr["po_cnt"])

        supplier_stats = sorted(
            sup_map.values(),
            key=lambda x: -(x["month_in_qty"] + x["incoming_qty"] + x["po_count"] * 10),
        )[:15]

        # 6. Rack utilization summary
        rack_util = []
        total_cells_all = 0
        used_cells_all = 0
        for rk in WAREHOUSE_RACKS:
            rs = rack_stats[rk["id"]]
            used = len(rs["used_bins"])
            tot = rs["total_cells"]
            total_cells_all += tot
            used_cells_all += used
            rack_util.append({
                "id": rs["id"],
                "label": rs["label"],
                "desc": rs["desc"],
                "total_cells": tot,
                "used_cells": used,
                "empty_cells": max(0, tot - used),
                "fill_pct": round((used / tot) * 100, 1) if tot else 0.0,
                "item_count": rs["item_count"],
                "total_units": round(rs["total_units"], 2),
            })

        warehouse_list = []
        for w in sorted(wh_map.values(), key=lambda x: -x["item_count"]):
            w["total_units"] = round(w["total_units"], 2)
            w["month_in"] = round(w["month_in"], 2)
            w["month_out"] = round(w["month_out"], 2)
            warehouse_list.append(w)

        conn.close()
        self._send_json({
            "period": {
                "key": period_key,
                "label": period_label,
                "start_date": month_start,
                "end_date": month_end,
                "month": month_str,
            },
            "inventory": inv,
            "today": today_stats,
            "month": month_stats,
            "incoming": {
                "pending_receipt_count": len(pending_receipt_ids),
                "incoming_line_count": len(incoming_items),
                "incoming_total_qty": round(incoming_total_qty, 2),
                "items": incoming_items,
            },
            "outgoing_pending": {
                "pending_order_count": len(pending_order_ids),
                "pending_order_qty": round(pending_order_qty, 2),
                "short_order_lines": short_order_lines,
                "blocked_orders_count": len(blocked_orders),
                "orders_with_out_of_stock": orders_with_out_of_stock,
                "orders_waiting_restock": orders_waiting_restock,
                "orders": list(pending_orders_map.values()),
                "blocked_orders": blocked_orders,
            },
            "order_stages": order_stages,
            "all_orders": all_orders_summary,
            "finance": {
                "month_revenue": round(month_revenue, 0),
                "fulfilled_revenue": round(fulfilled_revenue, 0),
                "pending_revenue": round(pending_revenue, 0),
                "today_revenue": round(today_revenue, 0),
                "month_profit": month_profit,
                "gross_margin_pct": gross_margin_pct,
                "inventory_value": round(inventory_value, 0),
                "blocked_orders_revenue": round(blocked_orders_revenue, 0),
                "month_purchase_cost": month_purchase_cost,
                "incoming_value": incoming_value,
                "top_customers": top_customers,
                "monthly_revenue_series": [
                    {
                        "month_num": ym_rev_map[f"{year_num}-{m:02d}"]["month_num"],
                        "ym": f"{year_num}-{m:02d}",
                        "label": f"T{m}",
                        "revenue": round(ym_rev_map[f"{year_num}-{m:02d}"]["revenue"], 0),
                        "order_count": len(ym_rev_map[f"{year_num}-{m:02d}"]["order_ids"]),
                    }
                    for m in range(1, 13)
                ],
            },
            "bottlenecks": {
                "stuck_shortage_count": len(stuck_out_or_wait),
                "stuck_shortage_revenue": round(blocked_orders_revenue, 0),
                "ready_not_exported_count": len(ready_not_exported),
                "ready_not_exported_revenue": round(sum(order_amount_map.get(o["id"], 0.0) for o in ready_not_exported), 0),
                "in_delivery_count": len(in_delivery_orders),
                "in_delivery_revenue": round(sum(order_amount_map.get(o["id"], 0.0) for o in in_delivery_orders), 0),
                "pending_putaway_count": len(pending_receipt_ids),
                "cur_month": six_months[-1],
                "prev_month": six_months[-2],
                "cur_month_total_orders": cur_m_stat["total_orders"],
                "cur_month_stuck_orders": cur_stuck,
                "cur_month_stuck_rate": cur_stuck_rate,
                "prev_month_total_orders": prev_m_stat["total_orders"],
                "prev_month_stuck_orders": prev_stuck,
                "prev_month_stuck_rate": prev_stuck_rate,
                "delta_stuck": delta_stuck,
                "active_overdue_count": active_overdue_count,
                "period_order_count": period_order_count,
                "period_overdue_count": period_overdue_count,
                "cur_month_overdue_orders": cur_od,
                "cur_month_overdue_rate": cur_od_rate,
                "prev_month_overdue_orders": prev_od,
                "prev_month_overdue_rate": prev_od_rate,
                "delta_overdue": delta_od,
                "six_month_trend": [month_order_totals[ym] for ym in six_months],
            },
            "exec_kpis": exec_kpis,
            "capacity": {
                "total_cells": total_cells_all,
                "used_cells": used_cells_all,
                "empty_cells": max(0, total_cells_all - used_cells_all),
                "fill_pct": round((used_cells_all / total_cells_all) * 100, 1) if total_cells_all else 0.0,
            },
            "daily_series": daily_series,
            "monthly_series": monthly_series,
            "monthly_orders_series": monthly_orders_series,
            "year": year_num,
            "top_out": top_out,
            "top_in": top_in,
            "restock_list": restock_list[:25],
            "slow_moving": slow_moving[:15],
            "slow_moving_summary": {
                "product_count": len(slow_moving),
                "total_units": round(sum(x["stock"] for x in slow_moving), 2),
            },
            "inventory_aging": inventory_aging,
            "rack_utilization": rack_util,
            "warehouses": warehouse_list,
            "supplier_stats": supplier_stats,
        })

    def handle_list_items(self, qs):
        q = qs.get("q", [""])[0].strip()
        warehouse = qs.get("warehouse", [""])[0].strip()
        status_filter = qs.get("status", ["all"])[0].strip()
        bin_filter = qs.get("bin", [""])[0].strip()
        limit = min(int(qs.get("limit", ["80"])[0]), 500)
        offset = max(int(qs.get("offset", ["0"])[0]), 0)

        where = []
        params = []

        if q:
            tokens = [t for t in strip_accents(q).split() if t]
            for tok in tokens:
                where.append("name_norm LIKE ?")
                params.append(f"%{tok}%")

        if warehouse and warehouse != "all":
            where.append("warehouse = ?")
            params.append(warehouse)

        if bin_filter:
            where.append("bin_location = ?")
            params.append(bin_filter)

        if status_filter == "negative":
            where.append("stock < 0")
        elif status_filter == "zero":
            where.append("stock = 0")
        elif status_filter == "out_of_stock":
            where.append("stock <= 0")
        elif status_filter == "low":
            where.append("stock > 0 AND min_stock > 0 AND stock < min_stock")
        elif status_filter == "shortage":
            where.append("(stock <= 0 OR (min_stock > 0 AND stock < min_stock))")
        elif status_filter == "ok":
            where.append("stock > 0 AND (min_stock <= 0 OR stock >= min_stock)")
        elif status_filter == "unassigned":
            where.append("(bin_location IS NULL OR TRIM(bin_location) = '')")
        elif status_filter == "slow_moving":
            month_str = qs.get("month", [datetime.now().strftime("%Y-%m")])[0].strip()
            if not re.match(r"^\d{4}-\d{2}$", month_str):
                month_str = datetime.now().strftime("%Y-%m")
            where.append("stock > 0")
            where.append(
                "code NOT IN (SELECT DISTINCT item_code FROM transactions WHERE tx_type = 'OUT' AND substr(tx_date, 1, 7) = ?)"
            )
            params.append(month_str)

        where_sql = ("WHERE " + " AND ".join(where)) if where else ""

        conn = get_db()
        total = conn.execute(f"SELECT COUNT(*) FROM items {where_sql}", params).fetchone()[0]

        if status_filter == "slow_moving":
            order_sql = "ORDER BY stock DESC, code ASC"
        else:
            order_sql = """
                ORDER BY
                    CASE WHEN stock < 0 THEN 0 WHEN stock = 0 THEN 1 ELSE 2 END,
                    code ASC
            """
        if q:
            q_norm = strip_accents(q)
            order_sql = """
                ORDER BY
                    CASE WHEN LOWER(code) = ? THEN 0
                         WHEN LOWER(code) LIKE ? THEN 1
                         WHEN name_norm LIKE ? THEN 2
                         ELSE 3 END,
                    code ASC
            """
            query_params = params + [q_norm, f"{q_norm}%", f"%{q_norm}%", limit, offset]
        else:
            query_params = params + [limit, offset]

        rows = conn.execute(
            f"SELECT * FROM items {where_sql} {order_sql} LIMIT ? OFFSET ?",
            query_params,
        ).fetchall()

        items = enrich_items_with_tx(conn, rows)
        conn.close()
        self._send_json({"total": total, "items": items})

    def handle_get_item(self, code):
        conn = get_db()
        row = conn.execute("SELECT * FROM items WHERE code = ?", (code,)).fetchone()
        if not row:
            conn.close()
            return self._send_json({"error": "Không tìm thấy mã hàng"}, 404)

        item = enrich_items_with_tx(conn, [row])[0]
        txs = conn.execute(
            """
            SELECT id, item_code, tx_type, quantity, tx_date, partner, note, created_at
            FROM transactions
            WHERE item_code = ?
            ORDER BY tx_date DESC, id DESC
            """,
            (code,),
        ).fetchall()
        conn.close()
        item["transactions"] = [dict(t) for t in txs]
        self._send_json(item)

    def handle_create_item(self):
        body = self._read_json()
        code = str(body.get("code", "")).strip().upper()
        name = str(body.get("name", "")).strip()
        if not code or not name:
            return self._send_json({"error": "Vui lòng nhập Mã hàng và Tên hàng"}, 400)

        unit = str(body.get("unit", "Cái")).strip() or "Cái"
        stock = float(body.get("stock", 0) or 0)
        min_stock = float(body.get("min_stock", 10) or 0)
        warehouse = str(body.get("warehouse", "Kho hàng hóa - Thành phẩm")).strip()
        bin_loc = str(body.get("bin_location", "")).strip()
        item_type = str(body.get("item_type", "Hàng hóa")).strip()
        category = str(body.get("category", "HH")).strip()
        cost_price = float(body.get("cost_price", 0) or 0)
        sale_price = float(body.get("sale_price", 0) or 0)

        conn = get_db()
        try:
            conn.execute(
                """
                INSERT INTO items
                (code, name, name_norm, item_type, category, unit, stock, min_stock, warehouse, bin_location, cost_price, sale_price)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    code,
                    name,
                    strip_accents(f"{code} {name} {bin_loc} {warehouse}"),
                    item_type,
                    category,
                    unit,
                    stock,
                    min_stock,
                    warehouse,
                    bin_loc,
                    cost_price,
                    sale_price,
                ),
            )
            if bin_loc:
                conn.execute(
                    """
                    INSERT INTO bin_logs (bin_location, item_code, action, quantity, tx_date, note)
                    VALUES (?, ?, 'ASSIGN', ?, ?, ?)
                    """,
                    (bin_loc, code, stock, datetime.now().strftime("%Y-%m-%d"), "Tạo sản phẩm mới vào ô"),
                )
            conn.commit()
        except sqlite3.IntegrityError:
            conn.close()
            return self._send_json({"error": f"Mã hàng {code} đã tồn tại"}, 409)
        conn.close()
        self.handle_get_item(code)

    def handle_update_item(self, code):
        body = self._read_json()
        conn = get_db()
        row = conn.execute("SELECT * FROM items WHERE code = ?", (code,)).fetchone()
        if not row:
            conn.close()
            return self._send_json({"error": "Không tìm thấy mã hàng"}, 404)

        name = str(body.get("name", row["name"])).strip()
        unit = str(body.get("unit", row["unit"])).strip()
        stock = float(body["stock"]) if "stock" in body and body["stock"] is not None else row["stock"]
        min_stock = (
            float(body["min_stock"])
            if "min_stock" in body and body["min_stock"] is not None
            else row["min_stock"]
        )
        warehouse = str(body.get("warehouse", row["warehouse"])).strip()
        bin_loc = str(body.get("bin_location", row["bin_location"])).strip()
        cost_price = float(body["cost_price"]) if "cost_price" in body and body["cost_price"] is not None else float(row["cost_price"] or 0)
        sale_price = float(body["sale_price"]) if "sale_price" in body and body["sale_price"] is not None else float(row["sale_price"] or 0)

        conn.execute(
            """
            UPDATE items
            SET name = ?, name_norm = ?, unit = ?, stock = ?, min_stock = ?,
                warehouse = ?, bin_location = ?, cost_price = ?, sale_price = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE code = ?
            """,
            (
                name,
                strip_accents(f"{code} {name} {bin_loc} {warehouse}"),
                unit,
                stock,
                min_stock,
                warehouse,
                bin_loc,
                cost_price,
                sale_price,
                code,
            ),
        )
        conn.commit()
        conn.close()
        self.handle_get_item(code)

    def handle_delete_item(self, code):
        conn = get_db()
        conn.execute("DELETE FROM transactions WHERE item_code = ?", (code,))
        cur = conn.execute("DELETE FROM items WHERE code = ?", (code,))
        conn.commit()
        conn.close()
        if cur.rowcount == 0:
            return self._send_json({"error": "Không tìm thấy mã hàng"}, 404)
        self._send_json({"ok": True})

    def handle_create_transaction(self):
        body = self._read_json()
        item_code = str(body.get("item_code", "")).strip()
        tx_type = str(body.get("tx_type", "")).strip().upper()
        try:
            qty = float(body.get("quantity", 0))
        except (TypeError, ValueError):
            qty = 0
        tx_date = str(body.get("tx_date", "")).strip() or datetime.now().strftime("%Y-%m-%d")
        partner = str(body.get("partner", "")).strip()
        note = str(body.get("note", "")).strip()

        if tx_type not in ("IN", "OUT") or qty <= 0:
            return self._send_json({"error": "Loại phiếu hoặc số lượng không hợp lệ"}, 400)

        conn = get_db()
        row = conn.execute("SELECT stock, bin_location FROM items WHERE code = ?", (item_code,)).fetchone()
        if not row:
            conn.close()
            return self._send_json({"error": "Không tìm thấy mã hàng"}, 404)

        delta = qty if tx_type == "IN" else -qty
        conn.execute(
            """
            INSERT INTO transactions (item_code, tx_type, quantity, tx_date, partner, note)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (item_code, tx_type, qty, tx_date, partner, note),
        )
        conn.execute(
            "UPDATE items SET stock = stock + ?, updated_at = CURRENT_TIMESTAMP WHERE code = ?",
            (delta, item_code),
        )
        if row["bin_location"] and row["bin_location"].strip():
            log_note = " • ".join(p for p in [partner, note] if p)
            conn.execute(
                """
                INSERT INTO bin_logs (bin_location, item_code, action, quantity, tx_date, note)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (row["bin_location"].strip(), item_code, tx_type, qty, tx_date, log_note),
            )
        conn.commit()
        conn.close()
        self.handle_get_item(item_code)

    def handle_delete_transaction(self, tx_id):
        conn = get_db()
        tx = conn.execute("SELECT * FROM transactions WHERE id = ?", (tx_id,)).fetchone()
        if not tx:
            conn.close()
            return self._send_json({"error": "Không tìm thấy phiếu"}, 404)
        delta = -tx["quantity"] if tx["tx_type"] == "IN" else tx["quantity"]
        conn.execute("DELETE FROM transactions WHERE id = ?", (tx_id,))
        conn.execute(
            "UPDATE items SET stock = stock + ?, updated_at = CURRENT_TIMESTAMP WHERE code = ?",
            (delta, tx["item_code"]),
        )
        conn.commit()
        item_code = tx["item_code"]
        conn.close()
        self.handle_get_item(item_code)

    def handle_list_transactions(self, qs):
        tx_type = qs.get("type", ["all"])[0].upper()
        q = qs.get("q", [""])[0].strip()
        limit = min(int(qs.get("limit", ["100"])[0]), 500)

        where = []
        params = []
        if tx_type in ("IN", "OUT"):
            where.append("t.tx_type = ?")
            params.append(tx_type)
        if q:
            tok = f"%{strip_accents(q)}%"
            where.append("(i.name_norm LIKE ? OR LOWER(t.partner) LIKE ? OR LOWER(t.note) LIKE ?)")
            params.extend([tok, f"%{q.lower()}%", f"%{q.lower()}%"])

        where_sql = ("WHERE " + " AND ".join(where)) if where else ""
        conn = get_db()
        rows = conn.execute(
            f"""
            SELECT t.id, t.item_code, i.name AS item_name, i.unit, i.bin_location,
                   t.tx_type, t.quantity, t.tx_date, t.partner, t.note, t.created_at
            FROM transactions t
            JOIN items i ON i.code = t.item_code
            {where_sql}
            ORDER BY t.tx_date DESC, t.id DESC
            LIMIT ?
            """,
            params + [limit],
        ).fetchall()

        order_code_map = {
            r["order_code"].upper(): r["id"]
            for r in conn.execute("SELECT id, order_code FROM orders").fetchall()
        }
        receipt_code_map = {
            r["receipt_code"].upper(): r["id"]
            for r in conn.execute("SELECT id, receipt_code FROM receipts").fetchall()
        }
        # Fallback lookup by (customer/supplier, item_code) for demo/unreferenced rows
        order_by_partner_item = {}
        for r in conn.execute(
            """
            SELECT o.id, o.order_code, LOWER(TRIM(o.customer)) AS cust, oi.item_code, o.order_date
            FROM orders o
            JOIN order_items oi ON oi.order_id = o.id
            ORDER BY o.id DESC
            """
        ).fetchall():
            order_by_partner_item.setdefault((r["cust"], r["item_code"]), []).append(dict(r))

        receipt_by_partner_item = {}
        for r in conn.execute(
            """
            SELECT r.id, r.receipt_code, LOWER(TRIM(r.supplier)) AS sup, ri.item_code, r.receipt_date
            FROM receipts r
            JOIN receipt_items ri ON ri.receipt_id = r.id
            ORDER BY r.id DESC
            """
        ).fetchall():
            receipt_by_partner_item.setdefault((r["sup"], r["item_code"]), []).append(dict(r))

        result_txs = []
        for r in rows:
            d = dict(r)
            note_s = d.get("note") or ""
            ref_type = None
            ref_id = None
            ref_code = None

            m_dh = re.search(r"\b(DH-[A-Z0-9-]+)\b", note_s.upper())
            m_pn = re.search(r"\b(PN-[A-Z0-9-]+)\b", note_s.upper())
            if m_dh and m_dh.group(1) in order_code_map:
                ref_type = "order"
                ref_code = m_dh.group(1)
                ref_id = order_code_map[ref_code]
            elif m_pn and m_pn.group(1) in receipt_code_map:
                ref_type = "receipt"
                ref_code = m_pn.group(1)
                ref_id = receipt_code_map[ref_code]
            else:
                partner_key = (d.get("partner") or "").strip().lower()
                tx_ym = (d.get("tx_date") or "")[:7]
                if d["tx_type"] == "OUT" and partner_key:
                    cands = order_by_partner_item.get((partner_key, d["item_code"]), [])
                    match = next((c for c in cands if (c["order_date"] or "")[:7] == tx_ym), None) or (cands[0] if cands else None)
                    if match:
                        ref_type = "order"
                        ref_id = match["id"]
                        ref_code = match["order_code"]
                elif d["tx_type"] == "IN" and partner_key:
                    cands = receipt_by_partner_item.get((partner_key, d["item_code"]), [])
                    match = next((c for c in cands if (c["receipt_date"] or "")[:7] == tx_ym), None) or (cands[0] if cands else None)
                    if match:
                        ref_type = "receipt"
                        ref_id = match["id"]
                        ref_code = match["receipt_code"]

            d["ref_type"] = ref_type
            d["ref_id"] = ref_id
            d["ref_code"] = ref_code
            result_txs.append(d)

        conn.close()
        self._send_json({"transactions": result_txs})

    def handle_bins(self):
        conn = get_db()
        rows = conn.execute(
            "SELECT code, name, unit, stock, min_stock, warehouse, bin_location FROM items ORDER BY bin_location, code"
        ).fetchall()
        conn.close()

        bins = {}
        racks_data = {}
        for r in WAREHOUSE_RACKS:
            racks_data[r["id"]] = {
                **r,
                "total_cells": r["rows"] * r["cols"],
                "occupied_cells": 0,
                "item_count": 0,
                "short_count": 0,
                "negative_count": 0,
                "cells": {},
            }

        unassigned = 0
        for row in rows:
            bl = (row["bin_location"] or "").strip()
            if not bl:
                unassigned += 1
                continue
            st, _ = compute_status(row["stock"], row["min_stock"])
            item_obj = {
                "code": row["code"],
                "name": row["name"],
                "stock": row["stock"],
                "unit": row["unit"],
                "status": st,
                "warehouse": row["warehouse"],
            }
            b = bins.setdefault(
                bl,
                {
                    "bin": bl,
                    "warehouse": row["warehouse"],
                    "item_count": 0,
                    "short_count": 0,
                    "negative_count": 0,
                    "items": [],
                },
            )
            b["item_count"] += 1
            if st == "negative":
                b["negative_count"] += 1
            if st in ("negative", "zero", "low"):
                b["short_count"] += 1
            b["items"].append(item_obj)

            # Map into structured rack cell if format matches "<RackID>-T<rr>-O<cc>"
            m = re.match(r"^([A-Z]\d+)-T(\d+)-O(\d+)$", bl.upper())
            if m and m.group(1) in racks_data:
                rid = m.group(1)
                cell_key = f"T{int(m.group(2)):02d}-O{int(m.group(3)):02d}"
                rk = racks_data[rid]
                rk["item_count"] += 1
                if st == "negative":
                    rk["negative_count"] += 1
                if st in ("negative", "zero", "low"):
                    rk["short_count"] += 1
                cell = rk["cells"].setdefault(
                    cell_key,
                    {"bin": bl, "row": int(m.group(2)), "col": int(m.group(3)), "item_count": 0, "short_count": 0, "negative_count": 0, "items": []},
                )
                cell["item_count"] += 1
                if st == "negative":
                    cell["negative_count"] += 1
                if st in ("negative", "zero", "low"):
                    cell["short_count"] += 1
                cell["items"].append(item_obj)

        for rk in racks_data.values():
            rk["occupied_cells"] = len(rk["cells"])

        sorted_bins = sorted(bins.values(), key=lambda x: x["bin"])
        self._send_json({
            "bins": sorted_bins,
            "racks": [racks_data[r["id"]] for r in WAREHOUSE_RACKS],
            "unassigned_count": unassigned,
        })

    def handle_auto_generate_bins(self, overwrite=True):
        conn = get_db()
        rows = conn.execute(
            "SELECT code, name, warehouse, category, bin_location FROM items ORDER BY code ASC"
        ).fetchall()
        rack_counters = {}
        updated = 0
        for r in rows:
            if not overwrite and r["bin_location"] and r["bin_location"].strip():
                continue
            rid = _pick_rack_id(r["code"], r["name"], r["warehouse"], r["category"])
            slot_idx = rack_counters.get(rid, 0)
            rack_counters[rid] = slot_idx + 1
            new_bin = generate_bin_location(r["code"], r["name"], r["warehouse"], r["category"], slot_index=slot_idx)
            conn.execute(
                """
                UPDATE items
                SET bin_location = ?, name_norm = ?, updated_at = CURRENT_TIMESTAMP
                WHERE code = ?
                """,
                (
                    new_bin,
                    strip_accents(f"{r['code']} {r['name']} {new_bin} {r['warehouse']}"),
                    r["code"],
                ),
            )
            updated += 1
        conn.commit()
        conn.close()
        self._send_json({"ok": True, "updated": updated})

    def handle_empty_bins(self, qs):
        item_code = qs.get("item_code", [""])[0].strip()
        conn = get_db()
        occupied_rows = conn.execute(
            "SELECT bin_location, COUNT(*) AS cnt FROM items WHERE bin_location IS NOT NULL AND TRIM(bin_location) != '' GROUP BY bin_location"
        ).fetchall()
        occupied = {r["bin_location"].strip(): r["cnt"] for r in occupied_rows}

        recommended_rack = "C1"
        if item_code:
            it = conn.execute(
                "SELECT code, name, warehouse, category FROM items WHERE code = ?", (item_code,)
            ).fetchone()
            if it:
                rid = _pick_rack_id(it["code"], it["name"], it["warehouse"], it["category"])
                if rid in RACK_BY_ID:
                    recommended_rack = rid
        conn.close()

        def find_first_empty(rack_id):
            rack = RACK_BY_ID.get(rack_id)
            if not rack:
                return ""
            for r in range(1, rack["rows"] + 1):
                for c in range(1, rack["cols"] + 1):
                    code = f"{rack_id}-T{r:02d}-O{c:02d}"
                    if code not in occupied:
                        return code
            return ""

        suggested = find_first_empty(recommended_rack)
        if not suggested:
            for rk in WAREHOUSE_RACKS:
                suggested = find_first_empty(rk["id"])
                if suggested:
                    recommended_rack = rk["id"]
                    break

        rack_summaries = []
        for rk in WAREHOUSE_RACKS:
            total_cells = rk["rows"] * rk["cols"]
            used = sum(1 for k in occupied if k.startswith(f"{rk['id']}-"))
            rack_summaries.append({
                "id": rk["id"],
                "label": rk["label"],
                "rows": rk["rows"],
                "cols": rk["cols"],
                "desc": rk["desc"],
                "total_cells": total_cells,
                "used_cells": used,
                "empty_cells": max(0, total_cells - used),
            })

        self._send_json({
            "recommended_rack": recommended_rack,
            "suggested_bin": suggested,
            "occupied": occupied,
            "racks": rack_summaries,
        })

    def handle_bin_assign(self):
        body = self._read_json()
        item_code = str(body.get("item_code", "")).strip()
        bin_loc = str(body.get("bin_location", "")).strip()
        note = str(body.get("note", "")).strip()

        if not item_code:
            return self._send_json({"error": "Thiếu mã SKU"}, 400)

        conn = get_db()
        row = conn.execute(
            "SELECT code, name, warehouse, bin_location, stock FROM items WHERE code = ?",
            (item_code,),
        ).fetchone()
        if not row:
            conn.close()
            return self._send_json({"error": "Không tìm thấy mã SKU"}, 404)

        old_bin = (row["bin_location"] or "").strip()
        today = datetime.now().strftime("%Y-%m-%d")

        conn.execute(
            """
            UPDATE items
            SET bin_location = ?, name_norm = ?, updated_at = CURRENT_TIMESTAMP
            WHERE code = ?
            """,
            (
                bin_loc,
                strip_accents(f"{row['code']} {row['name']} {bin_loc} {row['warehouse']}"),
                item_code,
            ),
        )

        if old_bin and old_bin != bin_loc:
            conn.execute(
                """
                INSERT INTO bin_logs (bin_location, item_code, action, quantity, tx_date, note)
                VALUES (?, ?, 'REMOVE', ?, ?, ?)
                """,
                (
                    old_bin,
                    item_code,
                    row["stock"],
                    today,
                    note or (f"Chuyển sang ô {bin_loc}" if bin_loc else "Gỡ khỏi ô"),
                ),
            )

        if bin_loc and bin_loc != old_bin:
            conn.execute(
                """
                INSERT INTO bin_logs (bin_location, item_code, action, quantity, tx_date, note)
                VALUES (?, ?, 'ASSIGN', ?, ?, ?)
                """,
                (
                    bin_loc,
                    item_code,
                    row["stock"],
                    today,
                    note or (f"Chuyển từ ô {old_bin}" if old_bin else "Xếp vào ô"),
                ),
            )

        conn.commit()
        conn.close()
        self._send_json({"ok": True, "item_code": item_code, "bin_location": bin_loc})

    def handle_bin_history(self, bin_code):
        conn = get_db()
        # 1. Explicit bin_logs (ASSIGN, REMOVE, IN, OUT recorded at this bin)
        log_rows = conn.execute(
            """
            SELECT b.id, b.bin_location, b.item_code, i.name AS item_name, i.unit,
                   b.action, b.quantity, b.tx_date, b.note, b.created_at
            FROM bin_logs b
            LEFT JOIN items i ON i.code = b.item_code
            WHERE b.bin_location = ?
            ORDER BY b.tx_date DESC, b.id DESC
            LIMIT 60
            """,
            (bin_code,),
        ).fetchall()

        events = []
        seen_tx_sigs = set()
        for r in log_rows:
            d = dict(r)
            d["item_name"] = d["item_name"] or d["item_code"]
            d["unit"] = d["unit"] or "Cái"
            events.append(d)
            if d["action"] in ("IN", "OUT"):
                seen_tx_sigs.add((d["item_code"], d["action"], float(d["quantity"]), d["tx_date"]))

        # 2. Also include historical transactions for items currently in this bin (e.g. seeded/older txs)
        tx_rows = conn.execute(
            """
            SELECT t.id, i.bin_location, t.item_code, i.name AS item_name, i.unit,
                   t.tx_type AS action, t.quantity, t.tx_date,
                   TRIM(CASE WHEN t.partner != '' AND t.note != '' THEN t.partner || ' • ' || t.note
                             WHEN t.partner != '' THEN t.partner ELSE t.note END) AS note,
                   t.created_at
            FROM transactions t
            JOIN items i ON i.code = t.item_code
            WHERE i.bin_location = ?
            ORDER BY t.tx_date DESC, t.id DESC
            LIMIT 40
            """,
            (bin_code,),
        ).fetchall()

        for r in tx_rows:
            sig = (r["item_code"], r["action"], float(r["quantity"]), r["tx_date"])
            if sig not in seen_tx_sigs:
                events.append(dict(r))

        events.sort(key=lambda x: (x["tx_date"] or "", x["created_at"] or ""), reverse=True)
        conn.close()
        self._send_json({"bin": bin_code, "history": events[:60]})

    def _build_order_payload(self, conn, order_row):
        order = dict(order_row)
        lines = conn.execute(
            """
            SELECT oi.id, oi.item_code, oi.quantity, oi.unit_price,
                   i.name, i.unit, i.stock, i.min_stock, i.warehouse, i.bin_location, i.sale_price
            FROM order_items oi
            LEFT JOIN items i ON i.code = oi.item_code
            WHERE oi.order_id = ?
            ORDER BY
                CASE WHEN i.bin_location IS NULL OR TRIM(i.bin_location) = '' THEN 1 ELSE 0 END,
                i.warehouse ASC,
                i.bin_location ASC,
                oi.item_code ASC
            """,
            (order["id"],),
        ).fetchall()

        picking_items = []
        short_items = 0
        total_qty = 0.0
        total_amount = 0.0
        for idx, l in enumerate(lines, start=1):
            d = dict(l)
            stock = float(d["stock"] or 0)
            req = float(d["quantity"] or 0)
            u_price = float(d["unit_price"] or 0) or float(d["sale_price"] or 0)
            line_total = round(req * u_price, 0)
            total_qty += req
            total_amount += line_total
            missing = max(0.0, req - max(stock, 0.0)) if order["status"] == "PENDING" else 0.0
            is_short = (order["status"] == "PENDING") and (stock < req)
            if is_short:
                short_items += 1
            d["step"] = idx
            d["stock"] = stock
            d["unit_price"] = u_price
            d["line_total"] = line_total
            d["is_short"] = is_short
            d["missing_qty"] = round(missing, 2)
            d["bin_location"] = d["bin_location"] or ""
            d["warehouse"] = d["warehouse"] or "Chưa phân kho"
            d["unit"] = d["unit"] or "Cái"
            d["name"] = d["name"] or d["item_code"]
            picking_items.append(d)

        order["items"] = picking_items
        order["item_count"] = len(picking_items)
        order["total_qty"] = round(total_qty, 2)
        order["total_amount"] = round(total_amount, 0)
        order["short_items"] = short_items
        order["delivery_stage"] = order.get("delivery_stage") or (
            "HANDED_TO_SHIPPER" if order.get("status") == "FULFILLED" else "PENDING_EXPORT"
        )
        order["shipper_name"] = order.get("shipper_name") or ""
        order["tracking_code"] = order.get("tracking_code") or ""
        order["expected_export_date"] = order.get("expected_export_date") or ""
        order["due_date"] = order.get("due_date") or ""
        stage_rows = conn.execute(
            "SELECT id, stage, note, created_at FROM order_stage_logs WHERE order_id = ? ORDER BY id ASC",
            (order["id"],),
        ).fetchall()
        raw_logs = [dict(sr) for sr in stage_rows]

        # Ensure full chronological stage history up to the current delivery_stage
        ordered_stages = [
            "PENDING_EXPORT",
            "HANDED_TO_SHIPPER",
            "IN_TRANSIT",
            "DELIVERED",
            "COMPLETED",
        ]
        cur_stage = order.get("delivery_stage") or ("HANDED_TO_SHIPPER" if order.get("status") == "FULFILLED" else "PENDING_EXPORT")
        cur_idx = ordered_stages.index(cur_stage) if cur_stage in ordered_stages else 0
        logged_by_stage = {}
        for lg in raw_logs:
            logged_by_stage.setdefault(lg["stage"], []).append(lg)

        def _parse_ts(val, fallback_time="08:30:00"):
            s = (val or "").strip().replace("T", " ")[:19]
            for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
                try:
                    dt = datetime.strptime(s, fmt)
                    if fmt == "%Y-%m-%d":
                        h, mi, sec = map(int, fallback_time.split(":"))
                        dt = dt.replace(hour=h, minute=mi, second=sec)
                    return dt
                except ValueError:
                    continue
            return None

        odate_s = (order.get("order_date") or "")[:10]
        created_s = (order.get("created_at") or "").strip()
        start_dt = _parse_ts(created_s) if (odate_s and created_s.startswith(odate_s)) else _parse_ts(odate_s, "08:30:00")
        end_dt = None
        for lg in reversed(raw_logs):
            if lg["stage"] == cur_stage:
                end_dt = _parse_ts(lg.get("created_at"))
                if end_dt:
                    break
        if not end_dt:
            end_dt = _parse_ts(order.get("fulfilled_at")) or start_dt
        if start_dt and end_dt and end_dt < start_dt:
            end_dt = start_dt

        shipper_lbl = f" ({order['shipper_name']})" if order.get("shipper_name") else ""
        tracking_lbl = f" • Mã vận đơn: {order['tracking_code']}" if order.get("tracking_code") else ""
        synth_notes = {
            "PENDING_EXPORT": "Tạo đơn hàng & chờ xuất kho",
            "HANDED_TO_SHIPPER": f"Đã xuất kho & bàn giao shipper{shipper_lbl}",
            "IN_TRANSIT": f"Đơn hàng đang trên đường vận chuyển{tracking_lbl}",
            "DELIVERED": "Shipper đã giao hàng tới người nhận",
            "COMPLETED": "Đơn hàng đã hoàn thành",
        }

        merged_logs = []
        for idx in range(cur_idx + 1):
            st_name = ordered_stages[idx]
            if st_name in logged_by_stage:
                merged_logs.extend(logged_by_stage[st_name])
            else:
                ts_str = ""
                if start_dt and end_dt:
                    frac = idx / max(1, cur_idx)
                    interp_dt = start_dt + (end_dt - start_dt) * frac
                    ts_str = interp_dt.strftime("%Y-%m-%d %H:%M:%S")
                elif start_dt:
                    ts_str = start_dt.strftime("%Y-%m-%d %H:%M:%S")
                merged_logs.append({
                    "id": 0,
                    "stage": st_name,
                    "note": synth_notes.get(st_name, ""),
                    "created_at": ts_str,
                })
        # Append any extra logs beyond cur_idx if user ever moved backwards
        for lg in raw_logs:
            if lg["stage"] not in ordered_stages[: cur_idx + 1]:
                merged_logs.append(lg)

        order["stage_logs"] = merged_logs

        # Compute overdue status
        is_overdue = False
        overdue_days = 0
        if order["due_date"]:
            try:
                due_dt = datetime.strptime(order["due_date"][:10], "%Y-%m-%d").date()
                if order["delivery_stage"] in ("DELIVERED", "COMPLETED"):
                    done_log = next((l for l in reversed(order["stage_logs"]) if l["stage"] in ("DELIVERED", "COMPLETED")), None)
                    ref_str = (done_log["created_at"][:10] if done_log and done_log.get("created_at") else (order.get("fulfilled_at") or "")[:10])
                    ref_dt = datetime.strptime(ref_str, "%Y-%m-%d").date() if ref_str else datetime.now().date()
                else:
                    ref_dt = datetime.now().date()
                if ref_dt > due_dt:
                    is_overdue = True
                    overdue_days = (ref_dt - due_dt).days
            except ValueError:
                pass
        order["is_overdue"] = is_overdue
        order["overdue_days"] = overdue_days
        return order

    def handle_list_orders(self):
        conn = get_db()
        rows = conn.execute("SELECT * FROM orders ORDER BY id DESC LIMIT 100").fetchall()
        orders = [self._build_order_payload(conn, r) for r in rows]
        conn.close()
        self._send_json({"orders": orders})

    def handle_get_order(self, order_id):
        conn = get_db()
        row = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        if not row:
            conn.close()
            return self._send_json({"error": "Không tìm thấy đơn hàng"}, 404)
        payload = self._build_order_payload(conn, row)
        conn.close()
        self._send_json(payload)

    def handle_create_order(self):
        body = self._read_json()
        customer = str(body.get("customer", "")).strip() or "Khách lẻ / Nội bộ"
        order_date = str(body.get("order_date", "")).strip() or datetime.now().strftime("%Y-%m-%d")
        expected_export_date = str(body.get("expected_export_date", "")).strip()
        due_date = str(body.get("due_date", "")).strip()
        from datetime import timedelta
        if not expected_export_date:
            try:
                expected_export_date = (datetime.strptime(order_date[:10], "%Y-%m-%d") + timedelta(days=1)).strftime("%Y-%m-%d")
            except ValueError:
                expected_export_date = order_date
        if not due_date:
            try:
                due_date = (datetime.strptime(order_date[:10], "%Y-%m-%d") + timedelta(days=3)).strftime("%Y-%m-%d")
            except ValueError:
                due_date = order_date
        note = str(body.get("note", "")).strip()
        raw_items = body.get("items") or []

        if not raw_items:
            return self._send_json({"error": "Đơn hàng phải có ít nhất 1 sản phẩm"}, 400)

        merged = {}
        for it in raw_items:
            code = str(it.get("item_code", "")).strip()
            try:
                qty = float(it.get("quantity", 0))
            except (TypeError, ValueError):
                qty = 0
            if code and qty > 0:
                merged[code] = merged.get(code, 0.0) + qty

        if not merged:
            return self._send_json({"error": "Số lượng sản phẩm không hợp lệ"}, 400)

        conn = get_db()
        cur = conn.cursor()
        today_tag = datetime.now().strftime("%Y%m%d")
        seq = cur.execute(
            "SELECT COUNT(*) FROM orders WHERE order_code LIKE ?", (f"DH-{today_tag}-%",)
        ).fetchone()[0] + 1
        order_code = f"DH-{today_tag}-{seq:03d}"

        cur.execute(
            "INSERT INTO orders (order_code, customer, order_date, expected_export_date, due_date, note, status, delivery_stage) VALUES (?, ?, ?, ?, ?, ?, 'PENDING', 'PENDING_EXPORT')",
            (order_code, customer, order_date, expected_export_date, due_date, note),
        )
        order_id = cur.lastrowid
        cur.execute(
            "INSERT INTO order_stage_logs (order_id, stage, note) VALUES (?, 'PENDING_EXPORT', ?)",
            (order_id, "Tạo phiếu yêu cầu xuất kho"),
        )
        for code, qty in merged.items():
            p_row = cur.execute("SELECT sale_price FROM items WHERE code = ?", (code,)).fetchone()
            u_price = float(p_row["sale_price"] or 0) if p_row else 0.0
            cur.execute(
                "INSERT INTO order_items (order_id, item_code, quantity, unit_price) VALUES (?, ?, ?, ?)",
                (order_id, code, qty, u_price),
            )
        conn.commit()
        row = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        payload = self._build_order_payload(conn, row)
        conn.close()
        self._send_json(payload, 201)

    def _deduct_order_stock_if_needed(self, conn, row):
        if row["status"] == "FULFILLED":
            return
        lines = conn.execute(
            "SELECT item_code, quantity FROM order_items WHERE order_id = ?", (row["id"],)
        ).fetchall()
        tx_date = datetime.now().strftime("%Y-%m-%d")
        note_str = f"Xuất theo đơn {row['order_code']}" + (f" — {row['note']}" if row["note"] else "")

        for l in lines:
            item_row = conn.execute("SELECT bin_location FROM items WHERE code = ?", (l["item_code"],)).fetchone()
            conn.execute(
                """
                INSERT INTO transactions (item_code, tx_type, quantity, tx_date, partner, note)
                VALUES (?, 'OUT', ?, ?, ?, ?)
                """,
                (l["item_code"], l["quantity"], tx_date, row["customer"], note_str),
            )
            conn.execute(
                "UPDATE items SET stock = stock - ?, updated_at = CURRENT_TIMESTAMP WHERE code = ?",
                (l["quantity"], l["item_code"]),
            )
            if item_row and item_row["bin_location"] and item_row["bin_location"].strip():
                conn.execute(
                    """
                    INSERT INTO bin_logs (bin_location, item_code, action, quantity, tx_date, note)
                    VALUES (?, ?, 'OUT', ?, ?, ?)
                    """,
                    (item_row["bin_location"].strip(), l["item_code"], l["quantity"], tx_date, f"{row['customer']} • {note_str}"),
                )

        conn.execute(
            "UPDATE orders SET status = 'FULFILLED', fulfilled_at = CURRENT_TIMESTAMP WHERE id = ?",
            (row["id"],),
        )

    def handle_fulfill_order(self, order_id):
        conn = get_db()
        row = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        if not row:
            conn.close()
            return self._send_json({"error": "Không tìm thấy đơn hàng"}, 404)

        self._deduct_order_stock_if_needed(conn, row)
        conn.execute(
            "UPDATE orders SET delivery_stage = 'HANDED_TO_SHIPPER' WHERE id = ?",
            (order_id,),
        )
        conn.execute(
            "INSERT INTO order_stage_logs (order_id, stage, note) VALUES (?, 'HANDED_TO_SHIPPER', ?)",
            (order_id, "Đã lấy hàng xuất kho và bàn giao shipper"),
        )
        conn.commit()
        updated_row = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        payload = self._build_order_payload(conn, updated_row)
        conn.close()
        self._send_json(payload)

    def handle_update_order_stage(self, order_id):
        valid_stages = (
            "PENDING_EXPORT",
            "HANDED_TO_SHIPPER",
            "IN_TRANSIT",
            "DELIVERED",
            "COMPLETED",
        )
        body = self._read_json()
        stage = str(body.get("stage", "")).strip()
        shipper_name = str(body.get("shipper_name", "")).strip()
        tracking_code = str(body.get("tracking_code", "")).strip()
        note = str(body.get("note", "")).strip()

        if stage not in valid_stages:
            return self._send_json({"error": "Giai đoạn đơn hàng không hợp lệ"}, 400)

        conn = get_db()
        row = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        if not row:
            conn.close()
            return self._send_json({"error": "Không tìm thấy đơn hàng"}, 404)

        # Deduct stock automatically once when moving past PENDING_EXPORT
        if stage != "PENDING_EXPORT" and row["status"] == "PENDING":
            self._deduct_order_stock_if_needed(conn, row)

        new_shipper = shipper_name if shipper_name else (row["shipper_name"] or "")
        new_tracking = tracking_code if tracking_code else (row["tracking_code"] or "")
        conn.execute(
            "UPDATE orders SET delivery_stage = ?, shipper_name = ?, tracking_code = ? WHERE id = ?",
            (stage, new_shipper, new_tracking, order_id),
        )
        prev_stage = row["delivery_stage"] or ("HANDED_TO_SHIPPER" if row["status"] == "FULFILLED" else "PENDING_EXPORT")
        prev_idx = valid_stages.index(prev_stage) if prev_stage in valid_stages else 0
        next_idx = valid_stages.index(stage)

        default_notes = {
            "PENDING_EXPORT": "Chuyển về trạng thái Chờ xuất kho",
            "HANDED_TO_SHIPPER": "Đã xuất kho & bàn giao shipper" + (f" ({new_shipper})" if new_shipper else ""),
            "IN_TRANSIT": "Đơn hàng đang trên đường vận chuyển" + (f" • Mã vận đơn: {new_tracking}" if new_tracking else ""),
            "DELIVERED": "Shipper đã giao hàng tới người nhận",
            "COMPLETED": "Đơn hàng đã hoàn thành",
        }
        # If jumping ahead multiple stages, also record intermediate stages so history stays complete
        if next_idx > prev_idx + 1:
            existing_logged = {
                r[0] for r in conn.execute("SELECT DISTINCT stage FROM order_stage_logs WHERE order_id = ?", (order_id,)).fetchall()
            }
            for mid_idx in range(prev_idx, next_idx):
                mid_st = valid_stages[mid_idx]
                if mid_st not in existing_logged:
                    conn.execute(
                        "INSERT INTO order_stage_logs (order_id, stage, note) VALUES (?, ?, ?)",
                        (order_id, mid_st, default_notes.get(mid_st, "")),
                    )

        log_note = note or default_notes.get(stage, "")
        conn.execute(
            "INSERT INTO order_stage_logs (order_id, stage, note) VALUES (?, ?, ?)",
            (order_id, stage, log_note),
        )
        conn.commit()
        updated_row = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
        payload = self._build_order_payload(conn, updated_row)
        conn.close()
        self._send_json(payload)

    def handle_delete_order(self, order_id):
        conn = get_db()
        cur = conn.execute("DELETE FROM orders WHERE id = ?", (order_id,))
        conn.commit()
        conn.close()
        if cur.rowcount == 0:
            return self._send_json({"error": "Không tìm thấy đơn hàng"}, 404)
        self._send_json({"ok": True})

    def _build_receipt_payload(self, conn, rec_row):
        rec = dict(rec_row)
        lines = conn.execute(
            """
            SELECT ri.id, ri.item_code, ri.quantity, ri.target_bin,
                   i.name, i.unit, i.stock, i.min_stock, i.warehouse, i.bin_location
            FROM receipt_items ri
            LEFT JOIN items i ON i.code = ri.item_code
            WHERE ri.receipt_id = ?
            ORDER BY
                CASE WHEN COALESCE(NULLIF(TRIM(ri.target_bin), ''), NULLIF(TRIM(i.bin_location), '')) IS NULL THEN 1 ELSE 0 END,
                i.warehouse ASC,
                COALESCE(NULLIF(TRIM(ri.target_bin), ''), i.bin_location) ASC,
                ri.item_code ASC
            """,
            (rec["id"],),
        ).fetchall()

        items = []
        total_qty = 0.0
        for idx, l in enumerate(lines, start=1):
            d = dict(l)
            req = float(d["quantity"] or 0)
            stock = float(d["stock"] or 0)
            total_qty += req
            dest_bin = (d["target_bin"] or "").strip() or (d["bin_location"] or "").strip()
            d["step"] = idx
            d["stock"] = stock
            d["dest_bin"] = dest_bin
            d["bin_location"] = d["bin_location"] or ""
            d["warehouse"] = d["warehouse"] or "Chưa phân kho"
            d["unit"] = d["unit"] or "Cái"
            d["name"] = d["name"] or d["item_code"]
            items.append(d)

        rec["items"] = items
        rec["item_count"] = len(items)
        rec["total_qty"] = round(total_qty, 2)
        return rec

    def handle_list_receipts(self):
        conn = get_db()
        rows = conn.execute("SELECT * FROM receipts ORDER BY id DESC LIMIT 100").fetchall()
        receipts = [self._build_receipt_payload(conn, r) for r in rows]
        conn.close()
        self._send_json({"receipts": receipts})

    def handle_get_receipt(self, receipt_id):
        conn = get_db()
        row = conn.execute("SELECT * FROM receipts WHERE id = ?", (receipt_id,)).fetchone()
        if not row:
            conn.close()
            return self._send_json({"error": "Không tìm thấy phiếu nhập kho"}, 404)
        payload = self._build_receipt_payload(conn, row)
        conn.close()
        self._send_json(payload)

    def handle_create_receipt(self):
        body = self._read_json()
        supplier = str(body.get("supplier", "")).strip() or "Nhà cung cấp / Nội bộ"
        receipt_date = str(body.get("receipt_date", "")).strip() or datetime.now().strftime("%Y-%m-%d")
        reference_no = str(body.get("reference_no", "")).strip()
        note = str(body.get("note", "")).strip()
        raw_items = body.get("items") or []

        if not raw_items:
            return self._send_json({"error": "Phiếu nhập kho phải có ít nhất 1 sản phẩm"}, 400)

        merged = {}
        for it in raw_items:
            code = str(it.get("item_code", "")).strip()
            target_bin = str(it.get("target_bin", "")).strip()
            try:
                qty = float(it.get("quantity", 0))
            except (TypeError, ValueError):
                qty = 0
            if code and qty > 0:
                if code in merged:
                    merged[code]["quantity"] += qty
                    if target_bin:
                        merged[code]["target_bin"] = target_bin
                else:
                    merged[code] = {"quantity": qty, "target_bin": target_bin}

        if not merged:
            return self._send_json({"error": "Số lượng sản phẩm không hợp lệ"}, 400)

        conn = get_db()
        cur = conn.cursor()
        today_tag = datetime.now().strftime("%Y%m%d")
        seq = cur.execute(
            "SELECT COUNT(*) FROM receipts WHERE receipt_code LIKE ?", (f"PN-{today_tag}-%",)
        ).fetchone()[0] + 1
        receipt_code = f"PN-{today_tag}-{seq:03d}"

        cur.execute(
            """
            INSERT INTO receipts (receipt_code, supplier, receipt_date, reference_no, note, status)
            VALUES (?, ?, ?, ?, ?, 'PENDING')
            """,
            (receipt_code, supplier, receipt_date, reference_no, note),
        )
        receipt_id = cur.lastrowid
        for code, info in merged.items():
            cur.execute(
                "INSERT INTO receipt_items (receipt_id, item_code, quantity, target_bin) VALUES (?, ?, ?, ?)",
                (receipt_id, code, info["quantity"], info["target_bin"]),
            )
        conn.commit()
        row = conn.execute("SELECT * FROM receipts WHERE id = ?", (receipt_id,)).fetchone()
        payload = self._build_receipt_payload(conn, row)
        conn.close()
        self._send_json(payload, 201)

    def handle_complete_receipt(self, receipt_id):
        conn = get_db()
        row = conn.execute("SELECT * FROM receipts WHERE id = ?", (receipt_id,)).fetchone()
        if not row:
            conn.close()
            return self._send_json({"error": "Không tìm thấy phiếu nhập kho"}, 404)
        if row["status"] == "COMPLETED":
            payload = self._build_receipt_payload(conn, row)
            conn.close()
            return self._send_json(payload)

        lines = conn.execute(
            "SELECT item_code, quantity, target_bin FROM receipt_items WHERE receipt_id = ?", (receipt_id,)
        ).fetchall()
        tx_date = row["receipt_date"] or datetime.now().strftime("%Y-%m-%d")
        parts = [f"Nhập theo phiếu {row['receipt_code']}"]
        if row["reference_no"]:
            parts.append(f"CT: {row['reference_no']}")
        if row["note"]:
            parts.append(row["note"])
        note_str = " — ".join(parts)

        for l in lines:
            item_row = conn.execute(
                "SELECT code, name, warehouse, bin_location FROM items WHERE code = ?", (l["item_code"],)
            ).fetchone()
            target_bin = (l["target_bin"] or "").strip()
            old_bin = (item_row["bin_location"] or "").strip() if item_row else ""
            dest_bin = target_bin or old_bin

            if item_row and target_bin and target_bin != old_bin:
                conn.execute(
                    """
                    UPDATE items
                    SET bin_location = ?, name_norm = ?, updated_at = CURRENT_TIMESTAMP
                    WHERE code = ?
                    """,
                    (
                        target_bin,
                        strip_accents(f"{item_row['code']} {item_row['name']} {target_bin} {item_row['warehouse']}"),
                        l["item_code"],
                    ),
                )
                conn.execute(
                    """
                    INSERT INTO bin_logs (bin_location, item_code, action, quantity, tx_date, note)
                    VALUES (?, ?, 'ASSIGN', ?, ?, ?)
                    """,
                    (target_bin, l["item_code"], l["quantity"], tx_date, f"Cất hàng từ phiếu {row['receipt_code']}"),
                )

            conn.execute(
                """
                INSERT INTO transactions (item_code, tx_type, quantity, tx_date, partner, note)
                VALUES (?, 'IN', ?, ?, ?, ?)
                """,
                (l["item_code"], l["quantity"], tx_date, row["supplier"], note_str),
            )
            conn.execute(
                "UPDATE items SET stock = stock + ?, updated_at = CURRENT_TIMESTAMP WHERE code = ?",
                (l["quantity"], l["item_code"]),
            )
            if dest_bin:
                conn.execute(
                    """
                    INSERT INTO bin_logs (bin_location, item_code, action, quantity, tx_date, note)
                    VALUES (?, ?, 'IN', ?, ?, ?)
                    """,
                    (dest_bin, l["item_code"], l["quantity"], tx_date, f"{row['supplier']} • {note_str}"),
                )

        conn.execute(
            "UPDATE receipts SET status = 'COMPLETED', completed_at = CURRENT_TIMESTAMP WHERE id = ?",
            (receipt_id,),
        )
        conn.commit()
        updated_row = conn.execute("SELECT * FROM receipts WHERE id = ?", (receipt_id,)).fetchone()
        payload = self._build_receipt_payload(conn, updated_row)
        conn.close()
        self._send_json(payload)

    def handle_update_receipt_item_bin(self, receipt_id, line_id):
        body = self._read_json()
        target_bin = str(body.get("target_bin", "")).strip()
        conn = get_db()
        rec = conn.execute("SELECT * FROM receipts WHERE id = ?", (receipt_id,)).fetchone()
        if not rec:
            conn.close()
            return self._send_json({"error": "Không tìm thấy phiếu nhập kho"}, 404)
        if rec["status"] != "PENDING":
            conn.close()
            return self._send_json({"error": "Phiếu đã xác nhận nhập kho, không thể đổi ô trên phiếu"}, 400)
        cur = conn.execute(
            "UPDATE receipt_items SET target_bin = ? WHERE id = ? AND receipt_id = ?",
            (target_bin, line_id, receipt_id),
        )
        if cur.rowcount == 0:
            conn.close()
            return self._send_json({"error": "Không tìm thấy dòng sản phẩm trên phiếu"}, 404)
        conn.commit()
        updated = conn.execute("SELECT * FROM receipts WHERE id = ?", (receipt_id,)).fetchone()
        payload = self._build_receipt_payload(conn, updated)
        conn.close()
        self._send_json(payload)

    def handle_delete_receipt(self, receipt_id):
        conn = get_db()
        cur = conn.execute("DELETE FROM receipts WHERE id = ?", (receipt_id,))
        conn.commit()
        conn.close()
        if cur.rowcount == 0:
            return self._send_json({"error": "Không tìm thấy phiếu nhập kho"}, 404)
        self._send_json({"ok": True})

    # =========================================================================
    # PURCHASE ORDERS & STOCK RECONCILIATION (ĐƠN MUA & ĐỐI SOÁT CHỐNG MUA DƯ)
    # =========================================================================
    def _get_supply_demand_maps(self, conn, exclude_po_id=None):
        incoming_map = {}
        # Pending goods receipts
        for r in conn.execute(
            """
            SELECT ri.item_code, COALESCE(SUM(ri.quantity), 0) AS qty
            FROM receipt_items ri
            JOIN receipts r ON r.id = ri.receipt_id
            WHERE r.status = 'PENDING'
            GROUP BY ri.item_code
            """
        ).fetchall():
            incoming_map[r["item_code"]] = incoming_map.get(r["item_code"], 0.0) + float(r["qty"] or 0)

        # Other APPROVED purchase orders not yet converted to receipt
        if exclude_po_id is not None:
            po_rows = conn.execute(
                """
                SELECT pi.item_code, COALESCE(SUM(pi.quantity), 0) AS qty
                FROM purchase_order_items pi
                JOIN purchase_orders p ON p.id = pi.po_id
                WHERE p.status = 'APPROVED' AND p.id != ?
                GROUP BY pi.item_code
                """,
                (exclude_po_id,),
            ).fetchall()
        else:
            po_rows = conn.execute(
                """
                SELECT pi.item_code, COALESCE(SUM(pi.quantity), 0) AS qty
                FROM purchase_order_items pi
                JOIN purchase_orders p ON p.id = pi.po_id
                WHERE p.status = 'APPROVED'
                GROUP BY pi.item_code
                """
            ).fetchall()
        for r in po_rows:
            incoming_map[r["item_code"]] = incoming_map.get(r["item_code"], 0.0) + float(r["qty"] or 0)

        outgoing_map = {}
        outgoing_orders_map = {}
        for r in conn.execute(
            """
            SELECT oi.item_code, COALESCE(SUM(oi.quantity), 0) AS qty, COUNT(DISTINCT o.id) AS ord_cnt
            FROM order_items oi
            JOIN orders o ON o.id = oi.order_id
            WHERE o.status = 'PENDING'
            GROUP BY oi.item_code
            """
        ).fetchall():
            outgoing_map[r["item_code"]] = float(r["qty"] or 0)
            outgoing_orders_map[r["item_code"]] = int(r["ord_cnt"] or 0)

        return incoming_map, outgoing_map, outgoing_orders_map

    def _audit_po_line(self, item_row, req_qty, incoming_qty, outgoing_qty):
        stock = float(item_row["stock"] or 0) if item_row else 0.0
        min_stock = float(item_row["min_stock"] or 0) if item_row else 0.0
        unit = (item_row["unit"] or "Cái") if item_row else "Cái"

        effective_stock = round(stock + incoming_qty - outgoing_qty, 2)
        target_floor = max(min_stock, 1.0) if min_stock > 0 else 0.0

        # How much is genuinely needed right now?
        if effective_stock < 0:
            recommended_qty = round(abs(effective_stock) + target_floor, 2)
        elif effective_stock == 0:
            recommended_qty = round(max(min_stock, 10.0), 2)
        elif min_stock > 0 and effective_stock < min_stock:
            recommended_qty = round(min_stock - effective_stock, 2)
        else:
            recommended_qty = 0.0

        # Classify audit verdict
        if recommended_qty == 0:
            if incoming_qty > 0 and (stock - outgoing_qty) < max(min_stock, 1.0):
                audit_status = "DUPLICATE_INCOMING"
                audit_label = "Đã có hàng sắp về"
                audit_msg = f"Đang có +{incoming_qty:g} {unit} sắp về kho (tồn khả dụng sau về: {effective_stock:g} {unit}). Tránh đặt mua trùng."
            else:
                audit_status = "OVERSTOCK_WARNING"
                audit_label = "Kho đang còn nhiều"
                if min_stock > 0:
                    audit_msg = f"Kho còn {stock:g} {unit} (khả dụng {effective_stock:g} {unit}, vượt mức cảnh báo {min_stock:g}). Cân nhắc không mua thêm."
                else:
                    audit_msg = f"Kho vẫn còn {stock:g} {unit} (khả dụng {effective_stock:g} {unit}). Kiểm tra lại nhu cầu trước khi duyệt."
        else:
            if req_qty > recommended_qty * 3 and req_qty - recommended_qty >= 20:
                audit_status = "EXCESS_QTY"
                audit_label = "Mua vượt nhu cầu"
                audit_msg = f"Cần nhập khoảng {recommended_qty:g} {unit} nhưng đặt tới {req_qty:g} {unit}. Xem xét giảm SL."
            else:
                audit_status = "NEEDED"
                audit_label = "Hợp lệ — Cần mua"
                if stock <= 0:
                    audit_msg = f"Kho đang hết/âm ({stock:g} {unit}), đề xuất mua ≥ {recommended_qty:g} {unit}."
                elif outgoing_qty > stock:
                    audit_msg = f"Thiếu hàng cho đơn xuất ({outgoing_qty:g} {unit}), đề xuất mua ≥ {recommended_qty:g} {unit}."
                else:
                    audit_msg = f"Dưới mức cảnh báo ({min_stock:g} {unit}), đề xuất mua {recommended_qty:g} {unit}."

        return {
            "stock": stock,
            "min_stock": min_stock,
            "incoming_qty": round(incoming_qty, 2),
            "outgoing_qty": round(outgoing_qty, 2),
            "effective_stock": effective_stock,
            "recommended_qty": recommended_qty,
            "audit_status": audit_status,
            "audit_label": audit_label,
            "audit_msg": audit_msg,
        }

    def _build_po_payload(self, conn, po_row):
        po = dict(po_row)
        incoming_map, outgoing_map, outgoing_orders_map = self._get_supply_demand_maps(conn, exclude_po_id=po["id"])
        lines = conn.execute(
            """
            SELECT pi.id, pi.item_code, pi.quantity,
                   i.name, i.unit, i.stock, i.min_stock, i.warehouse, i.bin_location
            FROM purchase_order_items pi
            LEFT JOIN items i ON i.code = pi.item_code
            WHERE pi.po_id = ?
            ORDER BY pi.id ASC
            """,
            (po["id"],),
        ).fetchall()

        items = []
        total_qty = 0.0
        overstock_count = 0
        duplicate_count = 0
        excess_count = 0
        needed_count = 0

        for l in lines:
            d = dict(l)
            req = float(d["quantity"] or 0)
            total_qty += req
            audit = self._audit_po_line(
                l,
                req,
                incoming_map.get(d["item_code"], 0.0),
                outgoing_map.get(d["item_code"], 0.0),
            )
            d.update(audit)
            d["pending_sales_orders"] = outgoing_orders_map.get(d["item_code"], 0)
            d["name"] = d["name"] or d["item_code"]
            d["unit"] = d["unit"] or "Cái"
            d["warehouse"] = d["warehouse"] or "Chưa phân kho"
            d["bin_location"] = d["bin_location"] or ""

            st = audit["audit_status"]
            if st == "OVERSTOCK_WARNING":
                overstock_count += 1
            elif st == "DUPLICATE_INCOMING":
                duplicate_count += 1
            elif st == "EXCESS_QTY":
                excess_count += 1
            else:
                needed_count += 1
            items.append(d)

        po["items"] = items
        po["item_count"] = len(items)
        po["total_qty"] = round(total_qty, 2)
        po["overstock_count"] = overstock_count
        po["duplicate_count"] = duplicate_count
        po["excess_count"] = excess_count
        po["needed_count"] = needed_count
        po["warning_count"] = overstock_count + duplicate_count + excess_count
        return po

    def handle_check_po_item(self):
        body = self._read_json()
        code = str(body.get("item_code", "")).strip()
        try:
            qty = float(body.get("quantity", 0))
        except (TypeError, ValueError):
            qty = 0.0
        conn = get_db()
        row = conn.execute(
            "SELECT code, name, unit, stock, min_stock, warehouse, bin_location FROM items WHERE code = ?",
            (code,),
        ).fetchone()
        if not row:
            conn.close()
            return self._send_json({"error": "Không tìm thấy sản phẩm"}, 404)
        incoming_map, outgoing_map, outgoing_orders_map = self._get_supply_demand_maps(conn)
        audit = self._audit_po_line(row, qty, incoming_map.get(code, 0.0), outgoing_map.get(code, 0.0))
        conn.close()
        self._send_json({
            "item_code": code,
            "name": row["name"],
            "unit": row["unit"],
            "pending_sales_orders": outgoing_orders_map.get(code, 0),
            **audit,
        })

    def handle_list_pos(self):
        conn = get_db()
        rows = conn.execute("SELECT * FROM purchase_orders ORDER BY id DESC LIMIT 100").fetchall()
        pos = [self._build_po_payload(conn, r) for r in rows]
        conn.close()
        self._send_json({"purchase_orders": pos})

    def handle_get_po(self, po_id):
        conn = get_db()
        row = conn.execute("SELECT * FROM purchase_orders WHERE id = ?", (po_id,)).fetchone()
        if not row:
            conn.close()
            return self._send_json({"error": "Không tìm thấy đơn mua hàng"}, 404)
        payload = self._build_po_payload(conn, row)
        conn.close()
        self._send_json(payload)

    def handle_create_po(self):
        body = self._read_json()
        supplier = str(body.get("supplier", "")).strip() or "Nhà cung cấp chưa chỉ định"
        requester = str(body.get("requester", "")).strip() or "Phòng mua hàng / Kho"
        po_date = str(body.get("po_date", "")).strip() or datetime.now().strftime("%Y-%m-%d")
        expected_date = str(body.get("expected_date", "")).strip()
        note = str(body.get("note", "")).strip()
        raw_items = body.get("items") or []

        if not raw_items:
            return self._send_json({"error": "Đơn mua hàng phải có ít nhất 1 sản phẩm"}, 400)

        merged = {}
        for it in raw_items:
            code = str(it.get("item_code", "")).strip()
            try:
                qty = float(it.get("quantity", 0))
            except (TypeError, ValueError):
                qty = 0
            if code and qty > 0:
                merged[code] = merged.get(code, 0.0) + qty

        if not merged:
            return self._send_json({"error": "Số lượng đặt mua không hợp lệ"}, 400)

        conn = get_db()
        cur = conn.cursor()
        today_tag = datetime.now().strftime("%Y%m%d")
        seq = cur.execute(
            "SELECT COUNT(*) FROM purchase_orders WHERE po_code LIKE ?", (f"PO-{today_tag}-%",)
        ).fetchone()[0] + 1
        po_code = f"PO-{today_tag}-{seq:03d}"

        cur.execute(
            """
            INSERT INTO purchase_orders (po_code, supplier, requester, po_date, expected_date, note, status)
            VALUES (?, ?, ?, ?, ?, ?, 'PENDING_AUDIT')
            """,
            (po_code, supplier, requester, po_date, expected_date, note),
        )
        po_id = cur.lastrowid
        for code, qty in merged.items():
            cur.execute(
                "INSERT INTO purchase_order_items (po_id, item_code, quantity) VALUES (?, ?, ?)",
                (po_id, code, qty),
            )
        conn.commit()
        row = conn.execute("SELECT * FROM purchase_orders WHERE id = ?", (po_id,)).fetchone()
        payload = self._build_po_payload(conn, row)
        conn.close()
        self._send_json(payload, 201)

    def handle_update_po_item_qty(self, po_id, line_id):
        body = self._read_json()
        try:
            qty = float(body.get("quantity", 0))
        except (TypeError, ValueError):
            qty = 0.0
        conn = get_db()
        po = conn.execute("SELECT * FROM purchase_orders WHERE id = ?", (po_id,)).fetchone()
        if not po:
            conn.close()
            return self._send_json({"error": "Không tìm thấy đơn mua hàng"}, 404)
        if po["status"] != "PENDING_AUDIT":
            conn.close()
            return self._send_json({"error": "Chỉ được chỉnh sửa đơn mua đang chờ đối soát"}, 400)
        if qty <= 0:
            conn.execute("DELETE FROM purchase_order_items WHERE id = ? AND po_id = ?", (line_id, po_id))
        else:
            conn.execute("UPDATE purchase_order_items SET quantity = ? WHERE id = ? AND po_id = ?", (qty, line_id, po_id))
        conn.commit()
        updated = conn.execute("SELECT * FROM purchase_orders WHERE id = ?", (po_id,)).fetchone()
        payload = self._build_po_payload(conn, updated)
        conn.close()
        self._send_json(payload)

    def handle_approve_po(self, po_id):
        body = self._read_json()
        audit_note = str(body.get("audit_note", "")).strip()
        conn = get_db()
        row = conn.execute("SELECT * FROM purchase_orders WHERE id = ?", (po_id,)).fetchone()
        if not row:
            conn.close()
            return self._send_json({"error": "Không tìm thấy đơn mua hàng"}, 404)
        conn.execute(
            "UPDATE purchase_orders SET status = 'APPROVED', audit_note = ?, approved_at = CURRENT_TIMESTAMP WHERE id = ?",
            (audit_note, po_id),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM purchase_orders WHERE id = ?", (po_id,)).fetchone()
        payload = self._build_po_payload(conn, updated)
        conn.close()
        self._send_json(payload)

    def handle_reject_po(self, po_id):
        body = self._read_json()
        audit_note = str(body.get("audit_note", "")).strip() or "Từ chối: Kho vẫn còn đủ hàng tồn"
        conn = get_db()
        row = conn.execute("SELECT * FROM purchase_orders WHERE id = ?", (po_id,)).fetchone()
        if not row:
            conn.close()
            return self._send_json({"error": "Không tìm thấy đơn mua hàng"}, 404)
        conn.execute(
            "UPDATE purchase_orders SET status = 'REJECTED', audit_note = ?, approved_at = CURRENT_TIMESTAMP WHERE id = ?",
            (audit_note, po_id),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM purchase_orders WHERE id = ?", (po_id,)).fetchone()
        payload = self._build_po_payload(conn, updated)
        conn.close()
        self._send_json(payload)

    def handle_convert_po_to_receipt(self, po_id):
        conn = get_db()
        po = conn.execute("SELECT * FROM purchase_orders WHERE id = ?", (po_id,)).fetchone()
        if not po:
            conn.close()
            return self._send_json({"error": "Không tìm thấy đơn mua hàng"}, 404)
        if po["status"] == "CONVERTED" and po["receipt_id"]:
            payload = self._build_po_payload(conn, po)
            conn.close()
            return self._send_json({"po": payload, "receipt_id": po["receipt_id"]})

        lines = conn.execute(
            """
            SELECT pi.item_code, pi.quantity, i.bin_location
            FROM purchase_order_items pi
            LEFT JOIN items i ON i.code = pi.item_code
            WHERE pi.po_id = ?
            """,
            (po_id,),
        ).fetchall()
        if not lines:
            conn.close()
            return self._send_json({"error": "Đơn mua không có sản phẩm nào để tạo phiếu nhập"}, 400)

        cur = conn.cursor()
        today_str = datetime.now().strftime("%Y-%m-%d")
        today_tag = datetime.now().strftime("%Y%m%d")
        seq = cur.execute(
            "SELECT COUNT(*) FROM receipts WHERE receipt_code LIKE ?", (f"PN-{today_tag}-%",)
        ).fetchone()[0] + 1
        receipt_code = f"PN-{today_tag}-{seq:03d}"

        cur.execute(
            """
            INSERT INTO receipts (receipt_code, supplier, receipt_date, reference_no, note, status)
            VALUES (?, ?, ?, ?, ?, 'PENDING')
            """,
            (
                receipt_code,
                po["supplier"],
                po["expected_date"] or today_str,
                po["po_code"],
                f"Tạo từ đơn mua {po['po_code']}" + (f" — {po['note']}" if po["note"] else ""),
            ),
        )
        receipt_id = cur.lastrowid
        for l in lines:
            cur.execute(
                "INSERT INTO receipt_items (receipt_id, item_code, quantity, target_bin) VALUES (?, ?, ?, ?)",
                (receipt_id, l["item_code"], l["quantity"], l["bin_location"] or ""),
            )
        cur.execute(
            "UPDATE purchase_orders SET status = 'CONVERTED', receipt_id = ?, approved_at = COALESCE(approved_at, CURRENT_TIMESTAMP) WHERE id = ?",
            (receipt_id, po_id),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM purchase_orders WHERE id = ?", (po_id,)).fetchone()
        payload = self._build_po_payload(conn, updated)
        conn.close()
        self._send_json({"po": payload, "receipt_id": receipt_id, "receipt_code": receipt_code})

    def handle_delete_po(self, po_id):
        conn = get_db()
        cur = conn.execute("DELETE FROM purchase_orders WHERE id = ?", (po_id,))
        conn.commit()
        conn.close()
        if cur.rowcount == 0:
            return self._send_json({"error": "Không tìm thấy đơn mua hàng"}, 404)
        self._send_json({"ok": True})

    def handle_import_xlsx(self, mode):
        length = int(self.headers.get("Content-Length", 0))
        if length <= 0:
            return self._send_json({"error": "Không có dữ liệu file Excel"}, 400)
        raw = self.rfile.read(length)
        try:
            parsed_items = parse_xlsx_bytes(raw)
        except Exception as exc:
            return self._send_json({"error": f"Lỗi đọc file Excel: {exc}"}, 400)

        if not parsed_items:
            return self._send_json({"error": "Không đọc được dòng hàng hóa nào từ file Excel"}, 400)

        conn = get_db()
        cur = conn.cursor()

        if mode == "replace":
            cur.execute("DELETE FROM transactions")
            cur.execute("DELETE FROM items")

        inserted = 0
        updated = 0
        for it in parsed_items:
            existing = cur.execute(
                "SELECT bin_location, min_stock FROM items WHERE code = ?", (it["code"],)
            ).fetchone()

            if existing:
                bin_loc = (
                    it["bin_location"]
                    or existing["bin_location"]
                    or generate_bin_location(it["code"], it["name"], it["warehouse"], it["category"])
                )
                min_stock = it["min_stock"] if it["min_stock"] is not None else existing["min_stock"]
                cur.execute(
                    """
                    UPDATE items
                    SET name = ?, name_norm = ?, item_type = ?, category = ?, unit = ?,
                        stock = ?, min_stock = ?, warehouse = ?, bin_location = ?,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE code = ?
                    """,
                    (
                        it["name"],
                        strip_accents(f"{it['code']} {it['name']} {bin_loc} {it['warehouse']}"),
                        it["item_type"],
                        it["category"],
                        it["unit"],
                        it["stock"],
                        min_stock,
                        it["warehouse"],
                        bin_loc,
                        it["code"],
                    ),
                )
                updated += 1
            else:
                default_min = 10.0 if it["category"] == "HH" else 1.0
                min_stock = it["min_stock"] if it["min_stock"] is not None else default_min
                bin_loc = it["bin_location"] or generate_bin_location(
                    it["code"], it["name"], it["warehouse"], it["category"]
                )
                cur.execute(
                    """
                    INSERT INTO items
                    (code, name, name_norm, item_type, category, unit, stock, min_stock, warehouse, bin_location)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        it["code"],
                        it["name"],
                        strip_accents(f"{it['code']} {it['name']} {bin_loc} {it['warehouse']}"),
                        it["item_type"],
                        it["category"],
                        it["unit"],
                        it["stock"],
                        min_stock,
                        it["warehouse"],
                        bin_loc,
                    ),
                )
                inserted += 1

        conn.commit()
        conn.close()
        self._send_json(
            {
                "ok": True,
                "total_parsed": len(parsed_items),
                "inserted": inserted,
                "updated": updated,
            }
        )

    def handle_export_csv(self):
        conn = get_db()
        rows = conn.execute("SELECT * FROM items ORDER BY code ASC").fetchall()
        items = enrich_items_with_tx(conn, rows)
        conn.close()

        status_labels = {
            "negative": "THIẾU (Âm kho)",
            "zero": "HẾT HÀNG",
            "low": "SẮP THIẾU",
            "ok": "ĐỦ HÀNG",
        }

        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(
            [
                "Mã",
                "Tên hàng hóa",
                "Nhóm",
                "Kho",
                "Vị trí / Ô",
                "ĐVT",
                "Số lượng tồn",
                "Định mức tối thiểu",
                "Tình trạng thiếu",
                "Cần nhập thêm",
                "Tổng đã nhập",
                "Nhập gần nhất",
                "Ngày nhập gần nhất",
                "Tổng đã xuất",
                "Xuất gần nhất",
                "Ngày xuất gần nhất",
            ]
        )
        for it in items:
            writer.writerow(
                [
                    it["code"],
                    it["name"],
                    it["category"],
                    it["warehouse"],
                    it["bin_location"],
                    it["unit"],
                    it["stock"],
                    it["min_stock"],
                    status_labels.get(it["status"], it["status"]),
                    it["shortage_qty"] if it["is_short"] else 0,
                    it["total_in"],
                    it["last_in_qty"] if it["last_in_qty"] is not None else "",
                    it["last_in_date"] or "",
                    it["total_out"],
                    it["last_out_qty"] if it["last_out_qty"] is not None else "",
                    it["last_out_date"] or "",
                ]
            )

        data = ("\ufeff" + buf.getvalue()).encode("utf-8")
        filename = f"BaoCao_KhoHang_{datetime.now().strftime('%Y%m%d_%H%M')}.csv"
        self.send_response(200)
        self.send_header("Content-Type", "text/csv; charset=utf-8")
        self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def main():
    port = int(os.environ.get("PORT", "8765"))
    host = os.environ.get("HOST", "0.0.0.0" if os.environ.get("PORT") else "127.0.0.1")
    init_db()
    server = ThreadingHTTPServer((host, port), WarehouseHandler)
    print(f"Kho Hang Web App dang chay tai: http://{host}:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nDa dung server.")


if __name__ == "__main__":
    main()
