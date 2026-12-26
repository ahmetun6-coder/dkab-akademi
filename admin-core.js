import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged, createUserWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

import { renderStudentsModule } from "./mod-students.js?v=20261226c";
import { renderTestsModule } from "./mod-tests.js";
import { renderAnalyticsSection } from "./mod-analytics.js";
import { renderClassroomModule } from "./mod-classroom.js";
import { renderReportsModule } from "./mod-reports.js";
import { renderWeeklyBriefModule } from "./mod-weekly-brief.js";
import { renderLiveQuizModule } from "./mod-live-quiz.js?v=20261226b";
import { renderStudyPacksModule } from "./mod-study-packs.js";
import { renderDuelsModule } from "./mod-duels.js?v=20261226b";

export const FIREBASE_CONFIG = window.DKAB_FIREBASE_CONFIG || { apiKey: "BURAYA_API_KEY", projectId: "BURAYA_PROJECT_ID" };
export const CLASSES = Array.isArray(window.DKAB_CLASSES) && window.DKAB_CLASSES.length ? window.DKAB_CLASSES : ["5/A", "5/B", "5/C", "5/D"];
export const PLATFORM_TITLE = window.DKAB_PLATFORM_TITLE || "DKAB Akademi – Etkileşimli Ölçme ve Değerlendirme";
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

export async function provisionUniqueStudentAuth(classId, usedSet) {
  let lastErr = null;
  for (let attempt = 0; attempt < 8; attempt++) {
    const accessCode = generateUniqueAccessCode(classId, usedSet);
    const normCode = normalizeCode(accessCode);
    try {
      const res = await provisionStudentAuthAccount(normCode);
      return { ...res, accessCode, normCode };
    } catch (err) {
      lastErr = err;
      if (err?.code === "auth/email-already-in-use") continue;
      throw err;
    }
  }
  throw lastErr || new Error("Benzersiz erişim kodu üretilemedi.");
}

export { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where, serverTimestamp };

export const adminState = {
  teacher: null,
  activeSection: "overview",
  students: [],
  tests: [],
  questionsByTest: {},
  keysByTest: {},
  attempts: [],
  evaluatedAttempts: [],
  classroomSessions: [],
  behaviorPresets: [],
  weeklyBriefs: [],
  charts: [],
  ui: {
    selectedTestId: "",
    selectedClassFilter: "ALL",
    selectedClassDetail: null
  }
};

export const DEFAULT_BEHAVIOR_PRESETS = [
  { id: "p_katilim", label: "Derse Katılım", points: 1 },
  { id: "p_defter", label: "Defter / Kitap Düzeni", points: 2 },
  { id: "p_yardim", label: "Arkadaşına Yardım", points: 3 },
  { id: "p_ibadet", label: "İbadet / Dua Katkısı", points: 4 },
  { id: "p_ornek", label: "Örnek Davranış / Sorumluluk", points: 5 },
  { id: "n_dikkat", label: "Dikkatsizlik", points: -1 },
  { id: "n_konusma", label: "İzinsiz Konuşma", points: -2 },
  { id: "n_materyal", label: "Malzeme Unutma", points: -2 },
  { id: "n_rahatsiz", label: "Arkadaşını Rahatsız Etme", points: -3 },
  { id: "n_bolme", label: "Dersi Bölme / Uyarı Tekrarı", points: -5 }
];

export const $ = (id) => document.getElementById(id);

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function normalizeCode(code) {
  return String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function isSixDigitNumericCode(code) {
  return /^\d{6}$/.test(String(code || "").trim());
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

export async function copyToClipboard(text, successMsg = "Panoya kopyalandı!") {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    showToast(successMsg);
    return true;
  } catch (err) {
    showToast("Kopyalama başarısız: " + err.message, "err");
    return false;
  }
}

// 6 haneli sadece rakam erişim kodu (4. sınıflar 4xxxxx, 5. sınıflar 5xxxxx)
export function generateUniqueAccessCode(classId, usedSet) {
  const gradeNum = parseInt(getGradeFromClass(classId), 10);
  const hasGradeDigit = Number.isInteger(gradeNum) && gradeNum >= 1 && gradeNum <= 9;
  for (let i = 0; i < 500; i++) {
    const code = hasGradeDigit
      ? `${gradeNum}${String(Math.floor(Math.random() * 100000)).padStart(5, "0")}`
      : String(Math.floor(100000 + Math.random() * 900000));
    const norm = normalizeCode(code);
    if (!usedSet.has(norm)) {
      usedSet.add(norm);
      return code;
    }
  }
  const tail = String(Date.now()).slice(-5);
  const fallback = hasGradeDigit ? `${gradeNum}${tail}` : `9${tail}`;
  usedSet.add(normalizeCode(fallback));
  return fallback;
}

export async function migrateStudentToNewCode(stu, existingCodes) {
  const oldUid = stu.uid;
  const { uid: newUid, accessCode: newCode } = await provisionUniqueStudentAuth(stu.classId, existingCodes);

  // 1. Yeni öğrenci ve kullanıcı profilini oluştur
  await setDoc(doc(db, "students", newUid), {
    fullName: stu.fullName,
    schoolNo: stu.schoolNo || "",
    classId: stu.classId,
    accessCode: newCode,
    active: stu.active !== false,
    createdAt: stu.createdAt || serverTimestamp(),
    codeUpdatedAt: serverTimestamp()
  });
  await setDoc(doc(db, "users", newUid), {
    role: "student",
    classId: stu.classId,
    fullName: stu.fullName,
    createdAt: serverTimestamp()
  });

  // 2. Geçmiş sınav girişimlerini ve cevaplarını yeni UID'ye taşı
  const stuAttempts = adminState.attempts.filter((a) => a.studentUid === oldUid);
  const migratedTests = new Set();
  for (const att of stuAttempts) {
    await updateDoc(doc(db, "testAttempts", att.id), { studentUid: newUid });
    try { await updateDoc(doc(db, "studentAnswers", att.id), { studentUid: newUid }); } catch {}
    att.studentUid = newUid;
    migratedTests.add(att.testId);
  }

  // 3. Tamamlanan test kilitlerini (completedTests) taşı
  for (const tid of migratedTests) {
    const oldLockRef = doc(db, "completedTests", `${tid}_${oldUid}`);
    const oldLockSnap = await getDoc(oldLockRef);
    if (oldLockSnap.exists()) {
      await setDoc(doc(db, "completedTests", `${tid}_${newUid}`), {
        ...oldLockSnap.data(),
        studentUid: newUid
      });
      await deleteDoc(oldLockRef);
    }
  }

  // 4. Sınıf içi yoklama/ödev/davranış kayıtlarını taşı
  for (const sess of adminState.classroomSessions) {
    if (sess.records && sess.records[oldUid]) {
      const updatedRecords = { ...sess.records };
      updatedRecords[newUid] = updatedRecords[oldUid];
      delete updatedRecords[oldUid];
      await updateDoc(doc(db, "classroomSessions", sess.id), { records: updatedRecords });
      sess.records = updatedRecords;
    }
  }

  // 4b. Öğrenci sınıf içi özetini (studentSummaries) yeni UID'ye taşı
  try {
    const oldSumRef = doc(db, "studentSummaries", oldUid);
    const oldSumSnap = await getDoc(oldSumRef);
    if (oldSumSnap.exists()) {
      await setDoc(doc(db, "studentSummaries", newUid), { ...oldSumSnap.data(), studentUid: newUid });
      await deleteDoc(oldSumRef);
    }
  } catch {}

  // 4c. Bilgi Kalesi (Düello) profili ve maç kayıtlarını yeni UID'ye taşı
  try {
    const oldDuelProfRef = doc(db, "duelProfiles", oldUid);
    const oldDuelProfSnap = await getDoc(oldDuelProfRef);
    if (oldDuelProfSnap.exists()) {
      await setDoc(doc(db, "duelProfiles", newUid), { ...oldDuelProfSnap.data(), uid: newUid, updatedAt: Date.now() }, { merge: true });
      await deleteDoc(oldDuelProfRef);
    }
  } catch {}

  try {
    const [chalSnaps, oppSnaps] = await Promise.all([
      getDocs(query(collection(db, "duels"), where("challengerUid", "==", oldUid))).catch(() => ({ docs: [] })),
      getDocs(query(collection(db, "duels"), where("opponentUid", "==", oldUid))).catch(() => ({ docs: [] }))
    ]);
    for (const d of chalSnaps.docs) {
      const data = d.data();
      const patch = { challengerUid: newUid };
      if (data.winnerUid === oldUid) patch.winnerUid = newUid;
      await updateDoc(d.ref, patch);
    }
    for (const d of oppSnaps.docs) {
      const data = d.data();
      const patch = { opponentUid: newUid };
      if (data.winnerUid === oldUid) patch.winnerUid = newUid;
      await updateDoc(d.ref, patch);
    }
  } catch {}

  // 4d. Çalışma paketleri ve ilerlemelerini taşı
  try {
    const progSnaps = await getDocs(query(collection(db, "studyPackProgress"), where("studentUid", "==", oldUid)));
    for (const d of progSnaps.docs) {
      const data = d.data();
      const newDocId = data.packId ? `${data.packId}_${newUid}` : `${d.id}_${newUid}`;
      await setDoc(doc(db, "studyPackProgress", newDocId), { ...data, studentUid: newUid });
      await deleteDoc(d.ref);
    }
  } catch {}

  try {
    const packSnaps = await getDocs(query(collection(db, "studyPacks"), where("targetStudentUids", "array-contains", oldUid)));
    for (const d of packSnaps.docs) {
      const list = Array.isArray(d.data().targetStudentUids) ? d.data().targetStudentUids : [];
      const nextList = [...new Set(list.map((u) => (u === oldUid ? newUid : u)))];
      await updateDoc(d.ref, { targetStudentUids: nextList });
    }
  } catch {}

  // 5. Eski kodun profilini sil (eski kodla girişi anında engeller)
  await deleteDoc(doc(db, "students", oldUid));
  try { await deleteDoc(doc(db, "users", oldUid)); } catch {}

  return { newUid, newCode };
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
  const appView = $("admin-app-view");
  stage.innerHTML = `
    <div class="no-print sticky top-0 z-50 mb-4 p-3 rounded-2xl bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2 shadow-lg">
      <div class="text-xs sm:text-sm font-bold">📄 A4 Önizleme (Yazdır penceresinden "PDF olarak kaydet" seçin)</div>
      <div class="flex gap-2">
        <button id="btn-stage-print" type="button" class="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-black text-xs">🖨️ Yazdır / PDF Kaydet</button>
        <button id="btn-stage-close" type="button" class="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black text-xs">✕ Panele Dön</button>
      </div>
    </div>
    <div class="print-content">${html}</div>
  `;
  if (appView) appView.classList.add("hidden");
  stage.classList.remove("hidden");
  window.scrollTo({ top: 0, behavior: "instant" });

  const closeStage = () => {
    stage.classList.add("hidden");
    stage.innerHTML = "";
    if (appView) appView.classList.remove("hidden");
  };

  stage.querySelector("#btn-stage-close")?.addEventListener("click", closeStage);
  stage.querySelector("#btn-stage-print")?.addEventListener("click", () => window.print());

  setTimeout(() => {
    try { window.print(); } catch {}
  }, 350);
}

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
  const durationSeconds = Number(attempt.durationSeconds || 0);
  const isFastSolve = Boolean(attempt.fastSolveWarning || (total >= 10 && durationSeconds > 0 && durationSeconds < 120));

  return {
    id: attempt.id, attempt, testMeta, studentUid: attempt.studentUid, studentName: attempt.studentName,
    classId: attempt.classId, testId: attempt.testId, testTitle: testMeta.title,
    attemptNumber: attempt.attemptNumber || 1, submittedAt: attempt.submittedAt, tsMillis,
    durationSeconds, isFastSolve, total, correct, wrong, blank, score: percent, percent,
    outcomes: Object.values(outcomeMap).map((o) => ({ ...o, percent: Math.round((o.correct / o.total) * 100) })),
    processes: Object.values(processMap).sort((a, b) => a.code.localeCompare(b.code)).map((p) => ({ ...p, percent: Math.round((p.correct / p.total) * 100) })),
    blooms: BLOOM_ORDER.filter((l) => bloomMap[l]).map((l) => ({ ...bloomMap[l], percent: Math.round((bloomMap[l].correct / bloomMap[l].total) * 100) })),
    details
  };
}

export function getLatestAttemptsForTest(testId, classFilter = "ALL") {
  const map = {};
  adminState.evaluatedAttempts.forEach((ev) => {
    if (testId && ev.testId !== testId) return;
    if (classFilter !== "ALL" && ev.classId !== classFilter) return;
    const key = `${ev.testId}__${ev.studentUid}`;
    if (!map[key] || ev.tsMillis > map[key].tsMillis) map[key] = ev;
  });
  return Object.values(map);
}

export function aggregateEvaluations(evals) {
  const count = evals.length;
  if (!count) return { count: 0, avgScore: 0, avgCorrect: 0, avgWrong: 0, avgBlank: 0, outcomes: [], processes: [], blooms: [], items: [] };
  const avgScore = Math.round(evals.reduce((s, e) => s + e.score, 0) / count);
  const avgCorrect = +(evals.reduce((s, e) => s + e.correct, 0) / count).toFixed(1);
  const avgWrong = +(evals.reduce((s, e) => s + e.wrong, 0) / count).toFixed(1);
  const avgBlank = +(evals.reduce((s, e) => s + e.blank, 0) / count).toFixed(1);
  const ocMap = {}, pcMap = {}, blMap = {}, itemMap = {};

  evals.forEach((ev) => {
    ev.outcomes.forEach((o) => {
      if (!ocMap[o.code]) ocMap[o.code] = { code: o.code, text: o.text, area: o.area, questionCount: o.total, sumCorrect: 0, sumTotal: 0 };
      ocMap[o.code].sumCorrect += o.correct; ocMap[o.code].sumTotal += o.total;
    });
    ev.processes.forEach((p) => {
      if (!pcMap[p.code]) pcMap[p.code] = { code: p.code, text: p.text, questionCount: p.total, sumCorrect: 0, sumTotal: 0 };
      pcMap[p.code].sumCorrect += p.correct; pcMap[p.code].sumTotal += p.total;
    });
    ev.blooms.forEach((b) => {
      if (!blMap[b.level]) blMap[b.level] = { level: b.level, note: b.note, questionCount: b.total, sumCorrect: 0, sumTotal: 0 };
      blMap[b.level].sumCorrect += b.correct; blMap[b.level].sumTotal += b.total;
    });
    ev.details.forEach((d) => {
      const k = `${ev.testId}__${d.number}`;
      if (!itemMap[k]) itemMap[k] = { testId: ev.testId, number: d.number, stem: d.stem, processCode: d.processComponentCode, bloomLevel: d.bloomLevel, correct: 0, wrong: 0, blank: 0, total: 0 };
      itemMap[k].total++;
      if (d.status === "correct") itemMap[k].correct++; else if (d.status === "wrong") itemMap[k].wrong++; else itemMap[k].blank++;
    });
  });

  const outcomes = Object.values(ocMap).map((o) => ({ ...o, percent: o.sumTotal ? Math.round((o.sumCorrect / o.sumTotal) * 100) : 0 }));
  const processes = Object.values(pcMap).sort((a, b) => a.code.localeCompare(b.code)).map((p) => ({ ...p, percent: p.sumTotal ? Math.round((p.sumCorrect / p.sumTotal) * 100) : 0 }));
  const blooms = BLOOM_ORDER.filter((l) => blMap[l]).map((l) => { const b = blMap[l]; return { ...b, percent: b.sumTotal ? Math.round((b.sumCorrect / b.sumTotal) * 100) : 0 }; });
  const items = Object.values(itemMap).map((it) => ({ ...it, successRate: it.total ? Math.round((it.correct / it.total) * 100) : 0, wrongRate: it.total ? Math.round(((it.wrong + it.blank) / it.total) * 100) : 0 })).sort((a, b) => a.number - b.number);
  return { count, avgScore, avgCorrect, avgWrong, avgBlank, outcomes, processes, blooms, items };
}

export function computeClassroomPerformance(classFilter = "ALL") {
  const students = adminState.students.filter((s) => classFilter === "ALL" || s.classId === classFilter);
  const sessions = adminState.classroomSessions.filter((s) => classFilter === "ALL" || s.classId === classFilter);

  return students.map((stu) => {
    const stuSessions = sessions.filter((s) => s.classId === stu.classId);
    let varCount = 0, yokCount = 0, gecCount = 0, hwDone = 0, hwPartial = 0, hwMissing = 0, posPts = 0, negPts = 0;
    const notes = [];
    const history = [];

    stuSessions.forEach((sess) => {
      const rec = sess.records?.[stu.uid];
      if (!rec) return;
      if (rec.att === "Var") varCount++; else if (rec.att === "Yok") yokCount++; else if (rec.att === "Geç") gecCount++;
      if (rec.hw === "Yaptı") hwDone++; else if (rec.hw === "Eksik") hwPartial++; else if (rec.hw === "Yapmadı") hwMissing++;
      const pts = Number(rec.pts || 0);
      if (pts > 0) posPts += pts; else if (pts < 0) negPts += pts;
      if (rec.note && rec.note.trim()) notes.push(`${sess.date}: ${rec.note.trim()}`);
      history.push({
        date: sess.date,
        topic: sess.topic || "",
        att: rec.att || "Var",
        hw: rec.hw || "",
        pts,
        tags: Array.isArray(rec.tags) ? rec.tags : [],
        note: (rec.note || "").trim()
      });
    });

    const totalAtt = varCount + yokCount + gecCount;
    const totalHw = hwDone + hwPartial + hwMissing;
    const hwPercent = totalHw > 0 ? Math.round(((hwDone + hwPartial * 0.5) / totalHw) * 100) : null;
    const netPts = posPts + negPts;
    const hwBonus = hwPercent === null ? 0 : Math.round((hwPercent - 70) * 0.35);
    const attPenalty = yokCount * 3 + gecCount * 1;
    const suggestedScore = totalAtt === 0 && totalHw === 0 && netPts === 0 ? null : Math.max(0, Math.min(100, 80 + hwBonus + netPts * 2 - attPenalty));

    return { student: stu, sessionCount: totalAtt, varCount, yokCount, gecCount, hwDone, hwPartial, hwMissing, hwPercent, posPts, negPts, netPts, suggestedScore, notes, history };
  }).sort((a, b) => a.student.classId.localeCompare(b.student.classId) || a.student.fullName.localeCompare(b.student.fullName, "tr"));
}

export async function updateStudentProfile(studentUid, { fullName, schoolNo, classId }) {
  const stu = adminState.students.find((s) => s.uid === studentUid);
  if (!stu) return false;
  const cleanName = String(fullName || "").trim().replace(/\s+/g, " ");
  const cleanNo = String(schoolNo || "").trim();
  const cleanClass = String(classId || stu.classId).trim();
  if (cleanName.length < 2) {
    showToast("Geçerli bir ad soyad girin.", "warn");
    return false;
  }

  setLoading(true, `${cleanName} bilgileri güncelleniyor...`);
  try {
    await updateDoc(doc(db, "students", studentUid), {
      fullName: cleanName,
      schoolNo: cleanNo,
      classId: cleanClass,
      updatedAt: serverTimestamp()
    });
    try {
      await setDoc(doc(db, "users", studentUid), {
        fullName: cleanName,
        classId: cleanClass
      }, { merge: true });
    } catch {}

    // Mevcut sınav kayıtlarındaki isim ve şube bilgisini de senkronize et
    const stuAttempts = adminState.attempts.filter((a) => a.studentUid === studentUid);
    const updatedTests = new Set();
    for (const att of stuAttempts) {
      await updateDoc(doc(db, "testAttempts", att.id), {
        studentName: cleanName,
        classId: cleanClass
      });
      try { await updateDoc(doc(db, "studentAnswers", att.id), { classId: cleanClass }); } catch {}
      updatedTests.add(att.testId);
    }
    for (const tid of updatedTests) {
      try {
        await setDoc(doc(db, "completedTests", `${tid}_${studentUid}`), { classId: cleanClass }, { merge: true });
      } catch {}
    }
    try {
      const sumRef = doc(db, "studentSummaries", studentUid);
      const sumSnap = await getDoc(sumRef);
      if (sumSnap.exists()) {
        await updateDoc(sumRef, { classId: cleanClass });
      }
    } catch {}
    try {
      const dpRef = doc(db, "duelProfiles", studentUid);
      const dpSnap = await getDoc(dpRef);
      if (dpSnap.exists()) {
        await updateDoc(dpRef, { fullName: cleanName, classId: cleanClass, grade: parseInt(getGradeFromClass(cleanClass), 10) || 5, updatedAt: Date.now() });
      }
    } catch {}

    await loadAllAdminData();
    showToast(`${cleanName} (${cleanClass}) bilgileri başarıyla güncellendi.`);
    return true;
  } catch (err) {
    console.error(err);
    showToast("Güncelleme hatası: " + err.message, "err");
    return false;
  } finally {
    setLoading(false);
  }
}

export async function regenerateSingleStudentCode(studentUid, reopenModal = false) {
  const stu = adminState.students.find((s) => s.uid === studentUid);
  if (!stu) return null;
  const onay = confirm(
    `${stu.fullName} (${stu.classId}) öğrencisinin erişim kodu 6 haneli sayısal kod olarak YENİLENECEK.\n\n` +
    `• Eski kod (${stu.accessCode}) anında geçersiz olacak.\n` +
    `• Tüm sınav sonuçları, düello kupaları, yoklama ve davranış kayıtları KORUNACAK.\n\nDevam edilsin mi?`
  );
  if (!onay) return null;

  const existingCodes = new Set(adminState.students.map((s) => normalizeCode(s.accessCode)));

  setLoading(true, `${stu.fullName} için yeni 6 haneli kod oluşturuluyor...`);
  try {
    const { newUid, newCode } = await migrateStudentToNewCode(stu, existingCodes);
    await loadAllAdminData();
    showToast(`${stu.fullName} yeni kodu: ${newCode} (Eski kod iptal edildi)`);
    if (reopenModal) openStudentDetailModal(newUid);
    return { newUid, newCode };
  } catch (err) {
    console.error("Tekil kod yenileme hatası:", err);
    const isRateLimited = err?.code === "auth/too-many-requests" || String(err?.message || "").includes("too-many-requests");
    if (isRateLimited) {
      showToast("Firebase geçici hız limiti doldu (too-many-requests). 15–20 dk bekleyin veya farklı internet (mobil veri) ile tekrar deneyin.", "err");
    } else {
      showToast("Şifre yenilenemedi: " + err.message, "err");
    }
    return null;
  } finally {
    setLoading(false);
  }
}

export async function deleteAttemptsByIds(attemptIds) {
  const uniqueIds = [...new Set((attemptIds || []).filter(Boolean))];
  if (!uniqueIds.length) return false;
  const targetAttempts = adminState.attempts.filter((a) => uniqueIds.includes(a.id));
  if (!targetAttempts.length) return false;

  setLoading(true, `${targetAttempts.length} sınav kaydı siliniyor...`);
  try {
    const affectedPairs = new Map();
    for (const att of targetAttempts) {
      await deleteDoc(doc(db, "testAttempts", att.id));
      try { await deleteDoc(doc(db, "studentAnswers", att.id)); } catch {}
      if (att.testId && att.studentUid) {
        affectedPairs.set(`${att.testId}_${att.studentUid}`, {
          testId: att.testId,
          studentUid: att.studentUid,
          classId: att.classId || ""
        });
      }
    }

    const removedSet = new Set(targetAttempts.map((a) => a.id));
    adminState.attempts = adminState.attempts.filter((a) => !removedSet.has(a.id));
    adminState.evaluatedAttempts = adminState.attempts
      .map((a) => evaluateAttemptOfficial(a))
      .sort((a, b) => b.tsMillis - a.tsMillis);

    for (const [lockId, pair] of affectedPairs.entries()) {
      const remaining = adminState.evaluatedAttempts.filter(
        (e) => e.testId === pair.testId && e.studentUid === pair.studentUid
      );
      if (remaining.length === 0) {
        try { await deleteDoc(doc(db, "completedTests", lockId)); } catch {}
      } else {
        try {
          await setDoc(doc(db, "completedTests", lockId), {
            testId: pair.testId,
            studentUid: pair.studentUid,
            classId: pair.classId,
            latestAttemptId: remaining[0].id
          }, { merge: true });
        } catch {}
      }
    }

    showToast(`${targetAttempts.length} sınav kaydı silindi.`);
    renderActiveSection();
    return true;
  } catch (err) {
    console.error(err);
    showToast("Silme hatası: " + err.message, "err");
    return false;
  } finally {
    setLoading(false);
  }
}

export function openStudentDetailModal(studentUid) {
  const stu = adminState.students.find((s) => s.uid === studentUid);
  if (!stu) return;
  const stuEvals = adminState.evaluatedAttempts.filter((e) => e.studentUid === studentUid);
  const agg = aggregateEvaluations(stuEvals);
  const clsPerf = computeClassroomPerformance(stu.classId).find((x) => x.student.uid === studentUid);
  const latestEv = stuEvals[0] || null;

  const html = `
    <div class="space-y-5">
      <div class="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div class="text-xs font-extrabold text-teal-700">${escapeHtml(stu.classId)} ${stu.schoolNo ? `• No: ${escapeHtml(stu.schoolNo)}` : ""}</div>
            <div class="text-xl font-black text-slate-900">${escapeHtml(stu.fullName)}</div>
            <div class="text-xs font-bold text-slate-500 mt-0.5">Erişim Kodu: <span class="px-2 py-0.5 rounded bg-teal-100 text-teal-900 font-black tracking-wider">${escapeHtml(stu.accessCode)}</span></div>
          </div>
          <div class="flex gap-2 text-center">
            <div class="px-3.5 py-2 rounded-xl bg-white border border-slate-200"><div class="text-lg font-black text-teal-700">${stuEvals.length}</div><div class="text-[10px] font-bold text-slate-500">Sınav</div></div>
            <div class="px-3.5 py-2 rounded-xl bg-white border border-slate-200"><div class="text-lg font-black text-indigo-700">%${agg.avgScore}</div><div class="text-[10px] font-bold text-slate-500">Ort.</div></div>
            <div class="px-3.5 py-2 rounded-xl bg-white border border-slate-200"><div class="text-lg font-black text-amber-700">${clsPerf?.suggestedScore ?? "-"}</div><div class="text-[10px] font-bold text-slate-500">Sınıf İçi</div></div>
          </div>
        </div>

        <!-- HIZLI YÖNETİM BUTONLARI -->
        <div class="flex flex-wrap gap-2 pt-2 border-t border-slate-200/80">
          <button id="btn-stu-edit-toggle" type="button" class="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-extrabold text-xs">✏️ İsim / No / Şube Düzenle</button>
          <button id="btn-stu-copy-parent" type="button" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs">💬 Veliye Özet Kopyala</button>
          <button id="btn-stu-regen-code" type="button" class="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-extrabold text-xs">🔄 Kod Yenile</button>
        </div>

        <!-- SATIR İÇİ DÜZENLEME FORMU -->
        <form id="stu-inline-edit-form" class="hidden p-3.5 rounded-xl bg-white border-2 border-teal-200 space-y-3">
          <div class="text-xs font-black text-teal-900">Öğrenci Bilgilerini Güncelle (Sınav ve takip kayıtları korunur)</div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div class="sm:col-span-2">
              <label class="block font-extrabold text-slate-600 mb-1">Ad Soyad</label>
              <input id="edit-stu-name" type="text" required value="${escapeHtml(stu.fullName)}" class="w-full px-3 py-2 rounded-xl border-2 border-slate-200 font-bold text-slate-800" />
            </div>
            <div>
              <label class="block font-extrabold text-slate-600 mb-1">Okul No</label>
              <input id="edit-stu-no" type="text" value="${escapeHtml(stu.schoolNo || "")}" class="w-full px-3 py-2 rounded-xl border-2 border-slate-200 font-bold text-slate-800" />
            </div>
            <div class="sm:col-span-3">
              <label class="block font-extrabold text-slate-600 mb-1">Sınıf / Şube</label>
              <select id="edit-stu-class" class="w-full px-3 py-2 rounded-xl border-2 border-slate-200 font-bold text-slate-800 bg-white">
                ${CLASSES.map((c) => `<option value="${escapeHtml(c)}" ${stu.classId === c ? "selected" : ""}>${escapeHtml(c)}</option>`).join("")}
              </select>
            </div>
          </div>
          <div class="flex justify-end gap-2">
            <button id="btn-stu-edit-cancel" type="button" class="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-bold text-xs">İptal</button>
            <button type="submit" class="px-4 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-black text-xs">💾 Değişiklikleri Kaydet</button>
          </div>
        </form>
      </div>

      ${clsPerf && clsPerf.sessionCount > 0 ? `<div class="p-4 rounded-2xl bg-indigo-50/60 border border-indigo-200 text-xs space-y-1"><div class="font-black text-indigo-900">Sınıf İçi Takip Özeti (${clsPerf.sessionCount} oturum)</div><div class="font-semibold text-slate-700">Yoklama: <strong>${clsPerf.varCount} Var</strong>, ${clsPerf.yokCount} Yok, ${clsPerf.gecCount} Geç • Ödev: <strong>${clsPerf.hwDone} Yaptı</strong>, ${clsPerf.hwPartial} Eksik, ${clsPerf.hwMissing} Yapmadı • Davranış Net: <strong>${clsPerf.netPts >= 0 ? "+" : ""}${clsPerf.netPts}</strong></div></div>` : ""}
      <div class="space-y-2">
        <h4 class="font-black text-slate-900 text-sm">Geçmiş Sınav Girişimleri</h4>
        ${stuEvals.length === 0 ? `<div class="text-xs text-slate-500">Kayıt yok.</div>` : stuEvals.map((ev) => `
          <div class="p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <div class="font-black text-slate-900">${escapeHtml(ev.testTitle)} (#${ev.attemptNumber}) ${ev.isFastSolve ? `<span class="ml-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black">⚡ Hızlı Çözüm</span>` : ""}</div>
              <div class="text-slate-500 font-semibold">${formatDateTr(ev.submittedAt)} • ${ev.correct}D / ${ev.wrong}Y / ${ev.blank}B • ⏱ ${formatDuration(ev.durationSeconds)}</div>
            </div>
            <div class="flex items-center gap-1.5"><span class="px-2.5 py-1 rounded-lg border font-black ${pctColor(ev.percent)}">${ev.score} Puan</span><button type="button" data-open-attempt="${escapeHtml(ev.id)}" class="px-3 py-1.5 rounded-lg bg-teal-700 text-white font-bold">İncele</button><button type="button" data-del-attempt="${escapeHtml(ev.id)}" class="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold" title="Bu denemeyi sil">🗑️</button></div>
          </div>`).join("")}
      </div>
    </div>`;
  openModal(`Öğrenci Profili – ${stu.fullName}`, html);

  const modalBody = $("admin-modal-body");
  const editForm = modalBody.querySelector("#stu-inline-edit-form");
  modalBody.querySelector("#btn-stu-edit-toggle")?.addEventListener("click", () => editForm.classList.toggle("hidden"));
  modalBody.querySelector("#btn-stu-edit-cancel")?.addEventListener("click", () => editForm.classList.add("hidden"));
  editForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const ok = await updateStudentProfile(studentUid, {
      fullName: modalBody.querySelector("#edit-stu-name").value,
      schoolNo: modalBody.querySelector("#edit-stu-no").value,
      classId: modalBody.querySelector("#edit-stu-class").value
    });
    if (ok) openStudentDetailModal(studentUid);
  });

  modalBody.querySelector("#btn-stu-copy-parent")?.addEventListener("click", () => {
    const lines = [
      `Sayın Velimiz,`,
      ``,
      `Öğrencimiz *${stu.fullName}* (${stu.classId}) için Din Kültürü ve Ahlak Bilgisi dersi güncel durum özeti:`,
      ``
    ];
    if (latestEv) {
      lines.push(`📝 *Son Test:* ${latestEv.testTitle}`);
      lines.push(`🏆 *Sonuç:* ${latestEv.score} Puan (${latestEv.correct} Doğru, ${latestEv.wrong} Yanlış, ${latestEv.blank} Boş)`);
      if (stuEvals.length > 1) lines.push(`📊 *Genel Sınav Ortalaması:* %${agg.avgScore} (${stuEvals.length} sınav)`);
    } else {
      lines.push(`📝 *Sınav Durumu:* Henüz tamamlanan çevrim içi test bulunmuyor.`);
    }
    if (clsPerf && clsPerf.sessionCount > 0) {
      lines.push(`📋 *Sınıf İçi Takip:* ${clsPerf.varCount} Var / ${clsPerf.yokCount} Yok / ${clsPerf.gecCount} Geç • Ödev: ${clsPerf.hwPercent !== null ? `%${clsPerf.hwPercent}` : "-"} • Davranış Net: ${clsPerf.netPts >= 0 ? "+" : ""}${clsPerf.netPts}`);
      if (clsPerf.notes.length) {
        lines.push(`💬 *Son Öğretmen Notu:* ${clsPerf.notes[0]}`);
      }
    }
    lines.push(``, `İlginiz ve desteğiniz için teşekkür ederim.`, `*DKAB Öğretmeni*`);
    copyToClipboard(lines.join("\n"), "Veli mesajı panoya kopyalandı! WhatsApp'a yapıştırabilirsiniz.");
  });

  modalBody.querySelector("#btn-stu-regen-code")?.addEventListener("click", () => {
    regenerateSingleStudentCode(studentUid, true);
  });

  modalBody.querySelectorAll("[data-open-attempt]").forEach((btn) => btn.addEventListener("click", () => openAttemptDetailModal(btn.dataset.openAttempt)));
  modalBody.querySelectorAll("[data-del-attempt]").forEach((btn) => btn.addEventListener("click", async () => {
    const ev = adminState.evaluatedAttempts.find((x) => x.id === btn.dataset.delAttempt);
    if (!ev) return;
    if (!confirm(`${ev.studentName} – ${ev.testTitle} (#${ev.attemptNumber}) kaydını silmek istediğinize emin misiniz?`)) return;
    const ok = await deleteAttemptsByIds([ev.id]);
    if (ok) openStudentDetailModal(studentUid);
  }));
}

export function openAttemptDetailModal(attemptId) {
  const ev = adminState.evaluatedAttempts.find((e) => e.id === attemptId);
  if (!ev) return;
  const html = `
    <div class="space-y-4">
      <div class="p-4 rounded-2xl geo-bg text-white flex flex-wrap items-center justify-between gap-3">
        <div>
          <div class="text-xs font-bold text-teal-100">${escapeHtml(ev.classId)} • ${formatDateTr(ev.submittedAt)} • ⏱ ${formatDuration(ev.durationSeconds)} ${ev.isFastSolve ? "• ⚡ Hızlı Çözüm" : ""}</div>
          <div class="text-lg font-black">${escapeHtml(ev.studentName)} – ${escapeHtml(ev.testTitle)}</div>
        </div>
        <button id="btn-modal-del-attempt" type="button" class="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs shadow">🗑️ Bu Kaydı Sil</button>
      </div>
      <div class="grid grid-cols-5 gap-2 text-center text-xs">
        <div class="p-2.5 rounded-xl bg-teal-50 border border-teal-200"><div class="text-xl font-black text-teal-800">${ev.score}</div>Puan</div>
        <div class="p-2.5 rounded-xl bg-indigo-50 border border-indigo-200"><div class="text-xl font-black text-indigo-800">%${ev.percent}</div>Başarı</div>
        <div class="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200"><div class="text-xl font-black text-emerald-700">${ev.correct}</div>Doğru</div>
        <div class="p-2.5 rounded-xl bg-rose-50 border border-rose-200"><div class="text-xl font-black text-rose-700">${ev.wrong}</div>Yanlış</div>
        <div class="p-2.5 rounded-xl bg-amber-50 border border-amber-200"><div class="text-xl font-black text-amber-700">${ev.blank}</div>Boş</div>
      </div>
      <div class="space-y-2.5">
        ${ev.details.map((d) => `<div class="p-3 rounded-xl border text-xs space-y-1 ${d.status === "correct" ? "border-emerald-200 bg-emerald-50/30" : d.status === "wrong" ? "border-rose-200 bg-rose-50/40" : "border-amber-200 bg-amber-50/40"}"><div class="font-black">Soru ${d.number} (${d.status === "correct" ? "✓" : d.status === "wrong" ? "✕" : "○"})</div><div class="font-bold text-slate-800">${d.stem}</div><div>Öğrenci: <strong>${d.selectedOption || "Boş"}</strong> | Doğru: <strong class="text-emerald-700">${d.correctOption}</strong></div></div>`).join("")}
      </div>
    </div>`;
  openModal(`Sınav Detayı – ${ev.studentName}`, html);
  $("admin-modal-body").querySelector("#btn-modal-del-attempt")?.addEventListener("click", async () => {
    if (!confirm(`${ev.studentName} – ${ev.testTitle} (#${ev.attemptNumber}) sınav kaydını kalıcı olarak silmek istiyor musunuz?`)) return;
    const ok = await deleteAttemptsByIds([ev.id]);
    if (ok) closeModal();
  });
}

export async function loadAllAdminData() {
  if (!isFirebaseConfigured) return;
  setLoading(true, "Bulut verileri senkronize ediliyor...");
  try {
    const [stuSnap, testSnap, qSnap, keySnap, attSnap, clsSnap, preSnap, wbSnap] = await Promise.all([
      getDocs(collection(db, "students")),
      getDocs(collection(db, "tests")),
      getDocs(collection(db, "questions")),
      getDocs(collection(db, "questionKeys")),
      getDocs(collection(db, "testAttempts")),
      getDocs(collection(db, "classroomSessions")),
      getDocs(collection(db, "behaviorPresets")),
      getDocs(collection(db, "weeklyBriefs"))
    ]);

    adminState.students = stuSnap.docs.map((d) => ({ uid: d.id, ...d.data() })).sort((a, b) => (a.classId || "").localeCompare(b.classId || "") || (a.fullName || "").localeCompare(b.fullName || "", "tr"));
    adminState.tests = testSnap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.weekNumber || 0) - (a.weekNumber || 0));
    adminState.questionsByTest = {}; qSnap.docs.forEach((d) => { adminState.questionsByTest[d.id] = d.data().items || []; });
    adminState.keysByTest = {}; keySnap.docs.forEach((d) => { adminState.keysByTest[d.id] = d.data().keys || {}; });
    adminState.attempts = attSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    adminState.evaluatedAttempts = adminState.attempts.map((a) => evaluateAttemptOfficial(a)).sort((a, b) => b.tsMillis - a.tsMillis);
    adminState.classroomSessions = clsSnap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    const classConfigDoc = preSnap.docs.find((d) => d.id === "config_class_list");
    if (classConfigDoc && Array.isArray(classConfigDoc.data().items) && classConfigDoc.data().items.length) {
      CLASSES.splice(0, CLASSES.length, ...classConfigDoc.data().items);
    }
    const presetDocs = preSnap.docs.filter((d) => d.id !== "config_class_list");
    adminState.behaviorPresets = presetDocs.length ? presetDocs.map((d) => ({ id: d.id, ...d.data() })) : [...DEFAULT_BEHAVIOR_PRESETS];
    adminState.weeklyBriefs = wbSnap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.weekNumber || 0) - (a.weekNumber || 0));

    if (!adminState.ui.selectedTestId && adminState.tests.length > 0) adminState.ui.selectedTestId = adminState.tests[0].id;
    renderActiveSection();
  } catch (err) {
    console.error(err);
    showToast("Veriler yüklenirken hata oluştu: " + err.message, "err");
  } finally {
    setLoading(false);
  }
}

const SECTION_TITLES = {
  overview: "1. Genel Bakış", classes: "2. Sınıflarım", students: "3. Öğrenciler & Giriş Kodları",
  tests: "4. Test Yönetimi", results: "5. Sınav Sonuçları", outcomes: "6. Öğrenme Alanı Analizi",
  process: "7. Süreç Bileşeni Analizi", bloom: "8. Bilişsel Beceri (Bloom)", compare: "9. Sınıflar Arası Karşılaştırma",
  classroom: "10. Sınıf İçi Takip", reports: "11. Raporlar (CSV & PDF)", weekly: "12. Haftalık Konu & Öğrenci", livequiz: "13. Canlı Yarışma Odası", studypacks: "14. Destek & Zenginleştirme", duels: "15. Bilgi Kalesi (Meydan Okuma)"
};

let admNavHistory = ["overview"];
let admNavIndex = 0;

function updateAdmNavButtons() {
  document.querySelectorAll("[data-adm-back]").forEach((b) => { b.disabled = admNavIndex <= 0; });
  document.querySelectorAll("[data-adm-fwd]").forEach((b) => { b.disabled = admNavIndex >= admNavHistory.length - 1; });
}

export function navigateTo(section, skipHistory = false) {
  adminState.activeSection = section;
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.section === section));
  $("mobile-active-title").textContent = SECTION_TITLES[section] || section;
  closeMobileSidebar();
  if (!skipHistory) {
    if (admNavHistory[admNavIndex] !== section) {
      admNavHistory = admNavHistory.slice(0, admNavIndex + 1);
      admNavHistory.push(section);
      admNavIndex = admNavHistory.length - 1;
      try { history.pushState({ admNav: true, section }, ""); } catch {}
    }
  }
  updateAdmNavButtons();
  renderActiveSection();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function goAdmBack() {
  const modal = $("admin-modal");
  if (modal && !modal.classList.contains("hidden")) {
    closeModal();
    return;
  }
  if (admNavIndex > 0) {
    admNavIndex--;
    navigateTo(admNavHistory[admNavIndex], true);
  } else {
    // İlk ekrandayken telefon geri tuşuna yanlışlıkla basılınca panelden atma
    try { history.pushState({ admNav: true, section: admNavHistory[0] }, ""); } catch {}
  }
}

function goAdmForward() {
  if (admNavIndex < admNavHistory.length - 1) {
    admNavIndex++;
    navigateTo(admNavHistory[admNavIndex], true);
  }
}

try { history.pushState({ admNav: true, section: "overview" }, ""); } catch {}
document.querySelectorAll("[data-adm-back]").forEach((b) => b.addEventListener("click", goAdmBack));
document.querySelectorAll("[data-adm-fwd]").forEach((b) => b.addEventListener("click", goAdmForward));
window.addEventListener("popstate", () => {
  if (!adminState.teacher) return;
  goAdmBack();
});

async function saveClassesToCloud() {
  await setDoc(doc(db, "behaviorPresets", "config_class_list"), {
    items: [...CLASSES],
    updatedAt: serverTimestamp()
  });
}

export function getGradeFromClass(cls) {
  const m = String(cls || "").match(/^(\d+)/);
  return m ? m[1] : "Diğer";
}

export function getGradesFromClasses() {
  const set = new Set(CLASSES.map((c) => getGradeFromClass(c)));
  return [...set].sort((a, b) => (parseInt(a, 10) || 99) - (parseInt(b, 10) || 99));
}

function mountClassManagerCard(root) {
  const existing = root.querySelector("#class-manager-card");
  if (existing) existing.remove();

  const card = document.createElement("section");
  card.id = "class-manager-card";
  card.className = "bg-white rounded-3xl p-4 sm:p-5 border border-slate-200 shadow-sm space-y-3 mb-5";
  card.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h3 class="text-base sm:text-lg font-black text-slate-900">🏫 Sınıf / Şube Yönetimi</h3>
        <p class="text-xs text-slate-500 font-semibold">Sınıf düzeyini ve şubeyi seçin. Farklı bir okulda aynı şube varsa <strong>Okul / Etiket</strong> kutusuna kısa ad yazın (örn. <code>2</code> veya <code>AK</code> → <code>4/A (AK)</code>).</p>
      </div>
    </div>
    <form id="cls-mgr-add-form" class="flex flex-wrap items-center gap-2">
      <select id="cls-mgr-grade" class="px-3.5 py-2 rounded-xl border-2 border-slate-200 bg-white text-sm font-black text-slate-800 focus:border-teal-600 focus:outline-none">
        <option value="4">4. Sınıf</option>
        <option value="5" selected>5. Sınıf</option>
        <option value="6">6. Sınıf</option>
        <option value="7">7. Sınıf</option>
        <option value="8">8. Sınıf</option>
      </select>
      <select id="cls-mgr-branch" class="px-3.5 py-2 rounded-xl border-2 border-slate-200 bg-white text-sm font-black text-slate-800 focus:border-teal-600 focus:outline-none">
        <option value="A">A Şubesi</option>
        <option value="B">B Şubesi</option>
        <option value="C">C Şubesi</option>
        <option value="D">D Şubesi</option>
        <option value="E">E Şubesi</option>
        <option value="F">F Şubesi</option>
        <option value="G">G Şubesi</option>
        <option value="H">H Şubesi</option>
        <option value="Özel Eğitim">Özel Eğitim</option>
      </select>
      <input id="cls-mgr-tag" type="text" maxlength="16" placeholder="Okul / Etiket (isteğe bağlı, örn: 2)"
        class="px-3.5 py-2 rounded-xl border-2 border-slate-200 bg-white text-xs sm:text-sm font-bold text-slate-800 focus:border-teal-600 focus:outline-none w-56 max-w-full" />
      <button type="submit" class="px-5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-black text-xs sm:text-sm shadow-xs">➕ Sınıf Ekle</button>
    </form>
    <div class="flex flex-wrap gap-2 pt-1">
      ${CLASSES.map((c) => {
        const cnt = adminState.students.filter((s) => s.classId === c && s.active !== false).length;
        return `
          <div class="inline-flex items-center gap-2 pl-3 pr-1.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-extrabold text-slate-800">
            <span>${escapeHtml(c)}</span>
            <span class="px-1.5 py-0.5 rounded-md bg-teal-100 text-teal-800 text-[10px] font-black">${cnt} öğr.</span>
            <button type="button" data-del-class="${escapeHtml(c)}" title="Sınıfı Sil"
              class="w-6 h-6 rounded-lg bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white font-black text-xs transition flex items-center justify-center">✕</button>
          </div>`;
      }).join("")}
    </div>
  `;

  root.prepend(card);

  card.querySelector("#cls-mgr-add-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const grade = card.querySelector("#cls-mgr-grade").value;
    const branch = card.querySelector("#cls-mgr-branch").value;
    const tag = (card.querySelector("#cls-mgr-tag")?.value || "").trim().replace(/[()]/g, "");
    const raw = tag ? `${grade}/${branch} (${tag})` : `${grade}/${branch}`;
    if (CLASSES.some((c) => c.toLowerCase() === raw.toLowerCase())) {
      showToast(`"${raw}" sınıfı zaten listede var.`, "warn");
      return;
    }
    setLoading(true, "Yeni sınıf ekleniyor...");
    try {
      CLASSES.push(raw);
      CLASSES.sort((a, b) => a.localeCompare(b, "tr", { numeric: true }));
      await saveClassesToCloud();
      showToast(`"${raw}" sınıfı eklendi.`);
      renderActiveSection();
    } catch (err) {
      const i = CLASSES.indexOf(raw);
      if (i > -1) CLASSES.splice(i, 1);
      showToast("Sınıf eklenemedi: " + err.message, "err");
    } finally {
      setLoading(false);
    }
  });

  card.querySelectorAll("[data-del-class]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const target = btn.dataset.delClass;
      if (CLASSES.length <= 1) {
        showToast("Sistemde en az 1 sınıf kalmalıdır.", "warn");
        return;
      }
      const stuCount = adminState.students.filter((s) => s.classId === target && s.active !== false).length;
      const msg = stuCount > 0
        ? `"${target}" sınıfında ${stuCount} kayıtlı öğrenci var. Sınıfı silerseniz öğrenciler veritabanında saklanır ancak menülerde görünmez. Yine de silinsin mi?`
        : `"${target}" sınıfını listeden silmek istiyor musunuz?`;
      if (!confirm(msg)) return;

      const idx = CLASSES.indexOf(target);
      if (idx === -1) return;
      setLoading(true, "Sınıf siliniyor...");
      try {
        CLASSES.splice(idx, 1);
        await saveClassesToCloud();
        if (adminState.ui.selectedClassFilter === target) adminState.ui.selectedClassFilter = "ALL";
        if (adminState.ui.selectedClassDetail === target) adminState.ui.selectedClassDetail = null;
        showToast(`"${target}" sınıfı silindi.`);
        renderActiveSection();
      } catch (err) {
        CLASSES.splice(idx, 0, target);
        showToast("Sınıf silinemedi: " + err.message, "err");
      } finally {
        setLoading(false);
      }
    });
  });
}

export function renderActiveSection() {
  destroyCharts();
  const root = $("admin-main-content");
  const sec = adminState.activeSection;
  if (sec === "students") renderStudentsModule(root);
  else if (sec === "tests") renderTestsModule(root);
  else if (sec === "classroom") renderClassroomModule(root);
  else if (sec === "reports") renderReportsModule(root);
  else if (sec === "weekly") renderWeeklyBriefModule(root);
  else if (sec === "livequiz") renderLiveQuizModule(root);
  else if (sec === "studypacks") renderStudyPacksModule(root);
  else if (sec === "duels") renderDuelsModule(root);
  else {
    renderAnalyticsSection(root, sec);
    if (sec === "classes") mountClassManagerCard(root);
  }
}

function openMobileSidebar() { $("admin-sidebar").classList.remove("-translate-x-full"); $("sidebar-backdrop").classList.remove("hidden"); }
function closeMobileSidebar() { $("admin-sidebar").classList.add("-translate-x-full"); $("sidebar-backdrop").classList.add("hidden"); }

$("btn-mobile-menu").addEventListener("click", openMobileSidebar);
$("sidebar-backdrop").addEventListener("click", closeMobileSidebar);
$("admin-modal-close").addEventListener("click", closeModal);
$("admin-modal").addEventListener("click", (e) => { if (e.target.id === "admin-modal") closeModal(); });
document.querySelectorAll(".nav-btn").forEach((btn) => btn.addEventListener("click", () => navigateTo(btn.dataset.section)));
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
      throw new Error("Bu hesabın öğretmen yetkisi bulunmuyor.");
    }
    adminState.teacher = { uid: cred.user.uid, email: cred.user.email, ...admSnap.data() };
    $("sidebar-teacher-name").textContent = adminState.teacher.name || adminState.teacher.email;
    $("admin-login-view").classList.add("hidden");
    $("admin-app-view").classList.remove("hidden");
    await loadAllAdminData();
  } catch (err) {
    $("admin-login-error").textContent = err.message || "Giriş başarısız.";
    $("admin-login-error").classList.remove("hidden");
  } finally { setLoading(false); }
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
    } catch (err) { console.error(err); }
  });
}
