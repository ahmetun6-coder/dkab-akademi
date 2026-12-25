import {
  adminState, CLASSES, db, doc, getDoc, setDoc, deleteDoc, collection, getDocs,
  escapeHtml, formatDateTr, setLoading, showToast, downloadCsv, getGradeFromClass, getGradesFromClasses
} from "./admin-core.js";

const FUN_AVATARS = ["🦖","🥷","👽","🤖","🦝","🐙","🤠","🧙‍♂️","🐧","🦈","🐸","👻","🦸","🐉","🦥","🦩","🦉","🦊","🐼","🦄"];
const FUN_FRAMES = ["gold","emerald","ocean","purple","ruby","teal","indigo","sunset"];

let duelProfiles = [];
let allDuels = [];
let duelConfig = { enabledGrades: [4, 5, 6], questionsPerMatch: 7, timePerQuestion: 15, dailyBotCupLimit: 3 };
let poolSummary = { total: 0, byGrade: {} };
let clsFilter = "ALL";

async function loadDuelAdminData() {
  try {
    const [profSnap, duelSnap, cfgSnap, poolJson] = await Promise.all([
      getDocs(collection(db, "duelProfiles")).catch(() => ({ docs: [] })),
      getDocs(collection(db, "duels")).catch(() => ({ docs: [] })),
      getDoc(doc(db, "duelSettings", "config")).catch(() => ({ exists: () => false })),
      fetch("soru-havuzu.json?v=" + Date.now()).then((r) => r.ok ? r.json() : { questions: [] }).catch(() => ({ questions: [] }))
    ]);
    duelProfiles = profSnap.docs.map((d) => ({ uid: d.id, ...d.data() }))
      .sort((a, b) => (b.cups || 0) - (a.cups || 0) || (a.fullName || "").localeCompare(b.fullName || "", "tr"));
    allDuels = duelSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
    if (cfgSnap.exists()) duelConfig = { ...duelConfig, ...cfgSnap.data() };

    const qs = Array.isArray(poolJson?.questions) ? poolJson.questions : [];
    const byGrade = {};
    qs.forEach((q) => {
      const g = String(q.sinif || 5);
      const ders = q.ders || "DKAB";
      if (!byGrade[g]) byGrade[g] = { total: 0, byDers: {} };
      byGrade[g].total++;
      byGrade[g].byDers[ders] = (byGrade[g].byDers[ders] || 0) + 1;
    });
    poolSummary = { total: qs.length, byGrade };
  } catch (err) {
    console.error("mod-duels load error:", err);
  }
}

export async function renderDuelsModule(root) {
  setLoading(true, "Bilgi Kalesi verileri yükleniyor...");
  try { await loadDuelAdminData(); } finally { setLoading(false); }
  renderDuelView(root);
}

function renderDuelView(root) {
  const grades = [...new Set([...getGradesFromClasses().map(Number).filter(Boolean), 4, 5, 6])].sort((a, b) => a - b);
  const completedCount = allDuels.filter((d) => d.status === "completed").length;
  const pendingCount = allDuels.filter((d) => d.status === "pending").length;
  const activeStudents = adminState.students.filter((s) => s.active !== false);
  const missingSyncCount = activeStudents.filter((s) => !duelProfiles.some((p) => p.uid === s.uid)).length;
  const filteredProfiles = duelProfiles.filter((p) => clsFilter === "ALL" || p.classId === clsFilter);

  root.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="text-2xl font-black text-slate-900">⚔️ Bilgi Kalesi — 1'e 1 Meydan Okuma Yönetimi</h2>
        <p class="text-xs sm:text-sm text-slate-500 font-semibold">Öğrenci düello listesini senkronize edin, hangi sınıflarda açık olacağını belirleyin ve liderlik tablosunu takip edin.</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button id="btn-duel-sync-roster" type="button" class="px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-black text-xs shadow">
          🔄 Öğrencileri Düelloya Aktar ${missingSyncCount > 0 ? `(${missingSyncCount} yeni)` : ""}
        </button>
        <button id="btn-duel-refresh" type="button" class="px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-extrabold text-xs">↻ Yenile</button>
      </div>
    </div>

    <!-- SUMMARY CARDS -->
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 text-center">
      <div class="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
        <div class="text-2xl font-black text-teal-800">${poolSummary.total}</div>
        <div class="text-xs font-bold text-slate-500">📦 Havuzdaki Soru</div>
      </div>
      <div class="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
        <div class="text-2xl font-black text-indigo-700">${duelProfiles.length}</div>
        <div class="text-xs font-bold text-slate-500">🎭 Kayıtlı Oyuncu</div>
      </div>
      <div class="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
        <div class="text-2xl font-black text-emerald-700">${completedCount}</div>
        <div class="text-xs font-bold text-slate-500">⚔️ Tamamlanan Maç</div>
      </div>
      <div class="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
        <div class="text-2xl font-black text-amber-600">${pendingCount}</div>
        <div class="text-xs font-bold text-slate-500">⏳ Bekleyen Meydan Okuma</div>
      </div>
    </div>

    <!-- POOL STATUS + SETTINGS -->
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <section class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-3">
        <h3 class="font-black text-slate-900 text-base">📦 Soru Havuzu Durumu (<code>soru-havuzu.json</code>)</h3>
        ${poolSummary.total === 0 ? `
          <div class="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-900">
            ⚠️ <code>soru-havuzu.json</code> bulunamadı veya boş. GitHub deponun ana klasörüne yüklediğinizde otomatik tanınır.
          </div>
        ` : `
          <div class="space-y-2">
            ${Object.entries(poolSummary.byGrade).sort((a, b) => Number(a[0]) - Number(b[0])).map(([g, info]) => `
              <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
                <span class="font-black text-teal-900">${escapeHtml(g)}. Sınıf Havuzu (${info.total} soru)</span>
                <div class="flex flex-wrap gap-1.5">
                  ${Object.entries(info.byDers).map(([ders, cnt]) => `<span class="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700">${escapeHtml(ders)}: <strong>${cnt}</strong></span>`).join("")}
                </div>
              </div>`).join("")}
          </div>`}
        <p class="text-[11px] text-slate-500 font-semibold">Yeni ünite veya 4. sınıf soruları eklendiğinde yalnızca tek <code>soru-havuzu.json</code> dosyasını güncellemeniz yeterlidir.</p>
      </section>

      <section class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-3">
        <h3 class="font-black text-slate-900 text-base">⚙️ Düello Ayarları</h3>
        <div class="space-y-2">
          <div class="text-xs font-black text-slate-600">Hangi Sınıf Düzeylerinde Açık Olsun?</div>
          <div class="flex flex-wrap gap-2">
            ${grades.map((g) => `
              <label class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-extrabold cursor-pointer">
                <input type="checkbox" class="duel-grade-chk accent-teal-700" value="${g}" ${(duelConfig.enabledGrades || []).includes(g) ? "checked" : ""} />
                <span>${g}. Sınıflar</span>
              </label>`).join("")}
          </div>
        </div>
        <div class="grid grid-cols-3 gap-2.5 text-xs">
          <div>
            <label class="block font-black text-slate-600 mb-1">Soru Sayısı</label>
            <select id="duel-cfg-q" class="w-full px-2.5 py-2 rounded-xl border-2 border-slate-200 font-black">
              ${[5, 7, 10].map((n) => `<option value="${n}" ${Number(duelConfig.questionsPerMatch) === n ? "selected" : ""}>${n} Soru</option>`).join("")}
            </select>
          </div>
          <div>
            <label class="block font-black text-slate-600 mb-1">Süre / Soru</label>
            <select id="duel-cfg-t" class="w-full px-2.5 py-2 rounded-xl border-2 border-slate-200 font-black">
              ${[12, 15, 20].map((n) => `<option value="${n}" ${Number(duelConfig.timePerQuestion) === n ? "selected" : ""}>${n} sn</option>`).join("")}
            </select>
          </div>
          <div>
            <label class="block font-black text-slate-600 mb-1">Günlük Bot Kupa</label>
            <select id="duel-cfg-bot" class="w-full px-2.5 py-2 rounded-xl border-2 border-slate-200 font-black">
              ${[0, 3, 5].map((n) => `<option value="${n}" ${Number(duelConfig.dailyBotCupLimit) === n ? "selected" : ""}>${n} Zafer</option>`).join("")}
            </select>
          </div>
        </div>
        <button id="btn-duel-save-cfg" type="button" class="w-full py-2.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-black text-xs shadow">💾 Ayarları Kaydet</button>
      </section>
    </div>

    <!-- LEADERBOARD -->
    <section class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="font-black text-slate-900 text-base">🏆 Bilgi Kalesi Liderlik Tablosu (${filteredProfiles.length} Öğrenci)</h3>
        <div class="flex flex-wrap items-center gap-2">
          <select id="duel-cls-filter" class="px-3 py-1.5 rounded-xl border-2 border-slate-200 text-xs font-extrabold bg-white">
            <option value="ALL" ${clsFilter === "ALL" ? "selected" : ""}>Tüm Sınıflar</option>
            ${CLASSES.map((c) => `<option value="${escapeHtml(c)}" ${clsFilter === c ? "selected" : ""}>${escapeHtml(c)}</option>`).join("")}
          </select>
          <button id="btn-duel-csv" type="button" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow">📥 Excel (CSV)</button>
          <button id="btn-duel-reset-cups" type="button" class="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-black text-xs">🔄 Sezonu Sıfırla</button>
        </div>
      </div>

      ${filteredProfiles.length === 0 ? `<div class="text-xs text-slate-400 font-bold text-center py-6">Henüz kayıtlı düello oyuncusu yok. Yukarıdan "Öğrencileri Düelloya Aktar" butonuna basın.</div>` : `
      <div class="overflow-x-auto rounded-2xl border border-slate-200">
        <table class="w-full text-xs sm:text-sm border-collapse">
          <thead>
            <tr class="bg-slate-800 text-white text-left">
              <th class="p-2.5 text-center w-12">#</th>
              <th class="p-2.5">Öğrenci</th>
              <th class="p-2.5">Sınıf</th>
              <th class="p-2.5 text-center">Maç</th>
              <th class="p-2.5 text-center">Zafer / B / M</th>
              <th class="p-2.5 text-right">🏆 Kupa</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-200 font-bold">
            ${filteredProfiles.slice(0, 60).map((p, i) => `
              <tr class="hover:bg-slate-50">
                <td class="p-2.5 text-center font-black">${i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : i + 1}</td>
                <td class="p-2.5 font-black text-slate-900 whitespace-nowrap">${escapeHtml(p.avatar || "🦁")} ${escapeHtml(p.fullName)}</td>
                <td class="p-2.5 text-slate-600">${escapeHtml(p.classId || "-")}</td>
                <td class="p-2.5 text-center">${p.matchesPlayed || 0}</td>
                <td class="p-2.5 text-center"><span class="text-emerald-700">${p.wins || 0}</span> / <span class="text-amber-700">${p.draws || 0}</span> / <span class="text-rose-700">${p.losses || 0}</span></td>
                <td class="p-2.5 text-right font-black text-teal-800">${p.cups || 0}</td>
              </tr>`).join("")}
          </tbody>
        </table>
      </div>`}
    </section>

    <!-- RECENT DUELS -->
    <section class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-3">
      <h3 class="font-black text-slate-900 text-base">📜 Son Meydan Okumalar (Son 20)</h3>
      ${allDuels.length === 0 ? `<div class="text-xs text-slate-400 font-bold text-center py-4">Henüz oynanmış bir düello yok.</div>` : `
      <div class="space-y-2">
        ${allDuels.slice(0, 20).map((d) => `
          <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <span class="px-2 py-0.5 rounded-lg font-black ${d.status === "completed" ? "bg-emerald-100 text-emerald-800" : d.status === "pending" ? "bg-amber-100 text-amber-900" : "bg-slate-200 text-slate-600"}">
                ${d.status === "completed" ? "✓ Bitti" : d.status === "pending" ? "⏳ Bekliyor" : d.status}
              </span>
              <span class="font-black text-slate-900 ml-1.5">${escapeHtml(d.challengerName)} (${d.challengerScore || 0})</span>
              <span class="text-slate-400 mx-1">vs</span>
              <span class="font-black text-slate-900">${escapeHtml(d.opponentName)} (${d.opponentScore || 0})</span>
              <span class="text-slate-400 ml-2">${escapeHtml(formatDateTr(d.updatedAt || d.createdAt))}</span>
            </div>
            <button type="button" data-del-duel="${escapeHtml(d.id)}" class="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-black text-[11px]">Sil</button>
          </div>`).join("")}
      </div>`}
    </section>
  `;

  root.querySelector("#btn-duel-refresh")?.addEventListener("click", () => renderDuelsModule(root));

  root.querySelector("#btn-duel-sync-roster")?.addEventListener("click", async () => {
    setLoading(true, `${activeStudents.length} öğrenci Bilgi Kalesi listesine aktarılıyor...`);
    try {
      const existingMap = new Map(duelProfiles.map((p) => [p.uid, p]));
      await Promise.all(activeStudents.map((s) => {
        const ex = existingMap.get(s.uid);
        const grade = Number(getGradeFromClass(s.classId)) || 5;
        return setDoc(doc(db, "duelProfiles", s.uid), {
          uid: s.uid,
          fullName: s.fullName,
          classId: s.classId,
          grade,
          avatar: ex?.avatar || FUN_AVATARS[Math.floor(Math.random() * FUN_AVATARS.length)],
          frame: ex?.frame || FUN_FRAMES[Math.floor(Math.random() * FUN_FRAMES.length)],
          cups: Number(ex?.cups || 0),
          wins: Number(ex?.wins || 0),
          draws: Number(ex?.draws || 0),
          losses: Number(ex?.losses || 0),
          matchesPlayed: Number(ex?.matchesPlayed || 0),
          updatedAt: Date.now()
        }, { merge: true });
      }));
      await loadDuelAdminData();
      showToast(`${activeStudents.length} öğrenci başarıyla senkronize edildi!`);
      renderDuelView(root);
    } catch (err) {
      showToast("Senkronizasyon hatası: " + err.message, "err");
    } finally { setLoading(false); }
  });

  root.querySelector("#btn-duel-save-cfg")?.addEventListener("click", async () => {
    const enabledGrades = [...root.querySelectorAll(".duel-grade-chk:checked")].map((c) => Number(c.value));
    const questionsPerMatch = Number(root.querySelector("#duel-cfg-q").value || 7);
    const timePerQuestion = Number(root.querySelector("#duel-cfg-t").value || 15);
    const dailyBotCupLimit = Number(root.querySelector("#duel-cfg-bot").value || 3);
    setLoading(true, "Düello ayarları kaydediliyor...");
    try {
      duelConfig = { enabledGrades, questionsPerMatch, timePerQuestion, dailyBotCupLimit, updatedAt: Date.now() };
      await setDoc(doc(db, "duelSettings", "config"), duelConfig, { merge: true });
      showToast("Düello ayarları kaydedildi!");
    } catch (err) {
      showToast("Kayıt hatası: " + err.message, "err");
    } finally { setLoading(false); }
  });

  root.querySelector("#duel-cls-filter")?.addEventListener("change", (e) => {
    clsFilter = e.target.value;
    renderDuelView(root);
  });

  root.querySelector("#btn-duel-csv")?.addEventListener("click", () => {
    const headers = ["Sıra", "Ad Soyad", "Sınıf", "Kupa", "Maç", "Zafer", "Beraberlik", "Mağlubiyet"];
    const rows = filteredProfiles.map((p, i) => [i + 1, p.fullName, p.classId || "-", p.cups || 0, p.matchesPlayed || 0, p.wins || 0, p.draws || 0, p.losses || 0]);
    downloadCsv("dkab-bilgi-kalesi-liderlik.csv", headers, rows);
  });

  root.querySelector("#btn-duel-reset-cups")?.addEventListener("click", async () => {
    if (!confirm("Yeni sezon başlatıp tüm öğrencilerin Bilgi Kalesi kupalarını sıfırlamak istiyor musunuz?")) return;
    if (!confirm("Emin misiniz? Bu işlem geri alınamaz.")) return;
    setLoading(true, "Sezon kupaları sıfırlanıyor...");
    try {
      await Promise.all(duelProfiles.map((p) => setDoc(doc(db, "duelProfiles", p.uid), {
        cups: 0, wins: 0, draws: 0, losses: 0, matchesPlayed: 0, updatedAt: Date.now()
      }, { merge: true })));
      await loadDuelAdminData();
      showToast("Yeni sezon başladı! Tüm kupalar sıfırlandı.");
      renderDuelView(root);
    } catch (err) { showToast(err.message, "err"); } finally { setLoading(false); }
  });

  root.querySelectorAll("[data-del-duel]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Bu maç kaydını silmek istiyor musunuz?")) return;
      await deleteDoc(doc(db, "duels", btn.dataset.delDuel));
      await loadDuelAdminData();
      showToast("Maç kaydı silindi.");
      renderDuelView(root);
    });
  });
}
