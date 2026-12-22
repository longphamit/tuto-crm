(() => {
  const state = {
    workspace: "manager",
    tab: "dashboard",
    q: "",
    status: "all",
    warehouse: "all",
    items: [],
    total: 0,
    page: 1,
    pageSize: 30,
    olPage: 1,
    ledgerPage: 1,
    ledgerAll: [],
    ordersPage: 1,
    poPage: 1,
    receiptsPage: 1,
    selectedCode: null,
    selectedItem: null,
    bins: [],
    racks: [],
    selectedRackId: "C1",
    selectedBin: null,
    ledgerType: "all",
    ledgerQ: "",
    selectedFile: null,
    cart: [],
    pickerItem: null,
    orders: [],
    orderStageFilter: "PENDING",
    olStageFilter: "ALL",
    olItemFilter: "",
    olItemFilterName: "",
    olMonthFilter: "",
    olSearch: "",
    selectedOrderId: null,
    pickedSteps: {},
    recCart: [],
    recPickerItem: null,
    receipts: [],
    selectedReceiptId: null,
    putawaySteps: {},
    paFilter: "PENDING",
    selectedPutawayId: null,
    poCart: [],
    poPickerItem: null,
    poPickerAudit: null,
    pos: [],
    poFilter: "ALL",
    selectedPoId: null,
    reportData: null,
    repPeriod: "this_month",
    repOrderStageFilter: "ALL",
    agingFilter: "all_aged",
    agingPage: 1,
    dashTab: "out",
    dashData: null,
  };

  // --- Helpers ---
  const $ = (id) => document.getElementById(id);

  function fmtNum(n) {
    if (n === null || n === undefined || Number.isNaN(Number(n))) return "0";
    const num = Number(n);
    return Number.isInteger(num)
      ? num.toLocaleString("vi-VN")
      : num.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
  }

  function fmtVnd(n) {
    if (n === null || n === undefined || Number.isNaN(Number(n))) return "0 ₫";
    return `${Math.round(Number(n)).toLocaleString("vi-VN")} ₫`;
  }

  const LIST_PAGE_SIZE = 30;
  function renderPager(containerId, curPage, totalItems, pageSize, onPageChange) {
    const el = $(containerId);
    if (!el) return;
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    if (totalItems <= pageSize) {
      el.style.display = "none";
      el.innerHTML = "";
      return;
    }
    const safePage = Math.min(Math.max(1, curPage), totalPages);
    const from = (safePage - 1) * pageSize + 1;
    const to = Math.min(safePage * pageSize, totalItems);
    el.style.display = "flex";
    el.innerHTML = `
      <button type="button" class="btn btn-secondary btn-sm" data-pg-prev ${safePage <= 1 ? "disabled" : ""}>Trước</button>
      <span class="muted small">Trang <strong>${safePage}</strong> / ${totalPages} (${fmtNum(from)}–${fmtNum(to)} / ${fmtNum(totalItems)})</span>
      <button type="button" class="btn btn-secondary btn-sm" data-pg-next ${safePage >= totalPages ? "disabled" : ""}>Sau</button>
    `;
    const prevBtn = el.querySelector("[data-pg-prev]");
    const nextBtn = el.querySelector("[data-pg-next]");
    if (prevBtn) prevBtn.addEventListener("click", () => { if (safePage > 1) onPageChange(safePage - 1); });
    if (nextBtn) nextBtn.addEventListener("click", () => { if (safePage < totalPages) onPageChange(safePage + 1); });
  }

  function fmtDate(d) {
    if (!d) return "Chưa có";
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
    if (m) return `${m[3]}/${m[2]}/${m[1]}`;
    return d;
  }

  function todayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
  }

  async function api(url, opts = {}) {
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Lỗi máy chủ (${res.status})`);
    }
    return data;
  }

  function statusMeta(item) {
    if (item.status === "negative") {
      return {
        badgeClass: "badge-negative",
        spotClass: "spot-danger",
        shortBadge: "Âm kho",
        verdict: `Thiếu hàng (Âm ${fmtNum(Math.abs(item.stock))} ${item.unit})`,
        detail:
          item.min_stock > 0
            ? `Cần nhập bù ít nhất ${fmtNum(item.shortage_qty)} ${item.unit} để đạt mức cảnh báo (${fmtNum(item.min_stock)})`
            : `Đang âm ${fmtNum(Math.abs(item.stock))} ${item.unit}, cần nhập bù để hết âm kho`,
      };
    }
    if (item.status === "zero") {
      return {
        badgeClass: "badge-zero",
        spotClass: "spot-danger",
        shortBadge: "Hết hàng",
        verdict: "Hết hàng trong kho (0)",
        detail: `Cần nhập thêm tối thiểu ${fmtNum(item.shortage_qty)} ${item.unit}`,
      };
    }
    if (item.status === "low") {
      return {
        badgeClass: "badge-low",
        spotClass: "spot-warn",
        shortBadge: "Sắp thiếu",
        verdict: `Sắp thiếu (Thiếu ${fmtNum(item.shortage_qty)} ${item.unit})`,
        detail: `Tồn hiện tại ${fmtNum(item.stock)} thấp hơn mức cảnh báo sắp hết (${fmtNum(item.min_stock)} ${item.unit})`,
      };
    }
    return {
      badgeClass: "badge-ok",
      spotClass: "spot-ok",
      shortBadge: "Đủ hàng",
      verdict: "Đủ hàng",
      detail:
        item.min_stock > 0
          ? `Đạt mức an toàn (cảnh báo khi tồn dưới ${fmtNum(item.min_stock)} ${item.unit})`
          : `Không cảnh báo sắp hết (chỉ báo khi tồn về 0)`,
    };
  }

  // --- Data Loaders ---
  async function loadStats() {
    const s = await api("/api/stats");
    const sel = $("warehouse-filter");
    const prev = sel.value;
    sel.innerHTML = `<option value="all">Tất cả các kho (${fmtNum(s.total)})</option>`;
    const whList = $("wh-suggestions");
    whList.innerHTML = "";
    for (const w of s.warehouses) {
      const opt = document.createElement("option");
      opt.value = w.name;
      opt.textContent = `${w.name} (${fmtNum(w.count)})`;
      sel.appendChild(opt);

      const dlOpt = document.createElement("option");
      dlOpt.value = w.name;
      whList.appendChild(dlOpt);
    }
    if ([...sel.options].some((o) => o.value === prev)) {
      sel.value = prev;
    }
  }

  async function loadDashboard() {
    await loadManagerReport();
  }

  function renderDashStockTable() {
    // Unified into Manager Dashboard report tables
  }

  async function loadItems(autoSelectFirst = true) {
    const offset = (state.page - 1) * state.pageSize;
    const params = new URLSearchParams({
      q: state.q,
      status: state.status,
      warehouse: state.warehouse,
      month: $("rep-month") && $("rep-month").value ? $("rep-month").value : currentMonthISO(),
      limit: String(state.pageSize),
      offset: String(offset),
    });
    const data = await api(`/api/items?${params.toString()}`);
    state.items = data.items;
    state.total = data.total;

    const totalPages = Math.max(1, Math.ceil(data.total / state.pageSize));
    const fromIdx = data.total === 0 ? 0 : offset + 1;
    const toIdx = Math.min(offset + data.items.length, data.total);

    $("results-count").textContent =
      data.total === 0
        ? "0 kết quả"
        : `Hiển thị ${fmtNum(fromIdx)}–${fmtNum(toIdx)} / ${fmtNum(data.total)} sản phẩm`;
    $("page-info").textContent = `Trang ${state.page} / ${totalPages}`;
    $("btn-page-prev").disabled = state.page <= 1;
    $("btn-page-next").disabled = state.page >= totalPages;

    renderResultsList();
    if (state.tab === "search") syncUrlFromState({ replace: true });

    if (state.items.length === 0) {
      state.selectedCode = null;
      state.selectedItem = null;
      renderEmptyDetail("Không tìm thấy món hàng nào khớp với từ khóa.");
      return;
    }

    const stillExists = state.items.some((i) => i.code === state.selectedCode);
    if (!stillExists && autoSelectFirst) {
      selectItem(state.items[0].code);
    } else if (stillExists) {
      selectItem(state.selectedCode);
    }
  }

  function renderResultsList() {
    const list = $("results-list");
    if (!state.items.length) {
      list.innerHTML = `<div class="empty-tx">Không có món hàng phù hợp.</div>`;
      return;
    }
    list.innerHTML = state.items
      .map((item) => {
        const sm = statusMeta(item);
        const sel = item.code === state.selectedCode ? "selected" : "";
        const binHtml = item.bin_location
          ? `<span class="bin-pill">${esc(item.bin_location)}</span>`
          : `<span class="bin-pill empty">Chưa gán Ô</span>`;
        return `
          <div class="result-item ${sel}" data-code="${esc(item.code)}">
            <div class="ri-top">
              <span class="ri-code">${esc(item.code)}</span>
              <span class="stock-badge ${sm.badgeClass}">
                ${fmtNum(item.stock)} ${esc(item.unit)} • ${sm.shortBadge}
              </span>
            </div>
            <div class="ri-name">${esc(item.name)}</div>
            <div class="ri-bottom">
              ${binHtml}
              <span class="muted small">${esc(item.warehouse || "")}</span>
            </div>
          </div>
        `;
      })
      .join("");

    list.querySelectorAll(".result-item").forEach((el) => {
      el.addEventListener("click", () => selectItem(el.dataset.code));
    });
  }

  async function selectItem(code) {
    state.selectedCode = code;
    syncDetailUrl("search", code, window.location.pathname === "/products");
    document.querySelectorAll(".result-item").forEach((el) => {
      el.classList.toggle("selected", el.dataset.code === code);
    });
    const item = await api(`/api/items/${encodeURIComponent(code)}`);
    state.selectedItem = item;
    renderItemDetail(item);
  }

  function renderEmptyDetail(msg) {
    $("detail-pane").innerHTML = `
      <div class="empty-detail">
        <h3>${esc(msg)}</h3>
        <p>Thử gõ từ khóa khác (không cần gõ dấu tiếng Việt), ví dụ: <code>bulong m8</code>, <code>ban le</code>, <code>tan</code>...</p>
      </div>
    `;
  }

  function renderItemDetail(item) {
    const sm = statusMeta(item);
    const inTxs = (item.transactions || []).filter((t) => t.tx_type === "IN");
    const outTxs = (item.transactions || []).filter((t) => t.tx_type === "OUT");

    const latestInHtml = item.last_in_date
      ? `Nhập gần nhất: <strong class="tx-qty-in">+${fmtNum(item.last_in_qty)} ${esc(item.unit)}</strong> ngày <strong>${fmtDate(item.last_in_date)}</strong>`
      : `<span class="muted">Chưa có phiếu nhập nào được ghi nhận</span>`;

    const latestOutHtml = item.last_out_date
      ? `Xuất gần nhất: <strong class="tx-qty-out">-${fmtNum(item.last_out_qty)} ${esc(item.unit)}</strong> ngày <strong>${fmtDate(item.last_out_date)}</strong>`
      : `<span class="muted">Chưa có phiếu xuất nào được ghi nhận</span>`;

    const renderTxRows = (txs, type) => {
      if (!txs.length) {
        return `<div class="empty-tx">Chưa có lịch sử ${type === "IN" ? "nhập" : "xuất"} kho.</div>`;
      }
      return txs
        .map(
          (t) => `
          <div class="tx-row">
            <div>
              <div>
                <span class="${type === "IN" ? "tx-qty-in" : "tx-qty-out"}">
                  ${type === "IN" ? "+" : "-"}${fmtNum(t.quantity)} ${esc(item.unit)}
                </span>
                — <span class="tx-date-tag">${fmtDate(t.tx_date)}</span>
              </div>
              <div class="tx-meta">
                ${t.partner ? `<strong>${esc(t.partner)}</strong>` : ""}
                ${t.partner && t.note ? " • " : ""}
                ${esc(t.note || "")}
              </div>
            </div>
            <button class="tx-undo" data-del-tx="${t.id}" title="Xóa phiếu này & hoàn tác số lượng">✕</button>
          </div>
        `
        )
        .join("");
    };

    const binDisplay = item.bin_location
      ? esc(item.bin_location)
      : `<span style="color:#64748b;font-weight:700">Chưa gán vị trí Ô</span>`;

    $("detail-pane").innerHTML = `
      <div class="detail-header">
        <div>
          <div class="detail-meta">
            <span class="detail-code">${esc(item.code)}</span>
            <span class="detail-wh">${esc(item.warehouse || "Chưa phân kho")}</span>
            ${item.category ? `<span class="detail-wh">Nhóm: ${esc(item.category)}</span>` : ""}
          </div>
          <h2 class="detail-title">${esc(item.name)}</h2>
        </div>
        <div class="detail-header-actions">
          <button class="btn btn-secondary btn-sm" id="btn-edit-item">Sửa</button>
          <button class="btn btn-danger-ghost btn-sm" id="btn-delete-item">Xóa</button>
        </div>
      </div>

      <div class="spotlight-grid">
        <div class="spot-card spot-bin">
          <span class="spot-label">Vị trí đang để (Ô)</span>
          <div class="spot-big">${binDisplay}</div>
          <div class="spot-sub">
            <span>${esc(item.warehouse || "Chưa phân kho")}</span>
            <div style="display:flex;gap:6px;">
              <button class="btn btn-primary btn-sm" id="btn-quick-bin">Đổi Ô</button>
              ${
                item.bin_location
                  ? `<button class="btn btn-secondary btn-sm" id="btn-goto-map">Xem sơ đồ</button>`
                  : ""
              }
            </div>
          </div>
        </div>

        <div class="spot-card ${sm.spotClass}">
          <span class="spot-label">Tình trạng tồn kho</span>
          <div class="spot-big ${item.status === "ok" ? "text-green" : item.status === "low" ? "text-amber" : "text-red"}">${sm.verdict}</div>
          <div class="spot-sub">
            <span>${sm.detail}</span>
          </div>
        </div>

        <div class="spot-card">
          <span class="spot-label">Số lượng tồn hiện tại</span>
          <div class="spot-big ${item.stock < 0 ? "text-red" : item.stock === 0 ? "muted" : "text-blue"}">
            ${fmtNum(item.stock)} ${esc(item.unit)}
          </div>
          <div class="spot-sub">
            <span>Mức cảnh báo sắp hết: <strong>${item.min_stock > 0 ? `${fmtNum(item.min_stock)} ${esc(item.unit)}` : "Không cảnh báo (chỉ báo khi về 0)"}</strong></span>
          </div>
        </div>

        <div class="spot-card">
          <span class="spot-label">Tổng Nhập / Xuất đã ghi</span>
          <div class="spot-big">
            <span class="text-green">+${fmtNum(item.total_in)}</span>
            <span class="muted"> / </span>
            <span class="text-red">-${fmtNum(item.total_out)}</span>
            <span> ${esc(item.unit)}</span>
          </div>
          <div class="spot-sub">
            <span>${inTxs.length} lần nhập • ${outTxs.length} lần xuất</span>
          </div>
        </div>
      </div>

      <div class="action-bar">
        <button class="btn btn-in" id="btn-tx-in">+ Nhập kho</button>
        <button class="btn btn-out" id="btn-tx-out">- Xuất kho</button>
        <button class="btn btn-primary" id="btn-quick-order">+ Thêm vào đơn hàng</button>
        <button class="btn btn-secondary" id="btn-change-bin">Sửa vị trí Ô & Cảnh báo</button>
      </div>

      <div class="history-grid">
        <div class="history-card">
          <div class="history-header in-hdr">
            <span>Lịch sử NHẬP kho</span>
            <span>${inTxs.length} phiếu</span>
          </div>
          <div class="history-latest">${latestInHtml}</div>
          <div class="history-list">${renderTxRows(inTxs, "IN")}</div>
        </div>

        <div class="history-card">
          <div class="history-header out-hdr">
            <span>Lịch sử XUẤT kho</span>
            <span>${outTxs.length} phiếu</span>
          </div>
          <div class="history-latest">${latestOutHtml}</div>
          <div class="history-list">${renderTxRows(outTxs, "OUT")}</div>
        </div>
      </div>
    `;

    $("btn-tx-in").addEventListener("click", () => openTxModal(item, "IN"));
    $("btn-tx-out").addEventListener("click", () => openTxModal(item, "OUT"));
    $("btn-quick-order").addEventListener("click", () => {
      addItemToCart(item, 1);
      switchTab("orders");
      showToast(`Đã thêm ${item.code} vào đơn hàng mới!`);
    });
    $("btn-edit-item").addEventListener("click", () => openEditModal(item));
    $("btn-quick-bin").addEventListener("click", () => openEditModal(item, true));
    $("btn-change-bin").addEventListener("click", () => openEditModal(item, true));
    $("btn-delete-item").addEventListener("click", () => deleteItem(item));

    const gotoMap = $("btn-goto-map");
    if (gotoMap) {
      gotoMap.addEventListener("click", () => {
        state.selectedBin = item.bin_location;
        const m = /^([A-Z]\d+)-T\d+-O\d+$/i.exec(item.bin_location || "");
        if (m) state.selectedRackId = m[1].toUpperCase();
        switchTab("map");
      });
    }

    $("detail-pane").querySelectorAll("[data-del-tx]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Xóa phiếu này và hoàn tác số lượng tồn kho?")) return;
        try {
          const updated = await api(`/api/transactions/${btn.dataset.delTx}`, { method: "DELETE" });
          state.selectedItem = updated;
          renderItemDetail(updated);
          await Promise.all([loadStats(), loadItems(false)]);
          showToast("Đã xóa phiếu và cập nhật lại tồn kho.");
        } catch (err) {
          showToast(err.message);
        }
      });
    });
  }

  // --- Warehouse 2D Floorplan & Rack Cell Matrix ---
  async function loadBins() {
    const data = await api("/api/bins");
    state.bins = data.bins || [];
    state.racks = data.racks || [];

    // Update datalist suggestions for bin locations
    const dl = $("bin-suggestions");
    dl.innerHTML = "";
    for (const b of state.bins) {
      const opt = document.createElement("option");
      opt.value = b.bin;
      dl.appendChild(opt);
    }

    renderFloorplan();
    renderRackMatrix();
    renderBinInspector();
  }

  function openMapDrawer() {
    const drawer = $("map-drawer");
    const backdrop = $("map-drawer-backdrop");
    if (drawer) {
      drawer.classList.add("open");
      drawer.setAttribute("aria-hidden", "false");
    }
    if (backdrop) backdrop.classList.add("open");
  }

  function closeMapDrawer() {
    const drawer = $("map-drawer");
    const backdrop = $("map-drawer-backdrop");
    if (drawer) {
      drawer.classList.remove("open");
      drawer.setAttribute("aria-hidden", "true");
    }
    if (backdrop) backdrop.classList.remove("open");
  }

  if ($("btn-close-map-drawer")) $("btn-close-map-drawer").addEventListener("click", closeMapDrawer);
  if ($("map-drawer-backdrop")) $("map-drawer-backdrop").addEventListener("click", closeMapDrawer);
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && $("map-drawer") && $("map-drawer").classList.contains("open")) {
      closeMapDrawer();
    }
  });

  function renderFloorplan() {
    const canvas = $("floorplan-canvas");
    if (!canvas) return;
    if (!state.racks.length) {
      canvas.innerHTML = `<div class="empty-tx">Chưa có cấu hình sơ đồ kệ.</div>`;
      return;
    }

    canvas.innerHTML = state.racks
      .map((rk) => {
        const cls = [
          "fp-rack",
          `fp-${rk.id}`,
          rk.negative_count > 0 ? "has-negative" : rk.short_count > 0 ? "has-short" : "",
          state.selectedRackId === rk.id ? "active" : "",
        ]
          .filter(Boolean)
          .join(" ");
        return `
          <button class="${cls}" data-rack-id="${esc(rk.id)}" title="${esc(rk.label)} — ${esc(rk.desc)}">
            <div class="fp-rack-id">${esc(rk.id)}</div>
            <div class="fp-rack-dim">${rk.rows}×${rk.cols}</div>
            <div class="fp-rack-stat">${rk.item_count} SP • ${rk.occupied_cells}/${rk.total_cells} ô</div>
          </button>
        `;
      })
      .join("");

    canvas.querySelectorAll("[data-rack-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedRackId = btn.dataset.rackId;
        state.selectedBin = null;
        renderFloorplan();
        renderRackMatrix();
        renderBinInspector();
        openMapDrawer();
        syncUrlFromState({ replace: false });
      });
    });
  }

  function renderRackMatrix() {
    const card = $("rack-matrix-card");
    if (!card) return;
    const rk = state.racks.find((r) => r.id === state.selectedRackId) || state.racks[0];
    if (!rk) return;
    state.selectedRackId = rk.id;
    if ($("map-drawer-title")) $("map-drawer-title").textContent = `${rk.label} — ${rk.desc}`;
    if ($("map-drawer-sub")) $("map-drawer-sub").textContent = `Khu vực: ${rk.zone} • ${rk.rows} tầng × ${rk.cols} ô = ${rk.total_cells} ô (đang dùng ${rk.occupied_cells} ô)`;

    // Render from top tier (T{rows}) down to bottom tier (T01)
    let rowsHtml = "";
    for (let r = rk.rows; r >= 1; r--) {
      const rStr = String(r).padStart(2, "0");
      let cellsHtml = "";
      for (let c = 1; c <= rk.cols; c++) {
        const cStr = String(c).padStart(2, "0");
        const cellKey = `T${rStr}-O${cStr}`;
        const fullBin = `${rk.id}-${cellKey}`;
        const cellData = rk.cells ? rk.cells[cellKey] : null;
        let cls = "matrix-cell";
        let label = "·";
        let title = `${fullBin} (Trống)`;

        if (cellData) {
          if (cellData.negative_count > 0) cls += " occupied-neg";
          else if (cellData.short_count > 0) cls += " occupied-low";
          else cls += " occupied-ok";
          label = String(cellData.item_count);
          title = `${fullBin}: ${cellData.item_count} sản phẩm`;
        }
        if (state.selectedBin === fullBin) cls += " selected";

        cellsHtml += `<button class="${cls}" data-cell-bin="${esc(fullBin)}" title="${esc(title)}">${label}</button>`;
      }
      rowsHtml += `
        <div class="matrix-row">
          <div class="matrix-row-label">T${rStr}</div>
          <div class="matrix-cells-row" style="grid-template-columns: repeat(${rk.cols}, minmax(26px, 1fr));">
            ${cellsHtml}
          </div>
        </div>
      `;
    }

    // Column footer numbers 01..cols
    let colFooter = "";
    for (let c = 1; c <= rk.cols; c++) {
      colFooter += `<div class="matrix-col-header">O${String(c).padStart(2, "0")}</div>`;
    }

    card.innerHTML = `
      <div class="matrix-meta-row">
        <div>
          <h3 style="font-size:15px;">${esc(rk.label)} — ${esc(rk.desc)}</h3>
          <div class="muted small">Khu vực: ${esc(rk.zone)} • Chiều cao <strong>${rk.rows} tầng</strong> × Chiều ngang <strong>${rk.cols} ô</strong> = <strong>${rk.total_cells} ô</strong> (đang dùng ${rk.occupied_cells} ô)</div>
        </div>
        <div class="muted small">Số trong ô = số sản phẩm</div>
      </div>
      <div class="matrix-wrap">
        ${rowsHtml}
        <div class="matrix-row" style="margin-top:2px;">
          <div class="matrix-row-label"></div>
          <div class="matrix-cells-row" style="grid-template-columns: repeat(${rk.cols}, minmax(26px, 1fr));">
            ${colFooter}
          </div>
        </div>
      </div>
    `;

    card.querySelectorAll("[data-cell-bin]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedBin = btn.dataset.cellBin;
        renderRackMatrix();
        renderBinInspector();
        syncUrlFromState({ replace: false });
        const insp = $("bin-inspector");
        if (insp) insp.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    });
  }

  async function renderBinInspector() {
    const pane = $("bin-inspector");
    if (!pane) return;
    if (!state.selectedBin) {
      pane.innerHTML = `<div class="empty-detail"><h3>Chi tiết Ô đang chọn</h3><p>Bấm vào một ô nhỏ trên mặt đứng kệ để thêm sản phẩm, lấy hàng hoặc xem lịch sử của ô đó.</p></div>`;
      return;
    }

    const binCode = state.selectedBin;
    const b = state.bins.find((x) => x.bin === binCode);
    const items = b ? b.items : [];

    const itemsHtml = items.length
      ? items
          .map((it) => {
            const badgeCls =
              it.status === "negative"
                ? "badge-negative"
                : it.status === "zero"
                ? "badge-zero"
                : it.status === "low"
                ? "badge-low"
                : "badge-ok";
            return `
              <div class="bin-item-row">
                <div class="ri-top" style="margin-bottom:4px;">
                  <span class="ri-code">${esc(it.code)}</span>
                  <span class="stock-badge ${badgeCls}">${fmtNum(it.stock)} ${esc(it.unit)}</span>
                </div>
                <div style="font-size:13px;font-weight:600;line-height:1.35;">${esc(it.name)}</div>
                <div class="bin-item-actions">
                  <button class="btn btn-in btn-sm" data-bin-tx-in="${esc(it.code)}">+ Nhập</button>
                  <button class="btn btn-out btn-sm" data-bin-tx-out="${esc(it.code)}">- Lấy ra</button>
                  <button class="btn btn-secondary btn-sm" data-jump-code="${esc(it.code)}">Chi tiết</button>
                  <button class="btn btn-danger-ghost btn-sm" data-bin-remove="${esc(it.code)}">Gỡ khỏi ô</button>
                </div>
              </div>
            `;
          })
          .join("")
      : `<div class="empty-tx" style="padding:14px 8px;">Ô này hiện đang trống (chưa có sản phẩm nào).</div>`;

    pane.innerHTML = `
      <div style="margin-bottom:12px;padding-bottom:10px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
        <div>
          <div class="muted small">Tọa độ Ô</div>
          <h3 style="font-size:16px;margin-top:2px;">${esc(binCode)}</h3>
          <div class="muted small">${items.length} sản phẩm đang lưu trữ</div>
        </div>
        <button class="btn btn-primary btn-sm" id="btn-bin-new-sku">+ Thêm sản phẩm</button>
      </div>

      <div class="bin-add-section">
        <label for="bin-assign-search">Chọn sản phẩm có sẵn đưa vào ô ${esc(binCode)}</label>
        <div class="picker-search-wrap">
          <input type="text" id="bin-assign-search" class="text-input" placeholder="Gõ tên sản phẩm hoặc mã hàng để xếp vào ô này..." autocomplete="off" />
          <div class="picker-dropdown" id="bin-assign-dropdown"></div>
        </div>
      </div>

      <div>${itemsHtml}</div>

      <div class="bin-history-section">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-size:13px;">Lịch sử lấy & thêm tại ô ${esc(binCode)}</strong>
          <span class="muted small" id="bin-history-count">Đang tải...</span>
        </div>
        <div class="bin-history-list" id="bin-history-list">
          <div class="empty-tx">Đang tải lịch sử...</div>
        </div>
      </div>
    `;

    // New SKU directly into this bin
    $("btn-bin-new-sku").addEventListener("click", () => openEditModal(null, false, binCode));

    // Search & assign existing SKU into this bin
    let binSearchTimer = null;
    const assignInput = $("bin-assign-search");
    const assignDD = $("bin-assign-dropdown");
    assignInput.addEventListener("input", (e) => {
      const q = e.target.value.trim();
      if (!q) {
        assignDD.classList.remove("open");
        assignDD.innerHTML = "";
        return;
      }
      clearTimeout(binSearchTimer);
      binSearchTimer = setTimeout(async () => {
        try {
          const res = await api(`/api/items?q=${encodeURIComponent(q)}&limit=12`);
          if (!res.items.length) {
            assignDD.innerHTML = `<div class="empty-tx">Không tìm thấy sản phẩm khớp "${esc(q)}"</div>`;
            assignDD.classList.add("open");
            return;
          }
          assignDD.innerHTML = res.items
            .map(
              (it) => `
              <div class="picker-option" data-assign-code="${esc(it.code)}">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                  <span class="ri-code">${esc(it.code)}</span>
                  <span class="muted small">Hiện ở: ${esc(it.bin_location || "Chưa gán")}</span>
                </div>
                <div style="font-size:12.5px;font-weight:600;">${esc(it.name)}</div>
              </div>
            `
            )
            .join("");
          assignDD.classList.add("open");

          assignDD.querySelectorAll("[data-assign-code]").forEach((opt) => {
            opt.addEventListener("click", async () => {
              const code = opt.dataset.assignCode;
              try {
                await api("/api/bins/assign", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ item_code: code, bin_location: binCode }),
                });
                assignDD.classList.remove("open");
                assignInput.value = "";
                await Promise.all([loadBins(), loadStats(), loadDashboard()]);
                showToast(`Đã xếp ${code} vào ô ${binCode}!`);
              } catch (err) {
                showToast(err.message);
              }
            });
          });
        } catch (err) {
          showToast(err.message);
        }
      }, 120);
    });

    // Item actions inside bin
    pane.querySelectorAll("[data-bin-tx-in]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const item = await api(`/api/items/${encodeURIComponent(btn.dataset.binTxIn)}`);
        openTxModal(item, "IN");
      });
    });

    pane.querySelectorAll("[data-bin-tx-out]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const item = await api(`/api/items/${encodeURIComponent(btn.dataset.binTxOut)}`);
        openTxModal(item, "OUT");
      });
    });

    pane.querySelectorAll("[data-bin-remove]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const code = btn.dataset.binRemove;
        if (!confirm(`Gỡ mã ${code} ra khỏi ô ${binCode}?`)) return;
        try {
          await api("/api/bins/assign", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ item_code: code, bin_location: "" }),
          });
          await Promise.all([loadBins(), loadStats(), loadDashboard()]);
          showToast(`Đã gỡ ${code} khỏi ô ${binCode}.`);
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    pane.querySelectorAll("[data-jump-code]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const code = btn.dataset.jumpCode;
        state.q = code;
        state.page = 1;
        $("search-input").value = code;
        $("search-clear").classList.add("visible");
        state.status = "all";
        syncStatusChips();
        switchTab("search");
        loadItems(true);
      });
    });

    // Load bin history
    try {
      const hRes = await api(`/api/bins/${encodeURIComponent(binCode)}/history`);
      const logs = hRes.history || [];
      const countEl = $("bin-history-count");
      const listEl = $("bin-history-list");
      if (!countEl || !listEl || state.selectedBin !== binCode) return;
      countEl.textContent = `${logs.length} hoạt động`;

      if (!logs.length) {
        listEl.innerHTML = `<div class="empty-tx" style="padding:12px 6px;">Chưa có lịch sử thêm / lấy nào tại ô này.</div>`;
        return;
      }

      const actionMeta = {
        IN: { label: "Nhập vào ô", cls: "tx-qty-in", prefix: "+" },
        OUT: { label: "Lấy ra khỏi ô", cls: "tx-qty-out", prefix: "-" },
        ASSIGN: { label: "Xếp vào ô", cls: "text-blue", prefix: "" },
        REMOVE: { label: "Gỡ khỏi ô", cls: "muted", prefix: "" },
      };

      listEl.innerHTML = logs
        .map((l) => {
          const am = actionMeta[l.action] || { label: l.action, cls: "", prefix: "" };
          const qtyPart =
            l.action === "IN" || l.action === "OUT"
              ? `<span class="${am.cls}">${am.prefix}${fmtNum(l.quantity)} ${esc(l.unit)}</span>`
              : `<span class="${am.cls}"><strong>${am.label}</strong></span>`;
          return `
            <div class="bin-log-row">
              <div style="display:flex;justify-content:space-between;gap:6px;">
                <span>${qtyPart} • <span class="ri-code">${esc(l.item_code)}</span></span>
                <span class="muted small">${fmtDate(l.tx_date)}</span>
              </div>
              <div class="muted small" style="margin-top:2px;">
                ${esc(l.item_name)}${l.note ? ` — ${esc(l.note)}` : ""}
              </div>
            </div>
          `;
        })
        .join("");
    } catch (err) {
      const listEl = $("bin-history-list");
      if (listEl) listEl.innerHTML = `<div class="empty-tx text-red">${esc(err.message)}</div>`;
    }
  }

  // --- Ledger Tab ---
  async function loadLedger() {
    const params = new URLSearchParams({
      type: state.ledgerType,
      q: state.ledgerQ,
      limit: "500",
    });
    const data = await api(`/api/transactions?${params.toString()}`);
    state.ledgerAll = data.transactions || [];
    state.ledgerPage = 1;
    if (state.tab === "ledger") syncUrlFromState({ replace: true });
    renderLedgerPage();
  }

  function renderLedgerPage() {
    const all = state.ledgerAll || [];
    const tbody = $("ledger-tbody");
    if (!all.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty-tx">Chưa có phiếu nhập/xuất nào phù hợp.</td></tr>`;
      renderPager("ledger-pagination", 1, 0, LIST_PAGE_SIZE, () => {});
      return;
    }
    const totalPages = Math.max(1, Math.ceil(all.length / LIST_PAGE_SIZE));
    if (state.ledgerPage > totalPages) state.ledgerPage = totalPages;
    const start = (state.ledgerPage - 1) * LIST_PAGE_SIZE;
    const pageRows = all.slice(start, start + LIST_PAGE_SIZE);

    tbody.innerHTML = pageRows
      .map(
        (t) => {
          const refLinkHtml =
            t.ref_type === "order" && t.ref_id
              ? `<div style="margin-top:4px;"><button type="button" class="btn btn-secondary btn-sm" data-ledger-order="${t.ref_id}" style="padding:2px 8px;font-size:11.5px;">Phiếu xuất ${esc(t.ref_code)} →</button></div>`
              : t.ref_type === "receipt" && t.ref_id
              ? `<div style="margin-top:4px;"><button type="button" class="btn btn-secondary btn-sm" data-ledger-receipt="${t.ref_id}" style="padding:2px 8px;font-size:11.5px;">Phiếu nhập ${esc(t.ref_code)} →</button></div>`
              : "";
          return `
        <tr>
          <td><strong>${fmtDate(t.tx_date)}</strong></td>
          <td>
            <span class="stock-badge ${t.tx_type === "IN" ? "badge-ok" : "badge-negative"}">
              ${t.tx_type === "IN" ? "Nhập kho" : "Xuất kho"}
            </span>
          </td>
          <td>
            <div class="ol-title-link" data-ledger-item="${esc(t.item_code)}" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;cursor:pointer;" title="Bấm để xem chi tiết sản phẩm">
              <span class="ri-code">${esc(t.item_code)}</span>
              <strong class="ol-customer-name">${esc(t.item_name)}</strong>
            </div>
          </td>
          <td>${t.bin_location ? `<span class="bin-pill">${esc(t.bin_location)}</span>` : "—"}</td>
          <td class="text-right ${t.tx_type === "IN" ? "tx-qty-in" : "tx-qty-out"}">
            ${t.tx_type === "IN" ? "+" : "-"}${fmtNum(t.quantity)} ${esc(t.unit)}
          </td>
          <td>${esc(t.partner || "—")}</td>
          <td>
            <div>${esc(t.note || "—")}</div>
            ${refLinkHtml}
          </td>
        </tr>
      `;
        }
      )
      .join("");

    tbody.querySelectorAll("[data-ledger-order]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = Number(btn.dataset.ledgerOrder);
        state.selectedOrderId = id;
        state.orderStageFilter = "ALL";
        switchTab("orders");
      });
    });
    tbody.querySelectorAll("[data-ledger-receipt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = Number(btn.dataset.ledgerReceipt);
        state.selectedReceiptId = id;
        switchTab("receipts");
      });
    });
    tbody.querySelectorAll("[data-ledger-item]").forEach((el) => {
      el.addEventListener("click", () => {
        const code = el.dataset.ledgerItem;
        state.selectedCode = code;
        switchTab("search");
        selectItem(code);
      });
    });
    renderPager("ledger-pagination", state.ledgerPage, all.length, LIST_PAGE_SIZE, (p) => {
      state.ledgerPage = p;
      renderLedgerPage();
    });
  }

  // --- Modals ---
  function openModal(id) {
    $(id).classList.add("open");
  }

  function closeModal(id) {
    $(id).classList.remove("open");
    if (id === "modal-order-detail" && /^\/sales-orders\/\d+\/?$/.test(window.location.pathname)) {
      const backUrl = buildUrlForState(state.tab, null);
      window.history.replaceState({ tab: state.tab }, "", backUrl);
    }
  }

  function openTxModal(item, type) {
    $("tx-item-code").value = item.code;
    $("tx-type").value = type;
    $("modal-tx-title").textContent = type === "IN" ? "Ghi phiếu NHẬP kho" : "Ghi phiếu XUẤT kho";
    $("tx-partner-label").textContent = type === "IN" ? "Nhà cung cấp / Nguồn nhập" : "Bộ phận / Người nhận hàng";
    $("tx-submit-btn").textContent = type === "IN" ? "Xác nhận Nhập kho" : "Xác nhận Xuất kho";
    $("tx-submit-btn").className = `btn ${type === "IN" ? "btn-in" : "btn-out"}`;
    $("tx-item-banner").innerHTML = `
      <strong>${esc(item.code)}</strong> — ${esc(item.name)}<br/>
      <span class="muted">Vị trí: <strong>${esc(item.bin_location || "Chưa gán Ô")}</strong> • Tồn hiện tại: <strong>${fmtNum(item.stock)} ${esc(item.unit)}</strong></span>
    `;
    $("tx-qty").value = "";
    $("tx-date").value = todayISO();
    $("tx-partner").value = "";
    $("tx-note").value = "";
    openModal("modal-tx");
    setTimeout(() => $("tx-qty").focus(), 50);
  }

  function openEditModal(item = null, focusBin = false, presetBin = "") {
    const isNew = !item;
    $("edit-mode").value = isNew ? "new" : "edit";
    $("modal-edit-title").textContent = isNew
      ? presetBin
        ? `Tạo sản phẩm mới vào ô ${presetBin}`
        : "Thêm món hàng mới vào kho"
      : `Sửa vị trí Ô & thông tin — ${item.code}`;
    $("edit-code").value = isNew ? "" : item.code;
    $("edit-code").disabled = !isNew;
    $("edit-name").value = isNew ? "" : item.name;
    $("edit-unit").value = isNew ? "Cái" : item.unit;
    $("edit-bin").value = isNew ? presetBin || "" : item.bin_location || "";
    $("edit-warehouse").value = isNew ? "Kho hàng hóa - Thành phẩm" : item.warehouse || "";
    $("edit-stock").value = isNew ? 0 : item.stock;
    const minVal = isNew ? 10 : Number(item.min_stock || 0);
    const noAlert = !isNew && minVal <= 0;
    $("edit-no-alert").checked = noAlert;
    $("edit-min-stock").disabled = noAlert;
    $("edit-min-stock").value = noAlert ? "" : minVal;
    if ($("edit-cost-price")) $("edit-cost-price").value = isNew ? 0 : Number(item.cost_price || 0);
    if ($("edit-sale-price")) $("edit-sale-price").value = isNew ? 0 : Number(item.sale_price || 0);
    openModal("modal-edit");
    setTimeout(() => (focusBin ? $("edit-bin") : isNew ? $("edit-code") : $("edit-name")).focus(), 50);
  }

  async function deleteItem(item) {
    if (!confirm(`Bạn chắc chắn muốn xóa mã hàng ${item.code} (${item.name})?`)) return;
    try {
      await api(`/api/items/${encodeURIComponent(item.code)}`, { method: "DELETE" });
      state.selectedCode = null;
      await Promise.all([loadStats(), loadDashboard(), loadItems(true), loadBins()]);
      showToast(`Đã xóa mã hàng ${item.code}.`);
    } catch (err) {
      showToast(err.message);
    }
  }

  // --- Tabs & Filters ---
  const TAB_TITLES = {
    dashboard: "Tổng quan (Dashboard)",
    reports: "Thống kê quản lý",
    search: "Sản phẩm",
    po: "Đơn mua",
    receipts: "Phiếu nhập kho",
    putaway: "Xếp hàng vào ô",
    "orders-list": "Đơn bán",
    orders: "Phiếu xuất kho",
    map: "Sơ đồ Kệ / Ô kho",
    ledger: "Sổ theo dõi Nhập / Xuất",
  };

  const TAB_ROUTES = {
    dashboard: "/dashboard",
    reports: "/dashboard",
    search: "/products",
    "orders-list": "/sales-orders",
    po: "/purchase-orders",
    orders: "/export-slips",
    receipts: "/import-slips",
    putaway: "/putaway",
    map: "/warehouse-map",
    ledger: "/ledger",
  };

  const ROUTE_TO_TAB = {
    "/": "dashboard",
    "/dashboard": "dashboard",
    "/products": "search",
    "/sales-orders": "orders-list",
    "/purchase-orders": "po",
    "/export-slips": "orders",
    "/import-slips": "receipts",
    "/putaway": "putaway",
    "/warehouse-map": "map",
    "/ledger": "ledger",
  };

  function buildUrlForState(tab, explicitDetailId) {
    const base = TAB_ROUTES[tab] || "/dashboard";
    let detailId = explicitDetailId;
    if (detailId === undefined) {
      if (tab === "search" && state.selectedCode) detailId = state.selectedCode;
      else if (tab === "orders" && state.selectedOrderId) detailId = state.selectedOrderId;
      else if (tab === "receipts" && state.selectedReceiptId) detailId = state.selectedReceiptId;
      else if (tab === "po" && state.selectedPoId) detailId = state.selectedPoId;
      else if (tab === "putaway" && state.selectedPutawayId) detailId = state.selectedPutawayId;
    }
    const path = detailId != null && detailId !== "" ? `${base}/${encodeURIComponent(String(detailId))}` : base;

    const p = new URLSearchParams();
    if (tab === "dashboard" || tab === "reports") {
      if (state.repPeriod && state.repPeriod !== "this_month") p.set("period", state.repPeriod);
      const mVal = $("rep-month") && $("rep-month").value ? $("rep-month").value : "";
      if (state.repPeriod === "custom_month" && mVal) p.set("month", mVal);
      const cmpActive = document.querySelector('#dash-report-tabs .dash-rtab[data-drtab="compare"]')?.classList.contains("active");
      if (cmpActive) p.set("view", "compare");
    } else if (tab === "search") {
      if (state.status && state.status !== "all") p.set("status", state.status);
      if (state.warehouse && state.warehouse !== "all") p.set("warehouse", state.warehouse);
      if (state.q && state.q.trim()) p.set("q", state.q.trim());
    } else if (tab === "orders-list") {
      if (state.olStageFilter && state.olStageFilter !== "ALL") p.set("stage", state.olStageFilter);
      if (state.olMonthFilter) p.set("month", state.olMonthFilter);
      if (state.olItemFilter) p.set("item", state.olItemFilter);
      if (state.olSearch && state.olSearch.trim()) p.set("q", state.olSearch.trim());
    } else if (tab === "po") {
      if (state.poFilter && state.poFilter !== "ALL") p.set("status", state.poFilter);
    } else if (tab === "orders") {
      if (state.orderStageFilter && state.orderStageFilter !== "PENDING") p.set("status", state.orderStageFilter);
    } else if (tab === "putaway") {
      if (state.paFilter && state.paFilter !== "PENDING") p.set("status", state.paFilter);
    } else if (tab === "map") {
      if (state.selectedRackId) p.set("rack", state.selectedRackId);
      if (state.selectedBin) p.set("bin", state.selectedBin);
    } else if (tab === "ledger") {
      if (state.ledgerType && state.ledgerType !== "all") p.set("type", state.ledgerType);
      if (state.ledgerQ && state.ledgerQ.trim()) p.set("q", state.ledgerQ.trim());
    }
    const qs = p.toString();
    return qs ? `${path}?${qs}` : path;
  }

  function syncUrlFromState(opts = {}) {
    const { replace = true, detailId } = opts;
    const target = buildUrlForState(state.tab, detailId);
    const current = window.location.pathname + window.location.search;
    if (current === target) return;
    if (replace) {
      window.history.replaceState({ tab: state.tab, detailId }, "", target);
    } else {
      window.history.pushState({ tab: state.tab, detailId }, "", target);
    }
  }

  function syncDetailUrl(tab, idOrCode, replace = false) {
    if (state.tab !== tab || idOrCode == null || idOrCode === "") return;
    syncUrlFromState({ replace, detailId: idOrCode });
  }

  function switchTab(tab, opts = {}) {
    state.tab = tab;
    if (!opts.skipHistory) {
      syncUrlFromState({ replace: false });
    }
    const hdr = $("header-section-name");
    if (hdr) hdr.textContent = TAB_TITLES[tab] || "Quản trị kho";
    document.querySelectorAll(".nav-tab").forEach((b) =>
      b.classList.toggle("active", b.dataset.tab === tab)
    );
    document.querySelectorAll(".view").forEach((v) =>
      v.classList.toggle("active", v.id === `view-${tab}`)
    );
    if (tab === "dashboard") loadDashboard();
    if (tab === "reports") loadManagerReport();
    if (tab === "map") loadBins();
    if (tab === "ledger") loadLedger();
    if (tab === "orders-list") {
      loadOrdersListView();
    }
    if (tab === "orders") {
      if (!$("ord-date").value) $("ord-date").value = todayISO();
      const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
      if ($("ord-exp-export") && !$("ord-exp-export").value) $("ord-exp-export").value = addDays(new Date(), 1);
      if ($("ord-due-date") && !$("ord-due-date").value) $("ord-due-date").value = addDays(new Date(), 3);
      loadOrders();
    }
    if (tab === "po") {
      if (!$("po-date").value) $("po-date").value = todayISO();
      loadPOs();
    }
    if (tab === "receipts") {
      if (!$("rec-date").value) $("rec-date").value = todayISO();
      loadReceipts();
    }
    if (tab === "putaway") {
      loadPutawayView();
    }
    if (tab === "search") {
      loadItems(true);
      $("search-input").focus();
    }
  }

  function syncStatusChips() {
    document.querySelectorAll("#status-chips .chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.status === state.status);
    });
  }

  // --- Wire Events ---
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  // Dashboard interactions
  const runDashSearch = () => {
    const q = $("dash-quick-search").value.trim();
    state.q = q;
    state.page = 1;
    state.status = "all";
    $("search-input").value = q;
    $("search-clear").classList.toggle("visible", q.length > 0);
    syncStatusChips();
    switchTab("search");
  };
  $("btn-dash-search").addEventListener("click", runDashSearch);
  $("dash-quick-search").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      runDashSearch();
    }
  });

  // Pagination controls
  $("btn-page-prev").addEventListener("click", () => {
    if (state.page > 1) {
      state.page -= 1;
      loadItems(true);
    }
  });
  $("btn-page-next").addEventListener("click", () => {
    const totalPages = Math.max(1, Math.ceil(state.total / state.pageSize));
    if (state.page < totalPages) {
      state.page += 1;
      loadItems(true);
    }
  });

  document.querySelectorAll("#status-chips .chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      state.status = chip.dataset.status;
      state.page = 1;
      syncStatusChips();
      loadItems(true);
    });
  });

  $("warehouse-filter").addEventListener("change", (e) => {
    state.warehouse = e.target.value;
    state.page = 1;
    loadItems(true);
  });

  let searchTimer = null;
  $("search-input").addEventListener("input", (e) => {
    state.q = e.target.value;
    state.page = 1;
    $("search-clear").classList.toggle("visible", state.q.length > 0);
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadItems(true), 120);
  });

  $("search-clear").addEventListener("click", () => {
    state.q = "";
    state.page = 1;
    $("search-input").value = "";
    $("search-clear").classList.remove("visible");
    $("search-input").focus();
    loadItems(true);
  });

  // Keyboard navigation
  document.addEventListener("keydown", (e) => {
    const tag = document.activeElement?.tagName;
    if (e.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA") {
      e.preventDefault();
      switchTab("search");
      $("search-input").focus();
      $("search-input").select();
      return;
    }
    if (e.key === "Escape") {
      document.querySelectorAll(".modal-backdrop.open").forEach((m) => m.classList.remove("open"));
      return;
    }
    if (state.tab === "search" && !document.querySelector(".modal-backdrop.open")) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (!state.items.length) return;
        e.preventDefault();
        const idx = state.items.findIndex((i) => i.code === state.selectedCode);
        const next =
          e.key === "ArrowDown"
            ? Math.min(idx + 1, state.items.length - 1)
            : Math.max(idx - 1, 0);
        selectItem(state.items[next].code);
        const rowEl = document.querySelector(`.result-item[data-code="${CSS.escape(state.items[next].code)}"]`);
        if (rowEl) rowEl.scrollIntoView({ block: "nearest" });
      }
    }
  });

  // Modals close
  document.querySelectorAll("[data-close]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.dataset.close));
  });
  document.querySelectorAll(".modal-backdrop").forEach((bg) => {
    bg.addEventListener("click", (e) => {
      if (e.target === bg) bg.classList.remove("open");
    });
  });

  // Add item button & Header new receipt / order buttons
  $("btn-add-item").addEventListener("click", () => openEditModal(null));
  const hdrNewReceipt = $("btn-header-new-receipt");
  if (hdrNewReceipt) {
    hdrNewReceipt.addEventListener("click", () => {
      switchTab("receipts");
      openCreateReceiptModal();
    });
  }
  const hdrNewOrder = $("btn-header-new-order");
  if (hdrNewOrder) {
    hdrNewOrder.addEventListener("click", () => {
      switchTab("orders");
      openCreateOrderModal();
    });
  }

  // Auto-generate racks/bins by SKU & Warehouse
  const autoGenBtn = $("btn-auto-gen-bins");
  if (autoGenBtn) {
    autoGenBtn.addEventListener("click", async () => {
      if (!confirm("Tự động phân bổ lại toàn bộ sản phẩm vào các Kệ / Tầng / Ô theo sơ đồ kho?")) return;
      try {
        const res = await api("/api/bins/auto-generate?overwrite=true", { method: "POST" });
        state.selectedBin = null;
        await Promise.all([loadStats(), loadItems(false), loadBins()]);
        showToast(`Đã phân bổ lại Kệ/Ô cho ${fmtNum(res.updated)} sản phẩm!`);
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  // Form submit: Nhập / Xuất
  $("form-tx").addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = {
      item_code: $("tx-item-code").value,
      tx_type: $("tx-type").value,
      quantity: Number($("tx-qty").value),
      tx_date: $("tx-date").value,
      partner: $("tx-partner").value,
      note: $("tx-note").value,
    };
    try {
      const updated = await api("/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      closeModal("modal-tx");
      state.selectedItem = updated;
      if (state.tab === "search") renderItemDetail(updated);
      await Promise.all([loadStats(), loadDashboard(), loadItems(false), loadBins()]);
      showToast(
        payload.tx_type === "IN"
          ? `Đã nhập +${fmtNum(payload.quantity)} ${updated.unit} cho ${updated.code}!`
          : `Đã xuất -${fmtNum(payload.quantity)} ${updated.unit} cho ${updated.code}!`
      );
    } catch (err) {
      showToast(err.message);
    }
  });

  // Toggle "Không cảnh báo sắp hết" checkbox in Add/Edit Product modal
  $("edit-no-alert").addEventListener("change", (e) => {
    const off = e.target.checked;
    $("edit-min-stock").disabled = off;
    if (off) {
      $("edit-min-stock").value = "";
    } else if (!$("edit-min-stock").value || Number($("edit-min-stock").value) <= 0) {
      $("edit-min-stock").value = "10";
      $("edit-min-stock").focus();
    }
  });

  // Form submit: Edit / Create Item
  $("form-edit").addEventListener("submit", async (e) => {
    e.preventDefault();
    const mode = $("edit-mode").value;
    const code = $("edit-code").value.trim().toUpperCase();
    const noAlert = $("edit-no-alert").checked;
    const payload = {
      code,
      name: $("edit-name").value.trim(),
      unit: $("edit-unit").value.trim() || "Cái",
      bin_location: $("edit-bin").value.trim(),
      warehouse: $("edit-warehouse").value.trim(),
      stock: Number($("edit-stock").value || 0),
      min_stock: noAlert ? 0 : Math.max(0, Number($("edit-min-stock").value || 0)),
      cost_price: $("edit-cost-price") ? Math.max(0, Number($("edit-cost-price").value || 0)) : 0,
      sale_price: $("edit-sale-price") ? Math.max(0, Number($("edit-sale-price").value || 0)) : 0,
    };
    try {
      const saved =
        mode === "new"
          ? await api("/api/items", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            })
          : await api(`/api/items/${encodeURIComponent(code)}`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            });
      closeModal("modal-edit");
      state.selectedCode = saved.code;
      state.selectedItem = saved;
      renderItemDetail(saved);
      await Promise.all([loadStats(), loadItems(false), loadBins()]);
      showToast(mode === "new" ? `Đã thêm mã hàng ${saved.code}!` : `Đã lưu vị trí Ô & thông tin ${saved.code}!`);
    } catch (err) {
      showToast(err.message);
    }
  });

  // Ledger filters
  let ledgerTimer = null;
  $("ledger-search").addEventListener("input", (e) => {
    state.ledgerQ = e.target.value;
    clearTimeout(ledgerTimer);
    ledgerTimer = setTimeout(() => loadLedger(), 150);
  });

  document.querySelectorAll("#ledger-type-chips .chip").forEach((c) => {
    c.addEventListener("click", () => {
      state.ledgerType = c.dataset.type;
      document.querySelectorAll("#ledger-type-chips .chip").forEach((x) =>
        x.classList.toggle("active", x.dataset.type === state.ledgerType)
      );
      loadLedger();
    });
  });

  // Import Excel Modal
  $("btn-open-import").addEventListener("click", () => {
    state.selectedFile = null;
    $("xlsx-file-input").value = "";
    $("xlsx-file-name").textContent = "";
    $("import-status").textContent = "";
    $("btn-run-import").disabled = true;
    openModal("modal-import");
  });

  const dz = $("xlsx-dropzone");
  const fileInput = $("xlsx-file-input");

  function setSelectedFile(file) {
    if (!file || !file.name.toLowerCase().endsWith(".xlsx")) {
      showToast("Vui lòng chọn đúng file Excel có đuôi .xlsx");
      return;
    }
    state.selectedFile = file;
    $("xlsx-file-name").textContent = `📄 ${file.name} (${(file.size / 1024).toFixed(1)} KB)`;
    $("btn-run-import").disabled = false;
  }

  dz.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", (e) => {
    if (e.target.files[0]) setSelectedFile(e.target.files[0]);
  });
  dz.addEventListener("dragover", (e) => {
    e.preventDefault();
    dz.classList.add("dragover");
  });
  dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
  dz.addEventListener("drop", (e) => {
    e.preventDefault();
    dz.classList.remove("dragover");
    if (e.dataTransfer.files[0]) setSelectedFile(e.dataTransfer.files[0]);
  });

  $("btn-run-import").addEventListener("click", async () => {
    if (!state.selectedFile) return;
    const mode = document.querySelector('input[name="import-mode"]:checked').value;
    $("btn-run-import").disabled = true;
    $("import-status").textContent = "⏳ Đang đọc và nạp dữ liệu từ file Excel...";
    try {
      const buf = await state.selectedFile.arrayBuffer();
      const res = await api(`/api/import-xlsx?mode=${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: buf,
      });
      $("import-status").innerHTML = `<span class="text-green">✅ Thành công! Đã đọc ${fmtNum(res.total_parsed)} mặt hàng (Thêm mới: ${fmtNum(res.inserted)}, Cập nhật: ${fmtNum(res.updated)}).</span>`;
      await Promise.all([loadStats(), loadDashboard(), loadItems(true), loadBins()]);
      showToast(`Đã nạp ${fmtNum(res.total_parsed)} mặt hàng từ Excel!`);
    } catch (err) {
      $("import-status").innerHTML = `<span class="text-red">❌ ${esc(err.message)}</span>`;
      $("btn-run-import").disabled = false;
    }
  });

  // =========================================================================
  // ORDERS & PICKING GUIDE (LÊN ĐƠN HÀNG & HƯỚNG DẪN LẤY HÀNG)
  // =========================================================================
  function addItemToCart(item, qty) {
    const numQty = Number(qty);
    if (!item || !numQty || numQty <= 0) return;
    const existing = state.cart.find((c) => c.code === item.code);
    if (existing) {
      existing.quantity = Math.round((existing.quantity + numQty) * 100) / 100;
      existing.stock = item.stock;
      existing.bin_location = item.bin_location;
    } else {
      state.cart.push({
        code: item.code,
        name: item.name,
        unit: item.unit || "Cái",
        stock: item.stock,
        bin_location: item.bin_location || "",
        warehouse: item.warehouse || "",
        quantity: numQty,
      });
    }
    renderCart();
  }

  function renderCart() {
    const list = $("cart-list");
    $("cart-count").textContent = state.cart.length;
    const totalQty = state.cart.reduce((acc, c) => acc + Number(c.quantity || 0), 0);
    $("cart-total-qty").textContent = state.cart.length ? `Tổng SL: ${fmtNum(totalQty)}` : "";
    $("btn-create-order").disabled = state.cart.length === 0;

    if (!state.cart.length) {
      list.innerHTML = `<div class="empty-tx">Chưa có sản phẩm nào. Tìm và bấm "+ Thêm" ở trên.</div>`;
      return;
    }

    list.innerHTML = state.cart
      .map((c, idx) => {
        const isShort = c.stock < c.quantity;
        const missing = Math.max(0, c.quantity - Math.max(c.stock, 0));
        return `
          <div class="cart-row">
            <div style="min-width:0;flex:1;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="ri-code">${esc(c.code)}</span>
                <span class="bin-pill" style="font-size:11px;padding:2px 7px;">${esc(c.bin_location || "Chưa gán Ô")}</span>
              </div>
              <div style="font-weight:600;margin-top:3px;line-height:1.3;">${esc(c.name)}</div>
              <div class="small ${isShort ? "text-red" : "muted"}" style="margin-top:2px;">
                Tồn hiện tại: <strong>${fmtNum(c.stock)} ${esc(c.unit)}</strong>
                ${isShort ? `• Thiếu ${fmtNum(missing)} ${esc(c.unit)}` : "• Đủ lấy"}
              </div>
            </div>
            <div class="cart-row-controls">
              <input type="number" class="cart-qty-input" data-cart-idx="${idx}" value="${c.quantity}" min="0.01" step="any" />
              <span class="muted small">${esc(c.unit)}</span>
              <button type="button" class="tx-undo" data-cart-del="${idx}" title="Xóa khỏi đơn">✕</button>
            </div>
          </div>
        `;
      })
      .join("");

    list.querySelectorAll("[data-cart-idx]").forEach((inp) => {
      inp.addEventListener("change", (e) => {
        const i = Number(e.target.dataset.cartIdx);
        const val = Number(e.target.value);
        if (val > 0) {
          state.cart[i].quantity = val;
          renderCart();
        }
      });
    });

    list.querySelectorAll("[data-cart-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.cart.splice(Number(btn.dataset.cartDel), 1);
        renderCart();
      });
    });
  }

  let pickerTimer = null;
  $("ord-item-search").addEventListener("input", (e) => {
    const q = e.target.value.trim();
    state.pickerItem = null;
    $("ord-selected-preview").textContent = "";
    const dd = $("ord-picker-dropdown");
    if (!q) {
      dd.classList.remove("open");
      dd.innerHTML = "";
      return;
    }
    clearTimeout(pickerTimer);
    pickerTimer = setTimeout(async () => {
      try {
        const res = await api(`/api/items?q=${encodeURIComponent(q)}&limit=15`);
        if (!res.items.length) {
          dd.innerHTML = `<div class="empty-tx">Không tìm thấy sản phẩm khớp "${esc(q)}"</div>`;
          dd.classList.add("open");
          return;
        }
        dd.innerHTML = res.items
          .map(
            (it) => `
            <div class="picker-option" data-pick-code="${esc(it.code)}">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <span class="ri-code">${esc(it.code)}</span>
                <span class="stock-badge ${it.stock <= 0 ? "badge-negative" : "badge-ok"}">Tồn: ${fmtNum(it.stock)} ${esc(it.unit)}</span>
              </div>
              <div style="font-size:13px;font-weight:600;">${esc(it.name)}</div>
              <div class="small muted">${esc(it.bin_location || "Chưa gán Ô")} • ${esc(it.warehouse || "")}</div>
            </div>
          `
          )
          .join("");
        dd.classList.add("open");

        dd.querySelectorAll(".picker-option").forEach((opt) => {
          opt.addEventListener("click", () => {
            const found = res.items.find((x) => x.code === opt.dataset.pickCode);
            if (!found) return;
            state.pickerItem = found;
            $("ord-item-search").value = `${found.code} — ${found.name}`;
            $("ord-selected-preview").innerHTML = `Đã chọn: <strong>${esc(found.code)}</strong> • Vị trí: <strong>${esc(found.bin_location || "Chưa gán Ô")}</strong> • Tồn: <strong>${fmtNum(found.stock)} ${esc(found.unit)}</strong>`;
            dd.classList.remove("open");
            $("ord-item-qty").focus();
            $("ord-item-qty").select();
          });
        });
      } catch (err) {
        showToast(err.message);
      }
    }, 120);
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".picker-search-wrap")) {
      $("ord-picker-dropdown").classList.remove("open");
      const recDd = $("rec-picker-dropdown");
      if (recDd) recDd.classList.remove("open");
      const poDd = $("po-picker-dropdown");
      if (poDd) poDd.classList.remove("open");
    }
  });

  $("btn-add-to-cart").addEventListener("click", () => {
    if (!state.pickerItem) {
      showToast("Vui lòng chọn 1 sản phẩm từ danh sách gợi ý trước.");
      $("ord-item-search").focus();
      return;
    }
    const qty = Number($("ord-item-qty").value);
    if (!qty || qty <= 0) {
      showToast("Số lượng phải lớn hơn 0.");
      $("ord-item-qty").focus();
      return;
    }
    addItemToCart(state.pickerItem, qty);
    state.pickerItem = null;
    $("ord-item-search").value = "";
    $("ord-selected-preview").textContent = "";
    $("ord-item-qty").value = "10";
    $("ord-item-search").focus();
  });

  $("ord-item-qty").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      $("btn-add-to-cart").click();
    }
  });

  $("btn-clear-cart").addEventListener("click", () => {
    state.cart = [];
    state.pickerItem = null;
    $("ord-customer").value = "";
    $("ord-note").value = "";
    $("ord-item-search").value = "";
    $("ord-selected-preview").textContent = "";
    renderCart();
  });

  function openCreateOrderModal() {
    const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
    if ($("ord-date") && !$("ord-date").value) $("ord-date").value = todayISO();
    if ($("ord-exp-export") && !$("ord-exp-export").value) $("ord-exp-export").value = addDays(new Date(), 1);
    if ($("ord-due-date") && !$("ord-due-date").value) $("ord-due-date").value = addDays(new Date(), 3);
    openModal("modal-create-order");
    setTimeout(() => { if ($("ord-customer")) $("ord-customer").focus(); }, 60);
  }

  if ($("btn-open-create-order")) {
    $("btn-open-create-order").addEventListener("click", openCreateOrderModal);
  }

  $("btn-create-order").addEventListener("click", async () => {
    if (!state.cart.length) return;
    const payload = {
      customer: $("ord-customer").value.trim() || "Khách lẻ / Nội bộ",
      order_date: $("ord-date").value || todayISO(),
      expected_export_date: $("ord-exp-export") ? $("ord-exp-export").value : "",
      due_date: $("ord-due-date") ? $("ord-due-date").value : "",
      note: $("ord-note").value.trim(),
      items: state.cart.map((c) => ({ item_code: c.code, quantity: c.quantity })),
    };
    try {
      const created = await api("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      state.cart = [];
      $("ord-customer").value = "";
      $("ord-note").value = "";
      renderCart();
      closeModal("modal-create-order");
      state.selectedOrderId = created.id;
      await Promise.all([loadOrders(), loadOrdersListView(), loadDashboard()]);
      renderPickingGuide(created);
      showToast(`Đã tạo đơn ${created.order_code}! Xem hướng dẫn lấy hàng bên phải.`);
    } catch (err) {
      showToast(err.message);
    }
  });

  const ORDER_STAGES = [
    { key: "PENDING_EXPORT", label: "Chờ xuất kho", short: "Chờ xuất", badgeCls: "badge-low" },
    { key: "HANDED_TO_SHIPPER", label: "Đã giao shipper", short: "Giao shipper", badgeCls: "badge-low" },
    { key: "IN_TRANSIT", label: "Đang vận chuyển", short: "Vận chuyển", badgeCls: "badge-low" },
    { key: "DELIVERED", label: "Đã giao tới người nhận", short: "Đã giao", badgeCls: "badge-ok" },
    { key: "COMPLETED", label: "Hoàn thành", short: "Hoàn thành", badgeCls: "badge-ok" },
  ];

  function getOrderStageMeta(stageKey) {
    return ORDER_STAGES.find((s) => s.key === stageKey) || ORDER_STAGES[0];
  }

  document.querySelectorAll("#order-stage-chips .chip").forEach((c) => {
    c.addEventListener("click", () => {
      state.orderStageFilter = c.dataset.ostage;
      state.ordersPage = 1;
      document.querySelectorAll("#order-stage-chips .chip").forEach((x) =>
        x.classList.toggle("active", x.dataset.ostage === state.orderStageFilter)
      );
      renderOrdersList();
      if (state.tab === "orders") syncUrlFromState({ replace: true });
    });
  });

  async function loadOrders() {
    const res = await api("/api/orders");
    state.orders = res.orders || [];

    // Update counts on export-slip status chips (Tất cả / Chờ xuất kho / Đã xuất kho)
    document.querySelectorAll("#order-stage-chips .chip").forEach((c) => {
      const k = c.dataset.ostage;
      c.classList.toggle("active", k === state.orderStageFilter);
      if (k === "ALL") {
        c.textContent = `Tất cả (${state.orders.length})`;
      } else if (k === "PENDING") {
        const cnt = state.orders.filter((o) => o.status === "PENDING").length;
        c.textContent = `Chờ xuất kho (${cnt})`;
      } else if (k === "FULFILLED") {
        const cnt = state.orders.filter((o) => o.status === "FULFILLED").length;
        c.textContent = `Đã xuất kho (${cnt})`;
      }
    });

    renderOrdersList();
    if (state.selectedOrderId) {
      const current = state.orders.find((o) => o.id === state.selectedOrderId);
      if (current) renderPickingGuide(current);
    }
  }

  function renderOrdersList() {
    const filtered = state.orders
      .filter((o) => {
        if (state.orderStageFilter === "ALL") return true;
        if (state.orderStageFilter === "PENDING" || state.orderStageFilter === "PENDING_EXPORT") return o.status === "PENDING";
        if (state.orderStageFilter === "FULFILLED") return o.status === "FULFILLED";
        return true;
      })
      .sort((a, b) => {
        const pa = a.status === "PENDING" ? 0 : 1;
        const pb = b.status === "PENDING" ? 0 : 1;
        if (pa !== pb) return pa - pb;
        return (b.id || 0) - (a.id || 0);
      });
    $("orders-count").textContent = `${filtered.length} phiếu`;

    const list = $("orders-list");
    if (!filtered.length) {
      list.innerHTML = `<div class="empty-tx">Không có phiếu xuất kho nào trong mục này.</div>`;
      renderPager("orders-pagination", 1, 0, LIST_PAGE_SIZE, () => {});
      return;
    }

    const ordTotalPages = Math.max(1, Math.ceil(filtered.length / LIST_PAGE_SIZE));
    if (state.ordersPage > ordTotalPages) state.ordersPage = ordTotalPages;
    const ordSlice = filtered.slice((state.ordersPage - 1) * LIST_PAGE_SIZE, state.ordersPage * LIST_PAGE_SIZE);

    list.innerHTML = ordSlice
      .map((o) => {
        const sel = o.id === state.selectedOrderId ? "selected" : "";
        const stBadge =
          o.status === "FULFILLED"
            ? `<span class="stock-badge badge-ok">Đã xuất kho</span>`
            : o.short_items > 0
            ? `<span class="stock-badge badge-negative">Chờ xuất (${o.short_items} SP thiếu)</span>`
            : `<span class="stock-badge badge-low">Chờ xuất kho</span>`;
        return `
          <div class="order-row-card ${sel}" data-order-id="${o.id}">
            <div class="ri-top" style="margin-bottom:4px;">
              <span class="ri-code">${esc(o.order_code)}</span>
              ${stBadge}
            </div>
            <div style="font-weight:700;font-size:13px;">${esc(o.customer)}</div>
            <div class="muted small" style="margin-top:2px;">
              Dự kiến xuất: ${fmtDate(o.expected_export_date || o.order_date)} • ${o.item_count} SP • SL: ${fmtNum(o.total_qty)}
            </div>
          </div>
        `;
      })
      .join("");

    list.querySelectorAll("[data-order-id]").forEach((el) => {
      el.addEventListener("click", async () => {
        const id = Number(el.dataset.orderId);
        state.selectedOrderId = id;
        syncDetailUrl("orders", id, false);
        list.querySelectorAll(".order-row-card").forEach((r) =>
          r.classList.toggle("selected", Number(r.dataset.orderId) === id)
        );
        const ord = await api(`/api/orders/${id}`);
        renderPickingGuide(ord);
      });
    });

    if (filtered.length && (!state.selectedOrderId || !filtered.some((o) => o.id === state.selectedOrderId))) {
      state.selectedOrderId = filtered[0].id;
      list.querySelectorAll(".order-row-card").forEach((r) =>
        r.classList.toggle("selected", Number(r.dataset.orderId) === state.selectedOrderId)
      );
      renderPickingGuide(filtered[0]);
    }
    renderPager("orders-pagination", state.ordersPage, filtered.length, LIST_PAGE_SIZE, (p) => {
      state.ordersPage = p;
      renderOrdersList();
    });
  }

  function renderPickingGuide(order) {
    if (order && order.id) syncDetailUrl("orders", order.id, true);
    const pane = $("picking-pane");
    const pickedSet = state.pickedSteps[order.id] || new Set();
    state.pickedSteps[order.id] = pickedSet;

    // Group picking items by Warehouse + Rack (Kệ) for clear walking instructions
    const zones = {};
    for (const it of order.items) {
      const rackPrefix = it.bin_location.includes("-")
        ? it.bin_location.split("-")[0].trim()
        : "Chưa gán kệ";
      const zoneKey = `${it.warehouse} — ${rackPrefix}`;
      if (!zones[zoneKey]) zones[zoneKey] = [];
      zones[zoneKey].push(it);
    }

    // Warehouse export slip ONLY cares about Chờ xuất kho vs Đã xuất kho
    const statusBadge =
      order.status === "FULFILLED"
        ? `<span class="stock-badge badge-ok">ĐÃ XUẤT KHO</span>`
        : order.short_items > 0
        ? `<span class="stock-badge badge-negative">CHỜ XUẤT KHO (${order.short_items} MÃ THIẾU)</span>`
        : `<span class="stock-badge badge-low">CHỜ XUẤT KHO — ĐỦ HÀNG</span>`;

    const stepperHtml = "";
    const logsHtml = "";

    pane.innerHTML = `
      <div class="picking-header">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
            <span class="picking-code">${esc(order.order_code)}</span>
            ${statusBadge}
          </div>
          <h2 style="font-size:18px;margin-bottom:4px;">Phiếu Yêu Cầu Xuất Kho</h2>
          <div class="muted">
            Khách hàng / Bộ phận: <strong>${esc(order.customer)}</strong> • Tạo đơn: <strong>${fmtDate(order.order_date)}</strong>
            ${order.expected_export_date ? `• Dự kiến xuất kho: <strong>${fmtDate(order.expected_export_date)}</strong>` : ""}
            ${order.due_date ? `• Dự kiến nhận hàng: <strong>${fmtDate(order.due_date)}</strong>` : ""}
            ${order.is_overdue ? ` <span class="stock-badge badge-negative">Trễ ${order.overdue_days} ngày</span>` : ""}
            ${order.note ? `<br/>Ghi chú: <strong>${esc(order.note)}</strong>` : ""}
          </div>
        </div>
        <div class="no-print" style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-secondary btn-sm" id="btn-print-pick">In phiếu xuất kho</button>
          ${
            order.status === "PENDING"
              ? `<button class="btn btn-in btn-sm" id="btn-fulfill-order">Xác nhận đã lấy & Xuất kho</button>
                 <button class="btn btn-danger-ghost btn-sm" id="btn-delete-order">Xóa đơn</button>`
              : ""
          }
        </div>
      </div>

      ${stepperHtml}
      ${logsHtml}

      <div class="picking-summary-bar">
        <div class="picking-stat">
          <div class="picking-stat-label">Số mặt hàng cần lấy</div>
          <div class="picking-stat-val text-blue">${order.item_count} sản phẩm</div>
        </div>
        <div class="picking-stat">
          <div class="picking-stat-label">Tổng số lượng</div>
          <div class="picking-stat-val">${fmtNum(order.total_qty)}</div>
        </div>
        <div class="picking-stat">
          <div class="picking-stat-label">Trạng thái tồn kho</div>
          <div class="picking-stat-val ${order.short_items > 0 ? "text-red" : "text-green"}">
            ${order.status === "FULFILLED" ? "Đã trừ kho" : order.short_items > 0 ? `Thiếu ${order.short_items} mã` : "Đủ hàng 100%"}
          </div>
        </div>
      </div>

      <p class="muted" style="margin-bottom:14px;">
        <strong>Lộ trình lấy hàng tối ưu:</strong> Danh sách đã gom tự động theo <strong>Kho → Kệ → Tầng → Ô</strong>. Tích ô kiểm bên trái khi đã lấy xong từng món.
      </p>

      ${Object.entries(zones)
        .map(
          ([zoneName, items]) => `
          <div class="picking-zone">
            <div class="picking-zone-hdr">
              <span>${esc(zoneName)}</span>
              <span>${items.length} món cần lấy</span>
            </div>
            ${items
              .map((it) => {
                const isChecked = order.status === "FULFILLED" || pickedSet.has(it.item_code);
                const stepCls = [
                  "picking-step",
                  isChecked ? "picked" : "",
                  it.is_short && !isChecked ? "short-step" : "",
                ]
                  .filter(Boolean)
                  .join(" ");
                return `
                  <div class="${stepCls}" data-step-code="${esc(it.item_code)}">
                    <input type="checkbox" class="pick-check" data-pick-toggle="${esc(it.item_code)}" ${isChecked ? "checked" : ""} ${order.status === "FULFILLED" ? "disabled" : ""} />
                    <div>
                      <div class="pick-loc-banner">
                        Bước ${it.step}: ${esc(it.bin_location || "Chưa gán vị trí Ô")}
                      </div>
                      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:3px;">
                        <span class="ri-code">${esc(it.item_code)}</span>
                        <strong style="font-size:14px;">${esc(it.name)}</strong>
                      </div>
                      <div class="muted small">
                        Kho: <strong>${esc(it.warehouse)}</strong> • Tồn trong ô: <strong>${fmtNum(it.stock)} ${esc(it.unit)}</strong>
                      </div>
                      ${
                        it.is_short
                          ? `<div class="pick-short-alert">Không đủ hàng: hiện còn ${fmtNum(it.stock)}, cần lấy ${fmtNum(it.quantity)} (thiếu ${fmtNum(it.missing_qty)} ${esc(it.unit)})</div>`
                          : ""
                      }
                    </div>
                    <div class="pick-qty-box">
                      <div class="muted small">CẦN LẤY</div>
                      <div class="pick-qty-big">${fmtNum(it.quantity)}</div>
                      <div class="muted small"><strong>${esc(it.unit)}</strong></div>
                    </div>
                  </div>
                `;
              })
              .join("")}
          </div>
        `
        )
        .join("")}
    `;

    $("btn-print-pick").addEventListener("click", () => window.print());

    pane.querySelectorAll("[data-pick-toggle]").forEach((cb) => {
      cb.addEventListener("change", (e) => {
        const code = e.target.dataset.pickToggle;
        if (e.target.checked) pickedSet.add(code);
        else pickedSet.delete(code);
        const stepEl = pane.querySelector(`.picking-step[data-step-code="${CSS.escape(code)}"]`);
        if (stepEl) stepEl.classList.toggle("picked", e.target.checked);
      });
    });

    const fulfillBtn = $("btn-fulfill-order");
    if (fulfillBtn) {
      fulfillBtn.addEventListener("click", async () => {
        if (!confirm(`Xác nhận đã lấy đủ hàng cho đơn ${order.order_code} và tự động trừ tồn kho + ghi Sổ Xuất kho?`)) return;
        try {
          const updated = await api(`/api/orders/${order.id}/fulfill`, { method: "POST" });
          await Promise.all([loadStats(), loadItems(false), loadOrders(), loadBins()]);
          renderPickingGuide(updated);
          showToast(`✅ Đã xuất kho đơn ${updated.order_code} và cập nhật tồn kho!`);
        } catch (err) {
          showToast(err.message);
        }
      });
    }

    const delBtn = $("btn-delete-order");
    if (delBtn) {
      delBtn.addEventListener("click", async () => {
        if (!confirm(`Xóa đơn hàng ${order.order_code}?`)) return;
        try {
          await api(`/api/orders/${order.id}`, { method: "DELETE" });
          state.selectedOrderId = null;
          await loadOrders();
          pane.innerHTML = `<div class="empty-detail"><div class="empty-icon">🧭</div><h3>Đã xóa đơn hàng</h3><p>Chọn đơn khác hoặc tạo đơn mới bên trái.</p></div>`;
          showToast(`Đã xóa đơn ${order.order_code}.`);
        } catch (err) {
          showToast(err.message);
        }
      });
    }
  }

  // =========================================================================
  // GOODS RECEIPTS (PHIẾU NHẬP KHO & HƯỚNG DẪN CẤT HÀNG)
  // =========================================================================
  function addItemToRecCart(item, qty) {
    const numQty = Number(qty);
    if (!item || !numQty || numQty <= 0) return;
    const existing = state.recCart.find((c) => c.code === item.code);
    if (existing) {
      existing.quantity = Math.round((existing.quantity + numQty) * 100) / 100;
      existing.stock = item.stock;
    } else {
      state.recCart.push({
        code: item.code,
        name: item.name,
        unit: item.unit || "Cái",
        stock: item.stock,
        bin_location: item.bin_location || "",
        target_bin: item.bin_location || "",
        warehouse: item.warehouse || "",
        quantity: numQty,
      });
    }
    renderRecCart();
  }

  function renderRecCart() {
    const list = $("rec-cart-list");
    $("rec-cart-count").textContent = state.recCart.length;
    const totalQty = state.recCart.reduce((acc, c) => acc + Number(c.quantity || 0), 0);
    $("rec-cart-total-qty").textContent = state.recCart.length ? `Tổng SL: ${fmtNum(totalQty)}` : "";
    $("btn-create-receipt").disabled = state.recCart.length === 0;

    if (!state.recCart.length) {
      list.innerHTML = `<div class="empty-tx">Chưa có sản phẩm nào. Tìm và bấm "Thêm" hoặc bấm "Nạp hàng thiếu" ở trên.</div>`;
      return;
    }

    list.innerHTML = state.recCart
      .map((c, idx) => {
        const afterStock = Math.round((Number(c.stock || 0) + Number(c.quantity || 0)) * 100) / 100;
        return `
          <div class="cart-row">
            <div style="min-width:0;flex:1;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="ri-code">${esc(c.code)}</span>
                <input type="text" class="text-input" data-rec-bin="${idx}" value="${esc(c.target_bin)}" placeholder="Chưa có ô..." style="padding:2px 7px;font-size:11px;width:118px;${!c.target_bin ? "border-color:#f59e0b;background:#fffbeb;" : ""}" title="Vị trí ô cất hàng khi nhập kho" />
                <button type="button" class="btn btn-secondary btn-sm" data-rec-pick-bin="${idx}" style="padding:2px 7px;font-size:11px;">Chọn ô</button>
              </div>
              <div style="font-weight:600;margin-top:3px;line-height:1.3;">${esc(c.name)}</div>
              <div class="small muted" style="margin-top:2px;">
                Tồn hiện tại: <strong>${fmtNum(c.stock)}</strong> → Sau nhập: <strong class="text-green">${fmtNum(afterStock)} ${esc(c.unit)}</strong>
              </div>
            </div>
            <div class="cart-row-controls">
              <input type="number" class="cart-qty-input" data-rec-idx="${idx}" value="${c.quantity}" min="0.01" step="any" />
              <span class="muted small">${esc(c.unit)}</span>
              <button type="button" class="tx-undo" data-rec-del="${idx}" title="Xóa khỏi phiếu">✕</button>
            </div>
          </div>
        `;
      })
      .join("");

    list.querySelectorAll("[data-rec-idx]").forEach((inp) => {
      inp.addEventListener("change", (e) => {
        const i = Number(e.target.dataset.recIdx);
        const val = Number(e.target.value);
        if (val > 0) {
          state.recCart[i].quantity = val;
          renderRecCart();
        }
      });
    });

    list.querySelectorAll("[data-rec-bin]").forEach((inp) => {
      inp.addEventListener("change", (e) => {
        const i = Number(e.target.dataset.recBin);
        state.recCart[i].target_bin = e.target.value.trim();
      });
    });

    list.querySelectorAll("[data-rec-pick-bin]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const i = Number(btn.dataset.recPickBin);
        const item = state.recCart[i];
        if (!item) return;
        openBinPickerModal(item.code, item.name, (chosenBin) => {
          state.recCart[i].target_bin = chosenBin;
          renderRecCart();
          showToast(`Đã chọn ô ${chosenBin} cho ${item.code}.`);
        });
      });
    });

    list.querySelectorAll("[data-rec-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.recCart.splice(Number(btn.dataset.recDel), 1);
        renderRecCart();
      });
    });
  }

  let recPickerTimer = null;
  $("rec-item-search").addEventListener("input", (e) => {
    const q = e.target.value.trim();
    state.recPickerItem = null;
    $("rec-selected-preview").textContent = "";
    const dd = $("rec-picker-dropdown");
    if (!q) {
      dd.classList.remove("open");
      dd.innerHTML = "";
      return;
    }
    clearTimeout(recPickerTimer);
    recPickerTimer = setTimeout(async () => {
      try {
        const res = await api(`/api/items?q=${encodeURIComponent(q)}&limit=15`);
        if (!res.items.length) {
          dd.innerHTML = `<div class="empty-tx">Không tìm thấy sản phẩm khớp "${esc(q)}"</div>`;
          dd.classList.add("open");
          return;
        }
        dd.innerHTML = res.items
          .map(
            (it) => `
            <div class="picker-option" data-rec-pick="${esc(it.code)}">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <span class="ri-code">${esc(it.code)}</span>
                <span class="stock-badge ${it.stock <= 0 ? "badge-negative" : "badge-ok"}">Tồn: ${fmtNum(it.stock)} ${esc(it.unit)}</span>
              </div>
              <div style="font-size:13px;font-weight:600;">${esc(it.name)}</div>
              <div class="small muted">${esc(it.bin_location || "Chưa gán Ô")} • ${esc(it.warehouse || "")}</div>
            </div>
          `
          )
          .join("");
        dd.classList.add("open");

        dd.querySelectorAll(".picker-option").forEach((opt) => {
          opt.addEventListener("click", () => {
            const found = res.items.find((x) => x.code === opt.dataset.recPick);
            if (!found) return;
            state.recPickerItem = found;
            $("rec-item-search").value = `${found.code} — ${found.name}`;
            $("rec-selected-preview").innerHTML = `Đã chọn: <strong>${esc(found.code)}</strong> • Vị trí: <strong>${esc(found.bin_location || "Chưa gán Ô")}</strong> • Tồn: <strong>${fmtNum(found.stock)} ${esc(found.unit)}</strong>`;
            if (found.shortage_qty && found.shortage_qty > 0) {
              $("rec-item-qty").value = found.shortage_qty;
            }
            dd.classList.remove("open");
            $("rec-item-qty").focus();
            $("rec-item-qty").select();
          });
        });
      } catch (err) {
        showToast(err.message);
      }
    }, 120);
  });

  $("btn-add-to-rec-cart").addEventListener("click", () => {
    if (!state.recPickerItem) {
      showToast("Vui lòng chọn 1 sản phẩm từ danh sách gợi ý trước.");
      $("rec-item-search").focus();
      return;
    }
    const qty = Number($("rec-item-qty").value);
    if (!qty || qty <= 0) {
      showToast("Số lượng nhập phải lớn hơn 0.");
      $("rec-item-qty").focus();
      return;
    }
    addItemToRecCart(state.recPickerItem, qty);
    state.recPickerItem = null;
    $("rec-item-search").value = "";
    $("rec-selected-preview").textContent = "";
    $("rec-item-qty").value = "50";
    $("rec-item-search").focus();
  });

  $("rec-item-qty").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      $("btn-add-to-rec-cart").click();
    }
  });

  const recNewProdBtn = $("btn-rec-new-product");
  if (recNewProdBtn) {
    recNewProdBtn.addEventListener("click", () => openEditModal(null));
  }

  // Visual Bin Picker Modal (Sơ đồ mặt bằng 12 kệ -> Ma trận Cao x Ngang)
  async function openBinPickerModal(itemCode, itemName, onSelectBin) {
    $("bp-title").textContent = `Chọn ô lưu kho — ${itemCode}`;
    $("bp-subtitle").textContent = itemName || "Bước 1: Bấm chọn Kệ trên sơ đồ mặt bằng → Bước 2: Bấm chọn Ô trên mặt đứng kệ.";
    $("bp-suggest-text").textContent = "Đang tìm ô trống phù hợp...";
    $("bp-floorplan-canvas").innerHTML = `<div class="empty-tx">Đang tải sơ đồ mặt bằng kho...</div>`;
    $("bp-grid-wrap").innerHTML = `<div class="empty-tx">Đang tải mặt đứng kệ...</div>`;
    openModal("modal-bin-picker");

    try {
      const data = await api(`/api/bins/empty?item_code=${encodeURIComponent(itemCode || "")}`);
      const occupied = data.occupied || {};
      const racks = data.racks || [];
      let activeRackId = data.recommended_rack || (racks[0] && racks[0].id) || "C1";

      if (data.suggested_bin) {
        $("bp-suggest-text").innerHTML = `Ô trống gợi ý (phù hợp nhóm hàng): <strong class="text-green">${esc(data.suggested_bin)}</strong>`;
        $("btn-bp-use-suggest").style.display = "";
        $("btn-bp-use-suggest").onclick = () => {
          closeModal("modal-bin-picker");
          onSelectBin(data.suggested_bin);
        };
      } else {
        $("bp-suggest-text").textContent = "Tất cả ô trên sơ đồ hiện đã có hàng. Bạn có thể chọn 1 ô bên dưới để ghép chung.";
        $("btn-bp-use-suggest").style.display = "none";
      }

      const renderPickerRack = (rackId) => {
        activeRackId = rackId;
        const rk = racks.find((r) => r.id === rackId) || racks[0];
        if (!rk) return;

        // 1. Render 2D Warehouse Floorplan (exact 12-rack physical layout)
        const fpCanvas = $("bp-floorplan-canvas");
        fpCanvas.innerHTML = racks
          .map((r) => {
            const cls = [
              "fp-rack",
              `fp-${r.id}`,
              r.id === activeRackId ? "active" : "",
            ]
              .filter(Boolean)
              .join(" ");
            return `
              <button type="button" class="${cls}" data-bp-rack="${esc(r.id)}" title="${esc(r.label)} — ${esc(r.desc)}">
                <div class="fp-rack-id">${esc(r.id)}</div>
                <div class="fp-rack-dim">${r.rows}×${r.cols}</div>
                <div class="fp-rack-stat">${r.empty_cells} trống / ${r.total_cells} ô</div>
              </button>
            `;
          })
          .join("");

        fpCanvas.querySelectorAll("[data-bp-rack]").forEach((b) => {
          b.addEventListener("click", () => renderPickerRack(b.dataset.bpRack));
        });

        // 2. Render Front-Elevation Cell Matrix (Height = rows x Width = cols)
        $("bp-rack-desc").innerHTML = `<strong>2. Mặt đứng ${esc(rk.label)}</strong> — ${esc(rk.desc)} • Chiều cao <strong>${rk.rows} tầng</strong> × Chiều ngang <strong>${rk.cols} ô</strong> (còn trống <strong class="text-green">${rk.empty_cells}/${rk.total_cells} ô</strong>)`;

        let rowsHtml = "";
        for (let row = rk.rows; row >= 1; row--) {
          const rStr = String(row).padStart(2, "0");
          let cellsHtml = "";
          for (let col = 1; col <= rk.cols; col++) {
            const cStr = String(col).padStart(2, "0");
            const code = `${rk.id}-T${rStr}-O${cStr}`;
            const cnt = occupied[code] || 0;
            const isSuggest = code === data.suggested_bin;
            const cls = [
              "matrix-cell",
              cnt > 0 ? "occupied-ok" : "",
              isSuggest ? "selected" : "",
            ]
              .filter(Boolean)
              .join(" ");
            const label = cnt > 0 ? String(cnt) : "·";
            const title = cnt === 0
              ? `${code} — Ô trống (bấm để chọn)`
              : `${code} — Đang có ${cnt} sản phẩm (bấm để ghép chung)`;
            cellsHtml += `<button type="button" class="${cls}" data-bp-cell="${esc(code)}" title="${esc(title)}">${label}</button>`;
          }
          rowsHtml += `
            <div class="matrix-row">
              <div class="matrix-row-label">T${rStr}</div>
              <div class="matrix-cells-row" style="grid-template-columns: repeat(${rk.cols}, minmax(26px, 1fr));">
                ${cellsHtml}
              </div>
            </div>
          `;
        }

        let colFooter = "";
        for (let col = 1; col <= rk.cols; col++) {
          colFooter += `<div class="matrix-col-header">O${String(col).padStart(2, "0")}</div>`;
        }

        $("bp-grid-wrap").innerHTML = `
          <div class="matrix-wrap">
            ${rowsHtml}
            <div class="matrix-row" style="margin-top:2px;">
              <div class="matrix-row-label"></div>
              <div class="matrix-cells-row" style="grid-template-columns: repeat(${rk.cols}, minmax(26px, 1fr));">
                ${colFooter}
              </div>
            </div>
          </div>
        `;

        $("bp-grid-wrap").querySelectorAll("[data-bp-cell]").forEach((cellBtn) => {
          cellBtn.addEventListener("click", () => {
            const chosen = cellBtn.dataset.bpCell;
            closeModal("modal-bin-picker");
            onSelectBin(chosen);
          });
        });
      };

      renderPickerRack(activeRackId);
    } catch (err) {
      $("bp-grid-wrap").innerHTML = `<div class="empty-tx text-red">${esc(err.message)}</div>`;
    }
  }

  $("btn-rec-load-shortage").addEventListener("click", async () => {
    try {
      const res = await api("/api/items?status=shortage&limit=15");
      if (!res.items.length) {
        showToast("Hiện không có sản phẩm nào đang thiếu hoặc âm kho.");
        return;
      }
      for (const it of res.items) {
        const suggest = it.shortage_qty > 0 ? it.shortage_qty : Math.max(10, Number(it.min_stock || 10));
        if (!state.recCart.find((c) => c.code === it.code)) {
          addItemToRecCart(it, suggest);
        }
      }
      showToast(`Đã nạp ${res.items.length} sản phẩm đang thiếu vào phiếu nhập kho.`);
    } catch (err) {
      showToast(err.message);
    }
  });

  $("btn-clear-rec-cart").addEventListener("click", () => {
    state.recCart = [];
    state.recPickerItem = null;
    $("rec-supplier").value = "";
    $("rec-ref").value = "";
    $("rec-note").value = "";
    $("rec-item-search").value = "";
    $("rec-selected-preview").textContent = "";
    renderRecCart();
  });

  function openCreateReceiptModal() {
    if ($("rec-date") && !$("rec-date").value) $("rec-date").value = todayISO();
    openModal("modal-create-receipt");
    setTimeout(() => { if ($("rec-supplier")) $("rec-supplier").focus(); }, 60);
  }

  function openCreatePoModal() {
    if ($("po-date") && !$("po-date").value) $("po-date").value = todayISO();
    openModal("modal-create-po");
    setTimeout(() => { if ($("po-supplier")) $("po-supplier").focus(); }, 60);
  }

  if ($("btn-open-create-receipt")) {
    $("btn-open-create-receipt").addEventListener("click", openCreateReceiptModal);
  }
  if ($("btn-open-create-po")) {
    $("btn-open-create-po").addEventListener("click", openCreatePoModal);
  }

  $("btn-create-receipt").addEventListener("click", async () => {
    if (!state.recCart.length) return;
    const payload = {
      supplier: $("rec-supplier").value.trim() || "Nhà cung cấp / Nội bộ",
      receipt_date: $("rec-date").value || todayISO(),
      reference_no: $("rec-ref").value.trim(),
      note: $("rec-note").value.trim(),
      items: state.recCart.map((c) => ({
        item_code: c.code,
        quantity: c.quantity,
        target_bin: c.target_bin || "",
      })),
    };
    try {
      const created = await api("/api/receipts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      state.recCart = [];
      $("rec-supplier").value = "";
      $("rec-ref").value = "";
      $("rec-note").value = "";
      renderRecCart();
      closeModal("modal-create-receipt");
      state.selectedReceiptId = created.id;
      await Promise.all([loadReceipts(), loadStats(), loadDashboard()]);
      renderReceiptGuide(created);
      showToast(`Đã tạo phiếu nhập kho ${created.receipt_code}.`);
    } catch (err) {
      showToast(err.message);
    }
  });

  async function loadReceipts() {
    const res = await api("/api/receipts");
    state.receipts = res.receipts || [];
    $("receipts-count").textContent = `${state.receipts.length} phiếu`;

    const list = $("receipts-list");
    if (!state.receipts.length) {
      list.innerHTML = `<div class="empty-tx">Chưa có phiếu nhập kho nào được lập.</div>`;
      renderPager("receipts-pagination", 1, 0, LIST_PAGE_SIZE, () => {});
      return;
    }

    const recTotalPages = Math.max(1, Math.ceil(state.receipts.length / LIST_PAGE_SIZE));
    if (state.receiptsPage > recTotalPages) state.receiptsPage = recTotalPages;
    const recSlice = state.receipts.slice((state.receiptsPage - 1) * LIST_PAGE_SIZE, state.receiptsPage * LIST_PAGE_SIZE);

    list.innerHTML = recSlice
      .map((r) => {
        const sel = r.id === state.selectedReceiptId ? "selected" : "";
        const stBadge =
          r.status === "COMPLETED"
            ? `<span class="stock-badge badge-ok">Đã nhập kho</span>`
            : `<span class="stock-badge badge-low">Chờ nhập kho</span>`;
        return `
          <div class="order-row-card ${sel}" data-receipt-id="${r.id}">
            <div class="ri-top" style="margin-bottom:4px;">
              <span class="ri-code">${esc(r.receipt_code)}</span>
              ${stBadge}
            </div>
            <div style="font-weight:700;font-size:13px;">${esc(r.supplier)}</div>
            <div class="muted small" style="margin-top:2px;">
              Ngày ${fmtDate(r.receipt_date)}${r.reference_no ? ` • CT: ${esc(r.reference_no)}` : ""} • ${r.item_count} SP • Tổng SL: ${fmtNum(r.total_qty)}
            </div>
          </div>
        `;
      })
      .join("");

    list.querySelectorAll("[data-receipt-id]").forEach((el) => {
      el.addEventListener("click", async () => {
        const id = Number(el.dataset.receiptId);
        state.selectedReceiptId = id;
        syncDetailUrl("receipts", id, false);
        list.querySelectorAll(".order-row-card").forEach((r) =>
          r.classList.toggle("selected", Number(r.dataset.receiptId) === id)
        );
        const rec = await api(`/api/receipts/${id}`);
        renderReceiptGuide(rec);
      });
    });

    if (state.receipts.length && (!state.selectedReceiptId || !state.receipts.some((r) => r.id === state.selectedReceiptId))) {
      state.selectedReceiptId = state.receipts[0].id;
      list.querySelectorAll(".order-row-card").forEach((r) =>
        r.classList.toggle("selected", Number(r.dataset.receiptId) === state.selectedReceiptId)
      );
    }

    if (state.selectedReceiptId) {
      const current = state.receipts.find((r) => r.id === state.selectedReceiptId);
      if (current) renderReceiptGuide(current);
    }
    renderPager("receipts-pagination", state.receiptsPage, state.receipts.length, LIST_PAGE_SIZE, (p) => {
      state.receiptsPage = p;
      renderReceiptsList();
    });
  }

  function renderReceiptGuide(rec) {
    if (rec && rec.id) syncDetailUrl("receipts", rec.id, true);
    const pane = $("receipt-pane");
    const doneSet = state.putawaySteps[rec.id] || new Set();
    state.putawaySteps[rec.id] = doneSet;

    const zones = {};
    for (const it of rec.items) {
      const bin = it.dest_bin || "";
      const rackPrefix = bin.includes("-") ? bin.split("-")[0].trim() : "Chưa gán kệ";
      const zoneKey = `${it.warehouse} — ${rackPrefix}`;
      if (!zones[zoneKey]) zones[zoneKey] = [];
      zones[zoneKey].push(it);
    }

    const statusBadge =
      rec.status === "COMPLETED"
        ? `<span class="stock-badge badge-ok">ĐÃ NHẬP KHO</span>`
        : `<span class="stock-badge badge-low">CHỜ NHẬP KHO</span>`;

    pane.innerHTML = `
      <div class="picking-header">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
            <span class="picking-code">${esc(rec.receipt_code)}</span>
            ${statusBadge}
          </div>
          <h2 style="font-size:18px;margin-bottom:4px;">Phiếu Nhập Kho & Hướng Dẫn Cất Hàng</h2>
          <div class="muted">
            Nhà cung cấp: <strong>${esc(rec.supplier)}</strong> • Ngày nhập: <strong>${fmtDate(rec.receipt_date)}</strong>
            ${rec.reference_no ? `• Chứng từ: <strong>${esc(rec.reference_no)}</strong>` : ""}
            ${rec.note ? `• Ghi chú: <strong>${esc(rec.note)}</strong>` : ""}
          </div>
        </div>
        <div class="no-print" style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-secondary btn-sm" id="btn-print-rec">In phiếu xếp vào ô (A4)</button>
          <button class="btn btn-secondary btn-sm" id="btn-open-putaway">Mở trang Xếp vào ô</button>
          ${
            rec.status === "PENDING"
              ? `<button class="btn btn-in btn-sm" id="btn-complete-rec">Xác nhận đã nhập kho</button>
                 <button class="btn btn-danger-ghost btn-sm" id="btn-delete-rec">Xóa phiếu</button>`
              : ""
          }
        </div>
      </div>

      <div class="picking-summary-bar">
        <div class="picking-stat">
          <div class="picking-stat-label">Số mặt hàng nhập</div>
          <div class="picking-stat-val text-blue">${rec.item_count} sản phẩm</div>
        </div>
        <div class="picking-stat">
          <div class="picking-stat-label">Tổng số lượng nhập</div>
          <div class="picking-stat-val text-green">+${fmtNum(rec.total_qty)}</div>
        </div>
        <div class="picking-stat">
          <div class="picking-stat-label">Trạng thái chứng từ</div>
          <div class="picking-stat-val ${rec.status === "COMPLETED" ? "text-green" : "text-amber"}">
            ${rec.status === "COMPLETED" ? "Đã cộng tồn kho" : "Chờ kiểm đếm & cất ô"}
          </div>
        </div>
      </div>

      <p class="muted" style="margin-bottom:14px;">
        <strong>Hướng dẫn cất hàng vào kệ:</strong> Hàng hóa được sắp xếp theo <strong>Kho → Kệ → Tầng → Ô</strong>. Tích ô kiểm bên trái khi đã xếp xong vào đúng vị trí.
      </p>

      ${Object.entries(zones)
        .map(
          ([zoneName, items]) => `
          <div class="picking-zone">
            <div class="picking-zone-hdr">
              <span>${esc(zoneName)}</span>
              <span>${items.length} sản phẩm cần cất</span>
            </div>
            ${items
              .map((it) => {
                const isChecked = rec.status === "COMPLETED" || doneSet.has(it.item_code);
                const stepCls = ["picking-step", isChecked ? "picked" : ""].filter(Boolean).join(" ");
                return `
                  <div class="${stepCls}" data-rec-step="${esc(it.item_code)}">
                    <input type="checkbox" class="pick-check" data-rec-toggle="${esc(it.item_code)}" ${isChecked ? "checked" : ""} ${rec.status === "COMPLETED" ? "disabled" : ""} />
                    <div>
                      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
                        ${
                          it.dest_bin
                            ? `<div class="pick-loc-banner" style="margin:0;">Vị trí cất hàng: ${esc(it.dest_bin)}</div>`
                            : `<div class="pick-loc-banner" style="margin:0;background:#fef3c7;border-color:#f59e0b;color:#92400e;">Chưa có vị trí lưu kho</div>`
                        }
                        ${
                          rec.status === "PENDING"
                            ? `${
                                !it.dest_bin
                                  ? `<button type="button" class="btn btn-in btn-sm no-print" data-rec-auto-bin="${it.id}" data-rec-code="${esc(it.item_code)}" style="padding:2px 8px;font-size:11px;">Gợi ý ô trống</button>`
                                  : ""
                              }
                               <button type="button" class="btn btn-secondary btn-sm no-print" data-rec-choose-bin="${it.id}" data-rec-code="${esc(it.item_code)}" data-rec-name="${esc(it.name)}" style="padding:2px 8px;font-size:11px;">${it.dest_bin ? "Đổi ô" : "Chọn ô trên sơ đồ"}</button>`
                            : ""
                        }
                      </div>
                      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:3px;">
                        <span class="ri-code">${esc(it.item_code)}</span>
                        <strong style="font-size:14px;">${esc(it.name)}</strong>
                      </div>
                      <div class="muted small">
                        Kho: <strong>${esc(it.warehouse)}</strong> • Tồn hiện tại: <strong>${fmtNum(it.stock)} ${esc(it.unit)}</strong>
                      </div>
                    </div>
                    <div class="pick-qty-box">
                      <div class="muted small">SỐ LƯỢNG NHẬP</div>
                      <div class="pick-qty-big text-green">+${fmtNum(it.quantity)}</div>
                      <div class="muted small"><strong>${esc(it.unit)}</strong></div>
                    </div>
                  </div>
                `;
              })
              .join("")}
          </div>
        `
        )
        .join("")}
    `;

    $("btn-print-rec").addEventListener("click", () => printPutawaySlip(rec));
    const openPaBtn = $("btn-open-putaway");
    if (openPaBtn) {
      openPaBtn.addEventListener("click", () => {
        state.selectedPutawayId = rec.id;
        state.paFilter = rec.status === "COMPLETED" ? "COMPLETED" : "PENDING";
        switchTab("putaway");
      });
    }

    pane.querySelectorAll("[data-rec-toggle]").forEach((cb) => {
      cb.addEventListener("change", (e) => {
        const code = e.target.dataset.recToggle;
        if (e.target.checked) doneSet.add(code);
        else doneSet.delete(code);
        const stepEl = pane.querySelector(`.picking-step[data-rec-step="${CSS.escape(code)}"]`);
        if (stepEl) stepEl.classList.toggle("picked", e.target.checked);
      });
    });

    pane.querySelectorAll("[data-rec-auto-bin]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const lineId = Number(btn.dataset.recAutoBin);
        const code = btn.dataset.recCode;
        try {
          const sug = await api(`/api/bins/empty?item_code=${encodeURIComponent(code)}`);
          if (!sug.suggested_bin) {
            showToast("Không còn ô trống trên sơ đồ kệ. Vui lòng chọn ô để ghép chung.");
            return;
          }
          const updated = await api(`/api/receipts/${rec.id}/items/${lineId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ target_bin: sug.suggested_bin }),
          });
          await loadReceipts();
          renderReceiptGuide(updated);
          showToast(`Đã gán ô trống ${sug.suggested_bin} cho ${code}.`);
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    pane.querySelectorAll("[data-rec-choose-bin]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const lineId = Number(btn.dataset.recChooseBin);
        const code = btn.dataset.recCode;
        const name = btn.dataset.recName;
        openBinPickerModal(code, name, async (chosenBin) => {
          try {
            const updated = await api(`/api/receipts/${rec.id}/items/${lineId}`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ target_bin: chosenBin }),
            });
            await loadReceipts();
            renderReceiptGuide(updated);
            showToast(`Đã chọn vị trí cất hàng ${chosenBin} cho ${code}.`);
          } catch (err) {
            showToast(err.message);
          }
        });
      });
    });

    const completeBtn = $("btn-complete-rec");
    if (completeBtn) {
      completeBtn.addEventListener("click", async () => {
        const missingBins = rec.items.filter((i) => !i.dest_bin).length;
        const warnText = missingBins > 0
          ? `\n\nLưu ý: Có ${missingBins} sản phẩm chưa chọn vị trí Ô (vẫn có thể cộng tồn trước và xếp ô sau trong Sơ đồ kệ).`
          : "";
        if (!confirm(`Xác nhận đã kiểm đếm và nhập kho phiếu ${rec.receipt_code}? Hệ thống sẽ tự động cộng tồn kho, ghi Sổ Nhập/Xuất và lịch sử ô kệ.${warnText}`)) return;
        try {
          const updated = await api(`/api/receipts/${rec.id}/complete`, { method: "POST" });
          await Promise.all([loadStats(), loadDashboard(), loadItems(false), loadReceipts(), loadBins()]);
          renderReceiptGuide(updated);
          showToast(`Đã xác nhận nhập kho phiếu ${updated.receipt_code} và cộng tồn kho.`);
        } catch (err) {
          showToast(err.message);
        }
      });
    }

    const delBtn = $("btn-delete-rec");
    if (delBtn) {
      delBtn.addEventListener("click", async () => {
        if (!confirm(`Xóa phiếu nhập kho ${rec.receipt_code}?`)) return;
        try {
          await api(`/api/receipts/${rec.id}`, { method: "DELETE" });
          state.selectedReceiptId = null;
          await Promise.all([loadReceipts(), loadStats(), loadDashboard()]);
          pane.innerHTML = `<div class="empty-detail"><h3>Đã xóa phiếu nhập kho</h3><p>Chọn phiếu khác hoặc lập phiếu mới bên trái.</p></div>`;
          showToast(`Đã xóa phiếu nhập kho ${rec.receipt_code}.`);
        } catch (err) {
          showToast(err.message);
        }
      });
    }
  }

  // =========================================================================
  // PUT-AWAY PAGE & A4 PRINTABLE SLIP (XẾP HÀNG VÀO Ô & IN PHIẾU XẾP Ô)
  // =========================================================================
  function printPutawaySlip(rec) {
    if (!rec) return;
    const rowsHtml = (rec.items || [])
      .map((it, idx) => {
        const binLabel = it.dest_bin
          ? `<span class="bin-box">${esc(it.dest_bin)}</span>`
          : `<span class="bin-missing">CHƯA GÁN Ô</span>`;
        return `
          <tr>
            <td class="tc">${idx + 1}</td>
            <td class="tc">${binLabel}</td>
            <td>
              <div style="font-weight:600;"><span style="font-family:Consolas,monospace;font-size:12px;">[${esc(it.item_code)}]</span> ${esc(it.name)}</div>
              <div style="font-size:11px;color:#555;">Kho: ${esc(it.warehouse || "—")}</div>
            </td>
            <td class="tc">${esc(it.unit)}</td>
            <td class="tr"><strong>${fmtNum(it.quantity)}</strong></td>
            <td class="tc"><span class="chk-box"></span></td>
            <td></td>
          </tr>
        `;
      })
      .join("");

    const printHtml = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>Phiếu Xếp Hàng Vào Ô — ${esc(rec.receipt_code)}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; }
    body { font-family: "Segoe UI", Arial, sans-serif; color: #111; font-size: 13px; margin: 0; padding: 18px; }
    .toolbar { display: flex; justify-content: flex-end; gap: 8px; margin-bottom: 14px; }
    .toolbar button { padding: 7px 14px; border: 1px solid #cbd5e1; border-radius: 6px; background: #2563eb; color: #fff; font-weight: 600; cursor: pointer; }
    .toolbar button.sec { background: #fff; color: #1e293b; }
    @media print { .toolbar { display: none; } body { padding: 0; } }
    .hdr { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px; }
    .hdr-left h1 { font-size: 20px; margin: 0 0 4px 0; letter-spacing: 0.3px; }
    .hdr-left .sub { font-size: 12px; color: #475569; }
    .hdr-right { text-align: right; font-size: 12px; }
    .code-badge { display: inline-block; font-size: 15px; font-weight: 700; border: 1.5px solid #0f172a; padding: 3px 10px; border-radius: 4px; margin-bottom: 4px; }
    .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 20px; margin-bottom: 14px; font-size: 12.5px; }
    .meta-grid div strong { color: #0f172a; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
    th, td { border: 1px solid #334155; padding: 7px 8px; vertical-align: middle; }
    th { background: #f1f5f9; font-size: 12px; text-transform: uppercase; letter-spacing: 0.2px; }
    .tc { text-align: center; }
    .tr { text-align: right; font-variant-numeric: tabular-nums; }
    .bin-box { display: inline-block; font-family: Consolas, monospace; font-size: 13px; font-weight: 700; padding: 2px 7px; border: 1.5px solid #0f172a; border-radius: 4px; background: #f8fafc; white-space: nowrap; }
    .bin-missing { display: inline-block; font-size: 11px; font-weight: 700; padding: 2px 6px; border: 1px dashed #b45309; color: #92400e; border-radius: 4px; }
    .chk-box { display: inline-block; width: 16px; height: 16px; border: 1.5px solid #0f172a; border-radius: 2px; }
    .summary { display: flex; justify-content: space-between; font-size: 12.5px; margin-bottom: 22px; padding: 8px 10px; background: #f8fafc; border: 1px solid #cbd5e1; }
    .sigs { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 20px; text-align: center; margin-top: 24px; }
    .sig-title { font-weight: 700; margin-bottom: 4px; }
    .sig-sub { font-size: 11px; color: #64748b; margin-bottom: 52px; }
  </style>
</head>
<body>
  <div class="toolbar">
    <button onclick="window.print()">In phiếu (A4)</button>
    <button class="sec" onclick="window.close()">Đóng</button>
  </div>
  <div class="hdr">
    <div class="hdr-left">
      <h1>PHIẾU XẾP HÀNG VÀO Ô</h1>
      <div class="sub">WMS Enterprise — Hướng dẫn cất hàng theo thứ tự Kho → Kệ → Tầng → Ô</div>
    </div>
    <div class="hdr-right">
      <div class="code-badge">${esc(rec.receipt_code)}</div>
      <div>Ngày in: ${fmtDate(todayISO())}</div>
    </div>
  </div>
  <div class="meta-grid">
    <div>Nhà cung cấp: <strong>${esc(rec.supplier)}</strong></div>
    <div>Ngày nhập kho: <strong>${fmtDate(rec.receipt_date)}</strong></div>
    <div>Số chứng từ / PO: <strong>${esc(rec.reference_no || "—")}</strong></div>
    <div>Ghi chú: <strong>${esc(rec.note || "—")}</strong></div>
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:36px;">STT</th>
        <th style="width:125px;">Vị trí Ô</th>
        <th>Sản phẩm</th>
        <th style="width:55px;">ĐVT</th>
        <th style="width:75px;">SL xếp</th>
        <th style="width:60px;">Đã xếp</th>
        <th style="width:105px;">Ghi chú</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>
  <div class="summary">
    <div>Tổng số mặt hàng: <strong>${rec.item_count} sản phẩm</strong></div>
    <div>Tổng số lượng cần xếp: <strong>${fmtNum(rec.total_qty)}</strong></div>
    <div>Trạng thái phiếu: <strong>${rec.status === "COMPLETED" ? "Đã nhập kho" : "Chờ xếp vào ô"}</strong></div>
  </div>
  <div class="sigs">
    <div>
      <div class="sig-title">Người lập phiếu</div>
      <div class="sig-sub">(Ký, ghi rõ họ tên)</div>
    </div>
    <div>
      <div class="sig-title">Nhân viên xếp hàng</div>
      <div class="sig-sub">(Ký, ghi rõ họ tên)</div>
    </div>
    <div>
      <div class="sig-title">Thủ kho xác nhận</div>
      <div class="sig-sub">(Ký, ghi rõ họ tên)</div>
    </div>
  </div>
</body>
</html>`;

    const win = window.open("", "_blank", "width=900,height=720");
    if (!win) {
      showToast("Trình duyệt đang chặn cửa sổ bật lên (pop-up). Vui lòng cho phép pop-up để in phiếu.");
      return;
    }
    win.document.open();
    win.document.write(printHtml);
    win.document.close();
    win.focus();
    setTimeout(() => {
      try {
        win.print();
      } catch (_) {}
    }, 250);
  }

  const paNewBtn = $("btn-pa-new-receipt");
  if (paNewBtn) {
    paNewBtn.addEventListener("click", () => {
      switchTab("receipts");
      openCreateReceiptModal();
    });
  }

  document.querySelectorAll("#pa-filter-chips .chip").forEach((c) => {
    c.addEventListener("click", () => {
      state.paFilter = c.dataset.pafilter;
      document.querySelectorAll("#pa-filter-chips .chip").forEach((x) =>
        x.classList.toggle("active", x.dataset.pafilter === state.paFilter)
      );
      loadPutawayView();
    });
  });

  async function loadPutawayView() {
    document.querySelectorAll("#pa-filter-chips .chip").forEach((x) =>
      x.classList.toggle("active", x.dataset.pafilter === state.paFilter)
    );
    const res = await api("/api/receipts");
    state.receipts = res.receipts || [];
    const filtered = state.receipts.filter((r) =>
      state.paFilter === "ALL" ? true : r.status === state.paFilter
    );

    const list = $("pa-receipts-list");
    if (!filtered.length) {
      list.innerHTML = `<div class="empty-tx">Không có phiếu nhập kho nào trong mục này.</div>`;
      $("putaway-pane").innerHTML = `
        <div class="empty-detail">
          <h3>Chưa có phiếu cần xếp hàng vào ô</h3>
          <p>Lập phiếu nhập kho mới hoặc chuyển bộ lọc sang "Tất cả" để xem các phiếu đã xếp.</p>
        </div>
      `;
      return;
    }

    if (!state.selectedPutawayId || !filtered.find((r) => r.id === state.selectedPutawayId)) {
      state.selectedPutawayId = filtered[0].id;
    }
    if (state.tab === "putaway") syncUrlFromState({ replace: true });

    list.innerHTML = filtered
      .map((r) => {
        const sel = r.id === state.selectedPutawayId ? "selected" : "";
        const unassigned = (r.items || []).filter((i) => !i.dest_bin).length;
        const badge =
          r.status === "COMPLETED"
            ? `<span class="stock-badge badge-ok">Đã xếp xong</span>`
            : unassigned > 0
            ? `<span class="stock-badge badge-negative">Thiếu ${unassigned} vị trí ô</span>`
            : `<span class="stock-badge badge-low">Sẵn sàng xếp ô</span>`;
        return `
          <div class="order-row-card ${sel}" data-pa-id="${r.id}">
            <div class="ri-top" style="margin-bottom:4px;">
              <span class="ri-code">${esc(r.receipt_code)}</span>
              ${badge}
            </div>
            <div style="font-weight:700;font-size:13px;">${esc(r.supplier)}</div>
            <div class="muted small" style="margin-top:2px;">
              Ngày ${fmtDate(r.receipt_date)} • ${r.item_count} SP • Tổng SL: +${fmtNum(r.total_qty)}
            </div>
          </div>
        `;
      })
      .join("");

    list.querySelectorAll("[data-pa-id]").forEach((el) => {
      el.addEventListener("click", async () => {
        const id = Number(el.dataset.paId);
        state.selectedPutawayId = id;
        list.querySelectorAll(".order-row-card").forEach((r) =>
          r.classList.toggle("selected", Number(r.dataset.paId) === id)
        );
        const rec = await api(`/api/receipts/${id}`);
        renderPutawayWorkspace(rec);
      });
    });

    const activeRec = filtered.find((r) => r.id === state.selectedPutawayId);
    if (activeRec) renderPutawayWorkspace(activeRec);
  }

  function renderPutawayWorkspace(rec) {
    const pane = $("putaway-pane");
    const doneSet = state.putawaySteps[rec.id] || new Set();
    state.putawaySteps[rec.id] = doneSet;

    const totalItems = (rec.items || []).length;
    const assignedCount = (rec.items || []).filter((i) => !!i.dest_bin).length;
    const missingBinCount = totalItems - assignedCount;
    const checkedCount = rec.status === "COMPLETED" ? totalItems : doneSet.size;
    const pct = totalItems ? Math.round((checkedCount / totalItems) * 100) : 0;

    const zones = {};
    for (const it of rec.items || []) {
      const bin = it.dest_bin || "";
      const rackPrefix = bin.includes("-") ? `Kệ ${bin.split("-")[0].trim()}` : "Chưa gán vị trí Ô";
      const zoneKey = `${it.warehouse} — ${rackPrefix}`;
      if (!zones[zoneKey]) zones[zoneKey] = [];
      zones[zoneKey].push(it);
    }

    pane.innerHTML = `
      <div class="picking-header">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
            <span class="picking-code">${esc(rec.receipt_code)}</span>
            <span class="stock-badge ${rec.status === "COMPLETED" ? "badge-ok" : missingBinCount > 0 ? "badge-negative" : "badge-low"}">
              ${rec.status === "COMPLETED" ? "ĐÃ XẾP XONG & NHẬP KHO" : missingBinCount > 0 ? `CHƯA GÁN Ô (${missingBinCount} SP)` : "SẴN SÀNG XẾP VÀO Ô"}
            </span>
          </div>
          <h2 style="font-size:18px;margin-bottom:4px;">Bảng Xếp Hàng Vào Ô — ${esc(rec.receipt_code)}</h2>
          <div class="muted">
            Nhà cung cấp: <strong>${esc(rec.supplier)}</strong> • Ngày nhập: <strong>${fmtDate(rec.receipt_date)}</strong>
            ${rec.reference_no ? `• Chứng từ: <strong>${esc(rec.reference_no)}</strong>` : ""}
          </div>
        </div>
        <div class="no-print" style="display:flex;gap:8px;flex-wrap:wrap;">
          ${
            rec.status === "PENDING" && missingBinCount > 0
              ? `<button class="btn btn-secondary btn-sm" id="btn-pa-auto-all">Gán ô trống cho tất cả (${missingBinCount})</button>`
              : ""
          }
          <button class="btn btn-primary btn-sm" id="btn-pa-print">In phiếu xếp vào ô (A4)</button>
          ${
            rec.status === "PENDING"
              ? `<button class="btn btn-in btn-sm" id="btn-pa-complete">Xác nhận đã xếp xong & Nhập kho</button>`
              : ""
          }
        </div>
      </div>

      <div class="picking-summary-bar">
        <div class="picking-stat">
          <div class="picking-stat-label">Đã gán vị trí Ô</div>
          <div class="picking-stat-val ${missingBinCount > 0 ? "text-amber" : "text-green"}">${assignedCount} / ${totalItems} sản phẩm</div>
        </div>
        <div class="picking-stat">
          <div class="picking-stat-label">Tổng số lượng cần xếp</div>
          <div class="picking-stat-val text-blue">+${fmtNum(rec.total_qty)}</div>
        </div>
        <div class="picking-stat">
          <div class="picking-stat-label">Tiến độ xếp vào ô</div>
          <div class="picking-stat-val" id="pa-progress-text">${checkedCount} / ${totalItems} món (${pct}%)</div>
        </div>
      </div>

      <div style="height:6px;background:#e2e8f0;border-radius:99px;overflow:hidden;margin-bottom:14px;">
        <div id="pa-progress-bar" style="height:100%;width:${pct}%;background:#16a34a;transition:width 0.2s;"></div>
      </div>

      <p class="muted" style="margin-bottom:14px;">
        <strong>Quy trình:</strong> Gán ô cho các sản phẩm chưa có vị trí (nếu có) → Bấm <strong>In phiếu xếp vào ô (A4)</strong> cầm ra kho xếp theo thứ tự <strong>Kho → Kệ → Tầng → Ô</strong> → Tích kiểm và bấm <strong>Xác nhận đã xếp xong & Nhập kho</strong>.
      </p>

      ${Object.entries(zones)
        .map(
          ([zoneName, items]) => `
          <div class="picking-zone">
            <div class="picking-zone-hdr">
              <span>${esc(zoneName)}</span>
              <span>${items.length} sản phẩm</span>
            </div>
            ${items
              .map((it) => {
                const isChecked = rec.status === "COMPLETED" || doneSet.has(it.item_code);
                const stepCls = ["picking-step", isChecked ? "picked" : ""].filter(Boolean).join(" ");
                const afterStock = Math.round((Number(it.stock || 0) + Number(it.quantity || 0)) * 100) / 100;
                return `
                  <div class="${stepCls}" data-pa-step="${esc(it.item_code)}">
                    <input type="checkbox" class="pick-check" data-pa-toggle="${esc(it.item_code)}" ${isChecked ? "checked" : ""} ${rec.status === "COMPLETED" ? "disabled" : ""} />
                    <div>
                      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
                        ${
                          it.dest_bin
                            ? `<div class="pick-loc-banner" style="margin:0;">Bước ${it.step}: Ô ${esc(it.dest_bin)}</div>`
                            : `<div class="pick-loc-banner" style="margin:0;background:#fef3c7;border-color:#f59e0b;color:#92400e;">Bước ${it.step}: Chưa có vị trí Ô</div>`
                        }
                        ${
                          rec.status === "PENDING"
                            ? `${
                                !it.dest_bin
                                  ? `<button type="button" class="btn btn-in btn-sm" data-pa-auto-bin="${it.id}" data-pa-code="${esc(it.item_code)}" style="padding:2px 8px;font-size:11px;">Gợi ý ô trống</button>`
                                  : ""
                              }
                               <button type="button" class="btn btn-secondary btn-sm" data-pa-choose-bin="${it.id}" data-pa-code="${esc(it.item_code)}" data-pa-name="${esc(it.name)}" style="padding:2px 8px;font-size:11px;">${it.dest_bin ? "Đổi ô" : "Chọn ô trên sơ đồ"}</button>`
                            : ""
                        }
                        ${
                          it.dest_bin && it.dest_bin.includes("-")
                            ? `<button type="button" class="btn-link small" data-pa-view-map="${esc(it.dest_bin)}">Xem trên sơ đồ</button>`
                            : ""
                        }
                      </div>
                      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:3px;">
                        <span class="ri-code">${esc(it.item_code)}</span>
                        <strong style="font-size:14px;">${esc(it.name)}</strong>
                      </div>
                      <div class="muted small">
                        Kho: <strong>${esc(it.warehouse)}</strong> • Tồn hiện tại: <strong>${fmtNum(it.stock)}</strong> → Sau khi xếp: <strong class="text-green">${fmtNum(afterStock)} ${esc(it.unit)}</strong>
                      </div>
                    </div>
                    <div class="pick-qty-box">
                      <div class="muted small">XẾP VÀO Ô</div>
                      <div class="pick-qty-big text-green">+${fmtNum(it.quantity)}</div>
                      <div class="muted small"><strong>${esc(it.unit)}</strong></div>
                    </div>
                  </div>
                `;
              })
              .join("")}
          </div>
        `
        )
        .join("")}
    `;

    $("btn-pa-print").addEventListener("click", () => printPutawaySlip(rec));

    pane.querySelectorAll("[data-pa-toggle]").forEach((cb) => {
      cb.addEventListener("change", (e) => {
        const code = e.target.dataset.paToggle;
        if (e.target.checked) doneSet.add(code);
        else doneSet.delete(code);
        const stepEl = pane.querySelector(`.picking-step[data-pa-step="${CSS.escape(code)}"]`);
        if (stepEl) stepEl.classList.toggle("picked", e.target.checked);
        const newChecked = doneSet.size;
        const newPct = totalItems ? Math.round((newChecked / totalItems) * 100) : 0;
        const pt = $("pa-progress-text");
        const pb = $("pa-progress-bar");
        if (pt) pt.textContent = `${newChecked} / ${totalItems} món (${newPct}%)`;
        if (pb) pb.style.width = `${newPct}%`;
      });
    });

    pane.querySelectorAll("[data-pa-view-map]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const bin = btn.dataset.paViewMap;
        const rackId = bin.split("-")[0].trim();
        state.selectedRackId = rackId;
        state.selectedBin = bin;
        switchTab("map");
      });
    });

    pane.querySelectorAll("[data-pa-auto-bin]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const lineId = Number(btn.dataset.paAutoBin);
        const code = btn.dataset.paCode;
        try {
          const sug = await api(`/api/bins/empty?item_code=${encodeURIComponent(code)}`);
          if (!sug.suggested_bin) {
            showToast("Không còn ô trống trên sơ đồ kệ.");
            return;
          }
          const updated = await api(`/api/receipts/${rec.id}/items/${lineId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ target_bin: sug.suggested_bin }),
          });
          await loadPutawayView();
          renderPutawayWorkspace(updated);
          showToast(`Đã gán ô trống ${sug.suggested_bin} cho ${code}.`);
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    pane.querySelectorAll("[data-pa-choose-bin]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const lineId = Number(btn.dataset.paChooseBin);
        const code = btn.dataset.paCode;
        const name = btn.dataset.paName;
        openBinPickerModal(code, name, async (chosenBin) => {
          try {
            const updated = await api(`/api/receipts/${rec.id}/items/${lineId}`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ target_bin: chosenBin }),
            });
            await loadPutawayView();
            renderPutawayWorkspace(updated);
            showToast(`Đã chọn ô ${chosenBin} cho ${code}.`);
          } catch (err) {
            showToast(err.message);
          }
        });
      });
    });

    const autoAllBtn = $("btn-pa-auto-all");
    if (autoAllBtn) {
      autoAllBtn.addEventListener("click", async () => {
        autoAllBtn.disabled = true;
        try {
          const missingLines = (rec.items || []).filter((i) => !i.dest_bin);
          const usedInBatch = new Set((rec.items || []).map((i) => i.dest_bin).filter(Boolean));
          let assigned = 0;
          let latestRec = rec;
          for (const line of missingLines) {
            const sug = await api(`/api/bins/empty?item_code=${encodeURIComponent(line.item_code)}`);
            const occupied = sug.occupied || {};
            let chosen = sug.suggested_bin;
            if (!chosen || usedInBatch.has(chosen)) {
              chosen = "";
              const rkList = [
                ...(sug.racks || []).filter((r) => r.id === sug.recommended_rack),
                ...(sug.racks || []).filter((r) => r.id !== sug.recommended_rack),
              ];
              for (const rk of rkList) {
                for (let r = 1; r <= rk.rows && !chosen; r++) {
                  for (let c = 1; c <= rk.cols && !chosen; c++) {
                    const candidate = `${rk.id}-T${String(r).padStart(2, "0")}-O${String(c).padStart(2, "0")}`;
                    if (!occupied[candidate] && !usedInBatch.has(candidate)) {
                      chosen = candidate;
                    }
                  }
                }
                if (chosen) break;
              }
            }
            if (chosen) {
              usedInBatch.add(chosen);
              latestRec = await api(`/api/receipts/${rec.id}/items/${line.id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ target_bin: chosen }),
              });
              assigned++;
            }
          }
          await loadPutawayView();
          renderPutawayWorkspace(latestRec);
          showToast(`Đã tự động gán ô trống cho ${assigned} sản phẩm.`);
        } catch (err) {
          showToast(err.message);
          autoAllBtn.disabled = false;
        }
      });
    }

    const paCompleteBtn = $("btn-pa-complete");
    if (paCompleteBtn) {
      paCompleteBtn.addEventListener("click", async () => {
        const warnText =
          missingBinCount > 0
            ? `\n\nLưu ý: Còn ${missingBinCount} sản phẩm chưa gán vị trí Ô.`
            : "";
        if (!confirm(`Xác nhận đã xếp hàng xong vào các ô theo phiếu ${rec.receipt_code} và cộng tồn kho?${warnText}`)) return;
        try {
          const updated = await api(`/api/receipts/${rec.id}/complete`, { method: "POST" });
          await Promise.all([loadStats(), loadDashboard(), loadItems(false), loadReceipts(), loadBins(), loadPutawayView()]);
          renderPutawayWorkspace(updated);
          showToast(`Đã xác nhận xếp xong & nhập kho phiếu ${updated.receipt_code}.`);
        } catch (err) {
          showToast(err.message);
        }
      });
    }
  }

  // =========================================================================
  // MANAGER ANALYTICS & STATISTICS (THỐNG KÊ QUẢN LÝ KHO)
  // =========================================================================
  function currentMonthISO() {
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    return `${d.getFullYear()}-${m}`;
  }

  async function loadManagerReport() {
    const monthInp = $("rep-month");
    if (monthInp && !monthInp.value) monthInp.value = currentMonthISO();
    const monthVal = monthInp ? monthInp.value : currentMonthISO();
    const periodVal = state.repPeriod || "this_month";

    document.querySelectorAll("#rep-period-chips .chip").forEach((c) =>
      c.classList.toggle("active", c.dataset.rperiod === periodVal)
    );

    try {
      const qs = new URLSearchParams({
        period: periodVal,
        month: monthVal,
        date: todayISO(),
      });
      const [data, poRes] = await Promise.all([
        api(`/api/reports/manager?${qs.toString()}`),
        api("/api/purchase-orders"),
      ]);
      state.reportData = data;
      if (data.period && data.period.month && monthInp && periodVal !== "custom_month") {
        monthInp.value = data.period.month;
      }
      renderManagerReport(data, poRes.purchase_orders || []);
    } catch (err) {
      showToast(err.message);
    }
  }

  function renderManagerReport(d, pos = []) {
    const inv = d.inventory || {};
    const td = d.today || {};
    const mo = d.month || {};
    const inc = d.incoming || {};
    const outP = d.outgoing_pending || {};
    const cap = d.capacity || {};
    const fin = d.finance || {};

    const pPending = pos.filter((p) => p.status === "PENDING_AUDIT");
    const pWarn = pPending.filter((p) => p.warning_count > 0);
    const pWarnLines = pPending.reduce((a, p) => a + (p.warning_count || 0), 0);

    const periodInfo = d.period || { label: `Tháng ${mo.month || ""}`, start_date: "", end_date: "" };
    $("rep-subtitle").textContent = `Kỳ báo cáo: ${periodInfo.label} • Cập nhật ngày ${fmtDate(td.date || todayISO())} • ${fmtNum(inv.total_products)} sản phẩm quản lý`;

    if (state.tab === "dashboard") syncUrlFromState({ replace: true });
    // Tab 1 (Báo cáo tổng quan — Góc nhìn Sếp)
    if ($("rep-kpi-rev")) $("rep-kpi-rev").textContent = fmtVnd(fin.month_revenue);
    if ($("rep-kpi-rev-sub")) $("rep-kpi-rev-sub").textContent = `Đã xuất: ${fmtVnd(fin.fulfilled_revenue)} • Hôm nay: ${fmtVnd(fin.today_revenue)}`;

    if ($("rep-kpi-profit")) $("rep-kpi-profit").textContent = fmtVnd(fin.month_profit);
    if ($("rep-kpi-profit-sub")) $("rep-kpi-profit-sub").textContent = `Biên lợi nhuận gộp: ${fin.gross_margin_pct || 0}%`;

    if ($("rep-kpi-stock")) $("rep-kpi-stock").textContent = fmtVnd(fin.inventory_value);
    if ($("rep-kpi-stock-sub")) $("rep-kpi-stock-sub").textContent = `${fmtNum(inv.total_products)} SP (${fmtNum(inv.ok_count)} đủ • ${fmtNum(inv.out_of_stock_count)} hết/âm)`;

    if ($("rep-kpi-blocked-orders")) $("rep-kpi-blocked-orders").textContent = fmtVnd(fin.blocked_orders_revenue);
    if ($("rep-kpi-blocked-orders-sub")) $("rep-kpi-blocked-orders-sub").textContent = `${outP.blocked_orders_count}/${outP.pending_order_count} đơn vướng (Hết: ${outP.orders_with_out_of_stock} • Chờ nhập: ${outP.orders_waiting_restock})`;

    if ($("rep-kpi-ov-powarn")) $("rep-kpi-ov-powarn").textContent = `${fmtNum(pWarn.length)} đơn`;
    if ($("rep-kpi-ov-powarn-sub")) $("rep-kpi-ov-powarn-sub").textContent = `${pWarnLines} dòng cảnh báo dư tồn / mua trùng (trên ${pPending.length} đơn chờ)`;

    if ($("rep-kpi-in")) $("rep-kpi-in").textContent = `+${fmtNum(mo.in_qty)}`;
    if ($("rep-kpi-in-sub")) $("rep-kpi-in-sub").textContent = `Tháng: ${mo.in_count} lượt • Hôm nay: +${fmtNum(td.in_qty)} (${td.in_count} lượt)`;

    if ($("rep-kpi-incoming")) $("rep-kpi-incoming").textContent = `+${fmtNum(inc.incoming_total_qty)}`;
    if ($("rep-kpi-incoming-sub")) $("rep-kpi-incoming-sub").textContent = `${inc.pending_receipt_count} phiếu chờ nhập • ${inc.incoming_line_count} dòng hàng sắp về`;

    // Actionable Stuck Orders (2 real cases: Hàng đã hết & Hàng đang chờ nhập)
    const bn = d.bottlenecks || {};
    const bnList = $("rep-bottlenecks-list");
    if (bnList) {
      const blockedAll = outP.blocked_orders || [];
      const stuckOut = blockedAll.filter((o) => o.out_of_stock_lines > 0);
      const stuckWait = blockedAll.filter((o) => o.out_of_stock_lines === 0 && o.waiting_restock_lines > 0);

      const renderStuckGroup = (title, badgeCls, boxStyle, orders, emptyMsg) => {
        const totalRev = orders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
        const rowsHtml = orders.length
          ? orders
              .map((o) => {
                const detailTxt = (o.issues || [])
                  .map(
                    (is) =>
                      `<strong>${esc(is.item_code)}</strong> (đặt ${fmtNum(is.order_qty)}, tồn ${fmtNum(is.stock)}${is.incoming_qty > 0 ? `, sắp về +${fmtNum(is.incoming_qty)}` : ""})`
                  )
                  .join(" • ");
                return `
                  <div class="ol-title-link" data-bn-open-ord="${o.id}" style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:7px 9px;background:#fff;border:1px solid #e2e8f0;border-radius:6px;margin-top:6px;cursor:pointer;" title="Bấm để xem chi tiết đơn hàng">
                    <div style="min-width:0;flex:1;">
                      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                        <span class="ri-code">${esc(o.order_code)}</span>
                        <strong class="ol-customer-name" style="font-size:13px;">${esc(o.customer)}</strong>
                        <span class="muted small">• ${fmtDate(o.order_date)}</span>
                      </div>
                      <div class="muted small" style="margin-top:2px;">${detailTxt}</div>
                    </div>
                  </div>
                `;
              })
              .join("")
          : `<div class="muted small" style="margin-top:6px;">${emptyMsg}</div>`;

        return `
          <div style="padding:10px 12px;border:1px solid;border-radius:8px;${boxStyle}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <div style="display:flex;align-items:center;gap:7px;">
                <strong style="font-size:13.5px;">${title}</strong>
                <span class="stock-badge ${badgeCls}">${orders.length} đơn</span>
              </div>
            </div>
            ${rowsHtml}
          </div>
        `;
      };

      bnList.innerHTML =
        renderStuckGroup(
          "1. Kẹt do HÀNG ĐÃ HẾT (Tồn ≤ 0)",
          stuckOut.length ? "badge-negative" : "badge-ok",
          stuckOut.length ? "background:#fef2f2;border-color:#fca5a5;" : "background:#f8fafc;border-color:#e2e8f0;",
          stuckOut,
          "Không có đơn nào bị kẹt do hết hàng."
        ) +
        renderStuckGroup(
          "2. Kẹt do HÀNG ĐANG CHỜ NHẬP (Thiếu tồn / Chờ hàng về)",
          stuckWait.length ? "badge-low" : "badge-ok",
          stuckWait.length ? "background:#fffbeb;border-color:#fcd34d;" : "background:#f8fafc;border-color:#e2e8f0;",
          stuckWait,
          "Không có đơn nào bị kẹt do đang chờ nhập."
        );

      bnList.querySelectorAll("[data-bn-open-ord]").forEach((btn) => {
        btn.addEventListener("click", () => {
          openOrderDetailModal(Number(btn.dataset.bnOpenOrd));
        });
      });
    }

    // Current Status Sales KPIs (Đơn hàng trong kỳ / Trễ hạn / Bị kẹt)
    if ($("rep-kpi-ord-period")) $("rep-kpi-ord-period").textContent = `${fmtNum(bn.period_order_count || 0)} đơn`;
    if ($("rep-kpi-ord-period-sub")) $("rep-kpi-ord-period-sub").textContent = `Tổng đang quản lý: ${(d.all_orders || []).length} đơn • Chờ xuất: ${outP.pending_order_count}`;

    if ($("rep-kpi-overdue")) $("rep-kpi-overdue").textContent = `${fmtNum(bn.active_overdue_count || 0)} đơn`;
    if ($("rep-kpi-overdue-sub")) $("rep-kpi-overdue-sub").textContent = `Trong kỳ trễ: ${bn.period_overdue_count || 0} đơn (${bn.cur_month_overdue_rate || 0}%) • Tháng trước: ${bn.prev_month_overdue_orders || 0}`;

    if ($("rep-kpi-stuck-cur")) $("rep-kpi-stuck-cur").textContent = `${fmtNum(outP.blocked_orders_count || 0)} đơn`;
    if ($("rep-kpi-stuck-cur-sub")) $("rep-kpi-stuck-cur-sub").textContent = `Hết hàng: ${outP.orders_with_out_of_stock} đơn • Chờ nhập: ${outP.orders_waiting_restock} đơn`;

    // Executive KPIs (Tỷ lệ giao đúng hạn / Tỷ lệ hoàn thành đơn / Thời gian xử lý TB)
    const ek = d.exec_kpis || {};
    const fmtLead = (hrs) => {
      if (hrs == null) return "—";
      const h = Number(hrs);
      if (h < 24) return `${h.toFixed(1)} giờ`;
      return `${(h / 24).toFixed(1)} ngày`;
    };

    const otEl = $("rep-kpi-ontime");
    if (otEl) {
      if (ek.on_time_rate == null) {
        otEl.textContent = "—";
        otEl.className = "kpi-value";
      } else {
        otEl.textContent = `${ek.on_time_rate}%`;
        otEl.className = `kpi-value ${ek.on_time_rate >= 85 ? "text-green" : ek.on_time_rate >= 60 ? "text-amber" : "text-red"}`;
      }
    }
    if ($("rep-kpi-ontime-sub")) {
      const prevOtTxt = ek.prev_on_time_rate != null ? ` • Tháng trước: ${ek.prev_on_time_rate}%` : "";
      const repLate = Math.max(0, (ek.eval_due_count || 0) - (ek.on_time_count || 0));
      $("rep-kpi-ontime-sub").innerHTML = ek.eval_due_count
        ? `Đúng hạn: ${ek.on_time_count}/${ek.eval_due_count} • <strong class="${repLate > 0 ? "text-red" : "text-green"}">Trễ hạn: ${repLate} đơn</strong>${prevOtTxt}`
        : `Chưa có đơn đến hạn / đã giao trong kỳ${prevOtTxt}`;
    }

    const compEl = $("rep-kpi-completion");
    if (compEl) {
      compEl.textContent = ek.period_order_count ? `${ek.completion_rate}%` : "—";
      compEl.className = `kpi-value ${!ek.period_order_count ? "" : ek.completion_rate >= 80 ? "text-green" : ek.completion_rate >= 50 ? "text-blue" : "text-amber"}`;
    }
    if ($("rep-kpi-completion-sub")) {
      const prevCompTxt = ek.prev_completion_rate != null ? ` • Tháng trước: ${ek.prev_completion_rate}%` : "";
      $("rep-kpi-completion-sub").textContent = ek.period_order_count
        ? `Hoàn thành: ${ek.completed_count}/${ek.period_order_count} • Đã xuất: ${ek.exported_count} (${ek.exported_rate}%)${prevCompTxt}`
        : `Chưa có đơn hàng trong kỳ${prevCompTxt}`;
    }

    const ltEl = $("rep-kpi-leadtime");
    if (ltEl) {
      if (ek.avg_export_hours != null && ek.avg_delivery_hours != null) {
        ltEl.textContent = `${fmtLead(ek.avg_export_hours)} / ${fmtLead(ek.avg_delivery_hours)}`;
      } else if (ek.avg_export_hours != null) {
        ltEl.textContent = fmtLead(ek.avg_export_hours);
      } else if (ek.avg_delivery_hours != null) {
        ltEl.textContent = fmtLead(ek.avg_delivery_hours);
      } else {
        ltEl.textContent = "—";
      }
    }
    if ($("rep-kpi-leadtime-sub")) {
      const expTxt = ek.avg_export_hours != null ? `Tạo → Xuất: ${fmtLead(ek.avg_export_hours)} (${ek.export_sample_count} đơn)` : "Tạo → Xuất: —";
      const delTxt = ek.avg_delivery_hours != null ? `Tạo → Giao: ${fmtLead(ek.avg_delivery_hours)} (${ek.delivery_sample_count} đơn)` : "Tạo → Giao: —";
      $("rep-kpi-leadtime-sub").textContent = `${expTxt} • ${delTxt}`;
    }

    // Overdue Orders Monthly Comparison (6 months)
    const odMomBox = $("rep-overdue-mom-box");
    if (odMomBox) {
      const dOd = Number(bn.delta_overdue || 0);
      const dOdBadge =
        dOd > 0
          ? `<span class="stock-badge badge-negative">Tăng +${dOd} đơn so với tháng ${esc(bn.prev_month || "")}</span>`
          : dOd < 0
          ? `<span class="stock-badge badge-ok">Giảm ${dOd} đơn so với tháng ${esc(bn.prev_month || "")}</span>`
          : `<span class="stock-badge badge-low">Bằng tháng ${esc(bn.prev_month || "")}</span>`;
      odMomBox.innerHTML = `
        <div id="btn-jump-overdue-cur" style="cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 12px;background:#f8fafc;border:1px solid var(--border);border-radius:8px;" title="Bấm để xem danh sách đơn giao trễ hạn">
          <div>
            <div class="muted small">Tháng ${esc(bn.cur_month || "")} <span style="color:var(--primary);">(Bấm xem danh sách →)</span></div>
            <div style="font-size:19px;font-weight:800;color:${(bn.cur_month_overdue_orders || 0) > 0 ? "var(--red)" : "var(--green)"};">
              ${bn.cur_month_overdue_orders || 0} / ${bn.cur_month_total_orders || 0} đơn trễ hạn <span style="font-size:12px;font-weight:600;">(${bn.cur_month_overdue_rate || 0}%)</span>
            </div>
          </div>
          <div style="text-align:right;">
            ${dOdBadge}
            <div class="muted small" style="margin-top:3px;">Tháng trước: ${bn.prev_month_overdue_orders || 0}/${bn.prev_month_total_orders || 0} đơn (${bn.prev_month_overdue_rate || 0}%)</div>
          </div>
        </div>
      `;
      const jumpOdCur = $("btn-jump-overdue-cur");
      if (jumpOdCur) {
        jumpOdCur.addEventListener("click", () => {
          state.olStageFilter = "OVERDUE";
          state.olMonthFilter = bn.cur_month || "";
          switchTab("orders-list");
        });
      }
    }

    const odTrendEl = $("rep-overdue-trend-chart");
    if (odTrendEl) {
      const tr = bn.six_month_trend || [];
      const maxOd = Math.max(1, ...tr.map((x) => Math.max(x.overdue_orders || 0, x.total_orders || 0)));
      odTrendEl.innerHTML = tr
        .map((x) => {
          const hTot = x.total_orders > 0 ? Math.max(6, Math.round((x.total_orders / maxOd) * 76)) : 2;
          const hOd = x.overdue_orders > 0 ? Math.max(6, Math.round((x.overdue_orders / maxOd) * 76)) : 2;
          const isCur = x.ym === bn.cur_month;
          return `
            <div class="rep-bar-col" data-jump-od-ym="${esc(x.ym)}" style="cursor:pointer;min-width:34px;${isCur ? "background:#fef2f2;border-radius:6px;padding:2px 0;" : ""}" title="Tháng ${esc(x.ym)}&#10;Tổng đơn: ${x.total_orders}&#10;Đơn trễ hạn: ${x.overdue_orders}&#10;(Bấm để xem danh sách đơn trễ tháng này)">
              <div class="rep-bar-pair" style="height:82px;gap:4px;">
                <div class="rep-bar" style="width:11px;height:${hTot}px;background:#94a3b8;opacity:${x.total_orders > 0 ? 1 : 0.25};"></div>
                <div class="rep-bar rep-bar-out" style="width:11px;height:${hOd}px;opacity:${x.overdue_orders > 0 ? 1 : 0.2};"></div>
              </div>
              <div class="rep-bar-day" style="${isCur ? "font-weight:700;color:#dc2626;" : ""}">${esc(x.label)} (${x.overdue_orders})</div>
            </div>
          `;
        })
        .join("");
      odTrendEl.querySelectorAll("[data-jump-od-ym]").forEach((col) => {
        col.addEventListener("click", () => {
          state.olStageFilter = "OVERDUE";
          state.olMonthFilter = col.dataset.jumpOdYm;
          switchTab("orders-list");
        });
      });
    }

    const momBox = $("rep-stuck-mom-box");
    if (momBox) {
      const delta = Number(bn.delta_stuck || 0);
      const deltaBadge =
        delta > 0
          ? `<span class="stock-badge badge-negative">Tăng +${delta} đơn so với tháng ${esc(bn.prev_month || "")}</span>`
          : delta < 0
          ? `<span class="stock-badge badge-ok">Giảm ${delta} đơn so với tháng ${esc(bn.prev_month || "")}</span>`
          : `<span class="stock-badge badge-low">Bằng tháng ${esc(bn.prev_month || "")}</span>`;
      momBox.innerHTML = `
        <div id="btn-jump-stuck-cur" style="cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 12px;background:#f8fafc;border:1px solid var(--border);border-radius:8px;" title="Bấm để xem danh sách đơn bị kẹt thiếu hàng">
          <div>
            <div class="muted small">Tháng ${esc(bn.cur_month || "")} <span style="color:var(--primary);">(Bấm xem danh sách →)</span></div>
            <div style="font-size:19px;font-weight:800;color:${(bn.cur_month_stuck_orders || 0) > 0 ? "var(--red)" : "var(--green)"};">
              ${bn.cur_month_stuck_orders || 0} / ${bn.cur_month_total_orders || 0} đơn bị kẹt <span style="font-size:12px;font-weight:600;">(${bn.cur_month_stuck_rate || 0}%)</span>
            </div>
          </div>
          <div style="text-align:right;">
            ${deltaBadge}
            <div class="muted small" style="margin-top:3px;">Tháng trước: ${bn.prev_month_stuck_orders || 0}/${bn.prev_month_total_orders || 0} đơn (${bn.prev_month_stuck_rate || 0}%)</div>
          </div>
        </div>
      `;
      const jumpStCur = $("btn-jump-stuck-cur");
      if (jumpStCur) {
        jumpStCur.addEventListener("click", () => {
          state.olStageFilter = "STUCK";
          state.olMonthFilter = bn.cur_month || "";
          switchTab("orders-list");
        });
      }
    }

    const trendEl = $("rep-stuck-trend-chart");
    if (trendEl) {
      const tr = bn.six_month_trend || [];
      const maxStuck = Math.max(1, ...tr.map((x) => Math.max(x.stuck_orders || 0, x.total_orders || 0)));
      trendEl.innerHTML = tr
        .map((x) => {
          const hTot = x.total_orders > 0 ? Math.max(6, Math.round((x.total_orders / maxStuck) * 76)) : 2;
          const hSt = x.stuck_orders > 0 ? Math.max(6, Math.round((x.stuck_orders / maxStuck) * 76)) : 2;
          const isCur = x.ym === bn.cur_month;
          return `
            <div class="rep-bar-col" data-jump-st-ym="${esc(x.ym)}" style="cursor:pointer;min-width:34px;${isCur ? "background:#eff6ff;border-radius:6px;padding:2px 0;" : ""}" title="Tháng ${esc(x.ym)}&#10;Tổng đơn: ${x.total_orders}&#10;Đơn bị kẹt: ${x.stuck_orders}&#10;(Bấm để xem danh sách đơn kẹt tháng này)">
              <div class="rep-bar-pair" style="height:82px;gap:4px;">
                <div class="rep-bar" style="width:11px;height:${hTot}px;background:#94a3b8;opacity:${x.total_orders > 0 ? 1 : 0.25};"></div>
                <div class="rep-bar rep-bar-out" style="width:11px;height:${hSt}px;opacity:${x.stuck_orders > 0 ? 1 : 0.2};"></div>
              </div>
              <div class="rep-bar-day" style="${isCur ? "font-weight:700;color:#2563eb;" : ""}">${esc(x.label)} (${x.stuck_orders})</div>
            </div>
          `;
        })
        .join("");
      trendEl.querySelectorAll("[data-jump-st-ym]").forEach((col) => {
        col.addEventListener("click", () => {
          state.olStageFilter = "STUCK";
          state.olMonthFilter = col.dataset.jumpStYm;
          switchTab("orders-list");
        });
      });
    }

    // Tab 2 (Báo cáo kho)
    if ($("rep-kpi-cap")) $("rep-kpi-cap").textContent = `${cap.fill_pct}%`;
    if ($("rep-kpi-cap-sub")) $("rep-kpi-cap-sub").textContent = `Đang dùng ${cap.used_cells}/${cap.total_cells} ô • Còn trống ${cap.empty_cells} ô`;

    // Tab 3 (Báo cáo bán hàng — Doanh thu & Đơn hàng)
    if ($("rep-sales-rev")) $("rep-sales-rev").textContent = fmtVnd(fin.month_revenue);
    if ($("rep-sales-rev-sub")) $("rep-sales-rev-sub").textContent = `Hôm nay: ${fmtVnd(fin.today_revenue)} • Tổng ${(d.all_orders || []).length} đơn`;
    if ($("rep-sales-fulfilled")) $("rep-sales-fulfilled").textContent = fmtVnd(fin.fulfilled_revenue);
    if ($("rep-sales-fulfilled-sub")) $("rep-sales-fulfilled-sub").textContent = `Chờ xuất kho: ${fmtVnd(fin.pending_revenue)}`;
    if ($("rep-sales-blocked")) $("rep-sales-blocked").textContent = fmtVnd(fin.blocked_orders_revenue);
    if ($("rep-sales-blocked-sub")) $("rep-sales-blocked-sub").textContent = `${outP.blocked_orders_count} đơn đang tắc do hết/thiếu hàng`;
    if ($("rep-sales-profit")) $("rep-sales-profit").textContent = fmtVnd(fin.month_profit);
    if ($("rep-sales-profit-sub")) $("rep-sales-profit-sub").textContent = `Biên lợi nhuận gộp ước tính: ${fin.gross_margin_pct || 0}%`;

    // Top customers by revenue
    const custTb = $("rep-top-cust-tbody");
    if (custTb) {
      const custs = fin.top_customers || [];
      if (!custs.length) {
        custTb.innerHTML = `<tr><td colspan="3" class="empty-tx">Chưa có đơn hàng nào trong tháng này.</td></tr>`;
      } else {
        custTb.innerHTML = custs
          .map(
            (c) => `
            <tr>
              <td><strong>${esc(c.customer)}</strong></td>
              <td class="text-right">${c.order_count}</td>
              <td class="text-right text-green"><strong>${fmtVnd(c.revenue)}</strong></td>
            </tr>
          `
          )
          .join("");
      }
    }

    const slowSum = d.slow_moving_summary || { product_count: (d.slow_moving || []).length, total_units: 0 };
    if ($("rep-kpi-slow")) $("rep-kpi-slow").textContent = `${fmtNum(slowSum.product_count)} SP`;
    if ($("rep-kpi-slow-sub")) $("rep-kpi-slow-sub").textContent = `Tổng ${fmtNum(slowSum.total_units)} ĐV chưa phát sinh xuất tháng ${mo.month || ""}`;
    if ($("rep-kpi-wh-restock")) $("rep-kpi-wh-restock").textContent = `${fmtNum(inv.need_restock_count)} SP`;
    if ($("rep-kpi-wh-restock-sub")) $("rep-kpi-wh-restock-sub").textContent = `Hết/Âm: ${inv.out_of_stock_count} • Sắp hết: ${inv.low_stock_count}`;

    if ($("rep-kpi-wh-exp-req")) $("rep-kpi-wh-exp-req").textContent = `${fmtNum(outP.pending_order_count)} phiếu`;
    if ($("rep-kpi-wh-exp-req-sub")) $("rep-kpi-wh-exp-req-sub").textContent = `Tổng SL cần xuất: ${fmtNum(outP.pending_order_qty)} ĐV (${outP.blocked_orders_count} phiếu thiếu hàng)`;

    if ($("rep-kpi-wh-imp-req")) $("rep-kpi-wh-imp-req").textContent = `${fmtNum(inc.pending_receipt_count)} phiếu`;
    if ($("rep-kpi-wh-imp-req-sub")) $("rep-kpi-wh-imp-req-sub").textContent = `Tổng SL sắp nhập: +${fmtNum(inc.incoming_total_qty)} ĐV (${inc.incoming_line_count} dòng)`;

    const outProdCnt = mo.out_product_count !== undefined ? mo.out_product_count : (d.top_out || []).length;
    if ($("rep-kpi-wh-out-month")) $("rep-kpi-wh-out-month").textContent = `${fmtNum(outProdCnt)} SP`;
    if ($("rep-kpi-wh-out-month-sub")) $("rep-kpi-wh-out-month-sub").textContent = `Tổng đã xuất: -${fmtNum(mo.out_qty)} ĐV (${mo.out_count} lượt tháng ${mo.month || ""})`;

    // 12-Month Comparison Bar Chart
    const mSeries = d.monthly_series || [];
    const mMax = Math.max(1, ...mSeries.map((s) => Math.max(s.in_qty || 0, s.out_qty || 0)));
    const mTitle = $("rep-monthly-title");
    if (mTitle) mTitle.textContent = `Biểu đồ cột so sánh Nhập / Xuất 12 tháng (Năm ${d.year || ""})`;
    const mChart = $("rep-monthly-chart");
    if (mChart) {
      mChart.innerHTML = mSeries
        .map((s) => {
          const hIn = s.in_qty > 0 ? Math.max(5, Math.round((s.in_qty / mMax) * 130)) : 2;
          const hOut = s.out_qty > 0 ? Math.max(5, Math.round((s.out_qty / mMax) * 130)) : 2;
          const isCur = s.ym === mo.month;
          return `
            <div class="rep-bar-col" data-pick-ym="${esc(s.ym)}" style="cursor:pointer;min-width:28px;${isCur ? "background:#eff6ff;border-radius:6px;padding:2px 0;" : ""}" title="Tháng ${s.month_num}/${d.year}&#10;Nhập: +${fmtNum(s.in_qty)}&#10;Xuất: -${fmtNum(s.out_qty)}&#10;(Bấm để xem tháng này)">
              <div class="rep-bar-pair" style="height:136px;gap:3px;">
                <div class="rep-bar rep-bar-in" style="width:10px;height:${hIn}px;opacity:${s.in_qty > 0 ? 1 : 0.18};"></div>
                <div class="rep-bar rep-bar-out" style="width:10px;height:${hOut}px;opacity:${s.out_qty > 0 ? 1 : 0.18};"></div>
              </div>
              <div class="rep-bar-day" style="${isCur ? "font-weight:700;color:#2563eb;" : ""}">${esc(s.label)}</div>
            </div>
          `;
        })
        .join("");

      mChart.querySelectorAll("[data-pick-ym]").forEach((col) => {
        col.addEventListener("click", () => {
          const ym = col.dataset.pickYm;
          if ($("rep-month")) $("rep-month").value = ym;
          state.repPeriod = "custom_month";
          loadManagerReport();
        });
      });
    }

    // 12-Month Sales Orders vs Purchase Orders Count Bar Chart
    const moOrdSeries = d.monthly_orders_series || [];
    const moOrdMax = Math.max(1, ...moOrdSeries.map((s) => Math.max(s.sales_orders || 0, s.purchase_orders || 0)));
    const moOrdTitle = $("rep-monthly-orders-title");
    if (moOrdTitle) moOrdTitle.textContent = `So sánh số lượng Đơn bán / Đơn mua 12 tháng (Năm ${d.year || ""})`;
    const moOrdChart = $("rep-monthly-orders-chart");
    if (moOrdChart) {
      moOrdChart.innerHTML = moOrdSeries
        .map((s) => {
          const hSale = s.sales_orders > 0 ? Math.max(6, Math.round((s.sales_orders / moOrdMax) * 130)) : 2;
          const hBuy = s.purchase_orders > 0 ? Math.max(6, Math.round((s.purchase_orders / moOrdMax) * 130)) : 2;
          const isCur = s.ym === mo.month;
          return `
            <div class="rep-bar-col" data-pick-ord-ym="${esc(s.ym)}" style="cursor:pointer;min-width:26px;${isCur ? "background:#eff6ff;border-radius:6px;padding:2px 0;" : ""}" title="Tháng ${s.month_num}/${d.year}&#10;Đơn bán: ${s.sales_orders} đơn&#10;Đơn mua: ${s.purchase_orders} đơn&#10;(Bấm để chuyển kỳ xem)">
              <div class="rep-bar-pair" style="height:136px;gap:3px;">
                <div class="rep-bar" style="width:9px;height:${hSale}px;background:#2563eb;opacity:${s.sales_orders > 0 ? 1 : 0.18};"></div>
                <div class="rep-bar" style="width:9px;height:${hBuy}px;background:#f97316;opacity:${s.purchase_orders > 0 ? 1 : 0.18};"></div>
              </div>
              <div class="rep-bar-day" style="${isCur ? "font-weight:700;color:#2563eb;" : ""}">${esc(s.label)}</div>
            </div>
          `;
        })
        .join("");
      moOrdChart.querySelectorAll("[data-pick-ord-ym]").forEach((col) => {
        col.addEventListener("click", () => {
          const ym = col.dataset.pickOrdYm;
          if ($("rep-month")) $("rep-month").value = ym;
          state.repPeriod = "custom_month";
          loadManagerReport();
        });
      });
    }

    // In/Out Ratio Pie (Donut) Chart for selected month
    const pieWrap = $("rep-pie-wrap");
    if (pieWrap) {
      const inVal = Number(mo.in_qty || 0);
      const outVal = Number(mo.out_qty || 0);
      const totalIO = inVal + outVal;
      const inPct = totalIO > 0 ? Math.round((inVal / totalIO) * 1000) / 10 : 0;
      const outPct = totalIO > 0 ? Math.round((100 - inPct) * 10) / 10 : 0;
      const pieSub = $("rep-pie-sub");
      if (pieSub) pieSub.textContent = `${periodInfo.label} • Tổng luân chuyển: ${fmtNum(totalIO)} đơn vị`;

      if (totalIO <= 0) {
        pieWrap.innerHTML = `<div class="empty-tx">Chưa có giao dịch Nhập/Xuất trong kỳ ${esc(periodInfo.label)}.</div>`;
      } else {
        pieWrap.innerHTML = `
          <div style="position:relative;width:144px;height:144px;border-radius:50%;background:conic-gradient(#16a34a 0% ${inPct}%, #dc2626 ${inPct}% 100%);display:flex;align-items:center;justify-content:center;flex-shrink:0;">
            <div style="width:88px;height:88px;border-radius:50%;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;box-shadow:inset 0 0 0 1px #e2e8f0;">
              <div style="font-size:11px;color:#64748b;">Tổng SL</div>
              <div style="font-size:15px;font-weight:700;color:#0f172a;">${fmtNum(totalIO)}</div>
            </div>
          </div>
          <div style="display:flex;flex-direction:column;gap:10px;min-width:140px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
              <span style="display:inline-flex;align-items:center;gap:6px;font-size:13px;"><span style="width:11px;height:11px;border-radius:3px;background:#16a34a;display:inline-block;"></span> <strong>Nhập kho</strong></span>
              <span class="text-green" style="font-weight:700;">${inPct}%</span>
            </div>
            <div class="muted small" style="margin-top:-7px;padding-left:17px;">+${fmtNum(inVal)} ĐV (${mo.in_count} lượt)</div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
              <span style="display:inline-flex;align-items:center;gap:6px;font-size:13px;"><span style="width:11px;height:11px;border-radius:3px;background:#dc2626;display:inline-block;"></span> <strong>Xuất kho</strong></span>
              <span class="text-red" style="font-weight:700;">${outPct}%</span>
            </div>
            <div class="muted small" style="margin-top:-7px;padding-left:17px;">-${fmtNum(outVal)} ĐV (${mo.out_count} lượt)</div>
          </div>
        `;
      }
    }

    // Daily Bar Chart
    const series = d.daily_series || [];
    const maxVal = Math.max(1, ...series.map((s) => Math.max(s.in_qty || 0, s.out_qty || 0)));
    $("rep-chart-sub").textContent = `Tháng ${mo.month}: Tổng nhập +${fmtNum(mo.in_qty)} • Tổng xuất -${fmtNum(mo.out_qty)} • Chênh lệch ròng: ${mo.net_qty >= 0 ? "+" : ""}${fmtNum(mo.net_qty)}`;
    $("rep-daily-chart").innerHTML = series
      .map((s) => {
        const hIn = s.in_qty > 0 ? Math.max(4, Math.round((s.in_qty / maxVal) * 120)) : 2;
        const hOut = s.out_qty > 0 ? Math.max(4, Math.round((s.out_qty / maxVal) * 120)) : 2;
        const isToday = s.date === td.date;
        return `
          <div class="rep-bar-col" title="Ngày ${fmtDate(s.date)}&#10;Nhập: +${fmtNum(s.in_qty)}&#10;Xuất: -${fmtNum(s.out_qty)}">
            <div class="rep-bar-pair">
              <div class="rep-bar rep-bar-in" style="height:${hIn}px;opacity:${s.in_qty > 0 ? 1 : 0.18};"></div>
              <div class="rep-bar rep-bar-out" style="height:${hOut}px;opacity:${s.out_qty > 0 ? 1 : 0.18};"></div>
            </div>
            <div class="rep-bar-day" style="${isToday ? "font-weight:700;color:#2563eb;" : ""}">${s.day}</div>
          </div>
        `;
      })
      .join("");

    // 5-Stage Order Delivery Statistics Grid
    const stageGrid = $("rep-order-stages-grid");
    if (stageGrid) {
      const stages = d.order_stages || [];
      stageGrid.innerHTML = stages
        .map(
          (st, idx) => `
          <button type="button" class="stage-stat-card" data-rep-stage-jump="${esc(st.stage)}">
            <div class="muted small" style="margin-bottom:3px;">Giai đoạn ${idx + 1}</div>
            <div style="font-weight:700;font-size:13px;color:var(--text);margin-bottom:6px;">${esc(st.label)}</div>
            <div style="font-size:20px;font-weight:800;color:${st.order_count > 0 ? "var(--primary)" : "var(--text-muted)"};">${fmtNum(st.order_count)} <span style="font-size:12px;font-weight:500;">đơn</span></div>
            <div class="muted small" style="margin-top:2px;">Tổng SL: ${fmtNum(st.total_qty)}</div>
          </button>
        `
        )
        .join("");

      stageGrid.querySelectorAll("[data-rep-stage-jump]").forEach((b) => {
        b.addEventListener("click", () => {
          state.olStageFilter = b.dataset.repStageJump;
          switchTab("orders-list");
        });
      });
    }

    renderRepOrdersTable(d);

    // Blocked orders table (optional)
    const blocked = outP.blocked_orders || [];
    if ($("rep-blocked-orders-meta")) {
      $("rep-blocked-orders-meta").textContent = `Tổng ${outP.pending_order_count} đơn đang lên — có ${outP.blocked_orders_count} đơn bị vướng (${outP.orders_with_out_of_stock} đơn có SP hết hàng, ${outP.orders_waiting_restock} đơn có SP đang chờ nhập)`;
    }
    const boTbody = $("rep-blocked-orders-tbody");
    if (boTbody) {
      if (!blocked.length) {
        boTbody.innerHTML = `<tr><td colspan="6" class="empty-tx">Không có đơn hàng nào bị vướng hết hàng hoặc chờ nhập.</td></tr>`;
      } else {
        boTbody.innerHTML = blocked
          .map((o) => {
            const issuesHtml = (o.issues || [])
              .map(
                (is) => `
                <div class="small" style="margin-bottom:3px;">
                  <span class="ri-code">${esc(is.item_code)}</span> <strong>${esc(is.item_name)}</strong>:
                  <span class="${is.stock <= 0 ? "text-red" : "text-amber"}">${esc(is.reason)}</span>
                  (Đặt ${fmtNum(is.order_qty)}, Tồn ${fmtNum(is.stock)}${is.incoming_qty > 0 ? `, <span class="text-blue">Sắp về +${fmtNum(is.incoming_qty)}</span>` : ""})
                </div>
              `
              )
              .join("");
            return `
              <tr>
                <td style="white-space:nowrap;"><span class="ri-code">${esc(o.order_code)}</span></td>
                <td><strong>${esc(o.customer)}</strong></td>
                <td class="text-right" style="white-space:nowrap;">${fmtDate(o.order_date)}</td>
                <td>
                  ${o.out_of_stock_lines > 0 ? `<span class="stock-badge badge-negative">${o.out_of_stock_lines} SP hết</span> ` : ""}
                  ${o.waiting_restock_lines > 0 ? `<span class="stock-badge badge-low">${o.waiting_restock_lines} SP chờ nhập</span>` : ""}
                </td>
                <td>${issuesHtml}</td>
                <td class="text-right">
                  <button class="btn btn-secondary btn-sm" data-rep-open-order="${o.id}">Mở đơn</button>
                </td>
              </tr>
            `;
          })
          .join("");

        boTbody.querySelectorAll("[data-rep-open-order]").forEach((b) => {
          b.addEventListener("click", () => {
            state.selectedOrderId = Number(b.dataset.repOpenOrder);
            switchTab("orders");
          });
        });
      }
    }

    // Supplier purchasing breakdown table
    const supTb = $("rep-supplier-tbody");
    if (supTb) {
      const sups = d.supplier_stats || [];
      if (!sups.length) {
        supTb.innerHTML = `<tr><td colspan="5" class="empty-tx">Chưa có dữ liệu mua hàng theo nhà cung cấp trong kỳ này.</td></tr>`;
      } else {
        supTb.innerHTML = sups
          .map(
            (s) => `
            <tr>
              <td><strong>${esc(s.supplier)}</strong></td>
              <td class="text-right">${fmtNum(s.month_in_count)}</td>
              <td class="text-right tx-qty-in">${s.month_in_qty > 0 ? `+${fmtNum(s.month_in_qty)}` : "0"}</td>
              <td class="text-right text-blue">${s.incoming_qty > 0 ? `<strong>+${fmtNum(s.incoming_qty)}</strong>` : "0"}</td>
              <td class="text-right">${s.po_count > 0 ? `<span class="stock-badge badge-low">${s.po_count} đơn</span>` : "0"}</td>
            </tr>
          `
          )
          .join("");
      }
    }

    // Incoming goods list (optional if table present)
    const incItems = inc.items || [];
    if ($("rep-incoming-meta")) {
      $("rep-incoming-meta").textContent = `${inc.pending_receipt_count} phiếu nhập đang chờ • ${incItems.length} dòng sản phẩm • Tổng +${fmtNum(inc.incoming_total_qty)} đơn vị sắp về kho`;
    }
    const incTbody = $("rep-incoming-tbody");
    if (incTbody) {
      if (!incItems.length) {
        incTbody.innerHTML = `<tr><td colspan="9" class="empty-tx">Hiện chưa có phiếu nhập kho nào đang chờ hàng về.</td></tr>`;
      } else {
        incTbody.innerHTML = incItems
          .map(
            (it) => `
            <tr>
              <td style="white-space:nowrap;"><span class="ri-code">${esc(it.receipt_code)}</span></td>
              <td><strong>${esc(it.supplier)}</strong></td>
              <td style="white-space:nowrap;">${fmtDate(it.receipt_date)}</td>
              <td style="white-space:nowrap;"><span class="ri-code">${esc(it.item_code)}</span></td>
              <td>${esc(it.item_name)}</td>
              <td style="white-space:nowrap;">${it.dest_bin ? `<span class="bin-pill">${esc(it.dest_bin)}</span>` : `<span class="stock-badge badge-low">Chưa gán ô</span>`}</td>
              <td class="text-right ${Number(it.current_stock || 0) <= 0 ? "text-red" : ""}" style="white-space:nowrap;"><strong>${fmtNum(it.current_stock || 0)} ${esc(it.unit)}</strong></td>
              <td class="text-right tx-qty-in" style="white-space:nowrap;">+${fmtNum(it.quantity)} ${esc(it.unit)}</td>
              <td class="text-right" style="white-space:nowrap;">
                <button class="btn btn-secondary btn-sm" data-rep-open-rec="${it.receipt_id}">Xếp ô</button>
              </td>
            </tr>
          `
          )
          .join("");

        incTbody.querySelectorAll("[data-rep-open-rec]").forEach((b) => {
          b.addEventListener("click", () => {
            state.selectedPutawayId = Number(b.dataset.repOpenRec);
            state.paFilter = "PENDING";
            switchTab("putaway");
          });
        });
      }
    }

    // Restock list (optional if table present)
    const rsTbody = $("rep-restock-tbody");
    if (rsTbody) {
      const rsList = d.restock_list || [];
      if (!rsList.length) {
        rsTbody.innerHTML = `<tr><td colspan="8" class="empty-tx">Tất cả sản phẩm hiện đang đủ tồn kho.</td></tr>`;
      } else {
        rsTbody.innerHTML = rsList
          .map((it) => {
            const stLabel = it.status === "negative" ? "Âm kho" : it.status === "zero" ? "Hết hàng" : "Sắp hết";
            const stCls = it.status === "low" ? "badge-low" : "badge-negative";
            return `
              <tr>
                <td><span class="ri-code">${esc(it.code)}</span></td>
                <td><strong>${esc(it.name)}</strong></td>
                <td>${it.bin_location ? `<span class="bin-pill">${esc(it.bin_location)}</span>` : "—"}</td>
                <td><span class="stock-badge ${stCls}">${stLabel}</span></td>
                <td class="text-right ${it.stock <= 0 ? "text-red" : ""}"><strong>${fmtNum(it.stock)}</strong> ${esc(it.unit)}</td>
                <td class="text-right">${it.min_stock > 0 ? fmtNum(it.min_stock) : "0"}</td>
                <td class="text-right text-amber"><strong>+${fmtNum(it.shortage_qty)}</strong></td>
                <td class="text-right">${it.incoming_qty > 0 ? `<span class="text-blue"><strong>+${fmtNum(it.incoming_qty)}</strong></span>` : `<span class="muted">0</span>`}</td>
              </tr>
            `;
          })
          .join("");
      }
    }

    // Top Out & Top In
    const renderTopTable = (tbodyId, list, isOut) => {
      const tb = $(tbodyId);
      if (!list || !list.length) {
        tb.innerHTML = `<tr><td colspan="3" class="empty-tx">Chưa phát sinh giao dịch ${isOut ? "xuất" : "nhập"} trong tháng này.</td></tr>`;
        return;
      }
      tb.innerHTML = list
        .map(
          (x) => `
          <tr>
            <td>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="ri-code">${esc(x.code)}</span>
                <strong>${esc(x.name)}</strong>
              </div>
            </td>
            <td class="text-right">${x.tx_count}</td>
            <td class="text-right ${isOut ? "tx-qty-out" : "tx-qty-in"}">${isOut ? "-" : "+"}${fmtNum(x.qty)} ${esc(x.unit)}</td>
          </tr>
        `
        )
        .join("");
    };
    renderTopTable("rep-top-out-tbody", d.top_out, true);
    renderTopTable("rep-top-in-tbody", d.top_in, false);

    // Rack utilization
    $("rep-rack-util-list").innerHTML = (d.rack_utilization || [])
      .map(
        (rk) => `
        <div class="rack-util-row">
          <div><strong>${esc(rk.id)}</strong> <span class="muted small">(${rk.used_cells}/${rk.total_cells})</span></div>
          <div class="rack-util-track" title="${esc(rk.label)} — ${esc(rk.desc)}">
            <div class="rack-util-fill" style="width:${Math.min(100, rk.fill_pct)}%;background:${rk.fill_pct >= 85 ? "#dc2626" : rk.fill_pct >= 60 ? "#f59e0b" : "#2563eb"};"></div>
          </div>
          <div class="text-right small"><strong>${rk.fill_pct}%</strong> • trống ${rk.empty_cells}</div>
        </div>
      `
      )
      .join("");

    // Slow moving (optional if element exists)
    renderInventoryAging(d.inventory_aging || {});
    const slowTb = $("rep-slow-tbody");
    if (slowTb) {
      const slow = d.slow_moving || [];
      if (!slow.length) {
        slowTb.innerHTML = `<tr><td colspan="4" class="empty-tx">Không có hàng tồn kho nào chưa xuất trong tháng.</td></tr>`;
      } else {
        slowTb.innerHTML = slow
          .map(
            (s) => `
            <tr>
              <td><span class="ri-code">${esc(s.code)}</span></td>
              <td><strong>${esc(s.name)}</strong></td>
              <td>${s.bin_location ? `<span class="bin-pill">${esc(s.bin_location)}</span>` : "—"}</td>
              <td class="text-right"><strong>${fmtNum(s.stock)}</strong> ${esc(s.unit)}</td>
            </tr>
          `
          )
          .join("");
      }
    }

    // Warehouse breakdown
    $("rep-wh-tbody").innerHTML = (d.warehouses || [])
      .map(
        (w) => `
        <tr>
          <td><strong>${esc(w.warehouse)}</strong></td>
          <td class="text-right">${fmtNum(w.item_count)}</td>
          <td class="text-right"><strong>${fmtNum(w.total_units)}</strong></td>
          <td class="text-right ${w.need_restock > 0 ? "text-amber" : ""}">${fmtNum(w.need_restock)}</td>
          <td class="text-right tx-qty-in">+${fmtNum(w.month_in)}</td>
          <td class="text-right tx-qty-out">-${fmtNum(w.month_out)}</td>
        </tr>
      `
      )
      .join("");

    // Purchasing Report tab: PO reconciliation & cost KPIs
    if ($("rep-po-pending")) $("rep-po-pending").textContent = `${fmtNum(pPending.length)} đơn`;
    if ($("rep-po-warn")) $("rep-po-warn").textContent = `${fmtNum(pWarn.length)} đơn`;
    if ($("rep-po-warn-lines")) $("rep-po-warn-lines").textContent = `${fmtNum(pWarnLines)} dòng cảnh báo dư tồn / mua trùng`;
    if ($("rep-po-incoming-val")) $("rep-po-incoming-val").textContent = fmtVnd(fin.incoming_value);
    if ($("rep-po-incoming-sub")) $("rep-po-incoming-sub").textContent = `${inc.pending_receipt_count} phiếu chờ nhập (+${fmtNum(inc.incoming_total_qty)} ĐV)`;
    if ($("rep-po-month-cost")) $("rep-po-month-cost").textContent = fmtVnd(fin.month_purchase_cost);
    if ($("rep-po-month-cost-sub")) $("rep-po-month-cost-sub").textContent = `Tổng nhập tháng: +${fmtNum(mo.in_qty)} ĐV (${mo.in_count} lượt)`;

    const poTb = $("rep-po-tbody");
    if (poTb) {
      const pStart = periodInfo.start_date || "";
      const pEnd = periodInfo.end_date || "";
      const monthPos = pos.filter((p) => {
        const dt = (p.po_date || "").slice(0, 10);
        if (pStart && pEnd && dt) return dt >= pStart && dt <= pEnd;
        return !mo.month || (p.po_date || "").startsWith(mo.month);
      });
      if ($("rep-po-month-meta")) {
        $("rep-po-month-meta").textContent = `${periodInfo.label}: ${monthPos.length} đơn mua hàng`;
      }
      if (!monthPos.length) {
        poTb.innerHTML = `<tr><td colspan="6" class="empty-tx">Chưa có đơn mua hàng nào trong kỳ ${esc(periodInfo.label)}.</td></tr>`;
      } else {
        poTb.innerHTML = monthPos
          .map((p) => {
            const stBadge =
              p.status === "PENDING_AUDIT" && p.warning_count > 0
                ? `<span class="stock-badge badge-negative">Cảnh báo ${p.warning_count} SP dư</span>`
                : p.status === "PENDING_AUDIT"
                ? `<span class="stock-badge badge-ok">Chờ duyệt — Hợp lệ</span>`
                : p.status === "APPROVED"
                ? `<span class="stock-badge badge-ok">Đã duyệt</span>`
                : p.status === "CONVERTED"
                ? `<span class="stock-badge badge-ok">Đã tạo phiếu nhập</span>`
                : `<span class="stock-badge badge-negative">Từ chối</span>`;
            return `
              <tr>
                <td style="white-space:nowrap;"><span class="ri-code">${esc(p.po_code)}</span></td>
                <td><strong>${esc(p.supplier)}</strong></td>
                <td style="white-space:nowrap;">${fmtDate(p.po_date)}</td>
                <td class="text-right" style="white-space:nowrap;"><strong>${fmtNum(p.total_qty)}</strong> <span class="muted small">(${p.item_count} SP)</span></td>
                <td>${stBadge}</td>
                <td class="text-right" style="white-space:nowrap;">
                  <button class="btn btn-secondary btn-sm" data-rep-open-po="${p.id}">Xem</button>
                </td>
              </tr>
            `;
          })
          .join("");

        poTb.querySelectorAll("[data-rep-open-po]").forEach((b) => {
          b.addEventListener("click", () => {
            state.selectedPoId = Number(b.dataset.repOpenPo);
            switchTab("po");
          });
        });
      }
    }
  }

  // Dashboard 4-tab switcher (Báo cáo tổng quan / Báo cáo kho / Báo cáo đơn hàng / Báo cáo mua hàng)
  document.querySelectorAll("#dash-report-tabs .dash-rtab").forEach((btn) => {
    btn.addEventListener("click", () => {
      activateDashReportTab(btn.dataset.drtab);
    });
  });

  const repGoPoBtn = $("btn-rep-go-po");
  if (repGoPoBtn) repGoPoBtn.addEventListener("click", () => switchTab("po"));
  const repPoAllBtn = $("btn-rep-po-all");
  if (repPoAllBtn) repPoAllBtn.addEventListener("click", () => switchTab("po"));
  const repPoWarnBtn = $("btn-rep-po-warn");
  if (repPoWarnBtn) {
    repPoWarnBtn.addEventListener("click", () => {
      state.poFilter = "WARN";
      switchTab("po");
    });
  }
  const ovRevBtn = $("btn-ov-rev");
  if (ovRevBtn) ovRevBtn.addEventListener("click", () => switchTab("orders-list"));
  const ovInvBtn = $("btn-ov-inv");
  if (ovInvBtn) ovInvBtn.addEventListener("click", () => switchTab("search"));
  const ovBlockedBtn = $("btn-ov-blocked");
  if (ovBlockedBtn) {
    ovBlockedBtn.addEventListener("click", () => {
      state.olStageFilter = "PENDING_EXPORT";
      switchTab("orders-list");
    });
  }
  const ovPoWarnBtn = $("btn-ov-po-warn");
  if (ovPoWarnBtn) {
    ovPoWarnBtn.addEventListener("click", () => {
      state.poFilter = "WARN";
      switchTab("po");
    });
  }
  const ovIncBtn = $("btn-ov-incoming");
  if (ovIncBtn) ovIncBtn.addEventListener("click", () => switchTab("receipts"));
  const curOrdTot = $("btn-cur-orders-total");
  if (curOrdTot) {
    curOrdTot.addEventListener("click", () => {
      state.olStageFilter = "ALL";
      switchTab("orders-list");
    });
  }
  const curOrdOd = $("btn-cur-orders-overdue");
  if (curOrdOd) {
    curOrdOd.addEventListener("click", () => {
      state.olStageFilter = "OVERDUE";
      switchTab("orders-list");
    });
  }
  const curOrdStuck = $("btn-cur-orders-stuck");
  if (curOrdStuck) {
    curOrdStuck.addEventListener("click", () => {
      state.olStageFilter = "STUCK";
      state.olMonthFilter = "";
      switchTab("orders-list");
    });
  }
  const curOrdOnTime = $("btn-cur-orders-ontime");
  if (curOrdOnTime) {
    curOrdOnTime.addEventListener("click", () => {
      state.olStageFilter = "ALL";
      switchTab("orders-list");
    });
  }
  const curOrdCompleted = $("btn-cur-orders-completed");
  if (curOrdCompleted) {
    curOrdCompleted.addEventListener("click", () => {
      state.olStageFilter = "COMPLETED";
      switchTab("orders-list");
    });
  }

  const repKpiCapBtn = $("btn-rep-kpi-cap");
  if (repKpiCapBtn) repKpiCapBtn.addEventListener("click", () => switchTab("map"));

  const repKpiSlowBtn = $("btn-rep-kpi-slow");
  if (repKpiSlowBtn) {
    repKpiSlowBtn.addEventListener("click", () => {
      state.q = "";
      $("search-input").value = "";
      $("search-clear").classList.remove("visible");
      state.status = "slow_moving";
      state.page = 1;
      syncStatusChips();
      switchTab("search");
    });
  }

  const repKpiWhRestockBtn = $("btn-rep-kpi-wh-restock");
  if (repKpiWhRestockBtn) {
    repKpiWhRestockBtn.addEventListener("click", () => {
      state.q = "";
      $("search-input").value = "";
      $("search-clear").classList.remove("visible");
      state.status = "shortage";
      state.page = 1;
      syncStatusChips();
      switchTab("search");
    });
  }

  const repKpiWhExpBtn = $("btn-rep-kpi-wh-exp-req");
  if (repKpiWhExpBtn) {
    repKpiWhExpBtn.addEventListener("click", () => {
      state.orderStageFilter = "PENDING";
      switchTab("orders");
    });
  }

  const repKpiWhImpBtn = $("btn-rep-kpi-wh-imp-req");
  if (repKpiWhImpBtn) repKpiWhImpBtn.addEventListener("click", () => switchTab("receipts"));

  const repKpiWhOutMonthBtn = $("btn-rep-kpi-wh-out-month");
  if (repKpiWhOutMonthBtn) {
    repKpiWhOutMonthBtn.addEventListener("click", () => {
      state.ledgerType = "OUT";
      document.querySelectorAll("#ledger-type-chips .chip").forEach((x) =>
        x.classList.toggle("active", x.dataset.ltype === "OUT")
      );
      switchTab("ledger");
    });
  }

  function renderRepOrdersTable(d) {
    if (!d) return;
    const allOrders = d.all_orders || [];
    const filter = state.repOrderStageFilter || "ALL";
    document.querySelectorAll("#rep-orders-stage-chips .chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.repostage === filter);
    });

    const filtered = filter === "ALL"
      ? allOrders
      : allOrders.filter((o) => (o.delivery_stage || "PENDING_EXPORT") === filter);

    const poMeta = $("rep-pending-orders-meta");
    if (poMeta) {
      poMeta.textContent = `Hiển thị ${filtered.length} / ${allOrders.length} đơn hàng`;
    }
    const poTbody = $("rep-pending-orders-tbody");
    if (!poTbody) return;

    if (!filtered.length) {
      poTbody.innerHTML = `<tr><td colspan="9" class="empty-tx">Không có đơn hàng nào ở giai đoạn này.</td></tr>`;
      return;
    }

    poTbody.innerHTML = filtered
      .map((o) => {
        const stMeta = getOrderStageMeta(o.delivery_stage || "PENDING_EXPORT");
        const invBadge =
          o.status === "FULFILLED"
            ? `<span class="stock-badge badge-ok">Đã xuất kho</span>`
            : o.out_of_stock_lines > 0
            ? `<span class="stock-badge badge-negative">Hết ${o.out_of_stock_lines} SP</span>`
            : o.waiting_restock_lines > 0
            ? `<span class="stock-badge badge-low">Chờ nhập ${o.waiting_restock_lines} SP</span>`
            : `<span class="stock-badge badge-ok">Đủ hàng xuất</span>`;
        const shipInfo = [o.shipper_name, o.tracking_code].filter(Boolean).join(" • ") || "—";
        return `
          <tr>
            <td><span class="ri-code">${esc(o.order_code)}</span></td>
            <td><strong>${esc(o.customer)}</strong></td>
            <td>${fmtDate(o.order_date)}</td>
            <td class="text-right">${o.total_lines}</td>
            <td class="text-right"><strong>${fmtNum(o.total_qty)}</strong></td>
            <td><span class="stock-badge ${stMeta.badgeCls}">${esc(stMeta.label)}</span></td>
            <td class="muted small">${esc(shipInfo)}</td>
            <td>${invBadge}</td>
            <td class="text-right">
              <button class="btn btn-secondary btn-sm" data-rep-po-open="${o.id}">Xem / Cập nhật</button>
            </td>
          </tr>
        `;
      })
      .join("");

    poTbody.querySelectorAll("[data-rep-po-open]").forEach((b) => {
      b.addEventListener("click", () => {
        state.selectedOrderId = Number(b.dataset.repPoOpen);
        state.orderStageFilter = "ALL";
        switchTab("orders");
      });
    });
  }

  document.querySelectorAll("#rep-orders-stage-chips .chip").forEach((c) => {
    c.addEventListener("click", () => {
      state.repOrderStageFilter = c.dataset.repostage;
      renderRepOrdersTable(state.reportData);
    });
  });

  function printManagerReport(d) {
    if (!d) return;
    const inv = d.inventory || {};
    const td = d.today || {};
    const mo = d.month || {};
    const inc = d.incoming || {};
    const outP = d.outgoing_pending || {};
    const cap = d.capacity || {};
    const ek = d.exec_kpis || {};
    const fmtLeadP = (hrs) => {
      if (hrs == null) return "—";
      const h = Number(hrs);
      return h < 24 ? `${h.toFixed(1)} giờ` : `${(h / 24).toFixed(1)} ngày`;
    };

    const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>Báo Cáo Thống Kê Kho — Tháng ${esc(mo.month)}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; }
    body { font-family: "Segoe UI", Arial, sans-serif; color: #111; font-size: 12px; margin: 0; padding: 16px; }
    .toolbar { display:flex; justify-content:flex-end; gap:8px; margin-bottom:12px; }
    .toolbar button { padding:6px 12px; border:1px solid #cbd5e1; border-radius:6px; background:#2563eb; color:#fff; font-weight:600; cursor:pointer; }
    .toolbar button.sec { background:#fff; color:#111; }
    @media print { .toolbar { display:none; } body { padding:0; } }
    h1 { font-size:18px; margin:0 0 4px 0; }
    h2 { font-size:13.5px; margin:14px 0 6px 0; border-bottom:1px solid #cbd5e1; padding-bottom:3px; }
    .kpi-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:8px; margin:12px 0; }
    .kpi { border:1px solid #cbd5e1; border-radius:4px; padding:8px; }
    .kpi .l { font-size:11px; color:#475569; }
    .kpi .v { font-size:16px; font-weight:700; margin:2px 0; }
    table { width:100%; border-collapse:collapse; margin-bottom:10px; }
    th, td { border:1px solid #475569; padding:5px 7px; }
    th { background:#f1f5f9; text-align:left; font-size:11px; }
    .tr { text-align:right; }
  </style>
</head>
<body>
  <div class="toolbar">
    <button onclick="window.print()">In báo cáo (A4)</button>
    <button class="sec" onclick="window.close()">Đóng</button>
  </div>
  <h1>BÁO CÁO THỐNG KÊ QUẢN LÝ KHO — THÁNG ${esc(mo.month)}</h1>
  <div>Ngày lập báo cáo: <strong>${fmtDate(td.date || todayISO())}</strong></div>
  <div class="kpi-grid">
    <div class="kpi"><div class="l">Tồn kho hiện tại</div><div class="v">${fmtNum(inv.total_positive_units)} ĐV</div><div>${inv.total_products} sản phẩm</div></div>
    <div class="kpi"><div class="l">Nhập kho (Tháng / Ngày)</div><div class="v">+${fmtNum(mo.in_qty)}</div><div>Hôm nay: +${fmtNum(td.in_qty)} (${td.in_count} lượt)</div></div>
    <div class="kpi"><div class="l">Xuất kho (Tháng / Ngày)</div><div class="v">-${fmtNum(mo.out_qty)}</div><div>Hôm nay: -${fmtNum(td.out_qty)} (${td.out_count} lượt)</div></div>
    <div class="kpi"><div class="l">Sắp hết / Cần nhập</div><div class="v">${inv.need_restock_count} SP</div><div>Cần bù ~${fmtNum(inv.suggested_restock_units)}</div></div>
    <div class="kpi"><div class="l">Hàng sắp về</div><div class="v">+${fmtNum(inc.incoming_total_qty)}</div><div>${inc.pending_receipt_count} phiếu chờ nhập</div></div>
    <div class="kpi"><div class="l">Đơn vướng (Hết / Chờ nhập)</div><div class="v">${outP.blocked_orders_count} / ${outP.pending_order_count} đơn</div><div>Hết: ${outP.orders_with_out_of_stock} • Chờ nhập: ${outP.orders_waiting_restock}</div></div>
    <div class="kpi"><div class="l">Công suất Kệ / Ô</div><div class="v">${cap.fill_pct}%</div><div>${cap.used_cells}/${cap.total_cells} ô (trống ${cap.empty_cells})</div></div>
    <div class="kpi"><div class="l">Hàng hết / Âm kho</div><div class="v">${inv.out_of_stock_count} SP</div><div>Âm: ${inv.negative_count} • Bằng 0: ${inv.zero_count}</div></div>
    <div class="kpi"><div class="l">Tỷ lệ giao đúng hạn</div><div class="v">${ek.on_time_rate != null ? `${ek.on_time_rate}%` : "—"}</div><div>Đúng hạn: ${ek.on_time_count || 0}/${ek.eval_due_count || 0} • Trễ hạn: ${Math.max(0, (ek.eval_due_count || 0) - (ek.on_time_count || 0))} đơn</div></div>
    <div class="kpi"><div class="l">Tỷ lệ hoàn thành đơn</div><div class="v">${ek.period_order_count ? `${ek.completion_rate}%` : "—"}</div><div>Hoàn thành: ${ek.completed_count || 0}/${ek.period_order_count || 0} đơn</div></div>
    <div class="kpi"><div class="l">TG xử lý TB (Xuất / Giao)</div><div class="v">${fmtLeadP(ek.avg_export_hours)} / ${fmtLeadP(ek.avg_delivery_hours)}</div><div>Tạo→Xuất (${ek.export_sample_count || 0}) • Tạo→Giao (${ek.delivery_sample_count || 0})</div></div>
    <div class="kpi"><div class="l">Đơn đã xuất kho</div><div class="v">${ek.exported_count || 0} đơn</div><div>Chiếm ${ek.exported_rate || 0}% đơn trong kỳ</div></div>
  </div>
  <h2>1. Danh sách hàng sắp về (${(inc.items || []).length} dòng)</h2>
  <table><thead><tr><th>Mã phiếu</th><th>Nhà cung cấp</th><th>Ngày</th><th>Sản phẩm</th><th>Ô dự kiến</th><th class="tr">SL sắp về</th></tr></thead>
  <tbody>${(inc.items || []).length ? inc.items.map((x) => `<tr><td>${esc(x.receipt_code)}</td><td>${esc(x.supplier)}</td><td>${fmtDate(x.receipt_date)}</td><td><strong>[${esc(x.item_code)}]</strong> ${esc(x.item_name)}</td><td>${esc(x.dest_bin || "Chưa gán")}</td><td class="tr">+${fmtNum(x.quantity)} ${esc(x.unit)}</td></tr>`).join("") : `<tr><td colspan="6">Không có hàng sắp về.</td></tr>`}</tbody></table>
  <h2>2. Đơn hàng đang vướng hết hàng / chờ nhập (${(outP.blocked_orders || []).length} đơn)</h2>
  <table><thead><tr><th>Mã đơn</th><th>Khách hàng</th><th>Ngày</th><th>SP hết</th><th>SP chờ nhập</th><th>Chi tiết</th></tr></thead>
  <tbody>${(outP.blocked_orders || []).length ? outP.blocked_orders.map((o) => `<tr><td>${esc(o.order_code)}</td><td>${esc(o.customer)}</td><td>${fmtDate(o.order_date)}</td><td class="tr">${o.out_of_stock_lines}</td><td class="tr">${o.waiting_restock_lines}</td><td>${(o.issues || []).map((i) => `${esc(i.item_code)} (${esc(i.reason)})`).join(", ")}</td></tr>`).join("") : `<tr><td colspan="6">Không có đơn hàng nào bị vướng.</td></tr>`}</tbody></table>
  <h2>3. Tổng hợp theo Kho</h2>
  <table><thead><tr><th>Tên kho</th><th class="tr">Số SP</th><th class="tr">Tồn dương</th><th class="tr">Cần nhập</th><th class="tr">Nhập tháng</th><th class="tr">Xuất tháng</th></tr></thead>
  <tbody>${(d.warehouses || []).map((w) => `<tr><td>${esc(w.warehouse)}</td><td class="tr">${fmtNum(w.item_count)}</td><td class="tr">${fmtNum(w.total_units)}</td><td class="tr">${fmtNum(w.need_restock)}</td><td class="tr">+${fmtNum(w.month_in)}</td><td class="tr">-${fmtNum(w.month_out)}</td></tr>`).join("")}</tbody></table>
</body></html>`;
    const win = window.open("", "_blank", "width=940,height=740");
    if (!win) {
      showToast("Trình duyệt đang chặn pop-up. Vui lòng cho phép pop-up để in báo cáo.");
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => { try { win.print(); } catch (_) {} }, 250);
  }

  document.querySelectorAll("#rep-period-chips .chip").forEach((c) => {
    c.addEventListener("click", () => {
      state.repPeriod = c.dataset.rperiod;
      loadManagerReport();
    });
  });

  document.querySelectorAll("[data-cur-jump]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.dataset.curJump;
      const targetDrtab = btn.dataset.curDrtab || "current";
      document.querySelectorAll("[data-cur-jump]").forEach((b) =>
        b.classList.toggle("active", b === btn)
      );
      if (state.tab !== "dashboard") {
        switchTab("dashboard");
      }
      activateDashReportTab(targetDrtab);
      if (targetId) {
        setTimeout(() => {
          const el = $(targetId);
          if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 40);
      }
    });
  });

  const repMonthEl = $("rep-month");
  if (repMonthEl) {
    repMonthEl.addEventListener("change", () => {
      state.repPeriod = "custom_month";
      loadManagerReport();
    });
  }
  function renderInventoryAging(ag) {
    const buckets = ag.buckets || [];
    const byKey = {};
    buckets.forEach((b) => { byKey[b.key] = b; });

    ["1m", "3m", "6m", "1y"].forEach((k) => {
      const b = byKey[k] || { item_count: 0, total_units: 0 };
      const valEl = $(`rep-age-${k}`);
      const subEl = $(`rep-age-${k}-sub`);
      if (valEl) valEl.textContent = `${fmtNum(b.item_count)} SP`;
      if (subEl) subEl.textContent = `Tổng tồn: ${fmtNum(b.total_units)} ĐV`;
    });

    if ($("rep-aging-sub")) {
      $("rep-aging-sub").textContent = `Có ${fmtNum(ag.total_aged_items || 0)} mã SP tồn lâu ≥ 1 tháng (tổng ${fmtNum(ag.total_aged_units || 0)} ĐV) • Bấm vào mốc hoặc tên SP để xem chi tiết`;
    }

    document.querySelectorAll("#rep-aging-chips .chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.aging === state.agingFilter);
    });
    document.querySelectorAll("#rep-aging-buckets [data-aging-card]").forEach((c) => {
      const active = c.dataset.agingCard === state.agingFilter;
      c.style.boxShadow = active ? "0 0 0 2px rgba(37,99,235,0.28)" : "";
      c.style.borderColor = active ? "var(--primary)" : "";
    });

    const allItems = ag.items || [];
    let filtered = [];
    if (state.agingFilter === "low_out") {
      filtered = [...allItems].sort((a, b) => a.out_365d_qty - b.out_365d_qty || a.turnover - b.turnover || b.stock - a.stock);
    } else if (state.agingFilter === "all_aged") {
      filtered = allItems.filter((x) => x.age_bucket !== "active");
    } else {
      filtered = allItems.filter((x) => x.age_bucket === state.agingFilter);
    }

    const tbody = $("rep-aging-tbody");
    if (!tbody) return;
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty-tx">Không có sản phẩm tồn kho nào thuộc mốc này.</td></tr>`;
      renderPager("rep-aging-pagination", 1, 0, LIST_PAGE_SIZE, () => {});
      return;
    }

    const totalPages = Math.max(1, Math.ceil(filtered.length / LIST_PAGE_SIZE));
    if (state.agingPage > totalPages) state.agingPage = totalPages;
    const slice = filtered.slice((state.agingPage - 1) * LIST_PAGE_SIZE, state.agingPage * LIST_PAGE_SIZE);

    const bucketMeta = {
      "1y": { label: "Trên 1 năm / Chưa xuất", cls: "badge-negative" },
      "6m": { label: "6 – 12 tháng", cls: "badge-negative" },
      "3m": { label: "3 – 6 tháng", cls: "badge-low" },
      "1m": { label: "1 – 3 tháng", cls: "badge-low" },
      active: { label: "Dưới 1 tháng", cls: "badge-ok" },
    };

    tbody.innerHTML = slice
      .map((it) => {
        const bm = bucketMeta[it.age_bucket] || bucketMeta.active;
        const lastOutHtml = it.never_exported
          ? `<span class="stock-badge badge-negative">Chưa từng xuất</span>`
          : `<div><strong>${fmtDate(it.last_out_date)}</strong></div><div class="muted small">${fmtNum(it.days_idle)} ngày chưa xuất</div>`;
        return `
          <tr>
            <td>
              <div class="ol-title-link" data-aging-item="${esc(it.code)}" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;cursor:pointer;" title="Bấm để xem chi tiết sản phẩm">
                <span class="ri-code">${esc(it.code)}</span>
                <strong class="ol-customer-name">${esc(it.name)}</strong>
              </div>
            </td>
            <td>${it.bin_location ? `<span class="bin-pill">${esc(it.bin_location)}</span>` : "—"}</td>
            <td class="text-right" style="white-space:nowrap;"><strong>${fmtNum(it.stock)}</strong> ${esc(it.unit)}</td>
            <td style="white-space:nowrap;">${lastOutHtml}</td>
            <td class="text-right" style="white-space:nowrap;">
              <strong>${fmtNum(it.out_90d_qty)}</strong> / <span class="muted">${fmtNum(it.out_365d_qty)}</span>
              <div class="muted small">${it.out_tx_count} lượt xuất</div>
            </td>
            <td style="white-space:nowrap;"><span class="stock-badge ${bm.cls}">${bm.label}</span></td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll("[data-aging-item]").forEach((el) => {
      el.addEventListener("click", () => {
        const code = el.dataset.agingItem;
        state.selectedCode = code;
        switchTab("search");
        selectItem(code);
      });
    });

    renderPager("rep-aging-pagination", state.agingPage, filtered.length, LIST_PAGE_SIZE, (p) => {
      state.agingPage = p;
      renderInventoryAging(ag);
    });
  }

  document.querySelectorAll("#rep-aging-chips .chip").forEach((c) => {
    c.addEventListener("click", () => {
      state.agingFilter = c.dataset.aging;
      state.agingPage = 1;
      if (state.reportData) renderInventoryAging(state.reportData.inventory_aging || {});
    });
  });
  document.querySelectorAll("#rep-aging-buckets [data-aging-card]").forEach((c) => {
    c.addEventListener("click", () => {
      const k = c.dataset.agingCard;
      state.agingFilter = state.agingFilter === k ? "all_aged" : k;
      state.agingPage = 1;
      if (state.reportData) renderInventoryAging(state.reportData.inventory_aging || {});
    });
  });

  const repRefBtn = $("btn-rep-refresh");
  if (repRefBtn) repRefBtn.addEventListener("click", loadManagerReport);
  const repPrintBtn = $("btn-rep-print");
  if (repPrintBtn) repPrintBtn.addEventListener("click", () => printManagerReport(state.reportData));
  const repGoRec = $("btn-rep-go-receipts");
  if (repGoRec) repGoRec.addEventListener("click", () => switchTab("receipts"));
  const repGoOrd = $("btn-rep-go-orders");
  if (repGoOrd) repGoOrd.addEventListener("click", () => switchTab("orders"));
  const repStageAll = $("btn-rep-stage-all");
  if (repStageAll) {
    repStageAll.addEventListener("click", () => {
      state.olStageFilter = "ALL";
      switchTab("orders-list");
    });
  }
  const repNewOrd = $("btn-rep-new-order");
  if (repNewOrd) {
    repNewOrd.addEventListener("click", () => {
      switchTab("orders");
      setTimeout(() => $("ord-customer").focus(), 60);
    });
  }
  const repGoMap = $("btn-rep-go-map");
  if (repGoMap) repGoMap.addEventListener("click", () => switchTab("map"));
  const repCreateRestock = $("btn-rep-create-restock-receipt");
  if (repCreateRestock) {
    repCreateRestock.addEventListener("click", () => {
      switchTab("receipts");
      setTimeout(() => $("btn-rec-load-shortage").click(), 120);
    });
  }

  // =========================================================================
  // PURCHASE ORDERS & STOCK RECONCILIATION (ĐƠN MUA & ĐỐI SOÁT CHỐNG MUA DƯ)
  // =========================================================================
  function auditBadgeHtml(status, label) {
    if (status === "OVERSTOCK_WARNING") return `<span class="stock-badge badge-negative">${esc(label || "Kho đang còn nhiều")}</span>`;
    if (status === "DUPLICATE_INCOMING") return `<span class="stock-badge badge-low">${esc(label || "Đã có hàng sắp về")}</span>`;
    if (status === "EXCESS_QTY") return `<span class="stock-badge badge-low">${esc(label || "Mua vượt nhu cầu")}</span>`;
    return `<span class="stock-badge badge-ok">${esc(label || "Hợp lệ — Cần mua")}</span>`;
  }

  async function runLivePoPreCheck() {
    const alertBox = $("po-live-audit-alert");
    if (!state.poPickerItem || !alertBox) {
      if (alertBox) alertBox.style.display = "none";
      return;
    }
    const qty = Number($("po-item-qty").value || 0);
    try {
      const a = await api("/api/purchase-orders/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item_code: state.poPickerItem.code, quantity: qty }),
      });
      state.poPickerAudit = a;
      const isDanger = a.audit_status === "OVERSTOCK_WARNING";
      const isWarn = a.audit_status === "DUPLICATE_INCOMING" || a.audit_status === "EXCESS_QTY";
      alertBox.style.display = "block";
      alertBox.style.background = isDanger ? "#fef2f2" : isWarn ? "#fffbeb" : "#f0fdf4";
      alertBox.style.border = `1px solid ${isDanger ? "#fca5a5" : isWarn ? "#fcd34d" : "#86efac"}`;
      alertBox.style.color = isDanger ? "#991b1b" : isWarn ? "#92400e" : "#166534";
      alertBox.innerHTML = `
        <strong>${esc(a.audit_label)}:</strong> ${esc(a.audit_msg)}
        <div style="margin-top:3px;opacity:0.9;">
          Tồn kho: <strong>${fmtNum(a.stock)}</strong> • Sắp về: <strong>+${fmtNum(a.incoming_qty)}</strong> • Chờ xuất: <strong>-${fmtNum(a.outgoing_qty)}</strong> • Khả dụng: <strong>${fmtNum(a.effective_stock)}</strong> • Đề xuất mua: <strong>${fmtNum(a.recommended_qty)}</strong>
        </div>
      `;
    } catch (_) {
      alertBox.style.display = "none";
    }
  }

  function addItemToPoCart(item, qty, audit = null) {
    const numQty = Number(qty);
    if (!item || !numQty || numQty <= 0) return;
    const existing = state.poCart.find((c) => c.code === item.code);
    if (existing) {
      existing.quantity = Math.round((existing.quantity + numQty) * 100) / 100;
      if (audit) existing.audit = audit;
    } else {
      state.poCart.push({
        code: item.code,
        name: item.name,
        unit: item.unit || "Cái",
        stock: item.stock,
        quantity: numQty,
        audit,
      });
    }
    renderPoCart();
  }

  function renderPoCart() {
    const list = $("po-cart-list");
    $("po-cart-count").textContent = state.poCart.length;
    const totalQty = state.poCart.reduce((acc, c) => acc + Number(c.quantity || 0), 0);
    $("po-cart-total-qty").textContent = state.poCart.length ? `Tổng SL: ${fmtNum(totalQty)}` : "";
    $("btn-create-po").disabled = state.poCart.length === 0;

    if (!state.poCart.length) {
      list.innerHTML = `<div class="empty-tx">Chưa có sản phẩm nào. Hệ thống sẽ đối soát tồn kho từng món khi bạn thêm vào.</div>`;
      return;
    }

    list.innerHTML = state.poCart
      .map((c, idx) => {
        const a = c.audit;
        const badge = a ? auditBadgeHtml(a.audit_status, a.audit_label) : "";
        return `
          <div class="cart-row" style="${a && a.audit_status === "OVERSTOCK_WARNING" ? "border-left:3px solid #dc2626;padding-left:8px;" : ""}">
            <div style="min-width:0;flex:1;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="ri-code">${esc(c.code)}</span>
                ${badge}
              </div>
              <div style="font-weight:600;margin-top:3px;line-height:1.3;">${esc(c.name)}</div>
              <div class="small muted" style="margin-top:2px;">
                Tồn hiện tại: <strong>${fmtNum(c.stock)} ${esc(c.unit)}</strong>
                ${a ? `• Khả dụng: <strong>${fmtNum(a.effective_stock)}</strong> • Đề xuất: <strong>${fmtNum(a.recommended_qty)}</strong>` : ""}
              </div>
            </div>
            <div class="cart-row-controls">
              <input type="number" class="cart-qty-input" data-po-cart-idx="${idx}" value="${c.quantity}" min="0.01" step="any" />
              <span class="muted small">${esc(c.unit)}</span>
              <button type="button" class="tx-undo" data-po-cart-del="${idx}" title="Xóa khỏi đơn mua">✕</button>
            </div>
          </div>
        `;
      })
      .join("");

    list.querySelectorAll("[data-po-cart-idx]").forEach((inp) => {
      inp.addEventListener("change", (e) => {
        const i = Number(e.target.dataset.poCartIdx);
        const val = Number(e.target.value);
        if (val > 0) {
          state.poCart[i].quantity = val;
          renderPoCart();
        }
      });
    });

    list.querySelectorAll("[data-po-cart-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.poCart.splice(Number(btn.dataset.poCartDel), 1);
        renderPoCart();
      });
    });
  }

  let poPickerTimer = null;
  if ($("po-item-search")) {
    $("po-item-search").addEventListener("input", (e) => {
      const q = e.target.value.trim();
      state.poPickerItem = null;
      state.poPickerAudit = null;
      $("po-selected-preview").textContent = "";
      $("po-live-audit-alert").style.display = "none";
      const dd = $("po-picker-dropdown");
      if (!q) {
        dd.classList.remove("open");
        dd.innerHTML = "";
        return;
      }
      clearTimeout(poPickerTimer);
      poPickerTimer = setTimeout(async () => {
        try {
          const res = await api(`/api/items?q=${encodeURIComponent(q)}&limit=15`);
          if (!res.items.length) {
            dd.innerHTML = `<div class="empty-tx">Không tìm thấy sản phẩm khớp "${esc(q)}"</div>`;
            dd.classList.add("open");
            return;
          }
          dd.innerHTML = res.items
            .map(
              (it) => `
              <div class="picker-option" data-po-pick="${esc(it.code)}">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                  <span class="ri-code">${esc(it.code)}</span>
                  <span class="stock-badge ${it.stock <= 0 ? "badge-negative" : "badge-ok"}">Tồn: ${fmtNum(it.stock)} ${esc(it.unit)}</span>
                </div>
                <div style="font-size:13px;font-weight:600;">${esc(it.name)}</div>
                <div class="small muted">${esc(it.bin_location || "Chưa gán Ô")} • ${esc(it.warehouse || "")}</div>
              </div>
            `
            )
            .join("");
          dd.classList.add("open");

          dd.querySelectorAll(".picker-option").forEach((opt) => {
            opt.addEventListener("click", async () => {
              const found = res.items.find((x) => x.code === opt.dataset.poPick);
              if (!found) return;
              state.poPickerItem = found;
              $("po-item-search").value = `${found.code} — ${found.name}`;
              $("po-selected-preview").innerHTML = `Đã chọn: <strong>${esc(found.code)}</strong> • Tồn hiện tại: <strong>${fmtNum(found.stock)} ${esc(found.unit)}</strong>`;
              if (found.shortage_qty && found.shortage_qty > 0) {
                $("po-item-qty").value = found.shortage_qty;
              }
              dd.classList.remove("open");
              await runLivePoPreCheck();
              $("po-item-qty").focus();
              $("po-item-qty").select();
            });
          });
        } catch (err) {
          showToast(err.message);
        }
      }, 120);
    });

    $("po-item-qty").addEventListener("input", () => {
      if (state.poPickerItem) runLivePoPreCheck();
    });
    $("po-item-qty").addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        $("btn-add-to-po-cart").click();
      }
    });
  }

  if ($("btn-add-to-po-cart")) {
    $("btn-add-to-po-cart").addEventListener("click", () => {
      if (!state.poPickerItem) {
        showToast("Vui lòng chọn 1 sản phẩm từ danh sách gợi ý trước.");
        $("po-item-search").focus();
        return;
      }
      const qty = Number($("po-item-qty").value);
      if (!qty || qty <= 0) {
        showToast("Số lượng đặt mua phải lớn hơn 0.");
        return;
      }
      addItemToPoCart(state.poPickerItem, qty, state.poPickerAudit);
      state.poPickerItem = null;
      state.poPickerAudit = null;
      $("po-item-search").value = "";
      $("po-selected-preview").textContent = "";
      $("po-live-audit-alert").style.display = "none";
      $("po-item-qty").value = "50";
      $("po-item-search").focus();
    });
  }

  if ($("btn-po-load-needed")) {
    $("btn-po-load-needed").addEventListener("click", async () => {
      try {
        const res = await api("/api/items?status=shortage&limit=15");
        let added = 0;
        for (const it of res.items) {
          const check = await api("/api/purchase-orders/check", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ item_code: it.code, quantity: it.shortage_qty || 10 }),
          });
          if (check.recommended_qty > 0 && !state.poCart.find((c) => c.code === it.code)) {
            addItemToPoCart(it, check.recommended_qty, check);
            added++;
          }
        }
        showToast(added ? `Đã nạp ${added} sản phẩm thực sự cần mua (đã trừ hàng sắp về).` : "Không có thêm sản phẩm nào cần mua lúc này.");
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  if ($("btn-clear-po-cart")) {
    $("btn-clear-po-cart").addEventListener("click", () => {
      state.poCart = [];
      state.poPickerItem = null;
      state.poPickerAudit = null;
      $("po-supplier").value = "";
      $("po-requester").value = "";
      $("po-expected").value = "";
      $("po-note").value = "";
      $("po-item-search").value = "";
      $("po-selected-preview").textContent = "";
      $("po-live-audit-alert").style.display = "none";
      renderPoCart();
    });
  }

  if ($("btn-create-po")) {
    $("btn-create-po").addEventListener("click", async () => {
      if (!state.poCart.length) return;
      const payload = {
        supplier: $("po-supplier").value.trim() || "Nhà cung cấp chưa chỉ định",
        requester: $("po-requester").value.trim() || "Phòng mua hàng / Kho",
        po_date: $("po-date").value || todayISO(),
        expected_date: $("po-expected").value || "",
        note: $("po-note").value.trim(),
        items: state.poCart.map((c) => ({ item_code: c.code, quantity: c.quantity })),
      };
      try {
        const created = await api("/api/purchase-orders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        state.poCart = [];
        $("po-supplier").value = "";
        $("po-requester").value = "";
        $("po-expected").value = "";
        $("po-note").value = "";
        renderPoCart();
        closeModal("modal-create-po");
        state.selectedPoId = created.id;
        await loadPOs();
        renderPoAudit(created);
        showToast(
          created.warning_count > 0
            ? `Đã tạo ${created.po_code} — Phát hiện ${created.warning_count} cảnh báo dư tồn / mua trùng!`
            : `Đã tạo ${created.po_code} — Tất cả sản phẩm đều hợp lệ cần mua.`
        );
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  document.querySelectorAll("#po-filter-chips .chip").forEach((c) => {
    c.addEventListener("click", () => {
      state.poFilter = c.dataset.pofilter;
      state.poPage = 1;
      document.querySelectorAll("#po-filter-chips .chip").forEach((x) =>
        x.classList.toggle("active", x.dataset.pofilter === state.poFilter)
      );
      renderPoList();
      if (state.tab === "po") syncUrlFromState({ replace: true });
    });
  });

  async function loadPOs() {
    const res = await api("/api/purchase-orders");
    state.pos = res.purchase_orders || [];

    // Update 4 Reconciliation KPI cards
    const pendingPos = state.pos.filter((p) => p.status === "PENDING_AUDIT");
    const warnPos = pendingPos.filter((p) => p.warning_count > 0);
    const warnLines = pendingPos.reduce((acc, p) => acc + (p.warning_count || 0), 0);
    const approvedPos = state.pos.filter((p) => p.status === "APPROVED" || p.status === "CONVERTED");

    $("po-kpi-pending").textContent = fmtNum(pendingPos.length);
    $("po-kpi-warn-pos").textContent = fmtNum(warnPos.length);
    $("po-kpi-warn-lines").textContent = `${fmtNum(warnLines)} dòng`;
    $("po-kpi-approved").textContent = fmtNum(approvedPos.length);

    renderPoList();
    if (state.selectedPoId) {
      const cur = state.pos.find((p) => p.id === state.selectedPoId);
      if (cur) renderPoAudit(cur);
    }
  }

  function renderPoList() {
    const filtered = state.pos.filter((p) => {
      if (state.poFilter === "WARN") return p.status === "PENDING_AUDIT" && p.warning_count > 0;
      if (state.poFilter === "PENDING_AUDIT") return p.status === "PENDING_AUDIT";
      if (state.poFilter === "APPROVED") return p.status === "APPROVED" || p.status === "CONVERTED";
      return true;
    });
    $("pos-count").textContent = `${filtered.length} đơn`;
    const list = $("pos-list");
    if (!filtered.length) {
      list.innerHTML = `<div class="empty-tx">Chưa có đơn mua hàng nào trong mục này.</div>`;
      renderPager("po-pagination", 1, 0, LIST_PAGE_SIZE, () => {});
      return;
    }

    const poTotalPages = Math.max(1, Math.ceil(filtered.length / LIST_PAGE_SIZE));
    if (state.poPage > poTotalPages) state.poPage = poTotalPages;
    const poSlice = filtered.slice((state.poPage - 1) * LIST_PAGE_SIZE, state.poPage * LIST_PAGE_SIZE);

    const stMeta = {
      PENDING_AUDIT: { label: "Chờ đối soát", cls: "badge-low" },
      APPROVED: { label: "Đã duyệt mua", cls: "badge-ok" },
      CONVERTED: { label: "Đã tạo phiếu nhập", cls: "badge-ok" },
      REJECTED: { label: "Đã từ chối", cls: "badge-negative" },
    };

    list.innerHTML = poSlice
      .map((p) => {
        const sel = p.id === state.selectedPoId ? "selected" : "";
        const sm = stMeta[p.status] || { label: p.status, cls: "badge-low" };
        const warnBadge =
          p.status === "PENDING_AUDIT" && p.warning_count > 0
            ? `<span class="stock-badge badge-negative">Cảnh báo ${p.warning_count} SP dư/trùng</span>`
            : `<span class="stock-badge ${sm.cls}">${sm.label}</span>`;
        return `
          <div class="order-row-card ${sel}" data-po-id="${p.id}">
            <div class="ri-top" style="margin-bottom:4px;">
              <span class="ri-code">${esc(p.po_code)}</span>
              ${warnBadge}
            </div>
            <div style="font-weight:700;font-size:13px;">${esc(p.supplier)}</div>
            <div class="muted small" style="margin-top:2px;">
              ${esc(p.requester)} • Ngày ${fmtDate(p.po_date)} • ${p.item_count} SP • SL: ${fmtNum(p.total_qty)}
            </div>
          </div>
        `;
      })
      .join("");

    list.querySelectorAll("[data-po-id]").forEach((el) => {
      el.addEventListener("click", async () => {
        const id = Number(el.dataset.poId);
        state.selectedPoId = id;
        syncDetailUrl("po", id, false);
        list.querySelectorAll(".order-row-card").forEach((r) =>
          r.classList.toggle("selected", Number(r.dataset.poId) === id)
        );
        const po = await api(`/api/purchase-orders/${id}`);
        renderPoAudit(po);
      });
    });

    if (filtered.length && (!state.selectedPoId || !filtered.some((p) => p.id === state.selectedPoId))) {
      state.selectedPoId = filtered[0].id;
      list.querySelectorAll(".order-row-card").forEach((r) =>
        r.classList.toggle("selected", Number(r.dataset.poId) === state.selectedPoId)
      );
      renderPoAudit(filtered[0]);
    }
    renderPager("po-pagination", state.poPage, filtered.length, LIST_PAGE_SIZE, (p) => {
      state.poPage = p;
      renderPoList();
    });
  }

  function renderPoAudit(po) {
    if (po && po.id) syncDetailUrl("po", po.id, true);
    const pane = $("po-audit-pane");
    const isPending = po.status === "PENDING_AUDIT";
    const statusMap = {
      PENDING_AUDIT: po.warning_count > 0 ? { txt: `CHỜ ĐỐI SOÁT (${po.warning_count} CẢNH BÁO)`, cls: "badge-negative" } : { txt: "CHỜ DUYỆT — HỢP LỆ 100%", cls: "badge-ok" },
      APPROVED: { txt: "ĐÃ DUYỆT MUA", cls: "badge-ok" },
      CONVERTED: { txt: "ĐÃ CHUYỂN THÀNH PHIẾU NHẬP", cls: "badge-ok" },
      REJECTED: { txt: "ĐÃ TỪ CHỐI", cls: "badge-negative" },
    };
    const stInfo = statusMap[po.status] || { txt: po.status, cls: "badge-low" };

    const bannerHtml =
      po.warning_count > 0 && isPending
        ? `<div style="background:#fef2f2;border:1px solid #fca5a5;color:#991b1b;border-radius:8px;padding:10px 12px;margin-bottom:14px;font-size:13px;">
             <strong>Cảnh báo đối soát tồn kho:</strong> Phát hiện <strong>${po.overstock_count} sản phẩm kho đang còn nhiều</strong>, <strong>${po.duplicate_count} sản phẩm đã có hàng sắp về</strong> và <strong>${po.excess_count} sản phẩm đặt vượt nhu cầu</strong>. Vui lòng rà soát hoặc bấm <em>"Tự động cắt dòng dư"</em> trước khi duyệt.
           </div>`
        : "";

    pane.innerHTML = `
      <div class="picking-header">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
            <span class="picking-code">${esc(po.po_code)}</span>
            <span class="stock-badge ${stInfo.cls}">${stInfo.txt}</span>
          </div>
          <h2 style="font-size:18px;margin-bottom:4px;">Chi Tiết Đơn Mua Hàng</h2>
          <div class="muted">
            Nhà cung cấp: <strong>${esc(po.supplier)}</strong> • Người đề nghị: <strong>${esc(po.requester)}</strong> • Ngày lập: <strong>${fmtDate(po.po_date)}</strong>
            ${po.expected_date ? `• Dự kiến về: <strong>${fmtDate(po.expected_date)}</strong>` : ""}
            ${po.note ? `<br/>Ghi chú: <strong>${esc(po.note)}</strong>` : ""}
            ${po.audit_note ? `<br/>Ghi chú đối soát: <strong class="text-blue">${esc(po.audit_note)}</strong>` : ""}
          </div>
        </div>
        <div class="no-print" style="display:flex;gap:8px;flex-wrap:wrap;">
          ${
            isPending && po.warning_count > 0
              ? `<button class="btn btn-secondary btn-sm" id="btn-po-auto-trim">Tự động cắt dòng dư & chỉnh SL</button>`
              : ""
          }
          ${
            isPending
              ? `<button class="btn btn-in btn-sm" id="btn-po-approve">Duyệt đơn mua</button>
                 <button class="btn btn-danger-ghost btn-sm" id="btn-po-reject">Từ chối (Kho còn hàng)</button>`
              : ""
          }
          ${
            po.status === "APPROVED"
              ? `<button class="btn btn-primary btn-sm" id="btn-po-to-receipt">Chuyển thành Phiếu nhập kho</button>`
              : ""
          }
          ${
            po.status === "CONVERTED" && po.receipt_id
              ? `<button class="btn btn-secondary btn-sm" id="btn-po-open-rec">Mở Phiếu nhập kho</button>`
              : ""
          }
          ${
            isPending || po.status === "REJECTED"
              ? `<button class="btn btn-danger-ghost btn-sm" id="btn-po-delete">Xóa</button>`
              : ""
          }
        </div>
      </div>

      <div class="picking-summary-bar">
        <div class="picking-stat">
          <div class="picking-stat-label">Hợp lệ — Cần mua</div>
          <div class="picking-stat-val text-green">${po.needed_count} / ${po.item_count} SP</div>
        </div>
        <div class="picking-stat">
          <div class="picking-stat-label">Cảnh báo dư tồn / trùng</div>
          <div class="picking-stat-val ${po.warning_count > 0 ? "text-red" : "text-green"}">${po.warning_count} SP</div>
        </div>
        <div class="picking-stat">
          <div class="picking-stat-label">Tổng SL đặt mua</div>
          <div class="picking-stat-val text-blue">${fmtNum(po.total_qty)}</div>
        </div>
      </div>

      ${bannerHtml}

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Sản phẩm</th>
              <th class="text-right">Đơn bán cần</th>
              <th class="text-right">Chờ xuất</th>
              <th class="text-right">SL đặt mua / Khả dụng</th>
              ${isPending ? "<th></th>" : ""}
            </tr>
          </thead>
          <tbody>
            ${(po.items || [])
              .map(
                (it) => `
                <tr style="${it.audit_status === "OVERSTOCK_WARNING" ? "background:#fef2f2;" : it.audit_status !== "NEEDED" ? "background:#fffbeb;" : ""}">
                  <td>
                    <span class="ri-code">${esc(it.item_code)}</span>
                    <div style="font-weight:600;margin-top:2px;">${esc(it.name)}</div>
                    <div class="muted small">${esc(it.audit_msg)}</div>
                  </td>
                  <td class="text-right" style="white-space:nowrap;">
                    ${
                      (it.pending_sales_orders || 0) > 0
                        ? `<button type="button" class="stock-badge badge-low" data-po-sales-item="${esc(it.item_code)}" data-po-sales-name="${esc(it.name)}" style="cursor:pointer;border:1px solid #fcd34d;" title="Bấm để xem các đơn bán đang cần sản phẩm này">${it.pending_sales_orders} đơn →</button>`
                        : `<span class="muted">0 đơn</span>`
                    }
                  </td>
                  <td class="text-right text-red">${it.outgoing_qty > 0 ? `-${fmtNum(it.outgoing_qty)}` : "0"}</td>
                  <td class="text-right" style="white-space:nowrap;" title="Tồn kho: ${fmtNum(it.stock)} • Sắp về: +${fmtNum(it.incoming_qty)} • Chờ xuất: -${fmtNum(it.outgoing_qty)}">
                    <div style="display:inline-flex;align-items:center;gap:6px;justify-content:flex-end;">
                      ${
                        isPending
                          ? `<input type="number" class="cart-qty-input" data-po-line-qty="${it.id}" value="${it.quantity}" min="0" step="any" style="width:74px;text-align:right;" />`
                          : `<strong>${fmtNum(it.quantity)}</strong>`
                      }
                      <span class="muted">/</span>
                      <strong class="${it.effective_stock <= 0 ? "text-red" : ""}">${fmtNum(it.effective_stock)}</strong>
                    </div>
                    <div class="muted small">${esc(it.unit)}</div>
                  </td>
                  ${
                    isPending
                      ? `<td class="text-right" style="white-space:nowrap;">
                           ${
                             it.recommended_qty === 0
                               ? `<button class="btn btn-danger-ghost btn-sm" data-po-line-drop="${it.id}" style="padding:2px 7px;font-size:11px;">Bỏ dòng</button>`
                               : it.audit_status === "EXCESS_QTY"
                               ? `<button class="btn btn-secondary btn-sm" data-po-line-apply="${it.id}" data-rec-qty="${it.recommended_qty}" style="padding:2px 7px;font-size:11px;">Áp SL đề xuất</button>`
                               : ""
                           }
                         </td>`
                      : ""
                  }
                </tr>
              `
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;

    // Clickable "Đơn bán cần" badge -> jump to Đơn bán filtered by that product
    pane.querySelectorAll("[data-po-sales-item]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.olItemFilter = btn.dataset.poSalesItem || "";
        state.olItemFilterName = btn.dataset.poSalesName || "";
        state.olMonthFilter = "";
        state.olStageFilter = "PENDING_EXPORT";
        state.olSearch = "";
        const sInp = $("ol-search");
        if (sInp) sInp.value = "";
        switchTab("orders-list");
      });
    });

    // Inline qty edit / drop / apply recommended
    pane.querySelectorAll("[data-po-line-qty]").forEach((inp) => {
      inp.addEventListener("change", async (e) => {
        const lineId = Number(e.target.dataset.poLineQty);
        const val = Number(e.target.value);
        try {
          const updated = await api(`/api/purchase-orders/${po.id}/items/${lineId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ quantity: val }),
          });
          await loadPOs();
          renderPoAudit(updated);
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    pane.querySelectorAll("[data-po-line-drop]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const lineId = Number(btn.dataset.poLineDrop);
        try {
          const updated = await api(`/api/purchase-orders/${po.id}/items/${lineId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ quantity: 0 }),
          });
          await loadPOs();
          renderPoAudit(updated);
          showToast("Đã bỏ dòng sản phẩm dư tồn khỏi đơn mua.");
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    pane.querySelectorAll("[data-po-line-apply]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const lineId = Number(btn.dataset.poLineApply);
        const recQty = Number(btn.dataset.recQty);
        try {
          const updated = await api(`/api/purchase-orders/${po.id}/items/${lineId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ quantity: recQty }),
          });
          await loadPOs();
          renderPoAudit(updated);
          showToast(`Đã điều chỉnh số lượng về mức đề xuất (${fmtNum(recQty)}).`);
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    const trimBtn = $("btn-po-auto-trim");
    if (trimBtn) {
      trimBtn.addEventListener("click", async () => {
        if (!confirm("Tự động xóa các dòng hàng kho đang còn nhiều / trùng hàng về và điều chỉnh SL vượt nhu cầu về đúng SL đề xuất?")) return;
        try {
          let latest = po;
          for (const it of po.items || []) {
            if (it.audit_status === "OVERSTOCK_WARNING" || it.audit_status === "DUPLICATE_INCOMING") {
              latest = await api(`/api/purchase-orders/${po.id}/items/${it.id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ quantity: 0 }),
              });
            } else if (it.audit_status === "EXCESS_QTY") {
              latest = await api(`/api/purchase-orders/${po.id}/items/${it.id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ quantity: it.recommended_qty }),
              });
            }
          }
          await loadPOs();
          renderPoAudit(latest);
          showToast("Đã tự động làm sạch đơn mua theo đối soát tồn kho.");
        } catch (err) {
          showToast(err.message);
        }
      });
    }

    const appBtn = $("btn-po-approve");
    if (appBtn) {
      appBtn.addEventListener("click", async () => {
        if (!po.items || !po.items.length) {
          showToast("Đơn mua không còn sản phẩm nào để duyệt.");
          return;
        }
        let auditNote = "";
        if (po.warning_count > 0) {
          const ans = prompt(
            `Cảnh báo: Đơn ${po.po_code} vẫn còn ${po.warning_count} sản phẩm đang dư tồn/trùng hàng về.\nNhập lý do vẫn duyệt mua (hoặc bấm Hủy để quay lại chỉnh sửa):`,
            "Duyệt dự phòng theo kế hoạch dự án"
          );
          if (ans === null) return;
          auditNote = ans.trim();
        }
        try {
          const updated = await api(`/api/purchase-orders/${po.id}/approve`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ audit_note: auditNote }),
          });
          await loadPOs();
          renderPoAudit(updated);
          showToast(`Đã duyệt đơn mua ${updated.po_code}.`);
        } catch (err) {
          showToast(err.message);
        }
      });
    }

    const rejBtn = $("btn-po-reject");
    if (rejBtn) {
      rejBtn.addEventListener("click", async () => {
        const reason = prompt(`Lý do từ chối đơn mua ${po.po_code}:`, "Kho hiện vẫn còn đủ tồn kho, chưa cần đặt mua thêm");
        if (reason === null) return;
        try {
          const updated = await api(`/api/purchase-orders/${po.id}/reject`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ audit_note: reason }),
          });
          await loadPOs();
          renderPoAudit(updated);
          showToast(`Đã từ chối đơn mua ${updated.po_code}.`);
        } catch (err) {
          showToast(err.message);
        }
      });
    }

    const convBtn = $("btn-po-to-receipt");
    if (convBtn) {
      convBtn.addEventListener("click", async () => {
        if (!confirm(`Chuyển đơn mua ${po.po_code} thành Phiếu nhập kho để chờ hàng về và xếp ô?`)) return;
        try {
          const res = await api(`/api/purchase-orders/${po.id}/convert-receipt`, { method: "POST" });
          await loadPOs();
          showToast(`Đã tạo phiếu nhập kho ${res.receipt_code} từ đơn mua ${po.po_code}!`);
          state.selectedReceiptId = res.receipt_id;
          switchTab("receipts");
        } catch (err) {
          showToast(err.message);
        }
      });
    }

    const openRecBtn = $("btn-po-open-rec");
    if (openRecBtn) {
      openRecBtn.addEventListener("click", () => {
        state.selectedReceiptId = po.receipt_id;
        switchTab("receipts");
      });
    }

    const delBtn = $("btn-po-delete");
    if (delBtn) {
      delBtn.addEventListener("click", async () => {
        if (!confirm(`Xóa đơn mua ${po.po_code}?`)) return;
        try {
          await api(`/api/purchase-orders/${po.id}`, { method: "DELETE" });
          state.selectedPoId = null;
          await loadPOs();
          pane.innerHTML = `<div class="empty-detail"><h3>Đã xóa đơn mua hàng</h3><p>Chọn đơn khác hoặc tạo đơn mua mới bên trái.</p></div>`;
          showToast(`Đã xóa đơn mua ${po.po_code}.`);
        } catch (err) {
          showToast(err.message);
        }
      });
    }
  }

  // =========================================================================
  // DEDICATED ORDERS LIST PAGE (MENU DANH SÁCH ĐƠN HÀNG)
  // =========================================================================
  async function loadOrdersListView() {
    try {
      const res = await api("/api/orders");
      state.orders = res.orders || [];
      renderOrdersListView();
    } catch (err) {
      showToast(err.message);
    }
  }

  function renderOrdersListView() {
    const orders = state.orders || [];
    const mFilterPre = state.olMonthFilter || "";
    const itemFilterPre = state.olItemFilter || "";
    const kpiScope = orders.filter((o) => {
      if (mFilterPre && !(o.order_date || "").startsWith(mFilterPre)) return false;
      if (itemFilterPre && !(o.items || []).some((it) => it.item_code === itemFilterPre)) return false;
      return true;
    });

    // 0. Executive KPIs for Sales Orders (Tỷ lệ giao đúng hạn, Tỷ lệ hoàn thành, TG xử lý TB)
    const parseDtMs = (val, defaultTime = "08:00:00") => {
      const s = String(val || "").trim();
      if (!s) return null;
      const norm = s.length === 10 ? `${s}T${defaultTime}` : s.replace(" ", "T").slice(0, 19);
      const t = Date.parse(norm);
      return Number.isNaN(t) ? null : t;
    };
    const fmtLeadOl = (hrs) => {
      if (hrs == null) return "—";
      return hrs < 24 ? `${hrs.toFixed(1)} giờ` : `${(hrs / 24).toFixed(1)} ngày`;
    };

    let olCompleted = 0;
    let olExported = 0;
    let olOnTime = 0;
    let olEvalDue = 0;
    const olExpHrs = [];
    const olDelHrs = [];

    kpiScope.forEach((o) => {
      const stKey = o.delivery_stage || (o.status === "FULFILLED" ? "HANDED_TO_SHIPPER" : "PENDING_EXPORT");
      const isDel = stKey === "DELIVERED" || stKey === "COMPLETED";
      const isComp = stKey === "COMPLETED";
      const isExp = o.status === "FULFILLED" || stKey !== "PENDING_EXPORT";
      if (isComp) olCompleted += 1;
      if (isExp) olExported += 1;
      if (isDel || o.is_overdue) {
        olEvalDue += 1;
        if (isDel && !o.is_overdue) olOnTime += 1;
      }

      const odate = (o.order_date || "").slice(0, 10);
      const createdRaw = (o.created_at || "").trim();
      const tStart = odate && createdRaw.startsWith(odate) ? parseDtMs(createdRaw) : parseDtMs(odate, "08:00:00");
      const logs = o.stage_logs || [];
      const firstLog = (stages) => {
        const found = logs.find((l) => stages.includes(l.stage) && l.created_at);
        return found ? parseDtMs(found.created_at) : null;
      };

      if (isExp && tStart != null) {
        const tExp = firstLog(["HANDED_TO_SHIPPER"]) ?? parseDtMs(o.fulfilled_at);
        if (tExp != null && tExp >= tStart) olExpHrs.push((tExp - tStart) / 3600000);
      }
      if (isDel && tStart != null) {
        const tDel = firstLog(["DELIVERED", "COMPLETED"]) ?? parseDtMs(o.fulfilled_at);
        if (tDel != null && tDel >= tStart) olDelHrs.push((tDel - tStart) / 3600000);
      }
    });

    const olTotal = kpiScope.length;
    const olOtRate = olEvalDue ? Math.round((olOnTime / olEvalDue) * 1000) / 10 : null;
    const olCompRate = olTotal ? Math.round((olCompleted / olTotal) * 1000) / 10 : 0;
    const olExpRate = olTotal ? Math.round((olExported / olTotal) * 1000) / 10 : 0;
    const olAvgExp = olExpHrs.length ? olExpHrs.reduce((a, b) => a + b, 0) / olExpHrs.length : null;
    const olAvgDel = olDelHrs.length ? olDelHrs.reduce((a, b) => a + b, 0) / olDelHrs.length : null;

    const olOtEl = $("ol-kpi-ontime");
    if (olOtEl) {
      if (olOtRate == null) {
        olOtEl.textContent = "—";
        olOtEl.className = "kpi-value";
      } else {
        olOtEl.textContent = `${olOtRate}%`;
        olOtEl.className = `kpi-value ${olOtRate >= 85 ? "text-green" : olOtRate >= 60 ? "text-amber" : "text-red"}`;
      }
    }
    if ($("ol-kpi-ontime-sub")) {
      const olLate = Math.max(0, olEvalDue - olOnTime);
      $("ol-kpi-ontime-sub").innerHTML = olEvalDue
        ? `Đúng hạn: ${olOnTime}/${olEvalDue} • <strong class="${olLate > 0 ? "text-red" : "text-green"}">Trễ hạn: ${olLate} đơn</strong>${mFilterPre ? ` (Tháng ${mFilterPre})` : ""}`
        : "Chưa có đơn đến hạn / đã giao";
    }

    const olCompEl = $("ol-kpi-completion");
    if (olCompEl) {
      olCompEl.textContent = olTotal ? `${olCompRate}%` : "—";
      olCompEl.className = `kpi-value ${!olTotal ? "" : olCompRate >= 80 ? "text-green" : olCompRate >= 50 ? "text-blue" : "text-amber"}`;
    }
    if ($("ol-kpi-completion-sub")) {
      $("ol-kpi-completion-sub").textContent = olTotal
        ? `Hoàn thành: ${olCompleted}/${olTotal} đơn • Đã xuất kho: ${olExported} (${olExpRate}%)`
        : "Chưa có đơn bán nào";
    }

    const olLtEl = $("ol-kpi-leadtime");
    if (olLtEl) {
      if (olAvgExp != null && olAvgDel != null) olLtEl.textContent = `${fmtLeadOl(olAvgExp)} / ${fmtLeadOl(olAvgDel)}`;
      else if (olAvgExp != null) olLtEl.textContent = fmtLeadOl(olAvgExp);
      else if (olAvgDel != null) olLtEl.textContent = fmtLeadOl(olAvgDel);
      else olLtEl.textContent = "—";
    }
    if ($("ol-kpi-leadtime-sub")) {
      const eTxt = olAvgExp != null ? `Tạo → Xuất: ${fmtLeadOl(olAvgExp)} (${olExpHrs.length} đơn)` : "Tạo → Xuất: —";
      const dTxt = olAvgDel != null ? `Tạo → Giao: ${fmtLeadOl(olAvgDel)} (${olDelHrs.length} đơn)` : "Tạo → Giao: —";
      $("ol-kpi-leadtime-sub").textContent = `${eTxt} • ${dTxt}`;
    }

    // 1. 5 Stage Summary Cards
    const grid = $("ol-stages-grid");
    if (grid) {
      grid.innerHTML = ORDER_STAGES.map((st, idx) => {
        const subset = orders.filter((o) => (o.delivery_stage || (o.status === "FULFILLED" ? "HANDED_TO_SHIPPER" : "PENDING_EXPORT")) === st.key);
        const qty = subset.reduce((a, o) => a + Number(o.total_qty || 0), 0);
        const isActive = state.olStageFilter === st.key;
        return `
          <button type="button" class="stage-stat-card" data-ol-card="${st.key}" style="${isActive ? "border-color:var(--primary);background:#eff6ff;box-shadow:0 0 0 2px rgba(37,99,235,0.14);" : ""}">
            <div class="muted small" style="margin-bottom:3px;">Giai đoạn ${idx + 1}</div>
            <div style="font-weight:700;font-size:13px;color:var(--text);margin-bottom:6px;">${esc(st.label)}</div>
            <div style="font-size:20px;font-weight:800;color:${subset.length > 0 ? "var(--primary)" : "var(--text-muted)"};">${fmtNum(subset.length)} <span style="font-size:12px;font-weight:500;">đơn</span></div>
            <div class="muted small" style="margin-top:2px;">Tổng SL: ${fmtNum(qty)}</div>
          </button>
        `;
      }).join("");

      grid.querySelectorAll("[data-ol-card]").forEach((b) => {
        b.addEventListener("click", () => {
          const k = b.dataset.olCard;
          state.olStageFilter = state.olStageFilter === k ? "ALL" : k;
          renderOrdersListView();
        });
      });
    }

    // 2. Sync filter chips
    document.querySelectorAll("#ol-stage-chips .chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.olstage === state.olStageFilter);
    });

    // 3. Filter & search
    const q = (state.olSearch || "").trim().toLowerCase();
    const mFilter = state.olMonthFilter || "";
    const itemFilter = state.olItemFilter || "";

    const bar = $("ol-active-filter-bar");
    if (bar) {
      if (itemFilter || mFilter) {
        const parts = [];
        if (itemFilter) {
          parts.push(`Đang lọc đơn bán cần sản phẩm: <strong>${esc(itemFilter)}</strong>${state.olItemFilterName ? ` — ${esc(state.olItemFilterName)}` : ""}`);
        }
        if (mFilter) {
          parts.push(`Tháng: <strong>${esc(mFilter)}</strong>`);
        }
        bar.style.display = "flex";
        bar.style.alignItems = "center";
        bar.style.justifyContent = "space-between";
        bar.style.gap = "10px";
        bar.style.padding = "8px 12px";
        bar.style.borderRadius = "8px";
        bar.style.background = "#eff6ff";
        bar.style.border = "1px solid #bfdbfe";
        bar.style.fontSize = "13px";
        bar.innerHTML = `
          <div>${parts.join(" • ")}</div>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-ol-clear-extra">Bỏ lọc</button>
        `;
        const clr = $("btn-ol-clear-extra");
        if (clr) {
          clr.addEventListener("click", () => {
            state.olItemFilter = "";
            state.olItemFilterName = "";
            state.olMonthFilter = "";
            state.olStageFilter = "ALL";
            renderOrdersListView();
          });
        }
      } else {
        bar.style.display = "none";
        bar.innerHTML = "";
      }
    }

    const filtered = orders.filter((o) => {
      const stageKey = o.delivery_stage || (o.status === "FULFILLED" ? "HANDED_TO_SHIPPER" : "PENDING_EXPORT");
      if (mFilter && !(o.order_date || "").startsWith(mFilter)) return false;
      if (itemFilter && !(o.items || []).some((it) => it.item_code === itemFilter)) return false;
      if (state.olStageFilter === "OVERDUE") {
        if (!o.is_overdue) return false;
      } else if (state.olStageFilter === "STUCK") {
        if (!(o.status === "PENDING" && o.short_items > 0)) return false;
      } else if (state.olStageFilter !== "ALL" && stageKey !== state.olStageFilter) {
        return false;
      }
      if (q) {
        const hay = `${o.order_code} ${o.customer} ${o.shipper_name || ""} ${o.tracking_code || ""} ${o.note || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (state.tab === "orders-list" && !($("modal-order-detail") && $("modal-order-detail").classList.contains("open"))) {
      syncUrlFromState({ replace: true });
    }
    const tbody = $("ol-tbody");
    if (!tbody) return;
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty-tx">Không có đơn hàng nào phù hợp bộ lọc.</td></tr>`;
      renderPager("ol-pagination", 1, 0, LIST_PAGE_SIZE, () => {});
      return;
    }

    const olTotalPages = Math.max(1, Math.ceil(filtered.length / LIST_PAGE_SIZE));
    if (state.olPage > olTotalPages) state.olPage = olTotalPages;
    const olSlice = filtered.slice((state.olPage - 1) * LIST_PAGE_SIZE, state.olPage * LIST_PAGE_SIZE);

    tbody.innerHTML = olSlice
      .map((o) => {
        const stageKey = o.delivery_stage || (o.status === "FULFILLED" ? "HANDED_TO_SHIPPER" : "PENDING_EXPORT");
        const idx = Math.max(0, ORDER_STAGES.findIndex((s) => s.key === stageKey));
        const stMeta = ORDER_STAGES[idx];
        const nextSt = idx < ORDER_STAGES.length - 1 ? ORDER_STAGES[idx + 1] : null;
        const hasOutItems = (o.items || []).some((it) => Number(it.stock || 0) <= 0);
        const isShortPending = o.status === "PENDING" && o.short_items > 0;
        const invBadge =
          o.status === "FULFILLED"
            ? `<span class="stock-badge badge-ok">Đã xuất kho</span>`
            : isShortPending && hasOutItems
            ? `<span class="stock-badge badge-negative">Hết hàng (${o.short_items} SP)</span>`
            : isShortPending
            ? `<span class="stock-badge badge-low">Chờ nhập (${o.short_items} SP thiếu)</span>`
            : `<span class="stock-badge badge-ok">Đủ hàng xuất</span>`;
        const shipInfo = [o.shipper_name, o.tracking_code].filter(Boolean).join(" • ") || "—";

        const stageFlowHtml = `
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <span class="stock-badge ${stMeta.badgeCls}">${esc(stMeta.label)}</span>
            ${
              nextSt
                ? `<span class="muted" style="font-weight:700;">→</span>
                   <button class="btn ${isShortPending ? "btn-secondary" : "btn-in"} btn-sm" data-ol-advance="${o.id}" data-ol-next="${nextSt.key}" style="padding:3px 9px;font-size:11.5px;" title="${isShortPending ? "Lưu ý: Đơn đang thiếu tồn kho" : `Chuyển sang ${esc(nextSt.label)}`}">${esc(nextSt.label)}</button>`
                : `<span class="muted small">✓ Xong</span>`
            }
          </div>
        `;

        return `
          <tr>
            <td>
              <div class="ol-title-link" data-ol-open="${o.id}" style="cursor:pointer;" title="Bấm để xem chi tiết đơn hàng">
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:2px;">
                  <span class="ri-code">${esc(o.order_code)}</span>
                  <strong class="ol-customer-name">${esc(o.customer)}</strong>
                </div>
                ${o.note ? `<div class="muted small">${esc(o.note)}</div>` : ""}
              </div>
            </td>
            <td style="white-space:nowrap;">
              <div class="small"><span class="muted">Tạo:</span> <strong>${fmtDate(o.order_date)}</strong></div>
              ${o.expected_export_date ? `<div class="small"><span class="muted">Dự kiến xuất:</span> ${fmtDate(o.expected_export_date)}</div>` : ""}
              ${o.due_date ? `<div class="small"><span class="muted">Dự kiến nhận:</span> <strong>${fmtDate(o.due_date)}</strong></div>` : ""}
              ${o.is_overdue ? `<div style="margin-top:2px;"><span class="stock-badge badge-negative">Trễ ${o.overdue_days} ngày</span></div>` : ""}
            </td>
            <td class="text-right" style="white-space:nowrap;"><strong>${fmtNum(o.total_qty)}</strong> <span class="muted small">(${o.item_count} SP)</span></td>
            <td>${stageFlowHtml}</td>
            <td style="white-space:nowrap;">${invBadge}</td>
            <td class="muted small">${esc(shipInfo)}</td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll("[data-ol-open]").forEach((b) => {
      b.addEventListener("click", () => {
        openOrderDetailModal(Number(b.dataset.olOpen));
      });
    });

    tbody.querySelectorAll("[data-ol-advance]").forEach((b) => {
      b.addEventListener("click", async () => {
        const id = Number(b.dataset.olAdvance);
        const nextKey = b.dataset.olNext;
        const ord = state.orders.find((x) => x.id === id);
        const meta = getOrderStageMeta(nextKey);
        if (!ord) return;
        const willDeduct = nextKey !== "PENDING_EXPORT" && ord.status === "PENDING";
        const msg = willDeduct
          ? `Chuyển đơn ${ord.order_code} sang "${meta.label}" và tự động trừ tồn kho?`
          : `Chuyển đơn ${ord.order_code} sang "${meta.label}"?`;
        if (!confirm(msg)) return;
        try {
          await api(`/api/orders/${id}/stage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ stage: nextKey }),
          });
          await Promise.all([loadStats(), loadDashboard(), loadOrdersListView()]);
          showToast(`Đơn ${ord.order_code} → ${meta.label}`);
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    renderPager("ol-pagination", state.olPage, filtered.length, LIST_PAGE_SIZE, (p) => {
      state.olPage = p;
      renderOrdersListView();
    });
  }

  if ($("ol-search")) {
    $("ol-search").addEventListener("input", (e) => {
      state.olSearch = e.target.value;
      state.olPage = 1;
      renderOrdersListView();
    });
  }
  document.querySelectorAll("#ol-stage-chips .chip").forEach((c) => {
    c.addEventListener("click", () => {
      state.olStageFilter = c.dataset.olstage;
      state.olMonthFilter = "";
      state.olPage = 1;
      renderOrdersListView();
    });
  });
  if ($("btn-ol-refresh")) $("btn-ol-refresh").addEventListener("click", loadOrdersListView);
  if ($("btn-ol-new")) {
    $("btn-ol-new").addEventListener("click", () => {
      openCreateOrderModal();
    });
  }
  if ($("btn-back-orders-list")) {
    $("btn-back-orders-list").addEventListener("click", () => switchTab("orders-list"));
  }

  function activateDashReportTab(target) {
    document.querySelectorAll("#dash-report-tabs .dash-rtab").forEach((b) =>
      b.classList.toggle("active", b.dataset.drtab === target)
    );
    document.querySelectorAll(".dash-rtab-panel").forEach((p) =>
      p.classList.toggle("active", p.id === `dash-sec-${target}`)
    );
    if (state.tab === "dashboard") syncUrlFromState({ replace: true });
  }

  // Order Detail Modal (Chi tiết đơn hàng, cảnh báo trễ hạn & 5 giai đoạn giao vận)
  async function openOrderDetailModal(orderId, opts = {}) {
    if (!opts.skipHistory && orderId) {
      const targetUrl = buildUrlForState("orders-list", orderId);
      if (window.location.pathname + window.location.search !== targetUrl) {
        window.history.pushState({ tab: state.tab, orderId }, "", targetUrl);
      }
    }
    $("od-title").textContent = "Đang tải chi tiết đơn hàng...";
    $("od-subtitle").textContent = "";
    $("od-body").innerHTML = `<div class="empty-tx">Đang tải...</div>`;
    openModal("modal-order-detail");
    try {
      const ord = await api(`/api/orders/${orderId}`);
      renderOrderDetailModal(ord);
    } catch (err) {
      $("od-body").innerHTML = `<div class="empty-tx text-red">${esc(err.message)}</div>`;
    }
  }

  function renderOrderDetailModal(order) {
    const curStage = order.delivery_stage || (order.status === "FULFILLED" ? "HANDED_TO_SHIPPER" : "PENDING_EXPORT");
    const curIdx = Math.max(0, ORDER_STAGES.findIndex((s) => s.key === curStage));
    const curMeta = ORDER_STAGES[curIdx];
    const nextStage = curIdx < ORDER_STAGES.length - 1 ? ORDER_STAGES[curIdx + 1] : null;

    $("od-title").textContent = `Chi tiết đơn hàng — ${order.order_code}`;
    $("od-subtitle").textContent = `${order.customer} • Tạo: ${fmtDate(order.order_date)} • Dự kiến xuất: ${fmtDate(order.expected_export_date)} • Dự kiến nhận: ${fmtDate(order.due_date)}`;

    const overdueBanner = order.is_overdue
      ? `<div style="background:#fef2f2;border:1px solid #fca5a5;color:#991b1b;border-radius:8px;padding:10px 12px;margin-bottom:12px;font-size:13px;">
           <strong>Cảnh báo đơn giao trễ hạn:</strong> Đã trễ <strong>${order.overdue_days} ngày</strong> so với ngày dự kiến nhận hàng (<strong>${fmtDate(order.due_date)}</strong>).
           ${order.short_items > 0 ? ` Nguyên nhân: đang thiếu <strong>${order.short_items} sản phẩm</strong> trong kho.` : ""}
         </div>`
      : "";

    const body = $("od-body");
    body.innerHTML = `
      ${overdueBanner}

      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span class="stock-badge ${curMeta.badgeCls}">${esc(curMeta.label)}</span>
          ${order.status === "FULFILLED" ? `<span class="stock-badge badge-ok">Đã xuất kho</span>` : order.short_items > 0 ? `<span class="stock-badge badge-negative">Thiếu ${order.short_items} SP</span>` : `<span class="stock-badge badge-ok">Đủ hàng xuất</span>`}
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-od-open-export">Mở Phiếu xuất kho (Lấy hàng)</button>
      </div>

      <div class="order-stepper">
        ${ORDER_STAGES.map((st, idx) => {
          const cls = idx < curIdx ? "done" : idx === curIdx ? "current" : "";
          const icon = idx < curIdx ? "✓" : String(idx + 1);
          return `
            <button type="button" class="stepper-node ${cls}" data-od-stage="${st.key}" title="Chuyển sang: ${esc(st.label)}">
              <span class="stepper-dot">${icon}</span>
              <span class="stepper-label">${esc(st.label)}</span>
            </button>
          `;
        }).join("")}
      </div>

      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:14px;padding:10px 12px;background:#f8fafc;border:1px solid var(--border);border-radius:8px;">
        <input type="text" id="od-shipper-input" class="text-input" value="${esc(order.shipper_name || "")}" placeholder="Đơn vị vận chuyển / Tên shipper..." style="flex:1;min-width:160px;padding:6px 10px;font-size:12.5px;" />
        <input type="text" id="od-tracking-input" class="text-input" value="${esc(order.tracking_code || "")}" placeholder="Mã vận đơn..." style="width:160px;padding:6px 10px;font-size:12.5px;" />
        ${
          nextStage
            ? `<button type="button" class="btn btn-primary btn-sm" id="btn-od-next-stage">Chuyển: ${esc(nextStage.label)}</button>`
            : `<span class="stock-badge badge-ok">Đơn đã hoàn thành</span>`
        }
      </div>

      <div style="font-weight:700;font-size:13px;margin-bottom:6px;">Sản phẩm trong đơn (${order.item_count} SP • Tổng SL: ${fmtNum(order.total_qty)})</div>
      <div class="table-wrap" style="margin-bottom:14px;">
        <table class="data-table">
          <thead>
            <tr>
              <th>Sản phẩm</th>
              <th>Vị trí Ô</th>
              <th class="text-right">SL đặt</th>
              <th class="text-right">Tồn kho</th>
              <th>Tình trạng</th>
            </tr>
          </thead>
          <tbody>
            ${(order.items || [])
              .map(
                (it) => `
                <tr>
                  <td>
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                      <span class="ri-code">${esc(it.item_code)}</span>
                      <strong>${esc(it.name)}</strong>
                    </div>
                  </td>
                  <td>${it.bin_location ? `<span class="bin-pill">${esc(it.bin_location)}</span>` : "—"}</td>
                  <td class="text-right"><strong>${fmtNum(it.quantity)}</strong> ${esc(it.unit)}</td>
                  <td class="text-right ${it.stock <= 0 ? "text-red" : ""}">${fmtNum(it.stock)} ${esc(it.unit)}</td>
                  <td>${it.is_short ? `<span class="stock-badge badge-negative">Thiếu ${fmtNum(it.missing_qty)}</span>` : `<span class="stock-badge badge-ok">Đủ</span>`}</td>
                </tr>
              `
              )
              .join("")}
          </tbody>
        </table>
      </div>

      ${
        order.stage_logs && order.stage_logs.length
          ? `<div style="padding:10px 12px;background:#f8fafc;border:1px solid var(--border);border-radius:8px;">
               <div style="font-weight:700;font-size:12px;margin-bottom:6px;">Lịch sử giai đoạn đơn hàng</div>
               ${order.stage_logs
                 .map((lg) => {
                   const sm = getOrderStageMeta(lg.stage);
                   return `<div class="small" style="display:flex;justify-content:space-between;gap:8px;padding:3px 0;border-top:1px dashed #e2e8f0;">
                     <span><strong>${esc(sm.label)}</strong>${lg.note ? ` — <span class="muted">${esc(lg.note)}</span>` : ""}</span>
                     <span class="muted" style="white-space:nowrap;">${esc((lg.created_at || "").slice(0, 16).replace("T", " "))}</span>
                   </div>`;
                 })
                 .join("")}
             </div>`
          : ""
      }
    `;

    $("btn-od-open-export").addEventListener("click", () => {
      closeModal("modal-order-detail");
      state.selectedOrderId = order.id;
      state.orderStageFilter = "ALL";
      switchTab("orders");
    });

    const moveStage = async (targetStage) => {
      const meta = getOrderStageMeta(targetStage);
      const shipper = $("od-shipper-input") ? $("od-shipper-input").value.trim() : "";
      const tracking = $("od-tracking-input") ? $("od-tracking-input").value.trim() : "";
      const willDeduct = targetStage !== "PENDING_EXPORT" && order.status === "PENDING";
      const msg = willDeduct
        ? `Chuyển đơn ${order.order_code} sang "${meta.label}" và tự động trừ tồn kho?`
        : `Cập nhật đơn ${order.order_code} sang "${meta.label}"?`;
      if (!confirm(msg)) return;
      try {
        const updated = await api(`/api/orders/${order.id}/stage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ stage: targetStage, shipper_name: shipper, tracking_code: tracking }),
        });
        await Promise.all([loadStats(), loadDashboard(), loadOrdersListView(), loadOrders(), loadBins()]);
        renderOrderDetailModal(updated);
        showToast(`Đơn ${updated.order_code} → ${meta.label}`);
      } catch (err) {
        showToast(err.message);
      }
    };

    const nextBtn = $("btn-od-next-stage");
    if (nextBtn && nextStage) {
      nextBtn.addEventListener("click", () => moveStage(nextStage.key));
    }
    body.querySelectorAll("[data-od-stage]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.dataset.odStage === curStage) return;
        moveStage(btn.dataset.odStage);
      });
    });
  }

  // --- Mobile Responsive Sidebar Drawer ---
  (function initMobileDrawer() {
    const sidebar = $("app-sidebar");
    const overlay = $("sidebar-overlay");
    const openBtn = $("btn-mobile-menu");
    const closeBtn = $("btn-close-sidebar");
    if (!sidebar || !overlay) return;
    const setOpen = (on) => {
      sidebar.classList.toggle("open", on);
      overlay.classList.toggle("open", on);
      document.body.style.overflow = on ? "hidden" : "";
    };
    if (openBtn) openBtn.addEventListener("click", () => setOpen(true));
    if (closeBtn) closeBtn.addEventListener("click", () => setOpen(false));
    overlay.addEventListener("click", () => setOpen(false));
    sidebar.querySelectorAll(".nav-tab, .nav-sub-item").forEach((el) => {
      el.addEventListener("click", () => {
        if (window.innerWidth <= 900) setOpen(false);
      });
    });
    window.addEventListener("resize", () => {
      if (window.innerWidth > 900) setOpen(false);
    });
  })();

  // --- URL Route Sync (Deep Links + Query Filters + Back/Forward) ---
  function applyRouteFromUrl() {
    const rawPath = (window.location.pathname || "/").replace(/\/+$/, "") || "/";
    const qs = new URLSearchParams(window.location.search);

    const modal = $("modal-order-detail");
    const orderMatch = rawPath.match(/^\/sales-orders\/(\d+)$/);

    // Apply sales-orders filters when on /sales-orders or /sales-orders/:id
    if (rawPath === "/sales-orders" || orderMatch) {
      state.olStageFilter = qs.get("stage") || "ALL";
      state.olMonthFilter = qs.get("month") || "";
      state.olItemFilter = qs.get("item") || "";
      state.olSearch = qs.get("q") || "";
      if ($("ol-search")) $("ol-search").value = state.olSearch;
      switchTab("orders-list", { skipHistory: true });
      if (orderMatch) {
        openOrderDetailModal(Number(orderMatch[1]), { skipHistory: true });
      } else if (modal && modal.classList.contains("open")) {
        modal.classList.remove("open");
      }
      return;
    }

    if (modal && modal.classList.contains("open")) {
      modal.classList.remove("open");
    }

    const expMatch = rawPath.match(/^\/export-slips\/(\d+)$/);
    if (rawPath === "/export-slips" || expMatch) {
      state.orderStageFilter = qs.get("status") || (expMatch ? "ALL" : "PENDING");
      if (expMatch) state.selectedOrderId = Number(expMatch[1]);
      switchTab("orders", { skipHistory: true });
      return;
    }

    const impMatch = rawPath.match(/^\/import-slips\/(\d+)$/);
    if (rawPath === "/import-slips" || impMatch) {
      if (impMatch) state.selectedReceiptId = Number(impMatch[1]);
      switchTab("receipts", { skipHistory: true });
      return;
    }

    const poMatch = rawPath.match(/^\/purchase-orders\/(\d+)$/);
    if (rawPath === "/purchase-orders" || poMatch) {
      state.poFilter = qs.get("status") || "ALL";
      document.querySelectorAll("#po-filter-chips .chip").forEach((c) =>
        c.classList.toggle("active", c.dataset.pofilter === state.poFilter)
      );
      if (poMatch) state.selectedPoId = Number(poMatch[1]);
      switchTab("po", { skipHistory: true });
      return;
    }

    const paMatch = rawPath.match(/^\/putaway\/(\d+)$/);
    if (rawPath === "/putaway" || paMatch) {
      state.paFilter = qs.get("status") || (paMatch ? "ALL" : "PENDING");
      if (paMatch) state.selectedPutawayId = Number(paMatch[1]);
      switchTab("putaway", { skipHistory: true });
      return;
    }

    const prodMatch = rawPath.match(/^\/products\/(.+)$/);
    if (rawPath === "/products" || prodMatch) {
      state.status = qs.get("status") || "all";
      state.warehouse = qs.get("warehouse") || "all";
      state.q = qs.get("q") || "";
      if ($("search-input")) $("search-input").value = state.q;
      if ($("warehouse-filter")) $("warehouse-filter").value = state.warehouse;
      document.querySelectorAll("#status-chips .chip").forEach((c) =>
        c.classList.toggle("active", c.dataset.status === state.status)
      );
      if (prodMatch) {
        const code = decodeURIComponent(prodMatch[1]);
        state.selectedCode = code;
        switchTab("search", { skipHistory: true });
        selectItem(code);
      } else {
        switchTab("search", { skipHistory: true });
      }
      return;
    }

    if (rawPath === "/warehouse-map") {
      const hasRackOrBin = Boolean(qs.get("rack") || qs.get("bin"));
      if (qs.get("rack")) state.selectedRackId = qs.get("rack").toUpperCase();
      if (qs.get("bin")) state.selectedBin = qs.get("bin").toUpperCase();
      switchTab("map", { skipHistory: true });
      if (hasRackOrBin) openMapDrawer();
      return;
    }

    if (rawPath === "/ledger") {
      state.ledgerType = qs.get("type") || "all";
      state.ledgerQ = qs.get("q") || "";
      if ($("ledger-search")) $("ledger-search").value = state.ledgerQ;
      document.querySelectorAll("#ledger-type-chips .chip").forEach((c) =>
        c.classList.toggle("active", c.dataset.type === state.ledgerType)
      );
      switchTab("ledger", { skipHistory: true });
      return;
    }

    if (rawPath === "/dashboard" || rawPath === "/") {
      state.repPeriod = qs.get("period") || "this_month";
      if (qs.get("month") && $("rep-month")) $("rep-month").value = qs.get("month");
      const viewParam = qs.get("view") === "compare" ? "compare" : "current";
      activateDashReportTab(viewParam);
      if (rawPath === "/") {
        window.history.replaceState({ tab: "dashboard" }, "", buildUrlForState("dashboard", null));
      }
      switchTab("dashboard", { skipHistory: true });
      return;
    }

    window.history.replaceState({ tab: "dashboard" }, "", "/dashboard");
    switchTab("dashboard", { skipHistory: true });
  }

  window.addEventListener("popstate", () => {
    applyRouteFromUrl();
  });

  // --- Init ---
  async function init() {
    await Promise.all([loadStats(), loadBins()]);
    applyRouteFromUrl();
  }
  init();
})();
