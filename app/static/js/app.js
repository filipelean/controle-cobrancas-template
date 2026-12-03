const state = {
  module: "billing", // "billing" | "debts" | "cashflow"
  tab: "dashboard",
  debtsTab: "month", // "month" | "annual" | "list" | "cards" | "reimburse"
  currentUser: { username: "user1", display_name: "Pessoa 1" },
  professionals: [
    { username: "user1", display_name: "Pessoa 1" },
    { username: "user2", display_name: "Pessoa 2" },
  ],
  clients: [],
  products: [],
  dashboard: null,
  entries: [],
  invoices: [],
  settings: null,
  launchMode: "catalog", // "catalog" | "custom"
  launchFilterClient: "",
  launchFilterProf: "",
  launchCycleMode: "cycle", // "open" | "cycle"
  launchCycleMonth: new Date().toISOString().slice(0, 7), // YYYY-MM
  dashRecentClient: "",
  dashRecentProf: "",
  dashRecentSort: "date_desc",
  closingPreview: null,
  closingClientId: "",
  closingProf: "",
  closingIncludeAll: true,
};

const CLIENT_COLORS = [
  { hex: "#0071e3", label: "Azul" },
  { hex: "#34c759", label: "Verde" },
  { hex: "#5856d6", label: "Roxo" },
  { hex: "#ff9500", label: "Laranja" },
  { hex: "#ff2d55", label: "Rosa" },
  { hex: "#00c7be", label: "Turquesa" },
  { hex: "#6a7658", label: "Oliva" },
  { hex: "#1d1d1f", label: "Grafite" },
];

function clientDot(color, size = "w-2.5 h-2.5") {
  const safe = esc(color || "#0071e3");
  return `<span class="inline-block ${size} rounded-full shrink-0" style="background-color: ${safe};"></span>`;
}

// ---------------- Helpers ----------------
function esc(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtBRL(val) {
  const num = Number(val || 0);
  return num.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function fmtDateBR(iso) {
  if (!iso) return "-";
  const [y, m, d] = iso.slice(0, 10).split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

function currentYYYYMM() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function shiftYYYYMM(ym, delta) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function fmtMonthLabel(ym) {
  const [y, m] = ym.split("-").map(Number);
  const names = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  return `${names[m - 1]}/${y}`;
}

function todayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function showToast(message, type = "info") {
  const container = document.getElementById("toast-container");
  const el = document.createElement("div");
  const bg =
    type === "error"
      ? "bg-[#ff3b30] text-white"
      : type === "success"
      ? "bg-[#1d1d1f] text-white"
      : "bg-[#1d1d1f] text-white";
  el.className = `pointer-events-auto px-4 py-2.5 rounded-full shadow-xl text-xs sm:text-sm font-medium flex items-center gap-2 fade-in ${bg}`;
  el.innerHTML = `<span>${esc(message)}</span>`;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transition = "opacity 0.2s ease";
    setTimeout(() => el.remove(), 220);
  }, 3000);
}

async function api(url, options = {}) {
  const opts = {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  };
  const res = await fetch(url, opts);
  if (res.status === 401) {
    showLogin();
    throw new Error("Não autenticado");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || "Erro na requisição");
  }
  return data;
}

function openModal(html) {
  const root = document.getElementById("modal-root");
  const panel = document.getElementById("modal-panel");
  panel.innerHTML = html;
  root.classList.remove("hidden");
}

function closeModal() {
  document.getElementById("modal-root").classList.add("hidden");
  document.getElementById("modal-panel").innerHTML = "";
}

let modalMouseDownTarget = null;
document.getElementById("modal-root").addEventListener("mousedown", (e) => {
  modalMouseDownTarget = e.target;
});
document.getElementById("modal-root").addEventListener("click", (e) => {
  if (e.target.id === "modal-root" && modalMouseDownTarget?.id === "modal-root") closeModal();
  modalMouseDownTarget = null;
});

// ---------------- Auth ----------------
function showLogin() {
  document.getElementById("login-screen").classList.remove("hidden");
  document.getElementById("app-shell").classList.add("hidden");
}

function showApp() {
  document.getElementById("login-screen").classList.add("hidden");
  document.getElementById("app-shell").classList.remove("hidden");
  const pill = document.getElementById("current-user-pill");
  if (pill && state.currentUser) {
    pill.textContent = state.currentUser.display_name || state.currentUser.username;
  }
}

document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const username = document.getElementById("login-username").value;
  const password = document.getElementById("login-password").value;
  try {
    const res = await api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
    const me = await api("/api/auth/me");
    if (me.authenticated) {
      state.currentUser = { username: me.username, display_name: me.display_name };
      if (me.professionals?.length) state.professionals = me.professionals;
    } else {
      state.currentUser = { username: res.username, display_name: res.display_name };
    }
    showApp();
    await loadAllInitial();
    navigate("dashboard");
  } catch (err) {
    showToast(err.message, "error");
  }
});

async function handleLogout() {
  await fetch("/api/auth/logout", { method: "POST" });
  showLogin();
}

// ---------------- Navigation ----------------
function updateNavActive(tab) {
  document.querySelectorAll("#desktop-nav .segmented-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tab);
  });
  document.querySelectorAll("#mobile-nav .mobile-tab").forEach((btn) => {
    const isLaunch = btn.dataset.tab === "launch";
    if (isLaunch) return;
    if (btn.dataset.tab === tab) {
      btn.classList.remove("text-[#86868b]");
      btn.classList.add("text-[#0071e3]");
    } else {
      btn.classList.remove("text-[#0071e3]");
      btn.classList.add("text-[#86868b]");
    }
  });
}

async function navigate(tab, opts = {}) {
  if (state.module !== "billing") {
    state.module = "billing";
    updateModuleUI();
  }
  state.tab = tab;
  updateNavActive(tab);
  if (opts.clientId) {
    if (tab === "invoices") state.closingClientId = String(opts.clientId);
    if (tab === "launch") state.launchPreselectClient = String(opts.clientId);
  }
  await renderCurrentTab();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function updateModuleUI() {
  document.querySelectorAll("#module-nav .segmented-item, #mobile-module-nav .segmented-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mod === state.module);
  });
  const desktopNav = document.getElementById("desktop-nav");
  const debtsNav = document.getElementById("debts-nav");
  const mobileNav = document.getElementById("mobile-nav");
  const ctaLabel = document.getElementById("top-cta-label");
  const ctaBtn = document.getElementById("top-cta-btn");

  if (state.module === "billing") {
    desktopNav?.classList.remove("hidden");
    desktopNav?.classList.add("md:flex");
    debtsNav?.classList.add("hidden");
    mobileNav?.classList.remove("hidden");
    if (ctaLabel) ctaLabel.textContent = "Novo Serviço";
    ctaBtn?.classList.remove("hidden");
  } else if (state.module === "debts") {
    desktopNav?.classList.add("hidden");
    desktopNav?.classList.remove("md:flex");
    debtsNav?.classList.remove("hidden");
    debtsNav?.classList.add("flex");
    mobileNav?.classList.add("hidden");
    if (ctaLabel) ctaLabel.textContent = "Nova Dívida";
    ctaBtn?.classList.remove("hidden");
  } else {
    desktopNav?.classList.add("hidden");
    desktopNav?.classList.remove("md:flex");
    debtsNav?.classList.add("hidden");
    mobileNav?.classList.add("hidden");
    ctaBtn?.classList.add("hidden");
  }
}

async function switchModule(mod) {
  state.module = mod;
  updateModuleUI();
  if (mod === "billing") {
    await renderCurrentTab();
  } else if (mod === "debts") {
    await renderDebtsModule();
  } else if (mod === "cashflow") {
    await renderCashflowModule();
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function handleTopCta() {
  if (state.module === "debts") {
    openDebtModal();
  } else {
    navigate("launch");
  }
}

async function loadAllInitial() {
  const [clients, products] = await Promise.all([
    api("/api/clients"),
    api("/api/products"),
  ]);
  state.clients = clients;
  state.products = products;
}

async function renderCurrentTab() {
  const container = document.getElementById("main-content");
  try {
    if (state.tab === "dashboard") {
      state.dashboard = await api("/api/dashboard");
      container.innerHTML = renderDashboard();
    } else if (state.tab === "launch") {
      const profParam = state.launchFilterProf ? `&professional=${state.launchFilterProf}` : "";
      const entriesQuery =
        state.launchCycleMode === "open"
          ? `/api/entries?only_open=true${state.launchFilterClient ? `&client_id=${state.launchFilterClient}` : ""}${profParam}`
          : `/api/entries?reference_month=${state.launchCycleMonth}${state.launchFilterClient ? `&client_id=${state.launchFilterClient}` : ""}${profParam}`;
      const [clients, products, entries] = await Promise.all([
        api("/api/clients"),
        api("/api/products"),
        api(entriesQuery),
      ]);
      state.clients = clients;
      state.products = products;
      state.entries = entries;
      container.innerHTML = renderLaunch();
      bindLaunchEvents();
    } else if (state.tab === "clients") {
      state.clients = await api("/api/clients?include_inactive=true");
      container.innerHTML = renderClients();
    } else if (state.tab === "products") {
      state.products = await api("/api/products?include_inactive=true");
      container.innerHTML = renderProducts();
    } else if (state.tab === "invoices") {
      const [clients, invoices] = await Promise.all([
        api("/api/clients"),
        api("/api/invoices"),
      ]);
      state.clients = clients;
      state.invoices = invoices;
      if (!state.closingClientId && clients.length > 0) {
        state.closingClientId = String(clients[0].id);
      }
      if (state.closingClientId) {
        const profQ = state.closingProf ? `&professional=${state.closingProf}` : "";
        state.closingPreview = await api(
          `/api/invoices/preview?client_id=${state.closingClientId}&include_all_open=${state.closingIncludeAll}${profQ}`
        );
      } else {
        state.closingPreview = null;
      }
      container.innerHTML = renderInvoices();
      bindInvoiceEvents();
    } else if (state.tab === "settings") {
      state.settings = await api("/api/settings");
      container.innerHTML = renderSettings();
      bindSettingsEvents();
    }
  } catch (err) {
    if (err.message !== "Não autenticado") {
      showToast(err.message, "error");
    }
  }
}

function getFilteredSortedRecentEntries() {
  const list = [...(state.dashboard?.recent_entries || [])].filter((e) => {
    const cliOk = state.dashRecentClient ? String(e.client_id) === state.dashRecentClient : true;
    const profOk = state.dashRecentProf ? e.professional === state.dashRecentProf : true;
    return cliOk && profOk;
  });
  if (state.dashRecentSort === "date_asc") {
    list.sort((a, b) => a.execution_date.localeCompare(b.execution_date) || a.id - b.id);
  } else if (state.dashRecentSort === "client_asc") {
    list.sort((a, b) => a.client_name.localeCompare(b.client_name, "pt-BR") || b.execution_date.localeCompare(a.execution_date));
  } else if (state.dashRecentSort === "value_desc") {
    list.sort((a, b) => Number(b.total_price) - Number(a.total_price));
  } else if (state.dashRecentSort === "value_asc") {
    list.sort((a, b) => Number(a.total_price) - Number(b.total_price));
  } else {
    list.sort((a, b) => b.execution_date.localeCompare(a.execution_date) || b.id - a.id);
  }
  return list.slice(0, 12);
}

function setDashRecentFilter(clientId) {
  state.dashRecentClient = clientId;
  document.getElementById("main-content").innerHTML = renderDashboard();
}

function setDashRecentProf(prof) {
  state.dashRecentProf = prof;
  document.getElementById("main-content").innerHTML = renderDashboard();
}

function setDashRecentSort(sort) {
  state.dashRecentSort = sort;
  document.getElementById("main-content").innerHTML = renderDashboard();
}

// ---------------- Views ----------------
function renderDashboard() {
  const d = state.dashboard;
  const s = d.summary;

  const upcomingHtml = d.upcoming_billings.length
    ? d.upcoming_billings
        .map((u) => {
          const badge = u.due_today
            ? `<span class="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#ff3b30]/10 text-[#ff3b30]">Cobrar hoje</span>`
            : u.days_until <= 3
            ? `<span class="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#ff9f0a]/15 text-[#c26d00]">Em ${u.days_until}d</span>`
            : `<span class="px-2.5 py-1 rounded-full text-[11px] font-medium bg-black/5 text-[#6e6e73]">Em ${u.days_until}d</span>`;

          const shiftNote = u.shifted
            ? `<div class="text-[11px] text-[#0071e3] mt-0.5">Dia ${u.closing_day} (${esc(u.shift_reason)}) → ${fmtDateBR(u.effective_date)}</div>`
            : `<div class="text-[11px] text-[#86868b] mt-0.5">Dia ${u.closing_day} · Dia útil</div>`;

          const pendingBadge = u.pending_total > 0
            ? `<span class="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#ff3b30]/10 text-[#d70015]">Não pago: ${fmtBRL(u.pending_total)}</span>`
            : "";

          return `
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3.5 border-b border-black/[0.05] last:border-0">
              <div>
                <div class="flex items-center gap-2 flex-wrap">
                  ${clientDot(u.client_color)}
                  <span class="font-semibold text-[15px] text-[#1d1d1f]">${esc(u.client_name)}</span>
                  ${badge}
                  ${pendingBadge}
                </div>
                ${shiftNote}
              </div>
              <div class="flex items-center justify-between sm:justify-end gap-4">
                <div class="text-left sm:text-right">
                  <div class="text-[15px] font-semibold tabular-nums">${fmtBRL(u.open_total)}</div>
                  <div class="text-[11px] text-[#86868b]">${u.open_count} ${u.open_count === 1 ? "serviço" : "serviços"} em aberto</div>
                </div>
                <div class="flex items-center gap-1.5">
                  <button onclick="navigate('launch', {clientId: ${u.client_id}})" class="apple-btn-secondary text-xs px-3 py-1.5">+ Lançar</button>
                  <button onclick="navigate('invoices', {clientId: ${u.client_id}})" class="apple-btn-primary text-xs px-3 py-1.5">Fechar</button>
                </div>
              </div>
            </div>
          `;
        })
        .join("")
    : `<div class="py-10 text-center text-sm text-[#86868b]">
         Nenhum cliente cadastrado ainda.
         <div class="mt-3"><button onclick="openClientModal()" class="apple-btn-primary text-xs">Cadastrar Primeiro Cliente</button></div>
       </div>`;

  const recentFiltered = getFilteredSortedRecentEntries();
  const recentHtml = recentFiltered.length
    ? recentFiltered
        .map(
          (e) => `
          <div class="flex items-center justify-between gap-3 py-3 border-b border-black/[0.05] last:border-0">
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <span class="font-medium text-sm text-[#1d1d1f] truncate">${esc(e.service_name)}</span>
                <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-black/5 text-[#1d1d1f]">${esc(e.professional_name || e.professional || "Pessoa 1")}</span>
                ${e.is_custom ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#0071e3]/10 text-[#0071e3]">Avulso</span>' : ""}
              </div>
              <div class="text-xs text-[#86868b] truncate flex items-center gap-1.5">${clientDot(e.client_color, "w-2 h-2")}<span>${esc(e.client_name)} · ${fmtDateBR(e.execution_date)}${e.notes ? ` · ${esc(e.notes)}` : ""}</span></div>
            </div>
            <div class="text-sm font-semibold tabular-nums whitespace-nowrap">${fmtBRL(e.total_price)}</div>
          </div>
        `
        )
        .join("")
    : `<div class="py-8 text-center text-sm text-[#86868b]">Nenhum serviço encontrado para este filtro.</div>`;

  const recentClientOptions = [
    `<option value="">Todos clientes</option>`,
    ...state.clients.map(
      (c) => `<option value="${c.id}" ${String(c.id) === state.dashRecentClient ? "selected" : ""}>${esc(c.name)}</option>`
    ),
  ].join("");

  const recentProfOptions = [
    `<option value="">Todos prof.</option>`,
    ...state.professionals.map(
      (p) => `<option value="${p.username}" ${p.username === state.dashRecentProf ? "selected" : ""}>${esc(p.display_name)}</option>`
    ),
  ].join("");

  const profCardsHtml = (d.by_professional || [])
    .map(
      (p) => `
        <div class="apple-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div class="flex items-center gap-2">
              <span class="w-2.5 h-2.5 rounded-full ${p.username === "user2" ? "bg-[#ff2d55]" : "bg-[#0071e3]"}"></span>
              <span class="text-base font-semibold tracking-tight text-[#1d1d1f]">${esc(p.display_name)}</span>
              <span class="text-xs text-[#86868b]">(${p.month_count} serviços no mês)</span>
            </div>
            <div class="grid grid-cols-3 gap-4 mt-3">
              <div>
                <div class="text-[11px] text-[#86868b]">Produzido Mês</div>
                <div class="text-base font-semibold tabular-nums text-[#1d1d1f]">${fmtBRL(p.month_total)}</div>
              </div>
              <div>
                <div class="text-[11px] text-[#86868b]">Em Aberto</div>
                <div class="text-base font-semibold tabular-nums text-[#0071e3]">${fmtBRL(p.open_total)}</div>
              </div>
              <div>
                <div class="text-[11px] text-[#86868b]">Recebido Mês</div>
                <div class="text-base font-semibold tabular-nums text-[#15803d]">${fmtBRL(p.paid_month_total)}</div>
              </div>
            </div>
          </div>
          <a href="/api/invoices/professional-report/pdf?professional=${encodeURIComponent(p.username)}&reference_month=${currentYYYYMM()}" target="_blank" class="apple-btn-secondary text-xs px-3.5 py-2 shrink-0">
            📄 PDF ${esc(p.display_name)}
          </a>
        </div>
      `
    )
    .join("");

  return `
    <div class="fade-in space-y-6">
      <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 class="text-3xl font-semibold tracking-tight text-[#1d1d1f]">Visão Geral</h1>
          <p class="text-sm text-[#6e6e73] mt-1">Acompanhe os serviços lançados e as próximas datas úteis de cobrança.</p>
        </div>
        <div class="flex gap-2">
          <button onclick="openClientModal()" class="apple-btn-secondary text-sm">+ Cliente</button>
          <button onclick="navigate('launch')" class="apple-btn-primary text-sm">+ Lançar Serviço</button>
        </div>
      </div>

      <!-- Summary Cards -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div class="apple-card p-5">
          <div class="text-xs font-medium text-[#86868b]">Em Aberto (Acumulado)</div>
          <div class="text-2xl sm:text-[26px] font-semibold tracking-tight tabular-nums mt-1.5 text-[#1d1d1f]">${fmtBRL(s.open_total)}</div>
          <div class="text-xs text-[#6e6e73] mt-1">${s.open_count} serviços aguardando fechamento</div>
        </div>
        <div class="apple-card p-5">
          <div class="text-xs font-medium text-[#86868b]">Produzido no Mês</div>
          <div class="text-2xl sm:text-[26px] font-semibold tracking-tight tabular-nums mt-1.5 text-[#1d1d1f]">${fmtBRL(s.month_total)}</div>
          <div class="text-xs text-[#6e6e73] mt-1">${s.month_count} lançamentos este mês</div>
        </div>
        <div class="apple-card p-5">
          <div class="text-xs font-medium text-[#86868b]">Faturas Aguardando</div>
          <div class="text-2xl sm:text-[26px] font-semibold tracking-tight tabular-nums mt-1.5 text-[#d97706]">${fmtBRL(s.pending_invoices_total)}</div>
          <div class="text-xs text-[#6e6e73] mt-1">${s.pending_invoices_count} faturas abertas/fechadas</div>
        </div>
        <div class="apple-card p-5">
          <div class="text-xs font-medium text-[#86868b]">Recebido no Mês (Total)</div>
          <div class="text-2xl sm:text-[26px] font-semibold tracking-tight tabular-nums mt-1.5 text-[#15803d]">${fmtBRL(s.paid_month_total)}</div>
          <div class="text-xs text-[#6e6e73] mt-1">Confirmado como pago</div>
        </div>
      </div>

      <!-- Faturamento por Profissional -->
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        ${profCardsHtml}
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div class="lg:col-span-2 apple-card p-6">
          <div class="flex items-center justify-between mb-3">
            <h2 class="text-lg font-semibold tracking-tight">Próximas Cobranças</h2>
            <span class="text-xs text-[#86868b]">Regra: 1º dia útil</span>
          </div>
          <div>${upcomingHtml}</div>
        </div>

        <div class="apple-card p-6">
          <div class="flex items-center justify-between gap-2 mb-3">
            <h2 class="text-lg font-semibold tracking-tight">Últimos Lançamentos</h2>
            <button onclick="navigate('launch')" class="text-xs font-medium text-[#0071e3] hover:underline shrink-0">Ver todos</button>
          </div>
          <div class="grid grid-cols-3 gap-1.5 mb-3">
            <select onchange="setDashRecentFilter(this.value)" class="apple-input py-1.5 px-2 text-xs">
              ${recentClientOptions}
            </select>
            <select onchange="setDashRecentProf(this.value)" class="apple-input py-1.5 px-2 text-xs">
              ${recentProfOptions}
            </select>
            <select onchange="setDashRecentSort(this.value)" class="apple-input py-1.5 px-2 text-xs">
              <option value="date_desc" ${state.dashRecentSort === "date_desc" ? "selected" : ""}>Recentes</option>
              <option value="date_asc" ${state.dashRecentSort === "date_asc" ? "selected" : ""}>Antigos</option>
              <option value="client_asc" ${state.dashRecentSort === "client_asc" ? "selected" : ""}>Cliente (A–Z)</option>
              <option value="value_desc" ${state.dashRecentSort === "value_desc" ? "selected" : ""}>Maior valor</option>
              <option value="value_asc" ${state.dashRecentSort === "value_asc" ? "selected" : ""}>Menor valor</option>
            </select>
          </div>
          <div id="dash-recent-list" class="max-h-[380px] overflow-y-auto pr-1">${recentHtml}</div>
        </div>
      </div>
    </div>
  `;
}

// ---------------- Launch View ----------------
function renderLaunch() {
  const activeClients = state.clients.filter((c) => c.active);
  const activeProducts = state.products.filter((p) => p.active);
  const preClient = state.launchPreselectClient || (activeClients[0] ? String(activeClients[0].id) : "");

  const clientOptions = activeClients
    .map((c) => `<option value="${c.id}" ${String(c.id) === preClient ? "selected" : ""}>${esc(c.name)}</option>`)
    .join("");

  const productOptions = activeProducts
    .map(
      (p) =>
        `<option value="${p.id}" data-price="${p.default_price}" data-name="${esc(p.name)}">${esc(p.name)} — ${fmtBRL(
          p.default_price
        )}</option>`
    )
    .join("");

  const filterOptions = [
    `<option value="">Todos os clientes</option>`,
    ...state.clients.map(
      (c) => `<option value="${c.id}" ${String(c.id) === state.launchFilterClient ? "selected" : ""}>${esc(c.name)}</option>`
    ),
  ].join("");

  const curProf = state.currentUser?.username || "user1";
  const profFormOptions = state.professionals
    .map((p) => `<option value="${p.username}" ${p.username === curProf ? "selected" : ""}>${esc(p.display_name)}</option>`)
    .join("");

  const filterProfOptions = [
    `<option value="">Todos profissionais</option>`,
    ...state.professionals.map(
      (p) => `<option value="${p.username}" ${p.username === state.launchFilterProf ? "selected" : ""}>${esc(p.display_name)}</option>`
    ),
  ].join("");

  const entriesHtml = state.entries.length
    ? state.entries
        .map(
          (e) => {
            const invBadge = e.invoice_id
              ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                  e.invoice_status === "PAGA"
                    ? "bg-[#34c759]/15 text-[#15803d]"
                    : "bg-[#ff9f0a]/15 text-[#b45309]"
                }">Fatura #${String(e.invoice_id).padStart(4, "0")}${e.invoice_status === "PAGA" ? " · Pago" : ""}</span>`
              : `<span class="px-2 py-0.5 rounded-full text-[10px] font-medium bg-black/5 text-[#6e6e73]">Em aberto</span>`;
            const cycleBadge = e.billing_month
              ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#5856d6]/10 text-[#5856d6]">Ciclo ${fmtMonthLabel(e.billing_month)}</span>`
              : "";
            const profBadge = `<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-black/5 text-[#1d1d1f]">${esc(e.professional_name || e.professional || "Pessoa 1")}</span>`;
            return `
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-3.5 pl-3 border-l-[3px] border-b border-b-black/[0.05] last:border-b-0" style="border-left-color: ${esc(e.client_color || "#0071e3")}">
            <div class="min-w-0">
              <div class="flex items-center gap-2 flex-wrap">
                <span class="font-semibold text-[15px] text-[#1d1d1f]">${esc(e.service_name)}</span>
                ${profBadge}
                ${e.is_custom ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#0071e3]/10 text-[#0071e3]">Avulso</span>' : ""}
                ${invBadge}
                ${cycleBadge}
              </div>
              <div class="text-xs text-[#6e6e73] mt-0.5 flex items-center gap-1.5 flex-wrap">
                ${clientDot(e.client_color, "w-2 h-2")}
                <strong class="font-medium text-[#1d1d1f]">${esc(e.client_name)}</strong> · ${fmtDateBR(e.execution_date)} · Qtd: ${e.quantity} × ${fmtBRL(e.unit_price)}${Number(e.discount || 0) > 0 ? ` · Desc: -${fmtBRL(e.discount)}` : ""}
              </div>
              ${e.notes ? `<div class="text-xs text-[#86868b] mt-0.5">${esc(e.notes)}</div>` : ""}
            </div>
            <div class="flex items-center justify-between sm:justify-end gap-3">
              <span class="font-semibold text-[15px] tabular-nums">${fmtBRL(e.total_price)}</span>
              <div class="flex items-center gap-1">
                <button onclick='openEditEntryModal(${JSON.stringify(e)})' class="p-2 rounded-full hover:bg-black/5 text-[#6e6e73]" title="Editar / Mudar Ciclo">
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L6.832 19.82a4.5 4.5 0 01-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 011.13-1.897L16.863 4.487zm0 0L19.5 7.125"/></svg>
                </button>
                <button onclick="deleteEntry(${e.id})" class="p-2 rounded-full hover:bg-[#ff3b30]/10 text-[#ff3b30]" title="Excluir">
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0"/></svg>
                </button>
              </div>
            </div>
          </div>
        `;
          }
        )
        .join("")
    : `<div class="py-10 text-center text-sm text-[#86868b]">Nenhum lançamento encontrado neste ciclo.</div>`;

  const isCustom = state.launchMode === "custom";

  return `
    <div class="fade-in space-y-6">
      <div>
        <h1 class="text-3xl font-semibold tracking-tight">Lançar Serviço</h1>
        <p class="text-sm text-[#6e6e73] mt-1">Registre serviços do seu catálogo ou insira um serviço avulso na hora.</p>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <!-- Form Card -->
        <div class="lg:col-span-5 apple-card p-6">
          <form id="launch-form" class="space-y-4">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div class="flex items-center justify-between mb-1.5 ml-1">
                  <label class="text-xs font-medium text-[#6e6e73]">Cliente</label>
                  <button type="button" onclick="openClientModal()" class="text-xs font-medium text-[#0071e3] hover:underline">+ Novo</button>
                </div>
                ${
                  activeClients.length
                    ? `<select id="entry-client" class="apple-input" required>${clientOptions}</select>`
                    : `<div class="text-xs text-[#ff3b30] bg-[#ff3b30]/10 p-3 rounded-xl">Cadastre um cliente primeiro.</div>`
                }
              </div>
              <div>
                <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Profissional</label>
                <select id="entry-professional" class="apple-input" required>${profFormOptions}</select>
              </div>
            </div>

            <!-- Mode Switcher -->
            <div>
              <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Tipo de Serviço</label>
              <div class="segmented-control w-full grid grid-cols-2">
                <button type="button" onclick="setLaunchMode('catalog')" class="segmented-item ${!isCustom ? "active" : ""}">Do Catálogo</button>
                <button type="button" onclick="setLaunchMode('custom')" class="segmented-item ${isCustom ? "active" : ""}">Serviço Avulso</button>
              </div>
            </div>

            ${
              !isCustom
                ? `
              <div>
                <div class="flex items-center justify-between mb-1.5 ml-1">
                  <label class="text-xs font-medium text-[#6e6e73]">Serviço Cadastrado</label>
                  <button type="button" onclick="openProductModal()" class="text-xs font-medium text-[#0071e3] hover:underline">+ Cadastrar</button>
                </div>
                ${
                  activeProducts.length
                    ? `<select id="entry-product" class="apple-input" required>${productOptions}</select>`
                    : `<div class="text-xs text-[#6e6e73] bg-[#f5f5f7] p-3 rounded-xl">Nenhum serviço cadastrado. Use a aba <strong>Serviço Avulso</strong> ou cadastre um serviço.</div>`
                }
              </div>
            `
                : `
              <div>
                <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Nome do Serviço Avulso</label>
                <input type="text" id="entry-custom-name" class="apple-input" placeholder="Ex: Aluguel de drone extra" required />
              </div>
            `
            }

            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Valor Unitário (R$)</label>
                <input type="number" step="any" min="0" id="entry-price" class="apple-input tabular-nums" placeholder="0,00" required />
              </div>
              <div>
                <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Quantidade</label>
                <input type="number" step="any" min="0.01" id="entry-qty" class="apple-input tabular-nums" value="1" required />
              </div>
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Desconto (R$)</label>
                <input type="number" step="any" min="0" id="entry-discount" class="apple-input tabular-nums" value="0" placeholder="0,00" />
              </div>
              <div>
                <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Data de Realização</label>
                <input type="date" id="entry-date" class="apple-input" value="${todayISO()}" required />
              </div>
            </div>

            <div>
              <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Observação / Detalhes (vai no PDF)</label>
              <input type="text" id="entry-notes" class="apple-input" placeholder="Ex: Reels campanha Dia das Mães" />
            </div>

            <div class="bg-[#f5f5f7] rounded-2xl p-4 flex items-center justify-between">
              <span class="text-xs font-medium text-[#6e6e73]">Total deste lançamento</span>
              <span id="entry-total-preview" class="text-xl font-semibold tabular-nums text-[#1d1d1f]">R$ 0,00</span>
            </div>

            <button type="submit" class="w-full apple-btn-primary py-3.5 text-[15px]" ${!activeClients.length ? "disabled" : ""}>
              Salvar Lançamento
            </button>
          </form>
        </div>

        <!-- Entries List by Cycle -->
        <div class="lg:col-span-7 apple-card p-6">
          <div class="flex flex-col gap-3 mb-4">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 class="text-lg font-semibold tracking-tight">Lançamentos</h2>
                <p class="text-xs text-[#86868b]">Navegue por ciclo/mês ou veja todos em aberto</p>
              </div>
              <div class="flex gap-2">
                <select id="launch-filter-prof" class="apple-input sm:w-40 py-2 text-sm">
                  ${filterProfOptions}
                </select>
                <select id="launch-filter-client" class="apple-input sm:w-44 py-2 text-sm">
                  ${filterOptions}
                </select>
              </div>
            </div>
            <div class="flex flex-wrap items-center justify-between gap-2 bg-[#f5f5f7] p-1.5 rounded-2xl">
              <div class="flex items-center gap-1">
                <button type="button" onclick="changeLaunchCycle(-1)" class="px-3 py-1.5 rounded-xl bg-white shadow-sm text-sm font-semibold hover:bg-black/5">‹</button>
                <button type="button" onclick="setLaunchCycleMode('cycle')" class="px-3 py-1.5 rounded-xl text-xs font-semibold ${state.launchCycleMode === "cycle" ? "bg-white shadow-sm text-[#1d1d1f]" : "text-[#6e6e73]"}">
                  Ciclo ${fmtMonthLabel(state.launchCycleMonth)}
                </button>
                <button type="button" onclick="changeLaunchCycle(1)" class="px-3 py-1.5 rounded-xl bg-white shadow-sm text-sm font-semibold hover:bg-black/5">›</button>
              </div>
              <button type="button" onclick="setLaunchCycleMode('open')" class="px-3 py-1.5 rounded-xl text-xs font-semibold ${state.launchCycleMode === "open" ? "bg-white shadow-sm text-[#0071e3]" : "text-[#6e6e73]"}">
                Todos em aberto
              </button>
            </div>
          </div>
          <div>${entriesHtml}</div>
        </div>
      </div>
    </div>
  `;
}

function setLaunchMode(mode) {
  state.launchMode = mode;
  renderCurrentTab();
}

function setLaunchCycleMode(mode) {
  state.launchCycleMode = mode;
  renderCurrentTab();
}

function changeLaunchCycle(delta) {
  state.launchCycleMode = "cycle";
  state.launchCycleMonth = shiftYYYYMM(state.launchCycleMonth, delta);
  renderCurrentTab();
}

function bindLaunchEvents() {
  const prodSelect = document.getElementById("entry-product");
  const priceInput = document.getElementById("entry-price");
  const qtyInput = document.getElementById("entry-qty");
  const discInput = document.getElementById("entry-discount");
  const totalPreview = document.getElementById("entry-total-preview");

  function updateTotalPreview() {
    const p = parseFloat(priceInput?.value || "0") || 0;
    const q = parseFloat(qtyInput?.value || "0") || 0;
    const d = parseFloat(discInput?.value || "0") || 0;
    if (totalPreview) totalPreview.textContent = fmtBRL(Math.max(0, p * q - d));
  }

  if (prodSelect && priceInput) {
    const fillFromProduct = () => {
      const opt = prodSelect.options[prodSelect.selectedIndex];
      if (opt) {
        priceInput.value = Number(opt.dataset.price || 0).toFixed(2);
        updateTotalPreview();
      }
    };
    fillFromProduct();
    prodSelect.addEventListener("change", fillFromProduct);
  }

  priceInput?.addEventListener("input", updateTotalPreview);
  qtyInput?.addEventListener("input", updateTotalPreview);
  discInput?.addEventListener("input", updateTotalPreview);

  document.getElementById("launch-filter-client")?.addEventListener("change", (e) => {
    state.launchFilterClient = e.target.value;
    renderCurrentTab();
  });

  document.getElementById("launch-filter-prof")?.addEventListener("change", (e) => {
    state.launchFilterProf = e.target.value;
    renderCurrentTab();
  });

  document.getElementById("launch-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const clientId = parseInt(document.getElementById("entry-client").value, 10);
    const isCustom = state.launchMode === "custom";
    let productId = null;
    let serviceName = "";

    if (isCustom) {
      serviceName = document.getElementById("entry-custom-name").value.trim();
    } else {
      const sel = document.getElementById("entry-product");
      if (!sel || !sel.value) {
        showToast("Selecione um serviço ou mude para Serviço Avulso.", "error");
        return;
      }
      productId = parseInt(sel.value, 10);
      serviceName = sel.options[sel.selectedIndex].dataset.name;
    }

    const payload = {
      client_id: clientId,
      product_id: productId,
      is_custom: isCustom,
      service_name: serviceName,
      execution_date: document.getElementById("entry-date").value,
      quantity: parseFloat(document.getElementById("entry-qty").value),
      unit_price: parseFloat(document.getElementById("entry-price").value),
      discount: parseFloat(document.getElementById("entry-discount")?.value || "0") || 0,
      professional: document.getElementById("entry-professional")?.value || state.currentUser?.username || "user1",
      notes: document.getElementById("entry-notes").value.trim(),
    };

    try {
      await api("/api/entries", { method: "POST", body: JSON.stringify(payload) });
      showToast("Serviço lançado!", "success");
      state.launchPreselectClient = String(clientId);
      await renderCurrentTab();
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

async function deleteEntry(id) {
  if (!confirm("Remover este lançamento?")) return;
  try {
    await api(`/api/entries/${id}`, { method: "DELETE" });
    showToast("Lançamento removido.", "success");
    await renderCurrentTab();
  } catch (err) {
    showToast(err.message, "error");
  }
}

function openEditEntryModal(entry) {
  const baseYm = currentYYYYMM();
  const cycleChoices = [-2, -1, 0, 1, 2].map((d) => shiftYYYYMM(baseYm, d));
  if (entry.billing_month && !cycleChoices.includes(entry.billing_month)) {
    cycleChoices.unshift(entry.billing_month);
  }
  const cycleOptions = [
    `<option value="" ${!entry.billing_month ? "selected" : ""}>Automático (pela data de realização)</option>`,
    ...cycleChoices.map(
      (ym) =>
        `<option value="${ym}" ${entry.billing_month === ym ? "selected" : ""}>Ciclo ${fmtMonthLabel(ym)}${ym === baseYm ? " (Mês Atual)" : ""}</option>`
    ),
  ].join("");

  const editProfOptions = state.professionals
    .map(
      (p) =>
        `<option value="${p.username}" ${(entry.professional || "user1") === p.username ? "selected" : ""}>${esc(p.display_name)}</option>`
    )
    .join("");

  openModal(`
    <div class="flex items-center justify-between mb-5">
      <h3 class="text-xl font-semibold tracking-tight">Editar Lançamento</h3>
      <button onclick="closeModal()" class="p-2 rounded-full hover:bg-black/5 text-[#6e6e73]">✕</button>
    </div>
    <form id="edit-entry-form" class="space-y-4">
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Nome do Serviço</label>
          <input type="text" id="edit-entry-name" class="apple-input" value="${esc(entry.service_name)}" required />
        </div>
        <div>
          <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Profissional</label>
          <select id="edit-entry-prof" class="apple-input">${editProfOptions}</select>
        </div>
      </div>
      <div class="grid grid-cols-3 gap-2.5">
        <div>
          <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Valor Unit. (R$)</label>
          <input type="number" step="any" min="0" id="edit-entry-price" class="apple-input" value="${entry.unit_price}" required />
        </div>
        <div>
          <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Qtd</label>
          <input type="number" step="any" min="0.01" id="edit-entry-qty" class="apple-input" value="${entry.quantity}" required />
        </div>
        <div>
          <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Desconto (R$)</label>
          <input type="number" step="any" min="0" id="edit-entry-discount" class="apple-input" value="${entry.discount || 0}" />
        </div>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Data de Realização</label>
          <input type="date" id="edit-entry-date" class="apple-input" value="${entry.execution_date}" required />
        </div>
        <div>
          <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Ciclo / Mês de Cobrança</label>
          <select id="edit-entry-cycle" class="apple-input">${cycleOptions}</select>
        </div>
      </div>
      <div>
        <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Observação</label>
        <input type="text" id="edit-entry-notes" class="apple-input" value="${esc(entry.notes || "")}" />
      </div>
      <div class="flex gap-2 pt-2">
        <button type="button" onclick="closeModal()" class="flex-1 apple-btn-secondary">Cancelar</button>
        <button type="submit" class="flex-1 apple-btn-primary">Salvar</button>
      </div>
    </form>
  `);

  document.getElementById("edit-entry-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const selCycle = document.getElementById("edit-entry-cycle").value;
    try {
      await api(`/api/entries/${entry.id}`, {
        method: "PUT",
        body: JSON.stringify({
          client_id: entry.client_id,
          product_id: entry.product_id,
          is_custom: entry.is_custom,
          service_name: document.getElementById("edit-entry-name").value.trim(),
          execution_date: document.getElementById("edit-entry-date").value,
          quantity: parseFloat(document.getElementById("edit-entry-qty").value),
          unit_price: parseFloat(document.getElementById("edit-entry-price").value),
          discount: parseFloat(document.getElementById("edit-entry-discount")?.value || "0") || 0,
          billing_month: selCycle || null,
          professional: document.getElementById("edit-entry-prof")?.value || entry.professional || "user1",
          notes: document.getElementById("edit-entry-notes").value.trim(),
        }),
      });
      closeModal();
      showToast("Lançamento atualizado!", "success");
      await renderCurrentTab();
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

// ---------------- Clients View ----------------
function renderClients() {
  const cards = state.clients.length
    ? state.clients
        .map((c) => {
          const nb = c.next_billing;
          const hasPending = Number(c.pending_total || 0) > 0;
          const pendingBlock = hasPending
            ? `
              <div class="mt-3 bg-[#ff3b30]/[0.08] border border-[#ff3b30]/25 rounded-2xl p-3.5 space-y-2.5">
                <div class="flex items-center justify-between gap-2">
                  <div>
                    <div class="text-xs font-semibold text-[#d70015]">Mês fechado · Aguardando pagamento</div>
                    <div class="text-[11px] text-[#d70015]/80">Vencimento: ${fmtDateBR(c.latest_pending_due_date)}</div>
                  </div>
                  <div class="text-base font-bold tabular-nums text-[#d70015]">${fmtBRL(c.pending_total)}</div>
                </div>
                <div class="flex items-center gap-2">
                  <button onclick='registerClientPayment(${c.id}, ${JSON.stringify(c.name)})' class="flex-1 apple-btn-primary text-xs py-2 bg-[#34c759] hover:bg-[#28b14b]">
                    ✓ Registrar Pagamento
                  </button>
                  ${
                    c.latest_pending_invoice_id
                      ? `<a href="/api/invoices/${c.latest_pending_invoice_id}/pdf" target="_blank" class="apple-btn-secondary text-xs px-3 py-2 bg-white/80">PDF</a>`
                      : ""
                  }
                </div>
              </div>
            `
            : "";

          return `
          <div class="apple-card apple-card-interactive p-6 flex flex-col justify-between gap-4 overflow-hidden relative ${!c.active ? "opacity-60" : ""} ${hasPending ? "border-[#ff3b30]/30" : ""}">
            <div class="absolute top-0 inset-x-0 h-1.5" style="background-color: ${esc(c.color || "#0071e3")}"></div>
            <div class="pt-1">
              <div class="flex items-start justify-between gap-2">
                <div>
                  <div class="flex items-center gap-2">
                    ${clientDot(c.color)}
                    <h3 class="text-lg font-semibold tracking-tight text-[#1d1d1f]">${esc(c.name)}</h3>
                  </div>
                  ${c.company_name ? `<div class="text-xs text-[#6e6e73] ml-4.5">${esc(c.company_name)}</div>` : ""}
                </div>
                <span class="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#f5f5f7] text-[#1d1d1f]">
                  Dia ${c.closing_day}
                </span>
              </div>

              ${pendingBlock}

              <div class="mt-3 bg-[#f5f5f7] rounded-2xl p-3.5 space-y-1">
                <div class="flex justify-between text-xs">
                  <span class="text-[#6e6e73]">Próxima cobrança:</span>
                  <span class="font-semibold text-[#1d1d1f]">${fmtDateBR(nb.effective_date)}</span>
                </div>
                ${
                  nb.shifted
                    ? `<div class="text-[11px] text-[#0071e3]">Ajustado de ${fmtDateBR(nb.base_date)} (${esc(nb.shift_reason)})</div>`
                    : `<div class="text-[11px] text-[#86868b]">Cai em dia útil</div>`
                }
              </div>
            </div>

            <div>
              <div class="flex items-center justify-between text-sm mb-3">
                <span class="text-[#6e6e73]">${hasPending ? "Próximo mês (em aberto):" : "Em aberto:"}</span>
                <span class="font-semibold tabular-nums">${fmtBRL(c.open_total)}</span>
              </div>
              <div class="flex items-center gap-2">
                <button onclick="navigate('launch', {clientId: ${c.id}})" class="flex-1 apple-btn-secondary text-xs py-2">+ Lançar</button>
                <button onclick='openClientModal(${JSON.stringify(c)})' class="apple-btn-secondary text-xs px-3 py-2">Editar</button>
                <button onclick="deleteClient(${c.id})" class="p-2 rounded-full hover:bg-[#ff3b30]/10 text-[#ff3b30]" title="Excluir">
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0"/></svg>
                </button>
              </div>
            </div>
          </div>
        `;
        })
        .join("")
    : `<div class="col-span-full apple-card p-12 text-center text-sm text-[#86868b]">Nenhum cliente cadastrado ainda.</div>`;

  return `
    <div class="fade-in space-y-6">
      <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 class="text-3xl font-semibold tracking-tight">Clientes</h1>
          <p class="text-sm text-[#6e6e73] mt-1">Defina o dia base de fechamento de cada cliente. O sistema ajusta automaticamente para o 1º dia útil.</p>
        </div>
        <button onclick="openClientModal()" class="apple-btn-primary text-sm">+ Novo Cliente</button>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">${cards}</div>
    </div>
  `;
}

function openClientModal(client = null) {
  const isEdit = !!client;
  const selectedColor = client?.color || CLIENT_COLORS[state.clients.length % CLIENT_COLORS.length].hex;
  const colorSwatches = CLIENT_COLORS.map(
    (col) => `
      <button type="button" data-color="${col.hex}" onclick="selectClientColor('${col.hex}')"
        title="${col.label}"
        class="cli-color-btn w-8 h-8 rounded-full transition-transform ${
          col.hex === selectedColor ? "ring-2 ring-offset-2 ring-[#1d1d1f] scale-110" : "opacity-80 hover:opacity-100"
        }"
        style="background-color: ${col.hex};">
      </button>
    `
  ).join("");

  openModal(`
    <div class="flex items-center justify-between mb-5">
      <h3 class="text-xl font-semibold tracking-tight">${isEdit ? "Editar Cliente" : "Novo Cliente"}</h3>
      <button onclick="closeModal()" class="p-2 rounded-full hover:bg-black/5 text-[#6e6e73]">✕</button>
    </div>
    <form id="client-modal-form" class="space-y-4">
      <input type="hidden" id="cli-color" value="${esc(selectedColor)}" />
      <div>
        <label class="block text-xs font-medium text-[#6e6e73] mb-2 ml-1">Cor de Identificação</label>
        <div class="flex items-center gap-2.5 flex-wrap">${colorSwatches}</div>
      </div>
      <div>
        <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Nome / Contato *</label>
        <input type="text" id="cli-name" class="apple-input" value="${esc(client?.name || "")}" placeholder="Ex: Maria Silva" required />
      </div>
      <div>
        <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Empresa / Razão Social</label>
        <input type="text" id="cli-company" class="apple-input" value="${esc(client?.company_name || "")}" placeholder="Opcional" />
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">CPF / CNPJ</label>
          <input type="text" id="cli-doc" class="apple-input" value="${esc(client?.document || "")}" placeholder="Opcional" />
        </div>
        <div>
          <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Dia de Fechamento *</label>
          <input type="number" min="1" max="31" id="cli-day" class="apple-input" value="${client?.closing_day || 15}" required />
        </div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">WhatsApp / Telefone</label>
          <input type="text" id="cli-phone" class="apple-input" value="${esc(client?.phone || "")}" placeholder="(00) 00000-0000" />
        </div>
        <div>
          <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">E-mail</label>
          <input type="email" id="cli-email" class="apple-input" value="${esc(client?.email || "")}" placeholder="email@cliente.com" />
        </div>
      </div>
      <div class="flex gap-2 pt-2">
        <button type="button" onclick="closeModal()" class="flex-1 apple-btn-secondary">Cancelar</button>
        <button type="submit" class="flex-1 apple-btn-primary">${isEdit ? "Salvar" : "Cadastrar"}</button>
      </div>
    </form>
  `);

  document.getElementById("client-modal-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = {
      name: document.getElementById("cli-name").value.trim(),
      company_name: document.getElementById("cli-company").value.trim(),
      document: document.getElementById("cli-doc").value.trim(),
      closing_day: parseInt(document.getElementById("cli-day").value, 10),
      color: document.getElementById("cli-color").value,
      phone: document.getElementById("cli-phone").value.trim(),
      email: document.getElementById("cli-email").value.trim(),
      notes: "",
      active: true,
    };
    try {
      if (isEdit) {
        await api(`/api/clients/${client.id}`, { method: "PUT", body: JSON.stringify(payload) });
        showToast("Cliente atualizado!", "success");
      } else {
        await api("/api/clients", { method: "POST", body: JSON.stringify(payload) });
        showToast("Cliente cadastrado!", "success");
      }
      closeModal();
      await loadAllInitial();
      await renderCurrentTab();
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

function selectClientColor(hex) {
  document.getElementById("cli-color").value = hex;
  document.querySelectorAll(".cli-color-btn").forEach((btn) => {
    const active = btn.dataset.color === hex;
    btn.classList.toggle("ring-2", active);
    btn.classList.toggle("ring-offset-2", active);
    btn.classList.toggle("ring-[#1d1d1f]", active);
    btn.classList.toggle("scale-110", active);
    btn.classList.toggle("opacity-80", !active);
  });
}

async function registerClientPayment(clientId, clientName) {
  if (!confirm(`Confirmar recebimento da fatura pendente de ${clientName}?`)) return;
  try {
    await api(`/api/clients/${clientId}/pay-pending`, { method: "POST" });
    showToast(`Pagamento de ${clientName} registrado!`, "success");
    await renderCurrentTab();
  } catch (err) {
    showToast(err.message, "error");
  }
}

async function deleteClient(id) {
  if (!confirm("Excluir este cliente e todo o seu histórico?")) return;
  try {
    await api(`/api/clients/${id}`, { method: "DELETE" });
    showToast("Cliente excluído.", "success");
    await renderCurrentTab();
  } catch (err) {
    showToast(err.message, "error");
  }
}

// ---------------- Products View ----------------
function renderProducts() {
  const cards = state.products.length
    ? state.products
        .map(
          (p) => `
          <div class="apple-card apple-card-interactive p-6 flex flex-col justify-between gap-4">
            <div>
              <div class="flex items-start justify-between gap-2">
                <h3 class="text-lg font-semibold tracking-tight text-[#1d1d1f]">${esc(p.name)}</h3>
                <span class="text-base font-semibold tabular-nums text-[#0071e3]">${fmtBRL(p.default_price)}</span>
              </div>
              ${p.description ? `<p class="text-xs text-[#6e6e73] mt-2">${esc(p.description)}</p>` : ""}
            </div>
            <div class="flex items-center gap-2 pt-2">
              <button onclick='openProductModal(${JSON.stringify(p)})' class="flex-1 apple-btn-secondary text-xs py-2">Editar</button>
              <button onclick="deleteProduct(${p.id})" class="p-2 rounded-full hover:bg-[#ff3b30]/10 text-[#ff3b30]" title="Excluir">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0"/></svg>
              </button>
            </div>
          </div>
        `
        )
        .join("")
    : `<div class="col-span-full apple-card p-12 text-center text-sm text-[#86868b]">Nenhum serviço cadastrado no catálogo.</div>`;

  return `
    <div class="fade-in space-y-6">
      <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 class="text-3xl font-semibold tracking-tight">Catálogo de Serviços</h1>
          <p class="text-sm text-[#6e6e73] mt-1">Deixe seus serviços rotineiros salvos com preço padrão para lançar em segundos.</p>
        </div>
        <button onclick="openProductModal()" class="apple-btn-primary text-sm">+ Novo Serviço</button>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">${cards}</div>
    </div>
  `;
}

function openProductModal(product = null) {
  const isEdit = !!product;
  openModal(`
    <div class="flex items-center justify-between mb-5">
      <h3 class="text-xl font-semibold tracking-tight">${isEdit ? "Editar Serviço" : "Novo Serviço"}</h3>
      <button onclick="closeModal()" class="p-2 rounded-full hover:bg-black/5 text-[#6e6e73]">✕</button>
    </div>
    <form id="product-modal-form" class="space-y-4">
      <div>
        <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Nome do Serviço *</label>
        <input type="text" id="prod-name" class="apple-input" value="${esc(product?.name || "")}" placeholder="Ex: Edição de Reels" required />
      </div>
      <div>
        <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Valor Padrão (R$) *</label>
        <input type="number" step="any" min="0" id="prod-price" class="apple-input" value="${product?.default_price ?? ""}" placeholder="150.00" required />
      </div>
      <div>
        <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Descrição</label>
        <input type="text" id="prod-desc" class="apple-input" value="${esc(product?.description || "")}" placeholder="Opcional" />
      </div>
      <div class="flex gap-2 pt-2">
        <button type="button" onclick="closeModal()" class="flex-1 apple-btn-secondary">Cancelar</button>
        <button type="submit" class="flex-1 apple-btn-primary">${isEdit ? "Salvar" : "Cadastrar"}</button>
      </div>
    </form>
  `);

  document.getElementById("product-modal-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = {
      name: document.getElementById("prod-name").value.trim(),
      default_price: parseFloat(document.getElementById("prod-price").value),
      description: document.getElementById("prod-desc").value.trim(),
      active: true,
    };
    try {
      if (isEdit) {
        await api(`/api/products/${product.id}`, { method: "PUT", body: JSON.stringify(payload) });
        showToast("Serviço atualizado!", "success");
      } else {
        await api("/api/products", { method: "POST", body: JSON.stringify(payload) });
        showToast("Serviço cadastrado!", "success");
      }
      closeModal();
      await loadAllInitial();
      await renderCurrentTab();
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

async function deleteProduct(id) {
  if (!confirm("Remover este serviço do catálogo?")) return;
  try {
    await api(`/api/products/${id}`, { method: "DELETE" });
    showToast("Serviço removido.", "success");
    await renderCurrentTab();
  } catch (err) {
    showToast(err.message, "error");
  }
}

// ---------------- Invoices & Closing View ----------------
function renderInvoices() {
  const clientOptions = state.clients
    .map((c) => `<option value="${c.id}" ${String(c.id) === state.closingClientId ? "selected" : ""}>${esc(c.name)}</option>`)
    .join("");

  const closeProfOptions = [
    `<option value="" ${!state.closingProf ? "selected" : ""}>Todos os profissionais</option>`,
    ...state.professionals.map(
      (pr) => `<option value="${pr.username}" ${pr.username === state.closingProf ? "selected" : ""}>Apenas ${esc(pr.display_name)}</option>`
    ),
  ].join("");

  const reportProfOptions = state.professionals
    .map((pr) => `<option value="${pr.username}">${esc(pr.display_name)}</option>`)
    .join("");

  const p = state.closingPreview;
  const previewItems = p?.entries || [];

  const previewHtml = p
    ? `
      <div class="space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label class="block text-xs font-medium text-[#6e6e73] mb-1 ml-1">Início do Período</label>
            <input type="date" id="close-start" class="apple-input py-2.5 text-sm" value="${p.cycle_start}" />
          </div>
          <div>
            <label class="block text-xs font-medium text-[#6e6e73] mb-1 ml-1">Fim do Período</label>
            <input type="date" id="close-end" class="apple-input py-2.5 text-sm" value="${p.cycle_end}" />
          </div>
          <div>
            <label class="block text-xs font-medium text-[#6e6e73] mb-1 ml-1">Data Útil de Cobrança</label>
            <input type="date" id="close-due" class="apple-input py-2.5 text-sm" value="${p.next_billing.effective_date}" />
          </div>
        </div>

        <label class="inline-flex items-center gap-2 text-xs text-[#6e6e73] cursor-pointer">
          <input type="checkbox" id="close-include-all" ${state.closingIncludeAll ? "checked" : ""} class="rounded accent-[#0071e3]" />
          <span>Incluir todos os lançamentos em aberto deste cliente (mesmo fora das datas acima)</span>
        </label>

        <div class="bg-[#f5f5f7] rounded-2xl p-4">
          ${
            previewItems.length
              ? `
            <div class="divide-y divide-black/[0.06] max-h-60 overflow-y-auto pr-1">
              ${previewItems
                .map(
                  (it) => `
                <div class="py-2.5 flex items-center justify-between gap-2 text-sm">
                  <div class="min-w-0">
                    <div class="font-medium text-[#1d1d1f]">${esc(it.service_name)}</div>
                    <div class="text-xs text-[#86868b]">${fmtDateBR(it.execution_date)} · Qtd ${it.quantity}${it.professional_name ? ` · ${esc(it.professional_name)}` : ""}</div>
                    ${it.notes ? `<div class="text-xs text-[#6e6e73] mt-0.5">${esc(it.notes)}</div>` : ""}
                  </div>
                  <div class="font-semibold tabular-nums shrink-0">${fmtBRL(it.total_price)}</div>
                </div>
              `
                )
                .join("")}
            </div>
            <div class="border-t border-black/10 mt-3 pt-3 flex items-center justify-between">
              <span class="text-sm text-[#6e6e73]">Subtotal (${previewItems.length} itens)</span>
              <span class="text-lg font-semibold tabular-nums">${fmtBRL(p.subtotal)}</span>
            </div>
          `
              : `<div class="text-center py-6 text-sm text-[#86868b]">Nenhum serviço em aberto encontrado para este cliente.</div>`
          }
        </div>

        ${
          previewItems.length
            ? `
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-medium text-[#6e6e73] mb-1 ml-1">Desconto na Fatura (R$)</label>
              <input type="number" step="any" min="0" id="close-discount" class="apple-input py-2.5 text-sm tabular-nums" value="0" />
            </div>
            <div>
              <label class="block text-xs font-medium text-[#6e6e73] mb-1 ml-1">Observação na Fatura</label>
              <input type="text" id="close-notes" class="apple-input py-2.5 text-sm" placeholder="Opcional (sai no PDF)" />
            </div>
          </div>
          <div class="bg-[#f5f5f7] rounded-2xl px-4 py-3 flex items-center justify-between">
            <span class="text-xs font-medium text-[#6e6e73]">Total Final com Desconto</span>
            <span id="close-total-preview" class="text-lg font-semibold tabular-nums text-[#1d1d1f]">${fmtBRL(p.subtotal)}</span>
          </div>
          <button type="button" id="btn-generate-invoice" class="w-full apple-btn-primary py-3.5 text-[15px]">
            Fechar Ciclo e Gerar Relatório PDF
          </button>
        `
            : ""
        }
      </div>
    `
    : `<div class="py-8 text-center text-sm text-[#86868b]">Cadastre um cliente para fechar faturas.</div>`;

  const statusBadge = {
    ABERTA: `<span class="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#0071e3]/10 text-[#0071e3]">Aberta</span>`,
    FECHADA: `<span class="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#ff9f0a]/15 text-[#b45309]">Aguardando Pagamento</span>`,
    PAGA: `<span class="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#34c759]/15 text-[#15803d]">Pago</span>`,
    CANCELADA: `<span class="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#ff3b30]/10 text-[#ff3b30]">Cancelada</span>`,
  };

  const historyHtml = state.invoices.length
    ? state.invoices
        .map(
          (inv) => {
            const invEntriesHtml = (inv.entries || []).length
              ? `
                <div class="mt-3 pt-3 border-t border-black/[0.06] divide-y divide-black/[0.04]">
                  ${inv.entries
                    .map(
                      (e) => `
                      <div class="py-2 flex items-start justify-between gap-3 text-xs">
                        <div class="min-w-0">
                          <div class="font-medium text-[#1d1d1f]">${esc(e.service_name)} <span class="text-[#86868b] font-normal">· ${fmtDateBR(e.execution_date)} (Qtd ${e.quantity})</span></div>
                          ${e.notes ? `<div class="text-[#6e6e73] mt-0.5">${esc(e.notes)}</div>` : ""}
                        </div>
                        <div class="font-semibold tabular-nums text-[#1d1d1f] shrink-0">${fmtBRL(e.total_price)}</div>
                      </div>
                    `
                    )
                    .join("")}
                </div>
              `
              : "";
            return `
        <div class="apple-card p-5 space-y-2">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div class="space-y-1">
              <div class="flex items-center gap-2.5 flex-wrap">
                ${clientDot(inv.client_color)}
                <span class="font-semibold text-[16px]">#${String(inv.id).padStart(4, "0")} · ${esc(inv.client_name)}</span>
                ${statusBadge[inv.status] || ""}
              </div>
              <div class="text-xs text-[#6e6e73]">
                Período: ${fmtDateBR(inv.cycle_start)} a ${fmtDateBR(inv.cycle_end)} · Cobrança: <strong>${fmtDateBR(inv.due_date)}</strong> · ${inv.entries_count} itens
              </div>
              ${inv.notes ? `<div class="text-xs text-[#6e6e73] italic">Obs. Fatura: ${esc(inv.notes)}</div>` : ""}
            </div>
            <div class="flex flex-wrap items-center justify-between sm:justify-end gap-2.5">
              <div class="text-lg font-semibold tabular-nums mr-2">${fmtBRL(inv.total)}</div>
              <a href="/api/invoices/${inv.id}/pdf" target="_blank" class="apple-btn-secondary text-xs px-3.5 py-2">
                📄 PDF
              </a>
              ${
                inv.status !== "PAGA" && inv.status !== "CANCELADA"
                  ? `<button onclick='openInvoiceDiscountModal(${inv.id}, ${inv.subtotal}, ${inv.discount}, ${JSON.stringify(inv.status)})' class="apple-btn-secondary text-xs px-3 py-2">Desconto</button>
                     <button onclick="setInvoiceStatus(${inv.id}, 'PAGA')" class="apple-btn-primary text-xs px-3.5 py-2 bg-[#34c759] hover:bg-[#28b14b]">Confirmar Pago</button>`
                  : ""
              }
              <button onclick="deleteInvoice(${inv.id})" class="p-2 rounded-full hover:bg-[#ff3b30]/10 text-[#ff3b30]" title="Excluir fatura (libera os lançamentos)">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0"/></svg>
              </button>
            </div>
          </div>
          ${invEntriesHtml}
        </div>
      `;
          }
        )
        .join("")
    : `<div class="apple-card p-10 text-center text-sm text-[#86868b]">Nenhuma fatura gerada ainda.</div>`;

  return `
    <div class="fade-in space-y-6">
      <div>
        <h1 class="text-3xl font-semibold tracking-tight">Faturas & Relatórios PDF</h1>
        <p class="text-sm text-[#6e6e73] mt-1">Feche o ciclo do cliente, baixe o relatório em PDF e confirme quando for pago.</p>
      </div>

      <div class="apple-card p-6 space-y-4">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 class="text-lg font-semibold tracking-tight">Fechar Novo Ciclo (Cobrança Cliente)</h2>
          <div class="flex flex-col sm:flex-row gap-2">
            <select id="close-prof-select" class="apple-input sm:w-48 py-2 text-sm">${closeProfOptions}</select>
            ${
              state.clients.length
                ? `<select id="close-client-select" class="apple-input sm:w-56 py-2 text-sm">${clientOptions}</select>`
                : ""
            }
          </div>
        </div>
        ${previewHtml}
      </div>

      <!-- Relatório por Profissional -->
      <div class="apple-card p-6 space-y-4">
        <div>
          <h2 class="text-lg font-semibold tracking-tight">Relatório por Profissional (PDF)</h2>
          <p class="text-xs text-[#6e6e73]">Gere um relatório detalhado em PDF com todos os serviços realizados por profissional.</p>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <label class="block text-xs font-medium text-[#6e6e73] mb-1 ml-1">Profissional</label>
            <select id="rep-prof" class="apple-input py-2.5 text-sm">${reportProfOptions}</select>
          </div>
          <div>
            <label class="block text-xs font-medium text-[#6e6e73] mb-1 ml-1">Mês / Ciclo</label>
            <input type="month" id="rep-month" class="apple-input py-2.5 text-sm" value="${currentYYYYMM()}" />
          </div>
          <div>
            <label class="block text-xs font-medium text-[#6e6e73] mb-1 ml-1">Cliente (Opcional)</label>
            <select id="rep-client" class="apple-input py-2.5 text-sm">
              <option value="">Todos os clientes</option>
              ${state.clients.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}
            </select>
          </div>
          <button type="button" onclick="openProfessionalReportPdf()" class="apple-btn-primary py-2.5 text-sm">
            📄 Gerar PDF Profissional
          </button>
        </div>
      </div>

      <div class="space-y-3">
        <h2 class="text-lg font-semibold tracking-tight px-1">Histórico de Faturas</h2>
        <div class="space-y-3">${historyHtml}</div>
      </div>
    </div>
  `;
}

function bindInvoiceEvents() {
  document.getElementById("close-client-select")?.addEventListener("change", (e) => {
    state.closingClientId = e.target.value;
    renderCurrentTab();
  });

  document.getElementById("close-prof-select")?.addEventListener("change", (e) => {
    state.closingProf = e.target.value;
    renderCurrentTab();
  });

  document.getElementById("close-include-all")?.addEventListener("change", (e) => {
    state.closingIncludeAll = e.target.checked;
    renderCurrentTab();
  });

  for (const id of ["close-start", "close-end"]) {
    document.getElementById(id)?.addEventListener("change", async () => {
      const start = document.getElementById("close-start").value;
      const end = document.getElementById("close-end").value;
      if (!start || !end || start > end) { showToast("Confira as datas do período.", "error"); return; }
      try {
        const q = new URLSearchParams({client_id: state.closingClientId, cycle_start: start, cycle_end: end, include_all_open: String(state.closingIncludeAll)});
        if (state.closingProf) q.set("professional", state.closingProf);
        state.closingPreview = await api(`/api/invoices/preview?${q}`);
        document.getElementById("main-content").innerHTML = renderInvoices();
        bindInvoiceEvents();
      } catch (err) { showToast(err.message, "error"); }
    });
  }

  document.getElementById("close-discount")?.addEventListener("input", (e) => {
    const subtotal = Number(state.closingPreview?.subtotal || 0);
    const disc = parseFloat(e.target.value || "0") || 0;
    const target = document.getElementById("close-total-preview");
    if (target) target.textContent = fmtBRL(Math.max(0, subtotal - disc));
  });

  document.getElementById("btn-generate-invoice")?.addEventListener("click", async () => {
    const p = state.closingPreview;
    if (!p || !p.entries.length) return;
    if (document.getElementById("close-start").value !== p.cycle_start || document.getElementById("close-end").value !== p.cycle_end) {
      showToast("O período foi alterado. Atualize a prévia antes de fechar.", "error");
      return;
    }
    const payload = {
      client_id: parseInt(state.closingClientId, 10),
      reference_month: p.next_billing.reference_month,
      cycle_start: document.getElementById("close-start").value,
      cycle_end: document.getElementById("close-end").value,
      due_date: document.getElementById("close-due").value,
      discount: parseFloat(document.getElementById("close-discount")?.value || "0") || 0,
      professional: state.closingProf || null,
      notes: document.getElementById("close-notes")?.value.trim() || "",
      entry_ids: p.entries.map((e) => e.id),
    };
    try {
      const inv = await api("/api/invoices", { method: "POST", body: JSON.stringify(payload) });
      showToast("Fatura fechada! Abrindo PDF...", "success");
      window.open(`/api/invoices/${inv.id}/pdf`, "_blank");
      await renderCurrentTab();
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

function openProfessionalReportPdf() {
  const prof = document.getElementById("rep-prof")?.value || "user1";
  const month = document.getElementById("rep-month")?.value || "";
  const cli = document.getElementById("rep-client")?.value || "";
  let url = `/api/invoices/professional-report/pdf?professional=${encodeURIComponent(prof)}`;
  if (month) url += `&reference_month=${encodeURIComponent(month)}`;
  if (cli) url += `&client_id=${encodeURIComponent(cli)}`;
  window.open(url, "_blank");
}

async function setInvoiceStatus(id, status) {
  try {
    await api(`/api/invoices/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    });
    showToast(status === "PAGA" ? "Pagamento confirmado!" : "Status atualizado!", "success");
    await renderCurrentTab();
  } catch (err) {
    showToast(err.message, "error");
  }
}

function openInvoiceDiscountModal(id, subtotal, currentDiscount, currentStatus) {
  openModal(`
    <div class="flex items-center justify-between mb-5">
      <h3 class="text-xl font-semibold tracking-tight">Ajustar Desconto</h3>
      <button onclick="closeModal()" class="p-2 rounded-full hover:bg-black/5 text-[#6e6e73]">✕</button>
    </div>
    <form id="inv-disc-form" class="space-y-4">
      <div class="text-xs text-[#6e6e73]">Subtotal da fatura: <strong class="text-[#1d1d1f]">${fmtBRL(subtotal)}</strong></div>
      <div>
        <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Desconto (R$)</label>
        <input type="number" step="any" min="0" id="inv-disc-val" class="apple-input tabular-nums" value="${currentDiscount || 0}" required />
      </div>
      <div class="flex gap-2 pt-2">
        <button type="button" onclick="closeModal()" class="flex-1 apple-btn-secondary">Cancelar</button>
        <button type="submit" class="flex-1 apple-btn-primary">Salvar Desconto</button>
      </div>
    </form>
  `);

  document.getElementById("inv-disc-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api(`/api/invoices/${id}/status`, {
        method: "PATCH",
        body: JSON.stringify({
          status: currentStatus,
          discount: parseFloat(document.getElementById("inv-disc-val").value || "0") || 0,
        }),
      });
      closeModal();
      showToast("Desconto atualizado!", "success");
      await renderCurrentTab();
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

async function deleteInvoice(id) {
  if (!confirm("Excluir esta fatura? Os serviços lançados voltarão para 'Em aberto'.")) return;
  try {
    await api(`/api/invoices/${id}`, { method: "DELETE" });
    showToast("Fatura excluída e lançamentos liberados.", "success");
    await renderCurrentTab();
  } catch (err) {
    showToast(err.message, "error");
  }
}

// ---------------- Settings View ----------------
function renderSettings() {
  const c = state.settings.company || {};
  const holidays = state.settings.custom_holidays || [];

  const holidaysHtml = holidays.length
    ? holidays
        .map(
          (h) => `
          <div class="flex items-center justify-between py-2.5 border-b border-black/[0.05] last:border-0 text-sm">
            <div>
              <span class="font-medium">${fmtDateBR(h.date)}</span>
              <span class="text-[#6e6e73] ml-2">${esc(h.description)}</span>
            </div>
            <button onclick="deleteHoliday(${h.id})" class="text-xs text-[#ff3b30] hover:underline">Remover</button>
          </div>
        `
        )
        .join("")
    : `<div class="text-xs text-[#86868b] py-4 text-center">Nenhum feriado municipal/estadual cadastrado. (Feriados nacionais já são automáticos via BrasilAPI)</div>`;

  return `
    <div class="fade-in space-y-6">
      <div>
        <h1 class="text-3xl font-semibold tracking-tight">Ajustes</h1>
        <p class="text-sm text-[#6e6e73] mt-1">Configure seus dados que aparecem no relatório PDF e feriados locais.</p>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <form id="settings-form" class="apple-card p-6 space-y-4">
          <h2 class="text-lg font-semibold tracking-tight">Dados da Empresa & PIX (PDF)</h2>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-medium text-[#6e6e73] mb-1 ml-1">Nome / Marca</label>
              <input type="text" id="set-company" class="apple-input" value="${esc(c.company_name || "Minha Empresa")}" required />
            </div>
            <div>
              <label class="block text-xs font-medium text-[#6e6e73] mb-1 ml-1">CNPJ (MEI)</label>
              <input type="text" id="set-cnpj" class="apple-input" value="${esc(c.cnpj || "")}" placeholder="00.000.000/0001-00" />
            </div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-medium text-[#6e6e73] mb-1 ml-1">Seu Nome</label>
              <input type="text" id="set-owner" class="apple-input" value="${esc(c.owner_name || "")}" />
            </div>
            <div>
              <label class="block text-xs font-medium text-[#6e6e73] mb-1 ml-1">Telefone / WhatsApp</label>
              <input type="text" id="set-phone" class="apple-input" value="${esc(c.phone || "")}" />
            </div>
          </div>
          <div>
            <label class="block text-xs font-medium text-[#6e6e73] mb-1 ml-1">E-mail</label>
            <input type="email" id="set-email" class="apple-input" value="${esc(c.email || "")}" />
          </div>
          <div>
            <label class="block text-xs font-medium text-[#6e6e73] mb-1 ml-1">Chave PIX</label>
            <input type="text" id="set-pix" class="apple-input" value="${esc(c.pix_key || "")}" placeholder="CNPJ, E-mail ou Aleatória" />
          </div>
          <div>
            <label class="block text-xs font-medium text-[#6e6e73] mb-1 ml-1">Banco / Titular do PIX</label>
            <input type="text" id="set-pix-info" class="apple-input" value="${esc(c.pix_info || "")}" placeholder="Ex: Banco · Titular" />
          </div>
          <div>
            <label class="block text-xs font-medium text-[#6e6e73] mb-1 ml-1">Mensagem de Rodapé do PDF</label>
            <input type="text" id="set-footer" class="apple-input" value="${esc(c.pdf_footer || "")}" />
          </div>
          <button type="submit" class="w-full apple-btn-primary py-3">Salvar Configurações</button>
        </form>

        <div class="apple-card p-6 space-y-4">
          <h2 class="text-lg font-semibold tracking-tight">Feriados Municipais / Extras</h2>
          <p class="text-xs text-[#6e6e73]">Feriados nacionais são carregados automaticamente. Adicione aqui feriados da sua cidade para o cálculo de dia útil.</p>
          <form id="holiday-form" class="flex flex-col sm:flex-row gap-2">
            <input type="date" id="hol-date" class="apple-input sm:w-44 py-2.5 text-sm" required />
            <input type="text" id="hol-desc" class="apple-input flex-1 py-2.5 text-sm" placeholder="Nome do feriado" required />
            <button type="submit" class="apple-btn-primary text-xs px-4 py-2.5">Adicionar</button>
          </form>
          <div>${holidaysHtml}</div>
        </div>
      </div>
    </div>
  `;
}

function bindSettingsEvents() {
  document.getElementById("settings-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("/api/settings", {
        method: "PUT",
        body: JSON.stringify({
          company_name: document.getElementById("set-company").value.trim(),
          cnpj: document.getElementById("set-cnpj").value.trim(),
          owner_name: document.getElementById("set-owner").value.trim(),
          phone: document.getElementById("set-phone").value.trim(),
          email: document.getElementById("set-email").value.trim(),
          pix_key: document.getElementById("set-pix").value.trim(),
          pix_info: document.getElementById("set-pix-info").value.trim(),
          bank_info: "",
          pdf_footer: document.getElementById("set-footer").value.trim(),
        }),
      });
      showToast("Configurações salvas!", "success");
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  document.getElementById("holiday-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("/api/holidays", {
        method: "POST",
        body: JSON.stringify({
          date: document.getElementById("hol-date").value,
          description: document.getElementById("hol-desc").value.trim(),
        }),
      });
      showToast("Feriado adicionado!", "success");
      await renderCurrentTab();
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

async function deleteHoliday(id) {
  await api(`/api/holidays/${id}`, { method: "DELETE" });
  showToast("Feriado removido.", "success");
  await renderCurrentTab();
}

// ---------------- Boot ----------------
(async function boot() {
  try {
    const res = await fetch("/api/auth/me");
    const data = await res.json();
    if (data.authenticated) {
      state.currentUser = { username: data.username, display_name: data.display_name };
      if (data.professionals?.length) state.professionals = data.professionals;
      showApp();
      await loadAllInitial();
      await navigate("dashboard");
    } else {
      showLogin();
    }
  } catch {
    showLogin();
  }
})();
