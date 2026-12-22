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
  resources: [],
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

const RESOURCE_META = {
  html: { icon: "🎮", label: "HTML Etkinlik / Oyun", badge: "bg-teal-100 text-teal-900" },
  youtube: { icon: "▶️", label: "YouTube Videosu", badge: "bg-rose-100 text-rose-800" },
  video: { icon: "🎬", label: "Video Linki", badge: "bg-indigo-100 text-indigo-800" },
  pdf: { icon: "📄", label: "PDF Ödev / Çalışma Kâğıdı", badge: "bg-red-100 text-red-800" },
  word: { icon: "📝", label: "Word (.docx) Ödev", badge: "bg-sky-100 text-sky-800" },
  homework: { icon: "📌", label: "Yazılı Ödev / Hatırlatma", badge: "bg-amber-100 text-amber-900" },
  link: { icon: "🔗", label: "Web / EBA / Diğer Link", badge: "bg-slate-200 text-slate-800" }
};

let selectedResourceBriefId = "";
let pendingUploadFile = null; // { name, size, dataUrl }

function findLatestBriefForClass(briefs, classId) {
  const publishedMatch = briefs.find((b) => b.published && Array.isArray(b.classes) && b.classes.includes(classId));
  if (publishedMatch) return publishedMatch;
  return briefs.find((b) => Array.isArray(b.classes) && b.classes.includes(classId)) || null;
}

export function renderWeeklyBriefModule(root) {
  const briefs = adminState.weeklyBriefs || [];
  if (!briefs.some((b) => b.id === selectedResourceBriefId)) {
    selectedResourceBriefId = briefs[0]?.id || "";
  }
  const activeResBrief = briefs.find((b) => b.id === selectedResourceBriefId) || null;
  const activeResources = Array.isArray(activeResBrief?.resources) ? activeResBrief.resources : [];
  const activeBriefClasses = (Array.isArray(activeResBrief?.classes) && activeResBrief.classes.length) ? activeResBrief.classes : CLASSES;
  pendingUploadFile = null;

  root.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="text-2xl font-black text-slate-900">Haftalık Konu Kartı, Etkinlikler & Haftanın Öğrencisi</h2>
        <p class="text-xs sm:text-sm text-slate-500 font-semibold">Haftanın Öğrencisini şube şube seçin; haftalık konulara HTML oyun, YouTube videosu, PDF/Word ödev ve linkler ekleyin.</p>
      </div>
      <button id="btn-load-sample-w1" type="button" class="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-extrabold text-xs sm:text-sm shadow">✨ 1. Hafta Hazır İçeriğini Doldur</button>
    </div>

    <!-- 1. BAĞIMSIZ HIZLI HAFTANIN ÖĞRENCİSİ PANELİ -->
    <section class="bg-white rounded-3xl p-5 sm:p-6 border-2 border-amber-300 shadow-sm space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="font-black text-amber-950 text-base sm:text-lg">🌟 Hızlı Haftanın Öğrencisi Seçimi (Şubeye Özel)</h3>
          <p class="text-xs text-amber-800 font-semibold">Konu içeriğine dokunmadan sadece istediğiniz şubenin Haftanın Öğrencisini listeden seçip kaydedin.</p>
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

    <!-- 2. HAFTALIK EK ETKİNLİK, VİDEO, PDF/WORD ÖDEV YÖNETİMİ -->
    <section id="wb-resources-section" class="bg-white rounded-3xl p-5 sm:p-6 border-2 border-teal-300 shadow-sm space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 class="font-black text-teal-950 text-base sm:text-lg">🎒 Haftalık Ek Etkinlik, Video ve Ödev Materyalleri</h3>
          <p class="text-xs text-teal-800 font-semibold">Seçtiğiniz haftalık konu kartına HTML oyun, YouTube videosu, video linki, PDF/Word ödev veya yazılı ödev notu ekleyin. Öğrenci ekranında hemen görünür.</p>
        </div>
      </div>

      ${briefs.length === 0 ? `
        <div class="p-5 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-500 text-center">
          Materyal ekleyebilmek için önce aşağıdan en az bir haftalık konu içeriği yayınlamalısınız.
        </div>
      ` : `
        <div class="flex flex-wrap items-center gap-2 p-3 rounded-2xl bg-teal-50/70 border border-teal-200">
          <label for="wb-res-brief-sel" class="text-xs font-black text-teal-900 shrink-0">Hangi Haftalık İçerik:</label>
          <select id="wb-res-brief-sel" class="flex-1 min-w-[220px] px-3 py-2 rounded-xl border-2 border-teal-200 bg-white text-xs sm:text-sm font-extrabold text-slate-900">
            ${briefs.map((b) => `<option value="${escapeHtml(b.id)}" ${b.id === selectedResourceBriefId ? "selected" : ""}>Hafta ${b.weekNumber || "-"} • ${escapeHtml(b.title)} (${(b.classes || []).join(", ")})</option>`).join("")}
          </select>
        </div>

        <form id="wb-add-res-form" class="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
          <div class="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div>
              <label class="block font-black text-slate-700 mb-1">Materyal Türü</label>
              <select id="wb-res-kind" class="w-full px-3 py-2.5 rounded-xl border-2 border-slate-200 bg-white font-extrabold text-slate-900">
                <option value="html">🎮 HTML Etkinlik / Oyun</option>
                <option value="youtube">▶️ YouTube Videosu (Gömülü Oynatıcı)</option>
                <option value="video">🎬 Video Linki (EBA / Drive / MP4)</option>
                <option value="pdf">📄 PDF Ödev / Çalışma Kâğıdı</option>
                <option value="word">📝 Word (.docx) Ödev</option>
                <option value="homework">📌 Yazılı Ödev / Hatırlatma Notu</option>
                <option value="link">🔗 Genel Web / EBA Linki</option>
              </select>
            </div>
            <div class="md:col-span-2">
              <label class="block font-black text-slate-700 mb-1">Başlık</label>
              <input id="wb-res-title" type="text" required placeholder="Örn: İslam'ın 5 Şartı Etkileşimli Oyun veya Haftalık PDF Ödevi"
                class="w-full px-3 py-2.5 rounded-xl border-2 border-slate-200 bg-white font-bold text-slate-900" />
            </div>
          </div>

          <div id="wb-res-url-wrap" class="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div>
              <label id="wb-res-url-label" class="block font-black text-slate-700 mb-1">Bağlantı Linki (URL veya dosya adı)</label>
              <input id="wb-res-url" type="text" placeholder="Örn: dkab-4-sinif-islamin-5-sarti-ve-kuran.html veya https://..."
                class="w-full px-3 py-2.5 rounded-xl border-2 border-slate-200 bg-white font-semibold text-slate-800" />
              <div id="wb-res-url-hint" class="text-[11px] text-slate-500 font-semibold mt-1">GitHub'a yüklediğiniz HTML dosyasının adını (örn. <code>oyun.html</code>) veya tam linkini yazabilirsiniz.</div>
            </div>

            <div id="wb-res-file-wrap">
              <label class="block font-black text-slate-700 mb-1">veya Doğrudan Dosya Yükle (PDF / Word / HTML — maks. 400 KB)</label>
              <input id="wb-res-file" type="file" accept=".pdf,.doc,.docx,.html,.htm"
                class="block w-full text-xs text-slate-700 bg-white p-1.5 rounded-xl border-2 border-dashed border-teal-300 file:mr-2.5 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-extrabold file:bg-teal-700 file:text-white cursor-pointer" />
              <div id="wb-res-file-status" class="text-[11px] text-slate-500 font-semibold mt-1">400 KB üstü büyük dosyalar için Google Drive / GitHub linki yapıştırın.</div>
            </div>
          </div>

          <div id="wb-res-hw-wrap" class="hidden grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div class="md:col-span-2">
              <label class="block font-black text-slate-700 mb-1">Ödev / Hatırlatma Metni</label>
              <textarea id="wb-res-hw-text" rows="3" placeholder="Örn: Ders kitabı sayfa 42-45 okunacak, İslam'ın 5 şartı deftere yazılacak..."
                class="w-full p-2.5 rounded-xl border-2 border-slate-200 bg-white font-semibold text-slate-800"></textarea>
            </div>
            <div>
              <label class="block font-black text-slate-700 mb-1">Son Tarih (İsteğe Bağlı)</label>
              <input id="wb-res-due" type="date" class="w-full px-3 py-2.5 rounded-xl border-2 border-slate-200 bg-white font-bold text-slate-800" />
            </div>
          </div>

          <div class="space-y-2 text-xs pt-1">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="font-black text-slate-700">Hangi Sınıflarda Görünsün?</span>
              <div class="flex flex-wrap gap-1.5">
                ${getGradesFromClasses().map((g) => `
                  <button type="button" data-res-quick-grade="${escapeHtml(g)}" class="px-2.5 py-1 rounded-lg bg-teal-100 hover:bg-teal-200 text-teal-900 font-black text-[11px]">🎯 Sadece ${escapeHtml(g)}. Sınıflar</button>
                `).join("")}
                <button type="button" data-res-quick-grade="ALL" class="px-2.5 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold text-[11px]">Tümü</button>
                <button type="button" data-res-quick-grade="NONE" class="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px]">Temizle</button>
              </div>
            </div>
            <div class="flex flex-wrap gap-2">
              ${CLASSES.map((c) => `
                <label class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-extrabold cursor-pointer hover:border-teal-400">
                  <input type="checkbox" class="wb-res-cls-chk accent-teal-700" value="${escapeHtml(c)}" ${activeBriefClasses.includes(c) ? "checked" : ""} />
                  <span>${escapeHtml(c)}</span>
                </label>`).join("")}
            </div>
            <div class="text-[11px] text-slate-500 font-semibold">Seçtiğiniz tüm şubelerin (4, 5, 6...) kendi haftalık kartına otomatik eklenir; o sınıfın haftalık kartı yoksa otomatik oluşturulur.</div>
          </div>

          <div class="flex flex-wrap items-center gap-3 text-xs">
            <input id="wb-res-desc" type="text" placeholder="Kısa açıklama / öğrenciye not (isteğe bağlı)..."
              class="flex-1 min-w-[200px] px-3 py-2 rounded-xl border-2 border-slate-200 bg-white font-semibold text-slate-800" />
            <button type="submit" class="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-black text-xs sm:text-sm shadow">➕ Haftalık Konuya Ekle</button>
          </div>
        </form>

        <!-- EKLİ MATERYALLER LİSTESİ -->
        <div class="space-y-2">
          <div class="text-xs font-black text-slate-700">Bu Haftalık İçerikteki Ek Materyaller (${activeResources.length})</div>
          ${activeResources.length === 0 ? `
            <div class="p-4 rounded-2xl bg-slate-50 border border-dashed border-slate-300 text-xs font-bold text-slate-400 text-center">
              Henüz ek etkinlik, video veya ödev eklenmemiş. Yukarıdaki formdan hemen ekleyebilirsiniz.
            </div>
          ` : `
            <div class="space-y-2">
              ${activeResources.map((r, idx) => {
                const m = RESOURCE_META[r.kind] || RESOURCE_META.link;
                return `
                  <div class="p-3 rounded-2xl bg-white border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div class="min-w-0 flex-1 space-y-0.5">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="px-2 py-0.5 rounded-lg font-black text-[11px] ${m.badge}">${m.icon} ${m.label}</span>
                        <span class="font-black text-slate-900 text-sm">${escapeHtml(r.title)}</span>
                        ${r.dueDate ? `<span class="px-2 py-0.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-bold text-[10px]">📅 Son: ${escapeHtml(r.dueDate)}</span>` : ""}
                      </div>
                      ${r.description ? `<div class="text-slate-600 font-semibold">${escapeHtml(r.description)}</div>` : ""}
                      ${r.content ? `<div class="text-slate-600 font-semibold line-clamp-2">${escapeHtml(r.content)}</div>` : ""}
                      ${r.url ? `<div class="text-[11px] text-teal-700 font-bold truncate">🔗 ${escapeHtml(r.url)}</div>` : ""}
                      ${r.fileName ? `<div class="text-[11px] text-indigo-700 font-bold">📎 Yüklü Dosya: ${escapeHtml(r.fileName)}</div>` : ""}
                      <div class="flex flex-wrap items-center gap-1 pt-1">
                        <span class="text-[10px] font-extrabold text-slate-500 mr-0.5">Sınıflar (tıkla aç/kapat):</span>
                        ${activeBriefClasses.map((c) => {
                          const assigned = !Array.isArray(r.targetClasses) || r.targetClasses.length === 0 || r.targetClasses.includes(c);
                          return `<button type="button" data-res-toggle-cls="${idx}" data-cls="${escapeHtml(c)}" class="px-2 py-0.5 rounded-lg text-[10px] font-black border transition ${assigned ? "bg-teal-700 text-white border-teal-700" : "bg-slate-50 text-slate-400 border-slate-200 hover:border-teal-400"}">${escapeHtml(c)}</button>`;
                        }).join("")}
                      </div>
                    </div>
                    <div class="flex items-center gap-1 shrink-0">
                      ${idx > 0 ? `<button type="button" data-res-move="${idx}" data-dir="-1" title="Yukarı Taşı" class="px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-black">↑</button>` : ""}
                      ${idx < activeResources.length - 1 ? `<button type="button" data-res-move="${idx}" data-dir="1" title="Aşağı Taşı" class="px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-black">↓</button>` : ""}
                      <button type="button" data-res-del="${idx}" title="Materyali Sil" class="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-black">🗑️ Sil</button>
                    </div>
                  </div>`;
              }).join("")}
            </div>`}
        </div>
      `}
    </section>

    <!-- 3. HAFTALIK KONU İÇERİĞİ EKLE / DÜZENLE (JSON) -->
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
              💡 Konu kartını yayınladıktan sonra yukarıdaki panellerden <strong>Haftanın Öğrencisini</strong> ve <strong>Ek Etkinlik/Ödevleri</strong> dilediğiniz zaman güncelleyebilirsiniz.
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
            const resCount = Array.isArray(b.resources) ? b.resources.length : 0;
            return `
              <div class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-3">
                <div class="flex items-center justify-between gap-2">
                  <span class="px-2.5 py-1 rounded-full bg-teal-50 text-teal-800 text-xs font-black">Hafta ${b.weekNumber || "-"} • ${escapeHtml(b.outcomeCode || "")}</span>
                  <span class="px-2.5 py-1 rounded-full text-xs font-black ${b.published ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600"}">${b.published ? "● Yayında" : "○ Gizli"}</span>
                </div>
                <h4 class="font-black text-slate-900">${escapeHtml(b.title)}</h4>
                <div class="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-500">
                  <span>Sınıflar: ${(b.classes || []).join(", ")}</span>
                  <span class="px-2 py-0.5 rounded-lg bg-teal-50 text-teal-800">🎒 ${resCount} Ek Materyal</span>
                </div>
                ${activeSpots.length ? `<div class="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5">🌟 ${activeSpots.map((s) => escapeHtml(s)).join(" • ")}</div>` : ""}
                <div class="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                  <button type="button" data-pick-res-wb="${escapeHtml(b.id)}" class="flex-1 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 font-extrabold text-xs">🎒 Materyal Ekle</button>
                  <button type="button" data-edit-wb="${escapeHtml(b.id)}" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-extrabold text-xs">Düzenle</button>
                  <button type="button" data-toggle-wb="${escapeHtml(b.id)}" class="px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 font-extrabold text-xs">${b.published ? "Gizle" : "Yayınla"}</button>
                  <button type="button" data-del-wb="${escapeHtml(b.id)}" class="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-extrabold text-xs">Sil</button>
                </div>
              </div>`;
          }).join("")}
        </div>`}
    </section>
  `;

  // --- SPOTLIGHT HANDLERS ---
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

  // --- RESOURCES HANDLERS ---
  const resBriefSel = root.querySelector("#wb-res-brief-sel");
  resBriefSel?.addEventListener("change", () => {
    selectedResourceBriefId = resBriefSel.value;
    renderWeeklyBriefModule(root);
  });

  const resKindSel = root.querySelector("#wb-res-kind");
  const syncResFormFields = () => {
    if (!resKindSel) return;
    const k = resKindSel.value;
    const urlWrap = root.querySelector("#wb-res-url-wrap");
    const fileWrap = root.querySelector("#wb-res-file-wrap");
    const hwWrap = root.querySelector("#wb-res-hw-wrap");
    const urlInp = root.querySelector("#wb-res-url");
    const urlHint = root.querySelector("#wb-res-url-hint");

    if (k === "homework") {
      urlWrap?.classList.add("hidden");
      hwWrap?.classList.remove("hidden");
    } else {
      urlWrap?.classList.remove("hidden");
      hwWrap?.classList.add("hidden");
      const supportsFile = ["pdf", "word", "html"].includes(k);
      fileWrap?.classList.toggle("hidden", !supportsFile);

      if (urlInp && urlHint) {
        if (k === "youtube") {
          urlInp.placeholder = "https://www.youtube.com/watch?v=... veya https://youtu.be/...";
          urlHint.textContent = "YouTube linki yapıştırın; öğrenci ekranında doğrudan gömülü video oynatıcı açılır.";
        } else if (k === "html") {
          urlInp.placeholder = "dkab-4-sinif-islamin-5-sarti-ve-kuran.html veya https://...";
          urlHint.textContent = "GitHub'a yüklediğiniz HTML dosyasının adını ya da tam adresini yazın (veya sağdan direkt yükleyin).";
        } else if (k === "pdf" || k === "word") {
          urlInp.placeholder = "Google Drive / GitHub linki yapıştırın (veya sağdan dosya seçin)";
          urlHint.textContent = "Büyük dosyaları Google Drive'a yükleyip 'Bağlantıya sahip herkes görüntüleyebilir' linkini yapıştırın.";
        } else {
          urlInp.placeholder = "https://...";
          urlHint.textContent = "EBA, video veya etkinlik bağlantısını yapıştırın.";
        }
      }
    }
  };
  resKindSel?.addEventListener("change", syncResFormFields);
  syncResFormFields();

  const fileInp = root.querySelector("#wb-res-file");
  fileInp?.addEventListener("change", () => {
    const f = fileInp.files?.[0];
    const statusEl = root.querySelector("#wb-res-file-status");
    pendingUploadFile = null;
    if (!f) {
      if (statusEl) statusEl.textContent = "400 KB üstü büyük dosyalar için Google Drive / GitHub linki yapıştırın.";
      return;
    }
    const maxBytes = 400 * 1024;
    if (f.size > maxBytes) {
      const kb = Math.round(f.size / 1024);
      showToast(`Dosya boyutu (${kb} KB) 400 KB sınırını aşıyor. Lütfen Google Drive veya GitHub'a yükleyip linkini yapıştırın.`, "warn");
      fileInp.value = "";
      if (statusEl) statusEl.textContent = `⚠️ Dosya çok büyük (${kb} KB). Drive veya GitHub linki kullanın.`;
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      pendingUploadFile = { name: f.name, size: f.size, dataUrl: String(reader.result || "") };
      if (statusEl) statusEl.textContent = `✓ Hazır: ${f.name} (${Math.round(f.size / 1024)} KB)`;
      const titleInp = root.querySelector("#wb-res-title");
      if (titleInp && !titleInp.value.trim()) {
        titleInp.value = f.name.replace(/\.[^.]+$/, "");
      }
    };
    reader.readAsDataURL(f);
  });

  async function saveResourcesArray(briefId, nextList, successMsg) {
    setLoading(true, "Haftalık materyaller güncelleniyor...");
    try {
      await setDoc(doc(db, "weeklyBriefs", briefId), {
        resources: nextList,
        updatedAt: serverTimestamp()
      }, { merge: true });
      await loadAllAdminData();
      showToast(successMsg);
    } catch (err) {
      showToast("Kayıt hatası: " + err.message, "err");
    } finally {
      setLoading(false);
    }
  }

  root.querySelector("#wb-add-res-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!activeResBrief) return;
    const kind = root.querySelector("#wb-res-kind").value;
    const title = root.querySelector("#wb-res-title").value.trim();
    const description = root.querySelector("#wb-res-desc").value.trim();
    const url = (root.querySelector("#wb-res-url")?.value || "").trim();
    const content = (root.querySelector("#wb-res-hw-text")?.value || "").trim();
    const dueDate = (root.querySelector("#wb-res-due")?.value || "").trim();

    const selectedResClasses = [...root.querySelectorAll(".wb-res-cls-chk:checked")].map((c) => c.value);
    if (!title) { showToast("Lütfen bir başlık girin.", "warn"); return; }
    if (!selectedResClasses.length) { showToast("En az bir sınıf seçmelisiniz.", "warn"); return; }
    if (kind === "homework") {
      if (!content && !description) { showToast("Ödev metni veya açıklama yazın.", "warn"); return; }
    } else if (!url && !pendingUploadFile) {
      showToast("Lütfen bir bağlantı linki yapıştırın veya dosya seçin.", "warn");
      return;
    }

    const newItem = {
      id: `res_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      kind,
      title,
      description,
      targetClasses: selectedResClasses,
      url: kind === "homework" ? "" : url,
      content: kind === "homework" ? content : "",
      dueDate: kind === "homework" ? dueDate : "",
      fileName: pendingUploadFile ? pendingUploadFile.name : "",
      fileData: pendingUploadFile ? pendingUploadFile.dataUrl : ""
    };

    // Seçilen sınıfları kendi haftalık içeriklerine göre grupla (4, 5, 6... otomatik yönlendirme)
    const briefGroups = new Map(); // briefId -> { brief, classes: [] }
    const missingByGrade = new Map(); // grade -> classes[]

    selectedResClasses.forEach((cls) => {
      let target = null;
      if (activeResBrief && Array.isArray(activeResBrief.classes) && activeResBrief.classes.includes(cls)) {
        target = activeResBrief;
      } else {
        target = findLatestBriefForClass(briefs, cls);
      }
      if (target) {
        if (!briefGroups.has(target.id)) briefGroups.set(target.id, { brief: target, classes: [] });
        briefGroups.get(target.id).classes.push(cls);
      } else {
        const g = getGradeFromClass(cls);
        if (!missingByGrade.has(g)) missingByGrade.set(g, []);
        missingByGrade.get(g).push(cls);
      }
    });

    setLoading(true, "Materyal seçili sınıflara ekleniyor...");
    try {
      for (const [bId, grp] of briefGroups.entries()) {
        const curList = Array.isArray(grp.brief.resources) ? grp.brief.resources : [];
        const itemForBrief = { ...newItem, targetClasses: grp.classes };
        await setDoc(doc(db, "weeklyBriefs", bId), {
          resources: [...curList, itemForBrief],
          updatedAt: serverTimestamp()
        }, { merge: true });
      }
      for (const [grade, clsList] of missingByGrade.entries()) {
        const autoId = `hafta-etkinlik-${grade}-sinif`;
        const itemForGrade = { ...newItem, targetClasses: clsList };
        await setDoc(doc(db, "weeklyBriefs", autoId), {
          weekId: autoId,
          weekNumber: 1,
          title: `${grade}. Sınıf Haftalık Etkinlik ve Ödevler`,
          outcomeCode: "",
          classes: clsList,
          spotlightByClass: {},
          branches: [],
          resources: [itemForGrade],
          published: true,
          updatedAt: serverTimestamp()
        }, { merge: true });
        selectedResourceBriefId = autoId;
      }
      await loadAllAdminData();
      showToast(`✓ "${title}" şu sınıflara eklendi: ${selectedResClasses.join(", ")}`);
    } catch (err) {
      showToast("Kayıt hatası: " + err.message, "err");
    } finally {
      setLoading(false);
    }
  });

  root.querySelectorAll("[data-res-quick-grade]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const g = btn.dataset.resQuickGrade;
      root.querySelectorAll(".wb-res-cls-chk").forEach((chk) => {
        chk.checked = g === "ALL" ? true : g === "NONE" ? false : getGradeFromClass(chk.value) === g;
      });
    });
  });

  root.querySelectorAll("[data-res-toggle-cls]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!activeResBrief) return;
      const idx = Number(btn.dataset.resToggleCls);
      const cls = btn.dataset.cls;
      const item = activeResources[idx];
      if (!item) return;
      const curList = (Array.isArray(item.targetClasses) && item.targetClasses.length)
        ? [...item.targetClasses]
        : [...activeBriefClasses];
      const set = new Set(curList);
      if (set.has(cls)) {
        if (set.size <= 1) {
          showToast("Materyal en az 1 sınıfta görünmelidir. Tamamen kaldırmak için Sil butonunu kullanın.", "warn");
          return;
        }
        set.delete(cls);
      } else {
        set.add(cls);
      }
      const nextList = activeResources.map((r, i) => i === idx ? { ...r, targetClasses: [...set] } : r);
      await saveResourcesArray(activeResBrief.id, nextList, `${cls} görünürlüğü güncellendi.`);
    });
  });

  root.querySelectorAll("[data-res-del]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!activeResBrief) return;
      const idx = Number(btn.dataset.resDel);
      if (!confirm("Bu ek materyali haftalık konudan kaldırmak istiyor musunuz?")) return;
      const nextList = activeResources.filter((_, i) => i !== idx);
      await saveResourcesArray(activeResBrief.id, nextList, "Materyal kaldırıldı.");
    });
  });

  root.querySelectorAll("[data-res-move]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!activeResBrief) return;
      const idx = Number(btn.dataset.resMove);
      const dir = Number(btn.dataset.dir);
      const targetIdx = idx + dir;
      if (targetIdx < 0 || targetIdx >= activeResources.length) return;
      const nextList = [...activeResources];
      [nextList[idx], nextList[targetIdx]] = [nextList[targetIdx], nextList[idx]];
      await saveResourcesArray(activeResBrief.id, nextList, "Sıralama güncellendi.");
    });
  });

  root.querySelectorAll("[data-pick-res-wb]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedResourceBriefId = btn.dataset.pickResWb;
      renderWeeklyBriefModule(root);
      root.querySelector("#wb-resources-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });

  // --- JSON BRIEF HANDLERS ---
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

      const existingBrief = briefs.find((b) => b.id === weekId);
      const mergedSpotlight = {
        ...(obj.spotlightByClass || {}),
        ...(existingBrief?.spotlightByClass || {})
      };
      const mergedResources = Array.isArray(existingBrief?.resources) && existingBrief.resources.length
        ? existingBrief.resources
        : (Array.isArray(obj.resources) ? obj.resources : []);

      setLoading(true, "Haftalık konu kartı yayınlanıyor...");
      await setDoc(doc(db, "weeklyBriefs", weekId), {
        ...obj,
        weekId,
        classes: selectedClasses,
        spotlightByClass: mergedSpotlight,
        resources: mergedResources,
        published: true,
        updatedAt: serverTimestamp()
      });
      selectedResourceBriefId = weekId;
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
