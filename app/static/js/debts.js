const debtState = {
  month: currentYYYYMM(),
  year: new Date().getFullYear(),
  responsible: "all", // "all" | "user1" | "user2"
  cardId: "",
  cardsOwnerFilter: "all", // "all" | "user1" | "user2"
  selectedCardId: null,
  selectedCardMonth: currentYYYYMM(),
  cardMonthData: null,
  cardsSummaryData: null,
  onlyReimbursable: false,
  cards: [],
  debts: [],
  monthData: null,
  annualData: null,
  reimburseClientId: "",
  reimburseOnlyPending: true,
  cashflowProf: "all",
  cashflowMonth: currentYYYYMM(),
  cashflowYear: new Date().getFullYear(),
  cashflowData: null,
};


window._appCharts = window._appCharts || {};

function mountChart(canvasId, config) {
  if (typeof Chart === "undefined") return;
  const el = document.getElementById(canvasId);
  if (!el) return;
  if (window._appCharts[canvasId]) {
    window._appCharts[canvasId].destroy();
  }
  Chart.defaults.font.family = '"Inter", -apple-system, BlinkMacSystemFont, sans-serif';
  Chart.defaults.color = "#71717a";
  window._appCharts[canvasId] = new Chart(el, config);
}

function renderMonthCardsChart() {
  const d = debtState.monthData;
  if (!d || !d.by_card || !d.by_card.length) return;
  const labels = d.by_card.map((c) => c.card_name);
  const values = d.by_card.map((c) => Number(c.total || 0));
  const colors = d.by_card.map((c) => cardBrandStyle(c.card_name).bg);
  mountChart("month-cards-chart", {
    type: "doughnut",
    data: {
      labels,
      datasets: [{
        data: values,
        backgroundColor: colors,
        borderColor: "#ffffff",
        borderWidth: 2,
        hoverOffset: 6,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "66%",
      animation: { duration: 550, easing: "easeOutQuart" },
      plugins: {
        legend: {
          position: "bottom",
          labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, pointStyle: "circle", padding: 12, font: { size: 11 } },
        },
        tooltip: {
          backgroundColor: "#18181b",
          padding: 10,
          cornerRadius: 8,
          callbacks: { label: (ctx) => ` ${ctx.label}: ${fmtBRL(ctx.parsed)}` },
        },
      },
    },
  });
}

function renderAnnualChart() {
  const a = debtState.annualData;
  if (!a || !a.months) return;
  const labels = a.months.map((m) => fmtMonthLabel(m.month).slice(0, 3));
  mountChart("annual-debts-chart", {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "Fixas",
          data: a.months.map((m) => Number(m.fixed_total || 0)),
          backgroundColor: "#18181b",
          borderRadius: 5,
          barPercentage: 0.65,
        },
        {
          label: "Parceladas",
          data: a.months.map((m) => Number(m.installment_total || 0)),
          backgroundColor: "#3b82f6",
          borderRadius: 5,
          barPercentage: 0.65,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 600, easing: "easeOutQuart" },
      scales: {
        x: { stacked: true, grid: { display: false }, border: { display: false } },
        y: {
          stacked: true,
          grid: { color: "#f4f4f5" },
          border: { display: false },
          ticks: { callback: (v) => "R$ " + Number(v).toLocaleString("pt-BR") },
        },
      },
      plugins: {
        legend: {
          position: "top",
          align: "end",
          labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, pointStyle: "circle", font: { size: 12 } },
        },
        tooltip: {
          backgroundColor: "#18181b",
          padding: 10,
          cornerRadius: 8,
          callbacks: { label: (ctx) => ` ${ctx.dataset.label}: ${fmtBRL(ctx.parsed.y)}` },
        },
      },
    },
  });
}

function renderCashflowChart(cf) {
  if (!cf || !cf.months) return;
  const labels = cf.months.map((m) => fmtMonthLabel(m.month).slice(0, 3));
  mountChart("cashflow-chart", {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "Entradas",
          data: cf.months.map((m) => Number(m.in_total || 0)),
          backgroundColor: "#16a34a",
          borderRadius: 5,
          barPercentage: 0.7,
        },
        {
          label: "Saídas",
          data: cf.months.map((m) => Number(m.out_total || 0)),
          backgroundColor: "#ef4444",
          borderRadius: 5,
          barPercentage: 0.7,
        },
        {
          type: "line",
          label: "Saldo Previsto",
          data: cf.months.map((m) => Number(m.balance_projected || 0)),
          borderColor: "#18181b",
          backgroundColor: "#18181b",
          borderWidth: 2,
          pointRadius: 3,
          tension: 0.3,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 600, easing: "easeOutQuart" },
      scales: {
        x: { grid: { display: false }, border: { display: false } },
        y: {
          grid: { color: "#f4f4f5" },
          border: { display: false },
          ticks: { callback: (v) => "R$ " + Number(v).toLocaleString("pt-BR") },
        },
      },
      plugins: {
        legend: {
          position: "top",
          align: "end",
          labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, pointStyle: "circle", font: { size: 12 } },
        },
        tooltip: {
          backgroundColor: "#18181b",
          padding: 10,
          cornerRadius: 8,
          callbacks: { label: (ctx) => ` ${ctx.dataset.label}: ${fmtBRL(ctx.parsed.y)}` },
        },
      },
    },
  });
}

function respLabel(resp) {
  if (resp === "user2") return "Pessoa 2";
  if (resp === "shared") return "50/50 Casal";
  return "Pessoa 1";
}

function cardBrandStyle(name, fallbackColor = "#5856d6") {
  const n = (name || "").toLowerCase();
  if (n.includes("nubank")) return { bg: "#820ad1", grad: "linear-gradient(135deg, #9b26f0 0%, #6804a8 100%)", text: "#ffffff", abbr: "Nu" };
  if (n.includes("mercado")) return { bg: "#009ee3", grad: "linear-gradient(135deg, #00b2ff 0%, #006fb8 100%)", text: "#ffffff", abbr: "MP" };
  if (n.includes("c&a") || n.includes("cea")) return { bg: "#1d1d1f", grad: "linear-gradient(135deg, #3a3a3c 0%, #141416 100%)", text: "#ffffff", abbr: "C&A" };
  if (n.includes("porto")) return { bg: "#0057a6", grad: "linear-gradient(135deg, #0073d1 0%, #003b73 100%)", text: "#ffffff", abbr: "Porto" };
  if (n.includes("ita")) return { bg: "#ec7000", grad: "linear-gradient(135deg, #ff881a 0%, #c45400 100%)", text: "#ffffff", abbr: "Itaú" };
  if (n.includes("inter")) return { bg: "#ff7a00", grad: "linear-gradient(135deg, #ff922b 0%, #d95f00 100%)", text: "#ffffff", abbr: "Inter" };
  if (n.includes("santander")) return { bg: "#ec0000", grad: "linear-gradient(135deg, #ff2a2a 0%, #b30000 100%)", text: "#ffffff", abbr: "San" };
  if (n.includes("bradesco")) return { bg: "#cc092f", grad: "linear-gradient(135deg, #e61e45 0%, #990421 100%)", text: "#ffffff", abbr: "Brad" };
  return { bg: fallbackColor || "#5856d6", grad: `linear-gradient(135deg, ${fallbackColor || "#5856d6"} 0%, #1d1d1f 140%)`, text: "#ffffff", abbr: (name || "C").slice(0, 3).toUpperCase() };
}

function cardBrandIcon(name, fallbackColor, sizeClass = "w-14 h-9", imageUrl = "") {
  if (imageUrl) {
    return `<img src="${esc(imageUrl)}" alt="${esc(name)}" class="${sizeClass} rounded-lg object-cover shrink-0 shadow-sm border border-black/10 bg-white" />`;
  }
  const st = cardBrandStyle(name, fallbackColor);
  return `
    <div class="${sizeClass} rounded-lg p-1.5 flex flex-col justify-between shrink-0 shadow-sm relative overflow-hidden select-none" style="background:${st.grad};color:${st.text};">
      <div class="flex items-center justify-between">
        <span class="w-2.5 h-2 rounded-[2px] bg-[#f5d06f]/90 border border-black/15 inline-block"></span>
        <span class="text-[8px] font-semibold opacity-80 leading-none">•••</span>
      </div>
      <div class="text-[10px] font-bold tracking-tight leading-none self-end">${esc(st.abbr)}</div>
    </div>
  `;
}

function respBadge(resp) {
  if (resp === "user2") {
    return `<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#ff2d55]/10 text-[#d70015]">Pessoa 2</span>`;
  }
  if (resp === "shared") {
    return `<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#5856d6]/10 text-[#5856d6]">50/50</span>`;
  }
  return `<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#0071e3]/10 text-[#0071e3]">Pessoa 1</span>`;
}

async function navigateDebts(dtab, cardId = null, month = debtState.month) {
  state.debtsTab = dtab;
  if (dtab === "cards") {
    debtState.selectedCardId = cardId;
    if (cardId) debtState.selectedCardMonth = month;
  }
  document.querySelectorAll("#debts-nav .segmented-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.dtab === dtab);
  });
  await renderDebtsModule();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function renderDebtsModule() {
  const container = document.getElementById("main-content");
  try {
    const cardMonth = state.debtsTab === "cards" ? debtState.selectedCardMonth : debtState.month;
    debtState.cards = await api(`/api/cards?month=${encodeURIComponent(cardMonth)}`);
    if (state.debtsTab === "month") {
      const q = new URLSearchParams({
        month: debtState.month,
        responsible: debtState.responsible,
        only_reimbursable: String(debtState.onlyReimbursable),
      });
      if (debtState.cardId) q.set("card_id", debtState.cardId);
      debtState.monthData = await api(`/api/debts/month?${q.toString()}`);
      container.innerHTML = renderDebtsMonth();
      renderMonthCardsChart();
    } else if (state.debtsTab === "fixed") {
      debtState.monthData = await api(`/api/debts/month?month=${debtState.month}`);
      container.innerHTML = renderFixedDebts();
    } else if (state.debtsTab === "annual") {
      const q = new URLSearchParams({
        year: String(debtState.year),
        responsible: debtState.responsible,
      });
      if (debtState.cardId) q.set("card_id", debtState.cardId);
      debtState.annualData = await api(`/api/debts/annual?${q.toString()}`);
      container.innerHTML = renderDebtsAnnual();
      renderAnnualChart();
    } else if (state.debtsTab === "list") {
      debtState.debts = await api("/api/debts");
      container.innerHTML = renderDebtsList();
    } else if (state.debtsTab === "cards") {
      if (debtState.selectedCardId) {
        const cardExists = debtState.cards.some((c) => c.id === debtState.selectedCardId);
        if (!cardExists) {
          debtState.selectedCardId = null;
        } else {
          debtState.debts = await api("/api/debts");
          debtState.cardMonthData = await api(
            `/api/debts/month?month=${debtState.selectedCardMonth}&card_id=${debtState.selectedCardId}`
          );
          container.innerHTML = renderCardDetailView();
        }
      }
      if (!debtState.selectedCardId) {
        const q = new URLSearchParams({
          month: debtState.selectedCardMonth,
          responsible: debtState.cardsOwnerFilter,
        });
        debtState.cardsSummaryData = await api(`/api/debts/month?${q.toString()}`);
        container.innerHTML = renderCardsView();
      }
    } else if (state.debtsTab === "reimburse") {
      debtState.monthData = await api(`/api/debts/month?month=${debtState.month}&only_reimbursable=true`);
      container.innerHTML = renderReimbursementsView();
    }
  } catch (err) {
    if (err.message !== "Não autenticado") showToast(err.message, "error");
  }
}

function shiftDebtMonth(delta) {
  debtState.month = shiftYYYYMM(debtState.month, delta);
  renderDebtsModule();
}

function setDebtFilter(key, val) {
  debtState[key] = val;
  renderDebtsModule();
}

// ---------------- Dívidas: Mês Atual ----------------
function renderDebtsMonth() {
  const d = debtState.monthData;
  const s = d.summary;

  const cardOptions = [
    `<option value="">Todos os cartões</option>`,
    ...debtState.cards.map(
      (c) => `<option value="${c.id}" ${String(c.id) === String(debtState.cardId) ? "selected" : ""}>${esc(c.name)} (${esc(c.owner_name)})</option>`
    ),
  ].join("");

  const cardsSummaryHtml = d.by_card.length
    ? d.by_card
        .map(
          (c) => `
          <div class="bg-[#f5f5f7] rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              ${cardBrandIcon(c.card_name, "#5856d6", "w-14 h-9", c.card_image_url)}
              <div class="min-w-0">
                <div class="text-sm font-semibold text-[#1d1d1f] truncate">${esc(c.card_name)} <span class="text-xs font-normal text-[#6e6e73]">· ${esc(c.card_owner_name)}</span></div>
                <div class="text-[11px] text-[#86868b] mt-0.5">${c.count} lançamentos · Pessoa 1 ${fmtBRL(c.user1_total)} · Pessoa 2 ${fmtBRL(c.user2_total)}</div>
              </div>
            </div>
            <div class="flex flex-wrap items-center gap-2.5">
              <div class="text-right">
                <div class="text-xs text-[#71717a]">Fatura total: <span class="font-semibold text-[#09090b] tabular-nums">${fmtBRL(c.total)}</span></div>
                ${
                  Number(c.reimbursable_total || 0) > 0
                    ? `<div class="text-[11px] font-medium text-[#15803d] tabular-nums">Fatura − reembolso: ${fmtBRL(c.net_total ?? Math.max(0, c.total - c.reimbursable_total))}</div>`
                    : ""
                }
              </div>
              <button class="apple-btn-secondary text-xs" onclick="navigateDebts('cards', ${c.card_id}, '${d.month}')">${c.paid ? "Fatura paga" : "Ver fatura"}</button>
            </div>
          </div>
        `
        )
        .join("")
    : `<div class="text-xs text-[#86868b] py-3 text-center">Nenhuma despesa em cartão neste mês.</div>`;

  const itemsHtml = d.items.length
    ? d.items
        .map((it) => {
          const cardTag = it.card_name
            ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#5856d6]/10 text-[#5856d6]">💳 ${esc(it.card_name)} (${esc(it.card_owner_name)})</span>`
            : `<span class="px-2 py-0.5 rounded-full text-[10px] font-medium bg-black/5 text-[#6e6e73]">Boleto / PIX</span>`;
          const reimbTag = it.is_reimbursable
            ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                it.reimbursed ? "bg-[#34c759]/15 text-[#15803d]" : "bg-[#ff9f0a]/15 text-[#b45309]"
              }">${it.reimbursed ? "Reembolsado" : "Reembolso"}: ${esc(it.reimburse_client_name || it.reimburse_payer_name || "Cliente")}</span>`
            : "";
          const typeTag =
            it.debt_type === "FIXED"
              ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-medium bg-black/5 text-[#6e6e73]">Fixa</span>`
              : `<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#0071e3]/10 text-[#0071e3]">Parcela ${it.installment_label}</span>`;

          const displayVal =
            debtState.responsible === "user1"
              ? it.user1_share
              : debtState.responsible === "user2"
              ? it.user2_share
              : it.amount;

          return `
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3.5 border-b border-black/[0.05] last:border-0 ${it.paid ? "opacity-60" : ""}">
              <div class="min-w-0 space-y-1">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="font-semibold text-[15px] text-[#1d1d1f] ${it.paid ? "line-through" : ""}">${esc(it.description)}</span>
                  ${respBadge(it.responsible)}
                  ${typeTag}
                  ${cardTag}
                  ${reimbTag}
                </div>
                <div class="text-xs text-[#6e6e73]">
                  Vence em ${fmtDateBR(it.due_date)}${it.paid_at ? ` · Pago em ${fmtDateBR(it.paid_at)}` : ""}${it.reason ? ` · Motivo: ${esc(it.reason)}` : ""}
                </div>
              </div>
              <div class="flex items-center justify-between sm:justify-end gap-2.5">
                <div class="text-base font-semibold tabular-nums mr-1">${fmtBRL(displayVal)}</div>
                ${debtPaymentButton(it, d.month)}
                <button onclick="openEditDebtById(${it.debt_id})" class="p-2 rounded-full hover:bg-black/5 text-[#6e6e73]" title="Editar">
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L6.832 19.82a4.5 4.5 0 01-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 011.13-1.897L16.863 4.487zm0 0L19.5 7.125"/></svg>
                </button>
              </div>
            </div>
          `;
        })
        .join("")
    : `<div class="py-10 text-center text-sm text-[#86868b]">Nenhuma dívida para este filtro em ${fmtMonthLabel(d.month)}.</div>`;

  return `
    <div class="fade-in space-y-6">
      <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 class="text-3xl font-semibold tracking-tight">Dívidas & Cartões</h1>
          <p class="text-sm text-[#6e6e73] mt-1">Controle de dívidas fixas, parcelamentos, cartões e reembolsos.</p>
        </div>
        <div class="flex gap-2">
          <button onclick="openCardModal()" class="apple-btn-secondary text-sm">+ Cartão</button>
          <button onclick="openDebtModal()" class="apple-btn-primary text-sm">+ Nova Dívida</button>
        </div>
      </div>

      <!-- Month Navigator & Filters -->
      <div class="apple-card p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div class="flex items-center gap-2">
          <button onclick="shiftDebtMonth(-1)" class="px-3.5 py-2 rounded-xl bg-[#f5f5f7] font-semibold hover:bg-black/10">‹</button>
          <div class="px-4 py-2 rounded-xl bg-[#f5f5f7] text-sm font-semibold min-w-[120px] text-center">${fmtMonthLabel(d.month)}</div>
          <button onclick="shiftDebtMonth(1)" class="px-3.5 py-2 rounded-xl bg-[#f5f5f7] font-semibold hover:bg-black/10">›</button>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <div class="segmented-control">
            <button onclick="setDebtFilter('responsible', 'all')" class="segmented-item ${debtState.responsible === "all" ? "active" : ""}">Todos</button>
            <button onclick="setDebtFilter('responsible', 'user1')" class="segmented-item ${debtState.responsible === "user1" ? "active" : ""}">Pessoa 1</button>
            <button onclick="setDebtFilter('responsible', 'user2')" class="segmented-item ${debtState.responsible === "user2" ? "active" : ""}">Pessoa 2</button>
          </div>
          <select onchange="setDebtFilter('cardId', this.value)" class="apple-input w-auto py-2 text-xs">
            ${cardOptions}
          </select>
          <label class="inline-flex items-center gap-1.5 text-xs text-[#6e6e73] bg-[#f5f5f7] px-3 py-2 rounded-xl cursor-pointer">
            <input type="checkbox" ${debtState.onlyReimbursable ? "checked" : ""} onchange="setDebtFilter('onlyReimbursable', this.checked)" class="accent-[#0071e3]" />
            <span>Só reembolsáveis</span>
          </label>
        </div>
      </div>

      <!-- Summary Cards -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div class="apple-card p-5">
          <div class="text-xs font-medium text-[#86868b]">Total do Mês</div>
          <div class="text-2xl font-semibold tabular-nums mt-1 text-[#1d1d1f]">${fmtBRL(s.total)}</div>
          <div class="text-[11px] text-[#6e6e73] mt-1">Fixas: ${fmtBRL(s.fixed_total)} · Parc: ${fmtBRL(s.installment_total)}</div>
        </div>
        <div class="apple-card p-5">
          <div class="text-xs font-medium text-[#86868b]">Pessoa 1 (Mês)</div>
          <div class="text-2xl font-semibold tabular-nums mt-1 text-[#0071e3]">${fmtBRL(s.user1_total)}</div>
          <div class="text-[11px] text-[#6e6e73] mt-1">Falta pagar (geral): ${fmtBRL(s.unpaid_total)}</div>
        </div>
        <div class="apple-card p-5">
          <div class="text-xs font-medium text-[#86868b]">Pessoa 2 (Mês)</div>
          <div class="text-2xl font-semibold tabular-nums mt-1 text-[#ff2d55]">${fmtBRL(s.user2_total)}</div>
          <div class="text-[11px] text-[#6e6e73] mt-1">Já pago (geral): ${fmtBRL(s.paid_total)}</div>
        </div>
        <div class="apple-card p-5">
          <div class="text-xs font-medium text-[#86868b]">Reembolsável</div>
          <div class="text-2xl font-semibold tabular-nums mt-1 text-[#d97706]">${fmtBRL(s.reimbursable_total)}</div>
          <div class="text-[11px] text-[#6e6e73] mt-1">Custo próprio líquido: ${fmtBRL(s.net_own_cost)}</div>
        </div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div class="lg:col-span-2 apple-card p-6">
          <h2 class="text-lg font-semibold tracking-tight mb-3">Contas de ${fmtMonthLabel(d.month)}</h2>
          <div>${itemsHtml}</div>
        </div>
        <div class="apple-card p-6 space-y-3">
          <h2 class="text-lg font-semibold tracking-tight">Faturas por Cartão</h2>
          ${d.by_card.length ? `<div class="h-52 pt-1 pb-2"><canvas id="month-cards-chart"></canvas></div>` : ""}
          <div class="space-y-2.5">${cardsSummaryHtml}</div>
        </div>
      </div>
    </div>
  `;
}

function renderFixedDebts() {
  const month = debtState.monthData.month;
  const items = debtState.monthData.items.filter(item => item.debt_type === "FIXED");
  const total = items.reduce((sum, item) => sum + Math.round(Number(item.amount) * 100), 0) / 100;
  const paid = items.filter(item => item.paid)
    .reduce((sum, item) => sum + Math.round(Number(item.paid_amount ?? item.amount) * 100), 0) / 100;
  const pending = items.filter(item => !item.paid)
    .reduce((sum, item) => sum + Math.round(Number(item.amount) * 100), 0) / 100;
  const cards = items.map(item => `
    <div class="apple-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
      <div class="min-w-0"><div class="font-semibold text-[#1d1d1f]">${esc(item.description)}</div>
        <div class="text-xs text-[#6e6e73] mt-1">${respLabel(item.responsible)} · Vence em ${fmtDateBR(item.due_date)}${item.reason ? ` · ${esc(item.reason)}` : ""}</div>
        ${item.paid ? `<div class="text-sm font-medium text-[#15803d] mt-1">Pago${item.paid_at ? ` em ${fmtDateBR(item.paid_at)}` : ""}</div>` : ""}
      </div>
      <div class="flex items-center gap-2 flex-wrap"><span class="font-semibold tabular-nums text-lg">${fmtBRL(item.paid_amount ?? item.amount)}</span>
        ${debtPaymentButton(item, month)}
        <button class="apple-btn-secondary text-xs" onclick="openEditDebtById(${item.debt_id})">Editar</button></div>
    </div>`).join("");
  return `<div class="fade-in space-y-5">
    <div class="flex flex-wrap items-end justify-between gap-3"><div><h1 class="text-3xl font-semibold">Contas Fixas</h1><p class="text-sm text-[#6e6e73] mt-1">Despesas que se repetem todos os meses.</p></div>
      <button class="apple-btn-primary text-sm" onclick="openDebtModal(null, null, 'FIXED')">+ Conta fixa</button></div>
    <div class="flex items-center gap-2"><button class="apple-btn-secondary" onclick="shiftDebtMonth(-1)">‹</button><span class="font-semibold">${fmtMonthLabel(month)}</span><button class="apple-btn-secondary" onclick="shiftDebtMonth(1)">›</button></div>
    <div class="apple-card p-5"><div class="text-sm text-[#6e6e73]">Total previsto</div><div class="text-2xl font-semibold tabular-nums mt-1">${fmtBRL(total)}</div>
      <div class="flex flex-wrap gap-x-5 gap-y-1 text-sm mt-2"><span class="text-[#15803d]">Já pago ${fmtBRL(paid)}</span><span>Em aberto ${fmtBRL(pending)}</span></div></div>
    <div class="space-y-3">${cards || '<div class="apple-card p-6 text-sm text-[#6e6e73]">Nenhuma conta fixa neste mês.</div>'}</div></div>`;
}

// ---------------- Dívidas: Planejamento Anual ----------------
function renderDebtsAnnual() {
  const a = debtState.annualData;
  const cardOptions = [
    `<option value="">Todos os cartões</option>`,
    ...debtState.cards.map(
      (c) => `<option value="${c.id}" ${String(c.id) === String(debtState.cardId) ? "selected" : ""}>${esc(c.name)} (${esc(c.owner_name)})</option>`
    ),
  ].join("");

  const monthsGrid = a.months
    .map(
      (m) => `
      <div onclick="debtState.month='${m.month}'; navigateDebts('month')" class="apple-card apple-card-interactive p-4 cursor-pointer">
        <div class="flex items-center justify-between mb-2">
          <span class="font-semibold text-sm">${fmtMonthLabel(m.month)}</span>
          <span class="font-bold text-base tabular-nums text-[#1d1d1f]">${fmtBRL(m.total)}</span>
        </div>
        <div class="space-y-1.5 text-xs text-[#6e6e73]">
          <div class="flex justify-between"><span>Fixas:</span><span class="tabular-nums">${fmtBRL(m.fixed_total)}</span></div>
          <div class="flex justify-between"><span>Parceladas:</span><span class="tabular-nums text-[#0071e3]">${fmtBRL(m.installment_total)}</span></div>
          <div class="border-t border-black/[0.05] pt-1.5 mt-1 space-y-1">
            <div class="flex justify-between items-center"><span class="flex items-center gap-1.5"><span class="w-1.5 h-1.5 rounded-full bg-[#0071e3]"></span>Pessoa 1:</span><span class="tabular-nums font-medium text-[#1d1d1f]">${fmtBRL(m.user1_total)}</span></div>
            <div class="flex justify-between items-center"><span class="flex items-center gap-1.5"><span class="w-1.5 h-1.5 rounded-full bg-[#ff2d55]"></span>Pessoa 2:</span><span class="tabular-nums font-medium text-[#1d1d1f]">${fmtBRL(m.user2_total)}</span></div>
          </div>
        </div>
      </div>
    `
    )
    .join("");

  const radarHtml = a.relief_radar.length
    ? a.relief_radar
        .map(
          (r) => `
          <div class="flex items-center justify-between py-2.5 border-b border-black/[0.05] last:border-0 text-sm">
            <div>
              <span class="font-semibold">${fmtMonthLabel(r.month)}</span>
              <span class="text-xs text-[#6e6e73] ml-2">${r.items.map((x) => esc(x.description)).join(", ")}</span>
            </div>
            <span class="text-xs font-semibold text-[#15803d] bg-[#34c759]/15 px-2.5 py-1 rounded-full">
              Libera ${fmtBRL(r.freed_amount)}/mês
            </span>
          </div>
        `
        )
        .join("")
    : `<div class="text-xs text-[#86868b] py-4 text-center">Nenhum parcelamento termina em ${a.year}.</div>`;

  return `
    <div class="fade-in space-y-6">
      <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 class="text-3xl font-semibold tracking-tight">Planejamento Anual (${a.year})</h1>
          <p class="text-sm text-[#6e6e73] mt-1">Projeção de 12 meses de dívidas fixas e parceladas. Clique em qualquer mês para detalhar.</p>
        </div>
        <div class="flex items-center gap-2">
          <button onclick="debtState.year--; renderDebtsModule()" class="px-3.5 py-2 rounded-xl bg-white shadow-sm font-semibold">‹</button>
          <span class="px-4 py-2 rounded-xl bg-white shadow-sm text-sm font-semibold">${a.year}</span>
          <button onclick="debtState.year++; renderDebtsModule()" class="px-3.5 py-2 rounded-xl bg-white shadow-sm font-semibold">›</button>
        </div>
      </div>

      <div class="apple-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-2">
          <div class="segmented-control">
            <button onclick="setDebtFilter('responsible', 'all')" class="segmented-item ${debtState.responsible === "all" ? "active" : ""}">Todos</button>
            <button onclick="setDebtFilter('responsible', 'user1')" class="segmented-item ${debtState.responsible === "user1" ? "active" : ""}">Pessoa 1</button>
            <button onclick="setDebtFilter('responsible', 'user2')" class="segmented-item ${debtState.responsible === "user2" ? "active" : ""}">Pessoa 2</button>
          </div>
          <select onchange="setDebtFilter('cardId', this.value)" class="apple-input w-auto py-2 text-xs">
            ${cardOptions}
          </select>
        </div>
        <div class="text-sm">
          <span class="text-[#6e6e73]">Total previsto em ${a.year}:</span>
          <strong class="text-lg tabular-nums ml-1">${fmtBRL(a.annual_summary.total)}</strong>
        </div>
      </div>

      <div class="apple-card p-6">
        <div class="flex items-center justify-between mb-3">
          <h2 class="text-base font-semibold">Evolução Mensal (${a.year})</h2>
          <span class="text-xs text-[#71717a]">Fixas vs. Parceladas</span>
        </div>
        <div class="h-64"><canvas id="annual-debts-chart"></canvas></div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        ${monthsGrid}
      </div>

      <div class="apple-card p-6">
        <h2 class="text-lg font-semibold tracking-tight mb-2">Radar de Alívio ("Quando acaba?")</h2>
        <p class="text-xs text-[#6e6e73] mb-3">Últimas parcelas previstas em ${a.year} e quanto de orçamento livre passa a sobrar no mês seguinte:</p>
        <div>${radarHtml}</div>
      </div>
    </div>
  `;
}

// ---------------- Dívidas: Lista Geral ----------------
function renderDebtsList() {
  const rows = debtState.debts.length
    ? debtState.debts
        .map(
          (d) => `
          <div class="apple-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div class="space-y-1">
              <div class="flex items-center gap-2 flex-wrap">
                <span class="font-semibold text-base">${esc(d.description)}</span>
                ${respBadge(d.responsible)}
                <span class="px-2 py-0.5 rounded-full text-[10px] font-medium bg-black/5 text-[#6e6e73]">
                  ${d.debt_type === "FIXED" ? "Fixa mensal" : `${d.starting_installment}/${d.total_installments}x (até ${fmtMonthLabel(d.end_month)})`}
                </span>
                ${d.card_name ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#5856d6]/10 text-[#5856d6]">💳 ${esc(d.card_name)} (${esc(d.card_owner_name)})</span>` : ""}
              </div>
              <div class="text-xs text-[#6e6e73]">
                Início: ${fmtMonthLabel(d.start_month)} · Dia programado: ${d.due_day}${d.reason ? ` · Motivo: ${esc(d.reason)}` : ""}
              </div>
            </div>
            <div class="flex items-center justify-between sm:justify-end gap-3">
              <span class="text-lg font-semibold tabular-nums">${fmtBRL(d.amount)}/mês</span>
              <button onclick='openDebtModal(${JSON.stringify(d)})' class="apple-btn-secondary text-xs px-3 py-2">Editar</button>
              <button onclick="deleteDebt(${d.id})" class="p-2 rounded-full hover:bg-[#ff3b30]/10 text-[#ff3b30]" title="Excluir">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0"/></svg>
              </button>
            </div>
          </div>
        `
        )
        .join("")
    : `<div class="apple-card p-10 text-center text-sm text-[#86868b]">Nenhuma dívida cadastrada ainda.</div>`;

  return `
    <div class="fade-in space-y-6">
      <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 class="text-3xl font-semibold tracking-tight">Todas as Dívidas</h1>
          <p class="text-sm text-[#6e6e73] mt-1">Gerencie seus gastos fixos e parcelamentos cadastrados.</p>
        </div>
        <button onclick="openDebtModal()" class="apple-btn-primary text-sm">+ Nova Dívida</button>
      </div>
      <div class="space-y-3">${rows}</div>
    </div>
  `;
}

// ---------------- Cartões ----------------
function renderCardsView() {
  const byCardList = debtState.cardsSummaryData?.by_card || [];
  const byCardMap = {};
  let cardsTotal = 0;
  let cardsReimb = 0;
  let cardsUser1 = 0;
  let cardsUser2 = 0;
  let cardsCount = 0;

  for (const item of byCardList) {
    byCardMap[String(item.card_id)] = item;
    cardsTotal += Number(item.total || 0);
    cardsReimb += Number(item.reimbursable_total || 0);
    cardsUser1 += Number(item.user1_total || 0);
    cardsUser2 += Number(item.user2_total || 0);
    cardsCount += Number(item.count || 0);
  }
  const cardsNet = Math.max(0, cardsTotal - cardsReimb);

  const respFilter = debtState.cardsOwnerFilter;
  const filteredCards = debtState.cards.filter((c) => {
    if (respFilter === "all") return true;
    const hasRespItems = (byCardMap[String(c.id)]?.count || 0) > 0;
    return c.owner === respFilter || hasRespItems;
  });

  // Sort cards with highest amount in the selected month first
  const sortedCards = [...filteredCards].sort((a, b) => {
    const ta = Number(byCardMap[String(a.id)]?.total || 0);
    const tb = Number(byCardMap[String(b.id)]?.total || 0);
    return tb - ta || a.name.localeCompare(b.name);
  });

  const respTitleSuffix =
    respFilter === "user1" ? " · Pessoa 1" : respFilter === "user2" ? " · Pessoa 2" : "";

  const cardsHtml = sortedCards.length
    ? sortedCards
        .map((c) => {
          const st = cardBrandStyle(c.name, c.color);
          const stat = byCardMap[String(c.id)] || {
            total: 0,
            reimbursable_total: 0,
            net_total: 0,
            user1_total: 0,
            user2_total: 0,
            count: 0,
            paid: false,
          };
          const hasReimb = Number(stat.reimbursable_total || 0) > 0;
          const netVal = stat.net_total ?? Math.max(0, Number(stat.total || 0) - Number(stat.reimbursable_total || 0));
          const paidBadge =
            stat.count > 0 && stat.paid
              ? `<span class="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[#16a34a]/12 text-[#15803d]">✓ Paga</span>`
              : "";

          return `
          <div onclick="openCardDetail(${c.id})" class="apple-card apple-card-interactive p-5 flex flex-col justify-between gap-4 relative overflow-hidden cursor-pointer">
            <div class="absolute top-0 inset-x-0 h-1" style="background-color: ${st.bg}"></div>
            <div class="pt-0.5 flex items-start justify-between gap-3">
              <div class="flex items-center gap-3 min-w-0">
                ${cardBrandIcon(c.name, c.color, "w-14 h-9", c.image_url)}
                <div class="min-w-0">
                  <h3 class="text-base font-semibold leading-tight truncate">${esc(c.name)}</h3>
                  <p class="text-xs text-[#71717a] mt-0.5">Titular: <strong>${esc(c.owner_name)}</strong></p>
                </div>
              </div>
              <span class="px-2 py-1 rounded-md text-[11px] font-medium bg-zinc-100 text-zinc-700 border border-zinc-200/80 shrink-0">Vence dia ${c.due_day}</span>
            </div>

            <div class="bg-zinc-50/90 border border-zinc-200/80 rounded-lg p-3.5 flex items-center justify-between gap-2">
              <div>
                <div class="text-[11px] font-medium text-[#71717a]">${respFilter === "all" ? "Fatura do mês" : `Parte ${respLabel(respFilter)}`}</div>
                <div class="text-xl font-bold tabular-nums text-[#09090b] mt-0.5">${fmtBRL(stat.total)}</div>
                ${
                  hasReimb
                    ? `<div class="text-[11px] font-semibold text-[#15803d] tabular-nums mt-0.5">Fatura − reembolso: ${fmtBRL(netVal)}</div>`
                    : ""
                }
              </div>
              <div class="text-right space-y-1">
                ${paidBadge}
                <div class="text-[11px] text-[#71717a] tabular-nums">${stat.count} ${stat.count === 1 ? "item" : "itens"}</div>
              </div>
            </div>

            <div class="flex items-center justify-between gap-2" onclick="event.stopPropagation()">
              <button onclick="openCardDetail(${c.id})" class="apple-btn-primary text-xs py-2 px-3.5">Ver Fatura</button>
              <div class="flex gap-1.5">
                <button onclick='openCardModal(${JSON.stringify(c)})' class="apple-btn-secondary text-xs py-2 px-3">Editar</button>
                <button onclick="deleteCard(${c.id})" class="p-2 rounded-lg hover:bg-[#ef4444]/10 text-[#ef4444]" title="Excluir">✕</button>
              </div>
            </div>
          </div>
        `;
        })
        .join("")
    : `<div class="col-span-full apple-card p-10 text-center text-sm text-[#71717a]">Nenhum cartão com lançamentos encontrado para este filtro.</div>`;

  return `
    <div class="fade-in space-y-6">
      <div class="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 class="text-3xl font-semibold tracking-tight">Cartões de Crédito</h1>
          <p class="text-sm text-[#71717a] mt-1">Dívidas exclusivas de cartões em <strong>${fmtMonthLabel(debtState.selectedCardMonth)}</strong>${respTitleSuffix}.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2.5">
          <div class="flex items-center bg-white rounded-lg border border-zinc-200 p-0.5 shadow-sm">
            <button onclick="shiftCardMonth(-1)" class="w-8 h-8 rounded-md hover:bg-zinc-100 flex items-center justify-center text-sm font-medium">‹</button>
            <input type="month" value="${debtState.selectedCardMonth}" onchange="debtState.selectedCardMonth=this.value; renderDebtsModule()" class="px-2 text-xs sm:text-sm font-medium bg-transparent outline-none" />
            <button onclick="shiftCardMonth(1)" class="w-8 h-8 rounded-md hover:bg-zinc-100 flex items-center justify-center text-sm font-medium">›</button>
          </div>
          <div class="flex items-center gap-1.5">
            <span class="text-xs font-medium text-[#71717a] hidden sm:inline">Responsável:</span>
            <div class="segmented-control">
              <button onclick="debtState.cardsOwnerFilter='all'; renderDebtsModule()" class="segmented-item ${respFilter === "all" ? "active" : ""}">Todos</button>
              <button onclick="debtState.cardsOwnerFilter='user1'; renderDebtsModule()" class="segmented-item ${respFilter === "user1" ? "active" : ""}">Pessoa 1</button>
              <button onclick="debtState.cardsOwnerFilter='user2'; renderDebtsModule()" class="segmented-item ${respFilter === "user2" ? "active" : ""}">Pessoa 2</button>
            </div>
          </div>
          <button onclick="openCardModal()" class="apple-btn-primary text-xs sm:text-sm">+ Novo Cartão</button>
        </div>
      </div>

      <!-- Resumo Geral Só de Cartões -->
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div class="apple-card p-5">
          <div class="text-xs font-medium text-[#71717a]">Total só Cartões (${fmtMonthLabel(debtState.selectedCardMonth)}${respTitleSuffix})</div>
          <div class="text-2xl font-bold tabular-nums mt-1 text-[#09090b]">${fmtBRL(cardsTotal)}</div>
          ${
            cardsReimb > 0
              ? `<div class="text-xs font-semibold text-[#15803d] tabular-nums mt-1">Faturas − reembolso: ${fmtBRL(cardsNet)}</div>`
              : `<div class="text-[11px] text-[#71717a] mt-1">${cardsCount} lançamentos somando ${byCardList.length} ${byCardList.length === 1 ? "cartão ativo" : "cartões ativos"}</div>`
          }
        </div>
        <div class="apple-card p-5 ${respFilter === "user2" ? "opacity-50" : ""}">
          <div class="text-xs font-medium text-[#71717a]">Dívidas de Cartão · Pessoa 1</div>
          <div class="text-2xl font-semibold tabular-nums mt-1 text-[#0071e3]">${fmtBRL(respFilter === "user2" ? 0 : cardsUser1)}</div>
          <div class="text-[11px] text-[#71717a] mt-1">Soma da parte do Pessoa 1 nos cartões</div>
        </div>
        <div class="apple-card p-5 ${respFilter === "user1" ? "opacity-50" : ""}">
          <div class="text-xs font-medium text-[#71717a]">Dívidas de Cartão · Pessoa 2</div>
          <div class="text-2xl font-semibold tabular-nums mt-1 text-[#e11d48]">${fmtBRL(respFilter === "user1" ? 0 : cardsUser2)}</div>
          <div class="text-[11px] text-[#71717a] mt-1">Soma da parte da Pessoa 2 nos cartões</div>
        </div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">${cardsHtml}</div>
    </div>
  `;
}


function openCardDetail(cardId) {
  debtState.selectedCardId = cardId;
  renderDebtsModule();
}

function shiftCardMonth(delta) {
  debtState.selectedCardMonth = shiftYYYYMM(debtState.selectedCardMonth, delta);
  renderDebtsModule();
}

function renderCardDetailView() {
  const card = debtState.cards.find((c) => c.id === debtState.selectedCardId);
  if (!card) return renderCardsView();

  const d = debtState.cardMonthData || { summary: { total: 0, user1_total: 0, user2_total: 0 }, items: [] };
  const s = d.summary || {};
  const st = cardBrandStyle(card.name, card.color);
  const payment = d.card_payment;
  const legacyPayment = d.has_legacy_card_payments;

  const itemsHtml = d.items.length
    ? d.items
        .map((it) => {
          const fullDebt = debtState.debts.find((x) => x.id === it.debt_id);
          const debtJson = fullDebt ? JSON.stringify(fullDebt).replace(/'/g, "&#39;") : "null";
          const instBadge =
            it.debt_type === "FIXED"
              ? `<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#f5f5f7] text-[#6e6e73]">Fixa</span>`
              : `<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#5856d6]/10 text-[#5856d6] tabular-nums">Parcela ${esc(it.installment_label)}</span>`;
          const reimbTag = it.is_reimbursable
            ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                it.reimbursed ? "bg-[#34c759]/15 text-[#15803d]" : "bg-[#ff9f0a]/15 text-[#b45309]"
              }">${it.reimbursed ? "Reembolsado" : "Reembolso"}</span>`
            : "";
          return `
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3.5 border-b border-black/[0.06] last:border-0">
              <div class="space-y-1 min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="font-medium text-[#1d1d1f]">${esc(it.description)}</span>
                  ${instBadge}
                  ${respBadge(it.responsible)}
                  ${reimbTag}
                </div>
                <div class="text-xs text-[#6e6e73]">
                  Vence em ${fmtDateBR(it.due_date)}${it.reason ? ` · ${esc(it.reason)}` : ""}
                </div>
              </div>
              <div class="flex flex-wrap items-center justify-between sm:justify-end gap-2.5">
                <span class="text-base font-semibold tabular-nums">${fmtBRL(it.amount)}</span>
                <button onclick='openDebtModal(${debtJson})' class="apple-btn-secondary text-xs py-1.5 px-3">Editar</button>
                <button onclick="deleteDebt(${it.debt_id})" class="p-1.5 rounded-full hover:bg-[#ff3b30]/10 text-[#ff3b30]" title="Excluir">✕</button>
              </div>
            </div>
          `;
        })
        .join("")
    : `<div class="py-10 text-center text-sm text-[#86868b]">Nenhum lançamento neste cartão para ${fmtMonthLabel(debtState.selectedCardMonth)}.</div>`;

  return `
    <div class="fade-in space-y-6">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div class="flex items-center gap-3.5">
          <button onclick="debtState.selectedCardId=null; renderDebtsModule()" class="apple-btn-secondary text-xs px-3 py-2">← Voltar</button>
          ${cardBrandIcon(card.name, card.color, "w-14 h-9", card.image_url)}
          <div>
            <h1 class="text-2xl sm:text-3xl font-semibold tracking-tight">${esc(card.name)}</h1>
            <p class="text-xs text-[#6e6e73]">Titular: <strong>${esc(card.owner_name)}</strong> · Vence em ${fmtDateBR(card.due_date)}</p>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <div class="flex items-center bg-white rounded-full border border-black/10 p-1 shadow-sm">
            <button onclick="shiftCardMonth(-1)" class="w-8 h-8 rounded-full hover:bg-black/5 flex items-center justify-center text-sm">‹</button>
            <input type="month" value="${debtState.selectedCardMonth}" onchange="if(this.value) { debtState.selectedCardMonth=this.value; renderDebtsModule(); }" class="px-2 text-sm font-medium bg-transparent outline-none" />
            <button onclick="shiftCardMonth(1)" class="w-8 h-8 rounded-full hover:bg-black/5 flex items-center justify-center text-sm">›</button>
          </div>
          <button onclick="openDebtModal(null, ${card.id})" class="apple-btn-primary text-sm">+ Nova Dívida</button>
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div class="apple-card p-5 relative overflow-hidden">
          <div class="absolute top-0 inset-x-0 h-1" style="background-color: ${st.bg}"></div>
          <div class="text-xs text-[#6e6e73]">Fatura total (${fmtMonthLabel(debtState.selectedCardMonth)})</div>
          <div class="text-2xl font-semibold tabular-nums mt-1">${fmtBRL(s.total || 0)}</div>
          ${
            Number(s.reimbursable_total || 0) > 0
              ? `<div class="text-xs font-semibold text-[#15803d] tabular-nums mt-1">Fatura − reembolso: ${fmtBRL(s.net_own_cost ?? Math.max(0, (s.total || 0) - (s.reimbursable_total || 0)))}</div>`
              : ""
          }
          <div class="text-[11px] text-[#86868b] mt-1">${d.items.length} lançamentos</div>
        </div>
        <div class="apple-card p-5">
          <div class="text-xs text-[#6e6e73]">Parte Pessoa 1</div>
          <div class="text-2xl font-semibold tabular-nums mt-1 text-[#0071e3]">${fmtBRL(s.user1_total || 0)}</div>
        </div>
        <div class="apple-card p-5">
          <div class="text-xs text-[#6e6e73]">Parte Pessoa 2</div>
          <div class="text-2xl font-semibold tabular-nums mt-1 text-[#d70015]">${fmtBRL(s.user2_total || 0)}</div>
        </div>
      </div>

      ${d.items.length || payment || legacyPayment ? `
        <div class="apple-card p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div class="font-semibold ${payment ? "text-[#15803d]" : ""}">${payment ? "Fatura paga" : "Pagamento da fatura"}</div>
            <div class="text-sm text-[#6e6e73] mt-1">${payment
              ? `${fmtBRL(payment.amount)} · Pago em ${fmtDateBR(payment.paid_at)}`
              : legacyPayment ? "Há baixas antigas vinculadas a esta fatura. Desfaça-as para registrar o pagamento integral."
                : `Total a pagar ${fmtBRL(s.total)}`}</div>
          </div>
          ${payment || legacyPayment
            ? `<button class="apple-btn-secondary text-sm" onclick="undoCardPayment(${card.id}, '${d.month}')">Desfazer baixa da fatura</button>`
            : `<button class="apple-btn-primary text-sm" onclick="openCardPayment(${card.id}, '${d.month}')">Registrar pagamento da fatura</button>`}
        </div>` : ""}

      <div class="apple-card p-6">
        <div class="flex items-center justify-between mb-3">
          <h2 class="text-base font-semibold">Lançamentos do Mês</h2>
          <span class="text-xs text-[#6e6e73]">${fmtMonthLabel(debtState.selectedCardMonth)}</span>
        </div>
        <div>${itemsHtml}</div>
      </div>
    </div>
  `;
}

// ---------------- Reembolsos ----------------
function renderReimbursementsView() {
  const month = debtState.month;
  const items = debtState.monthData.items.filter(item =>
    (!debtState.reimburseOnlyPending || !item.reimbursed) &&
    (!debtState.reimburseClientId || String(item.reimburse_client_id) === debtState.reimburseClientId)
  );
  const options = state.clients.map(c => `<option value="${c.id}" ${String(c.id) === debtState.reimburseClientId ? "selected" : ""}>${esc(c.name)}</option>`).join("");
  const list = items.map(item => `
    <div class="apple-card p-5 flex flex-wrap items-center justify-between gap-4">
      <div><div class="font-semibold">${esc(item.description)}</div>
        <div class="text-sm text-[#6e6e73]">${esc(item.reimburse_client_name || item.reimburse_payer_name || "Cliente")} · ${esc(item.installment_label)}</div>
        <div class="font-semibold tabular-nums mt-1">${fmtBRL(item.amount)}</div>
      </div>
      <button class="apple-btn-secondary text-sm" onclick="setDebtReimbursement(${item.debt_id}, '${month}', ${!item.reimbursed})">${item.reimbursed ? "Desfazer recebimento" : "Confirmar recebimento"}</button>
    </div>`).join("");
  return `<div class="fade-in space-y-5">
    <div><h1 class="text-3xl font-semibold">Reembolsos de Clientes</h1><p class="text-sm text-[#6e6e73] mt-1">Confirme o recebimento de cada parcela no mês correspondente.</p></div>
    <div class="flex items-center gap-2"><button class="apple-btn-secondary" onclick="shiftDebtMonth(-1)">‹</button><span class="font-semibold">${fmtMonthLabel(month)}</span><button class="apple-btn-secondary" onclick="shiftDebtMonth(1)">›</button></div>
    <div class="flex flex-wrap gap-3 items-center"><select class="apple-input w-auto" onchange="debtState.reimburseClientId=this.value; renderDebtsModule()"><option value="">Todos os clientes</option>${options}</select>
      <label class="text-sm"><input type="checkbox" ${debtState.reimburseOnlyPending ? "checked" : ""} onchange="debtState.reimburseOnlyPending=this.checked; renderDebtsModule()"> Apenas pendentes</label>
      <a class="apple-btn-secondary text-sm" target="_blank" href="/api/debts/reimbursements/pdf?month=${month}&only_pending=${debtState.reimburseOnlyPending}${debtState.reimburseClientId ? `&client_id=${debtState.reimburseClientId}` : ""}">Exportar PDF</a></div>
    ${list || '<div class="apple-card p-6 text-sm text-[#6e6e73]">Nenhum reembolso neste mês.</div>'}</div>`;
}

async function setDebtReimbursement(id, month, received) {
  try {
    await api(`/api/debts/${id}/reimbursements/${month}?received=${received}`, {method: "PUT"});
    showToast("Reembolso atualizado", "success");
    await renderDebtsModule();
  } catch (err) { showToast(err.message, "error"); }
}

function openCardModal(card = null) {
  const isEdit = !!card;
  openModal(`
    <div class="flex items-center justify-between mb-5">
      <h3 class="text-xl font-semibold tracking-tight">${isEdit ? "Editar Cartão" : "Novo Cartão"}</h3>
      <button onclick="closeModal()" class="p-2 rounded-full hover:bg-black/5 text-[#6e6e73]">✕</button>
    </div>
    <form id="card-form" class="space-y-4">
      <div>
        <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Nome do Cartão *</label>
        <input type="text" id="card-name" class="apple-input" value="${esc(card?.name || "")}" placeholder="Ex: Nubank, Itaú, Inter" required />
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Titular *</label>
          <select id="card-owner" class="apple-input">
            <option value="user1" ${(card?.owner || "user1") === "user1" ? "selected" : ""}>Pessoa 1</option>
            <option value="user2" ${card?.owner === "user2" ? "selected" : ""}>Pessoa 2</option>
          </select>
        </div>
        <div>
          <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Dia Vencimento</label>
          <input type="number" min="1" max="31" id="card-due" class="apple-input" value="${card?.due_day || 10}" required />
        </div>
      </div>
      <div class="flex gap-2 pt-2">
        <button type="button" onclick="closeModal()" class="flex-1 apple-btn-secondary">Cancelar</button>
        <button type="submit" class="flex-1 apple-btn-primary">${isEdit ? "Salvar" : "Cadastrar"}</button>
      </div>
    </form>
  `);

  document.getElementById("card-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = {
      name: document.getElementById("card-name").value.trim(),
      owner: document.getElementById("card-owner").value,
      due_day: parseInt(document.getElementById("card-due").value, 10),
      color: "#5856d6",
    };
    try {
      if (isEdit) {
        await api(`/api/cards/${card.id}`, { method: "PUT", body: JSON.stringify(payload) });
        showToast("Cartão atualizado!", "success");
      } else {
        await api("/api/cards", { method: "POST", body: JSON.stringify(payload) });
        showToast("Cartão cadastrado!", "success");
      }
      closeModal();
      await renderDebtsModule();
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

async function deleteCard(id) {
  if (!confirm("Remover este cartão?")) return;
  try {
    await api(`/api/cards/${id}`, { method: "DELETE" });
    showToast("Cartão removido.", "success");
    await renderDebtsModule();
  } catch (err) {
    showToast(err.message, "error");
  }
}

async function openEditDebtById(debtId) {
  const all = await api("/api/debts");
  const found = all.find((x) => x.id === debtId);
  if (found) openDebtModal(found);
}

function openDebtModal(debt = null, defaultCardId = null, defaultType = "INSTALLMENT") {
  const isEdit = !!debt;
  const dtype = debt?.debt_type || defaultType;
  const isReimb = !!debt?.is_reimbursable;
  const reimbAllInst = debt ? debt.reimburse_all_installments !== false : true;

  const cardOpts = [
    `<option value="" data-due="">Não é cartão (Boleto / PIX / Dinheiro)</option>`,
    ...debtState.cards.map(
          (c) => `<option value="${c.id}" data-due="${c.due_day}" ${debt?.card_id === c.id ? "selected" : ""}>${esc(c.name)} · ${esc(c.owner_name)} (dia programado ${c.due_day})</option>`
    ),
  ].join("");

  const clientOpts = [
    `<option value="">Outro (digitar nome abaixo)</option>`,
    ...state.clients.map(
      (c) => `<option value="${c.id}" ${debt?.reimburse_client_id === c.id ? "selected" : ""}>${esc(c.name)}</option>`
    ),
  ].join("");

  openModal(`
    <div class="flex items-center justify-between mb-5">
      <h3 class="text-xl font-semibold tracking-tight">${isEdit ? "Editar Dívida" : "Nova Dívida / Despesa"}</h3>
      <button onclick="closeModal()" class="p-2 rounded-full hover:bg-black/5 text-[#6e6e73]">✕</button>
    </div>
    <form id="debt-form" class="space-y-4">
      <div>
        <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Descrição *</label>
        <input type="text" id="debt-desc" class="apple-input" value="${esc(debt?.description || "")}" placeholder="Ex: Celular, Uber Aeroporto, Aluguel" required />
      </div>
      <div>
        <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Motivo / Finalidade</label>
        <input type="text" id="debt-reason" class="apple-input" value="${esc(debt?.reason || "")}" placeholder="Ex: Viagem gravação cliente X, Equipamento" />
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Responsável *</label>
          <select id="debt-resp" class="apple-input">
            <option value="user1" ${(debt?.responsible || (defaultType === "FIXED" ? "shared" : state.currentUser?.username)) === "user1" ? "selected" : ""}>Pessoa 1</option>
            <option value="user2" ${(debt?.responsible || (defaultType === "FIXED" ? "shared" : state.currentUser?.username)) === "user2" ? "selected" : ""}>Pessoa 2</option>
            <option value="shared" ${(debt?.responsible === "shared" || (!debt && defaultType === "FIXED")) ? "selected" : ""}>Compartilhada (50/50)</option>
          </select>
        </div>
        <div>
          <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Tipo *</label>
          <select id="debt-type" class="apple-input" onchange="document.getElementById('inst-fields').classList.toggle('hidden', this.value === 'FIXED')">
            <option value="INSTALLMENT" ${dtype === "INSTALLMENT" ? "selected" : ""}>Parcelada / Avulsa</option>
            <option value="FIXED" ${dtype === "FIXED" ? "selected" : ""}>Fixa Mensal</option>
          </select>
        </div>
      </div>

      <div>
        <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Cartão de Crédito (Opcional)</label>
        <select id="debt-card" class="apple-input" onchange="const d=this.options[this.selectedIndex].dataset.due; if(d) document.getElementById('debt-due').value=d;">${cardOpts}</select>
      </div>

      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Valor da Parcela / Mês (R$) *</label>
          <input type="number" step="any" min="0" id="debt-amount" class="apple-input tabular-nums" value="${debt?.amount ?? ""}" placeholder="0,00" required />
        </div>
        <div>
          <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Dia de Vencimento</label>
          <input type="number" min="1" max="31" id="debt-due" class="apple-input" value="${debt?.due_day || 10}" required />
        </div>
      </div>

      ${isEdit && dtype === "FIXED" ? `<p class="text-xs text-[#6e6e73]">Mudanças de valor ou responsável valem a partir do mês atual. Pagamentos já registrados mantêm seus valores.</p>` : ""}
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Mês de Início *</label>
          <input type="month" id="debt-start" class="apple-input" value="${debt?.start_month || debtState.month}" required />
        </div>
        <div id="inst-fields" class="${dtype === "FIXED" ? "hidden" : ""} grid grid-cols-2 gap-2">
          <div>
            <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Parc. Inicial</label>
            <input type="number" min="1" max="120" id="debt-start-inst" class="apple-input" value="${debt?.starting_installment || 1}" />
          </div>
          <div>
            <label class="block text-xs font-medium text-[#6e6e73] mb-1.5 ml-1">Total Parc.</label>
            <input type="number" min="1" max="120" id="debt-total-inst" class="apple-input" value="${debt?.total_installments || 1}" />
          </div>
        </div>
      </div>

      <div class="bg-[#f5f5f7] rounded-2xl p-3.5 space-y-3">
        <label class="inline-flex items-center gap-2 text-sm font-medium cursor-pointer">
          <input type="checkbox" id="debt-reimb-chk" ${isReimb ? "checked" : ""} onchange="document.getElementById('reimb-fields').classList.toggle('hidden', !this.checked)" class="accent-[#0071e3] w-4 h-4" />
          <span>Será reembolsado por um cliente?</span>
        </label>
        <div id="reimb-fields" class="${isReimb ? "" : "hidden"} space-y-2.5">
          <select id="debt-reimb-client" class="apple-input bg-white text-sm">${clientOpts}</select>
          <input type="text" id="debt-reimb-payer" class="apple-input bg-white text-sm" value="${esc(debt?.reimburse_payer_name || "")}" placeholder="Ou digite quem vai reembolsar (se não for cliente)" />
          <label class="inline-flex items-center gap-2 text-xs font-medium text-[#1d1d1f] cursor-pointer pt-1">
            <input type="checkbox" id="debt-reimb-all-inst" ${reimbAllInst ? "checked" : ""} class="accent-[#0071e3] w-4 h-4" />
            <span>Reembolsar todas as parcelas (quando parcelada)</span>
          </label>
        </div>
      </div>

      <div class="flex gap-2 pt-2">
        <button type="button" onclick="closeModal()" class="flex-1 apple-btn-secondary">Cancelar</button>
        <button type="submit" class="flex-1 apple-btn-primary">${isEdit ? "Salvar" : "Cadastrar"}</button>
      </div>
    </form>
  `);

  document.getElementById("debt-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const cardVal = document.getElementById("debt-card").value;
    const cliVal = document.getElementById("debt-reimb-client").value;
    const payload = {
      description: document.getElementById("debt-desc").value.trim(),
      reason: document.getElementById("debt-reason").value.trim(),
      responsible: document.getElementById("debt-resp").value,
      debt_type: document.getElementById("debt-type").value,
      amount: parseFloat(document.getElementById("debt-amount").value),
      due_day: parseInt(document.getElementById("debt-due").value, 10),
      start_month: document.getElementById("debt-start").value,
      starting_installment: parseInt(document.getElementById("debt-start-inst")?.value || "1", 10) || 1,
      total_installments: parseInt(document.getElementById("debt-total-inst")?.value || "1", 10) || 1,
      card_id: cardVal ? parseInt(cardVal, 10) : null,
      is_reimbursable: document.getElementById("debt-reimb-chk").checked,
      reimburse_client_id: cliVal ? parseInt(cliVal, 10) : null,
      reimburse_payer_name: document.getElementById("debt-reimb-payer").value.trim(),
      reimburse_all_installments: document.getElementById("debt-reimb-all-inst")?.checked ?? true,
      active: true,
    };
    try {
      if (isEdit) {
        await api(`/api/debts/${debt.id}`, { method: "PUT", body: JSON.stringify(payload) });
        showToast("Dívida atualizada!", "success");
      } else {
        await api("/api/debts", { method: "POST", body: JSON.stringify(payload) });
        showToast("Dívida cadastrada!", "success");
      }
      closeModal();
      await renderDebtsModule();
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

async function deleteDebt(id) {
  if (!confirm("Excluir esta dívida?")) return;
  try {
    await api(`/api/debts/${id}`, { method: "DELETE" });
    showToast("Dívida removida.", "success");
    await renderDebtsModule();
  } catch (err) {
    showToast(err.message, "error");
  }
}

function debtPaymentButton(item, month) {
  if (item.card_id) return "";
  return item.paid
    ? `<button class="apple-btn-secondary text-xs" onclick="undoDebtPayment(${item.debt_id}, '${month}')">Desfazer baixa</button>`
    : `<button class="apple-btn-secondary text-xs" data-description="${esc(item.description)}" onclick="openSingleDebtPayment(${item.debt_id}, '${month}', ${Math.round(item.amount * 100)}, this.dataset.description)">Registrar pagamento</button>`;
}

function openPaymentForm(title, month, amount, save) {
  const today = todayISO();
  openModal(`
    <h3 class="text-xl font-semibold tracking-tight">${esc(title)}</h3>
    <p class="text-sm text-[#6e6e73] mt-1">${fmtMonthLabel(month)} · ${fmtBRL(amount)}</p>
    <form id="debt-payment-form" class="space-y-4 mt-4">
      <div>
        <label for="debt-paid-on" class="block text-sm font-medium mb-1.5">Data do pagamento</label>
        <input type="date" id="debt-paid-on" name="paid_on" value="${today}" max="${today}" class="apple-input" required>
      </div>
      <p id="debt-payment-error" class="text-sm text-[#d70015]" role="alert"></p>
      <div class="flex flex-wrap gap-2">
        <button type="button" class="apple-btn-secondary flex-1" onclick="closeModal()">Cancelar</button>
        <button type="submit" class="apple-btn-primary flex-1">Confirmar pagamento</button>
      </div>
    </form>
  `);
  const form = document.getElementById("debt-payment-form");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    if (submit.disabled) return;
    submit.disabled = true;
    const error = form.querySelector("#debt-payment-error");
    error.textContent = "";
    try {
      await save(form.elements.paid_on.value);
    } catch (err) {
      error.textContent = err.message;
      await renderDebtsModule();
      return;
    } finally {
      submit.disabled = false;
    }
    if (form.isConnected) closeModal();
    showToast("Pagamento registrado.", "success");
    await renderDebtsModule();
  });
}

function openSingleDebtPayment(debtId, month, amountCents, description) {
  openPaymentForm(`Pagamento · ${description}`, month, amountCents / 100, paidOn =>
    api(`/api/debts/${debtId}/payment`, {
      method: "PUT",
      body: JSON.stringify({ month, paid_on: paidOn, expected_amount_cents: amountCents }),
    })
  );
}

function openCardPayment(cardId, month) {
  const card = debtState.cards.find(item => item.id === cardId);
  const data = debtState.cardMonthData;
  if (!card || debtState.selectedCardId !== cardId || data?.month !== month || !data.items.length ||
      data.card_payment || data.has_legacy_card_payments) return;
  const amountCents = Math.round(data.summary.total * 100);
  openPaymentForm(`Pagamento da fatura · ${card.name}`, month, amountCents / 100, paidOn =>
    api(`/api/cards/${cardId}/payment`, {
      method: "PUT",
      body: JSON.stringify({ month, paid_on: paidOn, expected_amount_cents: amountCents }),
    })
  );
}

async function undoCardPayment(cardId, month) {
  if (!confirm(`Desfazer a baixa da fatura de ${fmtMonthLabel(month)}?`)) return;
  try {
    await api(`/api/cards/${cardId}/payment?month=${encodeURIComponent(month)}`, { method: "DELETE" });
    showToast("Baixa da fatura desfeita.", "success");
    await renderDebtsModule();
  } catch (err) {
    showToast(err.message, "error");
  }
}

async function undoDebtPayment(debtId, month) {
  if (!confirm(`Desfazer a baixa desta despesa de ${fmtMonthLabel(month)}?`)) return;
  try {
    await api(`/api/debts/${debtId}/payment?paid=false`, {
      method: "PUT",
      body: JSON.stringify({ month }),
    });
    showToast("Baixa desfeita.", "success");
    await renderDebtsModule();
  } catch (err) {
    showToast(err.message, "error");
  }
}

async function toggleDebtReimburse(debtId) {
  await api(`/api/debts/${debtId}/toggle-reimburse`, { method: "POST" });
  showToast("Status de reembolso atualizado!", "success");
  await renderDebtsModule();
}

// ---------------- Módulo 3: Entrada x Saída ----------------
async function renderCashflowModule() {
  const container = document.getElementById("main-content");
  try {
    const q = new URLSearchParams({
      year: String(debtState.cashflowYear),
      month: debtState.cashflowMonth,
      professional: debtState.cashflowProf,
    });
    debtState.cashflowData = await api(`/api/cashflow?${q.toString()}`);
    const cf = debtState.cashflowData;
    const cur = cf.current;

    const rowsHtml = cf.months
      .map(
        (m) => `
        <tr onclick="debtState.cashflowMonth='${m.month}'; debtState.cashflowYear=Number('${m.month}'.slice(0,4)); renderCashflowModule()" class="border-b border-black/[0.05] hover:bg-black/[0.02] cursor-pointer ${
          m.month === cf.month ? "bg-[#0071e3]/[0.05] font-semibold" : ""
        }">
          <td class="py-3 px-3 text-sm">${fmtMonthLabel(m.month)}</td>
          <td class="py-3 px-3 text-sm text-right tabular-nums text-[#15803d]">${fmtBRL(m.in_total)}</td>
          <td class="py-3 px-3 text-sm text-right tabular-nums text-[#d70015]">${fmtBRL(m.out_total)}</td>
          <td class="py-3 px-3 text-sm text-right tabular-nums font-semibold ${m.balance_projected >= 0 ? "text-[#15803d]" : "text-[#d70015]"}">
            ${fmtBRL(m.balance_projected)}
          </td>
        </tr>
      `
      )
      .join("");

    container.innerHTML = `
      <div class="fade-in space-y-6">
        <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 class="text-3xl font-semibold tracking-tight">Entrada × Saída</h1>
            <p class="text-sm text-[#6e6e73] mt-1">Cruzamento automático entre serviços + reembolsos e suas dívidas.</p>
          </div>
          <div class="segmented-control">
            <button onclick="debtState.cashflowProf='all'; renderCashflowModule()" class="segmented-item ${debtState.cashflowProf === "all" ? "active" : ""}">Total Casal</button>
            <button onclick="debtState.cashflowProf='user1'; renderCashflowModule()" class="segmented-item ${debtState.cashflowProf === "user1" ? "active" : ""}">Pessoa 1</button>
            <button onclick="debtState.cashflowProf='user2'; renderCashflowModule()" class="segmented-item ${debtState.cashflowProf === "user2" ? "active" : ""}">Pessoa 2</button>
          </div>
        </div>

        <div class="flex items-center gap-2">
          <button onclick="debtState.cashflowMonth=shiftYYYYMM(debtState.cashflowMonth, -1); renderCashflowModule()" class="px-3.5 py-2 rounded-xl bg-white shadow-sm font-semibold">‹</button>
          <span class="px-4 py-2 rounded-xl bg-white shadow-sm text-sm font-semibold">${fmtMonthLabel(cf.month)}</span>
          <button onclick="debtState.cashflowMonth=shiftYYYYMM(debtState.cashflowMonth, 1); renderCashflowModule()" class="px-3.5 py-2 rounded-xl bg-white shadow-sm font-semibold">›</button>
        </div>

        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div class="apple-card p-5">
            <div class="text-xs font-medium text-[#86868b]">Entradas (${fmtMonthLabel(cf.month)})</div>
            <div class="text-2xl font-semibold tabular-nums mt-1 text-[#15803d]">${fmtBRL(cur.in_total)}</div>
            <div class="text-[11px] text-[#6e6e73] mt-1">Previsto receber no mês: ${fmtBRL(cur.services_in)}</div>
          </div>
          <div class="apple-card p-5">
            <div class="text-xs font-medium text-[#86868b]">Saídas (${fmtMonthLabel(cf.month)})</div>
            <div class="text-2xl font-semibold tabular-nums mt-1 text-[#d70015]">${fmtBRL(cur.out_total)}</div>
            <div class="text-[11px] text-[#6e6e73] mt-1">${Number(cur.reimburse_in || 0) > 0 ? `Bruto: ${fmtBRL(cur.out_gross)} − Reemb: ${fmtBRL(cur.reimburse_in)} · ` : ""}Já pago: ${fmtBRL(cur.out_paid)}</div>
          </div>
          <div class="apple-card p-5">
            <div class="text-xs font-medium text-[#86868b]">Saldo Previsto do Mês</div>
            <div class="text-2xl font-semibold tabular-nums mt-1 ${cur.balance_projected >= 0 ? "text-[#15803d]" : "text-[#d70015]"}">${fmtBRL(cur.balance_projected)}</div>
            <div class="text-[11px] text-[#6e6e73] mt-1">Tudo que entra − Tudo que sai</div>
          </div>
          <div class="apple-card p-5">
            <div class="text-xs font-medium text-[#86868b]">Saldo Realizado Hoje</div>
            <div class="text-2xl font-semibold tabular-nums mt-1 ${cur.balance_realized >= 0 ? "text-[#1d1d1f]" : "text-[#d70015]"}">${fmtBRL(cur.balance_realized)}</div>
            <div class="text-[11px] text-[#6e6e73] mt-1">Recebido (${fmtBRL(cur.in_received)}) − Pago</div>
          </div>
        </div>

        <div class="apple-card p-6">
          <div class="flex items-center justify-between mb-4">
            <h2 class="text-lg font-semibold tracking-tight">Visão Anual (${cf.year})</h2>
            <div class="flex items-center gap-2">
              <button onclick="debtState.cashflowYear--; debtState.cashflowMonth=shiftYYYYMM(debtState.cashflowMonth, -12); renderCashflowModule()" class="px-3 py-1 rounded-lg bg-[#f5f5f7] font-semibold">‹</button>
              <span class="text-sm font-semibold">${cf.year}</span>
              <button onclick="debtState.cashflowYear++; debtState.cashflowMonth=shiftYYYYMM(debtState.cashflowMonth, 12); renderCashflowModule()" class="px-3 py-1 rounded-lg bg-[#f5f5f7] font-semibold">›</button>
            </div>
          </div>
          <div class="h-64 mb-6"><canvas id="cashflow-chart"></canvas></div>
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse">
              <thead>
                <tr class="border-b border-black/10 text-xs uppercase text-[#86868b]">
                  <th class="py-2 px-3">Mês</th>
                  <th class="py-2 px-3 text-right">Entradas</th>
                  <th class="py-2 px-3 text-right">Saídas</th>
                  <th class="py-2 px-3 text-right">Saldo Previsto</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
              <tfoot>
                <tr class="border-t-2 border-black/10 font-bold text-sm">
                  <td class="py-3 px-3">Total ${cf.year}</td>
                  <td class="py-3 px-3 text-right tabular-nums text-[#15803d]">${fmtBRL(cf.annual_totals.in_total)}</td>
                  <td class="py-3 px-3 text-right tabular-nums text-[#d70015]">${fmtBRL(cf.annual_totals.out_total)}</td>
                  <td class="py-3 px-3 text-right tabular-nums ${cf.annual_totals.balance_projected >= 0 ? "text-[#15803d]" : "text-[#d70015]"}">${fmtBRL(cf.annual_totals.balance_projected)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>
    `;
    renderCashflowChart(cf);
  } catch (err) {
    if (err.message !== "Não autenticado") showToast(err.message, "error");
  }
}
