import {
  adminState, CLASSES, db, doc, setDoc, updateDoc, deleteDoc, collection, getDocs, serverTimestamp,
  openModal, escapeHtml, setLoading, showToast, getLatestAttemptsForTest
} from "./admin-core.js";

let studyPacks = [];
let packProgressList = [];
let activeTab = "list"; // "list" | "create"
let editingPackId = null;
let draftSteps = [];
let selectedStudentUids = new Set();
let stuFilterClass = "ALL";

async function fetchStudyPackData() {
  try {
    const [pSnap, progSnap] = await Promise.all([
      getDocs(collection(db, "studyPacks")),
      getDocs(collection(db, "studyPackProgress")).catch(() => ({ docs: [] }))
    ]);
    studyPacks = pSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
    packProgressList = progSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err) {
    console.error("studyPacks load error:", err);
  }
}

export async function renderStudyPacksModule(root) {
  await fetchStudyPackData();
  renderView(root);
}

function renderView(root) {
  root.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="text-2xl font-black text-slate-900">🎯 Destekleme & Zenginleştirme Paketleri</h2>
        <p class="text-xs sm:text-sm text-slate-500 font-semibold">Öğrencilere tek bir paket içinde birden fazla görev (Özet + HTML Etkinlik + Test) atayın ve kimin tamamladığını canlı takip edin.</p>
      </div>
      <div class="flex gap-2 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-xs">
        <button type="button" data-sp-tab="list" class="px-4 py-2 rounded-xl text-xs font-extrabold ${activeTab === "list" ? "bg-teal-700 text-white" : "text-slate-700 hover:bg-slate-100"}">📦 Paketlerim (${studyPacks.length})</button>
        <button type="button" data-sp-tab="create" class="px-4 py-2 rounded-xl text-xs font-extrabold ${activeTab === "create" ? "bg-teal-700 text-white" : "text-slate-700 hover:bg-slate-100"}">➕ Yeni Paket Oluştur</button>
      </div>
    </div>
    <div id="sp-body"></div>
  `;

  root.querySelectorAll("[data-sp-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeTab = btn.dataset.spTab;
      if (activeTab === "create" && !editingPackId) {
        draftSteps = [];
        selectedStudentUids = new Set();
      }
      renderView(root);
    });
  });

  const body = root.querySelector("#sp-body");
  if (activeTab === "create") renderCreateTab(body, root);
  else renderListTab(body, root);
}

function renderListTab(container, root) {
  if (!studyPacks.length) {
    container.innerHTML = `
      <div class="bg-white rounded-3xl p-8 text-center border border-slate-200 space-y-3">
        <div class="text-4xl">🎯</div>
        <div class="font-black text-slate-900 text-lg">Henüz Destekleme veya Zenginleştirme Paketi Yok</div>
        <p class="text-xs text-slate-500 font-semibold max-w-md mx-auto">Test sonuçlarına göre zorlanan öğrencilere Destekleme, başarılı öğrencilere Zenginleştirme çalışma paketi (Özet + HTML Oyun + Test) atayabilirsiniz.</p>
        <button id="btn-sp-empty-new" type="button" class="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-black text-sm shadow">➕ İlk Paketi Oluştur</button>
      </div>`;
    container.querySelector("#btn-sp-empty-new")?.addEventListener("click", () => {
      editingPackId = null; draftSteps = []; selectedStudentUids = new Set(); activeTab = "create"; renderView(root);
    });
    return;
  }

  container.innerHTML = `
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      ${studyPacks.map((p) => {
        const isEnrich = p.type === "enrichment";
        const targets = p.targetStudentUids || [];
        const totalSteps = (p.steps || []).length;
        const progs = packProgressList.filter((pr) => pr.packId === p.id);
        const completedCount = targets.filter((uid) => {
          const pr = progs.find((x) => x.studentUid === uid);
          return pr && (pr.completedStepIds || []).length >= totalSteps && totalSteps > 0;
        }).length;

        return `
          <div class="bg-white rounded-3xl p-5 border-2 ${isEnrich ? "border-indigo-200" : "border-amber-200"} shadow-sm flex flex-col justify-between gap-4">
            <div class="space-y-2">
              <div class="flex items-center justify-between gap-2">
                <span class="px-2.5 py-1 rounded-full text-xs font-black ${isEnrich ? "bg-indigo-100 text-indigo-800" : "bg-amber-100 text-amber-900"}">
                  ${isEnrich ? "🚀 Zenginleştirme Paketi" : "🛠️ Destekleme Paketi"}
                </span>
                <span class="px-2.5 py-1 rounded-full text-xs font-black ${p.published ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600"}">
                  ${p.published ? "● Yayında" : "○ Gizli"}
                </span>
              </div>
              <h3 class="text-lg font-black text-slate-900">${escapeHtml(p.title)}</h3>
              ${p.description ? `<p class="text-xs text-slate-500 font-semibold">${escapeHtml(p.description)}</p>` : ""}
              <div class="flex flex-wrap gap-1.5 text-xs font-bold pt-1">
                <span class="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700">📋 ${totalSteps} Adım</span>
                <span class="px-2.5 py-1 rounded-lg bg-teal-50 text-teal-800">👩‍🎓 ${targets.length} Öğrenci</span>
                <span class="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800">✅ ${completedCount}/${targets.length} Bitirdi</span>
              </div>
            </div>
            <div class="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
              <button type="button" data-sp-track="${escapeHtml(p.id)}" class="flex-1 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-black text-xs">📊 Kimler Bitirdi?</button>
              <button type="button" data-sp-edit="${escapeHtml(p.id)}" class="px-3 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-extrabold text-xs">Düzenle</button>
              <button type="button" data-sp-toggle="${escapeHtml(p.id)}" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-extrabold text-xs">${p.published ? "Gizle" : "Yayınla"}</button>
              <button type="button" data-sp-del="${escapeHtml(p.id)}" class="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-extrabold text-xs">Sil</button>
            </div>
          </div>`;
      }).join("")}
    </div>
  `;

  container.querySelectorAll("[data-sp-track]").forEach((btn) => {
    btn.addEventListener("click", () => openProgressModal(btn.dataset.spTrack));
  });

  container.querySelectorAll("[data-sp-edit]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = studyPacks.find((x) => x.id === btn.dataset.spEdit);
      if (!p) return;
      editingPackId = p.id;
      draftSteps = (p.steps || []).map((s) => ({ ...s }));
      selectedStudentUids = new Set(p.targetStudentUids || []);
      activeTab = "create";
      renderView(root);
    });
  });

  container.querySelectorAll("[data-sp-toggle]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const p = studyPacks.find((x) => x.id === btn.dataset.spToggle);
      if (!p) return;
      setLoading(true, "Güncelleniyor...");
      try {
        await updateDoc(doc(db, "studyPacks", p.id), { published: !p.published });
        await fetchStudyPackData();
        showToast(p.published ? "Paket gizlendi." : "Paket yayınlandı.");
        renderView(root);
      } catch (err) { showToast(err.message, "err"); } finally { setLoading(false); }
    });
  });

  container.querySelectorAll("[data-sp-del]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Bu çalışma paketini silmek istediğinize emin misiniz?")) return;
      setLoading(true, "Siliniyor...");
      try {
        await deleteDoc(doc(db, "studyPacks", btn.dataset.spDel));
        await fetchStudyPackData();
        showToast("Paket silindi.");
        renderView(root);
      } catch (err) { showToast(err.message, "err"); } finally { setLoading(false); }
    });
  });
}

function openProgressModal(packId) {
  const p = studyPacks.find((x) => x.id === packId);
  if (!p) return;
  const targets = p.targetStudentUids || [];
  const totalSteps = (p.steps || []).length;
  const progs = packProgressList.filter((pr) => pr.packId === p.id);

  const rows = targets.map((uid) => {
    const stu = adminState.students.find((s) => s.uid === uid) || { fullName: "Bilinmeyen Öğrenci", classId: "-" };
    const pr = progs.find((x) => x.studentUid === uid);
    const done = pr ? (pr.completedStepIds || []).length : 0;
    const finished = totalSteps > 0 && done >= totalSteps;
    return { stu, done, finished };
  }).sort((a, b) => (b.done - a.done) || a.stu.fullName.localeCompare(b.stu.fullName, "tr"));

  const html = `
    <div class="space-y-4">
      <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700">
        Toplam <strong>${totalSteps}</strong> görev adımı • <strong>${rows.filter((r) => r.finished).length} / ${rows.length}</strong> öğrenci paketi tamamladı.
      </div>
      <div class="overflow-x-auto">
        <table class="w-full text-xs sm:text-sm">
          <thead><tr class="border-b-2 text-left text-slate-500"><th class="py-2">Sınıf</th><th class="py-2">Öğrenci</th><th class="py-2 text-center">İlerleme</th><th class="py-2 text-right">Durum</th></tr></thead>
          <tbody class="divide-y divide-slate-100">
            ${rows.map((r) => `
              <tr>
                <td class="py-2 font-black text-teal-800">${escapeHtml(r.stu.classId)}</td>
                <td class="py-2 font-extrabold text-slate-900">${escapeHtml(r.stu.fullName)}</td>
                <td class="py-2 text-center font-bold">${r.done} / ${totalSteps}</td>
                <td class="py-2 text-right">
                  ${r.finished
                    ? `<span class="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-black text-[11px]">✓ Tamamladı</span>`
                    : r.done > 0
                      ? `<span class="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 font-black text-[11px]">⏳ Devam Ediyor</span>`
                      : `<span class="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-500 font-bold text-[11px]">○ Başlamadı</span>`}
                </td>
              </tr>`).join("")}
          </tbody>
        </table>
      </div>
    </div>`;
  openModal(`Paket Takibi – ${p.title}`, html);
}

function renderCreateTab(container, root) {
  const editing = editingPackId ? studyPacks.find((x) => x.id === editingPackId) : null;
  const activeStudents = adminState.students.filter((s) => s.active !== false);
  const filteredStudents = activeStudents.filter((s) => stuFilterClass === "ALL" || s.classId === stuFilterClass);

  container.innerHTML = `
    <div class="space-y-5">
      <!-- 1. PAKET BİLGİLERİ -->
      <section class="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
        <h3 class="font-black text-slate-900 text-base">${editing ? "✏️ Paketi Düzenle" : "1. Paket Bilgileri"}</h3>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label class="block text-xs font-black text-slate-600 mb-1">Paket Türü</label>
            <select id="sp-type" class="w-full px-3.5 py-2.5 rounded-xl border-2 border-slate-200 font-black text-sm">
              <option value="support" ${editing?.type !== "enrichment" ? "selected" : ""}>🛠️ Destekleme (Telafi / Pekiştirme)</option>
              <option value="enrichment" ${editing?.type === "enrichment" ? "selected" : ""}>🚀 Zenginleştirme (İleri Düzey)</option>
            </select>
          </div>
          <div class="md:col-span-2">
            <label class="block text-xs font-black text-slate-600 mb-1">Paket Başlığı</label>
            <input id="sp-title" type="text" value="${escapeHtml(editing?.title || "")}" placeholder="Örn: 2. Ünite Namaz Destekleme Paketi"
              class="w-full px-3.5 py-2.5 rounded-xl border-2 border-slate-200 font-bold text-sm" />
          </div>
        </div>
        <div>
          <label class="block text-xs font-black text-slate-600 mb-1">Kısa Açıklama / Öğrenciye Mesaj (İsteğe Bağlı)</label>
          <input id="sp-desc" type="text" value="${escapeHtml(editing?.description || "")}" placeholder="Örn: Önce özeti oku, sonra oyunu oyna ve en son pekiştirme testini çöz."
            class="w-full px-3.5 py-2 rounded-xl border-2 border-slate-200 font-semibold text-sm" />
        </div>
      </section>

      <!-- 2. GÖREV ZİNCİRİ (ÇOKLU MATERYAL EKLEME) -->
      <section class="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
        <h3 class="font-black text-slate-900 text-base">2. Paket İçeriği / Görev Adımları (Birden Fazla Ekleyebilirsiniz)</h3>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
          <!-- Adım A: Konu Özeti -->
          <div class="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-2">
            <div class="font-black text-xs text-emerald-900">📖 Konu Özeti / Not Ekle</div>
            <input id="st-sum-title" type="text" placeholder="Başlık (örn: Namaz Rekâtları Özeti)" class="w-full px-3 py-1.5 rounded-xl border border-emerald-200 bg-white text-xs font-bold" />
            <textarea id="st-sum-body" rows="3" placeholder="Kısa özet metnini buraya yazın..." class="w-full p-2.5 rounded-xl border border-emerald-200 bg-white text-xs font-semibold"></textarea>
            <button id="btn-add-sum" type="button" class="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs">+ Özeti Pakete Ekle</button>
          </div>

          <!-- Adım B: HTML Etkinlik / Link / PDF -->
          <div class="p-4 rounded-2xl bg-sky-50/70 border border-sky-200 space-y-2">
            <div class="font-black text-xs text-sky-900">🎮 HTML Etkinlik / Oyun / PDF Linki</div>
            <input id="st-lnk-title" type="text" placeholder="Başlık (örn: Namaz Macerası Oyunu)" class="w-full px-3 py-1.5 rounded-xl border border-sky-200 bg-white text-xs font-bold" />
            <input id="st-lnk-url" type="url" placeholder="https://... (GitHub/Netlify/Drive linki)" class="w-full px-3 py-1.5 rounded-xl border border-sky-200 bg-white text-xs font-semibold" />
            <button id="btn-add-lnk" type="button" class="w-full py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-black text-xs">+ Etkinlik Linkini Ekle</button>
          </div>

          <!-- Adım C: Pekiştirme Testi -->
          <div class="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-2">
            <div class="font-black text-xs text-indigo-900">📝 Pekiştirme Testi Bağla</div>
            <select id="st-test-id" class="w-full px-3 py-2 rounded-xl border border-indigo-200 bg-white text-xs font-bold">
              <option value="">Yayınlı testlerden seçin...</option>
              ${adminState.tests.map((t) => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.title)}</option>`).join("")}
            </select>
            <p class="text-[11px] text-indigo-700 font-semibold">Öğrenci bu adıma tıkladığında doğrudan ilgili testi çözer.</p>
            <button id="btn-add-test" type="button" class="w-full py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs">+ Testi Pakete Ekle</button>
          </div>
        </div>

        <div class="pt-2 border-t border-slate-100 space-y-2">
          <div class="font-black text-xs text-teal-800">Paketteki Görev Sırası (${draftSteps.length} Adım)</div>
          ${draftSteps.length === 0 ? `<div class="text-xs text-slate-400 font-bold py-3 text-center">Henüz materyal eklenmedi. Yukarıdan özet, HTML linki veya test ekleyin.</div>` : `
            <div class="space-y-2">
              ${draftSteps.map((st, idx) => `
                <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs">
                  <div class="min-w-0">
                    <span class="px-2 py-0.5 rounded bg-teal-100 text-teal-900 font-black mr-1.5">${idx + 1}. Adım</span>
                    <span class="font-black text-slate-900">${st.kind === "summary" ? "📖" : st.kind === "link" ? "🎮" : "📝"} ${escapeHtml(st.title)}</span>
                    ${st.url ? `<span class="text-sky-700 ml-1 truncate">(${escapeHtml(st.url)})</span>` : ""}
                  </div>
                  <button type="button" data-rm-step="${idx}" class="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 font-black shrink-0">✕</button>
                </div>`).join("")}
            </div>`}
        </div>
      </section>

      <!-- 3. HEDEF ÖĞRENCİ SEÇİMİ (OTOMATİK VEYA MANUEL) -->
      <section class="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-black text-slate-900 text-base">3. Hedef Öğrencileri Seç (${selectedStudentUids.size} Öğrenci Seçili)</h3>
          <button id="btn-sp-clear-stu" type="button" class="text-xs font-bold text-rose-600 hover:underline">Seçimi Temizle</button>
        </div>

        <!-- OTOMATİK SEÇİM ÇUBUĞU -->
        ${adminState.tests.length ? `
        <div class="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 flex flex-wrap items-center gap-2 text-xs">
          <span class="font-black text-amber-900">⚡ Teste Göre Otomatik Seç:</span>
          <select id="sp-auto-test" class="px-3 py-1.5 rounded-xl border border-amber-300 bg-white font-bold">
            ${adminState.tests.map((t) => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.title)}</option>`).join("")}
          </select>
          <select id="sp-auto-rule" class="px-3 py-1.5 rounded-xl border border-amber-300 bg-white font-bold">
            <option value="lt60">Destekleme: %60 Altı Alanlar</option>
            <option value="lt70">Destekleme: %70 Altı Alanlar</option>
            <option value="gte85">Zenginleştirme: %85 ve Üstü Alanlar</option>
            <option value="gte90">Zenginleştirme: %90 ve Üstü Alanlar</option>
          </select>
          <button id="btn-sp-auto-pick" type="button" class="px-4 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-black">Otomatik İşaretle</button>
        </div>` : ""}

        <div class="flex flex-wrap items-center gap-1.5">
          <button type="button" data-sp-cls="ALL" class="px-3 py-1.5 rounded-xl text-xs font-extrabold ${stuFilterClass === "ALL" ? "bg-teal-700 text-white" : "bg-slate-100 text-slate-700"}">Tümü</button>
          ${CLASSES.map((c) => `<button type="button" data-sp-cls="${escapeHtml(c)}" class="px-3 py-1.5 rounded-xl text-xs font-extrabold ${stuFilterClass === c ? "bg-teal-700 text-white" : "bg-slate-100 text-slate-700"}">${escapeHtml(c)}</button>`).join("")}
          ${stuFilterClass !== "ALL" ? `<button id="btn-sp-pick-cls-all" type="button" class="ml-auto px-3 py-1.5 rounded-xl bg-teal-50 text-teal-800 border border-teal-200 text-xs font-black">✓ ${escapeHtml(stuFilterClass)} Sınıfının Tamamını Seç</button>` : ""}
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-64 overflow-y-auto p-1">
          ${filteredStudents.map((s) => `
            <label class="flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer text-xs font-bold ${selectedStudentUids.has(s.uid) ? "bg-teal-50 border-teal-400 text-teal-900" : "bg-slate-50 border-slate-200 text-slate-700"}">
              <input type="checkbox" class="sp-stu-chk accent-teal-700" value="${escapeHtml(s.uid)}" ${selectedStudentUids.has(s.uid) ? "checked" : ""} />
              <span class="px-1.5 py-0.5 rounded bg-white border text-[10px] font-black text-teal-800">${escapeHtml(s.classId)}</span>
              <span class="truncate">${escapeHtml(s.fullName)}</span>
            </label>`).join("")}
        </div>

        <div class="flex justify-end pt-2">
          <button id="btn-sp-save" type="button" class="px-6 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm shadow-lg">🚀 Çalışma Paketini Yayınla</button>
        </div>
      </section>
    </div>
  `;

  // Add step handlers
  container.querySelector("#btn-add-sum").addEventListener("click", () => {
    const title = container.querySelector("#st-sum-title").value.trim();
    const content = container.querySelector("#st-sum-body").value.trim();
    if (!title || !content) { showToast("Özet başlığı ve metni girin.", "warn"); return; }
    draftSteps.push({ id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, kind: "summary", title, content });
    renderCreateTab(container, root);
  });

  container.querySelector("#btn-add-lnk").addEventListener("click", () => {
    const title = container.querySelector("#st-lnk-title").value.trim();
    const url = container.querySelector("#st-lnk-url").value.trim();
    if (!title || !url) { showToast("Etkinlik başlığı ve linkini girin.", "warn"); return; }
    draftSteps.push({ id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, kind: "link", title, url });
    renderCreateTab(container, root);
  });

  container.querySelector("#btn-add-test").addEventListener("click", () => {
    const tid = container.querySelector("#st-test-id").value;
    if (!tid) { showToast("Bir test seçin.", "warn"); return; }
    const tObj = adminState.tests.find((t) => t.id === tid);
    draftSteps.push({ id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, kind: "test", title: tObj?.title || tid, testId: tid });
    renderCreateTab(container, root);
  });

  container.querySelectorAll("[data-rm-step]").forEach((b) => {
    b.addEventListener("click", () => {
      draftSteps.splice(Number(b.dataset.rmStep), 1);
      renderCreateTab(container, root);
    });
  });

  // Student selection handlers
  container.querySelectorAll("[data-sp-cls]").forEach((b) => {
    b.addEventListener("click", () => { stuFilterClass = b.dataset.spCls; renderCreateTab(container, root); });
  });

  container.querySelectorAll(".sp-stu-chk").forEach((chk) => {
    chk.addEventListener("change", () => {
      if (chk.checked) selectedStudentUids.add(chk.value);
      else selectedStudentUids.delete(chk.value);
      renderCreateTab(container, root);
    });
  });

  container.querySelector("#btn-sp-clear-stu").addEventListener("click", () => {
    selectedStudentUids.clear();
    renderCreateTab(container, root);
  });

  container.querySelector("#btn-sp-pick-cls-all")?.addEventListener("click", () => {
    filteredStudents.forEach((s) => selectedStudentUids.add(s.uid));
    renderCreateTab(container, root);
  });

  container.querySelector("#btn-sp-auto-pick")?.addEventListener("click", () => {
    const tid = container.querySelector("#sp-auto-test").value;
    const rule = container.querySelector("#sp-auto-rule").value;
    const evals = getLatestAttemptsForTest(tid, stuFilterClass);
    let matched = 0;
    evals.forEach((ev) => {
      const ok = rule === "lt60" ? ev.percent < 60
        : rule === "lt70" ? ev.percent < 70
        : rule === "gte85" ? ev.percent >= 85
        : ev.percent >= 90;
      if (ok) { selectedStudentUids.add(ev.studentUid); matched++; }
    });
    showToast(`${matched} öğrenci otomatik işaretlendi.`);
    renderCreateTab(container, root);
  });

  // Save package
  container.querySelector("#btn-sp-save").addEventListener("click", async () => {
    const type = container.querySelector("#sp-type").value;
    const title = container.querySelector("#sp-title").value.trim();
    const description = container.querySelector("#sp-desc").value.trim();
    if (!title) { showToast("Paket başlığı girin.", "warn"); return; }
    if (!draftSteps.length) { showToast("En az 1 görev adımı eklemelisiniz.", "warn"); return; }
    if (!selectedStudentUids.size) { showToast("En az 1 hedef öğrenci seçmelisiniz.", "warn"); return; }

    const packId = editingPackId || `sp_${Date.now()}`;
    setLoading(true, "Çalışma paketi kaydediliyor...");
    try {
      await setDoc(doc(db, "studyPacks", packId), {
        type,
        title,
        description,
        steps: draftSteps,
        targetStudentUids: [...selectedStudentUids],
        published: true,
        createdAt: editing?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      editingPackId = null;
      draftSteps = [];
      selectedStudentUids = new Set();
      activeTab = "list";
      await fetchStudyPackData();
      showToast("Çalışma paketi yayınlandı! Seçili öğrencilerin ekranında anında görünecek.");
      renderView(root);
    } catch (err) {
      showToast("Kayıt hatası: " + err.message, "err");
    } finally {
      setLoading(false);
    }
  });
}
