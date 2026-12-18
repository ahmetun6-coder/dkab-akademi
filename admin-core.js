import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged, createUserWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

import { renderStudentsModule } from "./mod-students.js";
import { renderTestsModule } from "./mod-tests.js";
import { renderAnalyticsSection } from "./mod-analytics.js";
import { renderClassroomModule } from "./mod-classroom.js";
import { renderReportsModule } from "./mod-reports.js";

// ============================================================================
// FIREBASE INITIALIZATION
// ============================================================================
export const FIREBASE_CONFIG = window.DKAB_FIREBASE_CONFIG || { apiKey: "BURAYA_API_KEY", projectId: "BURAYA_PROJECT_ID" };
export const CLASSES = Array.isArray(window.DKAB_CLASSES) && window.DKAB_CLASSES.length ? window.DKAB_CLASSES : ["5/A", "5/B", "5/C", "5/D"];
export const PLATFORM_TITLE = window.DKAB_PLATFORM_TITLE || "DKAB Akademi – 5. Sınıf Ölçme ve Değerlendirme";
export const BLOOM_ORDER = ["Hatırlama", "Anlama", "Uygulama", "Analiz", "Değerlendirme", "Yaratma"];

export const isFirebaseConfigured = Boolean(
  FIREBASE_CONFIG.apiKey &&
  !FIREBASE_CONFIG.apiKey.startsWith("BURAYA_") &&
  FIREBASE_CONFIG.projectId &&
  !FIREBASE_CONFIG.projectId.startsWith("BURAYA_")
);

export let app = null;
export let auth = null;
export let db = null;
let provisionerApp = null;
let provisionerAuth = null;

if (isFirebaseConfigured) {
  app = initializeApp(FIREBASE_CONFIG);
  auth = getAuth(app);
  db = getFirestore(app);
}

// Secondary Firebase App for creating student Auth accounts without logging out the teacher
export function getProvisionerAuth() {
  if (!isFirebaseConfigured) throw new Error("Firebase yapılandırılmadı.");
  if (!provisionerApp) {
    provisionerApp = initializeApp(FIREBASE_CONFIG, "StudentProvisioner");
    provisionerAuth = getAuth(provisionerApp);
  }
  return provisionerAuth;
}

export async function provisionStudentAuthAccount(normCode) {
  const pAuth = getProvisionerAuth();
  const email = `stu_${normCode.toLowerCase()}@dkabakademi.local`;
  const pass = `Dkab#${normCode}`;
  const cred = await createUserWithEmailAndPassword(pAuth, email, pass);
  const uid = cred.user.uid;
  await signOut(pAuth);
  return { uid, email };
}

// Re-export Firestore helpers so modules stay clean and never duplicate SDK URLs
export { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, serverTimestamp };

// ============================================================================
// GLOBAL STATE
// ============================================================================
export const adminState = {
  teacher: null,
  activeSection: "overview",
  students: [],             // [{ uid, fullName, classId, schoolNo, accessCode, active, createdAt }]
  tests: [],                // [{ id, title, unit, weekNumber, active, assignedClasses, ... }]
  questionsByTest: {},      // { [testId]: [q1..q20] }
  keysByTest: {},           // { [testId]: { "1": { correctOption, explanation }, ... } }
  attempts: [],             // raw Firestore attempts
  evaluatedAttempts: [],    // tamper-proof evaluated attempts
  classroomSessions: [],    // [{ id, classId, date, topic, records: { [uid]: { att, hw, pts, tags, note } } }]
  behaviorPresets: [],      // [{ id, label, points }]
  charts: [],               // active Chart.js instances to clean up on route switch
  ui: {
    selectedTestId: "",
    selectedClassFilter: "ALL",
    selectedClassDetail: null
  }
};

export const DEFAULT_BEHAVIOR_PRESETS = [
  { id: "p_katilim", label: "Derse Aktif Katılım", points: 2 },
  { id: "p_ornek", label: "Örnek Davranış", points: 2 },
  { id: "p_materyal", label: "Kitap / Defter Tam", points: 1 },
  { id: "p_yardim", label: "Arkadaşına Yardım", points: 1 },
  { id: "n_materyal", label: "Materyal / Defter Eksik", points: -1 },
  { id: "n_bolme", label: "Dersi Bölme", points: -1 },
  { id: "n_sorumluluk", label: "Ödev Sorumluluğu", points: -1 }
];

// ============================================================================
// UTILITIES
// ============================================================================
export const $ = (id) => document.getElementById(id);

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function normalizeCode(code) {
  return String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function classToSlug(cls) {
  return String(cls || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

export function formatDateTr(val) {
  try {
    const d = val?.toDate ? val.toDate() : (val ? new Date(val) : new Date());
    return d.toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch { return "-"; }
}

export function formatDuration(sec) {
  const s = Number(sec || 0);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function setLoading(show, text = "Yükleniyor...") {
  $("admin-loading-text").textContent = text;
  $("admin-loading").classList.toggle("hidden", !show);
}

let toastTimer = null;
export function showToast(msg, type = "ok") {
  const el = $("admin-toast");
  el.textContent = msg;
  el.className = `no-print fixed bottom-5 right-5 z-50 max-w-sm px-4 py-3 rounded-2xl shadow-xl font-bold text-sm text-white ${
    type === "err" ? "bg-rose-700" : type === "warn" ? "bg-amber-600" : "bg-teal-800"
  }`;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 3600);
}

export function destroyCharts() {
  adminState.charts.forEach((c) => { try { c.destroy(); } catch {} });
  adminState.charts = [];
}

export function registerChart(chartInstance) {
  adminState.charts.push(chartInstance);
  return chartInstance;
}

export function openModal(title, bodyHtml) {
  $("admin-modal-title").textContent = title;
  $("admin-modal-body").innerHTML = bodyHtml;
  $("admin-modal").classList.remove("hidden");
}

export function closeModal() {
  $("admin-modal").classList.add("hidden");
  $("admin-modal-body").innerHTML = "";
}

export function triggerPrintHtml(html) {
  const stage = $("print-stage");
  stage.innerHTML = html;
  stage.classList.remove("hidden");
  setTimeout(() => {
    window.print();
    setTimeout(() => {
      stage.classList.add("hidden");
      stage.innerHTML = "";
    }, 300);
  }, 150);
}

// Excel-compatible Turkish CSV export (UTF-8 BOM + semicolon separator)
export function downloadCsv(filename, headers, rows) {
  const esc = (v) => {
    const s = String(v ?? "").replace(/\r?\n/g, " ");
    return /[;"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [headers.map(esc).join(";"), ...rows.map((r) => r.map(esc).join(";"))];
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast(`CSV indirildi: ${a.download}`);
}

export function pctColor(pct) {
  if (pct >= 80) return "text-emerald-700 bg-emerald-50 border-emerald-200";
  if (pct >= 60) return "text-amber-800 bg-amber-50 border-amber-200";
  return "text-rose-700 bg-rose-50 border-rose-200";
}

export function barColor(pct) {
  if (pct >= 80) return "bg-emerald-500";
  if (pct >= 60) return "bg-amber-500";
  return "bg-rose-500";
}

// ============================================================================
// TAMPER-PROOF OFFICIAL SCORING & ANALYTICS ENGINE
// ============================================================================
export function evaluateAttemptOfficial(attempt) {
  const questions = adminState.questionsByTest[attempt.testId] || [];
  const keys = adminState.keysByTest[attempt.testId] || {};
  const testMeta = adminState.tests.find((t) => t.id === attempt.testId) || { id: attempt.testId, title: attempt.testTitle || attempt.testId, unit: attempt.unit || "" };
  const sortedQ = [...questions].sort((a, b) => a.number - b.number);
  const total = sortedQ.length;

  let correct = 0, wrong = 0, blank = 0;
  const outcomeMap = {}, processMap = {}, bloomMap = {}, details = [];

  sortedQ.forEach((q) => {
    const k = keys[String(q.number)] || {};
    const sel = attempt.answers?.[String(q.number)] || null;
    const cor = k.correctOption || null;
    let status = !sel ? "blank" : (sel === cor ? "correct" : "wrong");
    if (status === "blank") blank++;
    else if (status === "correct") correct++;
    else wrong++;

    const oc = q.learningOutcomeCode || "GENEL";
    if (!outcomeMap[oc]) outcomeMap[oc] = { code: oc, text: q.learningOutcomeText || oc, area: q.learningArea || "", total: 0, correct: 0 };
    outcomeMap[oc].total++; if (status === "correct") outcomeMap[oc].correct++;

    const pc = q.processComponentCode || "GENEL";
    if (!processMap[pc]) processMap[pc] = { code: pc, text: q.processComponentText || pc, total: 0, correct: 0 };
    processMap[pc].total++; if (status === "correct") processMap[pc].correct++;

    const bl = q.bloomLevel || "Diğer";
    if (!bloomMap[bl]) bloomMap[bl] = { level: bl, total: 0, correct: 0, note: q.bloomNote || "" };
    bloomMap[bl].total++; if (status === "correct") bloomMap[bl].correct++;

    details.push({ ...q, selectedOption: sel, correctOption: cor, explanation: k.explanation || "", status });
  });

  const percent = total > 0 ? Math.round((correct / total) * 100) : 0;
  const tsMillis = attempt.submittedAt?.toMillis ? attempt.submittedAt.toMillis() : new Date(attempt.submittedAt || 0).getTime();

  return {
    id: attempt.id,
    attempt,
    testMeta,
    studentUid: attempt.studentUid,
    studentName: attempt.studentName,
    classId: attempt.classId,
    testId: attempt.testId,
    testTitle: testMeta.title,
    attemptNumber: attempt.attemptNumber || 1,
    submittedAt: attempt.submittedAt,
    tsMillis,
    durationSeconds: attempt.durationSeconds || 0,
    total,
    correct,
    wrong,
    blank,
    score: percent,
    percent,
    outcomes: Object.values(outcomeMap).map((o) => ({ ...o, percent: Math.round((o.correct / o.total) * 100) })),
    processes: Object.values(processMap).sort((a, b) => a.code.localeCompare(b.code)).map((p) => ({ ...p, percent: Math.round((p.correct / p.total) * 100) })),
    blooms: BLOOM_ORDER.filter((l) => bloomMap[l]).map((l) => ({ ...bloomMap[l], percent: Math.round((bloomMap[l].correct / bloomMap[l].total) * 100) })),
    details
  };
}

// Get latest attempt per student for a specific test (for fair class statistics)
export function getLatestAttemptsForTest(testId, classFilter = "ALL") {
  const map = {};
  adminState.evaluatedAttempts.forEach((ev) => {
    if (testId && ev.testId !== testId) return;
    if (classFilter !== "ALL" && ev.classId !== classFilter) return;
    const key = `${ev.testId}__${ev.studentUid}`;
    if (!map[key] || ev.tsMillis > map[key].tsMillis) {
      map[key] = ev;
    }
  });
  return Object.values(map);
}

// Aggregate Outcome / Process / Bloom / Item stats across a list of evaluated attempts
export function aggregateEvaluations(evals) {
  const count = evals.length;
  if (!count) {
    return {
      count: 0, avgScore: 0, avgCorrect: 0, avgWrong: 0, avgBlank: 0,
      outcomes: [], processes: [], blooms: [], items: []
    };
  }
  const avgScore = Math.round(evals.reduce((s, e) => s + e.score, 0) / count);
  const avgCorrect = +(evals.reduce((s, e) => s + e.correct, 0) / count).toFixed(1);
  const avgWrong = +(evals.reduce((s, e) => s + e.wrong, 0) / count).toFixed(1);
  const avgBlank = +(evals.reduce((s, e) => s + e.blank, 0) / count).toFixed(1);

  const ocMap = {}, pcMap = {}, blMap = {}, itemMap = {};

  evals.forEach((ev) => {
    ev.outcomes.forEach((o) => {
      if (!ocMap[o.code]) ocMap[o.code] = { code: o.code, text: o.text, area: o.area, questionCount: o.total, sumCorrect: 0, sumTotal: 0 };
      ocMap[o.code].sumCorrect += o.correct;
      ocMap[o.code].sumTotal += o.total;
    });
    ev.processes.forEach((p) => {
      if (!pcMap[p.code]) pcMap[p.code] = { code: p.code, text: p.text, questionCount: p.total, sumCorrect: 0, sumTotal: 0 };
      pcMap[p.code].sumCorrect += p.correct;
      pcMap[p.code].sumTotal += p.total;
    });
    ev.blooms.forEach((b) => {
      if (!blMap[b.level]) blMap[b.level] = { level: b.level, note: b.note, questionCount: b.total, sumCorrect: 0, sumTotal: 0 };
      blMap[b.level].sumCorrect += b.correct;
      blMap[b.level].sumTotal += b.total;
    });
    ev.details.forEach((d) => {
      const k = `${ev.testId}__${d.number}`;
      if (!itemMap[k]) itemMap[k] = { testId: ev.testId, number: d.number, stem: d.stem, processCode: d.processComponentCode, bloomLevel: d.bloomLevel, correct: 0, wrong: 0, blank: 0, total: 0 };
      itemMap[k].total++;
      if (d.status === "correct") itemMap[k].correct++;
      else if (d.status === "wrong") itemMap[k].wrong++;
      else itemMap[k].blank++;
    });
  });

  const outcomes = Object.values(ocMap).map((o) => ({ ...o, percent: o.sumTotal ? Math.round((o.sumCorrect / o.sumTotal) * 100) : 0 }));
  const processes = Object.values(pcMap).sort((a, b) => a.code.localeCompare(b.code)).map((p) => ({ ...p, percent: p.sumTotal ? Math.round((p.sumCorrect / p.sumTotal) * 100) : 0 }));
  const blooms = BLOOM_ORDER.filter((l) => blMap[l]).map((l) => {
    const b = blMap[l];
    return { ...b, percent: b.sumTotal ? Math.round((b.sumCorrect / b.sumTotal) * 100) : 0 };
  });
  const items = Object.values(itemMap)
    .map((it) => ({ ...it, successRate: it.total ? Math.round((it.correct / it.total) * 100) : 0, wrongRate: it.total ? Math.round(((it.wrong + it.blank) / it.total) * 100) : 0 }))
    .sort((a, b) => a.number - b.number);

  return { count, avgScore, avgCorrect, avgWrong, avgBlank, outcomes, processes, blooms, items };
}

// Classroom In-Class Performance Calculator (Independent from exam scores)
export function computeClassroomPerformance(classFilter = "ALL") {
  const students = adminState.students.filter((s) => classFilter === "ALL" || s.classId === classFilter);
  const sessions = adminState.classroomSessions.filter((s) => classFilter === "ALL" || s.classId === classFilter);

  return students.map((stu) => {
    const stuSessions = sessions.filter((s) => s.classId === stu.classId);
    let varCount = 0, yokCount = 0, gecCount = 0;
    let hwDone = 0, hwPartial = 0, hwMissing = 0;
    let posPts = 0, negPts = 0;
    const notes = [];

    stuSessions.forEach((sess) => {
      const rec = sess.records?.[stu.uid];
      if (!rec) return;
      if (rec.att === "Var") varCount++;
      else if (rec.att === "Yok") yokCount++;
      else if (rec.att === "Geç") gecCount++;

      if (rec.hw === "Yaptı") hwDone++;
      else if (rec.hw === "Eksik") hwPartial++;
      else if (rec.hw === "Yapmadı") hwMissing++;

      const pts = Number(rec.pts || 0);
      if (pts > 0) posPts += pts;
      else if (pts < 0) negPts += pts;

      if (rec.note && rec.note.trim()) notes.push(`${sess.date}: ${rec.note.trim()}`);
    });

    const totalAtt = varCount + yokCount + gecCount;
    const totalHw = hwDone + hwPartial + hwMissing;
    const hwPercent = totalHw > 0 ? Math.round(((hwDone + hwPartial * 0.5) / totalHw) * 100) : null;
    const netPts = posPts + negPts;
    // Suggested in-class score (base 80 + homework adjustment + behavior net, clamped 0..100)
    const hwBonus = hwPercent === null ? 0 : Math.round((hwPercent - 70) * 0.35);
    const attPenalty = yokCount * 3 + gecCount * 1;
    const suggestedScore = totalAtt === 0 && totalHw === 0 && netPts === 0
      ? null
      : Math.max(0, Math.min(100, 80 + hwBonus + netPts * 2 - attPenalty));

    return {
      student: stu,
      sessionCount: totalAtt,
      varCount, yokCount, gecCount,
      hwDone, hwPartial, hwMissing, hwPercent,
      posPts, negPts, netPts,
      suggestedScore,
      notes
    };
  }).sort((a, b) => a.student.classId.localeCompare(b.student.classId) || a.student.fullName.localeCompare(b.student.fullName, "tr"));
}

// ============================================================================
// STUDENT PROFILE & ATTEMPT DETAIL MODALS (SHARED ACROSS MODULES)
// ============================================================================
export function openStudentDetailModal(studentUid) {
  const stu = adminState.students.find((s) => s.uid === studentUid);
  if (!stu) return;
  const stuEvals = adminState.evaluatedAttempts.filter((e) => e.studentUid === studentUid);
  const agg = aggregateEvaluations(stuEvals);
  const clsPerf = computeClassroomPerformance(stu.classId).find((x) => x.student.uid === studentUid);

  const html = `
    <div class="space-y-5">
      <div class="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div class="text-xs font-extrabold text-teal-700">${escapeHtml(stu.classId)} ${stu.schoolNo ? `• No: ${escapeHtml(stu.schoolNo)}` : ""}</div>
          <div class="text-xl font-black text-slate-900">${escapeHtml(stu.fullName)}</div>
          <div class="text-xs font-bold text-slate-500 mt-0.5">Erişim Kodu: <span class="px-2 py-0.5 rounded bg-teal-100 text-teal-900 font-black tracking-wider">${escapeHtml(stu.accessCode)}</span></div>
        </div>
        <div class="flex gap-2 text-center">
          <div class="px-3.5 py-2 rounded-xl bg-white border border-slate-200">
            <div class="text-lg font-black text-teal-700">${stuEvals.length}</div>
            <div class="text-[10px] font-bold text-slate-500">Sınav Girişimi</div>
          </div>
          <div class="px-3.5 py-2 rounded-xl bg-white border border-slate-200">
            <div class="text-lg font-black text-indigo-700">%${agg.avgScore}</div>
            <div class="text-[10px] font-bold text-slate-500">Ortalama</div>
          </div>
          <div class="px-3.5 py-2 rounded-xl bg-white border border-slate-200">
            <div class="text-lg font-black text-amber-700">${clsPerf?.suggestedScore ?? "-"}</div>
            <div class="text-[10px] font-bold text-slate-500">Sınıf İçi Puan</div>
          </div>
        </div>
      </div>

      ${stuEvals.length ? `
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div class="p-4 rounded-2xl border border-slate-200 space-y-2">
          <h4 class="font-black text-slate-900 text-sm">Süreç Bileşeni Profili</h4>
          ${agg.processes.map((p) => `
            <div class="space-y-1">
              <div class="flex justify-between text-xs"><span class="font-bold">${escapeHtml(p.code)} (n=${p.sumTotal})</span><span class="font-black">%${p.percent}</span></div>
              <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden"><div class="h-full ${barColor(p.percent)}" style="width:${p.percent}%"></div></div>
            </div>`).join("")}
        </div>
        <div class="p-4 rounded-2xl border border-slate-200 space-y-2">
          <h4 class="font-black text-slate-900 text-sm">Bilişsel Düzey (Bloom) Profili</h4>
          ${agg.blooms.map((b) => `
            <div class="space-y-1">
              <div class="flex justify-between text-xs"><span class="font-bold">${escapeHtml(b.level)} (n=${b.sumTotal})</span><span class="font-black">%${b.percent}</span></div>
              <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden"><div class="h-full ${barColor(b.percent)}" style="width:${b.percent}%"></div></div>
            </div>`).join("")}
        </div>
      </div>` : `<div class="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-900">Bu öğrencinin henüz tamamlanmış sınav kaydı bulunmuyor.</div>`}

      ${clsPerf && clsPerf.sessionCount > 0 ? `
      <div class="p-4 rounded-2xl bg-indigo-50/60 border border-indigo-200 text-xs space-y-1">
        <div class="font-black text-indigo-900">Sınıf İçi Takip Özeti (${clsPerf.sessionCount} ders oturumu)</div>
        <div class="font-semibold text-slate-700">
          Yoklama: <strong>${clsPerf.varCount} Var</strong>, ${clsPerf.yokCount} Yok, ${clsPerf.gecCount} Geç •
          Ödev: <strong>${clsPerf.hwDone} Yaptı</strong>, ${clsPerf.hwPartial} Eksik, ${clsPerf.hwMissing} Yapmadı (${clsPerf.hwPercent !== null ? `%${clsPerf.hwPercent}` : "-"}) •
          Davranış Net: <strong>${clsPerf.netPts >= 0 ? "+" : ""}${clsPerf.netPts}</strong> (+${clsPerf.posPts} / ${clsPerf.negPts})
        </div>
      </div>` : ""}

      <div class="space-y-2">
        <h4 class="font-black text-slate-900 text-sm">Geçmiş Sınav Girişimleri</h4>
        ${stuEvals.length === 0 ? `<div class="text-xs text-slate-500">Kayıt yok.</div>` : `
          <div class="space-y-2">
            ${stuEvals.map((ev) => `
              <div class="p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div class="font-black text-slate-900">${escapeHtml(ev.testTitle)} <span class="text-slate-500">(Deneme #${ev.attemptNumber})</span></div>
                  <div class="text-slate-500 font-semibold">${formatDateTr(ev.submittedAt)} • ${ev.correct}D / ${ev.wrong}Y / ${ev.blank}B • Süre: ${formatDuration(ev.durationSeconds)}</div>
                </div>
                <div class="flex items-center gap-2">
                  <span class="px-2.5 py-1 rounded-lg border font-black ${pctColor(ev.percent)}">${ev.score} Puan</span>
                  <button type="button" data-open-attempt="${escapeHtml(ev.id)}" class="px-3 py-1.5 rounded-lg bg-teal-700 text-white font-bold hover:bg-teal-800">İncele & Belge</button>
                </div>
              </div>`).join("")}
          </div>`}
      </div>
    </div>`;

  openModal(`Öğrenci Analiz Profili – ${stu.fullName}`, html);
  $("admin-modal-body").querySelectorAll("[data-open-attempt]").forEach((btn) => {
    btn.addEventListener("click", () => openAttemptDetailModal(btn.dataset.openAttempt));
  });
}

export function openAttemptDetailModal(attemptId) {
  const ev = adminState.evaluatedAttempts.find((e) => e.id === attemptId);
  if (!ev) return;

  const weakP = ev.processes.filter((p) => p.total >= 2 && p.percent < 70);
  const weakB = ev.blooms.filter((b) => b.total >= 2 && b.percent < 70);
  const impText = [];
  if (weakP.length) impText.push("Geliştirilmesi gereken süreç bileşenleri: " + weakP.map((p) => `${p.code} (%${p.percent}, n=${p.total})`).join(", "));
  if (weakB.length) impText.push("Geliştirilmesi gereken bilişsel düzeyler: " + weakB.map((b) => `${b.level} (%${b.percent}, n=${b.total})`).join(", "));
  if (!impText.length) impText.push("Çok sorulu tüm süreç bileşenleri ve bilişsel düzeylerde %70 ve üzeri başarı sağlanmıştır.");

  const html = `
    <div class="space-y-4">
      <div class="p-4 rounded-2xl geo-bg text-white flex flex-wrap items-center justify-between gap-3">
        <div>
          <div class="text-xs font-bold text-teal-100">${escapeHtml(ev.classId)} • ${formatDateTr(ev.submittedAt)} • Deneme #${ev.attemptNumber}</div>
          <div class="text-lg font-black">${escapeHtml(ev.studentName)} – ${escapeHtml(ev.testTitle)}</div>
        </div>
        <button type="button" id="btn-modal-print-cert" class="px-4 py-2 rounded-xl bg-amber-400 text-amber-950 font-black text-xs shadow">🖨️ A4 Başarı Belgesi Yazdır</button>
      </div>

      <div class="grid grid-cols-5 gap-2 text-center text-xs">
        <div class="p-2.5 rounded-xl bg-teal-50 border border-teal-200"><div class="text-xl font-black text-teal-800">${ev.score}</div><div class="font-bold">Puan</div></div>
        <div class="p-2.5 rounded-xl bg-indigo-50 border border-indigo-200"><div class="text-xl font-black text-indigo-800">%${ev.percent}</div><div class="font-bold">Başarı</div></div>
        <div class="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200"><div class="text-xl font-black text-emerald-700">${ev.correct}</div><div class="font-bold">Doğru</div></div>
        <div class="p-2.5 rounded-xl bg-rose-50 border border-rose-200"><div class="text-xl font-black text-rose-700">${ev.wrong}</div><div class="font-bold">Yanlış</div></div>
        <div class="p-2.5 rounded-xl bg-amber-50 border border-amber-200"><div class="text-xl font-black text-amber-700">${ev.blank}</div><div class="font-bold">Boş</div></div>
      </div>

      <div class="space-y-2.5">
        <h4 class="font-black text-slate-900 text-sm">Soru Bazında Cevap İncelemesi</h4>
        ${ev.details.map((d) => `
          <div class="p-3 rounded-xl border text-xs space-y-1 ${d.status === "correct" ? "border-emerald-200 bg-emerald-50/30" : d.status === "wrong" ? "border-rose-200 bg-rose-50/40" : "border-amber-200 bg-amber-50/40"}">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="font-black">Soru ${d.number} (${d.status === "correct" ? "✓ Doğru" : d.status === "wrong" ? "✕ Yanlış" : "○ Boş"})</span>
              <span class="text-slate-500 font-bold">${escapeHtml(d.processComponentCode)} • ${escapeHtml(d.bloomLevel)}</span>
            </div>
            <div class="font-bold text-slate-800">${d.stem}</div>
            <div>Öğrenci: <strong>${d.selectedOption || "Boş"}</strong> | Doğru: <strong class="text-emerald-700">${d.correctOption}</strong></div>
            <div class="text-slate-600">${escapeHtml(d.explanation)}</div>
          </div>`).join("")}
      </div>
    </div>`;

  openModal(`Sınav Detayı – ${ev.studentName}`, html);

  $("btn-modal-print-cert").addEventListener("click", () => {
    const certHtml = `
      <div class="border-4 border-double border-teal-700 rounded-2xl p-7 space-y-4">
        <div class="text-center border-b-2 border-teal-100 pb-3">
          <div class="text-xs font-extrabold tracking-widest text-teal-700 uppercase">Türkiye Yüzyılı Maarif Modeli • 5. Sınıf DKAB</div>
          <h1 class="text-2xl font-black text-slate-900 mt-1">KATILIM VE ÖĞRENME BAŞARI BELGESİ</h1>
          <div class="text-sm font-bold text-amber-700 mt-1">${escapeHtml(ev.testTitle)}</div>
        </div>
        <div class="grid grid-cols-3 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200 text-sm">
          <div><div class="text-[10px] font-bold text-slate-500 uppercase">Öğrenci</div><div class="font-black">${escapeHtml(ev.studentName)}</div></div>
          <div><div class="text-[10px] font-bold text-slate-500 uppercase">Sınıfı</div><div class="font-black text-teal-800">${escapeHtml(ev.classId)}</div></div>
          <div><div class="text-[10px] font-bold text-slate-500 uppercase">Tarih</div><div class="font-bold">${formatDateTr(ev.submittedAt)}</div></div>
        </div>
        <div class="grid grid-cols-5 gap-2 text-center text-xs">
          <div class="p-2 rounded-lg bg-teal-50 border border-teal-200"><div class="text-lg font-black">${ev.score}</div>Puan</div>
          <div class="p-2 rounded-lg bg-indigo-50 border border-indigo-200"><div class="text-lg font-black">%${ev.percent}</div>Başarı</div>
          <div class="p-2 rounded-lg bg-emerald-50 border border-emerald-200"><div class="text-lg font-black">${ev.correct}</div>Doğru</div>
          <div class="p-2 rounded-lg bg-rose-50 border border-rose-200"><div class="text-lg font-black">${ev.wrong}</div>Yanlış</div>
          <div class="p-2 rounded-lg bg-amber-50 border border-amber-200"><div class="text-lg font-black">${ev.blank}</div>Boş</div>
        </div>
        <div class="space-y-2 text-xs">
          <div class="font-black text-teal-800 uppercase">Öğrenme Çıktısı Analizi</div>
          ${ev.outcomes.map((o) => `<div class="flex justify-between p-2 rounded bg-slate-50 border"><span><strong>${escapeHtml(o.code)}</strong> – ${escapeHtml(o.text)} (n=${o.total})</span><strong>${o.correct}/${o.total} (%${o.percent})</strong></div>`).join("")}
          <div class="font-black text-teal-800 uppercase pt-1">Süreç Bileşeni Analizi</div>
          ${ev.processes.map((p) => `<div class="flex justify-between p-2 rounded bg-slate-50 border"><span><strong>${escapeHtml(p.code)}</strong> – ${escapeHtml(p.text)} (n=${p.total})</span><strong>${p.correct}/${p.total} (%${p.percent})</strong></div>`).join("")}
          <div class="font-black text-teal-800 uppercase pt-1">Bilişsel Düzey (Bloom) Analizi</div>
          <div class="grid grid-cols-3 gap-2">
            ${ev.blooms.map((b) => `<div class="p-2 rounded bg-slate-50 border flex justify-between"><span>${escapeHtml(b.level)} (n=${b.total})</span><strong>%${b.percent}</strong></div>`).join("")}
          </div>
          <div class="p-3 rounded-xl bg-amber-50 border border-amber-200 mt-2">
            <div class="font-black text-amber-900">Geliştirilmesi Gereken Alanlar</div>
            ${impText.map((t) => `<div>• ${escapeHtml(t)}</div>`).join("")}
          </div>
        </div>
        <div class="pt-4 border-t flex justify-between items-end text-xs">
          <div><strong>${escapeHtml(PLATFORM_TITLE)}</strong></div>
          <div class="text-center min-w-[150px]"><div class="border-b border-slate-400 pb-4 mb-1"></div><strong>DKAB Öğretmeni</strong></div>
        </div>
      </div>`;
    triggerPrintHtml(certHtml);
  });
}

// ============================================================================
// DATA LOADING FROM FIRESTORE
// ============================================================================
export async function loadAllAdminData() {
  if (!isFirebaseConfigured) return;
  setLoading(true, "Bulut verileri senkronize ediliyor...");
  try {
    const [stuSnap, testSnap, qSnap, keySnap, attSnap, clsSnap, preSnap] = await Promise.all([
      getDocs(collection(db, "students")),
      getDocs(collection(db, "tests")),
      getDocs(collection(db, "questions")),
      getDocs(collection(db, "questionKeys")),
      getDocs(collection(db, "testAttempts")),
      getDocs(collection(db, "classroomSessions")),
      getDocs(collection(db, "behaviorPresets"))
    ]);

    adminState.students = stuSnap.docs
      .map((d) => ({ uid: d.id, ...d.data() }))
      .sort((a, b) => (a.classId || "").localeCompare(b.classId || "") || (a.fullName || "").localeCompare(b.fullName || "", "tr"));

    adminState.tests = testSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.weekNumber || 0) - (a.weekNumber || 0));

    adminState.questionsByTest = {};
    qSnap.docs.forEach((d) => { adminState.questionsByTest[d.id] = d.data().items || []; });

    adminState.keysByTest = {};
    keySnap.docs.forEach((d) => { adminState.keysByTest[d.id] = d.data().keys || {}; });

    adminState.attempts = attSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    adminState.evaluatedAttempts = adminState.attempts
      .map((a) => evaluateAttemptOfficial(a))
      .sort((a, b) => b.tsMillis - a.tsMillis);

    adminState.classroomSessions = clsSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.date || "").localeCompare(a.date || ""));

    adminState.behaviorPresets = preSnap.docs.length
      ? preSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
      : [...DEFAULT_BEHAVIOR_PRESETS];

    if (!adminState.ui.selectedTestId && adminState.tests.length > 0) {
      adminState.ui.selectedTestId = adminState.tests[0].id;
    }

    // Ensure default class docs exist silently in Firestore classes collection
    renderActiveSection();
  } catch (err) {
    console.error(err);
    showToast("Veriler yüklenirken hata oluştu: " + err.message, "err");
  } finally {
    setLoading(false);
  }
}

// ============================================================================
// MODULE ROUTER
// ============================================================================
const SECTION_TITLES = {
  overview: "1. Genel Bakış",
  classes: "2. Sınıflarım",
  students: "3. Öğrenciler & Giriş Kodları",
  tests: "4. Test Yönetimi",
  results: "5. Sınav Sonuçları",
  outcomes: "6. Öğrenme Alanı Analizi",
  process: "7. Süreç Bileşeni Analizi",
  bloom: "8. Bilişsel Beceri (Bloom)",
  compare: "9. Sınıflar Arası Karşılaştırma",
  classroom: "10. Sınıf İçi Takip (Yoklama, Ödev, Davranış)",
  reports: "11. Raporlar (CSV & PDF)"
};

export function navigateTo(section) {
  adminState.activeSection = section;
  document.querySelectorAll(".nav-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.section === section);
  });
  $("mobile-active-title").textContent = SECTION_TITLES[section] || section;
  closeMobileSidebar();
  renderActiveSection();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

export function renderActiveSection() {
  destroyCharts();
  const root = $("admin-main-content");
  const sec = adminState.activeSection;
  if (sec === "students") renderStudentsModule(root);
  else if (sec === "tests") renderTestsModule(root);
  else if (sec === "classroom") renderClassroomModule(root);
  else if (sec === "reports") renderReportsModule(root);
  else renderAnalyticsSection(root, sec);
}

// ============================================================================
// AUTHENTICATION & EVENT WIRING
// ============================================================================
function openMobileSidebar() {
  $("admin-sidebar").classList.remove("-translate-x-full");
  $("sidebar-backdrop").classList.remove("hidden");
}
function closeMobileSidebar() {
  $("admin-sidebar").classList.add("-translate-x-full");
  $("sidebar-backdrop").classList.add("hidden");
}

$("btn-mobile-menu").addEventListener("click", openMobileSidebar);
$("sidebar-backdrop").addEventListener("click", closeMobileSidebar);
$("admin-modal-close").addEventListener("click", closeModal);
$("admin-modal").addEventListener("click", (e) => { if (e.target.id === "admin-modal") closeModal(); });

document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => navigateTo(btn.dataset.section));
});

$("btn-refresh-all").addEventListener("click", () => loadAllAdminData().then(() => showToast("Veriler güncellendi.")));
$("btn-refresh-mobile").addEventListener("click", () => loadAllAdminData().then(() => showToast("Veriler güncellendi.")));

async function doLogout() {
  if (isFirebaseConfigured && auth) await signOut(auth);
  adminState.teacher = null;
  $("admin-app-view").classList.add("hidden");
  $("admin-login-view").classList.remove("hidden");
}
$("btn-admin-logout").addEventListener("click", doLogout);
$("btn-logout-mobile").addEventListener("click", doLogout);

if (!isFirebaseConfigured) {
  $("admin-unconfigured-box").classList.remove("hidden");
  $("btn-admin-login").disabled = true;
  $("btn-admin-login").classList.add("opacity-50", "cursor-not-allowed");
  $("btn-admin-login").textContent = "firebase-config.js Bekleniyor";
}

$("admin-login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("admin-login-error").classList.add("hidden");
  if (!isFirebaseConfigured) return;

  setLoading(true, "Öğretmen yetkisi doğrulanıyor...");
  try {
    const cred = await signInWithEmailAndPassword(auth, $("adm-email").value.trim(), $("adm-pass").value);
    const admSnap = await getDoc(doc(db, "admins", cred.user.uid));
    if (!admSnap.exists() || admSnap.data().role !== "teacher") {
      await signOut(auth);
      throw new Error("Bu hesabın öğretmen (yönetici) yetkisi bulunmuyor. Firebase Console > Firestore > admins koleksiyonunu kontrol edin.");
    }
    adminState.teacher = { uid: cred.user.uid, email: cred.user.email, ...admSnap.data() };
    $("sidebar-teacher-name").textContent = adminState.teacher.name || adminState.teacher.email;
    $("admin-login-view").classList.add("hidden");
    $("admin-app-view").classList.remove("hidden");
    await loadAllAdminData();
  } catch (err) {
    let msg = err.message || "Giriş başarısız.";
    if (["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found"].includes(err.code)) {
      msg = "E-posta veya şifre hatalı.";
    }
    $("admin-login-error").textContent = msg;
    $("admin-login-error").classList.remove("hidden");
  } finally {
    setLoading(false);
  }
});

if (isFirebaseConfigured) {
  onAuthStateChanged(auth, async (user) => {
    if (!user || adminState.teacher) return;
    try {
      const admSnap = await getDoc(doc(db, "admins", user.uid));
      if (admSnap.exists() && admSnap.data().role === "teacher") {
        adminState.teacher = { uid: user.uid, email: user.email, ...admSnap.data() };
        $("sidebar-teacher-name").textContent = adminState.teacher.name || adminState.teacher.email;
        $("admin-login-view").classList.add("hidden");
        $("admin-app-view").classList.remove("hidden");
        await loadAllAdminData();
      }
    } catch (err) {
      console.error(err);
    }
  });
}
