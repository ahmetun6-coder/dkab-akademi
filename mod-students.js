import {
  adminState, CLASSES, PLATFORM_TITLE, db, doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp,
  provisionStudentAuthAccount, loadAllAdminData, openStudentDetailModal,
  escapeHtml, normalizeCode, classToSlug, setLoading, showToast, downloadCsv, triggerPrintHtml, getGradeFromClass
} from "./admin-core.js";

let parsedBulkList = [];
let stuClassFilter = "ALL";
let stuSearch = "";

function parseStudentLines(rawText) {
  const lines = String(rawText || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out = [];
  for (const line of lines) {
    // Skip common header lines
    if (/^(sıra|no|okul\s*no|ad\s*soyad|adı\s*soyadı)/i.test(line)) continue;
    let schoolNo = "";
    let fullName = "";

    // Split by tab or semicolon or comma
    if (line.includes("\t") || line.includes(";") || line.includes(",")) {
      const sep = line.includes("\t") ? "\t" : (line.includes(";") ? ";" : ",");
      const parts = line.split(sep).map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 2 && /^\d+$/.test(parts[0])) {
        schoolNo = parts[0];
        fullName = parts.slice(1).join(" ");
      } else {
        fullName = parts.join(" ");
      }
    } else {
      // Plain text: check leading number like "142 Ahmet Yılmaz" or "1. Ahmet Yılmaz"
      const m = line.match(/^(\d+)[\.\-\)\s]+(.+)$/);
      if (m) {
        schoolNo = m[1];
        fullName = m[2].trim();
      } else {
        fullName = line;
      }
    }

    fullName = fullName.replace(/\s+/g, " ").trim();
    if (fullName.length >= 2) {
      out.push({ schoolNo, fullName });
    }
  }
  return out;
}

function generateUniqueAccessCode(classId, usedSet) {
  const prefix = classToSlug(classId) || "5A";
  for (let i = 0; i < 200; i++) {
    const num = Math.floor(1000 + Math.random() * 9000); // 4 digits: 5A-4827
    const display = `${prefix}-${num}`;
    const norm = normalizeCode(display);
    if (!usedSet.has(norm)) {
      usedSet.add(norm);
      return display;
    }
  }
  const fallback = `${prefix}-${Date.now().toString().slice(-4)}`;
  usedSet.add(normalizeCode(fallback));
  return fallback;
}

export function renderStudentsModule(root) {
  const existingCodes = new Set(adminState.students.map((s) => normalizeCode(s.accessCode)));

  const filtered = adminState.students.filter((s) => {
    if (stuClassFilter !== "ALL" && s.classId !== stuClassFilter) return false;
    if (stuSearch) {
      const q = stuSearch.toLocaleLowerCase("tr-TR");
      const match = (s.fullName || "").toLocaleLowerCase("tr-TR").includes(q)
        || (s.accessCode || "").toLowerCase().includes(q)
        || (s.schoolNo || "").toLowerCase().includes(q);
      if (!match) return false;
    }
    return true;
  });

  root.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="text-2xl font-black text-slate-900">Öğrenciler ve Erişim Kodları</h2>
        <p class="text-xs sm:text-sm text-slate-500 font-semibold">Excel/e-Okul listesini yapıştırarak tüm sınıfı tek seferde oluşturun ve A4 giriş kartlarını yazdırın.</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button id="btn-regenerate-codes" type="button" class="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs sm:text-sm shadow">🔄 Seçili Sınıfın Kodlarını Yenile</button>
        <button id="btn-print-code-table" type="button" class="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-extrabold text-xs sm:text-sm shadow">🖨️ A4 Kod Tablosu (PDF)</button>
        <button id="btn-print-login-cards" type="button" class="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-extrabold text-xs sm:text-sm shadow">🪪 A4 Kes–Dağıt Giriş Kartları</button>
        <button id="btn-export-student-csv" type="button" class="px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold text-xs sm:text-sm shadow">📥 Kod Listesi (CSV)</button>
      </div>
    </div>

    <!-- BULK & SINGLE IMPORT GRID -->
    <div class="grid grid-cols-1 lg:grid-cols-3 gap-5">
      <!-- BULK COPY-PASTE -->
      <section class="lg:col-span-2 bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="font-black text-slate-900 text-base">📋 Toplu Liste Yapıştırarak Sınıf Oluştur</h3>
            <p class="text-xs text-slate-500 font-semibold">Alt alta <code>Ahmet Yılmaz</code>, Excel’den yan yana <code>Ahmet [Tab] Yılmaz</code> veya numaralı <code>142 Ahmet Yılmaz</code> hepsi otomatik tanınır.</p>
          </div>
          <select id="bulk-class-select" class="px-3.5 py-2 rounded-xl border-2 border-teal-200 bg-teal-50 text-teal-900 font-black text-sm">
            ${CLASSES.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)} Sınıfı</option>`).join("")}
          </select>
        </div>

        <textarea id="bulk-textarea" rows="5" placeholder="Örnek (Excel veya Word'den kopyalayıp doğrudan yapıştırın):&#10;101 Ahmet Yılmaz&#10;102 Zeynep Kaya&#10;Elif	Demir&#10;Kerem Arslan"
          class="w-full p-3.5 rounded-2xl border-2 border-slate-200 focus:border-teal-600 focus:outline-none text-sm font-semibold text-slate-800"></textarea>

        <div class="flex flex-wrap items-center justify-between gap-2">
          <button id="btn-parse-bulk" type="button" class="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-extrabold text-xs sm:text-sm">1. Listeyi Çözümle ve Önizle</button>
          <button id="btn-create-bulk" type="button" class="hidden px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs sm:text-sm shadow">2. Seçili Sınıfı ve Kodları Oluştur ✓</button>
        </div>

        <div id="bulk-preview-area" class="hidden space-y-2">
          <div id="bulk-preview-count" class="text-xs font-black text-teal-800"></div>
          <div id="bulk-preview-list" class="max-h-52 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 text-xs"></div>
        </div>
      </section>

      <!-- SINGLE STUDENT ADD -->
      <section class="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
        <h3 class="font-black text-slate-900 text-base">➕ Tek Öğrenci Ekle</h3>
        <form id="single-stu-form" class="space-y-3 text-sm">
          <div>
            <label class="block text-xs font-extrabold text-slate-600 mb-1">Sınıf</label>
            <select id="single-stu-class" class="w-full px-3 py-2.5 rounded-xl border-2 border-slate-200 font-bold">
              ${CLASSES.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("")}
            </select>
          </div>
          <div>
            <label class="block text-xs font-extrabold text-slate-600 mb-1">Ad Soyad</label>
            <input id="single-stu-name" type="text" required placeholder="Örn: Yusuf Aydın" class="w-full px-3 py-2.5 rounded-xl border-2 border-slate-200 font-bold" />
          </div>
          <div>
            <label class="block text-xs font-extrabold text-slate-600 mb-1">Okul No (İsteğe bağlı)</label>
            <input id="single-stu-no" type="text" placeholder="Örn: 215" class="w-full px-3 py-2.5 rounded-xl border-2 border-slate-200 font-bold" />
          </div>
          <button type="submit" class="w-full py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold shadow">Öğrenciyi Kaydet & Kod Üret</button>
        </form>
      </section>
    </div>

    <!-- DIRECTORY TABLE -->
    <section class="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-1.5">
          <button type="button" data-stu-cls="ALL" class="stu-cls-btn px-3 py-1.5 rounded-xl text-xs font-extrabold ${stuClassFilter === "ALL" ? "bg-teal-700 text-white" : "bg-slate-100 text-slate-700"}">Tümü (${adminState.students.length})</button>
          ${CLASSES.map((c) => {
            const cnt = adminState.students.filter((s) => s.classId === c).length;
            return `<button type="button" data-stu-cls="${escapeHtml(c)}" class="stu-cls-btn px-3 py-1.5 rounded-xl text-xs font-extrabold ${stuClassFilter === c ? "bg-teal-700 text-white" : "bg-slate-100 text-slate-700"}">${escapeHtml(c)} (${cnt})</button>`;
          }).join("")}
        </div>
        <input id="stu-search-input" type="search" value="${escapeHtml(stuSearch)}" placeholder="Ad, kod veya no ara..."
          class="px-3.5 py-2 rounded-xl border-2 border-slate-200 text-xs sm:text-sm font-bold w-full sm:w-64" />
      </div>

      ${filtered.length === 0 ? `
        <div class="p-8 text-center text-slate-500 text-sm font-bold">Kayıtlı öğrenci bulunamadı. Yukarıdan sınıf listenizi yapıştırarak başlayabilirsiniz.</div>
      ` : `
        <div class="overflow-x-auto">
          <table class="w-full text-xs sm:text-sm border-collapse">
            <thead>
              <tr class="border-b-2 border-slate-200 text-slate-500 text-left">
                <th class="py-2.5 px-2">Sınıf</th>
                <th class="py-2.5 px-2">No</th>
                <th class="py-2.5 px-2">Ad Soyad</th>
                <th class="py-2.5 px-2">Erişim Kodu</th>
                <th class="py-2.5 px-2">Durum</th>
                <th class="py-2.5 px-2 text-right">İşlem</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${filtered.map((s) => `
                <tr class="hover:bg-slate-50">
                  <td class="py-2.5 px-2 font-black text-teal-800">${escapeHtml(s.classId)}</td>
                  <td class="py-2.5 px-2 text-slate-500 font-bold">${escapeHtml(s.schoolNo || "-")}</td>
                  <td class="py-2.5 px-2">
                    <button type="button" data-open-stu="${escapeHtml(s.uid)}" class="font-extrabold text-slate-900 hover:text-teal-700 hover:underline text-left">${escapeHtml(s.fullName)}</button>
                  </td>
                  <td class="py-2.5 px-2">
                    <span class="px-2.5 py-1 rounded-lg bg-teal-50 border border-teal-200 font-black tracking-wider text-teal-900">${escapeHtml(s.accessCode)}</span>
                    <button type="button" data-copy-code="${escapeHtml(s.accessCode)}" class="ml-1 text-[11px] font-bold text-slate-500 hover:text-teal-700" title="Kopyala">📋</button>
                  </td>
                  <td class="py-2.5 px-2">
                    <span class="px-2 py-0.5 rounded-full text-[11px] font-black ${s.active !== false ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-700"}">${s.active !== false ? "Aktif" : "Pasif"}</span>
                  </td>
                  <td class="py-2.5 px-2 text-right space-x-1.5 whitespace-nowrap">
                    <button type="button" data-open-stu="${escapeHtml(s.uid)}" class="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 font-bold text-xs hover:bg-indigo-100">Analiz</button>
                    <button type="button" data-toggle-stu="${escapeHtml(s.uid)}" class="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-bold text-xs hover:bg-slate-200">${s.active !== false ? "Pasife Al" : "Aktifleştir"}</button>
                  </td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>`}
    </section>
  `;

  // Wire filters
  root.querySelectorAll(".stu-cls-btn").forEach((b) => {
    b.addEventListener("click", () => { stuClassFilter = b.dataset.stuCls; renderStudentsModule(root); });
  });
  root.querySelector("#stu-search-input").addEventListener("input", (e) => {
    stuSearch = e.target.value;
    renderStudentsModule(root);
    const inp = root.querySelector("#stu-search-input");
    inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length);
  });

  // Bulk parse
  root.querySelector("#btn-parse-bulk").addEventListener("click", () => {
    parsedBulkList = parseStudentLines(root.querySelector("#bulk-textarea").value);
    const area = root.querySelector("#bulk-preview-area");
    const btnCreate = root.querySelector("#btn-create-bulk");
    if (!parsedBulkList.length) {
      showToast("Listede geçerli öğrenci adı bulunamadı.", "warn");
      area.classList.add("hidden"); btnCreate.classList.add("hidden");
      return;
    }
    const cls = root.querySelector("#bulk-class-select").value;
    root.querySelector("#bulk-preview-count").textContent = `${cls} sınıfı için ${parsedBulkList.length} öğrenci algılandı:`;
    root.querySelector("#bulk-preview-list").innerHTML = parsedBulkList.map((item, idx) => `
      <div class="px-3 py-2 flex items-center justify-between gap-2 bg-white">
        <span><strong>${idx + 1}.</strong> ${item.schoolNo ? `<span class="text-slate-500">[${escapeHtml(item.schoolNo)}]</span> ` : ""}${escapeHtml(item.fullName)}</span>
        <span class="text-teal-700 font-bold">${escapeHtml(cls)}</span>
      </div>`).join("");
    area.classList.remove("hidden");
    btnCreate.classList.remove("hidden");
  });

  // Bulk create in Firebase Auth + Firestore
  root.querySelector("#btn-create-bulk").addEventListener("click", async () => {
    if (!parsedBulkList.length) return;
    const classId = root.querySelector("#bulk-class-select").value;
    const classSlug = classToSlug(classId);
    let created = 0;
    let failed = 0;

    setLoading(true, `0 / ${parsedBulkList.length} öğrenci oluşturuluyor...`);
    try {
      await setDoc(doc(db, "classes", classSlug), { id: classSlug, name: classId, grade: parseInt(getGradeFromClass(classId), 10) || 5, updatedAt: serverTimestamp() }, { merge: true });

      for (let i = 0; i < parsedBulkList.length; i++) {
        const item = parsedBulkList[i];
        setLoading(true, `${i + 1} / ${parsedBulkList.length}: ${item.fullName} kaydediliyor...`);
        const accessCode = generateUniqueAccessCode(classId, existingCodes);
        const normCode = normalizeCode(accessCode);
        try {
          const { uid } = await provisionStudentAuthAccount(normCode);
          await setDoc(doc(db, "students", uid), {
            fullName: item.fullName,
            schoolNo: item.schoolNo || "",
            classId,
            accessCode,
            active: true,
            createdAt: serverTimestamp()
          });
          await setDoc(doc(db, "users", uid), { role: "student", classId, fullName: item.fullName, createdAt: serverTimestamp() });
          created++;
        } catch (err) {
          console.error("Student create error:", item.fullName, err);
          failed++;
        }
      }

      parsedBulkList = [];
      await loadAllAdminData();
      showToast(`${created} öğrenci oluşturuldu${failed ? `, ${failed} kayıt başarısız` : ""}.`, failed ? "warn" : "ok");
    } catch (err) {
      showToast("Toplu kayıt hatası: " + err.message, "err");
    } finally {
      setLoading(false);
    }
  });

  // Single create
  root.querySelector("#single-stu-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const classId = root.querySelector("#single-stu-class").value;
    const fullName = root.querySelector("#single-stu-name").value.trim().replace(/\s+/g, " ");
    const schoolNo = root.querySelector("#single-stu-no").value.trim();
    if (fullName.length < 2) return;

    const accessCode = generateUniqueAccessCode(classId, existingCodes);
    const normCode = normalizeCode(accessCode);
    setLoading(true, `${fullName} kaydediliyor...`);
    try {
      await setDoc(doc(db, "classes", classToSlug(classId)), { id: classToSlug(classId), name: classId, grade: parseInt(getGradeFromClass(classId), 10) || 5, updatedAt: serverTimestamp() }, { merge: true });
      const { uid } = await provisionStudentAuthAccount(normCode);
      await setDoc(doc(db, "students", uid), { fullName, schoolNo, classId, accessCode, active: true, createdAt: serverTimestamp() });
      await setDoc(doc(db, "users", uid), { role: "student", classId, fullName, createdAt: serverTimestamp() });
      await loadAllAdminData();
      showToast(`${fullName} eklendi. Erişim Kodu: ${accessCode}`);
    } catch (err) {
      showToast("Öğrenci eklenemedi: " + err.message, "err");
    } finally {
      setLoading(false);
    }
  });

  // Row actions
  root.querySelectorAll("[data-open-stu]").forEach((btn) => {
    btn.addEventListener("click", () => openStudentDetailModal(btn.dataset.openStu));
  });

  root.querySelectorAll("[data-copy-code]").forEach((btn) => {
    btn.addEventListener("click", () => {
      navigator.clipboard?.writeText(btn.dataset.copyCode);
      showToast(`Kod kopyalandı: ${btn.dataset.copyCode}`);
    });
  });

  root.querySelectorAll("[data-toggle-stu]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const stu = adminState.students.find((s) => s.uid === btn.dataset.toggleStu);
      if (!stu) return;
      const nextActive = stu.active === false;
      setLoading(true, "Durum güncelleniyor...");
      try {
        await updateDoc(doc(db, "students", stu.uid), { active: nextActive });
        await loadAllAdminData();
        showToast(`${stu.fullName} ${nextActive ? "aktifleştirildi" : "pasife alındı"}.`);
      } catch (err) {
        showToast("Güncelleme hatası: " + err.message, "err");
      } finally {
        setLoading(false);
      }
    });
  });

  // Export CSV
  root.querySelector("#btn-export-student-csv").addEventListener("click", () => {
    const list = filtered.length ? filtered : adminState.students;
    if (!list.length) { showToast("İndirilecek öğrenci yok.", "warn"); return; }
    downloadCsv(
      `dkab-ogrenci-kodlari-${stuClassFilter === "ALL" ? "tum" : classToSlug(stuClassFilter)}`,
      ["Sınıf", "Okul No", "Ad Soyad", "Erişim Kodu", "Durum"],
      list.map((s) => [s.classId, s.schoolNo || "", s.fullName, s.accessCode, s.active !== false ? "Aktif" : "Pasif"])
    );
  });

  // Print A4 Class-by-Class Access Code Table (PDF)
  root.querySelector("#btn-print-code-table").addEventListener("click", () => {
    const activeAll = (stuClassFilter === "ALL" ? adminState.students : filtered).filter((s) => s.active !== false);
    if (!activeAll.length) { showToast("Yazdırılacak aktif öğrenci bulunamadı.", "warn"); return; }

    const studentSiteUrl = window.location.href.replace(/admin\.html.*$/i, "").replace(/\/?$/, "/");
    const targetClasses = stuClassFilter === "ALL"
      ? [...new Set(activeAll.map((s) => s.classId))].sort((a, b) => a.localeCompare(b, "tr", { numeric: true }))
      : [stuClassFilter];

    const pagesHtml = targetClasses.map((clsName, pageIdx) => {
      const clsList = activeAll
        .filter((s) => s.classId === clsName)
        .sort((a, b) => (a.fullName || "").localeCompare(b.fullName || "", "tr"));
      const isPrimary = String(clsName || "").trim().startsWith("4");
      const schoolTitle = isPrimary ? "TOBB İLKOKULU • DKAB AKADEMİ" : "TOBB MİLLİ İRADE ORTAOKULU • DKAB AKADEMİ";

      return `
        <div style="font-family:'Nunito','DejaVu Sans',system-ui,sans-serif; color:#0f172a; padding:12px 16px; ${pageIdx > 0 ? "page-break-before:always; break-before:page;" : ""}">
          <div style="margin-bottom:14px;">
            <div style="font-size:10px; font-weight:800; color:#475569; letter-spacing:0.6px; text-transform:uppercase;">${escapeHtml(schoolTitle)}</div>
            <div style="font-size:22px; font-weight:900; color:#0f172a; line-height:1.2; margin-top:2px;">${escapeHtml(clsName)} Sınıfı Öğrenci Erişim Kodları</div>
            <div style="font-size:11px; font-weight:700; color:#0f766e; margin-top:3px;">Giriş Adresi: ${escapeHtml(studentSiteUrl)}</div>
          </div>

          <table style="width:100%; border-collapse:collapse; font-size:11.5px; border:1px solid #cbd5e1;">
            <thead>
              <tr style="background:#0f766e; color:#ffffff;">
                <th style="padding:8px 6px; text-align:center; width:46px; border:1px solid #0d9488; font-weight:800;">Sıra</th>
                <th style="padding:8px 8px; text-align:center; width:74px; border:1px solid #0d9488; font-weight:800;">Okul No</th>
                <th style="padding:8px 12px; text-align:left; border:1px solid #0d9488; font-weight:800;">Ad Soyad</th>
                <th style="padding:8px 10px; text-align:center; width:130px; border:1px solid #0d9488; font-weight:800;">Erişim Kodu</th>
              </tr>
            </thead>
            <tbody>
              ${clsList.map((s, idx) => `
                <tr style="background:${idx % 2 === 0 ? "#ffffff" : "#f8fafc"}; page-break-inside:avoid;">
                  <td style="padding:6.5px 6px; text-align:center; border:1px solid #e2e8f0; color:#475569; font-weight:700;">${idx + 1}</td>
                  <td style="padding:6.5px 8px; text-align:center; border:1px solid #e2e8f0; color:#0f172a; font-weight:800;">${escapeHtml(s.schoolNo || "-")}</td>
                  <td style="padding:6.5px 12px; text-align:left; border:1px solid #e2e8f0; color:#0f172a; font-weight:700;">${escapeHtml(s.fullName)}</td>
                  <td style="padding:6.5px 10px; text-align:center; border:1px solid #e2e8f0; color:#0f766e; font-weight:900; letter-spacing:0.6px;">${escapeHtml(s.accessCode)}</td>
                </tr>`).join("")}
            </tbody>
          </table>

          <div style="margin-top:12px; padding-left:8px; border-left:3px solid #0f766e; font-size:10.5px; color:#334155; font-weight:700;">
            Not: Her öğrenci yalnızca kendi adının karşısındaki erişim kodu ile giriş yapmalıdır.
          </div>
        </div>
      `;
    }).join("");

    triggerPrintHtml(pagesHtml);
  });

  // Print A4 Cut-and-Distribute Login Cards
  root.querySelector("#btn-print-login-cards").addEventListener("click", () => {
    const list = (filtered.length ? filtered : adminState.students).filter((s) => s.active !== false);
    if (!list.length) { showToast("Yazdırılacak aktif öğrenci bulunamadı.", "warn"); return; }
    const studentSiteUrl = window.location.href.replace(/admin\.html.*$/i, "index.html");
    const html = `
      <div class="space-y-3">
        <div class="text-center border-b pb-2">
          <div class="font-black text-base">${escapeHtml(PLATFORM_TITLE)} – Öğrenci Giriş Kartları (${stuClassFilter === "ALL" ? "Tüm Sınıflar" : escapeHtml(stuClassFilter)})</div>
          <div class="text-xs text-slate-500">Kartları kesik çizgilerden keserek öğrencilerinize dağıtabilirsiniz. Bu kod yıl boyu geçerlidir.</div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          ${list.map((s) => `
            <div class="print-break-avoid border-2 border-dashed border-teal-600 rounded-xl p-3.5 space-y-1.5 bg-white">
              <div class="flex items-center justify-between border-b border-teal-100 pb-1">
                <span class="font-black text-xs text-teal-800">DKAB AKADEMİ GİRİŞ KARTI</span>
                <span class="px-2 py-0.5 rounded bg-teal-700 text-white text-[11px] font-black">${escapeHtml(s.classId)}</span>
              </div>
              <div class="text-sm font-black text-slate-900">${escapeHtml(s.fullName)} ${s.schoolNo ? `<span class="text-xs text-slate-500">(No: ${escapeHtml(s.schoolNo)})</span>` : ""}</div>
              <div class="p-2 rounded-lg bg-slate-100 text-center">
                <div class="text-[10px] font-bold text-slate-500 uppercase">Kişisel Erişim Kodun</div>
                <div class="text-xl font-black tracking-widest text-teal-900">${escapeHtml(s.accessCode)}</div>
              </div>
              <div class="text-[10px] text-slate-600 truncate"><strong>Giriş Adresi:</strong> ${escapeHtml(studentSiteUrl)}</div>
            </div>`).join("")}
        </div>
      </div>`;
    triggerPrintHtml(html);
  });

  // Veri Kayıpsız Sınıf Kodlarını Yenileme (Eski kodu iptal eder, sınav/yoklama verilerini yeni koda taşır)
  root.querySelector("#btn-regenerate-codes").addEventListener("click", async () => {
    if (stuClassFilter === "ALL") {
      showToast("Kod yenilemek için önce aşağıdan tek bir sınıf (örn: 5/A) seçin.", "warn");
      return;
    }
    const targets = adminState.students.filter((s) => s.classId === stuClassFilter && s.active !== false);
    if (!targets.length) {
      showToast(`${stuClassFilter} sınıfında aktif öğrenci bulunamadı.`, "warn");
      return;
    }
    const onay = confirm(
      `${stuClassFilter} sınıfındaki ${targets.length} aktif öğrencinin erişim kodları YENİLENECEK.\n\n` +
      `• Eski kodlar anında geçersiz olacak.\n` +
      `• Geçmiş sınav sonuçları ve yoklama kayıtları KORUNACAK.\n\nDevam edilsin mi?`
    );
    if (!onay) return;

    let okCount = 0;
    let errCount = 0;
    setLoading(true, `0 / ${targets.length} öğrenci kodu yenileniyor...`);

    try {
      for (let i = 0; i < targets.length; i++) {
        const stu = targets[i];
        const oldUid = stu.uid;
        setLoading(true, `${i + 1} / ${targets.length}: ${stu.fullName} yenileniyor...`);

        try {
          const newCode = generateUniqueAccessCode(stu.classId, existingCodes);
          const newNorm = normalizeCode(newCode);
          const { uid: newUid } = await provisionStudentAuthAccount(newNorm);

          // 1. Yeni öğrenci ve kullanıcı profilini oluştur
          await setDoc(doc(db, "students", newUid), {
            fullName: stu.fullName,
            schoolNo: stu.schoolNo || "",
            classId: stu.classId,
            accessCode: newCode,
            active: true,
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

          // 5. Eski kodun profilini sil (eski kodla girişi anında engeller)
          await deleteDoc(doc(db, "students", oldUid));
          try { await deleteDoc(doc(db, "users", oldUid)); } catch {}
          okCount++;
        } catch (err) {
          console.error("Kod yenileme hatası:", stu.fullName, err);
          errCount++;
        }
      }

      await loadAllAdminData();
      showToast(`${stuClassFilter}: ${okCount} kod yenilendi${errCount ? `, ${errCount} hata` : ""}. Artık 'A4 Kes–Dağıt Giriş Kartları'nı yazdırabilirsiniz.`, errCount ? "warn" : "ok");
    } catch (err) {
      showToast("İşlem hatası: " + err.message, "err");
    } finally {
      setLoading(false);
    }
  });
}
