```javascript
import { firebaseConfig } from "./firebase-config.js";

let initializeApp, getAuth, onAuthStateChanged;
let createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut;
let getFirestore, doc, setDoc, onSnapshot;

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

const fmt = n =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0
  }).format(Number(n) || 0);

const today = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};
const monthNow = () => today().slice(0, 7);

// ==========================================
// DEFAULT DATABASE
// ==========================================

const clean = {
  transactions: [],
  budgets: [],
  wallets: [
    {
      id: "cash",
      name: "Tunai",
      type: "cash",
      balance: 0
    }
  ],
  goals: [],
  goalTransactions: [],
  recurring: [],
  debts: []
};

// ==========================================
// DATA MANAGEMENT
// ==========================================

function normalizeData(source = {}) {
  const result = {
    ...structuredClone(clean),
    ...source
  };

  result.transactions = Array.isArray(result.transactions)
    ? result.transactions
    : [];

  result.budgets = Array.isArray(result.budgets)
    ? result.budgets
    : [];

  result.wallets = Array.isArray(result.wallets)
    ? result.wallets.map(w => ({
        ...w,
        type: ["cash", "bank", "ewallet"].includes(w.type)
          ? w.type
          : "cash",
        balance: Number(w.balance || 0)
      }))
    : structuredClone(clean.wallets);

  result.goals = Array.isArray(result.goals) ? result.goals : [];
  result.goalTransactions = Array.isArray(result.goalTransactions) ? result.goalTransactions : [];
  result.recurring = Array.isArray(result.recurring) ? result.recurring : [];
  result.debts = Array.isArray(result.debts) ? result.debts : [];

  return result;
}

function loadLocal() {
  try {
    return normalizeData(
      JSON.parse(localStorage.getItem("sisaberapa") || "{}")
    );
  } catch {
    return normalizeData();
  }
}

let data = loadLocal();

let user = null;
let db = null;
let auth = null;
let unsubscribe = null;
let mode = "local";
let modalAction = null;
let activePage = "dashboard";
let selectedWalletId = null;
let walletDetailMonth = monthNow();
let dashboardMonth = monthNow();
let transactionMonth = monthNow();
let budgetMonth = monthNow();

function saveLocal() {
  localStorage.setItem("sisaberapa", JSON.stringify(data));
}

function persist() {
  data = normalizeData(data);
  saveLocal();

  if (mode === "cloud") {
    syncCloud();
  }

  render();
}

function toast(message) {
  $("#toast").textContent = message;
  $("#toast").classList.add("show");

  setTimeout(() => {
    $("#toast").classList.remove("show");
  }, 2300);
}

// ==========================================
// FIREBASE
// ==========================================

function validFirebase() {
  return (
    firebaseConfig.apiKey &&
    !firebaseConfig.apiKey.startsWith("GANTI_") &&
    firebaseConfig.projectId &&
    !firebaseConfig.projectId.startsWith("GANTI_")
  );
}

if (validFirebase()) {
  try {
    const [appSdk, authSdk, storeSdk] = await Promise.all([
      import("https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js"),
      import("https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js")
    ]);

    ({ initializeApp } = appSdk);

    ({
      getAuth,
      onAuthStateChanged,
      createUserWithEmailAndPassword,
      signInWithEmailAndPassword,
      signOut
    } = authSdk);

    ({
      getFirestore,
      doc,
      setDoc,
      onSnapshot
    } = storeSdk);

    const app = initializeApp(firebaseConfig);

    auth = getAuth(app);
    db = getFirestore(app);

    onAuthStateChanged(auth, u => {
      user = u;

      if (u) {
        mode = "cloud";

        $("#authGate").classList.add("hidden");
        $("#accountInfo").textContent =
          `Masuk sebagai ${u.email}. Data disinkronkan melalui Firebase.`;

        $("#logoutBtn").classList.remove("hidden");
        $("#showAuthBtn").classList.add("hidden");
        $("#syncStatus").textContent = "● Tersinkron";

        if (unsubscribe) unsubscribe();

        unsubscribe = onSnapshot(
          doc(db, "users", u.uid, "data", "main"),
          snap => {
            if (snap.exists()) {
              data = normalizeData(snap.data());
              saveLocal();
              render();
            } else {
              syncCloud();
            }
          }
        );
      } else {
        if (unsubscribe) unsubscribe();

        mode = "local";

        $("#accountInfo").textContent =
          "Mode lokal — data tersimpan di perangkat ini.";

        $("#logoutBtn").classList.add("hidden");
        $("#showAuthBtn").classList.remove("hidden");

        render();
      }
    });
  } catch (e) {
    console.warn(e);
  }
} else {
  $("#syncStatus").textContent = "● Lokal";
}

async function syncCloud() {
  if (user && db) {
    try {
      await setDoc(
        doc(db, "users", user.uid, "data", "main"),
        data
      );

      $("#syncStatus").textContent = "● Tersinkron";
    } catch (e) {
      toast("Gagal sinkron: " + e.message);
    }
  }
}

// ==========================================
// WALLET SYSTEM
// ==========================================

function walletName(id) {
  return data.wallets.find(w => w.id === id)?.name || "Tunai";
}

function walletTypeName(type) {
  const names = {
    cash: "Cash",
    bank: "Bank",
    ewallet: "E-Wallet"
  };

  return names[type] || "Cash";
}

function walletBalance(wallet) {
  const openingBalance = Number(wallet.balance || 0);

  const transactionBalance = data.transactions.reduce((total, t) => {
    const amount = Number(t.amount || 0);

    if (t.type === "income" && t.walletId === wallet.id) {
      return total + amount;
    }

    if (t.type === "expense" && t.walletId === wallet.id) {
      return total - amount;
    }

    if (t.type === "transfer") {
      if (t.walletId === wallet.id) {
        return total - amount;
      }

      if (t.toWalletId === wallet.id) {
        return total + amount;
      }
    }

    return total;
  }, 0);

  const goalBalance = data.goalTransactions.reduce((total, entry) => {
    if (entry.walletId !== wallet.id) return total;
    const amount = Number(entry.amount || 0);
    if (entry.type === "deposit") return total - amount;
    if (entry.type === "withdraw") return total + amount;
    return total;
  }, 0);

  return openingBalance + transactionBalance + goalBalance;
}


function walletTotalBalance() {
  return data.wallets.reduce(
    (total, wallet) => total + walletBalance(wallet),
    0
  );
}

function savingsTotalBalance() {
  return data.goals.reduce(
    (total, goal) =>
      total + Math.max(0, Number(goal.saved || 0)),
    0
  );
}

function totalBalance() {
  return walletTotalBalance() + savingsTotalBalance();
}

function walletSelectField(label, name, selectedId) {
  const options = data.wallets.map(wallet => `
    <option
      value="${esc(wallet.id)}"
      ${wallet.id === selectedId ? "selected" : ""}
    >
      ${esc(wallet.name)} (${walletTypeName(wallet.type)})
    </option>
  `).join("");

  return `
    <label>
      ${label}
      <select name="${name}">
        ${options}
      </select>
    </label>
  `;
}

// ==========================================
// GENERAL FUNCTIONS
// ==========================================

function monthTx(month = monthNow()) {
  return data.transactions.filter(t =>
    t.date?.startsWith(month)
  );
}

function sum(arr, type) {
  return arr
    .filter(t => t.type === type)
    .reduce((a, t) => a + Number(t.amount || 0), 0);
}

function nav(page) {
  activePage = page;

  $$(".page").forEach(el => {
    el.classList.toggle("active", el.id === page);
  });

  $$(".tabs button").forEach(el => {
    el.classList.toggle("active", el.dataset.page === page);
  });

  if (page === "reports") {
    drawReport();
  }

  if (page === "goals") {
    renderGoals();
  }

  render();
}

$$(".tabs button").forEach(button => {
  button.onclick = () => nav(button.dataset.page);
});

$$("[data-goto]").forEach(button => {
  button.onclick = () => nav(button.dataset.goto);
});
// ==========================================
// DASHBOARD PERIOD FILTER
// ==========================================

function ensureDashboardPeriodControl() {
  const dashboard = $("#dashboard");
  const pageHead = dashboard?.querySelector(".page-head");

  if (!dashboard || !pageHead) return;

  let control = $("#dashboardMonth");

  if (!control) {
    pageHead.insertAdjacentHTML("afterend", `
      <div class="dashboard-period-filter"
        style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:0 0 14px;padding:12px 14px;border:1px solid var(--border);border-radius:14px;background:var(--panel);">

        <label for="dashboardMonth"
          style="font-size:13px;color:var(--muted);">
          Periode ringkasan
        </label>

        <input
          id="dashboardMonth"
          type="month"
          aria-label="Pilih periode dashboard"
          style="max-width:190px;"
        >
      </div>
    `);

    control = $("#dashboardMonth");
    control.value = dashboardMonth;

    control.addEventListener("change", () => {
      dashboardMonth = control.value || monthNow();
      render();
    });

  } else if (control.value !== dashboardMonth) {
    control.value = dashboardMonth;
  }
}


function ensurePagePeriodControls() {
  const txPage = $("#transactions");
  const txFilters = txPage?.querySelector(".filters");

  if (txFilters && !$("#txMonth")) {
    txFilters.insertAdjacentHTML("beforeend", `
      <label style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span class="muted">Bulan</span>
        <input id="txMonth" type="month" style="max-width:190px;">
      </label>
    `);

    $("#txMonth").value = transactionMonth;

    $("#txMonth").addEventListener("change", () => {
      transactionMonth = $("#txMonth").value || monthNow();
      render();
    });
  }

  if (txPage && !$("#txMonthSummary")) {
    const list = $("#transactionList");
    if (list) {
      list.insertAdjacentHTML(
        "beforebegin",
        '<div id="txMonthSummary" class="stats-grid" style="margin:12px 0;"></div>'
      );
    }
  }

  const budgetPage = $("#budget");
  const budgetHead = budgetPage?.querySelector(".page-head");

  if (budgetHead && !$("#budgetMonth")) {
    budgetHead.insertAdjacentHTML("afterend", `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px;padding:12px 14px;border:1px solid var(--border);border-radius:14px;background:var(--panel);">
        <label for="budgetMonth">Periode anggaran</label>
        <input id="budgetMonth" type="month" style="max-width:190px;">
      </div>
      <div id="budgetMonthSummary" class="stats-grid" style="margin-bottom:14px;"></div>
    `);

    $("#budgetMonth").value = budgetMonth;

    $("#budgetMonth").addEventListener("change", () => {
      budgetMonth = $("#budgetMonth").value || monthNow();
      render();
    });
  }
}

// ==========================================
// RENDER DASHBOARD
// ==========================================

function render() {
  ensureDashboardPeriodControl();
ensurePagePeriodControls();

  const selectedMonth = dashboardMonth || monthNow();
  const tx = monthTx(selectedMonth);

  $("#totalBalance").textContent = fmt(totalBalance());

  $("#incomeTotal").textContent = fmt(sum(tx, "income"));
  $("#expenseTotal").textContent = fmt(sum(tx, "expense"));


const [year, month] = selectedMonth.split("-").map(Number);

const periodLabel = new Date(year, month - 1, 1)
  .toLocaleDateString("id-ID", {
    month: "long",
    year: "numeric"
  });

updateHeaderPeriodLabel();
$("#monthSummary").textContent = periodLabel;
updateDashboardPeriodLabels(periodLabel);


  $("#recentList").innerHTML = tx
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 5)
    .map(txHtml)
    .join("") ||
    '<div class="empty">Belum ada transaksi pada periode ini.</div>';

  $("#transactionList").innerHTML =
    filterTx().map(t => txHtml(t, true)).join("") ||
    '<div class="empty">Belum ada transaksi.</div>';

const txMonthData = monthTx(transactionMonth);
const txSummary = $("#txMonthSummary");

if (txSummary) {
  const txPeriodLabel = new Date(`${transactionMonth}-01T00:00:00`)
    .toLocaleDateString("id-ID", {
      month: "long",
      year: "numeric"
    });

  txSummary.innerHTML = `
    <article class="stat">
      <span class="muted">Pemasukan ${txPeriodLabel}</span>
      <strong class="positive">${fmt(sum(txMonthData, "income"))}</strong>
    </article>
    <article class="stat">
      <span class="muted">Pengeluaran ${txPeriodLabel}</span>
      <strong class="negative">${fmt(sum(txMonthData, "expense"))}</strong>
    </article>
  `;
}

  renderBudgets();
  renderWallets();
  renderGoals();
  renderDashboardWidgets(tx, selectedMonth);
  updateDashboardPeriodLabels(periodLabel);

  $("#reportMonth").value =
    $("#reportMonth").value || monthNow();

  if (activePage === "reports") {
    drawReport();
  }
}

// ==========================================


function updateHeaderPeriodLabel() {
  let selected = dashboardMonth || monthNow();

  if (activePage === "transactions") {
    selected = transactionMonth || monthNow();
  } else if (activePage === "budget") {
    selected = budgetMonth || monthNow();
  } else if (activePage === "reports") {
    selected = $("#reportMonth")?.value || monthNow();
  }

  const [year, month] = selected.split("-").map(Number);

  const label = new Date(year, month - 1, 1)
    .toLocaleDateString("id-ID", {
      month: "long",
      year: "numeric"
    });

  $("#monthLabel").textContent = label;
}

function updateDashboardPeriodLabels(periodLabel) {
  const dashboard = $("#dashboard");
  if (!dashboard) return;

  dashboard.querySelectorAll("*").forEach(element => {
    if (element.children.length > 0) return;

    const current = element.textContent.trim();

    if (/^Pemasukan(\s|$)/i.test(current)) {
      element.textContent = `Pemasukan ${periodLabel}`;
    }

    if (/^Pengeluaran(\s|$)/i.test(current)) {
      element.textContent = `Pengeluaran ${periodLabel}`;
    }

    if (/^Arus kas(\s|$)/i.test(current)) {
      element.textContent = `Arus kas ${periodLabel}`;
    }
  });
}


// ==========================================
// DASHBOARD WIDGETS
// ==========================================

function renderDashboardWidgets(
  monthTransactions = monthTx(),
  selectedMonth = monthNow()
) {
  const groups = {
    cash: data.wallets.filter(wallet => wallet.type === "cash"),
    bank: data.wallets.filter(wallet => wallet.type === "bank"),
    ewallet: data.wallets.filter(wallet => wallet.type === "ewallet")
  };
  const groupTotal = list => list.reduce((total, wallet) => total + walletBalance(wallet), 0);
  const cash = groupTotal(groups.cash);
  const bank = groupTotal(groups.bank);
  const ewallet = groupTotal(groups.ewallet);
  const walletTotal = cash + bank + ewallet;
  const saved = data.goals.reduce((total, goal) => total + Math.max(0, Number(goal.saved || 0)), 0);
  const income = sum(monthTransactions, "income");
  const expense = sum(monthTransactions, "expense");
  const net = income - expense;

  $("#dashCashTotal").textContent = fmt(cash);
  $("#dashBankTotal").textContent = fmt(bank);
  $("#dashEwalletTotal").textContent = fmt(ewallet);
  $("#dashWalletTotal").textContent = fmt(walletTotal);
  $("#dashSavingsTotal").textContent = fmt(saved);
  $("#dashNetLabel").textContent = `${net >= 0 ? "Surplus" : "Defisit"} ${fmt(Math.abs(net))}`;
  $("#dashNetLabel").className = `muted ${net >= 0 ? "positive" : "negative"}`;

  const goalHost = $("#dashboardGoals");
  const activeGoals = data.goals.slice(0, 3);
  goalHost.innerHTML = activeGoals.map(goal => {
    const target = Math.max(0, Number(goal.target || 0));
    const current = Math.max(0, Number(goal.saved || 0));
    const pct = target > 0 ? Math.min(100, Math.round(current / target * 100)) : 0;
    return `<div class="dashboard-goal-row">
      <div class="dashboard-goal-top"><strong>${esc(goal.name || "Target tabungan")}</strong><span>${pct}%</span></div>
      <div class="goal-progress"><span style="width:${pct}%"></span></div>
      <div class="dashboard-goal-foot"><span>${fmt(current)} dari ${fmt(target)}</span><span>${fmt(Math.max(0, target - current))} lagi</span></div>
    </div>`;
  }).join("") || '<div class="empty">Belum ada target tabungan. Buat target pertamamu.</div>' ;


const budgetHost = $("#budgetOverview");
const currentBudgets = data.budgets
  .filter(budget => (budget.month || monthNow()) === selectedMonth)
  .slice(0, 3);

budgetHost.innerHTML = currentBudgets.map(budget => {
  const spent = monthTransactions
    .filter(transaction =>
      transaction.type === "expense" &&
      transaction.category === budget.category
    )
    .reduce((total, transaction) =>
      total + Number(transaction.amount || 0), 0);

  const limit = Math.max(0, Number(budget.limit || 0));
  const usagePct = limit > 0 ? Math.round(spent / limit * 100) : 0;
  const barPct = Math.min(100, usagePct);

  const warning = usagePct >= 100
    ? `<div style="margin-top:7px;color:#df626c;font-size:12px;font-weight:600;">⚠ Anggaran terlampaui ${fmt(spent - limit)}.</div>`
    : usagePct >= 80
      ? `<div style="margin-top:7px;color:#e5a64b;font-size:12px;font-weight:600;">⚠ Perhatian, anggaran sudah terpakai ${usagePct}%.</div>`
      : "";

  return `<div class="dashboard-budget-row">
    <div class="budget-top">
      <span>${esc(budget.category)}</span>
      <span>${fmt(spent)} / ${fmt(limit)}</span>
    </div>
    <div class="bar">
      <span class="${spent > limit ? "over" : ""}" style="width:${barPct}%"></span>
    </div>
    <div class="budget-foot">
      <span>${usagePct}% terpakai</span>
      <span>Sisa ${fmt(Math.max(0, limit - spent))}</span>
    </div>
    ${warning}
  </div>`;
}).join("") || '<div class="empty">Belum ada anggaran untuk bulan ini.</div>';

drawDashboardChart(income, expense);
renderDashboardCategoryBreakdown(monthTransactions, selectedMonth);
renderDashboardTrend(selectedMonth);
renderDashboardComparison(selectedMonth);

}

function renderDashboardTrend(selectedMonth) {
  const categoryPanel = $("#dashboardCategoryBreakdown");
  if (!categoryPanel) return;

  let panel = $("#dashboardTrendPanel");

  if (!panel) {
    categoryPanel.insertAdjacentHTML("afterend", `
      <section class="panel" id="dashboardTrendPanel"
        style="margin-top:14px;padding:18px;">
        <div class="section-title">
          <h2>Tren keuangan 6 bulan</h2>
          <p class="muted">Perbandingan pemasukan dan pengeluaran</p>
        </div>
        <p class="muted" id="dashboardTrendRange"></p>
        <canvas id="dashboardTrendChart"
          style="display:block;width:100%;height:230px;"></canvas>
        <div style="display:flex;justify-content:center;gap:20px;flex-wrap:wrap;margin-top:10px;font-size:12px;">
          <span style="color:#16a477;">● Pemasukan</span>
          <span style="color:#df626c;">● Pengeluaran</span>
        </div>
      </section>
    `);
  }

  const [year, month] = selectedMonth.split("-").map(Number);
  const months = [];

  for (let i = 5; i >= 0; i--) {
    const date = new Date(year, month - 1 - i, 1);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    const transactions = monthTx(key);

    months.push({
      key,
      label: date.toLocaleDateString("id-ID", { month: "short" }),
      income: sum(transactions, "income"),
      expense: sum(transactions, "expense")
    });
  }

  const firstDate = new Date(year, month - 6, 1);
  const lastDate = new Date(year, month - 1, 1);

  $("#dashboardTrendRange").textContent =
    `${firstDate.toLocaleDateString("id-ID", { month: "short", year: "numeric" })} – ${lastDate.toLocaleDateString("id-ID", { month: "short", year: "numeric" })}`;

  const canvas = $("#dashboardTrendChart");
  const width = Math.max(260, canvas.clientWidth || 600);
  const height = 230;
  const dpr = window.devicePixelRatio || 1;

  canvas.width = width * dpr;
  canvas.height = height * dpr;

  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const pad = { left: 58, right: 15, top: 18, bottom: 35 };
  const chartWidth = width - pad.left - pad.right;
  const chartHeight = height - pad.top - pad.bottom;

  const maxValue = Math.max(
    1,
    ...months.flatMap(m => [m.income, m.expense])
  );

  const x = i => pad.left + chartWidth * i / 5;
  const y = value => pad.top + chartHeight * (1 - value / maxValue);

  const muted = getComputedStyle(document.documentElement)
    .getPropertyValue("--muted").trim() || "#9aa8b5";

  const border = getComputedStyle(document.documentElement)
    .getPropertyValue("--border").trim() || "#34424d";

  ctx.font = "10px sans-serif";
  ctx.textAlign = "right";
  ctx.fillStyle = muted;
  ctx.strokeStyle = border;

  for (let i = 0; i <= 4; i++) {
    const value = maxValue * (4 - i) / 4;
    const posY = pad.top + chartHeight * i / 4;

    ctx.beginPath();
    ctx.moveTo(pad.left, posY);
    ctx.lineTo(width - pad.right, posY);
    ctx.stroke();

    const label = value >= 1000000
      ? `Rp${(value / 1000000).toFixed(1)}jt`
      : value >= 1000
        ? `Rp${Math.round(value / 1000)}rb`
        : `Rp${Math.round(value)}`;

    ctx.fillText(label, pad.left - 8, posY + 3);
  }

  const series = [
    { key: "income", color: "#16a477" },
    { key: "expense", color: "#df626c" }
  ];

  series.forEach(item => {
    ctx.beginPath();
    ctx.strokeStyle = item.color;
    ctx.lineWidth = 2.5;

    months.forEach((m, i) => {
      if (i === 0) ctx.moveTo(x(i), y(m[item.key]));
      else ctx.lineTo(x(i), y(m[item.key]));
    });

    ctx.stroke();

    months.forEach((m, i) => {
      ctx.beginPath();
      ctx.arc(x(i), y(m[item.key]), 4, 0, Math.PI * 2);
      ctx.fillStyle = item.color;
      ctx.fill();
    });
  });

  ctx.font = "10px sans-serif";
  ctx.textAlign = "center";
  ctx.fillStyle = muted;

  months.forEach((m, i) => {
    ctx.fillText(m.label, x(i), height - 12);
  });
}

function renderDashboardComparison(selectedMonth) {
  const trendPanel = $("#dashboardTrendPanel");
  if (!trendPanel) return;

  let panel = $("#dashboardComparisonPanel");

  if (!panel) {
    trendPanel.insertAdjacentHTML("afterend", `
      <section class="panel" id="dashboardComparisonPanel"
        style="margin-top:14px;padding:18px;">
        <div class="section-title">
          <h2>Perbandingan dengan bulan sebelumnya</h2>
          <p class="muted" id="dashboardComparisonRange"></p>
        </div>
        <div id="dashboardComparisonContent"
          style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px;margin-top:12px;">
        </div>
      </section>
    `);
    panel = $("#dashboardComparisonPanel");
  }

  const [year, month] = selectedMonth.split("-").map(Number);
  const previousDate = new Date(year, month - 2, 1);
  const previousMonth =
    `${previousDate.getFullYear()}-${String(previousDate.getMonth() + 1).padStart(2, "0")}`;

  const currentTx = monthTx(selectedMonth);
  const previousTx = monthTx(previousMonth);

  const currentIncome = sum(currentTx, "income");
  const previousIncome = sum(previousTx, "income");
  const currentExpense = sum(currentTx, "expense");
  const previousExpense = sum(previousTx, "expense");

  const monthLabel = key => {
    const [y, m] = key.split("-").map(Number);
    return new Date(y, m - 1, 1)
      .toLocaleDateString("id-ID", {
        month: "long",
        year: "numeric"
      });
  };

  $("#dashboardComparisonRange").textContent =
    `${monthLabel(selectedMonth)} dibanding ${monthLabel(previousMonth)}`;

  const metric = (label, current, previous, expenseMetric = false) => {
    const difference = current - previous;
    const improved = expenseMetric
      ? difference <= 0
      : difference >= 0;

    const color = difference === 0
      ? "var(--muted)"
      : improved ? "#16a477" : "#df626c";

    const direction = difference > 0
      ? "Naik"
      : difference < 0 ? "Turun" : "Tetap";

    const percent = previous > 0
      ? `${Math.round(Math.abs(difference) / previous * 100)}%`
      : current > 0 ? "—" : "0%";

    const comparisonText = previous === 0 && current > 0
      ? "Belum ada data bulan sebelumnya"
      : `${direction} ${percent} (${fmt(Math.abs(difference))})`;

    return `
      <article style="padding:14px;border:1px solid var(--border);border-radius:12px;background:var(--panel);">
        <small class="muted">${label}</small>
        <strong style="display:block;font-size:19px;margin:6px 0;">
          ${fmt(current)}
        </strong>
        <span style="font-size:12px;color:${color};font-weight:600;">
          ${comparisonText}
        </span>
        <small class="muted" style="display:block;margin-top:5px;">
          Bulan sebelumnya: ${fmt(previous)}
        </small>
      </article>
    `;
  };

  $("#dashboardComparisonContent").innerHTML =
    metric("Pemasukan", currentIncome, previousIncome) +
    metric("Pengeluaran", currentExpense, previousExpense, true);
}

function renderDashboardCategoryBreakdown(monthTransactions, selectedMonth) {
  const canvas = $("#dashboardChart");
  if (!canvas) return;

  let panel = $("#dashboardCategoryBreakdown");

  if (!panel) {
    const chartPanel = canvas.closest(".panel") || canvas.parentElement;
    if (!chartPanel) return;

    chartPanel.insertAdjacentHTML("afterend", `
      <section class="panel" id="dashboardCategoryBreakdown"
        style="margin-top:14px;padding:18px;">
        <div class="section-title" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
          <div>
            <h2 style="margin:0;">Pengeluaran per kategori</h2>
            <p class="muted" id="dashboardCategoryPeriod" style="margin:5px 0 0;">Periode terpilih</p>
          </div>
          <strong id="dashboardCategoryTotal"></strong>
        </div>
        <div id="dashboardCategoryContent"
          style="display:flex;align-items:center;gap:24px;flex-wrap:wrap;margin-top:18px;">
        </div>
      </section>
    `);

    panel = $("#dashboardCategoryBreakdown");
  }

  const categories = {};

  monthTransactions
    .filter(transaction => transaction.type === "expense")
    .forEach(transaction => {
      const category =
        String(transaction.category || "Lainnya").trim() || "Lainnya";

      categories[category] =
        (categories[category] || 0) +
        Math.max(0, Number(transaction.amount || 0));
    });

  const entries = Object.entries(categories)
    .filter(([, amount]) => amount > 0)
    .sort((a, b) => b[1] - a[1]);

  const total = entries.reduce(
    (sum, [, amount]) => sum + amount, 0
  );

  const [year, month] = selectedMonth.split("-").map(Number);

  const periodLabel = new Date(year, month - 1, 1)
    .toLocaleDateString("id-ID", {
      month: "long",
      year: "numeric"
    });

  $("#dashboardCategoryPeriod").textContent = periodLabel;
  $("#dashboardCategoryTotal").textContent = fmt(total);

  if (!entries.length) {
    $("#dashboardCategoryContent").innerHTML =
      '<div class="empty" style="width:100%;">Belum ada pengeluaran pada periode ini.</div>';
    return;
  }

  const palette = [
    "#16a477", "#df626c", "#5b8def", "#b17ad8",
    "#e5a64b", "#42a5b5", "#8b9b58", "#d17d9b",
    "#7b8794", "#c28b5b"
  ];

  let current = 0;

  const stops = entries.map(([category, amount], index) => {
    const start = current;
    current += amount / total * 100;

    return `${palette[index % palette.length]} ${start.toFixed(2)}% ${current.toFixed(2)}%`;
  });

// ==========================================
// BACKUP & RESTORE
// ==========================================

$("#modalBody").addEventListener("click", e => {
  if (e.target.id === "exportBtn") {
    const blob = new Blob(
      [JSON.stringify(data, null, 2)],
      { type: "application/json" }
    );

    const link = document.createElement("a");

    link.href = URL.createObjectURL(blob);
    link.download = `sisaberapa-backup-${today()}.json`;

    link.click();

    URL.revokeObjectURL(link.href);

    toast("Backup diunduh.");
  }
});

$("#modalBody").addEventListener("change", e => {
  if (e.target.id === "importFile") {
    const file = e.target.files[0];

    if (!file) return;

    const reader = new FileReader();

    reader.onload = () => {
      try {
        const imported = JSON.parse(reader.result);

        if (
          !Array.isArray(imported.transactions) ||
          !Array.isArray(imported.wallets)
        ) {
          throw Error("Invalid backup");
        }

        data = normalizeData(imported);

        persist();

        toast("Backup berhasil dipulihkan.");

        $("#modal").close();

      } catch {
        toast("File backup tidak valid.");
      }
    };

    reader.readAsText(file);
  }
});

// ==========================================
// THEME
// ==========================================

$("#themeBtn").onclick = () => {
  const current =
    document.documentElement.dataset.theme || "light";

  document.documentElement.dataset.theme =
    current === "dark" ? "light" : "dark";

  localStorage.setItem(
    "sisaberapa-theme",
    document.documentElement.dataset.theme
  );
};

const savedTheme = localStorage.getItem("sisaberapa-theme");

if (savedTheme) {
  document.documentElement.dataset.theme = savedTheme;

} else if (matchMedia("(prefers-color-scheme: dark)").matches) {
  document.documentElement.dataset.theme = "dark";
}

// ==========================================
// AUTHENTICATION
// ==========================================

$("#localBtn").onclick = () => {
  $("#authGate").classList.add("hidden");

  mode = "local";

  render();
};

$("#showAuthBtn").onclick = () => {
  $("#authGate").classList.remove("hidden");
};

$("#accountBtn").onclick = () => {
  $("#authGate").classList.toggle("hidden");
};

$("#signupBtn").onclick = async () => {
  if (!auth) {
    $("#authMsg").textContent =
      "Firebase belum dikonfigurasi. Ikuti README untuk mengaktifkan sinkronisasi.";

    return;
  }

  try {
    await createUserWithEmailAndPassword(
      auth,
      $("#authEmail").value,
      $("#authPassword").value
    );

  } catch (e) {
    $("#authMsg").textContent = e.message;
  }
};

$("#loginBtn").onclick = async () => {
  if (!auth) {
    $("#authMsg").textContent =
      "Firebase belum dikonfigurasi. Ikuti README untuk mengaktifkan sinkronisasi.";

    return;
  }

  try {
    await signInWithEmailAndPassword(
      auth,
      $("#authEmail").value,
      $("#authPassword").value
    );

  } catch (e) {
    $("#authMsg").textContent = e.message;
  }
};

$("#logoutBtn").onclick = () => signOut(auth);

// ==========================================
// INITIALIZATION
// ==========================================

$("#mainContent").classList.remove("hidden");

render();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("./service-worker.js")
      .catch(console.warn);
  });
}
