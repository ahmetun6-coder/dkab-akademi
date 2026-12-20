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

export function renderWeeklyBriefModule(root) {
  const briefs = adminState.weeklyBriefs || [];

  root.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="text-2xl font-black text-slate-900">Haftalık Konu Kartı & Haftanın Öğrencisi</h2>
        <p class="text-xs sm:text-sm text-slate-500 font-semibold">Öğrenci ekranında açılır-kapanır (akordiyon) şık konu özeti, ayet/hadis/âlim sözü ve şubeye özel Haftanın Öğrencisi rozetini yönetin.</p>
      </div>
      <button id="btn-load-sample-w1" type="button" class="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-extrabold text-xs sm:text-sm shadow">✨ 1. Hafta Hazır İçeriğini Doldur</button>
    </div>

    <section class="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
      <h3 class="font-black text-slate-900 text-base">📝 Haftalık İçerik Ekle / Düzenle (JSON)</h3>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div class="space-y-2">
          <label class="block text-xs font-black text-slate-700">İçerik JSON Verisi</label>
          <textarea id="wb-json-input" rows="10" placeholder="Yukarıdaki '1. Hafta Hazır İçeriğini Doldur' butonuna basabilir veya kendi JSON verinizi yapıştırabilirsiniz."
            class="w-full p-3 rounded-2xl border-2 border-slate-200 focus:border-teal-600 focus:outline-none text-xs font-mono"></textarea>
        </div>
        <div class="space-y-3">
          <div>
            <div class="text-xs font-black text-slate-700 mb-1.5">Hangi Sınıflarda Görünsün?</div>
            <div class="flex flex-wrap gap-1.5 mb-2">
              ${getGradesFromClasses().map((g) => `
                <button type="button" data-wb-quick-grade="${escapeHtml(g)}" class="px-2.5 py-1 rounded-lg bg-teal-100 hover:bg-teal-200 text-teal-900 font-black text-[11px]">🎯 Sadece ${escapeHtml(g)}. Sınıflar</button>
              `).join("")}
              <button type="button" data-wb-quick-grade="ALL" class="px-2.5 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold text-[11px]">Tümünü Seç</button>
              <button type="button" data-wb-quick-grade="NONE" class="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px]">Temizle</button>
            </div>
            <div class="flex flex-wrap gap-2">
              ${CLASSES.map((c) => `
                <label class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-extrabold cursor-pointer">
                  <input type="checkbox" class="wb-cls-chk accent-teal-700" value="${escapeHtml(c)}" checked />
                  <span>${escapeHtml(c)}</span>
                </label>`).join("")}
            </div>
          </div>

          <div class="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-2">
            <div class="text-xs font-black text-amber-900">🌟 Haftanın Öğrencisi (Şubeye Özel - İsteğe Bağlı)</div>
            <p class="text-[11px] text-amber-800 font-semibold">Sadece ilgili şubenin kendi ekranında görünür. Boş bırakırsanız rozet gizli kalır.</p>
            <div class="grid grid-cols-1 gap-2">
              ${CLASSES.map((c) => `
                <div class="flex items-center gap-1.5 text-xs">
                  <span class="w-10 font-black text-teal-800">${escapeHtml(c)}</span>
                  <input type="text" data-spot-name="${escapeHtml(c)}" placeholder="Öğrenci Adı" class="flex-1 px-2.5 py-1.5 rounded-lg border border-amber-200 bg-white font-bold" />
                  <input type="text" data-spot-reason="${escapeHtml(c)}" placeholder="Gerekçe (örn: Düzenli ödev)" class="flex-1 px-2.5 py-1.5 rounded-lg border border-amber-200 bg-white font-semibold" />
                </div>`).join("")}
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
          ${briefs.map((b) => `
            <div class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-3">
              <div class="flex items-center justify-between gap-2">
                <span class="px-2.5 py-1 rounded-full bg-teal-50 text-teal-800 text-xs font-black">Hafta ${b.weekNumber || "-"} • ${escapeHtml(b.outcomeCode || "")}</span>
                <span class="px-2.5 py-1 rounded-full text-xs font-black ${b.published ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600"}">${b.published ? "● Yayında" : "○ Gizli"}</span>
              </div>
              <h4 class="font-black text-slate-900">${escapeHtml(b.title)}</h4>
              <div class="text-xs font-bold text-slate-500">Sınıflar: ${(b.classes || []).join(", ")}</div>
              <div class="flex gap-2 pt-2 border-t border-slate-100">
                <button type="button" data-edit-wb="${escapeHtml(b.id)}" class="flex-1 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-extrabold text-xs">Düzenle</button>
                <button type="button" data-toggle-wb="${escapeHtml(b.id)}" class="flex-1 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 font-extrabold text-xs">${b.published ? "Gizle" : "Yayınla"}</button>
                <button type="button" data-del-wb="${escapeHtml(b.id)}" class="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-extrabold text-xs">Sil</button>
              </div>
            </div>`).join("")}
        </div>`}
    </section>
  `;

  function fillForm(obj) {
    root.querySelector("#wb-json-input").value = JSON.stringify(obj, null, 2);
    const clsSet = new Set(obj.classes || CLASSES);
    root.querySelectorAll(".wb-cls-chk").forEach((chk) => { chk.checked = clsSet.has(chk.value); });
    const spotMap = obj.spotlightByClass || {};
    CLASSES.forEach((c) => {
      const s = spotMap[c] || {};
      const nameInp = root.querySelector(`[data-spot-name="${c}"]`);
      const reasonInp = root.querySelector(`[data-spot-reason="${c}"]`);
      if (nameInp) nameInp.value = s.name || "";
      if (reasonInp) reasonInp.value = s.reason || "";
    });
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

      const spotlightByClass = {};
      CLASSES.forEach((c) => {
        const name = (root.querySelector(`[data-spot-name="${c}"]`)?.value || "").trim();
        const reason = (root.querySelector(`[data-spot-reason="${c}"]`)?.value || "").trim();
        spotlightByClass[c] = { enabled: Boolean(name), name, reason };
      });

      setLoading(true, "Haftalık konu kartı yayınlanıyor...");
      await setDoc(doc(db, "weeklyBriefs", weekId), {
        ...obj,
        weekId,
        classes: selectedClasses,
        spotlightByClass,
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
        window.scrollTo({ top: 0, behavior: "smooth" });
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
