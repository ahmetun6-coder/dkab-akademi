import {
  adminState, CLASSES, PLATFORM_TITLE, db, doc, setDoc, deleteDoc, serverTimestamp,
  loadAllAdminData, computeClassroomPerformance, openStudentDetailModal,
  escapeHtml, classToSlug, todayIso, setLoading, showToast, downloadCsv, triggerPrintHtml, pctColor
} from "./admin-core.js";

let clsTab = "take"; // "take" | "report" | "presets"
let subMode = "yoklama"; // "yoklama" | "odev" | "davranis"
let activeClass = "";
let activeDate = todayIso();
let activeTopic = "";
let draftRecords = {};
let reportClassFilter = "ALL";
let loadedSessionKey = "";
let quickSearch = "";
let expandedStudentUid = null;
let hasUnsavedChanges = false;

function ensureDraftLoaded(force = false) {
  const key = `${classToSlug(activeClass)}_${activeDate}`;
  if (!force && loadedSessionKey === key) return;
  loadedSessionKey = key;
  hasUnsavedChanges = false;
  expandedStudentUid = null;

  const existing = adminState.classroomSessions.find((s) => s.id === key);
  const roster = adminState.students.filter((s) => s.classId === activeClass && s.active !== false);
  activeTopic = existing?.topic || "";
  draftRecords = {};
  roster.forEach((stu) => {
    const prev = existing?.records?.[stu.uid];
    draftRecords[stu.uid] = prev
      ? { att: prev.att || "Var", hw: prev.hw || "", pts: Number(prev.pts || 0), tags: Array.isArray(prev.tags) ? [...prev.tags] : [], note: prev.note || "" }
      : { att: "Var", hw: "", pts: 0, tags: [], note: "" };
  });
}

export function renderClassroomModule(root) {
  if (!CLASSES.includes(activeClass)) activeClass = CLASSES[0] || "5/A";
  ensureDraftLoaded();

  root.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="text-2xl font-black text-slate-900">Sınıf İçi Takip (Yoklama, Ödev & Davranış)</h2>
        <p class="text-xs sm:text-sm text-slate-500 font-semibold">Üstteki sabit çubuktan isim arayıp tek dokunuşla yoklama/puan girin, sayfa kaydırmadan kaydedin.</p>
      </div>
      <div class="flex flex-wrap gap-1.5 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-xs">
        <button data-cls-tab="take" class="px-3.5 py-2 rounded-xl text-xs font-extrabold ${clsTab === "take" ? "bg-teal-700 text-white" : "text-slate-700 hover:bg-slate-100"}">📋 Günlük Takip</button>
        <button data-cls-tab="report" class="px-3.5 py-2 rounded-xl text-xs font-extrabold ${clsTab === "report" ? "bg-teal-700 text-white" : "text-slate-700 hover:bg-slate-100"}">📊 Sınıf İçi Rapor</button>
        <button data-cls-tab="presets" class="px-3.5 py-2 rounded-xl text-xs font-extrabold ${clsTab === "presets" ? "bg-teal-700 text-white" : "text-slate-700 hover:bg-slate-100"}">⚙️ Davranış Etiketleri</button>
      </div>
    </div>
    <div id="classroom-tab-body"></div>
  `;

  root.querySelectorAll("[data-cls-tab]").forEach((btn) => {
    btn.addEventListener("click", () => { clsTab = btn.dataset.clsTab; renderClassroomModule(root); });
  });

  const body = root.querySelector("#classroom-tab-body");
  if (clsTab === "take") renderTakeTab(body, root);
  else if (clsTab === "report") renderReportTab(body, root);
  else renderPresetsTab(body, root);
}

function rerenderTakeKeepingScroll(container, root) {
  const scrollY = window.scrollY;
  renderTakeTab(container, root);
  window.scrollTo({ top: scrollY, behavior: "instant" });
}

function renderTakeTab(container, root) {
  const roster = adminState.students.filter((s) => s.classId === activeClass && s.active !== false);
  const presets = adminState.behaviorPresets;
  const posPresets = presets.filter((p) => Number(p.points) > 0).sort((a, b) => a.points - b.points);
  const negPresets = presets.filter((p) => Number(p.points) < 0).sort((a, b) => b.points - a.points);
  const sessionKey = `${classToSlug(activeClass)}_${activeDate}`;
  const classHistory = adminState.classroomSessions.filter((s) => s.classId === activeClass).slice(0, 8);

  const varCnt = Object.values(draftRecords).filter((r) => r.att === "Var").length;
  const yokCnt = Object.values(draftRecords).filter((r) => r.att === "Yok").length;
  const gecCnt = Object.values(draftRecords).filter((r) => r.att === "Geç").length;

  const qNorm = quickSearch.trim().toLocaleLowerCase("tr-TR");
  const filteredRoster = qNorm
    ? roster.filter((s) =>
        (s.fullName || "").toLocaleLowerCase("tr-TR").includes(qNorm) ||
        String(s.schoolNo || "").toLowerCase().includes(qNorm)
      )
    : roster;

  container.innerHTML = `
    <div class="space-y-3">
      <!-- SINIF, TARİH VE KONU SEÇİMİ -->
      <section class="bg-white rounded-3xl p-4 border border-slate-200 shadow-sm space-y-2.5">
        <div class="flex flex-wrap items-center gap-2">
          <div class="flex flex-wrap gap-1.5">
            ${CLASSES.map((c) => `<button type="button" data-pick-cls="${escapeHtml(c)}" class="px-3 py-1.5 rounded-xl font-black text-xs border-2 transition ${activeClass === c ? "bg-teal-700 text-white border-teal-700" : "bg-white text-slate-700 border-slate-200 hover:border-teal-400"}">${escapeHtml(c)}</button>`).join("")}
          </div>
          <input id="cls-date-inp" type="date" value="${escapeHtml(activeDate)}" class="px-3 py-1.5 rounded-xl border-2 border-slate-200 font-bold text-xs" />
          <input id="cls-topic-inp" type="text" value="${escapeHtml(activeTopic)}" placeholder="Ders / Ödev Konusu..." class="flex-1 min-w-[160px] px-3 py-1.5 rounded-xl border-2 border-slate-200 font-bold text-xs" />
        </div>
      </section>

      <!-- SABİT (STICKY) HIZLI ARAÇ ÇUBUĞU: ARAMA + SEKME + KAYDET -->
      <div class="sticky top-14 lg:top-2 z-20 bg-white/95 backdrop-blur rounded-2xl p-2.5 sm:p-3 border-2 border-teal-200 shadow-md space-y-2">
        <div class="flex flex-wrap items-center gap-2">
          <div class="relative flex-1 min-w-[160px]">
            <input id="cls-quick-search" type="search" value="${escapeHtml(quickSearch)}" placeholder="🔍 Öğrenci adı veya no yaz..."
              class="w-full pl-3 pr-8 py-2 rounded-xl border-2 border-slate-200 focus:border-teal-600 focus:outline-none text-xs sm:text-sm font-bold text-slate-800 bg-slate-50 focus:bg-white" />
            ${quickSearch ? `<button id="btn-clear-cls-search" type="button" class="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-lg bg-slate-200 text-slate-700 font-black text-xs">✕</button>` : ""}
          </div>
          <button id="btn-save-session" type="button" class="px-4 py-2 rounded-xl ${hasUnsavedChanges ? "bg-amber-500 hover:bg-amber-600 animate-pulse" : "bg-teal-700 hover:bg-teal-800"} text-white font-black text-xs sm:text-sm shadow shrink-0">
            💾 Kaydet${hasUnsavedChanges ? " *" : ""}
          </button>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="inline-flex rounded-xl bg-slate-100 p-0.5 gap-0.5 text-[11px] sm:text-xs font-extrabold">
            <button type="button" data-sub="yoklama" class="px-2.5 sm:px-3 py-1.5 rounded-lg transition ${subMode === "yoklama" ? "bg-teal-700 text-white shadow" : "text-slate-600 hover:bg-slate-200"}">✅ Yoklama (${varCnt}/${yokCnt}/${gecCnt})</button>
            <button type="button" data-sub="odev" class="px-2.5 sm:px-3 py-1.5 rounded-lg transition ${subMode === "odev" ? "bg-indigo-700 text-white shadow" : "text-slate-600 hover:bg-slate-200"}">📚 Ödev</button>
            <button type="button" data-sub="davranis" class="px-2.5 sm:px-3 py-1.5 rounded-lg transition ${subMode === "davranis" ? "bg-amber-600 text-white shadow" : "text-slate-600 hover:bg-slate-200"}">⭐ Davranış</button>
          </div>
          <div class="flex items-center gap-1.5 text-[11px] font-bold text-slate-500">
            ${subMode === "odev" ? `<button id="btn-all-hw-done" type="button" class="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-extrabold">Tümü Yaptı ✓</button>` : ""}
            <span>${filteredRoster.length}/${roster.length} öğrenci</span>
          </div>
        </div>
      </div>

      ${roster.length === 0 ? `<div class="bg-white rounded-3xl p-8 text-center border border-slate-200 text-slate-500 font-bold text-sm">${escapeHtml(activeClass)} sınıfında aktif öğrenci yok.</div>` :
        filteredRoster.length === 0 ? `<div class="bg-white rounded-3xl p-6 text-center border border-slate-200 text-slate-500 font-bold text-xs">"${escapeHtml(quickSearch)}" ile eşleşen öğrenci bulunamadı.</div>` : `
        <div class="space-y-1.5">
          ${filteredRoster.map((stu) => {
            const origIdx = roster.findIndex((x) => x.uid === stu.uid);
            const rec = draftRecords[stu.uid] || { att: "Var", hw: "", pts: 0, tags: [], note: "" };
            const isExpanded = subMode === "davranis" && expandedStudentUid === stu.uid;
            const hasMeta = rec.tags.length > 0 || Boolean((rec.note || "").trim());

            return `
              <div class="bg-white rounded-2xl px-3 py-2 border ${isExpanded ? "border-amber-400 ring-2 ring-amber-100" : "border-slate-200"} shadow-xs space-y-2">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="flex items-center gap-2 min-w-0 flex-1">
                    <span class="w-6 h-6 rounded-lg bg-slate-100 text-slate-600 font-black text-[11px] flex items-center justify-center shrink-0">${origIdx + 1}</span>
                    <button type="button" data-open-stu="${escapeHtml(stu.uid)}" class="font-black text-slate-900 text-xs sm:text-sm hover:text-teal-700 truncate text-left">${escapeHtml(stu.fullName)}</button>
                    ${rec.note ? `<span class="text-[11px]" title="Not var">💬</span>` : ""}
                  </div>

                  <div class="flex items-center gap-1.5 shrink-0">
                    <!-- HER SEKMEDE HIZLI +1 / -1 -->
                    <div class="inline-flex items-center gap-0.5 bg-slate-50 border border-slate-200 rounded-xl px-1 py-0.5 text-[11px] font-black" title="Hızlı Artı/Eksi">
                      <button type="button" data-quick-beh="${escapeHtml(stu.uid)}" data-pts="1" data-lbl="Hızlı Artı" class="w-6 h-6 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-800 transition flex items-center justify-center">+</button>
                      <span class="min-w-[24px] text-center ${rec.pts > 0 ? "text-emerald-700" : rec.pts < 0 ? "text-rose-700" : "text-slate-500"}">${rec.pts > 0 ? "+" : ""}${rec.pts}</span>
                      <button type="button" data-quick-beh="${escapeHtml(stu.uid)}" data-pts="-1" data-lbl="Hızlı Eksi" class="w-6 h-6 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800 transition flex items-center justify-center">-</button>
                    </div>

                    ${subMode === "yoklama" ? `
                      <div class="inline-flex rounded-xl bg-slate-100 p-0.5 text-[11px] font-extrabold">
                        ${["Var", "Yok", "Geç"].map((st) => {
                          const on = rec.att === st;
                          const c = !on ? "text-slate-600" : (st === "Var" ? "bg-emerald-600 text-white" : st === "Yok" ? "bg-rose-600 text-white" : "bg-amber-500 text-white");
                          return `<button type="button" data-att="${escapeHtml(stu.uid)}" data-val="${st}" class="px-2.5 py-1 rounded-lg transition ${c}">${st}</button>`;
                        }).join("")}
                      </div>` : ""}

                    ${subMode === "odev" ? `
                      <div class="inline-flex rounded-xl bg-slate-100 p-0.5 text-[11px] font-extrabold">
                        ${[["Yaptı", "✓", "bg-teal-700 text-white"], ["Eksik", "~", "bg-amber-500 text-white"], ["Yapmadı", "✕", "bg-rose-600 text-white"]].map(([val, lbl, onCls]) => {
                          const on = rec.hw === val;
                          return `<button type="button" data-hw="${escapeHtml(stu.uid)}" data-val="${val}" title="${val}" class="px-2.5 py-1 rounded-lg transition ${on ? onCls : "text-slate-600"}">${val === "Yaptı" ? "Yaptı" : val === "Eksik" ? "Eksik" : "Yok"}</button>`;
                        }).join("")}
                      </div>` : ""}

                    ${subMode === "davranis" ? `
                      <button type="button" data-toggle-expand="${escapeHtml(stu.uid)}" class="px-2.5 py-1.5 rounded-xl text-[11px] font-black border transition ${isExpanded ? "bg-amber-500 text-white border-amber-500" : hasMeta ? "bg-amber-50 text-amber-900 border-amber-300" : "bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200"}">
                        ${isExpanded ? "Kapat ▲" : (hasMeta ? `⭐ Etiket (${rec.tags.length}) ▼` : "⭐ Detay ▼")}
                      </button>` : ""}
                  </div>
                </div>

                ${isExpanded ? `
                  <div class="space-y-2 pt-2 border-t border-amber-100">
                    <div class="flex flex-wrap gap-1.5">
                      ${posPresets.map((pr) => `<button type="button" data-beh="${escapeHtml(stu.uid)}" data-pts="${pr.points}" data-lbl="${escapeHtml(pr.label)}" class="px-2 py-1 rounded-lg text-[11px] font-extrabold border bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100">+${pr.points} ${escapeHtml(pr.label)}</button>`).join("")}
                    </div>
                    <div class="flex flex-wrap gap-1.5">
                      ${negPresets.map((pr) => `<button type="button" data-beh="${escapeHtml(stu.uid)}" data-pts="${pr.points}" data-lbl="${escapeHtml(pr.label)}" class="px-2 py-1 rounded-lg text-[11px] font-extrabold border bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100">${pr.points} ${escapeHtml(pr.label)}</button>`).join("")}
                    </div>
                    <div class="flex items-center gap-2">
                      <input type="text" data-note="${escapeHtml(stu.uid)}" value="${escapeHtml(rec.note)}" placeholder="Haftalık öğretmen yorumu (öğrenci/veli ekranında görünür)..."
                        class="flex-1 px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold focus:border-teal-600 focus:outline-none" />
                      ${rec.pts !== 0 || rec.tags.length ? `<button type="button" data-reset-beh="${escapeHtml(stu.uid)}" class="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-slate-100 text-slate-600 hover:bg-slate-200 shrink-0">Sıfırla</button>` : ""}
                    </div>
                    ${rec.tags.length ? `<div class="text-[11px] font-bold text-slate-500">Eklenenler: ${rec.tags.map((t) => escapeHtml(t)).join(" • ")}</div>` : ""}
                  </div>` : ""}
              </div>`;
          }).join("")}
        </div>
        <div class="flex justify-end pt-2">
          <button id="btn-save-session-bottom" type="button" class="px-6 py-3 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white font-black text-sm shadow-lg">💾 ${escapeHtml(activeClass)} – ${escapeHtml(activeDate)} Oturumunu Kaydet</button>
        </div>`}

      ${classHistory.length ? `
      <section class="bg-white rounded-3xl p-4 sm:p-5 border border-slate-200 shadow-sm space-y-2">
        <h3 class="font-black text-slate-900 text-sm">${escapeHtml(activeClass)} Geçmiş Oturumlar</h3>
        <div class="flex flex-wrap gap-2">
          ${classHistory.map((s) => `<button type="button" data-load-sess="${escapeHtml(s.date)}" class="px-3 py-1.5 rounded-xl border text-xs font-bold ${s.date === activeDate ? "bg-teal-50 border-teal-400 text-teal-900" : "bg-slate-50 border-slate-200 text-slate-700"}">📅 ${escapeHtml(s.date)} ${s.topic ? `• ${escapeHtml(s.topic)}` : ""}</button>`).join("")}
        </div>
      </section>` : ""}
    </div>
  `;

  // Arama kutusu (odak kaybetmeden anlık filtre)
  const searchInp = container.querySelector("#cls-quick-search");
  searchInp?.addEventListener("input", (e) => {
    quickSearch = e.target.value;
    rerenderTakeKeepingScroll(container, root);
    const nextInp = container.querySelector("#cls-quick-search");
    if (nextInp) {
      nextInp.focus();
      nextInp.setSelectionRange(nextInp.value.length, nextInp.value.length);
    }
  });
  container.querySelector("#btn-clear-cls-search")?.addEventListener("click", () => {
    quickSearch = "";
    rerenderTakeKeepingScroll(container, root);
    container.querySelector("#cls-quick-search")?.focus();
  });

  container.querySelectorAll("[data-pick-cls]").forEach((b) => b.addEventListener("click", () => {
    activeClass = b.dataset.pickCls;
    quickSearch = "";
    ensureDraftLoaded(true);
    renderTakeTab(container, root);
  }));
  container.querySelectorAll("[data-sub]").forEach((b) => b.addEventListener("click", () => {
    subMode = b.dataset.sub;
    rerenderTakeKeepingScroll(container, root);
  }));
  container.querySelector("#cls-date-inp").addEventListener("change", (e) => {
    activeDate = e.target.value || todayIso();
    ensureDraftLoaded(true);
    renderTakeTab(container, root);
  });
  container.querySelector("#cls-topic-inp").addEventListener("input", (e) => {
    activeTopic = e.target.value;
    hasUnsavedChanges = true;
  });

  container.querySelectorAll("[data-att]").forEach((b) => b.addEventListener("click", () => {
    draftRecords[b.dataset.att].att = b.dataset.val;
    hasUnsavedChanges = true;
    rerenderTakeKeepingScroll(container, root);
  }));

  container.querySelectorAll("[data-hw]").forEach((b) => b.addEventListener("click", () => {
    const cur = draftRecords[b.dataset.hw].hw;
    draftRecords[b.dataset.hw].hw = cur === b.dataset.val ? "" : b.dataset.val;
    hasUnsavedChanges = true;
    rerenderTakeKeepingScroll(container, root);
  }));

  container.querySelectorAll("[data-toggle-expand]").forEach((b) => b.addEventListener("click", () => {
    const uid = b.dataset.toggleExpand;
    expandedStudentUid = expandedStudentUid === uid ? null : uid;
    rerenderTakeKeepingScroll(container, root);
  }));

  container.querySelectorAll("[data-beh], [data-quick-beh]").forEach((b) => b.addEventListener("click", () => {
    const uid = b.dataset.beh || b.dataset.quickBeh;
    const rec = draftRecords[uid];
    const pts = Number(b.dataset.pts);
    rec.pts += pts;
    rec.tags.push(`${pts > 0 ? "+" : ""}${pts} ${b.dataset.lbl}`);
    hasUnsavedChanges = true;
    rerenderTakeKeepingScroll(container, root);
  }));

  container.querySelectorAll("[data-reset-beh]").forEach((b) => b.addEventListener("click", () => {
    draftRecords[b.dataset.resetBeh].pts = 0;
    draftRecords[b.dataset.resetBeh].tags = [];
    hasUnsavedChanges = true;
    rerenderTakeKeepingScroll(container, root);
  }));

  container.querySelectorAll("[data-note]").forEach((inp) => inp.addEventListener("input", () => {
    draftRecords[inp.dataset.note].note = inp.value;
    hasUnsavedChanges = true;
  }));

  container.querySelectorAll("[data-open-stu]").forEach((b) => b.addEventListener("click", () => openStudentDetailModal(b.dataset.openStu)));
  container.querySelectorAll("[data-load-sess]").forEach((b) => b.addEventListener("click", () => {
    activeDate = b.dataset.loadSess;
    ensureDraftLoaded(true);
    renderTakeTab(container, root);
  }));
  container.querySelector("#btn-all-hw-done")?.addEventListener("click", () => {
    Object.values(draftRecords).forEach((r) => { if (r.att !== "Yok") r.hw = "Yaptı"; });
    hasUnsavedChanges = true;
    rerenderTakeKeepingScroll(container, root);
  });

  async function saveSession() {
    if (!roster.length) { showToast("Kaydedilecek öğrenci yok.", "warn"); return; }
    setLoading(true, "Oturum kaydediliyor ve öğrenci özetleri güncelleniyor...");
    try {
      await setDoc(doc(db, "classroomSessions", sessionKey), {
        classId: activeClass,
        date: activeDate,
        topic: activeTopic.trim(),
        records: draftRecords,
        updatedAt: serverTimestamp()
      });
      await loadAllAdminData();

      const perfRows = computeClassroomPerformance(activeClass);
      for (const r of perfRows) {
        await setDoc(doc(db, "studentSummaries", r.student.uid), {
          studentUid: r.student.uid,
          classId: r.student.classId,
          varCount: r.varCount,
          yokCount: r.yokCount,
          gecCount: r.gecCount,
          hwDone: r.hwDone,
          hwPartial: r.hwPartial,
          hwMissing: r.hwMissing,
          hwPercent: r.hwPercent,
          posPts: r.posPts,
          negPts: r.negPts,
          netPts: r.netPts,
          history: r.history.slice(0, 25),
          updatedAt: serverTimestamp()
        });
      }

      hasUnsavedChanges = false;
      loadedSessionKey = "";
      ensureDraftLoaded(true);
      showToast(`${activeClass} (${activeDate}) kaydedildi ve öğrenci ekranlarına güvenle yansıtıldı.`);
    } catch (err) {
      showToast("Kayıt hatası: " + err.message, "err");
    } finally {
      setLoading(false);
    }
  }

  container.querySelector("#btn-save-session").addEventListener("click", saveSession);
  container.querySelector("#btn-save-session-bottom")?.addEventListener("click", saveSession);
}

function renderReportTab(container, root) {
  const rows = computeClassroomPerformance(reportClassFilter);
  container.innerHTML = `
    <section class="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap gap-1.5">
          <button data-rep-cls="ALL" class="px-3 py-1.5 rounded-xl text-xs font-extrabold ${reportClassFilter === "ALL" ? "bg-teal-700 text-white" : "bg-slate-100 text-slate-700"}">Tüm Sınıflar</button>
          ${CLASSES.map((c) => `<button data-rep-cls="${escapeHtml(c)}" class="px-3 py-1.5 rounded-xl text-xs font-extrabold ${reportClassFilter === c ? "bg-teal-700 text-white" : "bg-slate-100 text-slate-700"}">${escapeHtml(c)}</button>`).join("")}
        </div>
        <div class="flex gap-2">
          <button id="btn-cls-rep-csv" type="button" class="px-4 py-2 rounded-xl bg-teal-700 text-white font-extrabold text-xs">📥 CSV İndir</button>
          <button id="btn-cls-rep-pdf" type="button" class="px-4 py-2 rounded-xl bg-slate-800 text-white font-extrabold text-xs">🖨️ A4 PDF</button>
        </div>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full text-xs sm:text-sm">
          <thead><tr class="border-b-2 text-left text-slate-500"><th class="py-2">Sınıf</th><th class="py-2">Öğrenci</th><th class="py-2 text-center">Var/Yok/Geç</th><th class="py-2 text-center">Ödev %</th><th class="py-2 text-center">Davranış Net</th><th class="py-2 text-center">Öneri Puan</th></tr></thead>
          <tbody class="divide-y divide-slate-100">
            ${rows.map((r) => `<tr><td class="py-2 font-black text-teal-800">${escapeHtml(r.student.classId)}</td><td class="py-2 font-extrabold">${escapeHtml(r.student.fullName)}</td><td class="py-2 text-center">${r.varCount}/${r.yokCount}/${r.gecCount}</td><td class="py-2 text-center font-black">${r.hwPercent !== null ? `%${r.hwPercent}` : "-"}</td><td class="py-2 text-center font-bold">${r.netPts >= 0 ? "+" : ""}${r.netPts}</td><td class="py-2 text-center">${r.suggestedScore ?? "-"}</td></tr>`).join("")}
          </tbody>
        </table>
      </div>
    </section>
  `;
  container.querySelectorAll("[data-rep-cls]").forEach((b) => b.addEventListener("click", () => { reportClassFilter = b.dataset.repCls; renderReportTab(container, root); }));
  container.querySelector("#btn-cls-rep-csv").addEventListener("click", () => {
    downloadCsv(`dkab-sinif-ici-${reportClassFilter}`, ["Sınıf","Öğrenci","Var","Yok","Geç","Ödev %","Davranış Net","Öneri Puan"], rows.map((r) => [r.student.classId, r.student.fullName, r.varCount, r.yokCount, r.gecCount, r.hwPercent ?? "", r.netPts, r.suggestedScore ?? ""]));
  });
  container.querySelector("#btn-cls-rep-pdf").addEventListener("click", () => {
    const todayStr = new Date().toLocaleDateString("tr-TR", { day: "2-digit", month: "long", year: "numeric" });
    const targetClasses = reportClassFilter === "ALL"
      ? CLASSES.filter((c) => rows.some((r) => r.student.classId === c))
      : [reportClassFilter];

    const presets = adminState.behaviorPresets || [];
    const posPresets = presets.filter((p) => Number(p.points) > 0).sort((a, b) => a.points - b.points);
    const negPresets = presets.filter((p) => Number(p.points) < 0).sort((a, b) => b.points - a.points);

    const summarizeTags = (history) => {
      const posMap = {};
      const negMap = {};
      (history || []).forEach((h) => {
        (h.tags || []).forEach((rawTag) => {
          const t = String(rawTag || "").trim();
          if (!t) return;
          const isNeg = t.startsWith("-");
          const target = isNeg ? negMap : posMap;
          if (!target[t]) target[t] = { tag: t, count: 0, dates: [] };
          target[t].count++;
          if (h.date) {
            const parts = h.date.split("-");
            const shortDate = parts.length === 3 ? `${parts[2]}.${parts[1]}` : h.date;
            if (!target[t].dates.includes(shortDate)) target[t].dates.push(shortDate);
          }
        });
      });
      return { pos: Object.values(posMap), neg: Object.values(negMap) };
    };

    const pagesHtml = targetClasses.map((clsName, pageIdx) => {
      const clsRows = rows.filter((r) => r.student.classId === clsName);
      const clsSessions = adminState.classroomSessions.filter((s) => s.classId === clsName);
      const totalStudents = clsRows.length;
      const totalVar = clsRows.reduce((s, r) => s + r.varCount, 0);
      const totalYok = clsRows.reduce((s, r) => s + r.yokCount, 0);
      const totalGec = clsRows.reduce((s, r) => s + r.gecCount, 0);
      const totalAtt = totalVar + totalYok + totalGec;
      const attRate = totalAtt > 0 ? `%${Math.round((totalVar / totalAtt) * 100)}` : "-";

      const totalHwDone = clsRows.reduce((s, r) => s + r.hwDone, 0);
      const totalHwPart = clsRows.reduce((s, r) => s + r.hwPartial, 0);
      const totalHwMiss = clsRows.reduce((s, r) => s + r.hwMissing, 0);
      const hwRows = clsRows.filter((r) => r.hwPercent !== null);
      const avgHw = hwRows.length ? `%${Math.round(hwRows.reduce((s, r) => s + r.hwPercent, 0) / hwRows.length)}` : "-";

      const totalPos = clsRows.reduce((s, r) => s + r.posPts, 0);
      const totalNeg = clsRows.reduce((s, r) => s + r.negPts, 0);
      const clsNet = totalPos + totalNeg;

      const scoredRows = clsRows.filter((r) => r.suggestedScore !== null);
      const avgSuggested = scoredRows.length ? Math.round(scoredRows.reduce((s, r) => s + r.suggestedScore, 0) / scoredRows.length) : "-";

      const topStudents = [...clsRows]
        .filter((r) => r.suggestedScore !== null && r.netPts > 0)
        .sort((a, b) => (b.suggestedScore - a.suggestedScore) || (b.netPts - a.netPts))
        .slice(0, 3);

      const supportStudents = [...clsRows]
        .filter((r) => r.netPts < 0 || r.yokCount > 0 || (r.hwPercent !== null && r.hwPercent < 60))
        .sort((a, b) => (a.netPts - b.netPts) || ((a.suggestedScore ?? 100) - (b.suggestedScore ?? 100)))
        .slice(0, 3);

      const sessionsText = clsSessions.length
        ? clsSessions.slice(0, 8).map((s) => `${escapeHtml(s.date)}${s.topic ? ` (${escapeHtml(s.topic)})` : ""}`).join(" • ")
        : "Henüz oturum kaydı yok";

      return `
        <div style="font-family: 'Nunito', 'DejaVu Sans', system-ui, sans-serif; color: #0f172a; padding: 4px; ${pageIdx > 0 ? "page-break-before: always; break-before: page;" : ""}">
          <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:3px solid #0f766e; padding-bottom:10px; margin-bottom:12px;">
            <div style="display:flex; align-items:center; gap:10px;">
              <div style="background:#0f766e; color:#ffffff; font-size:18px; font-weight:900; padding:7px 14px; border-radius:10px; text-align:center; line-height:1.1;">
                ${escapeHtml(clsName)}
                <div style="font-size:8px; font-weight:700; opacity:0.85; letter-spacing:0.5px; margin-top:2px;">ŞUBE RAPORU</div>
              </div>
              <div>
                <div style="font-size:9px; font-weight:800; color:#0f766e; text-transform:uppercase; letter-spacing:0.7px;">DKAB Akademi • Din Kültürü ve Ahlak Bilgisi</div>
                <div style="font-size:17px; font-weight:900; color:#0f172a; line-height:1.2;">Sınıf İçi Takip ve Değerlendirme Raporu</div>
                <div style="font-size:10px; font-weight:700; color:#475569;">Yoklama, Ödev, Artı/Eksi Davranış Gerekçeleri ve Öğretmen Gözlemleri</div>
              </div>
            </div>
            <div style="text-align:right; font-size:9.5px; color:#475569; line-height:1.45;">
              <div>Rapor Tarihi: <strong style="color:#0f172a;">${todayStr}</strong></div>
              <div>Kayıtlı Oturum: <strong style="color:#0f172a;">${clsSessions.length} Ders</strong></div>
              <div>Aktif Öğrenci: <strong style="color:#0f172a;">${totalStudents} Öğrenci</strong></div>
            </div>
          </div>

          <div style="display:grid; grid-template-columns: repeat(4, 1fr); gap:8px; margin-bottom:10px;">
            <div style="background:#f0fdfa; border:1px solid #99f6e4; border-radius:8px; padding:7px 8px; text-align:center;">
              <div style="font-size:8px; font-weight:800; color:#0f766e;">DEVAM ORANI</div>
              <div style="font-size:16px; font-weight:900; color:#134e4a;">${attRate}</div>
              <div style="font-size:8.5px; color:#475569; font-weight:700;">${totalVar} Var • ${totalYok} Yok • ${totalGec} Geç</div>
            </div>
            <div style="background:#eef2ff; border:1px solid #c7d2fe; border-radius:8px; padding:7px 8px; text-align:center;">
              <div style="font-size:8px; font-weight:800; color:#4338ca;">ÖDEV ORTALAMASI</div>
              <div style="font-size:16px; font-weight:900; color:#312e81;">${avgHw}</div>
              <div style="font-size:8.5px; color:#475569; font-weight:700;">${totalHwDone} Yaptı • ${totalHwPart} Eksik • ${totalHwMiss} Yok</div>
            </div>
            <div style="background:#f0fdf4; border:1px solid #bbf7d0; border-radius:8px; padding:7px 8px; text-align:center;">
              <div style="font-size:8px; font-weight:800; color:#15803d;">DAVRANIŞ DENGESİ</div>
              <div style="font-size:16px; font-weight:900; color:#14532d;">+${totalPos} / ${totalNeg}</div>
              <div style="font-size:8.5px; color:#475569; font-weight:700;">Sınıf Net: ${clsNet > 0 ? "+" : ""}${clsNet} Puan</div>
            </div>
            <div style="background:#fffbeb; border:1px solid #fde68a; border-radius:8px; padding:7px 8px; text-align:center;">
              <div style="font-size:8px; font-weight:800; color:#b45309;">ORT. ÖNERİ PUAN</div>
              <div style="font-size:16px; font-weight:900; color:#78350f;">${avgSuggested}</div>
              <div style="font-size:8.5px; color:#475569; font-weight:700;">100 Üzerinden</div>
            </div>
          </div>

          <div style="display:grid; grid-template-columns: 1fr 1fr; gap:8px; margin-bottom:10px;">
            <div style="background:#f0fdf4; border:1px solid #bbf7d0; border-radius:8px; padding:7px 10px;">
              <div style="font-size:9px; font-weight:900; color:#166534; margin-bottom:3px;">★ Öne Çıkan Öğrenciler</div>
              ${topStudents.length ? `<ul style="margin:0; padding-left:14px; font-size:8.8px; color:#1e293b;">${topStudents.map((r) => `<li><strong>${escapeHtml(r.student.fullName)}</strong> — Net: +${r.netPts} • Öneri: ${r.suggestedScore}</li>`).join("")}</ul>` : `<div style="font-size:8.5px; color:#64748b;">Henüz öne çıkan kayıt yok.</div>`}
            </div>
            <div style="background:#fff1f2; border:1px solid #fecdd3; border-radius:8px; padding:7px 10px;">
              <div style="font-size:9px; font-weight:900; color:#9f1239; margin-bottom:3px;">! Takip / Destek Gereken Öğrenciler</div>
              ${supportStudents.length ? `<ul style="margin:0; padding-left:14px; font-size:8.8px; color:#1e293b;">${supportStudents.map((r) => `<li><strong>${escapeHtml(r.student.fullName)}</strong> — Net: ${r.netPts > 0 ? "+" : ""}${r.netPts}${r.yokCount ? ` • ${r.yokCount} Yok` : ""} • Öneri: ${r.suggestedScore ?? "-"}</li>`).join("")}</ul>` : `<div style="font-size:8.5px; color:#64748b;">Olumsuz kayıt bulunmuyor.</div>`}
            </div>
          </div>

          <table style="width:100%; border-collapse:collapse; font-size:9.2px; margin-bottom:10px;">
            <thead>
              <tr style="background:#0f766e; color:#ffffff;">
                <th style="border:1px solid #0d9488; padding:5px 3px; width:22px;">#</th>
                <th style="border:1px solid #0d9488; padding:5px 6px; text-align:left; width:118px;">Öğrenci Adı Soyadı</th>
                <th style="border:1px solid #0d9488; padding:5px 3px; width:50px;">Yoklama<br/><span style="font-weight:500; font-size:7.5px;">V/Y/G</span></th>
                <th style="border:1px solid #0d9488; padding:5px 3px; width:62px;">Ödev<br/><span style="font-weight:500; font-size:7.5px;">T/E/Y (%)</span></th>
                <th style="border:1px solid #0d9488; padding:5px 3px; width:46px;">Artı/Eksi</th>
                <th style="border:1px solid #0d9488; padding:5px 3px; width:36px;">Net</th>
                <th style="border:1px solid #0d9488; padding:5px 3px; width:42px;">Öneri<br/>Puan</th>
                <th style="border:1px solid #0d9488; padding:5px 6px; text-align:left;">Davranış Gerekçeleri & Not</th>
              </tr>
            </thead>
            <tbody>
              ${clsRows.map((r, i) => {
                const bg = i % 2 === 0 ? "#ffffff" : "#f8fafc";
                const netPill = r.netPts > 0 ? "background:#dcfce7; color:#166534;" : r.netPts < 0 ? "background:#ffe4e6; color:#9f1239;" : "background:#f1f5f9; color:#475569;";
                const scorePill = r.suggestedScore === null ? "background:#f1f5f9; color:#64748b;" : r.suggestedScore >= 85 ? "background:#dcfce7; color:#166534;" : r.suggestedScore >= 70 ? "background:#fef3c7; color:#92400e;" : "background:#ffe4e6; color:#9f1239;";
                const hwText = (r.hwDone + r.hwPartial + r.hwMissing) > 0 ? `${r.hwDone}/${r.hwPartial}/${r.hwMissing} (%${r.hwPercent})` : "-";
                const { pos, neg } = summarizeTags(r.history);

                const posBadges = pos.map((p) => `<span style="display:inline-block; background:#dcfce7; color:#166534; border:1px solid #bbf7d0; border-radius:4px; padding:1px 4px; margin:1px 2px 1px 0; font-size:8px; font-weight:800;">✓ ${escapeHtml(p.tag)}${p.count > 1 ? ` ×${p.count}` : ""}${p.dates.length ? ` (${p.dates.join(",")})` : ""}</span>`).join("");
                const negBadges = neg.map((n) => `<span style="display:inline-block; background:#ffe4e6; color:#9f1239; border:1px solid #fecdd3; border-radius:4px; padding:1px 4px; margin:1px 2px 1px 0; font-size:8px; font-weight:800;">✕ ${escapeHtml(n.tag)}${n.count > 1 ? ` ×${n.count}` : ""}${n.dates.length ? ` (${n.dates.join(",")})` : ""}</span>`).join("");
                const noteHtml = r.notes.length ? `<div style="margin-top:2px; font-size:8px; color:#334155; font-style:italic;">💬 ${r.notes.map((n) => escapeHtml(n)).join(" • ")}</div>` : "";
                const detailCell = (posBadges || negBadges || noteHtml) ? `${posBadges}${negBadges}${noteHtml}` : `<span style="color:#94a3b8; font-size:8px;">Kayıt yok</span>`;

                return `
                  <tr style="background:${bg}; page-break-inside:avoid;">
                    <td style="border:1px solid #cbd5e1; padding:4px 3px; text-align:center; font-weight:700; color:#64748b;">${i + 1}</td>
                    <td style="border:1px solid #cbd5e1; padding:4px 6px; font-weight:800; color:#0f172a;">${escapeHtml(r.student.fullName)}</td>
                    <td style="border:1px solid #cbd5e1; padding:4px 3px; text-align:center; font-weight:700;">${r.varCount}/${r.yokCount}/${r.gecCount}</td>
                    <td style="border:1px solid #cbd5e1; padding:4px 3px; text-align:center; font-weight:700; font-size:8.5px;">${hwText}</td>
                    <td style="border:1px solid #cbd5e1; padding:4px 3px; text-align:center; font-size:8.5px; font-weight:800;">
                      <span style="color:#166534;">+${r.posPts}</span> / <span style="color:#9f1239;">${r.negPts}</span>
                    </td>
                    <td style="border:1px solid #cbd5e1; padding:4px 3px; text-align:center;">
                      <span style="display:inline-block; padding:1px 5px; border-radius:8px; font-weight:900; font-size:8.5px; ${netPill}">${r.netPts > 0 ? "+" : ""}${r.netPts}</span>
                    </td>
                    <td style="border:1px solid #cbd5e1; padding:4px 3px; text-align:center;">
                      <span style="display:inline-block; padding:1px 5px; border-radius:8px; font-weight:900; font-size:8.5px; ${scorePill}">${r.suggestedScore ?? "-"}</span>
                    </td>
                    <td style="border:1px solid #cbd5e1; padding:4px 5px; text-align:left; line-height:1.3;">${detailCell}</td>
                  </tr>`;
              }).join("")}
            </tbody>
          </table>

          <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:7px 9px; margin-bottom:10px; font-size:8px; line-height:1.45;">
            <div style="font-weight:900; color:#0f766e; margin-bottom:3px;">📋 Davranış Puanlama Kriterleri</div>
            <div><strong style="color:#166534;">Artı (+):</strong> ${posPresets.map((p) => `+${p.points} ${escapeHtml(p.label)}`).join(" • ")}</div>
            <div><strong style="color:#9f1239;">Eksi (-):</strong> ${negPresets.map((p) => `${p.points} ${escapeHtml(p.label)}`).join(" • ")}</div>
            <div style="margin-top:3px; color:#475569;"><strong>Değerlendirilen Oturumlar (${escapeHtml(clsName)}):</strong> ${sessionsText}</div>
          </div>

          <div style="display:flex; justify-content:space-between; align-items:flex-end; border-top:1.5px solid #cbd5e1; padding-top:8px; font-size:8.2px; color:#64748b;">
            <div>
              <div><strong>Not:</strong> Öneri puanı; taban 80 puan üzerine ödev başarısı, davranış net puanı ve devam durumuna göre hesaplanır.</div>
              <div>DKAB Akademi Sınıf İçi Takip Sistemi • ${escapeHtml(clsName)} Şubesi</div>
            </div>
            <div style="text-align:center; width:150px;">
              <div style="border-bottom:1px solid #475569; height:22px; margin-bottom:3px;"></div>
              <div style="font-weight:800; color:#0f172a; font-size:9px;">DKAB Öğretmeni</div>
            </div>
          </div>
        </div>
      `;
    }).join("");

    triggerPrintHtml(pagesHtml);
  });
}

function renderPresetsTab(container, root) {
  const presets = adminState.behaviorPresets;
  container.innerHTML = `
    <section class="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
      <h3 class="font-black text-slate-900">Davranış Etiketleri (+1..+5 / -1..-5)</h3>
      <form id="preset-form" class="flex flex-wrap gap-2">
        <input id="pr-label" type="text" required placeholder="Etiket adı..." class="flex-1 min-w-[200px] px-3.5 py-2 rounded-xl border-2 border-slate-200 text-sm font-bold" />
        <input id="pr-points" type="number" required value="2" min="-5" max="5" class="w-24 px-3 py-2 rounded-xl border-2 border-slate-200 text-sm font-black text-center" />
        <button type="submit" class="px-5 py-2 rounded-xl bg-teal-700 text-white font-extrabold text-sm">Ekle</button>
      </form>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        ${presets.map((p) => `<div class="p-3 rounded-xl border flex items-center justify-between gap-2 text-xs font-bold ${p.points >= 0 ? "bg-emerald-50 border-emerald-200 text-emerald-900" : "bg-rose-50 border-rose-200 text-rose-900"}"><span>${p.points >= 0 ? "+" : ""}${p.points} • ${escapeHtml(p.label)}</span><button type="button" data-del-pr="${escapeHtml(p.id)}" class="px-2 py-1 rounded bg-white text-slate-700">Sil</button></div>`).join("")}
      </div>
    </section>
  `;
  container.querySelector("#preset-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const label = container.querySelector("#pr-label").value.trim();
    const points = Number(container.querySelector("#pr-points").value);
    if (!label || !points) return;
    setLoading(true, "Kaydediliyor...");
    try {
      for (const cur of presets) await setDoc(doc(db, "behaviorPresets", cur.id), { label: cur.label, points: cur.points }, { merge: true });
      await setDoc(doc(db, "behaviorPresets", "pr_" + Date.now()), { label, points });
      await loadAllAdminData();
      showToast("Etiket eklendi.");
    } catch (err) { showToast(err.message, "err"); } finally { setLoading(false); }
  });
  container.querySelectorAll("[data-del-pr]").forEach((b) => b.addEventListener("click", async () => {
    setLoading(true, "Siliniyor...");
    try { await deleteDoc(doc(db, "behaviorPresets", b.dataset.delPr)); await loadAllAdminData(); showToast("Etiket silindi."); }
    catch (err) { showToast(err.message, "err"); } finally { setLoading(false); }
  }));
}
