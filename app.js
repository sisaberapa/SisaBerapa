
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

// Aplikasi wajib login: sembunyikan seluruh fitur sampai Firebase mengonfirmasi akun.
$("#mainContent").classList.add("hidden");
$("#authGate").classList.remove("hidden");
$("#authMsg").textContent = "Memeriksa sesi akun...";

function saveLocal() {
  localStorage.setItem("sisaberapa", JSON.stringify(data));
}

function persist() {
  // Jangan izinkan perubahan data ketika pengguna belum login.
  if (!user || mode !== "cloud") return;

  data = normalizeData(data);
  saveLocal();
  syncCloud();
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
        $("#mainContent").classList.remove("hidden");
        $("#accountInfo").textContent =
          `Masuk sebagai ${u.email}. Data disinkronkan melalui Firebase.`;
        $("#logoutBtn").classList.remove("hidden");
        $("#showAuthBtn").classList.add("hidden");
        $("#syncStatus").textContent = "● Menghubungkan...";
        $("#authMsg").textContent = "";

        if (unsubscribe) unsubscribe();

        unsubscribe = onSnapshot(
          doc(db, "users", u.uid, "data", "main"),
          snap => {
            if (snap.exists()) {
              data = normalizeData(snap.data());
              saveLocal();
              $("#syncStatus").textContent = "● Tersinkron";
              render();
            } else {
              // Dokumen akun baru belum ada: mulai dari data kosong,
              // bukan mengunggah cache lokal dari sesi/perangkat lain.
              data = normalizeData();
              syncCloud();
            }
          },
          error => {
            console.error("Gagal membaca data Firebase:", error);
            $("#syncStatus").textContent = "● Gagal sinkron";
            toast("Tidak dapat memuat data Firebase. Periksa koneksi dan izin.");
          }
        );
      } else {
        if (unsubscribe) unsubscribe();
        unsubscribe = null;
        mode = "locked";

        // Data lokal/backup tidak dihapus; hanya antarmuka aplikasi yang dikunci.
        $("#mainContent").classList.add("hidden");
        $("#authGate").classList.remove("hidden");
        $("#accountInfo").textContent = "Masuk untuk mengakses data keuangan dan sinkronisasi.";
        $("#logoutBtn").classList.add("hidden");
        $("#showAuthBtn").classList.add("hidden");
        $("#authMsg").textContent = "Silakan masuk untuk menggunakan SisaBerapa.";
      }
    });
  } catch (e) {
    console.error(e);
    mode = "locked";
    $("#mainContent").classList.add("hidden");
    $("#authGate").classList.remove("hidden");
    $("#authMsg").textContent = "Firebase gagal dimuat. Periksa konfigurasi dan koneksi internet, lalu muat ulang halaman.";
  }
} else {
  mode = "locked";
  $("#mainContent").classList.add("hidden");
  $("#authGate").classList.remove("hidden");
  $("#authMsg").textContent = "Firebase belum dikonfigurasi. Login wajib diaktifkan sebelum aplikasi dapat digunakan.";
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
  if (!user || mode !== "cloud") return;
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
  if (!user || mode !== "cloud") return;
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

 
const legend = entries.map(([category, amount], index) => {
  const percentage = Math.round(amount / total * 100);

  const largestTag = index === 0
    ? '<span style="margin-left:6px;padding:3px 7px;border-radius:20px;background:rgba(22,164,119,.15);color:#16a477;font-size:10px;font-weight:700;">TERBESAR</span>'
    : "";

  return `
    <div style="display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:12px;padding:9px 0;border-bottom:1px solid var(--border);">
      <div style="display:flex;align-items:center;gap:9px;min-width:0;flex-wrap:wrap;">
        <span style="width:10px;height:10px;flex:0 0 10px;border-radius:50%;background:${palette[index % palette.length]};"></span>
        <span style="overflow-wrap:anywhere;">${esc(category)}</span>${largestTag}
      </div>
      <div style="text-align:right;white-space:nowrap;">
        <strong>${fmt(amount)}</strong>
        <small class="muted" style="display:block;">${percentage}%</small>
      </div>
    </div>
  `;
}).join("");

  $("#dashboardCategoryContent").innerHTML = `
    <div role="img" aria-label="Grafik donat pengeluaran berdasarkan kategori"
      style="position:relative;width:170px;height:170px;flex:0 0 170px;border-radius:50%;background:conic-gradient(${stops.join(",")});">
      <div style="position:absolute;inset:27px;border-radius:50%;background:var(--panel);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:8px;">
        <small class="muted">Total keluar</small>
        <strong style="font-size:15px;">${fmt(total)}</strong>
      </div>
    </div>
    <div style="flex:1 1 230px;min-width:0;">${legend}</div>
  `;
}

function drawDashboardChart(income, expense) {
  const canvas = $("#dashboardChart");
  if (!canvas) return;
  const width = Math.max(240, canvas.clientWidth || 600);
  const height = 190;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const max = Math.max(income, expense, 1);
  const bars = [
    { label: "Pemasukan", value: income, color: "#16a477" },
    { label: "Pengeluaran", value: expense, color: "#df626c" }
  ];
  const barWidth = Math.min(110, width * 0.22);
  const centers = [width * 0.30, width * 0.70];
  bars.forEach((bar, index) => {
    const barHeight = bar.value > 0 ? Math.max(4, bar.value / max * 112) : 0;
    const x = centers[index] - barWidth / 2;
    const y = 139 - barHeight;
    ctx.fillStyle = bar.color;
    if (barHeight > 0) {
      ctx.beginPath();
      ctx.roundRect(x, y, barWidth, barHeight, 7);
      ctx.fill();
    }
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--text").trim() || "#f4f7fa";
    ctx.font = "600 11px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(bar.value ? fmt(bar.value) : "Rp0", centers[index], Math.max(15, y - 9));
    ctx.font = "12px sans-serif";
    ctx.fillText(bar.label, centers[index], 166);
  });
}

// ==========================================
// SAVING GOALS PAGE
// ==========================================

function renderGoals() {
  const host = $("#goalList");
  if (!host) return;

  const goals = Array.isArray(data.goals) ? data.goals : [];
  const savedTotal = goals.reduce((n, g) => n + Number(g.saved || 0), 0);
  const targetTotal = goals.reduce((n, g) => n + Number(g.target || 0), 0);
  const completed = goals.filter(g => Number(g.target) > 0 && Number(g.saved || 0) >= Number(g.target)).length;

  $("#goalsSavedTotal").textContent = fmt(savedTotal);
  $("#goalsTargetTotal").textContent = fmt(targetTotal);
  $("#goalsCompleted").textContent = `${completed} / ${goals.length}`;

  host.innerHTML = goals.map(goal => {
    const target = Math.max(0, Number(goal.target || 0));
    const saved = Math.max(0, Number(goal.saved || 0));
    const pct = target > 0 ? Math.min(100, Math.round(saved / target * 100)) : 0;
    const done = target > 0 && saved >= target;
    const history = data.goalTransactions
      .filter(entry => entry.goalId === goal.id)
      .slice()
      .sort((a, b) => String(b.date).localeCompare(String(a.date)))
      .slice(0, 4);
    return `
      <article class="goal-card">
        <div class="goal-card-head">
          <div><span class="eyebrow">${done ? "TARGET TERCAPAI" : "TARGET TABUNGAN"}</span>
          <h2>${esc(goal.name || "Target tanpa nama")}</h2></div>
          <span class="goal-percent">${pct}%</span>
        </div>
        <div class="goal-progress"><span style="width:${pct}%"></span></div>
        <div class="goal-amounts"><strong>${fmt(saved)}</strong><span>dari ${fmt(target)}</span></div>
        <p class="goal-remaining">${done ? "Selamat! Target sudah tercapai." : `Kurang ${fmt(Math.max(0, target - saved))} lagi`}</p>
        <div class="goal-actions">
          <button class="primary" data-goal-action="add" data-goal-id="${esc(goal.id)}">＋ Tambah tabungan</button>
          <button class="secondary" data-goal-action="withdraw" data-goal-id="${esc(goal.id)}">Tarik</button>
          <button class="secondary" data-goal-action="edit" data-goal-id="${esc(goal.id)}">Edit</button>
          <button class="secondary" data-goal-action="delete" data-goal-id="${esc(goal.id)}">Hapus</button>
        </div>
        ${history.length ? `<div class="goal-history"><span class="muted">Riwayat alokasi terbaru</span>${history.map(entry => `
          <div class="goal-history-row"><span>${entry.type === "deposit" ? "Masuk ke target" : "Ditarik dari target"} · ${esc(entry.date || "")}</span><strong>${entry.type === "deposit" ? "−" : "+"}${fmt(entry.amount)}</strong></div>
        `).join("")}</div>` : ""}
      </article>`;
  }).join("") || '<div class="panel empty goal-empty">Belum ada target tabungan. Buat target pertama, misalnya Dana darurat, Liburan, atau Gadget baru.</div>';
}

function openGoalForm(goal = null) {
  const editing = Boolean(goal);
  openModal(
    editing ? "Edit target tabungan" : "Buat target tabungan",
    `
      ${field("Nama target", "name", "text", goal?.name || "")}
      ${field("Nominal target (Rp)", "target", "number", goal ? String(goal.target) : "", 'min="1" step="1"')}
      ${editing ? '<p class="muted">Saldo tabungan tidak diedit di sini. Gunakan tombol Tambah tabungan atau Tarik agar saldo dompet ikut diperbarui.</p>' : '<p class="muted">Saldo awal target dimulai dari Rp0. Tambahkan dana dari salah satu dompet setelah target dibuat.</p>'}
    `,
    values => {
      const name = String(values.name || "").trim();
      const target = Number(values.target);
      if (!name) { toast("Nama target wajib diisi."); return false; }
      if (!Number.isFinite(target) || target <= 0) {
        toast("Nominal target tidak valid."); return false;
      }
      if (editing) {
        goal.name = name;
        goal.target = target;
      } else {
        data.goals.push({ id: crypto.randomUUID(), name, target, saved: 0, createdAt: today() });
      }
      persist();
      toast(editing ? "Target berhasil diperbarui." : "Target tabungan dibuat.");
    }
  );
}

function addGoalSavings(goal) {
  if (!data.wallets.length) {
    toast("Tambahkan dompet terlebih dahulu.");
    return;
  }
  openModal(
    "Tambah tabungan dari dompet",
    `
      <p class="muted">Target: <strong>${esc(goal.name)}</strong></p>
      <p class="muted">Terkumpul saat ini: <strong>${fmt(goal.saved || 0)}</strong></p>
      ${field("Nominal yang dialokasikan (Rp)", "amount", "number", "", 'min="1" step="1"')}
      ${walletSelectField("Ambil dana dari dompet", "walletId", data.wallets[0]?.id)}
      <p class="muted">Dana akan mengurangi saldo tersedia di dompet, tetapi tetap dihitung dalam total kekayaan.</p>
    `,
    values => {
      const amount = Number(values.amount);
      const wallet = data.wallets.find(item => item.id === values.walletId);
      if (!Number.isFinite(amount) || amount <= 0) {
        toast("Nominal tabungan harus lebih dari nol."); return false;
      }
      if (!wallet) { toast("Pilih dompet sumber dana."); return false; }
      const available = walletBalance(wallet);
      if (amount > available) {
        toast(`Saldo ${wallet.name} tidak cukup. Tersedia ${fmt(available)}.`); return false;
      }
      goal.saved = Number(goal.saved || 0) + amount;
      data.goalTransactions.push({
        id: crypto.randomUUID(), goalId: goal.id, walletId: wallet.id,
        type: "deposit", amount, date: today()
      });
      persist();
      toast("Tabungan dialokasikan dari dompet.");
    }
  );
}

function withdrawGoalSavings(goal) {
  if (!data.wallets.length) {
    toast("Tidak ada dompet tujuan.");
    return;
  }
  openModal(
    "Tarik tabungan ke dompet",
    `
      <p class="muted">Target: <strong>${esc(goal.name)}</strong></p>
      <p class="muted">Terkumpul saat ini: <strong>${fmt(goal.saved || 0)}</strong></p>
      ${field("Nominal yang ditarik (Rp)", "amount", "number", "", 'min="1" step="1"')}
      ${walletSelectField("Masukkan dana ke dompet", "walletId", data.wallets[0]?.id)}
    `,
    values => {
      const amount = Number(values.amount);
      const wallet = data.wallets.find(item => item.id === values.walletId);
      const saved = Number(goal.saved || 0);
      if (!Number.isFinite(amount) || amount <= 0) {
        toast("Nominal penarikan harus lebih dari nol."); return false;
      }
      if (amount > saved) {
        toast(`Saldo target tidak cukup. Tersedia ${fmt(saved)}.`); return false;
      }
      if (!wallet) { toast("Pilih dompet tujuan."); return false; }
      goal.saved = saved - amount;
      data.goalTransactions.push({
        id: crypto.randomUUID(), goalId: goal.id, walletId: wallet.id,
        type: "withdraw", amount, date: today()
      });
      persist();
      toast("Tabungan dikembalikan ke dompet.");
    }
  );
}

$("#addGoalBtn")?.addEventListener("click", () => openGoalForm());

$("#goalList")?.addEventListener("click", event => {
  const button = event.target.closest("[data-goal-action]");
  if (!button) return;
  const goal = data.goals.find(item => item.id === button.dataset.goalId);
  if (!goal) return;
  const action = button.dataset.goalAction;
  if (action === "add") addGoalSavings(goal);
  if (action === "withdraw") withdrawGoalSavings(goal);
  if (action === "edit") openGoalForm(goal);
  if (action === "delete") {
    if (Number(goal.saved || 0) > 0) {
      toast("Tarik seluruh tabungan ke dompet sebelum menghapus target.");
      return;
    }
    if (!confirm(`Hapus target "${goal.name}"?`)) return;
    data.goals = data.goals.filter(item => item.id !== goal.id);
    persist();
    toast("Target tabungan dihapus.");
  }
});

// ==========================================
// WALLET PAGE
// ==========================================


function renderWallets() {
  const groups = {
    cash: data.wallets.filter(w => w.type === "cash"),
    bank: data.wallets.filter(w => w.type === "bank"),
    ewallet: data.wallets.filter(w => w.type === "ewallet")
  };

  const groupTotal = list =>
    list.reduce((total, wallet) => total + walletBalance(wallet), 0);

$("#walletTotal").textContent = fmt(walletTotalBalance());
  $("#walletCount").textContent = `${data.wallets.length} dompet aktif`;
  $("#cashTotal").textContent = fmt(groupTotal(groups.cash));
  $("#bankTotal").textContent = fmt(groupTotal(groups.bank));
  $("#ewalletTotal").textContent = fmt(groupTotal(groups.ewallet));

  const card = wallet => `
    <article class="wallet-card wallet-${esc(wallet.type)}">
      <div class="wallet-card-top">
        <span class="wallet-card-type">${esc(walletTypeName(wallet.type))}</span>
        <span class="wallet-card-icon">
          ${wallet.type === "cash" ? "◫" : wallet.type === "bank" ? "▤" : "◉"}
        </span>
      </div>

      <strong class="wallet-card-name">${esc(wallet.name)}</strong>
      <span class="wallet-card-balance">${fmt(walletBalance(wallet))}</span>
      <span class="wallet-card-caption">Saldo tersedia</span>

      <div class="wallet-actions">
        <button
          type="button"
          class="secondary"
          data-wallet-action="detail"
          data-wallet-id="${esc(wallet.id)}"
        >Lihat detail</button>
        <button
          type="button"
          class="secondary"
          data-wallet-action="edit"
          data-wallet-id="${esc(wallet.id)}"
        >✎ Edit</button>

        ${
          wallet.type !== "cash"
            ? `
              <button
                type="button"
                class="secondary"
                data-wallet-action="delete"
                data-wallet-id="${esc(wallet.id)}"
              >Hapus</button>
            `
            : ""
        }
      </div>
    </article>
  `;

  const empty = message =>
    `<div class="wallet-empty">${message}</div>`;

  $("#cashWalletList").innerHTML =
    groups.cash.map(card).join("") ||
    empty("Wallet Cash belum tersedia.");

  $("#bankWalletList").innerHTML =
    groups.bank.map(card).join("") ||
    empty("Belum ada rekening bank. Tambahkan rekening pertamamu.");

  $("#ewalletWalletList").innerHTML =
    groups.ewallet.map(card).join("") ||
    empty("Belum ada E-Wallet. Tambahkan dompet digitalmu.");

  bindWalletActions();
  renderWalletDetail();
}

function openWalletDetail(walletId) {
  selectedWalletId = walletId;
  walletDetailMonth = monthNow();
  $("#walletGroups").classList.add("hidden");
  $("#walletDetail").classList.remove("hidden");
  renderWalletDetail();
  $("#walletDetail").scrollIntoView({ behavior: "smooth", block: "start" });
}

function closeWalletDetail() {
  selectedWalletId = null;
  $("#walletDetail").classList.add("hidden");
  $("#walletGroups").classList.remove("hidden");
}

function renderWalletDetail() {
  const host = $("#walletDetail");
  if (!host || !selectedWalletId) return;

  const wallet = data.wallets.find(w => w.id === selectedWalletId);
  if (!wallet) {
    closeWalletDetail();
    return;
  }

  const month = $("#walletDetailMonth")?.value || walletDetailMonth || monthNow();
  walletDetailMonth = month;
  const periodEnd = `${month}-31`;

  // Gabungkan transaksi dompet dan alokasi tabungan agar saldo berjalan
  // di riwayat sama dengan perhitungan saldo tersedia.
  const events = [];

  data.transactions.forEach((transaction, index) => {
    const belongsToWallet =
      transaction.walletId === wallet.id ||
      (transaction.type === "transfer" && transaction.toWalletId === wallet.id);

    if (!belongsToWallet || !transaction.date || transaction.date > periodEnd) return;

    events.push({
      date: transaction.date,
      order: index,
      kind: "transaction",
      transaction
    });
  });

  data.goalTransactions.forEach((entry, index) => {
    if (entry.walletId !== wallet.id || !entry.date || entry.date > periodEnd) return;

    const goal = data.goals.find(item => item.id === entry.goalId);
    events.push({
      date: entry.date,
      order: data.transactions.length + index,
      kind: "goal",
      goalTransaction: entry,
      goalName: goal?.name || "Target tabungan"
    });
  });

  events.sort((a, b) =>
    a.date.localeCompare(b.date) || a.order - b.order
  );

  let running = Number(wallet.balance || 0);

  const ledger = events.map(event => {
    let signed = 0;
    let label = "";
    let direction = "";
    let title = "";

    if (event.kind === "goal") {
      const entry = event.goalTransaction;
      const amount = Number(entry.amount || 0);
      const isDeposit = entry.type === "deposit";

      signed = isDeposit ? -amount : amount;
      label = isDeposit ? "Alokasi tabungan" : "Penarikan tabungan";
      direction = isDeposit
        ? `Dialokasikan ke ${event.goalName}`
        : `Ditarik dari ${event.goalName}`;
      title = event.goalName;
    } else {
      const t = event.transaction;
      title = t.title || "Transaksi";
      label = t.category || (t.type === "transfer" ? "Transfer" : "Transaksi");

      if (t.type === "income" && t.walletId === wallet.id) {
        signed = Number(t.amount || 0);
        direction = "Pemasukan";
      } else if (t.type === "expense" && t.walletId === wallet.id) {
        signed = -Number(t.amount || 0);
        direction = "Pengeluaran";
      } else if (t.type === "transfer" && t.walletId === wallet.id) {
        signed = -Number(t.amount || 0);
        label = "Transfer keluar";
        direction = `Transfer ke ${walletName(t.toWalletId)}`;
      } else if (t.type === "transfer" && t.toWalletId === wallet.id) {
        signed = Number(t.amount || 0);
        label = "Transfer masuk";
        direction = `Transfer dari ${walletName(t.walletId)}`;
      }
    }

    running += signed;

    return {
      date: event.date,
      kind: event.kind,
      transaction: event.transaction || null,
      signed,
      balance: running,
      direction,
      label,
      title
    };
  });

  const monthRows = ledger.filter(row => row.date.startsWith(month));

  const totals = monthRows.reduce((acc, row) => {
    if (row.kind === "goal") {
      if (row.signed < 0) acc.savingsAllocated += Math.abs(row.signed);
      if (row.signed > 0) acc.savingsWithdrawn += row.signed;
      return acc;
    }

    const t = row.transaction;
    if (t.type === "income" && t.walletId === wallet.id) acc.income += Number(t.amount || 0);
    if (t.type === "expense" && t.walletId === wallet.id) acc.expense += Number(t.amount || 0);
    if (t.type === "transfer" && t.toWalletId === wallet.id) acc.transferIn += Number(t.amount || 0);
    if (t.type === "transfer" && t.walletId === wallet.id) acc.transferOut += Number(t.amount || 0);
    return acc;
  }, {
    income: 0,
    expense: 0,
    transferIn: 0,
    transferOut: 0,
    savingsAllocated: 0,
    savingsWithdrawn: 0
  });

  const currentBalance = walletBalance(wallet);

  const rowsHtml = monthRows.slice().reverse().map(row => {
    const positive = row.signed > 0;
    const sign = positive ? "+" : row.signed < 0 ? "−" : "";
    const typeClass = positive ? "positive" : row.signed < 0 ? "negative" : "";
    const icon = row.kind === "goal"
      ? "◎"
      : row.transaction?.type === "transfer"
        ? "↔"
        : positive ? "↙" : "↗";

    return `
      <div class="wallet-ledger-row">
        <div class="wallet-ledger-icon">${icon}</div>
        <div class="wallet-ledger-meta">
          <strong>${esc(row.title)}</strong>
          <small>${esc(row.label)} · ${esc(row.date)} · ${esc(row.direction)}</small>
        </div>
        <div class="wallet-ledger-values">
          <strong class="${typeClass}">${sign}${fmt(Math.abs(row.signed))}</strong>
          <small>Saldo: ${fmt(row.balance)}</small>
        </div>
      </div>
    `;
  }).join("");

  host.innerHTML = `
    <div class="wallet-detail-head">
      <div>
        <button type="button" class="text-btn" id="backToWallets">← Kembali ke semua dompet</button>
        <p class="eyebrow">${esc(walletTypeName(wallet.type))}</p>
        <h2>${esc(wallet.name)}</h2>
        <p class="muted">Saldo tersedia saat ini</p>
        <strong class="wallet-detail-current">${fmt(currentBalance)}</strong>
      </div>
      <label class="wallet-month-filter">Periode
        <input type="month" id="walletDetailMonth" value="${esc(month)}">
      </label>
    </div>
    <div class="wallet-detail-stats">
      <article><small>Pemasukan</small><strong class="positive">${fmt(totals.income)}</strong></article>
      <article><small>Pengeluaran</small><strong class="negative">${fmt(totals.expense)}</strong></article>
      <article><small>Transfer masuk</small><strong>${fmt(totals.transferIn)}</strong></article>
      <article><small>Transfer keluar</small><strong>${fmt(totals.transferOut)}</strong></article>
      <article><small>Alokasi tabungan</small><strong class="negative">${fmt(totals.savingsAllocated)}</strong></article>
      <article><small>Penarikan tabungan</small><strong class="positive">${fmt(totals.savingsWithdrawn)}</strong></article>
    </div>
    <section class="panel wallet-ledger">
      <div class="section-title"><h2>Riwayat transaksi</h2><span class="muted">${monthRows.length} aktivitas</span></div>
      ${rowsHtml || '<div class="empty">Belum ada aktivitas pada periode ini.</div>'}
    </section>
  `;

  $("#backToWallets").onclick = closeWalletDetail;
  $("#walletDetailMonth").onchange = event => {
    walletDetailMonth = event.target.value || monthNow();
    renderWalletDetail();
  };
}

function bindWalletActions() {
  [
    "#cashWalletList",
    "#bankWalletList",
    "#ewalletWalletList"
  ].forEach(selector => {
    const container = $(selector);

    if (!container || container.dataset.actionsBound) return;

    container.dataset.actionsBound = "true";

    container.addEventListener("click", event => {
      const button = event.target.closest("[data-wallet-action]");

      if (!button) return;

      const walletId = button.dataset.walletId;
      const action = button.dataset.walletAction;

      if (action === "detail") {
        openWalletDetail(walletId);
      }

      if (action === "edit") {
        editWallet(walletId);
      }

      if (action === "delete") {
        deleteWallet(walletId);
      }
    });
  });
}

// ==========================================
// EDIT WALLET
// ==========================================

function editWallet(walletId) {
  const wallet = data.wallets.find(w => w.id === walletId);

  if (!wallet) {
    toast("Wallet tidak ditemukan.");
    return;
  }

  openModal(
    "Edit dompet",

    `
      <label>
        Jenis dompet
        <input
          type="text"
          value="${esc(walletTypeName(wallet.type))}"
          disabled
        >
      </label>

      ${field("Nama dompet", "name", "text", wallet.name)}

      ${field(
        "Saldo awal (Rp)",
        "balance",
        "number",
        String(wallet.balance),
        'min="0" step="1"'
      )}

      <p class="muted">
        Perubahan saldo awal akan memengaruhi saldo tersedia.
        Transaksi yang sudah tercatat tidak akan diubah.
      </p>
    `,

    v => {
      const newName = String(v.name || "").trim();
      const newBalance = Number(v.balance);

      if (!newName) {
        toast("Nama dompet wajib diisi.");
        return false;
      }

      if (!Number.isFinite(newBalance) || newBalance < 0) {
        toast("Saldo awal tidak valid.");
        return false;
      }

      if (
        newBalance !== Number(wallet.balance || 0) &&
        !confirm(
          `Ubah saldo awal ${wallet.name} dari ${fmt(wallet.balance)} menjadi ${fmt(newBalance)}?`
        )
      ) {
        return false;
      }

      wallet.name = newName;
      wallet.balance = newBalance;

      persist();
      toast("Dompet berhasil diperbarui.");
    }
  );
}

// ==========================================
// DELETE WALLET
// ==========================================

function deleteWallet(walletId) {
  const wallet = data.wallets.find(w => w.id === walletId);

  if (!wallet) {
    toast("Wallet tidak ditemukan.");
    return;
  }

  if (wallet.type === "cash") {
    toast("Wallet Cash utama tidak dapat dihapus.");
    return;
  }

  const hasTransactions = data.transactions.some(t =>
    t.walletId === walletId ||
    t.toWalletId === walletId
  );

  const hasSavingsHistory = data.goalTransactions.some(
    entry => entry.walletId === walletId
  );

  if (hasTransactions || hasSavingsHistory) {
    toast(
      "Wallet memiliki riwayat transaksi atau alokasi tabungan. Tidak dapat dihapus agar riwayat tetap aman."
    );
    return;
  }

  const balance = walletBalance(wallet);

  if (Math.abs(balance) > 0.001) {
    toast(
      `Saldo ${wallet.name} masih ${fmt(balance)}. Kosongkan saldo terlebih dahulu.`
    );
    return;
  }

  const confirmed = confirm(
    `Hapus wallet ${wallet.name}?\n\nWallet ini tidak memiliki riwayat transaksi dan saldonya nol.`
  );

  if (!confirmed) return;

  data.wallets = data.wallets.filter(w => w.id !== walletId);

  persist();
  toast("Wallet berhasil dihapus.");
}

// TRANSACTION DISPLAY
// ==========================================

function txHtml(t, showActions = false) {
  let icon = "↗";
  let amountClass = "negative";
  let amountPrefix = "−";
  let walletText = walletName(t.walletId);

  if (t.type === "income") {
    icon = "↙";
    amountClass = "positive";
    amountPrefix = "+";
  }

  if (t.type === "transfer") {
    icon = "↔";
    amountClass = "";
    amountPrefix = "";
    walletText = walletName(t.walletId) + " → " + walletName(t.toWalletId);
  }

  return `
    <div class="tx-row">
      <div class="tx-icon">${icon}</div>
      <div class="tx-meta">
        <strong>${esc(t.title || "Transaksi")}</strong>
        <small>${esc(t.category || "Transfer")} · ${esc(t.date || "")} · ${esc(walletText)}</small>
      </div>
      <div class="tx-amount ${amountClass}">${amountPrefix}${fmt(t.amount)}</div>
      ${showActions ? `
        <div class="tx-actions">
          <button type="button" class="secondary" data-tx-action="edit" data-tx-id="${esc(t.id)}">Edit</button>
          <button type="button" class="secondary" data-tx-action="delete" data-tx-id="${esc(t.id)}">Hapus</button>
        </div>
      ` : ""}
    </div>
  `;
}

function esc(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

// ==========================================
// TRANSACTION FILTER
// ==========================================


function filterTx() {
  const q = $("#txSearch").value.toLowerCase();
  const filter = $("#txFilter").value;

  return data.transactions
    .filter(t =>
      (t.date || "").startsWith(transactionMonth) &&
      (filter === "all" || t.type === filter) &&
      (`${t.title} ${t.category || ""} ${walletName(t.walletId)}`
        .toLowerCase()
        .includes(q))
    )
    .sort((a, b) => b.date.localeCompare(a.date));
}


$("#txSearch").oninput = () => {
  $("#transactionList").innerHTML =
    filterTx().map(t => txHtml(t, true)).join("") ||
    '<div class="empty">Tidak ditemukan.</div>';
};

$("#txFilter").onchange = () => {
  $("#transactionList").innerHTML =
    filterTx().map(t => txHtml(t, true)).join("") ||
    '<div class="empty">Belum ada transaksi.</div>';
};

// ==========================================
// TRANSACTION FORM
// ==========================================

const transactionCategories = [
  "Makan", "Transportasi", "Kos", "Cicilan", "Belanja", "Pulsa",
  "Subscription", "Hiburan", "Gaji", "Freelance", "Kesehatan", "Lainnya"
];

function transactionForm(transaction = null) {
  if (!data.wallets.length) {
    toast("Tambahkan dompet terlebih dahulu.");
    return;
  }

  const editing = Boolean(transaction);
  const current = transaction || {
    type: "expense",
    title: "",
    amount: "",
    category: "Makan",
    walletId: data.wallets[0]?.id,
    toWalletId: data.wallets[1]?.id || data.wallets[0]?.id,
    date: today()
  };

  openModal(
    editing ? "Edit transaksi" : "Tambah transaksi",
    `
      ${selectField("Jenis transaksi", "type", ["expense", "income", "transfer"], current.type)}
      ${field("Nama transaksi", "title", "text", current.title || "")}
      ${field("Nominal (Rp)", "amount", "number", String(current.amount ?? ""), 'min="1" step="1"')}
      ${selectField("Kategori", "category", transactionCategories, current.category || "Makan")}
      ${walletSelectField("Dompet sumber", "walletId", current.walletId || data.wallets[0]?.id)}
      ${walletSelectField("Dompet tujuan (khusus transfer)", "toWalletId", current.toWalletId || data.wallets[1]?.id || data.wallets[0]?.id)}
      ${field("Tanggal", "date", "date", current.date || today())}
      <p class="muted">Transfer hanya memindahkan saldo antar-dompet dan tidak dihitung sebagai pemasukan atau pengeluaran.</p>
    `,
    values => saveTransaction(values, transaction)
  );
}

function saveTransaction(values, existing = null) {
  const amount = Number(values.amount);
  const title = String(values.title || "").trim();

  if (!title) {
    toast("Nama transaksi wajib diisi.");
    return false;
  }

  if (!Number.isFinite(amount) || amount <= 0) {
    toast("Nominal transaksi tidak valid.");
    return false;
  }

  if (!["expense", "income", "transfer"].includes(values.type)) {
    toast("Jenis transaksi tidak valid.");
    return false;
  }

  if (!values.date || !/^\d{4}-\d{2}-\d{2}$/.test(values.date)) {
    toast("Tanggal transaksi tidak valid.");
    return false;
  }

  if (!data.wallets.some(wallet => wallet.id === values.walletId)) {
    toast("Dompet sumber tidak ditemukan.");
    return false;
  }

  if (values.type === "transfer") {
    if (data.wallets.length < 2) {
      toast("Tambahkan minimal dua dompet untuk transfer.");
      return false;
    }

    if (values.walletId === values.toWalletId) {
      toast("Dompet sumber dan tujuan harus berbeda.");
      return false;
    }

    if (!data.wallets.some(wallet => wallet.id === values.toWalletId)) {
      toast("Dompet tujuan tidak ditemukan.");
      return false;
    }
  }

  const updated = {
    ...(existing || {}),
    id: existing?.id || crypto.randomUUID(),
    type: values.type,
    title,
    category: values.type === "transfer" ? "Transfer" : values.category,
    amount,
    date: values.date,
    walletId: values.walletId
  };

  if (values.type === "transfer") {
    updated.toWalletId = values.toWalletId;
  } else {
    delete updated.toWalletId;
  }

  if (existing) {
    const index = data.transactions.findIndex(item => item.id === existing.id);

    if (index < 0) {
      toast("Transaksi tidak ditemukan. Muat ulang daftar transaksi.");
      return false;
    }

    data.transactions[index] = updated;
  } else {
    data.transactions.push(updated);
  }

  persist();

  toast(existing
    ? "Transaksi berhasil diperbarui."
    : "Transaksi berhasil disimpan."
  );

  return true;
}

function deleteTransaction(transactionId) {
  const transaction = data.transactions.find(item => item.id === transactionId);

  if (!transaction) {
    toast("Transaksi tidak ditemukan.");
    return;
  }

  const description = `${transaction.title || "Transaksi"} · ${fmt(transaction.amount)}`;

  if (!confirm(`Hapus transaksi ini?\n\n${description}\n\nSaldo dompet dan laporan akan dihitung ulang.`)) {
    return;
  }

  data.transactions = data.transactions.filter(item => item.id !== transactionId);

  persist();
  toast("Transaksi berhasil dihapus.");
}

$("#transactionList").addEventListener("click", event => {
  const button = event.target.closest("[data-tx-action]");

  if (!button) return;

  const transaction = data.transactions.find(item => item.id === button.dataset.txId);

  if (!transaction) {
    toast("Transaksi tidak ditemukan.");
    return;
  }

  if (button.dataset.txAction === "edit") {
    transactionForm(transaction);
  }

  if (button.dataset.txAction === "delete") {
    deleteTransaction(transaction.id);
  }
});

$("#quickAdd").onclick = () => transactionForm();
$("#addTransaction").onclick = () => transactionForm();
$("#addWalletBtn").onclick = () => openFeature("wallet");
// ==========================================
// BUDGET SYSTEM
// ==========================================


function renderBudgets() {
  const host = $("#budgetList");
  const overview = $("#budgetOverview");

  const selected = data.budgets.filter(
    b => (b.month || monthNow()) === budgetMonth
  );

  const selectedTx = monthTx(budgetMonth);

  const spentFor = budget => selectedTx
    .filter(t =>
      t.type === "expense" &&
      t.category === budget.category
    )
    .reduce((total, t) => total + Number(t.amount || 0), 0);

  const totalLimit = selected.reduce(
    (total, b) => total + Number(b.limit || 0), 0
  );

  const totalSpent = selected.reduce(
    (total, b) => total + spentFor(b), 0
  );

  const summary = $("#budgetMonthSummary");

  if (summary) {
    summary.innerHTML = `
      <article class="stat">
        <span class="muted">Total anggaran</span>
        <strong>${fmt(totalLimit)}</strong>
      </article>
      <article class="stat">
        <span class="muted">Total terpakai</span>
        <strong class="negative">${fmt(totalSpent)}</strong>
      </article>
    `;
  }

  host.innerHTML = selected.map(b => {
    const spent = spentFor(b);
    const limit = Number(b.limit || 0);
    const pct = limit > 0
      ? Math.round(spent / limit * 100)
      : 0;

    const warning = pct >= 100
      ? `<p style="color:#df626c;">⚠ Anggaran terlampaui.</p>`
      : pct >= 80
        ? `<p style="color:#e5a64b;">⚠ Anggaran sudah terpakai ${pct}%.</p>`
        : "";

    return `
      <article class="budget-item">
        <div class="budget-top">
          <span>${esc(b.category)}</span>
          <span style="display:flex;align-items:center;gap:10px;">
            <span>${fmt(spent)} / ${fmt(limit)}</span>
            <button type="button" class="secondary" data-budget-delete="${esc(b.id)}" style="padding:5px 9px;font-size:11px;">Hapus</button>
          </span>
        </div>

        <div class="bar">
          <span
            class="${spent > limit ? "over" : ""}"
            style="width:${Math.min(100, pct)}%"
          ></span>
        </div>

        <div class="budget-foot">
          <span>${pct}% terpakai</span>
          <span>Sisa ${fmt(Math.max(0, limit - spent))}</span>
        </div>
        ${warning}
      </article>
    `;
  }).join("") ||
    '<div class="panel empty">Belum ada anggaran untuk bulan ini.</div>';

  if (overview) {
    const dashboardBudgets = data.budgets
      .filter(b => (b.month || monthNow()) === dashboardMonth)
      .slice(0, 3);

    const dashboardTx = monthTx(dashboardMonth);

    overview.innerHTML = dashboardBudgets.map(b => {
      const spent = dashboardTx
        .filter(t =>
          t.type === "expense" &&
          t.category === b.category
        )
        .reduce((total, t) => total + Number(t.amount || 0), 0);

      const limit = Number(b.limit || 0);
      const pct = limit > 0
        ? Math.min(100, spent / limit * 100)
        : 0;

      return `
        <div class="budget-item">
          <div class="budget-top">
            <span>${esc(b.category)}</span>
            <span>${fmt(spent)} / ${fmt(limit)}</span>
          </div>
          <div class="bar">
            <span style="width:${pct}%"></span>
          </div>
        </div>
      `;
    }).join("") ||
      '<div class="empty">Belum ada anggaran.</div>';
  }
}

// Hapus anggaran yang dipilih tanpa mengubah transaksi atau kategori lainnya.
$("#budgetList").addEventListener("click", event => {
  const button = event.target.closest("[data-budget-delete]");
  if (!button) return;

  const budgetId = button.dataset.budgetDelete;
  const budget = data.budgets.find(item => item.id === budgetId);
  if (!budget) return;

  const label = `${budget.category} — ${fmt(Number(budget.limit || 0))}`;
  if (!confirm(`Hapus anggaran \"${label}\"? Transaksi yang sudah tercatat tidak akan dihapus.`)) return;

  data.budgets = data.budgets.filter(item => item.id !== budgetId);
  persist();
  toast("Anggaran berhasil dihapus.");
});


$("#addBudget").onclick = () => {
  openModal(
    "Buat anggaran",

    `
      ${field("Kategori", "category")}
      ${field("Batas anggaran (Rp)", "limit", "number", "", 'min="1"')}
      ${field("Bulan", "month", "month", budgetMonth)}
    `,

    v => {
      data.budgets.push({
        ...v,
        id: crypto.randomUUID(),
        limit: Number(v.limit)
      });

      persist();
      toast("Budget dibuat.");
    }
  );
};

// ==========================================
// REPORT SYSTEM
// ==========================================

function drawReport() {
  const month = $("#reportMonth").value || monthNow();
  const tx = monthTx(month);

  const income = sum(tx, "income");
  const expense = sum(tx, "expense");

  $("#reportIncome").textContent = fmt(income);
  $("#reportExpense").textContent = fmt(expense);

  const categories = {};

  tx.filter(t => t.type === "expense").forEach(t => {
    categories[t.category] =
      (categories[t.category] || 0) + Number(t.amount);
  });

  $("#categoryReport").innerHTML =
    Object.entries(categories)
      .sort((a, b) => b[1] - a[1])
      .map(([key, value]) => `
        <div class="budget-top">
          <span>${esc(key)}</span>
          <strong>${fmt(value)}</strong>
        </div>
      `)
      .join("") ||
    '<div class="empty">Belum ada pengeluaran.</div>';

  const canvas = $("#cashChart");
  const ctx = canvas.getContext("2d");

  const dpr = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = 210;

  canvas.width = width * dpr;
  canvas.height = height * dpr;

  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, width, height);

  const values = [income, expense];
  const max = Math.max(...values, 1);

  values.forEach((value, i) => {
    const x = width * 0.25 + i * width * 0.48;
    const barHeight = value / max * 145;

    ctx.fillStyle = i ? "#df626c" : "#16a477";
    ctx.beginPath();

    ctx.roundRect(
      x,
      160 - barHeight,
      width * 0.22,
      barHeight,
      7
    );

    ctx.fill();

    ctx.fillStyle =
      getComputedStyle(document.documentElement)
        .getPropertyValue("--text");

    ctx.font = "12px sans-serif";
    ctx.textAlign = "center";

    ctx.fillText(
      i ? "Pengeluaran" : "Pemasukan",
      x + width * 0.11,
      185
    );

    ctx.fillText(
      fmt(value),
      x + width * 0.11,
      150 - barHeight
    );
  });
}

$("#reportMonth").onchange = () => {
  drawReport();
  updateHeaderPeriodLabel();
};

// ==========================================
// MODAL SYSTEM
// ==========================================

function openModal(title, body, save) {
  $("#modalTitle").textContent = title;
  $("#modalBody").innerHTML = body;

  modalAction = save;

  $("#modal").showModal();
}

function field(label, name, type = "text", value = "", extra = "") {
  return `
    <label>
      ${label}
      <input
        name="${name}"
        type="${type}"
        value="${esc(value)}"
        ${extra}
        required
      >
    </label>
  `;
}

function selectField(label, name, options, selected) {
  return `
    <label>
      ${label}
      <select name="${name}">
        ${options.map(option => `
          <option
            value="${esc(option)}"
            ${option === selected ? "selected" : ""}
          >
            ${esc(option)}
          </option>
        `).join("")}
      </select>
    </label>
  `;
}

$("#modalForm").onsubmit = e => {
  e.preventDefault();

  if (modalAction) {
    const values = Object.fromEntries(
      new FormData(e.target).entries()
    );

    const result = modalAction(values);

    // Jangan tutup modal jika validasi pada form mengembalikan false.
    if (result === false) return;
  }

  $("#modal").close();
};

$("#closeModal").onclick =
  $("#cancelModal").onclick = () => $("#modal").close();

// ==========================================
// OTHER FEATURES
// ==========================================

$$("[data-modal]").forEach(button => {
  button.onclick = () => openFeature(button.dataset.modal);
});

function openFeature(type) {
  const forms = {

    // ADD WALLET
    wallet: [
      "Tambah dompet",

      `
        <label>
          Jenis dompet
          <select name="type" required>
            ${
              data.wallets.some(w => w.type === "cash")
                ? `
                  <option value="bank" selected>Bank</option>
                  <option value="ewallet">E-Wallet</option>
                `
                : `
                  <option value="cash" selected>Cash</option>
                  <option value="bank">Bank</option>
                  <option value="ewallet">E-Wallet</option>
                `
            }
          </select>
        </label>

        ${
          data.wallets.some(w => w.type === "cash")
            ? '<p class="muted">Wallet Cash (Tunai) sudah tersedia. Hanya satu wallet Cash yang diperbolehkan.</p>'
            : '<p class="muted">Wallet Cash hanya dapat dibuat satu kali. Bank dan E-Wallet dapat ditambahkan lebih dari satu.</p>'
        }

        ${field("Nama dompet", "name")}

        ${field(
          "Saldo awal (Rp)",
          "balance",
          "number",
          "0",
          'min="0" step="1"'
        )}
      `,

      v => {
        const walletType = v.type;
        const walletName = String(v.name || "").trim();
        const openingBalance = Number(v.balance);

        if (!["cash", "bank", "ewallet"].includes(walletType)) {
          toast("Jenis dompet tidak valid.");
          return false;
        }

        if (walletType === "cash" && data.wallets.some(w => w.type === "cash")) {
          toast("Wallet Cash sudah tersedia. Tidak bisa menambahkan Cash lagi.");
          return false;
        }

        if (!walletName) {
          toast("Nama dompet wajib diisi.");
          return false;
        }

        if (!Number.isFinite(openingBalance) || openingBalance < 0) {
          toast("Saldo awal tidak valid.");
          return false;
        }

        data.wallets.push({
          id: crypto.randomUUID(),
          name: walletName,
          type: walletType,
          balance: openingBalance
        });

        persist();
        toast("Dompet berhasil ditambahkan.");
      }
    ],

    // SAVING GOAL
    goal: [
      "Target tabungan",

      `
        ${field("Nama target", "name")}
        ${field("Target (Rp)", "target", "number", "", 'min="1"')}
        ${field("Terkumpul (Rp)", "saved", "number", "0", 'min="0"')}
      `,

      v => {
        const name = String(v.name || "").trim();
        const target = Number(v.target);
        const saved = Number(v.saved);
        if (!name || !Number.isFinite(target) || target <= 0 || !Number.isFinite(saved) || saved < 0) {
          toast("Data target tabungan tidak valid.");
          return false;
        }
        data.goals.push({ id: crypto.randomUUID(), name, target, saved, createdAt: today() });
        persist();
        toast("Target tabungan dibuat.");
      }
    ],

    // RECURRING TRANSACTION
    recurring: [
      "Transaksi rutin",

      `
        ${selectField(
          "Jenis",
          "type",
          ["expense", "income"],
          "expense"
        )}

        ${field("Nama", "title")}

        ${field("Nominal (Rp)", "amount", "number", "", 'min="1"')}

        ${selectField(
          "Frekuensi",
          "frequency",
          ["Mingguan", "Bulanan", "Tahunan"],
          "Bulanan"
        )}

        ${field("Kategori", "category")}

        ${field("Tanggal berikutnya", "nextDate", "date", today())}
      `,

      v => {
        data.recurring.push({
          ...v,
          id: crypto.randomUUID(),
          amount: Number(v.amount)
        });

        persist();
      }
    ],

    // DEBT MANAGEMENT
    debt: [
      "Utang & cicilan",

      `
        ${selectField(
          "Jenis",
          "type",
          ["Utang saya", "Piutang saya"],
          "Utang saya"
        )}

        ${field("Nama / keterangan", "name")}

        ${field("Total (Rp)", "amount", "number", "", 'min="1"')}

        ${field("Sisa (Rp)", "remaining", "number", "", 'min="0"')}

        ${field("Jatuh tempo", "dueDate", "date", today())}
      `,

      v => {
        data.debts.push({
          ...v,
          id: crypto.randomUUID(),
          amount: Number(v.amount),
          remaining: Number(v.remaining)
        });

        persist();
      }
    ]
  };

  if (forms[type]) {
    const [title, body, save] = forms[type];

    openModal(title, body, save);

  } else if (type === "backup") {

    openModal(
      "Backup & restore",

      `
        <p class="muted">
          Simpan seluruh data sebagai file JSON,
          atau pulihkan dari backup sebelumnya.
        </p>

        <button
          type="button"
          id="exportBtn"
          class="secondary"
        >
          Download backup JSON
        </button>

        <label>
          Pilih file backup
          <input
            id="importFile"
            type="file"
            accept="application/json"
          >
        </label>
      `,

      () => {}
    );

  } else if (type === "calendar") {

    const rows = data.transactions
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date));

    openModal(
      "Kalender transaksi",

      rows.map(t => `
        <div class="tx-row">
          <div class="tx-meta">
            <strong>
              ${esc(t.date)} · ${esc(t.title)}
            </strong>

            <small>${esc(t.category || "Transfer")}</small>
          </div>

          <b>${fmt(t.amount)}</b>
        </div>
      `).join("") ||
      '<p class="empty">Belum ada transaksi.</p>',

      () => {}
    );
  }
}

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

$("#showAuthBtn").onclick = () => {
  if (!user) $("#authGate").classList.remove("hidden");
};

$("#accountBtn").onclick = () => {
  // Saat logout, gerbang login selalu ditampilkan dan tidak dapat ditutup.
  if (!user) $("#authGate").classList.remove("hidden");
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

$("#logoutBtn").onclick = async () => {
  if (!auth) return;
  try {
    await signOut(auth);
  } catch (e) {
    toast("Gagal keluar: " + e.message);
  }
};

// ==========================================
// INITIALIZATION
// ==========================================

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("./service-worker.js")
      .catch(console.warn);
  });
}
