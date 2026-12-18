import {
  adminState, CLASSES, PLATFORM_TITLE, db, doc, setDoc, deleteDoc, serverTimestamp,
  loadAllAdminData, computeClassroomPerformance, openStudentDetailModal,
  escapeHtml, classToSlug, todayIso, setLoading, showToast, downloadCsv, triggerPrintHtml, pctColor
} from "./admin-core.js";

let clsTab = "take"; // "take" | "report" | "presets"
let activeClass = CLASSES[0] || "5/A";
let activeDate = todayIso();
let activeTopic = "";
let draftRecords = {}; // { [uid]: { att, hw, pts, tags: [], note } }
let reportClassFilter = "ALL";
let loadedSessionKey = "";

function ensureDraftLoaded(force = false) {
  const key = `${classToSlug(activeClass)}_${activeDate}`;
  if (!force && loadedSessionKey === key) return;
  loadedSessionKey = key;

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
        <p class="text-xs sm:text-sm text-slate-500 font-semibold">Derste telefondan tek dokunuşla yoklama, ödev kontrolü ve davranış puanı girin; sınavlardan ayrı performans raporu alın.</p>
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

function renderTakeTab(container, root) {
  const roster = adminState.students.filter((s) => s.classId === activeClass && s.active !== false);
  const presets = adminState.behaviorPresets;
  const sessionKey = `${classToSlug(activeClass)}_${activeDate}`;
  const isSavedBefore = adminState.classroomSessions.some((s) => s.id === sessionKey);
  const classHistory = adminState.classroomSessions.filter((s) => s.classId === activeClass).slice(0, 8);

  const varCnt = Object.values(draftRecords).filter((r) => r.att === "Var").length;
  const yokCnt = Object.values(draftRecords).filter((r) => r.att === "Yok").length;
  const gecCnt = Object.values(draftRecords).filter((r) => r.att === "Geç").length;

  container.innerHTML = `
    <div class="space-y-4">
      <!-- TOP CONTROLS -->
      <section class="bg-white rounded-3xl p-4 sm:p-5 border border-slate-200 shadow-sm space-y-3">
        <div class="flex flex-wrap items-center gap-3">
          <div class="flex flex-wrap gap-1.5">
            ${CLASSES.map((c) => `<button type="button" data-pick-cls="${escapeHtml(c)}" class="px-3.5 py-2 rounded-xl font-black text-xs border-2 transition ${activeClass === c ? "bg-teal-700 text-white border-teal-700" : "bg-white text-slate-700 border-slate-200 hover:border-teal-400"}">${escapeHtml(c)}</button>`).join("")}
          </div>
          <input id="cls-date-inp" type="date" value="${escapeHtml(activeDate)}" class="px-3 py-2 rounded-xl border-2 border-slate-200 font-bold text-xs sm:text-sm" />
          <input id="cls-topic-inp" type="text" value="${escapeHtml(activeTopic)}" placeholder="Ödev / Ders Konusu (Örn: Etkinlik-7 Tablo)" class="flex-1 min-w-[200px] px-3.5 py-2 rounded-xl border-2 border-slate-200 font-bold text-xs sm:text-sm" />
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
          <div class="flex flex-wrap items-center gap-2 font-extrabold">
            <span class="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800">Var: ${varCnt}</span>
            <span class="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700">Yok: ${yokCnt}</span>
            <span class="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800">Geç: ${gecCnt}</span>
            ${isSavedBefore ? `<span class="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800">✓ Kayıtlı Oturum (Düzenleniyor)</span>` : `<span class="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600">Yeni Oturum</span>`}
          </div>
          <div class="flex flex-wrap gap-2">
            <button id="btn-all-hw-done" type="button" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-extrabold text-xs">Tümünü Ödev: Yaptı ✓</button>
            <button id="btn-save-session" type="button" class="px-5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-black text-xs sm:text-sm shadow">💾 Oturumu Buluta Kaydet</button>
          </div>
        </div>
      </section>

      <!-- STUDENT QUICK CARDS -->
      ${roster.length === 0 ? `
        <div class="bg-white rounded-3xl p-8 text-center border border-slate-200 text-slate-500 font-bold text-sm">
          ${escapeHtml(activeClass)} sınıfında aktif öğrenci bulunmuyor. Önce <strong>3. Öğrenciler & Kodlar</strong> ekranından sınıf listesini ekleyin.
        </div>
      ` : `
        <div class="space-y-2.5">
          ${roster.map((stu, idx) => {
            const rec = draftRecords[stu.uid] || { att: "Var", hw: "", pts: 0, tags: [], note: "" };
            const ptsCls = rec.pts > 0 ? "bg-emerald-100 text-emerald-800 border-emerald-300" : rec.pts < 0 ? "bg-rose-100 text-rose-800 border-rose-300" : "bg-slate-100 text-slate-600 border-slate-200";
            return `
              <div class="bg-white rounded-2xl p-3.5 sm:p-4 border border-slate-200 shadow-xs space-y-2.5">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="flex items-center gap-2 min-w-0">
                    <span class="w-7 h-7 rounded-lg bg-slate-100 text-slate-600 font-black text-xs flex items-center justify-center shrink-0">${idx + 1}</span>
                    <button type="button" data-open-stu="${escapeHtml(stu.uid)}" class="font-black text-slate-900 text-sm sm:text-base hover:text-teal-700 truncate">${escapeHtml(stu.fullName)}</button>
                    ${stu.schoolNo ? `<span class="text-[11px] font-bold text-slate-400">(${escapeHtml(stu.schoolNo)})</span>` : ""}
                  </div>

                  <!-- Attendance & Homework One-Tap Pills -->
                  <div class="flex flex-wrap items-center gap-2">
                    <div class="inline-flex rounded-xl bg-slate-100 p-0.5 text-xs font-extrabold">
                      ${["Var", "Yok", "Geç"].map((st) => {
                        const on = rec.att === st;
                        const c = !on ? "text-slate-600" : (st === "Var" ? "bg-emerald-600 text-white" : st === "Yok" ? "bg-rose-600 text-white" : "bg-amber-500 text-white");
                        return `<button type="button" data-att="${escapeHtml(stu.uid)}" data-val="${st}" class="px-2.5 py-1.5 rounded-lg transition ${c}">${st}</button>`;
                      }).join("")}
                    </div>

                    <div class="inline-flex rounded-xl bg-slate-100 p-0.5 text-xs font-extrabold">
                      ${[["Yaptı", "Ödev ✓", "bg-teal-700 text-white"], ["Eksik", "Eksik ~", "bg-amber-500 text-white"], ["Yapmadı", "Yok ✕", "bg-rose-600 text-white"]].map(([val, lbl, onCls]) => {
                        const on = rec.hw === val;
                        return `<button type="button" data-hw="${escapeHtml(stu.uid)}" data-val="${val}" class="px-2.5 py-1.5 rounded-lg transition ${on ? onCls : "text-slate-600"}">${lbl}</button>`;
                      }).join("")}
                    </div>

                    <span class="px-2.5 py-1.5 rounded-xl border font-black text-xs ${ptsCls}">Davranış: ${rec.pts > 0 ? "+" : ""}${rec.pts}</span>
                  </div>
                </div>

                <!-- Quick Behavior Tags + 1-line Note -->
                <div class="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
                  ${presets.map((pr) => {
                    const isPos = Number(pr.points) >= 0;
                    return `<button type="button" data-beh="${escapeHtml(stu.uid)}" data-pts="${pr.points}" data-lbl="${escapeHtml(pr.label)}"
                      class="px-2 py-1 rounded-lg text-[11px] font-extrabold border transition ${isPos ? "bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100" : "bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100"}">
                      ${isPos ? "+" : ""}${pr.points} ${escapeHtml(pr.label)}
                    </button>`;
                  }).join("")}
                  ${rec.pts !== 0 || rec.tags.length ? `<button type="button" data-reset-beh="${escapeHtml(stu.uid)}" class="px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-100 text-slate-600 hover:bg-slate-200">Sıfırla</button>` : ""}
                  <input type="text" data-note="${escapeHtml(stu.uid)}" value="${escapeHtml(rec.note)}" placeholder="Kısa not..."
                    class="ml-auto px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-semibold w-full sm:w-48" />
                </div>
                ${rec.tags.length ? `<div class="text-[11px] font-bold text-slate-500">Eklenenler: ${rec.tags.map((t) => escapeHtml(t)).join(" • ")}</div>` : ""}
              </div>`;
          }).join("")}
        </div>

        <div class="flex justify-end pt-2">
          <button id="btn-save-session-bottom" type="button" class="px-6 py-3 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white font-black text-sm shadow-lg">💾 ${escapeHtml(activeClass)} – ${escapeHtml(activeDate)} Oturumunu Kaydet</button>
        </div>`}

      <!-- RECENT SESSIONS FOR THIS CLASS -->
      ${classHistory.length ? `
      <section class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-2.5">
        <h3 class="font-black text-slate-900 text-sm">${escapeHtml(activeClass)} Geçmiş Ders Oturumları (Düzenlemek için seçin)</h3>
        <div class="flex flex-wrap gap-2">
          ${classHistory.map((s) => `
            <button type="button" data-load-sess="${escapeHtml(s.date)}" class="px-3 py-2 rounded-xl border text-xs font-bold ${s.date === activeDate ? "bg-teal-50 border-teal-400 text-teal-900" : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"}">
              📅 ${escapeHtml(s.date)} ${s.topic ? `• ${escapeHtml(s.topic)}` : ""}
            </button>`).join("")}
        </div>
      </section>` : ""}
    </div>
  `;

  // Wire class & date controls
  container.querySelectorAll("[data-pick-cls]").forEach((b) => {
    b.addEventListener("click", () => { activeClass = b.dataset.pickCls; ensureDraftLoaded(true); renderTakeTab(container, root); });
  });
  container.querySelector("#cls-date-inp").addEventListener("change", (e) => {
    activeDate = e.target.value || todayIso(); ensureDraftLoaded(true); renderTakeTab(container, root);
  });
  container.querySelector("#cls-topic-inp").addEventListener("input", (e) => { activeTopic = e.target.value; });

  // Attendance & HW & Behavior toggles
  container.querySelectorAll("[data-att]").forEach((b) => {
    b.addEventListener("click", () => { draftRecords[b.dataset.att].att = b.dataset.val; renderTakeTab(container, root); });
  });
  container.querySelectorAll("[data-hw]").forEach((b) => {
    b.addEventListener("click", () => {
      const cur = draftRecords[b.dataset.hw].hw;
      draftRecords[b.dataset.hw].hw = cur === b.dataset.val ? "" : b.dataset.val;
      renderTakeTab(container, root);
    });
  });
  container.querySelectorAll("[data-beh]").forEach((b) => {
    b.addEventListener("click", () => {
      const rec = draftRecords[b.dataset.beh];
      const pts = Number(b.dataset.pts);
      rec.pts += pts;
      rec.tags.push(`${pts > 0 ? "+" : ""}${pts} ${b.dataset.lbl}`);
      renderTakeTab(container, root);
    });
  });
  container.querySelectorAll("[data-reset-beh]").forEach((b) => {
    b.addEventListener("click", () => {
      draftRecords[b.dataset.resetBeh].pts = 0;
      draftRecords[b.dataset.resetBeh].tags = [];
      renderTakeTab(container, root);
    });
  });
  container.querySelectorAll("[data-note]").forEach((inp) => {
    inp.addEventListener("input", () => { draftRecords[inp.dataset.note].note = inp.value; });
  });
  container.querySelectorAll("[data-open-stu]").forEach((b) => {
    b.addEventListener("click", () => openStudentDetailModal(b.dataset.openStu));
  });
  container.querySelectorAll("[data-load-sess]").forEach((b) => {
    b.addEventListener("click", () => { activeDate = b.dataset.loadSess; ensureDraftLoaded(true); renderTakeTab(container, root); });
  });

  container.querySelector("#btn-all-hw-done").addEventListener("click", () => {
    Object.values(draftRecords).forEach((r) => { if (r.att !== "Yok") r.hw = "Yaptı"; });
    renderTakeTab(container, root);
  });

  async function saveSession() {
    if (!roster.length) { showToast("Kaydedilecek öğrenci yok.", "warn"); return; }
    setLoading(true, "Sınıf içi oturum kaydediliyor...");
    try {
      await setDoc(doc(db, "classroomSessions", sessionKey), {
        classId: activeClass,
        date: activeDate,
        topic: activeTopic.trim(),
        records: draftRecords,
        updatedAt: serverTimestamp()
      });
      await loadAllAdminData();
      loadedSessionKey = "";
      ensureDraftLoaded(true);
      showToast(`${activeClass} (${activeDate}) yoklama, ödev ve davranış kaydı buluta kaydedildi.`);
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
          <button id="btn-cls-rep-csv" type="button" class="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold text-xs">📥 Excel / CSV İndir</button>
          <button id="btn-cls-rep-pdf" type="button" class="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-extrabold text-xs">🖨️ A4 PDF Yazdır</button>
        </div>
      </div>

      <p class="text-xs text-slate-500 font-semibold">Bu rapor sınav sonuçlarından tamamen bağımsızdır; yoklama, ödev tamamlama ve sınıf içi davranış puanlarını özetler (ders içi katılım/sözlü notu desteği).</p>

      ${rows.length === 0 ? `<div class="p-8 text-center text-slate-500 font-bold text-sm">Kayıtlı öğrenci bulunamadı.</div>` : `
        <div class="overflow-x-auto">
          <table class="w-full text-xs sm:text-sm">
            <thead>
              <tr class="border-b-2 text-left text-slate-500">
                <th class="py-2.5">Sınıf</th><th class="py-2.5">Öğrenci</th><th class="py-2.5 text-center">Var / Yok / Geç</th><th class="py-2.5 text-center">Ödev (✓ / ~ / ✕)</th><th class="py-2.5 text-center">Ödev %</th><th class="py-2.5 text-center">Davranış (+ / - / Net)</th><th class="py-2.5 text-center">Öneri Puan</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${rows.map((r) => `
                <tr class="hover:bg-slate-50">
                  <td class="py-2.5 font-black text-teal-800">${escapeHtml(r.student.classId)}</td>
                  <td class="py-2.5 font-extrabold"><button type="button" data-open-stu="${escapeHtml(r.student.uid)}" class="hover:text-teal-700 hover:underline">${escapeHtml(r.student.fullName)}</button></td>
                  <td class="py-2.5 text-center font-bold"><span class="text-emerald-700">${r.varCount}</span> / <span class="text-rose-700">${r.yokCount}</span> / <span class="text-amber-700">${r.gecCount}</span></td>
                  <td class="py-2.5 text-center font-bold">${r.hwDone} / ${r.hwPartial} / ${r.hwMissing}</td>
                  <td class="py-2.5 text-center font-black">${r.hwPercent !== null ? `%${r.hwPercent}` : "-"}</td>
                  <td class="py-2.5 text-center font-bold"><span class="text-emerald-700">+${r.posPts}</span> / <span class="text-rose-700">${r.negPts}</span> / <strong>${r.netPts >= 0 ? "+" : ""}${r.netPts}</strong></td>
                  <td class="py-2.5 text-center">${r.suggestedScore !== null ? `<span class="px-2.5 py-0.5 rounded border font-black ${pctColor(r.suggestedScore)}">${r.suggestedScore}</span>` : "-"}</td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>`}
    </section>
  `;

  container.querySelectorAll("[data-rep-cls]").forEach((b) => b.addEventListener("click", () => { reportClassFilter = b.dataset.repCls; renderReportTab(container, root); }));
  container.querySelectorAll("[data-open-stu]").forEach((b) => b.addEventListener("click", () => openStudentDetailModal(b.dataset.openStu)));

  container.querySelector("#btn-cls-rep-csv").addEventListener("click", () => {
    downloadCsv(
      `dkab-sinif-ici-performans-${reportClassFilter === "ALL" ? "tum" : classToSlug(reportClassFilter)}`,
      ["Sınıf", "Okul No", "Ad Soyad", "Oturum", "Var", "Yok", "Geç", "Ödev Yaptı", "Ödev Eksik", "Ödev Yapmadı", "Ödev %", "Davranış +", "Davranış -", "Davranış Net", "Önerilen Sınıf İçi Puan", "Notlar"],
      rows.map((r) => [r.student.classId, r.student.schoolNo || "", r.student.fullName, r.sessionCount, r.varCount, r.yokCount, r.gecCount, r.hwDone, r.hwPartial, r.hwMissing, r.hwPercent ?? "", r.posPts, r.negPts, r.netPts, r.suggestedScore ?? "", r.notes.join(" | ")])
    );
  });

  container.querySelector("#btn-cls-rep-pdf").addEventListener("click", () => {
    const html = `
      <div class="space-y-4">
        <div class="border-b-2 border-teal-700 pb-2">
          <div class="text-xs font-extrabold text-teal-700 uppercase">${escapeHtml(PLATFORM_TITLE)}</div>
          <h1 class="text-xl font-black">Sınıf İçi Takip (Yoklama, Ödev ve Davranış) Performans Raporu</h1>
          <div class="text-xs text-slate-500">Kapsam: ${reportClassFilter === "ALL" ? "Tüm Sınıflar" : escapeHtml(reportClassFilter)} • Tarih: ${new Date().toLocaleDateString("tr-TR")}</div>
        </div>
        <table class="w-full text-xs border-collapse border border-slate-300">
          <thead><tr class="bg-slate-100"><th class="border p-1.5 text-left">Sınıf</th><th class="border p-1.5 text-left">Ad Soyad</th><th class="border p-1.5">Var/Yok/Geç</th><th class="border p-1.5">Ödev (✓/~/✕)</th><th class="border p-1.5">Ödev %</th><th class="border p-1.5">Davranış Net</th><th class="border p-1.5">Öneri Puan</th></tr></thead>
          <tbody>
            ${rows.map((r) => `<tr><td class="border p-1.5 font-bold">${escapeHtml(r.student.classId)}</td><td class="border p-1.5">${escapeHtml(r.student.fullName)}</td><td class="border p-1.5 text-center">${r.varCount}/${r.yokCount}/${r.gecCount}</td><td class="border p-1.5 text-center">${r.hwDone}/${r.hwPartial}/${r.hwMissing}</td><td class="border p-1.5 text-center">${r.hwPercent !== null ? `%${r.hwPercent}` : "-"}</td><td class="border p-1.5 text-center">${r.netPts >= 0 ? "+" : ""}${r.netPts}</td><td class="border p-1.5 text-center font-black">${r.suggestedScore ?? "-"}</td></tr>`).join("")}
          </tbody>
        </table>
      </div>`;
    triggerPrintHtml(html);
  });
}

function renderPresetsTab(container, root) {
  const presets = adminState.behaviorPresets;
  container.innerHTML = `
    <section class="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
      <div>
        <h3 class="font-black text-slate-900">Özelleştirilebilir Davranış Etiketleri</h3>
        <p class="text-xs text-slate-500 font-semibold">Günlük takip ekranında tek dokunuşla kullanacağınız artı/eksi puan etiketlerini ekleyin veya silin.</p>
      </div>
      <form id="preset-form" class="flex flex-wrap gap-2">
        <input id="pr-label" type="text" required placeholder="Örn: Namaz duası okudu" class="flex-1 min-w-[200px] px-3.5 py-2 rounded-xl border-2 border-slate-200 text-sm font-bold" />
        <input id="pr-points" type="number" required value="2" min="-10" max="10" class="w-24 px-3 py-2 rounded-xl border-2 border-slate-200 text-sm font-black text-center" />
        <button type="submit" class="px-5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold text-sm">Ekle</button>
      </form>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        ${presets.map((p) => `
          <div class="p-3 rounded-xl border flex items-center justify-between gap-2 text-xs font-bold ${p.points >= 0 ? "bg-emerald-50 border-emerald-200 text-emerald-900" : "bg-rose-50 border-rose-200 text-rose-900"}">
            <span>${p.points >= 0 ? "+" : ""}${p.points} • ${escapeHtml(p.label)}</span>
            <button type="button" data-del-pr="${escapeHtml(p.id)}" class="px-2 py-1 rounded bg-white/80 text-slate-700 hover:text-rose-700">Sil</button>
          </div>`).join("")}
      </div>
    </section>
  `;

  container.querySelector("#preset-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const label = container.querySelector("#pr-label").value.trim();
    const points = Number(container.querySelector("#pr-points").value);
    if (!label || !points) return;
    setLoading(true, "Etiket kaydediliyor...");
    try {
      // Save defaults too if collection was empty so user doesn't lose defaults
      for (const cur of presets) {
        await setDoc(doc(db, "behaviorPresets", cur.id), { label: cur.label, points: cur.points }, { merge: true });
      }
      const id = "pr_" + Date.now();
      await setDoc(doc(db, "behaviorPresets", id), { label, points });
      await loadAllAdminData();
      showToast("Davranış etiketi eklendi.");
    } catch (err) { showToast(err.message, "err"); } finally { setLoading(false); }
  });

  container.querySelectorAll("[data-del-pr]").forEach((b) => {
    b.addEventListener("click", async () => {
      setLoading(true, "Etiket siliniyor...");
      try {
        await deleteDoc(doc(db, "behaviorPresets", b.dataset.delPr));
        await loadAllAdminData();
        showToast("Etiket silindi.");
      } catch (err) { showToast(err.message, "err"); } finally { setLoading(false); }
    });
  });
}
