const STORAGE_KEY = "care_shift_app_v1";
const TOKEN_KEY = "care_shift_auth_token";
const APP_TIME_ZONE = "Asia/Shanghai";

const seedState = {
  users: [
    { id: "admin", account: "admin", name: "管理员", pin: "0000", role: "admin", active: true },
    { id: "u1", account: "nurse01", name: "护理员一", pin: "1111", role: "caregiver", active: true },
    { id: "u2", account: "nurse02", name: "护理员二", pin: "2222", role: "caregiver", active: true },
    { id: "u3", account: "nurse03", name: "护理员三", pin: "3333", role: "caregiver", active: true },
    { id: "u4", account: "nurse04", name: "护理员四", pin: "4444", role: "caregiver", active: true }
  ],
  shifts: [],
  swaps: [],
  repayments: [],
  sessionUserId: null,
  clockUserId: "u1",
  calendarMonth: todayISO().slice(0, 7),
  selectedCalendarDate: todayISO(),
  activeTab: "clock"
};

let authToken = localStorage.getItem(TOKEN_KEY) || "";
let state = loadState();
let timer = null;

function loadState() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return structuredClone(seedState);
  try {
    return normalizeState({ ...structuredClone(seedState), ...JSON.parse(raw) });
  } catch {
    return structuredClone(seedState);
  }
}

function normalizeState(loadedState) {
  const seedUsersById = Object.fromEntries(seedState.users.map((user) => [user.id, user]));
  return {
    ...loadedState,
    users: loadedState.users.map((user) => ({ ...seedUsersById[user.id], ...user }))
  };
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

async function apiRequest(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      ...(options.headers || {})
    }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "请求失败");
  return payload;
}

function applyServerState(serverState, sessionUserId = state.sessionUserId) {
  state = normalizeState({
    ...structuredClone(seedState),
    ...serverState,
    sessionUserId,
    activeTab: state.activeTab,
    clockUserId: state.clockUserId,
    calendarMonth: state.calendarMonth,
    selectedCalendarDate: state.selectedCalendarDate
  });
  saveState();
}

async function refreshFromServer() {
  if (!authToken) return false;
  try {
    const payload = await apiRequest("/api/state");
    applyServerState(payload.state, payload.userId);
    return true;
  } catch {
    authToken = "";
    localStorage.removeItem(TOKEN_KEY);
    state.sessionUserId = null;
    saveState();
    return false;
  }
}

function $(selector, root = document) {
  return root.querySelector(selector);
}

function todayISO() {
  return chinaDateKey(new Date().toISOString());
}

function nowLocalValue() {
  return chinaDateTimeInputValue(new Date());
}

function plusHoursLocalValue(hours) {
  const d = new Date(Date.now() + hours * 36e5);
  return chinaDateTimeInputValue(d);
}

function formatDateTime(value) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: APP_TIME_ZONE,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}

function formatDate(value) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: APP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date(`${value}T00:00:00+08:00`));
}

function chinaDateParts(value) {
  const date = value instanceof Date ? value : new Date(value);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);
  return Object.fromEntries(parts.map((part) => [part.type, part.value]));
}

function chinaDateKey(value) {
  const parts = chinaDateParts(value);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function chinaMonthKey(value) {
  return chinaDateKey(value).slice(0, 7);
}

function chinaDateTimeInputValue(date) {
  const parts = chinaDateParts(date);
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

function parseChinaDateTimeInput(value) {
  return new Date(`${value}:00+08:00`).toISOString();
}

function hoursBetween(start, end) {
  if (!start || !end) return 0;
  return Math.max(0, (new Date(end) - new Date(start)) / 36e5);
}

function formatHours(hours) {
  return `${hours.toFixed(1)}小时`;
}

function userName(id) {
  return state.users.find((user) => user.id === id)?.name || "未知人员";
}

function currentUser() {
  return state.users.find((user) => user.id === state.sessionUserId) || null;
}

function caregivers() {
  return state.users.filter((user) => user.role === "caregiver" && user.active);
}

function canSeeRecord(recordUserId) {
  const user = currentUser();
  return user?.role === "admin" || user?.id === recordUserId;
}

function toast(message) {
  const existing = $(".toast");
  if (existing) existing.remove();
  const node = document.createElement("div");
  node.className = "toast";
  node.textContent = message;
  document.body.append(node);
  window.setTimeout(() => node.remove(), 2400);
}

function render() {
  const app = $("#app");
  const user = currentUser();
  if (!user) {
    app.className = "login-layout";
    app.innerHTML = loginTemplate();
    bindLogin();
    return;
  }

  app.className = "app-shell";
  app.innerHTML = appTemplate(user);
  bindApp();
  tickClock();
}

function loginTemplate() {
  return `
    <section class="login-panel stack">
      <div class="brand-row">
        <div class="brand-mark">护</div>
        <div>
          <h1>护班打卡</h1>
          <p class="muted">登录后记录上班、下班、替班和还班</p>
        </div>
      </div>
      <form id="loginForm" class="form-grid">
        <label>
          登录账号
          <input name="account" autocomplete="username" placeholder="例如 nurse01" required />
        </label>
        <label>
          PIN 码
          <input name="pin" inputmode="numeric" maxlength="6" autocomplete="current-password" placeholder="请输入 4 位 PIN" required />
        </label>
        <button class="btn primary" type="submit">登录</button>
      </form>
      <p class="small muted">演示账号：admin、nurse01、nurse02、nurse03、nurse04。PIN 分别是 0000、1111、2222、3333、4444。所有日期按北京时间记录。</p>
    </section>
  `;
}

function appTemplate(user) {
  const tabs = [
    ["clock", "打卡"],
    ["swap", "替班"],
    ["repay", "还班"],
    ["records", "记录"],
    ["stats", "统计"],
    ["calendar", "日历"]
  ];

  return `
    <header class="header-band">
      <div class="topbar">
        <div class="brand-row">
          <div class="brand-mark">护</div>
          <div>
            <h1>护班打卡</h1>
            <p class="muted">${user.role === "admin" ? "管理员视图" : "个人打卡视图"}</p>
          </div>
        </div>
        <div class="inline-row">
          <span class="user-chip">${user.name}</span>
          <button class="btn ghost" data-action="logout" type="button">退出</button>
        </div>
      </div>
      <nav class="tabs" aria-label="主导航">
        ${tabs
          .map(
            ([id, label]) =>
              `<button class="tab ${state.activeTab === id ? "active" : ""}" data-tab="${id}" type="button">${label}</button>`
          )
          .join("")}
      </nav>
    </header>
    <section>${tabTemplate(state.activeTab, user)}</section>
  `;
}

function tabTemplate(tab, user) {
  if (tab === "clock") return clockTemplate(user);
  if (tab === "calendar") return calendarTemplate(user);
  if (tab === "swap") return swapTemplate(user);
  if (tab === "repay") return repayTemplate(user);
  if (tab === "records") return recordsTemplate(user);
  return statsTemplate(user);
}

function visibleShifts(user) {
  return state.shifts.filter((shift) => canSeeRecord(shift.userId));
}

function activeShiftFor(userId) {
  return state.shifts.find((shift) => shift.userId === userId && !shift.end);
}

function clockTemplate(user) {
  const targetUsers = user.role === "admin" ? caregivers() : [user];
  const savedId = state.clockUserId || targetUsers[0]?.id;
  const selectedId =
    user.role === "admin" && targetUsers.some((person) => person.id === savedId)
      ? savedId
      : user.id;
  const active = activeShiftFor(selectedId);
  const recent = visibleShifts(user)
    .slice()
    .sort((a, b) => new Date(b.start) - new Date(a.start))
    .slice(0, 5);

  return `
    <div class="content-grid">
      <section class="status-card">
        <div class="section-head">
          <div>
            <p class="muted">北京时间</p>
            <div id="liveClock" class="big-time">--:--</div>
          </div>
          <span class="badge ${active ? "green" : "amber"}">${active ? "工作中" : "未上班"}</span>
        </div>
        <form id="clockForm" class="form-grid">
          ${
            user.role === "admin"
              ? `<label>代为选择人员<select name="userId">${caregiverOptions(selectedId)}</select></label>`
              : `<input type="hidden" name="userId" value="${user.id}" />`
          }
          <div class="clock-actions">
            <button class="btn primary" data-action="clock-in" type="submit" ${active ? "disabled" : ""}>上班打卡</button>
            <button class="btn blue" data-action="clock-out" type="submit" ${active ? "" : "disabled"}>下班打卡</button>
          </div>
        </form>
        <p class="muted small">${active ? `本次上班时间：${formatDateTime(active.start)}` : "点击上班打卡后，系统会开始记录本次班次。"}</p>
      </section>
      <section class="panel stack">
        <div class="section-head">
          <div>
            <h2>最近打卡</h2>
            <p class="muted small">显示你有权限查看的记录</p>
          </div>
        </div>
        ${recordList(recent, "shift")}
      </section>
    </div>
  `;
}

function caregiverOptions(selectedId = "") {
  return caregivers()
    .map((user) => `<option value="${user.id}" ${user.id === selectedId ? "selected" : ""}>${user.name}</option>`)
    .join("");
}

function firstOtherCaregiver(userId) {
  return caregivers().find((user) => user.id !== userId)?.id || caregivers()[0]?.id || "";
}

function calendarTemplate(user) {
  const month = state.calendarMonth || todayISO().slice(0, 7);
  const selectedDate = state.selectedCalendarDate || todayISO();
  const dayShifts = visibleShifts(user)
    .filter((shift) => chinaDateKey(shift.start) === selectedDate)
    .slice()
    .sort((a, b) => new Date(a.start) - new Date(b.start));

  return `
    <div class="content-grid calendar-layout">
      <section class="panel stack">
        <div class="section-head">
          <div>
            <h2>值班日历</h2>
            <p class="muted small">点开某一天，查看当天谁在几点值班</p>
          </div>
          <label class="month-picker">
            月份
            <input id="calendarMonth" type="month" value="${month}" />
          </label>
        </div>
        ${calendarGrid(month, selectedDate, user)}
      </section>
      <section class="panel stack">
        <div class="section-head">
          <div>
            <h2>${formatDate(selectedDate)}</h2>
            <p class="muted small">当天值班明细</p>
          </div>
          <span class="badge blue">${dayShifts.length} 条</span>
        </div>
        ${recordList(dayShifts, "shift")}
      </section>
    </div>
  `;
}

function calendarGrid(month, selectedDate, user) {
  const [year, monthNumber] = month.split("-").map(Number);
  const firstDay = new Date(year, monthNumber - 1, 1);
  const daysInMonth = new Date(year, monthNumber, 0).getDate();
  const leadingBlankDays = firstDay.getDay();
  const shifts = visibleShifts(user);
  const dayNames = ["日", "一", "二", "三", "四", "五", "六"];
  const cells = [];

  for (let index = 0; index < leadingBlankDays; index += 1) {
    cells.push(`<div class="calendar-cell blank" aria-hidden="true"></div>`);
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = `${month}-${String(day).padStart(2, "0")}`;
    const dayRecords = shifts.filter((shift) => chinaDateKey(shift.start) === date);
    const people = [...new Set(dayRecords.map((shift) => userName(shift.userId)))].slice(0, 2);
    cells.push(`
      <button class="calendar-cell ${date === selectedDate ? "selected" : ""} ${date === todayISO() ? "today" : ""}" data-calendar-date="${date}" type="button">
        <span class="calendar-day">${day}</span>
        ${
          dayRecords.length
            ? `<span class="calendar-count">${dayRecords.length}班</span><span class="calendar-people">${people.join("、")}${dayRecords.length > 2 ? "等" : ""}</span>`
            : `<span class="calendar-empty">无值班</span>`
        }
      </button>
    `);
  }

  return `
    <div class="calendar-weekdays">${dayNames.map((day) => `<span>${day}</span>`).join("")}</div>
    <div class="calendar-grid">${cells.join("")}</div>
  `;
}

function swapTemplate(user) {
  const originalId = user.role === "caregiver" ? user.id : caregivers()[0]?.id || "";
  const coverId = firstOtherCaregiver(originalId);
  const swaps = state.swaps
    .filter((swap) => user.role === "admin" || swap.originalUserId === user.id || swap.coverUserId === user.id)
    .slice()
    .sort((a, b) => new Date(b.start) - new Date(a.start));

  return `
    <div class="content-grid">
      <section class="panel stack">
        <div>
          <h2>登记替班</h2>
          <p class="muted small">记录原班人员、实际替班人员和是否需要还班</p>
        </div>
        <form id="swapForm" class="form-grid">
          <div class="two-col">
            <label>原班人员<select name="originalUserId" required>${caregiverOptions(originalId)}</select></label>
            <label>替班人员<select name="coverUserId" required>${caregiverOptions(coverId)}</select></label>
          </div>
          <div class="two-col">
            <label>开始时间<input type="datetime-local" name="start" value="${nowLocalValue()}" required /></label>
            <label>结束时间<input type="datetime-local" name="end" value="${plusHoursLocalValue(8)}" required /></label>
          </div>
          <label class="inline-row"><span>需要还班</span><input type="checkbox" name="needsRepay" checked /></label>
          <label>备注<textarea name="note" placeholder="例如：临时有事、医院检查、家属安排等"></textarea></label>
          <button class="btn primary" type="submit">保存替班</button>
        </form>
      </section>
      <section class="panel stack">
        <h2>替班记录</h2>
        ${recordList(swaps, "swap")}
      </section>
    </div>
  `;
}

function repayTemplate(user) {
  const debtorId = user.role === "caregiver" ? user.id : caregivers()[0]?.id || "";
  const creditorId = firstOtherCaregiver(debtorId);
  const repayments = state.repayments
    .filter((item) => user.role === "admin" || item.debtorUserId === user.id || item.creditorUserId === user.id)
    .slice()
    .sort((a, b) => new Date(b.date) - new Date(a.date));

  return `
    <div class="content-grid">
      <section class="panel stack">
        <div>
          <h2>登记还班</h2>
          <p class="muted small">记录谁欠谁、还了多少小时、是否完成</p>
        </div>
        <form id="repayForm" class="form-grid">
          <div class="two-col">
            <label>还班人员<select name="debtorUserId" required>${caregiverOptions(debtorId)}</select></label>
            <label>被还人员<select name="creditorUserId" required>${caregiverOptions(creditorId)}</select></label>
          </div>
          <div class="two-col">
            <label>还班日期<input type="date" name="date" value="${todayISO()}" required /></label>
            <label>还班小时<input type="number" name="hours" min="0.5" step="0.5" value="8" required /></label>
          </div>
          <label class="inline-row"><span>已完成</span><input type="checkbox" name="completed" checked /></label>
          <label>备注<textarea name="note" placeholder="例如：对应 5 月 8 日替班"></textarea></label>
          <button class="btn primary" type="submit">保存还班</button>
        </form>
      </section>
      <section class="panel stack">
        <h2>还班记录</h2>
        ${recordList(repayments, "repay")}
      </section>
    </div>
  `;
}

function recordsTemplate(user) {
  const peopleFilter = user.role === "admin" ? `<label>人员<select id="personFilter"><option value="">全部</option>${caregiverOptions()}</select></label>` : "";
  const shifts = visibleShifts(user).slice().sort((a, b) => new Date(b.start) - new Date(a.start));

  return `
    <section class="panel stack">
      <div class="section-head">
        <div>
          <h2>工作记录</h2>
          <p class="muted small">筛选、查看和导出打卡记录</p>
        </div>
        <button class="btn blue" data-action="export-csv" type="button">导出 CSV</button>
      </div>
      <div class="two-col">
        ${peopleFilter}
        <label>日期<input id="dateFilter" type="date" /></label>
      </div>
      <div id="recordsTable">${shiftTable(shifts)}</div>
    </section>
  `;
}

function statsTemplate(user) {
  const month = chinaMonthKey(new Date().toISOString());
  const scopedUsers = user.role === "admin" ? caregivers() : [user];
  const rows = scopedUsers.map((person) => {
    const shifts = state.shifts.filter((shift) => shift.userId === person.id && chinaMonthKey(shift.start) === month);
    const hours = shifts.reduce((sum, shift) => sum + hoursBetween(shift.start, shift.end || new Date().toISOString()), 0);
    const swaps = state.swaps.filter((swap) => swap.coverUserId === person.id && chinaMonthKey(swap.start) === month).length;
    const owed = state.swaps
      .filter((swap) => swap.originalUserId === person.id && swap.needsRepay && !swap.repaid)
      .reduce((sum, swap) => sum + hoursBetween(swap.start, swap.end), 0);
    return { person, shifts: shifts.length, hours, swaps, owed };
  });

  const totalHours = rows.reduce((sum, row) => sum + row.hours, 0);
  const openOwed = rows.reduce((sum, row) => sum + row.owed, 0);

  return `
    <section class="panel stack">
      <div>
        <h2>本月统计</h2>
        <p class="muted small">${month} 的工时、替班和未还班情况</p>
      </div>
      <div class="metric-grid">
        <div class="metric"><p class="muted small">总工时</p><div class="metric-value">${formatHours(totalHours)}</div></div>
        <div class="metric"><p class="muted small">人员数</p><div class="metric-value">${rows.length}</div></div>
        <div class="metric"><p class="muted small">未还班</p><div class="metric-value">${formatHours(openOwed)}</div></div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>人员</th><th>班次数</th><th>本月工时</th><th>替班次数</th><th>未还班时长</th></tr></thead>
          <tbody>
            ${rows
              .map(
                (row) =>
                  `<tr><td>${row.person.name}</td><td>${row.shifts}</td><td>${formatHours(row.hours)}</td><td>${row.swaps}</td><td>${formatHours(row.owed)}</td></tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function recordList(items, type) {
  if (!items.length) return `<div class="empty">还没有记录</div>`;
  return `<div class="list">${items.map((item) => recordCard(item, type)).join("")}</div>`;
}

function recordCard(item, type) {
  if (type === "shift") {
    const open = !item.end;
    return `
      <article class="list-row">
        <div>
          <strong>${userName(item.userId)}</strong>
          <p class="muted small">${formatDateTime(item.start)} - ${item.end ? formatDateTime(item.end) : "进行中"}</p>
        </div>
        <span class="badge ${open ? "green" : "blue"}">${open ? "工作中" : formatHours(hoursBetween(item.start, item.end))}</span>
      </article>
    `;
  }
  if (type === "swap") {
    return `
      <article class="list-row">
        <div>
          <strong>${userName(item.coverUserId)} 替 ${userName(item.originalUserId)}</strong>
          <p class="muted small">${formatDateTime(item.start)} - ${formatDateTime(item.end)}</p>
          ${item.note ? `<p class="small">${escapeHtml(item.note)}</p>` : ""}
        </div>
        <span class="badge ${item.needsRepay ? "amber" : "green"}">${item.needsRepay ? "需还班" : "不需还"}</span>
      </article>
    `;
  }
  return `
    <article class="list-row">
      <div>
        <strong>${userName(item.debtorUserId)} 还给 ${userName(item.creditorUserId)}</strong>
        <p class="muted small">${formatDate(item.date)} · ${formatHours(Number(item.hours))}</p>
        ${item.note ? `<p class="small">${escapeHtml(item.note)}</p>` : ""}
      </div>
      <span class="badge ${item.completed ? "green" : "amber"}">${item.completed ? "已完成" : "未完成"}</span>
    </article>
  `;
}

function shiftTable(shifts) {
  if (!shifts.length) return `<div class="empty">没有符合条件的打卡记录</div>`;
  return `
    <div class="table-wrap">
      <table>
        <thead><tr><th>人员</th><th>日期</th><th>上班</th><th>下班</th><th>工时</th><th>状态</th></tr></thead>
        <tbody>
          ${shifts
            .map(
              (shift) => `
                <tr data-user-id="${shift.userId}" data-date="${chinaDateKey(shift.start)}">
                  <td>${userName(shift.userId)}</td>
                  <td>${formatDate(chinaDateKey(shift.start))}</td>
                  <td>${formatDateTime(shift.start)}</td>
                  <td>${shift.end ? formatDateTime(shift.end) : "-"}</td>
                  <td>${shift.end ? formatHours(hoursBetween(shift.start, shift.end)) : "-"}</td>
                  <td><span class="badge ${shift.end ? "blue" : "green"}">${shift.end ? "已下班" : "工作中"}</span></td>
                </tr>`
            )
            .join("")}
        </tbody>
      </table>
    </div>
  `;
}

function bindLogin() {
  $("#loginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.currentTarget.querySelector("button");
    button.disabled = true;
    const data = new FormData(event.currentTarget);
    const account = String(data.get("account")).trim().toLowerCase();
    try {
      const payload = await apiRequest("/api/login", {
        method: "POST",
        body: JSON.stringify({ account, pin: data.get("pin") })
      });
      authToken = payload.token;
      localStorage.setItem(TOKEN_KEY, authToken);
      applyServerState(payload.state, payload.userId);
      render();
    } catch (error) {
      toast(error.message || "登录失败");
    } finally {
      button.disabled = false;
    }
  });
}

function bindApp() {
  document.querySelectorAll("[data-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      state.activeTab = button.dataset.tab;
      saveState();
      render();
    });
  });

  const logout = $('[data-action="logout"]');
  if (logout) {
    logout.addEventListener("click", async () => {
      if (authToken) {
        apiRequest("/api/logout", { method: "POST", body: "{}" }).catch(() => {});
      }
      authToken = "";
      localStorage.removeItem(TOKEN_KEY);
      state.sessionUserId = null;
      saveState();
      render();
    });
  }

  const clockForm = $("#clockForm");
  if (clockForm) bindClock(clockForm);

  const calendarMonth = $("#calendarMonth");
  if (calendarMonth) {
    calendarMonth.addEventListener("input", () => {
      state.calendarMonth = calendarMonth.value;
      state.selectedCalendarDate = `${calendarMonth.value}-01`;
      saveState();
      render();
    });
  }

  document.querySelectorAll("[data-calendar-date]").forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedCalendarDate = button.dataset.calendarDate;
      state.calendarMonth = state.selectedCalendarDate.slice(0, 7);
      saveState();
      render();
    });
  });

  const swapForm = $("#swapForm");
  if (swapForm) bindSwap(swapForm);

  const repayForm = $("#repayForm");
  if (repayForm) bindRepay(repayForm);

  const dateFilter = $("#dateFilter");
  const personFilter = $("#personFilter");
  if (dateFilter || personFilter) {
    [dateFilter, personFilter].filter(Boolean).forEach((input) => input.addEventListener("input", applyRecordFilters));
  }

  const exportButton = $('[data-action="export-csv"]');
  if (exportButton) exportButton.addEventListener("click", exportCsv);
}

function bindClock(form) {
  const userSelect = form.elements.userId;
  if (userSelect && userSelect.tagName === "SELECT") {
    userSelect.addEventListener("change", () => {
      state.clockUserId = userSelect.value;
      saveState();
      render();
    });
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const action = event.submitter?.dataset.action;
    event.submitter.disabled = true;
    const data = new FormData(form);
    const userId = data.get("userId");
    const active = activeShiftFor(userId);
    state.clockUserId = userId;

    try {
      if (action === "clock-in" && active) throw new Error("这个人已经在上班中");
      if (action === "clock-out" && !active) throw new Error("没有进行中的班次");
      const payload = await apiRequest("/api/clock", {
        method: "POST",
        body: JSON.stringify({ action, userId })
      });
      applyServerState(payload.state);
      toast(action === "clock-in" ? "上班打卡成功" : "下班打卡成功");
      render();
    } catch (error) {
      toast(error.message || "打卡失败");
      render();
    }
  });
}

function bindSwap(form) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.currentTarget.querySelector("button");
    button.disabled = true;
    const data = new FormData(form);
    const start = data.get("start");
    const end = data.get("end");
    try {
      if (new Date(parseChinaDateTimeInput(end)) <= new Date(parseChinaDateTimeInput(start))) throw new Error("结束时间必须晚于开始时间");
      if (data.get("originalUserId") === data.get("coverUserId")) throw new Error("原班和替班不能是同一人");
      const payload = await apiRequest("/api/swaps", {
        method: "POST",
        body: JSON.stringify({
          originalUserId: data.get("originalUserId"),
          coverUserId: data.get("coverUserId"),
          start: parseChinaDateTimeInput(start),
          end: parseChinaDateTimeInput(end),
          needsRepay: data.get("needsRepay") === "on",
          note: data.get("note").trim()
        })
      });
      applyServerState(payload.state);
      toast("替班记录已保存");
      render();
    } catch (error) {
      toast(error.message || "保存替班失败");
      button.disabled = false;
    }
  });
}

function bindRepay(form) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.currentTarget.querySelector("button");
    button.disabled = true;
    const data = new FormData(form);
    try {
      if (data.get("debtorUserId") === data.get("creditorUserId")) throw new Error("还班双方不能是同一人");
      const payload = await apiRequest("/api/repayments", {
        method: "POST",
        body: JSON.stringify({
          debtorUserId: data.get("debtorUserId"),
          creditorUserId: data.get("creditorUserId"),
          date: data.get("date"),
          hours: Number(data.get("hours")),
          completed: data.get("completed") === "on",
          note: data.get("note").trim()
        })
      });
      applyServerState(payload.state);
      toast("还班记录已保存");
      render();
    } catch (error) {
      toast(error.message || "保存还班失败");
      button.disabled = false;
    }
  });
}

function applyRecordFilters() {
  const date = $("#dateFilter")?.value || "";
  const person = $("#personFilter")?.value || "";
  const rows = visibleShifts(currentUser())
    .filter((shift) => !date || chinaDateKey(shift.start) === date)
    .filter((shift) => !person || shift.userId === person)
    .slice()
    .sort((a, b) => new Date(b.start) - new Date(a.start));
  $("#recordsTable").innerHTML = shiftTable(rows);
}

function exportCsv() {
  const rows = visibleShifts(currentUser()).map((shift) => [
    userName(shift.userId),
    chinaDateKey(shift.start),
    formatDateTime(shift.start),
    shift.end ? formatDateTime(shift.end) : "",
    shift.end ? hoursBetween(shift.start, shift.end).toFixed(2) : "",
    shift.end ? "已下班" : "工作中"
  ]);
  const csv = [["人员", "日期", "上班时间", "下班时间", "工时", "状态"], ...rows]
    .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(","))
    .join("\n");
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `护班打卡-${todayISO()}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function tickClock() {
  const node = $("#liveClock");
  if (!node) return;
  if (timer) window.clearInterval(timer);
  const update = () => {
    node.textContent = new Intl.DateTimeFormat("zh-CN", {
      timeZone: APP_TIME_ZONE,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    }).format(new Date());
  };
  update();
  timer = window.setInterval(update, 1000);
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (char) => {
    const map = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" };
    return map[char];
  });
}

async function init() {
  await refreshFromServer();
  render();
}

init();
