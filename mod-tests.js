import {
  adminState, CLASSES, BLOOM_ORDER, db, doc, setDoc, updateDoc, serverTimestamp,
  loadAllAdminData, openModal, escapeHtml, classToSlug, setLoading, showToast, getGradeFromClass, getGradesFromClasses
} from "./admin-core.js";

let stagedPack = null;

function validateTestPack(pack) {
  if (!pack || typeof pack !== "object") throw new Error("Geçerli bir JSON nesnesi değil.");
  if (!pack.test || !pack.test.id || !pack.test.title) throw new Error("test.id ve test.title alanları zorunludur.");
  if (!Array.isArray(pack.questions) || pack.questions.length === 0) throw new Error("questions dizisi boş.");
  if (!pack.answerKeys || typeof pack.answerKeys !== "object") throw new Error("answerKeys nesnesi eksik.");
  for (const q of pack.questions) {
    const k = pack.answerKeys[String(q.number)];
    if (!k || !["A", "B", "C", "D"].includes(k.correctOption)) {
      throw new Error(`Soru ${q.number} için geçerli doğru cevap (A/B/C/D) eksik.`);
    }
  }
  return true;
}

export function renderTestsModule(root) {
  root.innerHTML = `
    <div>
      <h2 class="text-2xl font-black text-slate-900">Test Yönetimi (Haftalık Otomatik Yayınlama)</h2>
      <p class="text-xs sm:text-sm text-slate-500 font-semibold">Her hafta hazırlanan 20 soruluk JSON paketini buradan yükleyin; sorular ve cevap anahtarı Firestore’da ayrı güvenli koleksiyonlara otomatik kaydedilir.</p>
    </div>

    <!-- UPLOAD / PASTE JSON PACK -->
    <section class="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
      <h3 class="font-black text-slate-900 text-base">📤 Yeni Haftalık Test Paketi Yükle (JSON)</h3>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div class="p-4 rounded-2xl bg-teal-50 border-2 border-dashed border-teal-300 space-y-2">
          <div class="text-xs font-black text-teal-900">1. Yöntem: JSON Dosyası Seç</div>
          <input id="test-json-file" type="file" accept=".json" class="block w-full text-xs text-slate-700 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-teal-700 file:text-white hover:file:bg-teal-800 cursor-pointer" />
          <p class="text-[11px] text-teal-800">Örnek: <code>test1-dkab-522-namaz-rekatlari-cemaat.json</code></p>
        </div>

        <div class="space-y-2">
          <div class="text-xs font-black text-slate-700">2. Yöntem: JSON Metnini Yapıştır</div>
          <textarea id="test-json-text" rows="3" placeholder='{"schemaVersion":"1.0", "test": {...}, "questions": [...], "answerKeys": {...}}'
            class="w-full p-3 rounded-xl border-2 border-slate-200 text-xs font-mono"></textarea>
          <button id="btn-parse-json-text" type="button" class="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-extrabold text-xs">Metni Doğrula ve Önizle</button>
        </div>
      </div>

      <!-- STAGED PREVIEW -->
      <div id="test-preview-box" class="hidden p-4 sm:p-5 rounded-2xl bg-slate-50 border-2 border-teal-300 space-y-4">
        <div id="test-preview-summary"></div>
        <div class="space-y-2">
          <div class="text-xs font-black text-slate-700">Bu test hangi sınıflara açılsın?</div>
          <div class="flex flex-wrap gap-1.5">
            ${getGradesFromClasses().map((g) => `
              <button type="button" data-quick-grade="${escapeHtml(g)}" class="px-2.5 py-1 rounded-lg bg-teal-100 hover:bg-teal-200 text-teal-900 font-black text-[11px]">🎯 Sadece ${escapeHtml(g)}. Sınıflar</button>
            `).join("")}
            <button type="button" data-quick-grade="ALL" class="px-2.5 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold text-[11px]">Tümünü Seç</button>
            <button type="button" data-quick-grade="NONE" class="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px]">Temizle</button>
          </div>
          <div id="test-assign-classes" class="flex flex-wrap gap-2">
            ${CLASSES.map((c) => `
              <label class="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border-2 border-slate-200 cursor-pointer font-extrabold text-xs">
                <input type="checkbox" class="pub-cls-chk accent-teal-700" value="${escapeHtml(c)}" checked />
                <span>${escapeHtml(c)}</span>
              </label>`).join("")}
          </div>
        </div>
        <div class="flex flex-wrap gap-2">
          <button id="btn-publish-test" type="button" class="px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm shadow">🚀 Firestore’a Yayınla (Öğrencilere Aç)</button>
          <button id="btn-cancel-stage" type="button" class="px-4 py-3 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold text-sm">İptal</button>
        </div>
      </div>
    </section>

    <!-- EXISTING TESTS LIST -->
    <section class="space-y-3">
      <h3 class="font-black text-slate-900 text-lg">Yayınlanan Testler (${adminState.tests.length})</h3>
      ${adminState.tests.length === 0 ? `
        <div class="bg-white rounded-3xl p-8 text-center border border-slate-200 text-slate-500 font-bold text-sm">
          Henüz yayınlanmış test yok. Yukarıdan <code>test1-dkab-522-namaz-rekatlari-cemaat.json</code> dosyasını yükleyerek ilk testi yayınlayabilirsiniz.
        </div>
      ` : `
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          ${adminState.tests.map((t) => {
            const attCount = adminState.evaluatedAttempts.filter((e) => e.testId === t.id).length;
            const assigned = t.assignedClasses || [];
            return `
              <div class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-3 flex flex-col justify-between">
                <div class="space-y-2">
                  <div class="flex items-center justify-between gap-2">
                    <span class="px-2.5 py-1 rounded-full bg-teal-50 text-teal-800 text-xs font-black">${escapeHtml(t.unit || "DKAB")} • Hafta ${t.weekNumber || "-"}</span>
                    <span class="px-2.5 py-1 rounded-full text-xs font-black ${t.active ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600"}">${t.active ? "● Yayında" : "○ Pasif"}</span>
                  </div>
                  <h4 class="font-black text-slate-900 text-base">${escapeHtml(t.title)}</h4>
                  <p class="text-xs text-slate-500 font-semibold">${escapeHtml(t.subtitle || "")}</p>
                  <div class="flex flex-wrap gap-1.5 pt-1 text-xs">
                    <span class="px-2.5 py-1 rounded-lg bg-slate-100 font-bold">📋 ${t.questionCount || 20} Soru</span>
                    <span class="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 font-bold">✅ ${attCount} Çözüm</span>
                  </div>
                  <div class="pt-1">
                    <div class="text-[11px] font-bold text-slate-500 mb-1">Atanmış Sınıflar (Değiştirmek için tıklayın):</div>
                    <div class="flex flex-wrap gap-1.5">
                      ${CLASSES.map((c) => {
                        const on = assigned.includes(c);
                        return `<button type="button" data-toggle-cls-test="${escapeHtml(t.id)}" data-cls="${escapeHtml(c)}" class="px-2.5 py-1 rounded-lg text-xs font-extrabold border transition ${on ? "bg-teal-700 text-white border-teal-700" : "bg-white text-slate-500 border-slate-200 hover:border-teal-400"}">${escapeHtml(c)}</button>`;
                      }).join("")}
                    </div>
                  </div>
                </div>

                <div class="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                  <button type="button" data-preview-test="${escapeHtml(t.id)}" class="flex-1 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-extrabold text-xs">Soruları & Anahtarı Gör</button>
                  <button type="button" data-toggle-active="${escapeHtml(t.id)}" class="flex-1 py-2 rounded-xl font-extrabold text-xs ${t.active ? "bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100" : "bg-emerald-600 text-white hover:bg-emerald-700"}">${t.active ? "Yayından Kaldır" : "Yayına Al"}</button>
                </div>
              </div>`;
          }).join("")}
        </div>`}
    </section>
  `;

  function showStagedPreview(pack) {
    validateTestPack(pack);
    stagedPack = pack;
    const bloomCounts = {};
    const pcCounts = {};
    pack.questions.forEach((q) => {
      bloomCounts[q.bloomLevel] = (bloomCounts[q.bloomLevel] || 0) + 1;
      pcCounts[q.processComponentCode] = (pcCounts[q.processComponentCode] || 0) + 1;
    });

    root.querySelector("#test-preview-summary").innerHTML = `
      <div class="space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="font-black text-teal-900 text-base">✓ Doğrulandı: ${escapeHtml(pack.test.title)}</div>
          <span class="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-black">${pack.questions.length} Soru + ${Object.keys(pack.answerKeys).length} Cevap Anahtarı</span>
        </div>
        <div class="text-xs font-semibold text-slate-600">${escapeHtml(pack.test.unit || "")} • ID: <code>${escapeHtml(pack.test.id)}</code></div>
        <div class="flex flex-wrap gap-1.5 text-[11px] font-bold">
          ${BLOOM_ORDER.filter((b) => bloomCounts[b]).map((b) => `<span class="px-2 py-0.5 rounded bg-indigo-100 text-indigo-900">${escapeHtml(b)}: ${bloomCounts[b]}</span>`).join("")}
          ${Object.entries(pcCounts).map(([k, v]) => `<span class="px-2 py-0.5 rounded bg-teal-100 text-teal-900">${escapeHtml(k)}: ${v}</span>`).join("")}
        </div>
      </div>`;
    root.querySelector("#test-preview-box").classList.remove("hidden");
  }

  root.querySelector("#test-json-file").addEventListener("change", async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const pack = JSON.parse(await f.text());
      showStagedPreview(pack);
      showToast("JSON dosyası doğrulandı. Yayınlamaya hazır.");
    } catch (err) {
      showToast("JSON hatası: " + err.message, "err");
    }
  });

  root.querySelector("#btn-parse-json-text").addEventListener("click", () => {
    try {
      const pack = JSON.parse(root.querySelector("#test-json-text").value);
      showStagedPreview(pack);
      showToast("JSON metni doğrulandı.");
    } catch (err) {
      showToast("JSON hatası: " + err.message, "err");
    }
  });

  root.querySelectorAll("[data-quick-grade]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const g = btn.dataset.quickGrade;
      root.querySelectorAll(".pub-cls-chk").forEach((chk) => {
        chk.checked = g === "ALL" ? true : g === "NONE" ? false : getGradeFromClass(chk.value) === g;
      });
    });
  });

  root.querySelector("#btn-cancel-stage").addEventListener("click", () => {
    stagedPack = null;
    root.querySelector("#test-preview-box").classList.add("hidden");
  });

  root.querySelector("#btn-publish-test").addEventListener("click", async () => {
    if (!stagedPack) return;
    const selectedClasses = [...root.querySelectorAll(".pub-cls-chk:checked")].map((c) => c.value);
    if (!selectedClasses.length) { showToast("En az bir sınıf seçmelisiniz.", "warn"); return; }

    const testId = stagedPack.test.id;
    setLoading(true, "Test, sorular ve güvenli cevap anahtarı Firestore’a yükleniyor...");
    try {
      // 1. Test metadata
      await setDoc(doc(db, "tests", testId), {
        ...stagedPack.test,
        questionCount: stagedPack.questions.length,
        assignedClasses: selectedClasses,
        active: true,
        publishedAt: serverTimestamp()
      });

      // 2. Questions ONLY (sanitized - NEVER includes answerKeys)
      const sanitizedQuestions = stagedPack.questions.map((q) => {
        const copy = { ...q };
        delete copy.correctOption;
        delete copy.explanation;
        return copy;
      });
      await setDoc(doc(db, "questions", testId), {
        testId,
        items: sanitizedQuestions,
        updatedAt: serverTimestamp()
      });

      // 3. Answer Keys (Locked collection - blocked until student completes test)
      await setDoc(doc(db, "questionKeys", testId), {
        testId,
        keys: stagedPack.answerKeys,
        updatedAt: serverTimestamp()
      });

      // 4. Curriculum records (learningOutcomes & processComponents)
      for (const lo of (stagedPack.test.learningOutcomes || [])) {
        await setDoc(doc(db, "learningOutcomes", lo.code.replace(/[^A-Za-z0-9._-]/g, "_")), {
          ...lo, updatedAt: serverTimestamp()
        }, { merge: true });
      }
      for (const pc of (stagedPack.test.processComponents || [])) {
        await setDoc(doc(db, "processComponents", pc.code.replace(/[^A-Za-z0-9._-]/g, "_")), {
          ...pc, updatedAt: serverTimestamp()
        }, { merge: true });
      }

      // 5. Explicit testAssignments
      for (const cls of selectedClasses) {
        await setDoc(doc(db, "testAssignments", `${testId}_${classToSlug(cls)}`), {
          testId, classId: cls, active: true, assignedAt: serverTimestamp()
        });
      }

      stagedPack = null;
      await loadAllAdminData();
      showToast("Test başarıyla yayınlandı! Öğrenciler artık ekranlarında görebilir.");
    } catch (err) {
      showToast("Yayınlama hatası: " + err.message, "err");
    } finally {
      setLoading(false);
    }
  });

  // Toggle active status
  root.querySelectorAll("[data-toggle-active]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const t = adminState.tests.find((x) => x.id === btn.dataset.toggleActive);
      if (!t) return;
      setLoading(true, "Test durumu güncelleniyor...");
      try {
        await updateDoc(doc(db, "tests", t.id), { active: !t.active });
        await loadAllAdminData();
        showToast(`${t.title} ${!t.active ? "yayına alındı" : "pasife alındı"}.`);
      } catch (err) { showToast(err.message, "err"); } finally { setLoading(false); }
    });
  });

  // Toggle class assignment
  root.querySelectorAll("[data-toggle-cls-test]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const testId = btn.dataset.toggleClsTest;
      const cls = btn.dataset.cls;
      const t = adminState.tests.find((x) => x.id === testId);
      if (!t) return;
      const cur = new Set(t.assignedClasses || []);
      if (cur.has(cls)) cur.delete(cls); else cur.add(cls);
      const nextArr = [...cur];
      setLoading(true, "Sınıf ataması güncelleniyor...");
      try {
        await updateDoc(doc(db, "tests", testId), { assignedClasses: nextArr });
        await setDoc(doc(db, "testAssignments", `${testId}_${classToSlug(cls)}`), { testId, classId: cls, active: cur.has(cls), assignedAt: serverTimestamp() });
        await loadAllAdminData();
        showToast(`${cls} ataması güncellendi.`);
      } catch (err) { showToast(err.message, "err"); } finally { setLoading(false); }
    });
  });

  // Preview questions & answer key
  root.querySelectorAll("[data-preview-test]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const testId = btn.dataset.previewTest;
      const t = adminState.tests.find((x) => x.id === testId);
      const qs = adminState.questionsByTest[testId] || [];
      const keys = adminState.keysByTest[testId] || {};
      const body = `
        <div class="space-y-3">
          ${qs.sort((a, b) => a.number - b.number).map((q) => {
            const k = keys[String(q.number)] || {};
            return `
              <div class="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/50 text-xs space-y-1.5">
                <div class="flex flex-wrap justify-between gap-1">
                  <span class="font-black text-teal-800">Soru ${q.number} • Doğru: ${escapeHtml(k.correctOption)}</span>
                  <span class="font-bold text-slate-500">${escapeHtml(q.processComponentCode)} • ${escapeHtml(q.bloomLevel)} • ${escapeHtml(q.difficulty || "")}</span>
                </div>
                <div class="font-bold text-slate-900 text-sm">${q.stem}</div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-1 text-slate-700">
                  ${["A","B","C","D"].map((l) => `<div class="${l === k.correctOption ? "font-black text-emerald-700" : ""}">${l}) ${escapeHtml(q.options?.[l])}</div>`).join("")}
                </div>
                <div class="text-slate-600 pt-1 border-t border-slate-200"><strong>Açıklama:</strong> ${escapeHtml(k.explanation)}</div>
              </div>`;
          }).join("")}
        </div>`;
      openModal(`Soru ve Cevap Anahtarı – ${t?.title || testId}`, body);
    });
  });
}
