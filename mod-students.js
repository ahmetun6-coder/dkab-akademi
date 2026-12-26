import {
  adminState, CLASSES, PLATFORM_TITLE, db, doc, getDoc, setDoc, updateDoc, deleteDoc, serverTimestamp,
  provisionUniqueStudentAuth, migrateStudentToNewCode, isSixDigitNumericCode, regenerateSingleStudentCode,
  loadAllAdminData, openStudentDetailModal,
  escapeHtml, normalizeCode, classToSlug, setLoading, showToast, downloadCsv, triggerPrintHtml, getGradeFromClass
} from "./admin-core.js";

let parsedBulkList = [];
let stuClassFilter = "ALL";
let stuSearch = "";
let onlyLegacyFilter = false;
const selectedStudentUids = new Set();

const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function isTooManyRequestsError(err) {
  return err?.code === "auth/too-many-requests" || String(err?.message || "").includes("too-many-requests");
}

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

async function runSafeBatchCodeMigration(targets, existingCodes, labelText) {
  if (!targets.length) return;
  let okCount = 0;
  let errCount = 0;
  let rateLimited = false;
  const BATCH_DELAY_MS = 1600;

  setLoading(true, `0 / ${targets.length} öğrenci şifresi yenileniyor...`);
  try {
    for (let i = 0; i < targets.length; i++) {
      const stu = targets[i];
      setLoading(true, `${i + 1} / ${targets.length}: ${stu.fullName} (${stu.classId}) için 6 haneli şifre üretiliyor...`);
      try {
        await migrateStudentToNewCode(stu, existingCodes);
        selectedStudentUids.delete(stu.uid);
        okCount++;
        if (i < targets.length - 1) {
          setLoading(true, `${okCount} tamamlandı — Firebase hız koruması için kısa bekleniyor (${i + 1}/${targets.length})...`);
          await sleepMs(BATCH_DELAY_MS);
        }
      } catch (err) {
        console.error("Şifre yenileme hatası:", stu.fullName, err);
        if (isTooManyRequestsError(err)) {
          rateLimited = true;
          break;
        }
        errCount++;
      }
    }

    await loadAllAdminData();

    if (rateLimited) {
      const remaining = Math.max(0, targets.length - okCount);
      showToast(`${okCount} şifre yenilendi. Firebase geçici hız limitine ulaşıldı (${remaining} kişi kaldı).`, "warn");
      alert(
        `⚠️ Firebase Geçici Hız Limiti (auth/too-many-requests)\n\n` +
        `• Şu ana kadar ${okCount} öğrencinin şifresi başarıyla 6 haneli yapıldı ve kaydedildi.\n` +
        `• Kalan ${remaining} öğrenciye dokunulmadı; eski kodlarıyla hâlâ listedeler.\n\n` +
        `Ne yapmalısın?\n` +
        `1) 15–20 dakika bekleyip (veya telefon interneti / farklı Wi-Fi ağına geçip)\n` +
        `2) "⚠️ Sadece Eski Kodlular" filtresine bas ve "İlk 10 Eski Kodluyu Seç" ile 10'arlı yenile.`
      );
    } else {
      showToast(`${labelText}: ${okCount} öğrencinin şifresi 6 haneli rakam oldu${errCount ? `, ${errCount} hata` : ""}.`, errCount ? "warn" : "ok");
    }
  } catch (err) {
    showToast("İşlem hatası: " + err.message, "err");
  } finally {
    setLoading(false);
  }
}

export function renderStudentsModule(root) {
  // Remove stale UIDs from selection set (e.g. after migration)
  const validUids = new Set(adminState.students.map((s) => s.uid));
  for (const uid of [...selectedStudentUids]) {
    if (!validUids.has(uid)) selectedStudentUids.delete(uid);
  }

  const existingCodes = new Set(adminState.students.map((s) => normalizeCode(s.accessCode)));

  const allLegacyInScope = adminState.students.filter((s) =>
    (stuClassFilter === "ALL" || s.classId === stuClassFilter) &&
    !isSixDigitNumericCode(s.accessCode)
  );
  const activeLegacyTargets = allLegacyInScope.filter((s) => s.active !== false);

  const filtered = adminState.students.filter((s) => {
    if (stuClassFilter !== "ALL" && s.classId !== stuClassFilter) return false;
    if (onlyLegacyFilter && isSixDigitNumericCode(s.accessCode)) return false;
    if (stuSearch) {
      const q = stuSearch.toLocaleLowerCase("tr-TR");
      const match = (s.fullName || "").toLocaleLowerCase("tr-TR").includes(q)
        || (s.accessCode || "").toLowerCase().includes(q)
        || (s.schoolNo || "").toLowerCase().includes(q);
      if (!match) return false;
    }
    return true;
  });

  const selectedTargets = adminState.students.filter((s) => selectedStudentUids.has(s.uid));
  const allFilteredSelected = filtered.length > 0 && filtered.every((s) => selectedStudentUids.has(s.uid));
  const visibleLegacyCount = filtered.filter((s) => !isSixDigitNumericCode(s.accessCode)).length;

  root.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="text-2xl font-black text-slate-900">Öğrenciler ve Giriş Şifreleri</h2>
        <p class="text-xs sm:text-sm text-slate-500 font-semibold">Tüm öğrenci şifreleri <strong>6 haneli sadece rakam</strong> (4. sınıflar 4xxxxx, 5. sınıflar 5xxxxx) olarak üretilir.</p>
      </div>
      <div class="flex flex-wrap gap-2">
        ${selectedTargets.length > 0 ? `
          <button id="btn-top-regen-selected" type="button" class="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs sm:text-sm shadow-md">
            🔑 Seçilenlere Yeni Şifre Ver (${selectedTargets.length})
          </button>` : ""}
        ${activeLegacyTargets.length > 0 ? `
          <button id="btn-migrate-legacy-6digit" type="button" class="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs sm:text-sm shadow">
            🔢 Eski Kodluları 6 Haneli Yap (${activeLegacyTargets.length})
          </button>` : ""}
        <button id="btn-regenerate-codes" type="button" class="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs sm:text-sm shadow">🔄 Seçili Sınıfı Yenile</button>
        <button id="btn-print-code-table" type="button" class="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-extrabold text-xs sm:text-sm shadow">🖨️ A4 Şifre Tablosu (PDF)</button>
        <button id="btn-print-login-cards" type="button" class="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-extrabold text-xs sm:text-sm shadow">🪪 A4 Kes–Dağıt Kartlar</button>
        <button id="btn-export-student-csv" type="button" class="px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold text-xs sm:text-sm shadow">📥 Liste (CSV)</button>
      </div>
    </div>

    ${selectedTargets.length > 0 ? `
    <!-- STICKY BULK SELECTION ACTION BAR -->
    <div class="sticky top-2 z-20 p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-emerald-700 to-teal-700 text-white shadow-xl border border-emerald-400/50 flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-2 text-xs sm:text-sm font-black">
        <span class="px-2.5 py-1 rounded-xl bg-white/20">✅ ${selectedTargets.length} öğrenci seçildi</span>
        <span class="hidden sm:inline text-emerald-100 font-semibold">Güvenli hız korumasıyla (1,6 sn aralıkla) 6 haneli şifre üretilir.</span>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button id="btn-bar-regen-selected" type="button" class="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs sm:text-sm shadow">
          🔑 Seçilenlere Yeni 6 Haneli Şifre Ver (${selectedTargets.length})
        </button>
        <button id="btn-bar-clear-sel" type="button" class="px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold text-xs">
          Seçimi Temizle
        </button>
      </div>
    </div>` : ""}

    <!-- DIRECTORY TABLE (MOVED ABOVE BULK ADD WHEN LEGACY CODES REMAIN OR SELECTION ACTIVE, OR KEEP CLEAN ORDER) -->
    <section class="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-1.5">
          <button type="button" data-stu-cls="ALL" class="stu-cls-btn px-3 py-1.5 rounded-xl text-xs font-extrabold ${stuClassFilter === "ALL" ? "bg-teal-700 text-white" : "bg-slate-100 text-slate-700"}">Tümü (${adminState.students.length})</button>
          ${CLASSES.map((c) => {
            const cnt = adminState.students.filter((s) => s.classId === c).length;
            const legCnt = adminState.students.filter((s) => s.classId === c && !isSixDigitNumericCode(s.accessCode)).length;
            return `<button type="button" data-stu-cls="${escapeHtml(c)}" class="stu-cls-btn px-3 py-1.5 rounded-xl text-xs font-extrabold ${stuClassFilter === c ? "bg-teal-700 text-white" : "bg-slate-100 text-slate-700"}">${escapeHtml(c)} (${cnt})${legCnt > 0 ? ` <span class="ml-0.5 px-1.5 py-0.2 rounded-full ${stuClassFilter === c ? "bg-amber-400 text-slate-950" : "bg-amber-200 text-amber-950"} text-[10px] font-black">${legCnt} eski</span>` : ""}</button>`;
          }).join("")}
        </div>
        <input id="stu-search-input" type="search" value="${escapeHtml(stuSearch)}" placeholder="Ad, şifre veya no ara..."
          class="px-3.5 py-2 rounded-xl border-2 border-slate-200 text-xs sm:text-sm font-bold w-full sm:w-64" />
      </div>

      <!-- LEGACY FILTER & QUICK BATCH SELECT HELPERS -->
      <div class="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-slate-50 border border-slate-200">
        <div class="flex flex-wrap items-center gap-2">
          <button id="btn-toggle-only-legacy" type="button" class="px-3 py-1.5 rounded-xl text-xs font-black border transition ${onlyLegacyFilter ? "bg-amber-500 text-slate-950 border-amber-600 shadow-xs" : (allLegacyInScope.length > 0 ? "bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300" : "bg-white text-slate-500 border-slate-200")}">
            ⚠️ Sadece Eski Kodlular (${allLegacyInScope.length})
          </button>
          ${allLegacyInScope.length > 0 ? `
            <button id="btn-select-legacy-10" type="button" class="px-3 py-1.5 rounded-xl text-xs font-extrabold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 transition">
              ☑️ İlk 10 Eski Kodluyu Seç
            </button>
            <button id="btn-select-legacy-all" type="button" class="px-3 py-1.5 rounded-xl text-xs font-extrabold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 transition">
              ☑️ Görünen Eski Kodluları Seç (${visibleLegacyCount})
            </button>
          ` : `<span class="text-xs font-extrabold text-emerald-700">✓ Bu görünümdeki tüm öğrenciler 6 haneli şifreye geçmiş!</span>`}
        </div>
        <div class="text-[11px] font-bold text-slate-500">
          💡 Firebase limitine takılmamak için 10'arlı seçip yenileyebilir veya satırdaki <strong>🔑 Yeni Şifre</strong> tuşunu kullanabilirsiniz.
        </div>
      </div>

      ${filtered.length === 0 ? `
        <div class="p-8 text-center text-slate-500 text-sm font-bold">${onlyLegacyFilter ? "Bu sınıfta eski kodlu öğrenci kalmadı! 🎉" : "Kayıtlı öğrenci bulunamadı. Aşağıdan sınıf listenizi yapıştırarak başlayabilirsiniz."}</div>
      ` : `
        <div class="overflow-x-auto">
          <table class="w-full text-xs sm:text-sm border-collapse">
            <thead>
              <tr class="border-b-2 border-slate-200 text-slate-500 text-left">
                <th class="py-2.5 px-2 w-9 text-center">
                  <input id="stu-select-all" type="checkbox" class="w-4 h-4 accent-teal-700 cursor-pointer" title="Görünenlerin tümünü seç" ${allFilteredSelected ? "checked" : ""} />
                </th>
                <th class="py-2.5 px-2">Sınıf</th>
                <th class="py-2.5 px-2">No</th>
                <th class="py-2.5 px-2">Ad Soyad</th>
                <th class="py-2.5 px-2">6 Haneli Şifre</th>
                <th class="py-2.5 px-2">Durum</th>
                <th class="py-2.5 px-2 text-right">İşlem</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${filtered.map((s) => {
                const is6 = isSixDigitNumericCode(s.accessCode);
                const isSel = selectedStudentUids.has(s.uid);
                return `
                <tr class="${isSel ? "bg-emerald-50/70" : (!is6 ? "bg-amber-50/35 hover:bg-amber-50/70" : "hover:bg-slate-50")}">
                  <td class="py-2.5 px-2 text-center">
                    <input type="checkbox" class="stu-row-chk w-4 h-4 accent-teal-700 cursor-pointer" value="${escapeHtml(s.uid)}" ${isSel ? "checked" : ""} />
                  </td>
                  <td class="py-2.5 px-2 font-black text-teal-800 whitespace-nowrap">${escapeHtml(s.classId)}</td>
                  <td class="py-2.5 px-2 text-slate-500 font-bold">${escapeHtml(s.schoolNo || "-")}</td>
                  <td class="py-2.5 px-2">
                    <button type="button" data-open-stu="${escapeHtml(s.uid)}" class="font-extrabold text-slate-900 hover:text-teal-700 hover:underline text-left">${escapeHtml(s.fullName)}</button>
                  </td>
                  <td class="py-2.5 px-2 whitespace-nowrap">
                    <span class="px-2.5 py-1 rounded-lg ${is6 ? "bg-teal-50 border-teal-200 text-teal-900" : "bg-amber-100 border-amber-300 text-amber-950"} border font-black tracking-wider">${escapeHtml(s.accessCode)}</span>
                    ${!is6 ? `<span class="ml-1 text-[10px] font-black text-amber-700">Eski</span>` : ""}
                    <button type="button" data-copy-code="${escapeHtml(s.accessCode)}" class="ml-1 text-[11px] font-bold text-slate-500 hover:text-teal-700" title="Kopyala">📋</button>
                  </td>
                  <td class="py-2.5 px-2">
                    <span class="px-2 py-0.5 rounded-full text-[11px] font-black ${s.active !== false ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-700"}">${s.active !== false ? "Aktif" : "Pasif"}</span>
                  </td>
                  <td class="py-2.5 px-2 text-right space-x-1 whitespace-nowrap">
                    <button type="button" data-regen-one="${escapeHtml(s.uid)}" class="px-2.5 py-1 rounded-lg ${!is6 ? "bg-amber-400 hover:bg-amber-500 text-slate-950 font-black" : "bg-teal-50 hover:bg-teal-100 text-teal-800 font-bold"} text-xs" title="Bu öğrenciye yeni 6 haneli şifre ver">🔑 Yeni Şifre</button>
                    <button type="button" data-open-stu="${escapeHtml(s.uid)}" class="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 font-bold text-xs hover:bg-indigo-100">Analiz</button>
                    <button type="button" data-toggle-stu="${escapeHtml(s.uid)}" class="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-bold text-xs hover:bg-slate-200">${s.active !== false ? "Pasife Al" : "Aktifleştir"}</button>
                  </td>
                </tr>`;
              }).join("")}
            </tbody>
          </table>
        </div>`}
    </section>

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
          <button id="btn-create-bulk" type="button" class="hidden px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs sm:text-sm shadow">2. Seçili Sınıfı ve Şifreleri Oluştur ✓</button>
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
          <button type="submit" class="w-full py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold shadow">Öğrenciyi Kaydet & 6 Haneli Şifre Üret</button>
        </form>
      </section>
    </div>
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

  // Wire legacy filter & selection helpers
  root.querySelector("#btn-toggle-only-legacy")?.addEventListener("click", () => {
    onlyLegacyFilter = !onlyLegacyFilter;
    renderStudentsModule(root);
  });

  root.querySelector("#btn-select-legacy-10")?.addEventListener("click", () => {
    selectedStudentUids.clear();
    const pool = filtered.filter((s) => !isSixDigitNumericCode(s.accessCode));
    const list = pool.length ? pool : allLegacyInScope;
    list.slice(0, 10).forEach((s) => selectedStudentUids.add(s.uid));
    renderStudentsModule(root);
  });

  root.querySelector("#btn-select-legacy-all")?.addEventListener("click", () => {
    filtered.filter((s) => !isSixDigitNumericCode(s.accessCode)).forEach((s) => selectedStudentUids.add(s.uid));
    renderStudentsModule(root);
  });

  root.querySelector("#stu-select-all")?.addEventListener("change", (e) => {
    if (e.target.checked) filtered.forEach((s) => selectedStudentUids.add(s.uid));
    else filtered.forEach((s) => selectedStudentUids.delete(s.uid));
    renderStudentsModule(root);
  });

  root.querySelectorAll(".stu-row-chk").forEach((chk) => {
    chk.addEventListener("change", () => {
      if (chk.checked) selectedStudentUids.add(chk.value);
      else selectedStudentUids.delete(chk.value);
      renderStudentsModule(root);
    });
  });

  root.querySelector("#btn-bar-clear-sel")?.addEventListener("click", () => {
    selectedStudentUids.clear();
    renderStudentsModule(root);
  });

  // Regenerate SELECTED students (both top button & sticky bar button)
  const handleRegenSelected = async () => {
    const targets = adminState.students.filter((s) => selectedStudentUids.has(s.uid));
    if (!targets.length) { showToast("Önce en az 1 öğrenci seçin.", "warn"); return; }
    const onay = confirm(
      `Seçtiğiniz ${targets.length} öğrenciye YENİ 6 HANELİ RAKAM şifre verilecek.\n\n` +
      `• Eski kodları geçersiz olacak.\n` +
      `• Sınav sonuçları, Bilgi Kalesi kupaları/maçları ve yoklama kayıtları KORUNACAK.\n` +
      `• Firebase hız limiti için her öğrenci arasında kısa bekleme uygulanır.\n\nBaşlatılsın mı?`
    );
    if (!onay) return;
    await runSafeBatchCodeMigration(targets, existingCodes, "Seçili öğrenciler");
  };
  root.querySelector("#btn-top-regen-selected")?.addEventListener("click", handleRegenSelected);
  root.querySelector("#btn-bar-regen-selected")?.addEventListener("click", handleRegenSelected);

  // 1-Click single student code regeneration right from the table row
  root.querySelectorAll("[data-regen-one]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await regenerateSingleStudentCode(btn.dataset.regenOne, false);
    });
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

  // Bulk create in Firebase Auth + Firestore (with rate-limit protection)
  root.querySelector("#btn-create-bulk").addEventListener("click", async () => {
    if (!parsedBulkList.length) return;
    const classId = root.querySelector("#bulk-class-select").value;
    const classSlug = classToSlug(classId);
    let created = 0;
    let failed = 0;
    let rateLimited = false;

    setLoading(true, `0 / ${parsedBulkList.length} öğrenci oluşturuluyor...`);
    try {
      await setDoc(doc(db, "classes", classSlug), { id: classSlug, name: classId, grade: parseInt(getGradeFromClass(classId), 10) || 5, updatedAt: serverTimestamp() }, { merge: true });

      for (let i = 0; i < parsedBulkList.length; i++) {
        const item = parsedBulkList[i];
        setLoading(true, `${i + 1} / ${parsedBulkList.length}: ${item.fullName} kaydediliyor...`);
        try {
          const { uid, accessCode } = await provisionUniqueStudentAuth(classId, existingCodes);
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
          if (i < parsedBulkList.length - 1) await sleepMs(1200);
        } catch (err) {
          console.error("Student create error:", item.fullName, err);
          if (isTooManyRequestsError(err)) { rateLimited = true; break; }
          failed++;
        }
      }

      parsedBulkList = [];
      await loadAllAdminData();
      if (rateLimited) {
        showToast(`${created} öğrenci eklendi; Firebase hız limitine ulaşıldı. Kalanları biraz sonra ekleyin.`, "warn");
      } else {
        showToast(`${created} öğrenci 6 haneli şifreyle oluşturuldu${failed ? `, ${failed} kayıt başarısız` : ""}.`, failed ? "warn" : "ok");
      }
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

    setLoading(true, `${fullName} kaydediliyor...`);
    try {
      await setDoc(doc(db, "classes", classToSlug(classId)), { id: classToSlug(classId), name: classId, grade: parseInt(getGradeFromClass(classId), 10) || 5, updatedAt: serverTimestamp() }, { merge: true });
      const { uid, accessCode } = await provisionUniqueStudentAuth(classId, existingCodes);
      await setDoc(doc(db, "students", uid), { fullName, schoolNo, classId, accessCode, active: true, createdAt: serverTimestamp() });
      await setDoc(doc(db, "users", uid), { role: "student", classId, fullName, createdAt: serverTimestamp() });
      await loadAllAdminData();
      showToast(`${fullName} eklendi. 6 Haneli Şifre: ${accessCode}`);
    } catch (err) {
      if (isTooManyRequestsError(err)) {
        showToast("Firebase geçici hız limiti doldu (too-many-requests). 15–20 dk bekleyin veya mobil veri ile deneyin.", "err");
      } else {
        showToast("Öğrenci eklenemedi: " + err.message, "err");
      }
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
      showToast(`Şifre kopyalandı: ${btn.dataset.copyCode}`);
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
      `dkab-ogrenci-sifreleri-${stuClassFilter === "ALL" ? "tum" : classToSlug(stuClassFilter)}`,
      ["Sınıf", "Okul No", "Ad Soyad", "6 Haneli Şifre", "Durum"],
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
            <div style="font-size:22px; font-weight:900; color:#0f172a; line-height:1.2; margin-top:2px;">${escapeHtml(clsName)} Sınıfı Öğrenci Giriş Şifreleri</div>
            <div style="font-size:11px; font-weight:700; color:#0f766e; margin-top:3px;">Giriş Adresi: ${escapeHtml(studentSiteUrl)}</div>
          </div>

          <table style="width:100%; border-collapse:collapse; font-size:11.5px; border:1px solid #cbd5e1;">
            <thead>
              <tr style="background:#0f766e; color:#ffffff;">
                <th style="padding:8px 6px; text-align:center; width:46px; border:1px solid #0d9488; font-weight:800;">Sıra</th>
                <th style="padding:8px 8px; text-align:center; width:74px; border:1px solid #0d9488; font-weight:800;">Okul No</th>
                <th style="padding:8px 12px; text-align:left; border:1px solid #0d9488; font-weight:800;">Ad Soyad</th>
                <th style="padding:8px 10px; text-align:center; width:130px; border:1px solid #0d9488; font-weight:800;">6 Haneli Şifre</th>
              </tr>
            </thead>
            <tbody>
              ${clsList.map((s, idx) => `
                <tr style="background:${idx % 2 === 0 ? "#ffffff" : "#f8fafc"}; page-break-inside:avoid;">
                  <td style="padding:6.5px 6px; text-align:center; border:1px solid #e2e8f0; color:#475569; font-weight:700;">${idx + 1}</td>
                  <td style="padding:6.5px 8px; text-align:center; border:1px solid #e2e8f0; color:#0f172a; font-weight:800;">${escapeHtml(s.schoolNo || "-")}</td>
                  <td style="padding:6.5px 12px; text-align:left; border:1px solid #e2e8f0; color:#0f172a; font-weight:700;">${escapeHtml(s.fullName)}</td>
                  <td style="padding:6.5px 10px; text-align:center; border:1px solid #e2e8f0; color:#0f766e; font-weight:900; letter-spacing:1.2px; font-size:13px;">${escapeHtml(s.accessCode)}</td>
                </tr>`).join("")}
            </tbody>
          </table>

          <div style="margin-top:12px; padding-left:8px; border-left:3px solid #0f766e; font-size:10.5px; color:#334155; font-weight:700;">
            Not: Giriş yaparken Ad Soyadını ve karşısındaki 6 haneli şifreni yaz (büyük/küçük harf fark etmez; Türkçe harflere dikkat et).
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
          <div class="text-xs text-slate-500">Kartları kesik çizgilerden keserek öğrencilerinize dağıtabilirsiniz. Bu 6 haneli şifre yıl boyu geçerlidir. Girişte Ad Soyad ve 6 haneli şifreni yaz.</div>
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
                <div class="text-[10px] font-bold text-slate-500 uppercase">6 Haneli Giriş Şifren</div>
                <div class="text-2xl font-black tracking-widest text-teal-900">${escapeHtml(s.accessCode)}</div>
              </div>
              <div class="text-[10px] text-slate-600 truncate"><strong>Giriş Adresi:</strong> ${escapeHtml(studentSiteUrl)}</div>
            </div>`).join("")}
        </div>
      </div>`;
    triggerPrintHtml(html);
  });

  // Tek Tıkla Eski (Harfli/Tireli) Kodları 6 Haneli Rakama Çevirme (Hız korumalı + Veri Kayıpsız)
  root.querySelector("#btn-migrate-legacy-6digit")?.addEventListener("click", async () => {
    if (!activeLegacyTargets.length) return;
    const scopeLabel = stuClassFilter === "ALL" ? "tüm sınıflardaki" : `${stuClassFilter} sınıfındaki`;
    const onay = confirm(
      `${scopeLabel} eski formatlı (harfli/tireli) ${activeLegacyTargets.length} aktif öğrencinin şifresi 6 HANELİ SADECE RAKAM olarak güncellenecek.\n\n` +
      `• Zaten 6 haneli olanlara dokunulmaz.\n` +
      `• Sınav sonuçları, Bilgi Kalesi kupaları/maçları, yoklama ve çalışma paketleri KORUNACAK.\n` +
      `• Firebase limitine takılmamak için yavaş ve güvenli ilerler; limit dolarsa otomatik durur.\n\nBaşlatılsın mı?`
    );
    if (!onay) return;
    await runSafeBatchCodeMigration(activeLegacyTargets, existingCodes, "Eski kod dönüşümü");
  });

  // Veri Kayıpsız Sınıf Kodlarını Yenileme
  root.querySelector("#btn-regenerate-codes").addEventListener("click", async () => {
    if (stuClassFilter === "ALL") {
      showToast("Toplu sınıf yenilemek için önce tek bir sınıf seçin (veya tablodan öğrenci işaretleyip üstten yenileyin).", "warn");
      return;
    }
    const targets = adminState.students.filter((s) => s.classId === stuClassFilter && s.active !== false);
    if (!targets.length) {
      showToast(`${stuClassFilter} sınıfında aktif öğrenci bulunamadı.`, "warn");
      return;
    }
    const onay = confirm(
      `${stuClassFilter} sınıfındaki ${targets.length} aktif öğrencinin şifreleri 6 HANELİ RAKAM olarak YENİLENECEK.\n\n` +
      `• Eski şifreler anında geçersiz olacak.\n` +
      `• Geçmiş sınav sonuçları, Bilgi Kalesi kupaları/maçları ve yoklama kayıtları KORUNACAK.\n\nDevam edilsin mi?`
    );
    if (!onay) return;
    await runSafeBatchCodeMigration(targets, existingCodes, stuClassFilter);
  });
}
