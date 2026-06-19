const state = {
  requests: [],
  vehicles: [],
  logs: [],
  maintenances: [],
  activeMaintenanceMap: {},
  overview: {},
  status: "",
  maintenanceStatus: "",
};

const statusText = {
  pending: "待审批",
  approved: "已审批",
  dispatched: "已派车",
  completed: "已完成",
  rejected: "已驳回",
};

const vehicleStatusText = {
  available: "可用",
  busy: "占用",
  maintenance: "维保中",
};

const actionText = {
  created: "提交",
  approved: "审批通过",
  rejected: "驳回",
  dispatched: "派车",
  completed: "归还",
  maintenance_start: "维保登记",
  maintenance_end: "维保完成",
};

const metricsConfig = [
  ["totalRequests", "申请总数"],
  ["pending", "待审批"],
  ["approved", "待派车"],
  ["dispatched", "已派车"],
  ["completed", "已完成"],
  ["availableCars", "可用车辆"],
  ["maintenanceCars", "维保车辆"],
];

const requestForm = document.querySelector("#requestForm");
const maintenanceForm = document.querySelector("#maintenanceForm");
const requestList = document.querySelector("#requestList");
const vehicleList = document.querySelector("#vehicleList");
const maintenanceList = document.querySelector("#maintenanceList");
const auditList = document.querySelector("#auditList");
const metrics = document.querySelector("#metrics");
const statusFilter = document.querySelector("#statusFilter");
const maintenanceFilter = document.querySelector("#maintenanceFilter");
const maintenanceVehicleSelect = document.querySelector("#maintenanceVehicleSelect");
const toast = document.querySelector("#toast");

initDefaults();
bindEvents();
loadAll();

function initDefaults() {
  const start = new Date(Date.now() + 24 * 60 * 60 * 1000);
  start.setMinutes(0, 0, 0);
  const end = new Date(start.getTime() + 4 * 60 * 60 * 1000);
  requestForm.elements.startAt.value = toInputTime(start);
  requestForm.elements.endAt.value = toInputTime(end);

  const mStart = new Date();
  mStart.setMinutes(0, 0, 0);
  const mEnd = new Date(mStart.getTime() + 24 * 60 * 60 * 1000);
  maintenanceForm.elements.startAt.value = toInputTime(mStart);
  maintenanceForm.elements.expectedEndAt.value = toInputTime(mEnd);
}

function bindEvents() {
  document.querySelector("#refreshBtn").addEventListener("click", loadAll);
  statusFilter.addEventListener("change", () => {
    state.status = statusFilter.value;
    loadRequests();
  });
  maintenanceFilter.addEventListener("change", () => {
    state.maintenanceStatus = maintenanceFilter.value;
    renderMaintenances();
  });
  requestForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = Object.fromEntries(new FormData(requestForm).entries());
    await api("/api/requests", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    showToast("申请已提交");
    requestForm.reset();
    initDefaults();
    await loadAll();
  });
  maintenanceForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const formData = new FormData(maintenanceForm);
    const payload = {
      vehicleId: formData.get("vehicleId"),
      reason: formData.get("reason"),
      startAt: formData.get("startAt"),
      expectedEndAt: formData.get("expectedEndAt"),
      note: formData.get("note") || "",
      actor: "调度员",
    };
    await api("/api/maintenances", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    showToast("维保登记成功");
    maintenanceForm.reset();
    initDefaults();
    await loadAll();
  });
}

async function loadAll() {
  await Promise.all([loadOverview(), loadRequests(), loadVehicles(), loadMaintenances()]);
}

async function loadOverview() {
  state.overview = await api("/api/overview");
  renderMetrics();
}

async function loadRequests() {
  const suffix = state.status ? `?status=${encodeURIComponent(state.status)}` : "";
  const data = await api(`/api/requests${suffix}`);
  state.requests = data.requests;
  state.logs = data.logs;
  renderRequests();
  renderAudit();
}

async function loadVehicles() {
  const data = await api("/api/vehicles");
  state.vehicles = data.vehicles;
  state.activeMaintenanceMap = data.maintenances || {};
  renderVehicles();
  renderMaintenanceVehicleOptions();
  renderRequests();
}

async function loadMaintenances() {
  const suffix = state.maintenanceStatus ? `?status=${encodeURIComponent(state.maintenanceStatus)}` : "";
  const data = await api(`/api/maintenances${suffix}`);
  state.maintenances = data.maintenances;
  renderMaintenances();
}

function renderMetrics() {
  metrics.innerHTML = metricsConfig
    .map(([key, label]) => {
      const value = state.overview[key] ?? 0;
      const extra = key === "maintenanceCars" ? ' class="metric-maintenance"' : "";
      return `<article class="metric"${extra}><span>${label}</span><strong>${value}</strong></article>`;
    })
    .join("");
}

function renderRequests() {
  if (!state.requests.length) {
    requestList.innerHTML = `<div class="empty">当前没有申请</div>`;
    return;
  }

  requestList.innerHTML = state.requests
    .map((request) => {
      const vehicle = state.vehicles.find((item) => item.id === request.vehicleId);
      return `
        <article class="request-card">
          <div class="request-head">
            <div class="request-title">
              <strong>${escapeHTML(request.destination)}</strong>
              <span>${escapeHTML(request.requester)} · ${escapeHTML(request.department)} · ${escapeHTML(request.phone)}</span>
            </div>
            <span class="status ${request.status}">${statusText[request.status]}</span>
          </div>
          <div class="request-meta">
            <span class="meta">车型：${escapeHTML(request.vehicleType)}</span>
            <span class="meta">事由：${escapeHTML(request.purpose)}</span>
            <span class="meta">开始：${formatTime(request.startAt)}</span>
            <span class="meta">结束：${formatTime(request.endAt)}</span>
            <span class="meta">车辆：${vehicle ? `${escapeHTML(vehicle.plateNo)} ${escapeHTML(vehicle.driver)}` : "未派车"}</span>
            <span class="meta">编号：${escapeHTML(request.id)}</span>
            ${request.rejectReason ? `<span class="meta">驳回原因：${escapeHTML(request.rejectReason)}</span>` : ""}
          </div>
          <div class="request-actions">
            ${request.status === "pending" ? actionButton(request.id, "approve", "通过", "approve") : ""}
            ${request.status === "pending" || request.status === "approved" ? actionButton(request.id, "reject", "驳回", "reject") : ""}
            ${request.status === "approved" ? dispatchControl(request) : ""}
            ${request.status === "dispatched" ? actionButton(request.id, "return", "归还", "complete") : ""}
          </div>
        </article>
      `;
    })
    .join("");

  requestList.querySelectorAll("[data-action]").forEach((button) => {
    button.addEventListener("click", () => runAction(button.dataset.requestId, button.dataset.action));
  });
}

function actionButton(id, action, label, className) {
  return `<button class="action-btn ${className}" data-request-id="${id}" data-action="${action}">${label}</button>`;
}

function dispatchControl(request) {
  const options = state.vehicles
    .filter((vehicle) => vehicle.status === "available" && vehicle.type === request.vehicleType)
    .map((vehicle) => `<option value="${vehicle.id}">${escapeHTML(vehicle.plateNo)} · ${escapeHTML(vehicle.name)} · ${escapeHTML(vehicle.driver)}</option>`)
    .join("");
  if (!options) {
    return `<button class="action-btn" disabled>无可用${escapeHTML(request.vehicleType)}</button>`;
  }
  return `
    <select data-dispatch-for="${request.id}" aria-label="选择派车车辆">${options}</select>
    ${actionButton(request.id, "dispatch", "派车", "dispatch")}
  `;
}

async function runAction(requestId, action) {
  const payload = { actor: actorForAction(action), note: noteForAction(action) };
  if (action === "reject") {
    const reason = window.prompt("填写驳回原因", "时间或车辆资源暂不满足");
    if (!reason) return;
    payload.note = reason;
  }
  if (action === "dispatch") {
    const select = document.querySelector(`[data-dispatch-for="${requestId}"]`);
    payload.vehicleId = select?.value || "";
    payload.note = "按车型和时间完成派车";
  }

  await api(`/api/requests/${requestId}/${action}`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  showToast(actionDoneText(action));
  await loadAll();
}

function renderVehicles() {
  if (!state.vehicles.length) {
    vehicleList.innerHTML = `<div class="empty">暂无车辆</div>`;
    return;
  }

  vehicleList.innerHTML = state.vehicles
    .map((vehicle) => {
      const mt = state.activeMaintenanceMap[vehicle.id];
      const statusClass = vehicle.status;
      const statusLabel = vehicleStatusText[vehicle.status] || vehicle.status;
      return `
        <article class="vehicle-card">
          <div class="vehicle-row">
            <strong>${escapeHTML(vehicle.plateNo)}</strong>
            <span class="vehicle-state ${statusClass}">${statusLabel}</span>
          </div>
          <span>${escapeHTML(vehicle.name)} · ${escapeHTML(vehicle.type)} · ${vehicle.seats}座</span>
          <span>司机：${escapeHTML(vehicle.driver)} · 里程：${vehicle.mileage.toLocaleString()} km</span>
          ${mt ? `<span class="maintenance-info">⚠ 维保单由：${escapeHTML(mt.reason)}<br/>预计恢复：${formatTime(mt.expectedEndAt)}</span>` : ""}
        </article>
      `;
    })
    .join("");
}

function renderMaintenanceVehicleOptions() {
  const available = state.vehicles.filter((v) => v.status === "available");
  if (!available.length) {
    maintenanceVehicleSelect.innerHTML = `<option value="">暂无可维保车辆</option>`;
    return;
  }
  maintenanceVehicleSelect.innerHTML =
    `<option value="">请选择可用车辆</option>` +
    available
      .map((v) => `<option value="${v.id}">${escapeHTML(v.plateNo)} · ${escapeHTML(v.name)} · ${escapeHTML(v.driver)}</option>`)
      .join("");
}

function renderMaintenances() {
  let list = state.maintenances;
  if (state.maintenanceStatus) {
    list = list.filter((m) => m.status === state.maintenanceStatus);
  }
  if (!list.length) {
    maintenanceList.innerHTML = `<div class="empty">暂无维保记录</div>`;
    return;
  }

  maintenanceList.innerHTML = list
    .map((m) => {
      const vehicle = state.vehicles.find((v) => v.id === m.vehicleId);
      const plateNo = vehicle ? vehicle.plateNo : m.vehicleId;
      const isActive = m.status === "active";
      return `
        <article class="maintenance-card">
          <div class="maintenance-head">
            <strong>${escapeHTML(plateNo)}</strong>
            <span class="maintenance-state ${m.status}">${isActive ? "进行中" : "已完成"}</span>
          </div>
          <span class="meta">事由：${escapeHTML(m.reason)}</span>
          <span class="meta">登记人：${escapeHTML(m.actor)}</span>
          <span class="meta">开始：${formatTime(m.startAt)}</span>
          <span class="meta">预计恢复：${formatTime(m.expectedEndAt)}</span>
          ${m.actualEndAt ? `<span class="meta">实际完成：${formatDateTime(m.actualEndAt)}</span>` : ""}
          ${m.note ? `<span class="meta">备注：${escapeHTML(m.note)}</span>` : ""}
          <div class="maintenance-actions">
            ${isActive ? `<button class="action-btn complete" data-maintenance-id="${m.id}" data-action="complete">完成维保</button>` : ""}
          </div>
        </article>
      `;
    })
    .join("");

  maintenanceList.querySelectorAll("[data-action]").forEach((button) => {
    button.addEventListener("click", () => runMaintenanceAction(button.dataset.maintenanceId, button.dataset.action));
  });
}

async function runMaintenanceAction(maintenanceId, action) {
  if (action === "complete") {
    const ok = window.confirm("确认该车辆维保已完成，将恢复为可用状态？");
    if (!ok) return;
  }
  const payload = { actor: "调度员", note: "维保完成，车辆恢复可用" };
  await api(`/api/maintenances/${maintenanceId}/${action}`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  showToast("维保已完成");
  await loadAll();
}

function renderAudit() {
  const logs = [...state.logs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 24);
  if (!logs.length) {
    auditList.innerHTML = `<div class="empty">暂无记录</div>`;
    return;
  }

  auditList.innerHTML = logs
    .map((log) => {
      const targetText = log.requestId && log.requestId.startsWith("vehicle:")
        ? `车辆 ${log.requestId.replace("vehicle:", "")}`
        : log.requestId;
      return `
        <article class="audit-item">
          <strong>${actionText[log.action] || log.action} · ${escapeHTML(log.actor)}</strong>
          <span>${escapeHTML(targetText)} · ${formatDateTime(log.createdAt)}</span>
          <span>${escapeHTML(log.note)}</span>
        </article>
      `;
    })
    .join("");
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    showToast(data.error || "请求失败");
    throw new Error(data.error || "request failed");
  }
  return data;
}

function actorForAction(action) {
  return {
    approve: "车队主管",
    reject: "审批人",
    dispatch: "调度员",
    return: "调度员",
  }[action] || "系统";
}

function noteForAction(action) {
  return {
    approve: "确认申请信息后通过",
    reject: "申请不符合当前调度安排",
    dispatch: "完成车辆调度",
    return: "车辆已归还并释放",
  }[action] || "";
}

function actionDoneText(action) {
  return {
    approve: "已审批通过",
    reject: "已驳回",
    dispatch: "已派车",
    return: "已归还",
  }[action] || "操作完成";
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => toast.classList.remove("show"), 2200);
}

function toInputTime(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatTime(value) {
  return value.replace("T", " ");
}

function formatDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", { hour12: false });
}

function escapeHTML(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
