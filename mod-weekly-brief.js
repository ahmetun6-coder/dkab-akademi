import {
  adminState, CLASSES, db, doc, setDoc, deleteDoc, serverTimestamp,
  loadAllAdminData, escapeHtml, setLoading, showToast, getGradeFromClass, getGradesFromClasses
} from "./admin-core.js";

const SAMPLE_WEEK_1 = {
  weekId: "hafta-01-namaz-rekatlari-cemaat",
  weekNumber: 1,
  title: "Namazın Kılınışı: Rekâtlar ve Cemaatle Namaz",
  outcomeCode: "5.2.2",
  classes: ["5/A", "5/B", "5/C"],
  published: true,
  spotlightByClass: {
    "5/A": { enabled: false, name: "", reason: "" },
    "5/B": { enabled: false, name: "", reason: "" },
    "5/C": { enabled: false, name: "", reason: "" },
    "5/D": { enabled: false, name: "", reason: "" }
  },
  quotes: {
    ayet: {
      text: "Ey iman edenler! Cuma günü namaz için çağrı yapıldığı zaman, hemen Allah’ın zikrine koşun ve alışverişi bırakın. Eğer bilirseniz bu sizin için daha hayırlıdır.",
      source: "Cum’a suresi, 9. ayet"
    },
    hadis: {
      text: "Cemaatle kılınan namaz, tek başına kılınan namazdan yirmi yedi kat daha faziletlidir.",
      source: "Hz. Muhammed (s.a.v.)"
    },
    alim: {
      text: "Namaz, kalbin Allah’a yönelişidir; cemaat ise müminlerin aynı kıblede gönül birliği kurmasıdır.",
      source: "İmam Gazâlî (Özet)"
    }
  },
  rekatTable: [
    { vakit: "Sabah", ilkSunnet: "2", farz: "2", sonSunnet: "-", vacip: "-", toplam: "4" },
    { vakit: "Öğle", ilkSunnet: "4", farz: "4", sonSunnet: "2", vacip: "-", toplam: "10" },
    { vakit: "İkindi", ilkSunnet: "4", farz: "4", sonSunnet: "-", vacip: "-", toplam: "8" },
    { vakit: "Akşam", ilkSunnet: "-", farz: "3", sonSunnet: "2", vacip: "-", toplam: "5" },
    { vakit: "Yatsı", ilkSunnet: "4", farz: "4", sonSunnet: "2", vacip: "3", toplam: "10+3" }
  ],
  branches: [
    {
      id: "dal-1",
      title: "1. Temel Kavramlar ve Rekâtlar",
      items: [
        "Cemaat: Namazda imama uymak üzere bir araya gelen insan topluluğudur.",
        "Teravih: Ramazan ayında yatsının son sünnetinden sonra, vitirden önce kılınan sünnet namazdır.",
        "Vitir: Yatsıdan sonra kılınan 3 rekâtlık vacip namazdır.",
        "Cuma: Öğle vaktinde şartları taşıyan Müslüman erkeklere cemaatle farz olan 10 rekâtlık namazdır.",
        "Bayram: Ramazan ve Kurban Bayramlarının ilk günü, güneş doğduktan en az 45 dk sonra cemaatle kılınır.",
        "Cenaze: Vefat eden Müslümanlara dua için kılınan, bir kısmın kılmasıyla sorumluluğun düştüğü namazdır."
      ]
    },
    {
      id: "dal-2",
      title: "2. Kılınış Adımları ve Özel Farklar",
      items: [
        "Farz namazların 3. ve 4. rekâtlarında Fatiha’dan sonra ek sure/ayet okunmaz.",
        "Sünnet namazların 3. ve 4. rekâtlarında Fatiha’dan sonra ek sure/ayet okunur.",
        "İkindi ve yatsının 4 rekâtlık ilk sünnetinde ilk oturuşta Salli-Barik, 3. rekâta kalkınca Sübhaneke okunur.",
        "Vitir namazının 3. rekâtında Fatiha ve ek sure sonrası tekrar tekbir alınıp eller bağlanır ve Kunut duaları okunur.",
        "Cuma akışı: 4 ilk sünnet → iç ezan → hutbe → kamet → 2 farz → 4 son sünnet."
      ]
    },
    {
      id: "dal-3",
      title: "3. Karıştırılan Noktalar (Dikkat!)",
      items: [
        "Hutbe Cuma namazında farzdan ÖNCE, Bayram namazında ise namazdan SONRA okunur.",
        "Cuma ve Bayram namazlarında cemaat zorunludur; vakit namazları tek başına da kılınabilir ama cemaatle 27 kat faziletlidir.",
        "Cenaze namazı rükû ve secde olmadan, sadece kıyamda (ayakta) kılınan tek namazdır.",
        "Teravih namazı vitirden sonra değil, yatsının son sünnetinden sonra ve vitirden ÖNCE kılınır."
      ]
    },
    {
      id: "dal-4",
      title: "4. Günlük Hayat ve 1 Dakikalık Tekrar",
      items: [
        "Rekât şifresi: Sabah 4 • Öğle 10 • İkindi 8 • Akşam 5 • Yatsı 10+3 (Vitir).",
        "Cuma ezanında işi ve alışverişi bırakıp camide buluşmak haftalık birlik bilincidir.",
        "Bayram namazı sonrası bayramlaşmak sevinci, cenaze namazı ise hüzünde dayanışmayı paylaşmaktır.",
        "Aynı rekâtlı namazların kılınışları aynıdır; onları birbirinden ayıran niyettir."
      ]
    }
  ]
};

function findLatestBriefForClass(briefs, classId) {
  const publishedMatch = briefs.find((b) => b.published && Array.isArray(b.classes) && b.classes.includes(classId));
  if (publishedMatch) return publishedMatch;
  return briefs.find((b) => Array.isArray(b.classes) && b.classes.includes(classId)) || null;
}

function classSafeId(cls) {
  return String(cls || "").replace(/[^A-Za-z0-9]/g, "_");
}

export function renderWeeklyBriefModule(root) {
  const briefs = adminState.weeklyBriefs || [];

  root.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="text-2xl font-black text-slate-900">Haftalık Konu Kartı & Haftanın Öğrencisi</h2>
        <p class="text-xs sm:text-sm text-slate-500 font-semibold">Haftanın Öğrencisini konu içeriğine dokunmadan şube şube istediğiniz gün güncelleyebilirsiniz.</p>
      </div>
      <button id="btn-load-sample-w1" type="button" class="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-extrabold text-xs sm:text-sm shadow">✨ 1. Hafta Hazır İçeriğini Doldur</button>
    </div>

    <!-- BAĞIMSIZ HIZLI HAFTANIN ÖĞRENCİSİ PANELİ -->
    <section class="bg-white rounded-3xl p-5 sm:p-6 border-2 border-amber-300 shadow-sm space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="font-black text-amber-950 text-base sm:text-lg">🌟 Hızlı Haftanın Öğrencisi Seçimi (Şubeye Özel)</h3>
          <p class="text-xs text-amber-800 font-semibold">JSON içeriğini tekrar yüklemeden, sadece seçtiğiniz şubenin Haftanın Öğrencisini anında kaydedin. Diğer şubeler ve konu özeti aynen korunur.</p>
        </div>
        <button id="btn-save-all-spotlights" type="button" class="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-black text-xs shadow">💾 Tüm Değişiklikleri Kaydet</button>
      </div>

      <div class="space-y-2">
        ${CLASSES.map((c) => {
          const targetBrief = findLatestBriefForClass(briefs, c);
          const curSpot = targetBrief?.spotlightByClass?.[c] || {};
          const clsStudents = adminState.students
            .filter((s) => s.classId === c && s.active !== false)
            .sort((a, b) => (a.fullName || "").localeCompare(b.fullName || "", "tr"));
          const curName = (curSpot.name || "").trim();
          const hasCurInList = clsStudents.some((s) => (s.fullName || "").trim() === curName);

          return `
            <div class="p-3 rounded-2xl border ${curSpot.enabled && curName ? "bg-amber-50/70 border-amber-300" : "bg-slate-50/70 border-slate-200"} flex flex-col lg:flex-row lg:items-center gap-2 text-xs">
              <div class="flex items-center justify-between lg:w-44 shrink-0 gap-2">
                <span class="px-2.5 py-1 rounded-lg bg-teal-700 text-white font-black">${escapeHtml(c)}</span>
                <span class="text-[11px] font-bold ${targetBrief ? "text-slate-600" : "text-rose-600"} truncate" title="${escapeHtml(targetBrief ? targetBrief.title : "Bu şubeye ait haftalık içerik yok")}">
                  ${targetBrief ? `H${targetBrief.weekNumber || "-"} • ${escapeHtml(targetBrief.title)}` : "⚠️ Haftalık içerik yok"}
                </span>
              </div>

              <div class="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select data-qspot-name="${escapeHtml(c)}" ${!targetBrief ? "disabled" : ""}
                  class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-bold text-slate-900 disabled:bg-slate-100 disabled:text-slate-400 cursor-pointer">
                  <option value="">-- Öğrenci Seçin (${clsStudents.length}) --</option>
                  ${curName && !hasCurInList ? `<option value="${escapeHtml(curName)}" selected>${escapeHtml(curName)} (Kayıtlı)</option>` : ""}
                  ${clsStudents.map((s) => {
                    const nm = (s.fullName || "").trim();
                    const lbl = s.schoolNo ? `${nm} (${s.schoolNo})` : nm;
                    return `<option value="${escapeHtml(nm)}" ${nm === curName ? "selected" : ""}>${escapeHtml(lbl)}</option>`;
                  }).join("")}
                </select>
                <input type="text" data-qspot-reason="${escapeHtml(c)}" value="${escapeHtml(curSpot.reason || "")}" ${!targetBrief ? "disabled" : ""}
                  placeholder="Gerekçe (örn: Derse aktif katılım ve özenli ödev)"
                  class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold text-slate-700 disabled:bg-slate-100 disabled:text-slate-400" />
              </div>

              <div class="flex items-center gap-1.5 shrink-0">
                <button type="button" data-save-one-spot="${escapeHtml(c)}" ${!targetBrief ? "disabled" : ""}
                  class="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white font-black text-xs transition">
                  💾 Kaydet
                </button>
                ${curSpot.enabled && curSpot.name ? `
                  <button type="button" data-clear-one-spot="${escapeHtml(c)}" title="Rozeti Kaldır"
                    class="px-2.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-black text-xs transition">✕</button>` : ""}
              </div>
            </div>`;
        }).join("")}
      </div>
    </section>

    <!-- HAFTALIK KONU İÇERİĞİ EKLE / DÜZENLE (JSON) -->
    <section class="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
      <h3 class="font-black text-slate-900 text-base">📝 Haftalık Konu İçeriği Ekle / Düzenle (JSON)</h3>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div class="space-y-2">
          <label class="block text-xs font-black text-slate-700">İçerik JSON Verisi</label>
          <textarea id="wb-json-input" rows="10" placeholder="Yukarıdaki '1. Hafta Hazır İçeriğini Doldur' butonuna basabilir veya kendi JSON verinizi yapıştırabilirsiniz."
            class="w-full p-3 rounded-2xl border-2 border-slate-200 focus:border-teal-600 focus:outline-none text-xs font-mono"></textarea>
        </div>
        <div class="space-y-3 flex flex-col justify-between">
          <div class="space-y-2">
            <div class="text-xs font-black text-slate-700">Hangi Sınıflarda Görünsün?</div>
            <div class="flex flex-wrap gap-1.5">
              ${getGradesFromClasses().map((g) => `
                <button type="button" data-wb-quick-grade="${escapeHtml(g)}" class="px-2.5 py-1 rounded-lg bg-teal-100 hover:bg-teal-200 text-teal-900 font-black text-[11px]">🎯 Sadece ${escapeHtml(g)}. Sınıflar</button>
              `).join("")}
              <button type="button" data-wb-quick-grade="ALL" class="px-2.5 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold text-[11px]">Tümünü Seç</button>
              <button type="button" data-wb-quick-grade="NONE" class="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px]">Temizle</button>
            </div>
            <div class="flex flex-wrap gap-2 pt-1">
              ${CLASSES.map((c) => `
                <label class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-extrabold cursor-pointer">
                  <input type="checkbox" class="wb-cls-chk accent-teal-700" value="${escapeHtml(c)}" checked />
                  <span>${escapeHtml(c)}</span>
                </label>`).join("")}
            </div>
            <div class="p-3 rounded-xl bg-teal-50/70 border border-teal-200 text-[11px] font-semibold text-teal-900">
              💡 Konu içeriğini yayınladıktan sonra <strong>Haftanın Öğrencisi</strong> seçimlerini üstteki sarı panelden her şube için ayrı ayrı ve istediğiniz gün yapabilirsiniz.
            </div>
          </div>

          <button id="btn-save-wb" type="button" class="w-full py-3 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white font-black text-sm shadow">🚀 Haftalık İçeriği Yayınla</button>
        </div>
      </div>
    </section>

    <section class="space-y-3">
      <h3 class="font-black text-slate-900 text-lg">Yayınlanan Haftalık İçerikler (${briefs.length})</h3>
      ${briefs.length === 0 ? `
        <div class="bg-white rounded-3xl p-8 text-center border border-slate-200 text-slate-500 font-bold text-sm">
          Henüz haftalık konu kartı yayınlanmadı. Yukarıdan <strong>1. Hafta Hazır İçeriğini Doldur</strong> butonuna basıp hemen yayınlayabilirsiniz.
        </div>
      ` : `
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          ${briefs.map((b) => {
            const activeSpots = Object.entries(b.spotlightByClass || {})
              .filter(([, v]) => v && v.enabled && v.name)
              .map(([cls, v]) => `${cls}: ${v.name}`);
            return `
              <div class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-3">
                <div class="flex items-center justify-between gap-2">
                  <span class="px-2.5 py-1 rounded-full bg-teal-50 text-teal-800 text-xs font-black">Hafta ${b.weekNumber || "-"} • ${escapeHtml(b.outcomeCode || "")}</span>
                  <span class="px-2.5 py-1 rounded-full text-xs font-black ${b.published ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600"}">${b.published ? "● Yayında" : "○ Gizli"}</span>
                </div>
                <h4 class="font-black text-slate-900">${escapeHtml(b.title)}</h4>
                <div class="text-xs font-bold text-slate-500">Sınıflar: ${(b.classes || []).join(", ")}</div>
                ${activeSpots.length ? `<div class="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5">🌟 ${activeSpots.map((s) => escapeHtml(s)).join(" • ")}</div>` : ""}
                <div class="flex gap-2 pt-2 border-t border-slate-100">
                  <button type="button" data-edit-wb="${escapeHtml(b.id)}" class="flex-1 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-extrabold text-xs">Düzenle</button>
                  <button type="button" data-toggle-wb="${escapeHtml(b.id)}" class="flex-1 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 font-extrabold text-xs">${b.published ? "Gizle" : "Yayınla"}</button>
                  <button type="button" data-del-wb="${escapeHtml(b.id)}" class="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-extrabold text-xs">Sil</button>
                </div>
              </div>`;
          }).join("")}
        </div>`}
    </section>
  `;

  // Tek bir şubenin Haftanın Öğrencisini bağımsız kaydet
  async function saveSpotlightForClass(cls, clearIt = false) {
    const targetBrief = findLatestBriefForClass(briefs, cls);
    if (!targetBrief) {
      showToast(`${cls} için önce bir haftalık konu içeriği yayınlamalısınız.`, "warn");
      return;
    }
    const nameInp = root.querySelector(`[data-qspot-name="${cls}"]`);
    const reasonInp = root.querySelector(`[data-qspot-reason="${cls}"]`);
    const name = clearIt ? "" : (nameInp?.value || "").trim();
    const reason = clearIt ? "" : (reasonInp?.value || "").trim();

    setLoading(true, `${cls} Haftanın Öğrencisi güncelleniyor...`);
    try {
      const nextSpotlight = {
        ...(targetBrief.spotlightByClass || {}),
        [cls]: { enabled: Boolean(name), name, reason }
      };
      await setDoc(doc(db, "weeklyBriefs", targetBrief.id), {
        spotlightByClass: nextSpotlight,
        updatedAt: serverTimestamp()
      }, { merge: true });
      await loadAllAdminData();
      showToast(name ? `🌟 ${cls} Haftanın Öğrencisi kaydedildi: ${name}` : `${cls} Haftanın Öğrencisi rozeti kaldırıldı.`);
    } catch (err) {
      showToast("Kayıt hatası: " + err.message, "err");
    } finally {
      setLoading(false);
    }
  }

  root.querySelectorAll("[data-save-one-spot]").forEach((btn) => {
    btn.addEventListener("click", () => saveSpotlightForClass(btn.dataset.saveOneSpot, false));
  });

  root.querySelectorAll("[data-clear-one-spot]").forEach((btn) => {
    btn.addEventListener("click", () => saveSpotlightForClass(btn.dataset.clearOneSpot, true));
  });

  // Tüm şubelerin Haftanın Öğrencisi alanlarını ilgili haftalık içeriklere toplu kaydet
  root.querySelector("#btn-save-all-spotlights")?.addEventListener("click", async () => {
    const groupedByBrief = new Map();
    CLASSES.forEach((cls) => {
      const targetBrief = findLatestBriefForClass(briefs, cls);
      if (!targetBrief) return;
      if (!groupedByBrief.has(targetBrief.id)) {
        groupedByBrief.set(targetBrief.id, { ...(targetBrief.spotlightByClass || {}) });
      }
      const name = (root.querySelector(`[data-qspot-name="${cls}"]`)?.value || "").trim();
      const reason = (root.querySelector(`[data-qspot-reason="${cls}"]`)?.value || "").trim();
      groupedByBrief.get(targetBrief.id)[cls] = { enabled: Boolean(name), name, reason };
    });

    if (!groupedByBrief.size) {
      showToast("Güncellenecek yayınlanmış haftalık içerik bulunamadı.", "warn");
      return;
    }

    setLoading(true, "Tüm şubelerin Haftanın Öğrencisi bilgileri kaydediliyor...");
    try {
      for (const [briefId, spotMap] of groupedByBrief.entries()) {
        await setDoc(doc(db, "weeklyBriefs", briefId), {
          spotlightByClass: spotMap,
          updatedAt: serverTimestamp()
        }, { merge: true });
      }
      await loadAllAdminData();
      showToast("🌟 Tüm şubelerin Haftanın Öğrencisi bilgileri güncellendi!");
    } catch (err) {
      showToast("Kayıt hatası: " + err.message, "err");
    } finally {
      setLoading(false);
    }
  });

  function fillForm(obj) {
    root.querySelector("#wb-json-input").value = JSON.stringify(obj, null, 2);
    const clsSet = new Set(obj.classes || CLASSES);
    root.querySelectorAll(".wb-cls-chk").forEach((chk) => { chk.checked = clsSet.has(chk.value); });
  }

  root.querySelectorAll("[data-wb-quick-grade]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const g = btn.dataset.wbQuickGrade;
      root.querySelectorAll(".wb-cls-chk").forEach((chk) => {
        chk.checked = g === "ALL" ? true : g === "NONE" ? false : getGradeFromClass(chk.value) === g;
      });
    });
  });

  root.querySelector("#btn-load-sample-w1").addEventListener("click", () => {
    fillForm(SAMPLE_WEEK_1);
    showToast("1. Hafta (Namaz Rekâtları ve Cemaat) içeriği dolduruldu. Yayınla butonuna basabilirsiniz.");
  });

  root.querySelector("#btn-save-wb").addEventListener("click", async () => {
    try {
      const raw = root.querySelector("#wb-json-input").value.trim();
      if (!raw) { showToast("Lütfen önce JSON içeriğini doldurun.", "warn"); return; }
      const obj = JSON.parse(raw);
      const weekId = obj.weekId || `hafta-${Date.now()}`;
      const selectedClasses = [...root.querySelectorAll(".wb-cls-chk:checked")].map((c) => c.value);
      if (!selectedClasses.length) { showToast("En az bir sınıf seçmelisiniz.", "warn"); return; }

      // Eğer aynı weekId güncelleniyorsa mevcut Haftanın Öğrencisi seçimlerini koru
      const existingBrief = briefs.find((b) => b.id === weekId);
      const mergedSpotlight = {
        ...(obj.spotlightByClass || {}),
        ...(existingBrief?.spotlightByClass || {})
      };

      setLoading(true, "Haftalık konu kartı yayınlanıyor...");
      await setDoc(doc(db, "weeklyBriefs", weekId), {
        ...obj,
        weekId,
        classes: selectedClasses,
        spotlightByClass: mergedSpotlight,
        published: true,
        updatedAt: serverTimestamp()
      });
      await loadAllAdminData();
      showToast("Haftalık konu kartı başarıyla yayınlandı!");
    } catch (err) {
      showToast("Hata: " + err.message, "err");
    } finally {
      setLoading(false);
    }
  });

  root.querySelectorAll("[data-edit-wb]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const found = briefs.find((x) => x.id === btn.dataset.editWb);
      if (found) {
        const copy = { ...found };
        delete copy.id; delete copy.updatedAt;
        fillForm(copy);
        root.querySelector("#wb-json-input")?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    });
  });

  root.querySelectorAll("[data-toggle-wb]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const found = briefs.find((x) => x.id === btn.dataset.toggleWb);
      if (!found) return;
      setLoading(true, "Durum güncelleniyor...");
      try {
        await setDoc(doc(db, "weeklyBriefs", found.id), { published: !found.published, updatedAt: serverTimestamp() }, { merge: true });
        await loadAllAdminData();
        showToast(found.published ? "İçerik gizlendi." : "İçerik yayınlandı.");
      } catch (err) { showToast(err.message, "err"); } finally { setLoading(false); }
    });
  });

  root.querySelectorAll("[data-del-wb]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Bu haftalık içeriği silmek istediğinize emin misiniz?")) return;
      setLoading(true, "Siliniyor...");
      try {
        await deleteDoc(doc(db, "weeklyBriefs", btn.dataset.delWb));
        await loadAllAdminData();
        showToast("İçerik silindi.");
      } catch (err) { showToast(err.message, "err"); } finally { setLoading(false); }
    });
  });
}
