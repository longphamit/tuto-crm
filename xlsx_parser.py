import io
import re
import xml.etree.ElementTree as ET
import zipfile


def _col_to_index(col_str: str) -> int:
    idx = 0
    for ch in col_str:
        if 'A' <= ch <= 'Z':
            idx = idx * 26 + (ord(ch) - ord('A') + 1)
    return idx - 1


def _parse_number(val) -> float:
    if val is None:
        return 0.0
    if isinstance(val, (int, float)):
        return float(val)
    s = str(val).strip()
    if not s or s == '-' or s == '—':
        return 0.0
    neg = False
    if s.startswith('(') and s.endswith(')'):
        neg = True
        s = s[1:-1].strip()
    s = s.replace(',', '').replace(' ', '')
    try:
        num = float(s)
        return -num if neg else num
    except ValueError:
        return 0.0


def parse_xlsx_bytes(data: bytes):
    """
    Zero-dependency .xlsx parser using Python stdlib zipfile + ElementTree.
    Reads the first worksheet (or 'DANH SÁCH HÀNG HÓA, DỊCH VỤ' if present)
    and extracts warehouse items.
    """
    ns = {'main': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
    with zipfile.ZipFile(io.BytesIO(data), 'r') as zf:
        # 1. Shared strings
        shared_strings = []
        if 'xl/sharedStrings.xml' in zf.namelist():
            ss_root = ET.fromstring(zf.read('xl/sharedStrings.xml'))
            for si in ss_root.findall('main:si', ns):
                parts = []
                for t in si.iter('{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t'):
                    if t.text:
                        parts.append(t.text)
                shared_strings.append(''.join(parts))

        # 2. Pick target sheet (prefer sheet1.xml which is 'DANH SÁCH HÀNG HÓA, DỊCH VỤ')
        sheet_path = 'xl/worksheets/sheet1.xml'
        if sheet_path not in zf.namelist():
            candidates = sorted(
                n for n in zf.namelist()
                if n.startswith('xl/worksheets/sheet') and n.endswith('.xml')
            )
            if not candidates:
                raise ValueError('Không tìm thấy sheet nào trong file Excel.')
            sheet_path = candidates[0]

        root = ET.fromstring(zf.read(sheet_path))
        sheet_data = root.find('main:sheetData', ns)
        if sheet_data is None:
            return []

        rows = []
        for row_el in sheet_data.findall('main:row', ns):
            row_vals = {}
            max_col = -1
            for c in row_el.findall('main:c', ns):
                ref = c.attrib.get('r', '')
                m = re.match(r'([A-Z]+)', ref)
                col_idx = _col_to_index(m.group(1)) if m else (max_col + 1)
                if col_idx > max_col:
                    max_col = col_idx

                cell_type = c.attrib.get('t', '')
                v_el = c.find('main:v', ns)
                is_el = c.find('main:is', ns)

                val = ''
                if cell_type == 's' and v_el is not None and v_el.text is not None:
                    s_idx = int(v_el.text)
                    val = shared_strings[s_idx] if 0 <= s_idx < len(shared_strings) else ''
                elif cell_type == 'inlineStr' and is_el is not None:
                    parts = [
                        t.text for t in is_el.iter('{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t')
                        if t.text
                    ]
                    val = ''.join(parts)
                elif v_el is not None and v_el.text is not None:
                    val = v_el.text

                row_vals[col_idx] = val

            if max_col >= 0:
                arr = [row_vals.get(i, '') for i in range(max_col + 1)]
                rows.append(arr)

    # 3. Locate header row (looks for 'Mã' and 'Tên')
    header_idx = -1
    col_map = {}
    for idx, row in enumerate(rows[:15]):
        norm = [str(c).strip().lower() for c in row]
        if any(c in ('mã', 'ma', 'mã hàng', 'code') for c in norm) and any(
            c in ('tên', 'ten', 'tên hàng', 'name') for c in norm
        ):
            header_idx = idx
            for ci, cname in enumerate(norm):
                if cname in ('mã', 'ma', 'mã hàng', 'code') and 'code' not in col_map:
                    col_map['code'] = ci
                elif cname in ('tên', 'ten', 'tên hàng', 'name') and 'name' not in col_map:
                    col_map['name'] = ci
                elif 'tính chất' in cname or 'tinh chat' in cname:
                    col_map['item_type'] = ci
                elif 'nhóm' in cname or 'nhom' in cname:
                    col_map['category'] = ci
                elif 'đơn vị' in cname or 'don vi' in cname or cname == 'đvt':
                    col_map['unit'] = ci
                elif 'số lượng' in cname or 'so luong' in cname or 'tồn' in cname:
                    if 'tối thiểu' in cname or 'min' in cname:
                        col_map['min_stock'] = ci
                    elif 'stock' not in col_map:
                        col_map['stock'] = ci
                elif 'kho' in cname and 'tk' not in cname:
                    col_map['warehouse'] = ci
                elif 'vị trí' in cname or 'vi tri' in cname or cname in ('ô', 'o', 'bin', 'slot'):
                    col_map['bin_location'] = ci
                elif 'tk kho' in cname:
                    col_map['tk_kho'] = ci
            break

    if header_idx == -1:
        # Fallback to the known structure of DANH SÁCH HÀNG HÓA, DỊCH VỤ
        header_idx = 2
        col_map = {
            'code': 1,
            'name': 2,
            'item_type': 3,
            'category': 4,
            'unit': 5,
            'stock': 6,
            'warehouse': 7,
            'tk_kho': 8,
        }

    items = []
    seen_codes = set()
    for row in rows[header_idx + 1:]:
        def get(key, default=''):
            ci = col_map.get(key)
            if ci is None or ci >= len(row):
                return default
            return str(row[ci]).strip()

        code = get('code')
        name = get('name')
        if not code or not name:
            continue
        if code in seen_codes:
            continue
        seen_codes.add(code)

        stock = _parse_number(get('stock', '0'))
        min_stock_raw = get('min_stock', '')
        min_stock = _parse_number(min_stock_raw) if min_stock_raw else None

        items.append({
            'code': code,
            'name': ' '.join(name.split()),
            'item_type': get('item_type'),
            'category': get('category'),
            'unit': get('unit') or 'Cái',
            'stock': stock,
            'warehouse': get('warehouse') or 'Kho hàng hóa - Thành phẩm',
            'bin_location': get('bin_location'),
            'min_stock': min_stock,
        })

    return items
