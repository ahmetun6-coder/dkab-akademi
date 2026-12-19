import {
  adminState, CLASSES, PLATFORM_TITLE, db, doc, setDoc, deleteDoc, serverTimestamp,
  loadAllAdminData, computeClassroomPerformance, openStudentDetailModal,
  escapeHtml, classToSlug, todayIso, setLoading, showToast, downloadCsv, triggerPrintHtml, pctColor
} from "./admin-core.js";

let clsTab = "take"; // "take" | "report" | "presets"
let subMode = "yoklama"; // "yoklama" | "odev" | "davranis"
let activeClass = CLASSES[0] || "5/A";
let activeDate = todayIso();
let activeTopic = "";
let draftRecords = {};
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
        <p class="text-xs sm:text-sm text-slate-500 font-semibold">Yoklama, Ödev ve Davranış sekmeleriyle hızlıca girin; kaydettiğinizde her öğrenci kendi ekranında yalnızca kendi özetini görür.</p>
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
  const posPresets = presets.filter((p) => Number(p.points) > 0).sort((a, b) => a.points - b.points);
  const negPresets = presets.filter((p) => Number(p.points) < 0).sort((a, b) => b.points - a.points);
  const sessionKey = `${classToSlug(activeClass)}_${activeDate}`;
  const classHistory = adminState.classroomSessions.filter((s) => s.classId === activeClass).slice(0, 8);

  const varCnt = Object.values(draftRecords).filter((r) => r.att === "Var").length;
  const yokCnt = Object.values(draftRecords).filter((r) => r.att === "Yok").length;
  const gecCnt = Object.values(draftRecords).filter((r) => r.att === "Geç").length;

  container.innerHTML = `
    <div class="space-y-4">
      <section class="bg-white rounded-3xl p-4 sm:p-5 border border-slate-200 shadow-sm space-y-3">
        <div class="flex flex-wrap items-center gap-3">
          <div class="flex flex-wrap gap-1.5">
            ${CLASSES.map((c) => `<button type="button" data-pick-cls="${escapeHtml(c)}" class="px-3.5 py-2 rounded-xl font-black text-xs border-2 transition ${activeClass === c ? "bg-teal-700 text-white border-teal-700" : "bg-white text-slate-700 border-slate-200 hover:border-teal-400"}">${escapeHtml(c)}</button>`).join("")}
          </div>
          <input id="cls-date-inp" type="date" value="${escapeHtml(activeDate)}" class="px-3 py-2 rounded-xl border-2 border-slate-200 font-bold text-xs sm:text-sm" />
          <input id="cls-topic-inp" type="text" value="${escapeHtml(activeTopic)}" placeholder="Ders / Ödev Konusu..." class="flex-1 min-w-[180px] px-3.5 py-2 rounded-xl border-2 border-slate-200 font-bold text-xs sm:text-sm" />
        </div>

        <!-- HIZLI ALT SEKMELER: YOKLAMA | ÖDEV | DAVRANIŞ & NOT -->
        <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <div class="inline-flex rounded-xl bg-slate-100 p-1 gap-1 text-xs font-extrabold">
            <button type="button" data-sub="yoklama" class="px-3.5 py-1.5 rounded-lg transition ${subMode === "yoklama" ? "bg-teal-700 text-white shadow" : "text-slate-600 hover:bg-slate-200"}">✅ Yoklama (${varCnt}/${yokCnt}/${gecCnt})</button>
            <button type="button" data-sub="odev" class="px-3.5 py-1.5 rounded-lg transition ${subMode === "odev" ? "bg-indigo-700 text-white shadow" : "text-slate-600 hover:bg-slate-200"}">📚 Ödev Kontrolü</button>
            <button type="button" data-sub="davranis" class="px-3.5 py-1.5 rounded-lg transition ${subMode === "davranis" ? "bg-amber-600 text-white shadow" : "text-slate-600 hover:bg-slate-200"}">⭐ Davranış & Haftalık Not</button>
          </div>
          <div class="flex flex-wrap gap-2">
            ${subMode === "odev" ? `<button id="btn-all-hw-done" type="button" class="px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-extrabold text-xs">Tümünü Ödev: Yaptı ✓</button>` : ""}
            <button id="btn-save-session" type="button" class="px-5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-black text-xs sm:text-sm shadow">💾 Kaydet & Öğrencilere Yansıt</button>
          </div>
        </div>
      </section>

      ${roster.length === 0 ? `<div class="bg-white rounded-3xl p-8 text-center border border-slate-200 text-slate-500 font-bold text-sm">${escapeHtml(activeClass)} sınıfında aktif öğrenci yok.</div>` : `
        <div class="space-y-2.5">
          ${roster.map((stu, idx) => {
            const rec = draftRecords[stu.uid] || { att: "Var", hw: "", pts: 0, tags: [], note: "" };
            const ptsCls = rec.pts > 0 ? "bg-emerald-100 text-emerald-800 border-emerald-300" : rec.pts < 0 ? "bg-rose-100 text-rose-800 border-rose-300" : "bg-slate-100 text-slate-600 border-slate-200";
            return `
              <div class="bg-white rounded-2xl p-3.5 border border-slate-200 shadow-xs space-y-2.5">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="flex items-center gap-2 min-w-0">
                    <span class="w-7 h-7 rounded-lg bg-slate-100 text-slate-600 font-black text-xs flex items-center justify-center shrink-0">${idx + 1}</span>
                    <button type="button" data-open-stu="${escapeHtml(stu.uid)}" class="font-black text-slate-900 text-sm sm:text-base hover:text-teal-700 truncate">${escapeHtml(stu.fullName)}</button>
                  </div>

                  ${subMode === "yoklama" ? `
                    <div class="inline-flex rounded-xl bg-slate-100 p-0.5 text-xs font-extrabold">
                      ${["Var", "Yok", "Geç"].map((st) => {
                        const on = rec.att === st;
                        const c = !on ? "text-slate-600" : (st === "Var" ? "bg-emerald-600 text-white" : st === "Yok" ? "bg-rose-600 text-white" : "bg-amber-500 text-white");
                        return `<button type="button" data-att="${escapeHtml(stu.uid)}" data-val="${st}" class="px-3.5 py-1.5 rounded-lg transition ${c}">${st}</button>`;
                      }).join("")}
                    </div>` : ""}

                  ${subMode === "odev" ? `
                    <div class="inline-flex rounded-xl bg-slate-100 p-0.5 text-xs font-extrabold">
                      ${[["Yaptı", "Yaptı ✓", "bg-teal-700 text-white"], ["Eksik", "Eksik ~", "bg-amber-500 text-white"], ["Yapmadı", "Yapmadı ✕", "bg-rose-600 text-white"]].map(([val, lbl, onCls]) => {
                        const on = rec.hw === val;
                        return `<button type="button" data-hw="${escapeHtml(stu.uid)}" data-val="${val}" class="px-3 py-1.5 rounded-lg transition ${on ? onCls : "text-slate-600"}">${lbl}</button>`;
                      }).join("")}
                    </div>` : ""}

                  ${subMode === "davranis" ? `
                    <div class="flex items-center gap-2">
                      <span class="px-2.5 py-1 rounded-xl border font-black text-xs ${ptsCls}">Net: ${rec.pts > 0 ? "+" : ""}${rec.pts}</span>
                      ${rec.pts !== 0 || rec.tags.length ? `<button type="button" data-reset-beh="${escapeHtml(stu.uid)}" class="px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-100 text-slate-600 hover:bg-slate-200">Sıfırla</button>` : ""}
                    </div>` : ""}
                </div>

                ${subMode === "davranis" ? `
                  <div class="space-y-2 pt-1.5 border-t border-slate-100">
                    <div class="flex flex-wrap gap-1.5">
                      ${posPresets.map((pr) => `<button type="button" data-beh="${escapeHtml(stu.uid)}" data-pts="${pr.points}" data-lbl="${escapeHtml(pr.label)}" class="px-2 py-1 rounded-lg text-[11px] font-extrabold border bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100">+${pr.points} ${escapeHtml(pr.label)}</button>`).join("")}
                    </div>
                    <div class="flex flex-wrap gap-1.5">
                      ${negPresets.map((pr) => `<button type="button" data-beh="${escapeHtml(stu.uid)}" data-pts="${pr.points}" data-lbl="${escapeHtml(pr.label)}" class="px-2 py-1 rounded-lg text-[11px] font-extrabold border bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100">${pr.points} ${escapeHtml(pr.label)}</button>`).join("")}
                    </div>
                    <input type="text" data-note="${escapeHtml(stu.uid)}" value="${escapeHtml(rec.note)}" placeholder="Haftalık öğretmen yorumu (öğrenci/veli ekranında görünür)..."
                      class="w-full px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold focus:border-teal-600 focus:outline-none" />
                    ${rec.tags.length ? `<div class="text-[11px] font-bold text-slate-500">Eklenenler: ${rec.tags.map((t) => escapeHtml(t)).join(" • ")}</div>` : ""}
                  </div>` : ""}
              </div>`;
          }).join("")}
        </div>
        <div class="flex justify-end pt-2">
          <button id="btn-save-session-bottom" type="button" class="px-6 py-3 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white font-black text-sm shadow-lg">💾 ${escapeHtml(activeClass)} – ${escapeHtml(activeDate)} Oturumunu Kaydet</button>
        </div>`}

      ${classHistory.length ? `
      <section class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-2.5">
        <h3 class="font-black text-slate-900 text-sm">${escapeHtml(activeClass)} Geçmiş Oturumlar</h3>
        <div class="flex flex-wrap gap-2">
          ${classHistory.map((s) => `<button type="button" data-load-sess="${escapeHtml(s.date)}" class="px-3 py-2 rounded-xl border text-xs font-bold ${s.date === activeDate ? "bg-teal-50 border-teal-400 text-teal-900" : "bg-slate-50 border-slate-200 text-slate-700"}">📅 ${escapeHtml(s.date)} ${s.topic ? `• ${escapeHtml(s.topic)}` : ""}</button>`).join("")}
        </div>
      </section>` : ""}
    </div>
  `;

  container.querySelectorAll("[data-pick-cls]").forEach((b) => b.addEventListener("click", () => { activeClass = b.dataset.pickCls; ensureDraftLoaded(true); renderTakeTab(container, root); }));
  container.querySelectorAll("[data-sub]").forEach((b) => b.addEventListener("click", () => { subMode = b.dataset.sub; renderTakeTab(container, root); }));
  container.querySelector("#cls-date-inp").addEventListener("change", (e) => { activeDate = e.target.value || todayIso(); ensureDraftLoaded(true); renderTakeTab(container, root); });
  container.querySelector("#cls-topic-inp").addEventListener("input", (e) => { activeTopic = e.target.value; });
  container.querySelectorAll("[data-att]").forEach((b) => b.addEventListener("click", () => { draftRecords[b.dataset.att].att = b.dataset.val; renderTakeTab(container, root); }));
  container.querySelectorAll("[data-hw]").forEach((b) => b.addEventListener("click", () => { const cur = draftRecords[b.dataset.hw].hw; draftRecords[b.dataset.hw].hw = cur === b.dataset.val ? "" : b.dataset.val; renderTakeTab(container, root); }));
  container.querySelectorAll("[data-beh]").forEach((b) => b.addEventListener("click", () => { const rec = draftRecords[b.dataset.beh]; const pts = Number(b.dataset.pts); rec.pts += pts; rec.tags.push(`${pts > 0 ? "+" : ""}${pts} ${b.dataset.lbl}`); renderTakeTab(container, root); }));
  container.querySelectorAll("[data-reset-beh]").forEach((b) => b.addEventListener("click", () => { draftRecords[b.dataset.resetBeh].pts = 0; draftRecords[b.dataset.resetBeh].tags = []; renderTakeTab(container, root); }));
  container.querySelectorAll("[data-note]").forEach((inp) => inp.addEventListener("input", () => { draftRecords[inp.dataset.note].note = inp.value; }));
  container.querySelectorAll("[data-open-stu]").forEach((b) => b.addEventListener("click", () => openStudentDetailModal(b.dataset.openStu)));
  container.querySelectorAll("[data-load-sess]").forEach((b) => b.addEventListener("click", () => { activeDate = b.dataset.loadSess; ensureDraftLoaded(true); renderTakeTab(container, root); }));
  container.querySelector("#btn-all-hw-done")?.addEventListener("click", () => { Object.values(draftRecords).forEach((r) => { if (r.att !== "Yok") r.hw = "Yaptı"; }); renderTakeTab(container, root); });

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

      // Her öğrencinin kendi gizli özetini studentSummaries/{uid} koleksiyonuna yaz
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
    triggerPrintHtml(`<h1>Sınıf İçi Takip Raporu</h1><table class="w-full text-xs border-collapse border"><thead><tr><th class="border p-1">Sınıf</th><th class="border p-1">Öğrenci</th><th class="border p-1">Var/Yok/Geç</th><th class="border p-1">Ödev %</th><th class="border p-1">Davranış Net</th></tr></thead><tbody>${rows.map((r) => `<tr><td class="border p-1">${escapeHtml(r.student.classId)}</td><td class="border p-1">${escapeHtml(r.student.fullName)}</td><td class="border p-1 text-center">${r.varCount}/${r.yokCount}/${r.gecCount}</td><td class="border p-1 text-center">${r.hwPercent !== null ? `%${r.hwPercent}` : "-"}</td><td class="border p-1 text-center">${r.netPts}</td></tr>`).join("")}</tbody></table>`);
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
