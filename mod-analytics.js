import {
  adminState, CLASSES, BLOOM_ORDER, PLATFORM_TITLE,
  getLatestAttemptsForTest, aggregateEvaluations, computeClassroomPerformance,
  openStudentDetailModal, openAttemptDetailModal, deleteAttemptsByIds, navigateTo, registerChart,
  copyToClipboard, showToast,
  escapeHtml, formatDateTr, formatDuration, pctColor, barColor, triggerPrintHtml
} from "./admin-core.js";

function renderTestFilterBar(selectedTestId, includeClassFilter = false, selectedClass = "ALL", requireSingleTest = false) {
  const testOpts = requireSingleTest
    ? adminState.tests.map((t) => `<option value="${escapeHtml(t.id)}" ${selectedTestId === t.id ? "selected" : ""}>${escapeHtml(t.title)}</option>`).join("")
    : `<option value="" ${!selectedTestId ? "selected" : ""}>Tüm Testler</option>` + adminState.tests.map((t) => `<option value="${escapeHtml(t.id)}" ${selectedTestId === t.id ? "selected" : ""}>${escapeHtml(t.title)}</option>`).join("");

  return `
    <div class="bg-white rounded-2xl p-3.5 border border-slate-200 shadow-sm flex flex-wrap items-center gap-3">
      <div class="flex items-center gap-2 flex-1 min-w-[220px]">
        <label class="text-xs font-black text-slate-600 shrink-0">Test Seç:</label>
        <select id="ana-test-select" class="flex-1 px-3 py-2 rounded-xl border-2 border-slate-200 font-bold text-xs sm:text-sm text-slate-800">
          ${testOpts || `<option value="">Yayınlanmış test yok</option>`}
        </select>
      </div>
      ${includeClassFilter ? `
      <div class="flex items-center gap-2">
        <label class="text-xs font-black text-slate-600">Sınıf:</label>
        <select id="ana-class-select" class="px-3 py-2 rounded-xl border-2 border-slate-200 font-bold text-xs sm:text-sm text-slate-800">
          <option value="ALL" ${selectedClass === "ALL" ? "selected" : ""}>Tüm Sınıflar</option>
          ${CLASSES.map((c) => `<option value="${escapeHtml(c)}" ${selectedClass === c ? "selected" : ""}>${escapeHtml(c)}</option>`).join("")}
        </select>
      </div>` : ""}
    </div>`;
}

function bindFilterBar(root, section, requireSingleTest = false) {
  const ts = root.querySelector("#ana-test-select");
  if (ts) {
    ts.addEventListener("change", () => {
      adminState.ui.selectedTestId = ts.value;
      renderAnalyticsSection(root, section);
    });
  }
  const cs = root.querySelector("#ana-class-select");
  if (cs) {
    cs.addEventListener("change", () => {
      adminState.ui.selectedClassFilter = cs.value;
      renderAnalyticsSection(root, section);
    });
  }
}

export function renderAnalyticsSection(root, section) {
  if (section === "overview") return renderOverview(root);
  if (section === "classes") return renderClasses(root);
  if (section === "results") return renderResults(root);
  if (section === "outcomes") return renderOutcomes(root);
  if (section === "process") return renderProcess(root);
  if (section === "bloom") return renderBloom(root);
  if (section === "compare") return renderCompare(root);
}

// ============================================================================
// 1. GENEL BAKIŞ
// ============================================================================
function renderOverview(root) {
  const activeStudents = adminState.students.filter((s) => s.active !== false);
  const agg = aggregateEvaluations(adminState.evaluatedAttempts);
  const latestTest = adminState.tests[0] || null;
  const recent = adminState.evaluatedAttempts.slice(0, 8);

  root.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="text-2xl font-black text-slate-900">Genel Bakış</h2>
        <p class="text-xs sm:text-sm text-slate-500 font-semibold">Tüm şubelerin canlı sınav, öğrenme çıktısı ve sınıf içi takip özeti.</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button data-goto="classroom" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs">📋 Hızlı Yoklama / Ödev</button>
        <button data-goto="tests" class="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold text-xs">📤 Yeni Test Yükle</button>
        <button data-goto="students" class="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-extrabold text-xs">👩‍🎓 Sınıf Listesi Ekle</button>
      </div>
    </div>

    <div class="grid grid-cols-2 lg:grid-cols-5 gap-4">
      <div class="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm"><div class="text-xs font-bold text-slate-500">Aktif Öğrenci</div><div class="text-3xl font-black text-slate-900 mt-1">${activeStudents.length}</div><div class="text-[11px] font-bold text-teal-700">${CLASSES.length} şube tanımlı</div></div>
      <div class="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm"><div class="text-xs font-bold text-slate-500">Yayınlı Test</div><div class="text-3xl font-black text-teal-700 mt-1">${adminState.tests.length}</div><div class="text-[11px] font-bold text-slate-500">${adminState.tests.filter((t) => t.active).length} tanesi aktif</div></div>
      <div class="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm"><div class="text-xs font-bold text-slate-500">Toplam Çözüm</div><div class="text-3xl font-black text-indigo-700 mt-1">${adminState.evaluatedAttempts.length}</div><div class="text-[11px] font-bold text-slate-500">Tüm geçmiş girişimler</div></div>
      <div class="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm"><div class="text-xs font-bold text-slate-500">Genel Ortalama</div><div class="text-3xl font-black text-emerald-700 mt-1">${agg.count ? `%${agg.avgScore}` : "-"}</div><div class="text-[11px] font-bold text-slate-500">${agg.count ? `Ort. ${agg.avgCorrect}D / ${agg.avgWrong}Y` : "Henüz veri yok"}</div></div>
      <div class="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm col-span-2 lg:col-span-1"><div class="text-xs font-bold text-slate-500">Sınıf İçi Oturum</div><div class="text-3xl font-black text-amber-600 mt-1">${adminState.classroomSessions.length}</div><div class="text-[11px] font-bold text-slate-500">Yoklama & ödev kaydı</div></div>
    </div>

    ${latestTest ? `
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <section class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-3">
        <div>
          <h3 class="font-black text-slate-900">Son Test Şube Katılımı</h3>
          <p class="text-xs text-slate-500 font-semibold">${escapeHtml(latestTest.title)}</p>
        </div>
        <div class="h-56"><canvas id="ov-class-chart"></canvas></div>
      </section>

      <section class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-3">
        <h3 class="font-black text-slate-900">Süreç Bileşeni Genel Durumu</h3>
        ${agg.processes.length === 0 ? `<div class="p-6 text-center text-xs font-bold text-slate-500">Öğrenciler test çözdükçe süreç bileşeni analizi otomatik dolacaktır.</div>` : `
          <div class="space-y-3 pt-1">
            ${agg.processes.map((p) => `
              <div class="space-y-1">
                <div class="flex justify-between text-xs"><span class="font-extrabold text-slate-800">${escapeHtml(p.code)}</span><span class="font-black">%${p.percent}</span></div>
                <div class="text-[11px] text-slate-500 truncate">${escapeHtml(p.text)}</div>
                <div class="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden"><div class="h-full ${barColor(p.percent)}" style="width:${p.percent}%"></div></div>
              </div>`).join("")}
          </div>`}
      </section>
    </div>` : `
    <div class="bg-amber-50 border border-amber-200 rounded-3xl p-6 text-sm font-bold text-amber-950 space-y-2">
      <div>🚀 Başlamak için iki hızlı adım:</div>
      <ol class="list-decimal list-inside space-y-1 text-xs sm:text-sm font-semibold">
        <li><strong>3. Öğrenciler & Kodlar</strong> menüsünden sınıf listelerinizi kopyala-yapıştır ile ekleyin.</li>
        <li><strong>4. Test Yönetimi</strong> menüsünden test JSON dosyasını yükleyip yayınlayın.</li>
      </ol>
    </div>`}

    <section class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-3">
      <div class="flex items-center justify-between">
        <h3 class="font-black text-slate-900">Son Tamamlanan Sınavlar</h3>
        <button data-goto="results" class="text-xs font-extrabold text-teal-700 hover:underline">Tümünü Gör →</button>
      </div>
      ${recent.length === 0 ? `<div class="text-xs font-bold text-slate-500 py-4 text-center">Henüz sınav tamamlayan öğrenci yok.</div>` : `
        <div class="overflow-x-auto">
          <table class="w-full text-xs sm:text-sm">
            <thead><tr class="border-b text-left text-slate-500"><th class="py-2">Öğrenci</th><th class="py-2">Sınıf</th><th class="py-2">Test</th><th class="py-2">D/Y/B</th><th class="py-2">Puan</th><th class="py-2 text-right">Tarih</th></tr></thead>
            <tbody class="divide-y divide-slate-100">
              ${recent.map((ev) => `
                <tr class="hover:bg-slate-50">
                  <td class="py-2 font-extrabold"><button type="button" data-open-stu="${escapeHtml(ev.studentUid)}" class="hover:text-teal-700 hover:underline">${escapeHtml(ev.studentName)}</button></td>
                  <td class="py-2 font-bold text-teal-800">${escapeHtml(ev.classId)}</td>
                  <td class="py-2 text-slate-700">${escapeHtml(ev.testTitle)}</td>
                  <td class="py-2 font-bold">${ev.correct}D / ${ev.wrong}Y / ${ev.blank}B</td>
                  <td class="py-2"><button type="button" data-open-att="${escapeHtml(ev.id)}" class="px-2 py-0.5 rounded border font-black ${pctColor(ev.percent)}">${ev.score}</button>${ev.isFastSolve ? ` <span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-black" title="2 dakikanın altında çözüldü">⚡</span>` : ""}</td>
                  <td class="py-2 text-right text-xs text-slate-500">${formatDateTr(ev.submittedAt)}</td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>`}
    </section>
  `;

  root.querySelectorAll("[data-goto]").forEach((b) => b.addEventListener("click", () => navigateTo(b.dataset.goto)));
  root.querySelectorAll("[data-open-stu]").forEach((b) => b.addEventListener("click", () => openStudentDetailModal(b.dataset.openStu)));
  root.querySelectorAll("[data-open-att]").forEach((b) => b.addEventListener("click", () => openAttemptDetailModal(b.dataset.openAtt)));

  if (latestTest) {
    const solvedCounts = CLASSES.map((c) => getLatestAttemptsForTest(latestTest.id, c).length);
    const totalCounts = CLASSES.map((c) => activeStudents.filter((s) => s.classId === c).length);
    const avgs = CLASSES.map((c) => aggregateEvaluations(getLatestAttemptsForTest(latestTest.id, c)).avgScore);
    registerChart(new Chart(root.querySelector("#ov-class-chart"), {
      type: "bar",
      data: {
        labels: CLASSES.map((c, i) => `${c} (${solvedCounts[i]}/${totalCounts[i]})`),
        datasets: [{ label: "Sınıf Başarı Ort. (%)", data: avgs, backgroundColor: ["#0f766e", "#0284c7", "#6366f1", "#d97706", "#10b981", "#ec4899"], borderRadius: 8 }]
      },
      options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, max: 100, ticks: { callback: (v) => `%${v}` } } }, plugins: { legend: { display: false } } }
    }));
  }
}

// ============================================================================
// 2. SINIFLARIM (Şube Kartları + Öğrenci Listesi + Çözmeyenleri Kopyala)
// ============================================================================

function printClassAnalysisPdf(targetClasses, testId) {
  const todayStr = new Date().toLocaleDateString("tr-TR", { day: "2-digit", month: "long", year: "numeric" });
  const testObj = testId ? adminState.tests.find((t) => t.id === testId) : null;
  const testLabel = testObj ? testObj.title : "Tüm Testler (Genel Ortalama)";

  const validClasses = targetClasses.filter((cls) =>
    adminState.students.some((s) => s.classId === cls && s.active !== false)
  );
  if (!validClasses.length) {
    alert("PDF oluşturmak için seçili sınıflarda aktif öğrenci bulunamadı.");
    return;
  }

  const pagesHtml = validClasses.map((clsName, pageIdx) => {
    const roster = adminState.students.filter((s) => s.classId === clsName && s.active !== false);
    const evals = testId
      ? getLatestAttemptsForTest(testId, clsName)
      : adminState.evaluatedAttempts.filter((e) => e.classId === clsName);

    const evalByStu = {};
    if (testId) {
      evals.forEach((e) => { evalByStu[e.studentUid] = e; });
    } else {
      const grouped = {};
      evals.forEach((e) => {
        if (!grouped[e.studentUid]) grouped[e.studentUid] = [];
        grouped[e.studentUid].push(e);
      });
      Object.entries(grouped).forEach(([uid, list]) => {
        const cnt = list.length;
        evalByStu[uid] = {
          correct: +(list.reduce((s, x) => s + x.correct, 0) / cnt).toFixed(1),
          wrong: +(list.reduce((s, x) => s + x.wrong, 0) / cnt).toFixed(1),
          blank: +(list.reduce((s, x) => s + x.blank, 0) / cnt).toFixed(1),
          score: Math.round(list.reduce((s, x) => s + x.score, 0) / cnt),
          percent: Math.round(list.reduce((s, x) => s + x.percent, 0) / cnt),
          durationSeconds: Math.round(list.reduce((s, x) => s + (x.durationSeconds || 0), 0) / cnt),
          attemptCount: cnt
        };
      });
    }

    const agg = aggregateEvaluations(evals);
    const solvedRows = [];
    const unsolvedRows = [];

    roster.forEach((stu) => {
      const ev = evalByStu[stu.uid];
      if (ev) solvedRows.push({ stu, ev });
      else unsolvedRows.push({ stu, ev: null });
    });

    solvedRows.sort((a, b) => (b.ev.score - a.ev.score) || (b.ev.correct - a.ev.correct) || a.stu.fullName.localeCompare(b.stu.fullName, "tr"));
    unsolvedRows.sort((a, b) => a.stu.fullName.localeCompare(b.stu.fullName, "tr"));
    const orderedRows = [...solvedRows, ...unsolvedRows];

    const maxScore = solvedRows.length ? solvedRows[0].ev.score : "-";
    const minScore = solvedRows.length ? solvedRows[solvedRows.length - 1].ev.score : "-";
    const partRate = roster.length ? Math.round((solvedRows.length / roster.length) * 100) : 0;
    const mostMissed = [...agg.items].sort((a, b) => b.wrongRate - a.wrongRate).slice(0, 5);

    return `
      <div style="font-family: 'Nunito', 'DejaVu Sans', system-ui, sans-serif; color: #0f172a; padding: 4px; ${pageIdx > 0 ? "page-break-before: always; break-before: page;" : ""}">
        <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:3px solid #0f766e; padding-bottom:10px; margin-bottom:12px;">
          <div style="display:flex; align-items:center; gap:10px;">
            <div style="background:#0f766e; color:#ffffff; font-size:18px; font-weight:900; padding:7px 14px; border-radius:10px; text-align:center; line-height:1.1;">
              ${escapeHtml(clsName)}
              <div style="font-size:8px; font-weight:700; opacity:0.85; letter-spacing:0.5px; margin-top:2px;">SINIF ANALİZİ</div>
            </div>
            <div>
              <div style="font-size:9px; font-weight:800; color:#0f766e; text-transform:uppercase; letter-spacing:0.7px;">${escapeHtml(PLATFORM_TITLE)}</div>
              <div style="font-size:16px; font-weight:900; color:#0f172a; line-height:1.2;">Şube Başarı Sıralaması ve Sınav Analiz Raporu</div>
              <div style="font-size:10px; font-weight:700; color:#475569;">Test: <strong style="color:#0f172a;">${escapeHtml(testLabel)}</strong></div>
            </div>
          </div>
          <div style="text-align:right; font-size:9.5px; color:#475569; line-height:1.45;">
            <div>Rapor Tarihi: <strong style="color:#0f172a;">${todayStr}</strong></div>
            <div>Sınıf Mevcudu: <strong style="color:#0f172a;">${roster.length} Öğrenci</strong></div>
            <div>Katılım: <strong style="color:#0f766e;">${solvedRows.length} Çözdü</strong> / ${unsolvedRows.length} Çözmedi</div>
          </div>
        </div>

        <div style="display:grid; grid-template-columns: repeat(4, 1fr); gap:8px; margin-bottom:12px;">
          <div style="background:#f0fdfa; border:1px solid #99f6e4; border-radius:8px; padding:8px; text-align:center;">
            <div style="font-size:8px; font-weight:800; color:#0f766e;">SINIF ORTALAMASI</div>
            <div style="font-size:18px; font-weight:900; color:#134e4a;">${agg.count ? `%${agg.avgScore}` : "-"}</div>
            <div style="font-size:8.5px; color:#475569; font-weight:700;">100 Üzerinden</div>
          </div>
          <div style="background:#eef2ff; border:1px solid #c7d2fe; border-radius:8px; padding:8px; text-align:center;">
            <div style="font-size:8px; font-weight:800; color:#4338ca;">KATILIM ORANI</div>
            <div style="font-size:18px; font-weight:900; color:#312e81;">%${partRate}</div>
            <div style="font-size:8.5px; color:#475569; font-weight:700;">${solvedRows.length} / ${roster.length} Öğrenci</div>
          </div>
          <div style="background:#f0fdf4; border:1px solid #bbf7d0; border-radius:8px; padding:8px; text-align:center;">
            <div style="font-size:8px; font-weight:800; color:#15803d;">ORTALAMA D / Y / B</div>
            <div style="font-size:15px; font-weight:900; color:#14532d; margin-top:2px;">${agg.avgCorrect}D • ${agg.avgWrong}Y • ${agg.avgBlank}B</div>
            <div style="font-size:8.5px; color:#475569; font-weight:700;">Soru Bazlı Ortalama</div>
          </div>
          <div style="background:#fffbeb; border:1px solid #fde68a; border-radius:8px; padding:8px; text-align:center;">
            <div style="font-size:8px; font-weight:800; color:#b45309;">EN YÜKSEK / EN DÜŞÜK</div>
            <div style="font-size:17px; font-weight:900; color:#78350f;">${maxScore} / ${minScore}</div>
            <div style="font-size:8.5px; color:#475569; font-weight:700;">Puan Aralığı</div>
          </div>
        </div>

        <table style="width:100%; border-collapse:collapse; font-size:9.3px; margin-bottom:12px;">
          <thead>
            <tr style="background:#0f766e; color:#ffffff;">
              <th style="border:1px solid #0d9488; padding:5px 4px; width:30px;">Sıra</th>
              <th style="border:1px solid #0d9488; padding:5px 4px; width:44px;">No</th>
              <th style="border:1px solid #0d9488; padding:5px 6px; text-align:left;">Öğrenci Adı Soyadı</th>
              <th style="border:1px solid #0d9488; padding:5px 4px; width:58px;">Durum</th>
              <th style="border:1px solid #0d9488; padding:5px 4px; width:42px;">Doğru</th>
              <th style="border:1px solid #0d9488; padding:5px 4px; width:42px;">Yanlış</th>
              <th style="border:1px solid #0d9488; padding:5px 4px; width:38px;">Boş</th>
              <th style="border:1px solid #0d9488; padding:5px 4px; width:56px;">Puan</th>
              <th style="border:1px solid #0d9488; padding:5px 4px; width:48px;">Süre</th>
            </tr>
          </thead>
          <tbody>
            ${orderedRows.map(({ stu, ev }, idx) => {
              const bg = idx % 2 === 0 ? "#ffffff" : "#f8fafc";
              const rankTxt = ev ? (idx === 0 ? "🥇 1" : idx === 1 ? "🥈 2" : idx === 2 ? "🥉 3" : String(idx + 1)) : "-";
              const scoreStyle = !ev ? "background:#f1f5f9; color:#64748b;" : ev.score >= 80 ? "background:#dcfce7; color:#166534;" : ev.score >= 60 ? "background:#fef3c7; color:#92400e;" : "background:#ffe4e6; color:#9f1239;";
              return `
                <tr style="background:${bg}; page-break-inside:avoid;">
                  <td style="border:1px solid #cbd5e1; padding:4px; text-align:center; font-weight:900; color:#334155;">${rankTxt}</td>
                  <td style="border:1px solid #cbd5e1; padding:4px; text-align:center; font-weight:700; color:#64748b;">${escapeHtml(stu.schoolNo || "-")}</td>
                  <td style="border:1px solid #cbd5e1; padding:4px 6px; font-weight:800; color:#0f172a;">${escapeHtml(stu.fullName)}</td>
                  <td style="border:1px solid #cbd5e1; padding:4px; text-align:center; font-weight:800; font-size:8.3px;">
                    ${ev ? `<span style="color:#15803d;">✓ Çözdü</span>` : `<span style="color:#b45309;">○ Çözmedi</span>`}
                  </td>
                  <td style="border:1px solid #cbd5e1; padding:4px; text-align:center; font-weight:800; color:#166534;">${ev ? ev.correct : "-"}</td>
                  <td style="border:1px solid #cbd5e1; padding:4px; text-align:center; font-weight:800; color:#9f1239;">${ev ? ev.wrong : "-"}</td>
                  <td style="border:1px solid #cbd5e1; padding:4px; text-align:center; font-weight:700; color:#92400e;">${ev ? ev.blank : "-"}</td>
                  <td style="border:1px solid #cbd5e1; padding:4px; text-align:center;">
                    <span style="display:inline-block; padding:1px 6px; border-radius:8px; font-weight:900; font-size:8.8px; ${scoreStyle}">${ev ? `${ev.score}` : "-"}</span>
                  </td>
                  <td style="border:1px solid #cbd5e1; padding:4px; text-align:center; font-weight:700; color:#475569;">${ev ? formatDuration(ev.durationSeconds) : "-"}</td>
                </tr>`;
            }).join("")}
          </tbody>
        </table>

        <div style="display:grid; grid-template-columns: 1.3fr 1fr; gap:10px; margin-bottom:12px; page-break-inside:avoid;">
          <div style="background:#fff1f2; border:1px solid #fecdd3; border-radius:8px; padding:8px 10px;">
            <div style="font-size:9.5px; font-weight:900; color:#9f1239; margin-bottom:4px;">⚠️ En Çok Yanlış / Boş Yapılan Sorular</div>
            ${mostMissed.length === 0 ? `<div style="font-size:8.5px; color:#64748b;">Henüz soru verisi bulunmuyor.</div>` : `
              <table style="width:100%; border-collapse:collapse; font-size:8.4px;">
                ${mostMissed.map((it) => `
                  <tr style="border-bottom:1px solid #ffe4e6;">
                    <td style="padding:3px 2px; font-weight:900; color:#0f172a; width:48px;">Soru ${it.number}</td>
                    <td style="padding:3px 4px; color:#475569; font-weight:700;">${escapeHtml(it.processCode || "-")} • ${escapeHtml(it.bloomLevel || "-")}</td>
                    <td style="padding:3px 2px; text-align:right; font-weight:900; color:#be123c; width:56px;">%${it.wrongRate} Hata</td>
                  </tr>`).join("")}
              </table>`}
          </div>

          <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:8px 10px;">
            <div style="font-size:9.5px; font-weight:900; color:#0f766e; margin-bottom:4px;">🧩 Süreç Bileşeni & Bloom Özeti</div>
            ${agg.processes.length === 0 ? `<div style="font-size:8.5px; color:#64748b;">Veri yok.</div>` : `
              <div style="font-size:8.3px; line-height:1.5; color:#1e293b;">
                <div><strong>Süreç:</strong> ${agg.processes.map((p) => `${escapeHtml(p.code)} (%${p.percent})`).join(" • ")}</div>
                <div style="margin-top:3px;"><strong>Bloom:</strong> ${agg.blooms.map((b) => `${escapeHtml(b.level)} (%${b.percent})`).join(" • ")}</div>
              </div>`}
          </div>
        </div>

        <div style="display:flex; justify-content:space-between; align-items:flex-end; border-top:1.5px solid #cbd5e1; padding-top:8px; font-size:8.2px; color:#64748b;">
          <div>
            <div><strong>DKAB Akademi Ölçme ve Değerlendirme Sistemi</strong> • ${escapeHtml(clsName)} Şubesi Başarı Sıralaması</div>
            <div>Not: Sıralama, öğrencilerin seçili testteki son resmi denemelerine göre otomatik hesaplanmıştır.</div>
          </div>
          <div style="text-align:center; width:150px;">
            <div style="border-bottom:1px solid #475569; height:22px; margin-bottom:3px;"></div>
            <div style="font-weight:800; color:#0f172a; font-size:9px;">DKAB Öğretmeni</div>
          </div>
        </div>
      </div>
    `;
  }).join("");

  triggerPrintHtml(pagesHtml);
}

function renderClasses(root) {
  const testId = adminState.ui.selectedTestId || adminState.tests[0]?.id || "";
  const activeDetailClass = adminState.ui.selectedClassDetail;
  const selectedTestObj = adminState.tests.find((t) => t.id === testId);

  const cardsHtml = CLASSES.map((cls) => {
    const roster = adminState.students.filter((s) => s.classId === cls && s.active !== false);
    const evals = testId ? getLatestAttemptsForTest(testId, cls) : adminState.evaluatedAttempts.filter((e) => e.classId === cls);
    const solvedIds = new Set(evals.map((e) => e.studentUid));
    const agg = aggregateEvaluations(evals);
    const notSolved = Math.max(0, roster.length - solvedIds.size);
    const selectedBorder = activeDetailClass === cls ? "border-teal-600 ring-2 ring-teal-200" : "border-slate-200 hover:border-teal-400";

    return `
      <div data-select-class="${escapeHtml(cls)}" class="cursor-pointer bg-white rounded-3xl p-5 border-2 shadow-sm transition space-y-3 ${selectedBorder}">
        <div class="flex items-center justify-between">
          <span class="text-xl font-black text-teal-800">${escapeHtml(cls)}</span>
          <span class="px-2.5 py-1 rounded-full text-xs font-black border ${agg.count ? pctColor(agg.avgScore) : "bg-slate-100 text-slate-600 border-slate-200"}">${agg.count ? `Ort: %${agg.avgScore}` : "Veri Yok"}</span>
        </div>
        <div class="grid grid-cols-3 gap-2 text-center text-xs">
          <div class="p-2 rounded-xl bg-slate-50"><div class="font-black text-slate-900">${roster.length}</div><div class="text-[10px] text-slate-500 font-bold">Mevcut</div></div>
          <div class="p-2 rounded-xl bg-emerald-50"><div class="font-black text-emerald-700">${solvedIds.size}</div><div class="text-[10px] text-emerald-700 font-bold">Çözen</div></div>
          <div class="p-2 rounded-xl bg-amber-50"><div class="font-black text-amber-800">${notSolved}</div><div class="text-[10px] text-amber-800 font-bold">Çözmeyen</div></div>
        </div>
        <div class="text-[11px] font-bold text-slate-600 flex justify-between pt-1 border-t border-slate-100">
          <span>Doğru Ort: <strong>${agg.avgCorrect}</strong></span>
          <span>Yanlış: <strong>${agg.avgWrong}</strong></span>
          <span>Boş: <strong>${agg.avgBlank}</strong></span>
        </div>
        <div class="text-xs font-extrabold text-teal-700 text-right">Detayı & Öğrenci Listesini Aç →</div>
      </div>`;
  }).join("");

  let detailHtml = "";
  let unsolvedForDetail = [];
  if (activeDetailClass) {
    const roster = adminState.students.filter((s) => s.classId === activeDetailClass && s.active !== false);
    const evals = testId ? getLatestAttemptsForTest(testId, activeDetailClass) : adminState.evaluatedAttempts.filter((e) => e.classId === activeDetailClass);
    const evalByStu = {};
    evals.forEach((e) => { evalByStu[e.studentUid] = e; });
    unsolvedForDetail = roster.filter((s) => !evalByStu[s.uid]);
    const agg = aggregateEvaluations(evals);
    const mostMissed = [...agg.items].sort((a, b) => b.wrongRate - a.wrongRate).slice(0, 5);

    detailHtml = `
      <section class="bg-white rounded-3xl p-5 sm:p-6 border-2 border-teal-200 shadow-sm space-y-5">
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h3 class="text-xl font-black text-slate-900">${escapeHtml(activeDetailClass)} Sınıfı Ayrıntılı Analizi</h3>
            <p class="text-xs font-semibold text-slate-500">Öğrenci adına tıklayarak kişisel analiz ekranını, düzenlemeyi ve veli özetini açabilirsiniz.</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button id="btn-copy-unsolved" type="button" class="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold shadow">📋 Çözmeyenleri Kopyala (${unsolvedForDetail.length})</button>
            <button id="btn-print-single-cls-pdf" type="button" class="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-extrabold shadow">🖨️ ${escapeHtml(activeDetailClass)} A4 PDF Raporu</button>
            <button id="btn-close-cls-detail" type="button" class="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold">Kapat ✕</button>
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div class="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
            <h4 class="font-black text-xs uppercase text-teal-800">Öğrenme Çıktısı & Süreç Başarıları</h4>
            ${agg.processes.length === 0 ? `<div class="text-xs text-slate-500">Henüz sınav verisi yok.</div>` : agg.processes.map((p) => `
              <div class="space-y-1 text-xs">
                <div class="flex justify-between"><span class="font-bold">${escapeHtml(p.code)} (n=${p.questionCount})</span><strong>%${p.percent}</strong></div>
                <div class="w-full h-2 bg-slate-200 rounded-full overflow-hidden"><div class="h-full ${barColor(p.percent)}" style="width:${p.percent}%"></div></div>
              </div>`).join("")}
          </div>

          <div class="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
            <h4 class="font-black text-xs uppercase text-indigo-800">Bilişsel Düzey (Bloom) Başarıları</h4>
            ${agg.blooms.length === 0 ? `<div class="text-xs text-slate-500">Henüz sınav verisi yok.</div>` : agg.blooms.map((b) => `
              <div class="space-y-1 text-xs">
                <div class="flex justify-between"><span class="font-bold">${escapeHtml(b.level)} (n=${b.questionCount})</span><strong>%${b.percent}</strong></div>
                <div class="w-full h-2 bg-slate-200 rounded-full overflow-hidden"><div class="h-full ${barColor(b.percent)}" style="width:${b.percent}%"></div></div>
              </div>`).join("")}
          </div>

          <div class="p-4 rounded-2xl bg-rose-50/50 border border-rose-200 space-y-2">
            <h4 class="font-black text-xs uppercase text-rose-800">En Çok Yanlış / Boş Yapılan Sorular</h4>
            ${mostMissed.length === 0 ? `<div class="text-xs text-slate-500">Henüz veri yok.</div>` : mostMissed.map((it) => `
              <div class="p-2 rounded-xl bg-white border border-rose-100 text-xs flex items-center justify-between gap-2">
                <div class="truncate"><strong>Soru ${it.number}</strong> <span class="text-slate-500">(${escapeHtml(it.processCode)} • ${escapeHtml(it.bloomLevel)})</span></div>
                <span class="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-black shrink-0">%${it.wrongRate} Hata</span>
              </div>`).join("")}
          </div>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-xs sm:text-sm">
            <thead>
              <tr class="border-b-2 text-left text-slate-500">
                <th class="py-2">No</th><th class="py-2">Ad Soyad</th><th class="py-2">Durum</th><th class="py-2">Doğru / Yanlış / Boş</th><th class="py-2">Puan</th><th class="py-2 text-right">Profil</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${roster.map((s) => {
                const ev = evalByStu[s.uid];
                return `
                  <tr class="hover:bg-slate-50">
                    <td class="py-2.5 text-slate-500 font-bold">${escapeHtml(s.schoolNo || "-")}</td>
                    <td class="py-2.5 font-extrabold"><button type="button" data-open-stu="${escapeHtml(s.uid)}" class="text-slate-900 hover:text-teal-700 hover:underline">${escapeHtml(s.fullName)}</button></td>
                    <td class="py-2.5">${ev ? `<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-black">✓ Çözdü</span>` : `<span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-black">○ Çözmedi</span>`}</td>
                    <td class="py-2.5 font-bold">${ev ? `${ev.correct}D / ${ev.wrong}Y / ${ev.blank}B` : "-"}</td>
                    <td class="py-2.5">${ev ? `<span class="px-2 py-0.5 rounded border font-black ${pctColor(ev.percent)}">${ev.score}</span>${ev.isFastSolve ? ` <span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-black" title="2 dakikanın altında çözüldü">⚡</span>` : ""}` : "-"}</td>
                    <td class="py-2.5 text-right"><button type="button" data-open-stu="${escapeHtml(s.uid)}" class="px-3 py-1 rounded-lg bg-teal-50 text-teal-800 font-bold text-xs hover:bg-teal-100">Kişisel Analiz →</button></td>
                  </tr>`;
              }).join("")}
            </tbody>
          </table>
        </div>
      </section>`;
  }

  root.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="text-2xl font-black text-slate-900">Sınıflarım</h2>
        <p class="text-xs sm:text-sm text-slate-500 font-semibold">Şube kartına tıklayarak öğrenci listesini, çözmeyenleri ve en çok zorlanılan soruları görüntüleyin.</p>
      </div>
      <button id="btn-print-all-cls-pdf" type="button" class="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-extrabold text-xs sm:text-sm shadow">🖨️ Tüm Sınıflar A4 PDF Raporu</button>
    </div>
    ${renderTestFilterBar(testId, false)}
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">${cardsHtml}</div>
    ${detailHtml}
  `;

  bindFilterBar(root, "classes");
  root.querySelectorAll("[data-select-class]").forEach((el) => {
    el.addEventListener("click", () => { adminState.ui.selectedClassDetail = el.dataset.selectClass; renderClasses(root); });
  });
  root.querySelector("#btn-close-cls-detail")?.addEventListener("click", () => { adminState.ui.selectedClassDetail = null; renderClasses(root); });
  root.querySelector("#btn-copy-unsolved")?.addEventListener("click", () => {
    if (!unsolvedForDetail.length) {
      showToast(`Harika! ${activeDetailClass} sınıfında bu testi çözmeyen öğrenci yok.`);
      return;
    }
    const testTitle = selectedTestObj ? selectedTestObj.title : "Atanan Test";
    const lines = [
      `📢 *${activeDetailClass} – ${testTitle}*`,
      `Henüz testi tamamlamayan öğrencilerimiz (${unsolvedForDetail.length} kişi):`,
      ``,
      ...unsolvedForDetail.map((s, idx) => `${idx + 1}. ${s.fullName}`),
      ``,
      `Lütfen en kısa sürede DKAB Akademi üzerinden testimizi tamamlayalım.`
    ];
    copyToClipboard(lines.join("\n"), `${activeDetailClass} çözmeyenler listesi (${unsolvedForDetail.length} kişi) kopyalandı!`);
  });
  root.querySelector("#btn-print-single-cls-pdf")?.addEventListener("click", () => { if (activeDetailClass) printClassAnalysisPdf([activeDetailClass], testId); });
  root.querySelector("#btn-print-all-cls-pdf")?.addEventListener("click", () => { printClassAnalysisPdf(CLASSES, testId); });
  root.querySelectorAll("[data-open-stu]").forEach((b) => b.addEventListener("click", () => openStudentDetailModal(b.dataset.openStu)));
}

// ============================================================================
// 5. SINAV SONUÇLARI (Tüm Girişimler + Seçerek Silme + Hızlı Çözüm Uyarısı)
// ============================================================================
function renderResults(root) {
  const testId = adminState.ui.selectedTestId || "";
  const cls = adminState.ui.selectedClassFilter || "ALL";
  const rows = adminState.evaluatedAttempts.filter((e) => (!testId || e.testId === testId) && (cls === "ALL" || e.classId === cls));

  root.innerHTML = `
    <div>
      <h2 class="text-2xl font-black text-slate-900">Sınav Sonuçları (Tüm Girişimler)</h2>
      <p class="text-xs sm:text-sm text-slate-500 font-semibold">Öğrencilerin tüm denemeleri listelenir. 2 dakikanın altında bitirilen testler <strong>⚡ Hızlı</strong> uyarısıyla işaretlenir.</p>
    </div>
    ${renderTestFilterBar(testId, true, cls)}
    <section class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-3">
      ${rows.length === 0 ? `<div class="p-8 text-center text-sm font-bold text-slate-500">Seçili filtrede sınav kaydı bulunmuyor.</div>` : `
        <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
          <div class="text-xs font-extrabold text-slate-600">Toplam <span class="text-slate-900">${rows.length}</span> sınav kaydı</div>
          <button id="btn-res-del-selected" type="button" disabled class="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:bg-slate-200 disabled:text-slate-400 text-white font-black text-xs transition shadow-xs">
            🗑️ Seçilenleri Sil (<span id="res-sel-count">0</span>)
          </button>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-xs sm:text-sm">
            <thead>
              <tr class="border-b-2 text-left text-slate-500">
                <th class="py-2.5 pr-2 w-8"><input type="checkbox" id="res-select-all" title="Tümünü Seç" class="w-4 h-4 accent-rose-600 cursor-pointer" /></th>
                <th class="py-2.5">Öğrenci</th><th class="py-2.5">Sınıf</th><th class="py-2.5">Test</th><th class="py-2.5">Deneme</th><th class="py-2.5">D / Y / B</th><th class="py-2.5">Puan</th><th class="py-2.5">Süre</th><th class="py-2.5">Tarih</th><th class="py-2.5 text-right">İşlem</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              ${rows.map((ev) => `
                <tr class="hover:bg-slate-50">
                  <td class="py-2.5 pr-2"><input type="checkbox" class="res-att-chk w-4 h-4 accent-rose-600 cursor-pointer" value="${escapeHtml(ev.id)}" /></td>
                  <td class="py-2.5 font-extrabold"><button type="button" data-open-stu="${escapeHtml(ev.studentUid)}" class="hover:text-teal-700 hover:underline">${escapeHtml(ev.studentName)}</button></td>
                  <td class="py-2.5 font-bold text-teal-800">${escapeHtml(ev.classId)}</td>
                  <td class="py-2.5 font-semibold text-slate-700">${escapeHtml(ev.testTitle)}</td>
                  <td class="py-2.5 text-slate-500 font-bold">#${ev.attemptNumber}</td>
                  <td class="py-2.5 font-bold">${ev.correct}D / ${ev.wrong}Y / ${ev.blank}B</td>
                  <td class="py-2.5"><span class="px-2.5 py-0.5 rounded border font-black ${pctColor(ev.percent)}">${ev.score} (%${ev.percent})</span></td>
                  <td class="py-2.5 text-slate-500 font-semibold whitespace-nowrap">
                    ${formatDuration(ev.durationSeconds)}
                    ${ev.isFastSolve ? `<span class="ml-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black" title="2 dakikanın altında bitirildi">⚡ Hızlı</span>` : ""}
                  </td>
                  <td class="py-2.5 text-slate-500 text-xs">${formatDateTr(ev.submittedAt)}</td>
                  <td class="py-2.5 text-right whitespace-nowrap">
                    <div class="inline-flex items-center gap-1.5">
                      <button type="button" data-open-att="${escapeHtml(ev.id)}" class="px-3 py-1 rounded-lg bg-teal-700 text-white font-bold text-xs hover:bg-teal-800">İncele</button>
                      <button type="button" data-del-att="${escapeHtml(ev.id)}" class="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs" title="Bu sınav kaydını sil">🗑️ Sil</button>
                    </div>
                  </td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>`}
    </section>
  `;

  bindFilterBar(root, "results");
  root.querySelectorAll("[data-open-stu]").forEach((b) => b.addEventListener("click", () => openStudentDetailModal(b.dataset.openStu)));
  root.querySelectorAll("[data-open-att]").forEach((b) => b.addEventListener("click", () => openAttemptDetailModal(b.dataset.openAtt)));

  const selectAllEl = root.querySelector("#res-select-all");
  const delSelBtn = root.querySelector("#btn-res-del-selected");
  const selCountEl = root.querySelector("#res-sel-count");
  const getChks = () => [...root.querySelectorAll(".res-att-chk")];

  const syncSelectionUi = () => {
    const chks = getChks();
    const checked = chks.filter((c) => c.checked);
    if (selCountEl) selCountEl.textContent = String(checked.length);
    if (delSelBtn) delSelBtn.disabled = checked.length === 0;
    if (selectAllEl) selectAllEl.checked = chks.length > 0 && checked.length === chks.length;
  };

  selectAllEl?.addEventListener("change", () => {
    getChks().forEach((c) => { c.checked = selectAllEl.checked; });
    syncSelectionUi();
  });

  getChks().forEach((c) => c.addEventListener("change", syncSelectionUi));

  delSelBtn?.addEventListener("click", async () => {
    const ids = getChks().filter((c) => c.checked).map((c) => c.value);
    if (!ids.length) return;
    if (!confirm(`Seçili ${ids.length} sınav kaydını kalıcı olarak silmek istediğinize emin misiniz?`)) return;
    await deleteAttemptsByIds(ids);
  });

  root.querySelectorAll("[data-del-att]").forEach((b) => {
    b.addEventListener("click", async () => {
      const ev = rows.find((x) => x.id === b.dataset.delAtt);
      if (!ev) return;
      if (!confirm(`${ev.studentName} (${ev.classId}) – ${ev.testTitle} (#${ev.attemptNumber}) sınav kaydını silmek istediğinize emin misiniz?`)) return;
      await deleteAttemptsByIds([ev.id]);
    });
  });
}

// ============================================================================
// 6. ÖĞRENME ALANI VE ÇIKTI ANALİZİ
// ============================================================================
function renderOutcomes(root) {
  const testId = adminState.ui.selectedTestId || "";
  const cls = adminState.ui.selectedClassFilter || "ALL";
  const evals = testId ? getLatestAttemptsForTest(testId, cls) : adminState.evaluatedAttempts.filter((e) => cls === "ALL" || e.classId === cls);
  const agg = aggregateEvaluations(evals);

  root.innerHTML = `
    <div>
      <h2 class="text-2xl font-black text-slate-900">Öğrenme Alanı ve Çıktı Analizi</h2>
      <p class="text-xs sm:text-sm text-slate-500 font-semibold">Türkiye Yüzyılı Maarif Modeli öğrenme çıktılarındaki gerçek başarı oranları ve ölçüm sayıları (n).</p>
    </div>
    ${renderTestFilterBar(testId, true, cls)}
    ${agg.outcomes.length === 0 ? `<div class="bg-white rounded-3xl p-8 text-center border border-slate-200 font-bold text-slate-500">Seçili kapsamda analiz edilecek sınav sonucu yok.</div>` : `
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm"><h3 class="font-black text-slate-900 mb-3">Öğrenme Çıktısı Başarı Grafiği</h3><div class="h-64"><canvas id="chart-outcomes"></canvas></div></div>
        <div class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-3">
          <h3 class="font-black text-slate-900">Ayrıntılı Öğrenme Çıktısı Dökümü (${agg.count} öğrenci kaydı)</h3>
          ${agg.outcomes.map((o) => `
            <div class="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
              <div class="flex justify-between items-center gap-2"><span class="font-black text-teal-800 text-sm">${escapeHtml(o.code)} <span class="text-xs text-slate-500">(Soru Sayısı n=${o.questionCount})</span></span><span class="px-2.5 py-0.5 rounded border font-black text-xs ${pctColor(o.percent)}">%${o.percent}</span></div>
              <div class="text-xs font-bold text-slate-700">${escapeHtml(o.area)} – ${escapeHtml(o.text)}</div>
              <div class="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden"><div class="h-full ${barColor(o.percent)}" style="width:${o.percent}%"></div></div>
              ${o.questionCount === 1 ? `<div class="text-[11px] font-bold text-amber-700">⚠️ Tek soruyla (n=1) ölçüldüğü için tek başına kesin yeterlilik hükmü verilmez.</div>` : ""}
            </div>`).join("")}
        </div>
      </div>`}
  `;

  bindFilterBar(root, "outcomes");
  if (agg.outcomes.length) {
    registerChart(new Chart(root.querySelector("#chart-outcomes"), {
      type: "bar",
      data: {
        labels: agg.outcomes.map((o) => `${o.code} (n=${o.questionCount})`),
        datasets: [{ label: "Başarı (%)", data: agg.outcomes.map((o) => o.percent), backgroundColor: "#0f766e", borderRadius: 8 }]
      },
      options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, max: 100, ticks: { callback: (v) => `%${v}` } } }, plugins: { legend: { display: false } } }
    }));
  }
}

// ============================================================================
// 7. SÜREÇ BİLEŞENİ ANALİZİ
// ============================================================================
function renderProcess(root) {
  const testId = adminState.ui.selectedTestId || "";
  const cls = adminState.ui.selectedClassFilter || "ALL";
  const evals = testId ? getLatestAttemptsForTest(testId, cls) : adminState.evaluatedAttempts.filter((e) => cls === "ALL" || e.classId === cls);
  const agg = aggregateEvaluations(evals);

  root.innerHTML = `
    <div>
      <h2 class="text-2xl font-black text-slate-900">Süreç Bileşeni Analizi</h2>
      <p class="text-xs sm:text-sm text-slate-500 font-semibold">Öğrencilerin hangi süreç bileşeninde zorlandığını ve telafi gerektiren grubu tespit edin.</p>
    </div>
    ${renderTestFilterBar(testId, true, cls)}
    ${agg.processes.length === 0 ? `<div class="bg-white rounded-3xl p-8 text-center border border-slate-200 font-bold text-slate-500">Seçili kapsamda veri bulunmuyor.</div>` : `
      <div class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm"><h3 class="font-black text-slate-900 mb-3">Süreç Bileşeni Başarı Dağılımı</h3><div class="h-64"><canvas id="chart-process"></canvas></div></div>
      <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
        ${agg.processes.map((p) => {
          const struggling = evals.filter((ev) => {
            const match = ev.processes.find((x) => x.code === p.code);
            return match && match.percent < 60;
          });
          return `
            <div class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-3">
              <div class="flex items-center justify-between">
                <span class="font-black text-teal-800">${escapeHtml(p.code)}</span>
                <span class="px-2.5 py-0.5 rounded border font-black text-xs ${pctColor(p.percent)}">%${p.percent}</span>
              </div>
              <p class="text-xs font-semibold text-slate-700">${escapeHtml(p.text)}</p>
              <div class="text-[11px] font-bold text-slate-500">Soru Sayısı: n=${p.questionCount} • Katılımcı: ${agg.count}</div>
              <div class="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden"><div class="h-full ${barColor(p.percent)}" style="width:${p.percent}%"></div></div>
              <div class="pt-2 border-t border-slate-100 space-y-1">
                <div class="text-[11px] font-black text-rose-700">Destek Gerektiren Öğrenciler (&lt;%60): ${struggling.length}</div>
                <div class="flex flex-wrap gap-1">
                  ${struggling.length === 0 ? `<span class="text-[11px] text-emerald-700 font-bold">Tüm öğrenciler %60 üzerinde!</span>` : struggling.slice(0, 10).map((s) => `<button type="button" data-open-stu="${escapeHtml(s.studentUid)}" class="px-2 py-0.5 rounded bg-rose-50 text-rose-800 text-[11px] font-bold hover:bg-rose-100">${escapeHtml(s.studentName)} (${escapeHtml(s.classId)})</button>`).join("")}
                </div>
              </div>
            </div>`;
        }).join("")}
      </div>`}
  `;

  bindFilterBar(root, "process");
  root.querySelectorAll("[data-open-stu]").forEach((b) => b.addEventListener("click", () => openStudentDetailModal(b.dataset.openStu)));
  if (agg.processes.length) {
    registerChart(new Chart(root.querySelector("#chart-process"), {
      type: "bar",
      data: {
        labels: agg.processes.map((p) => `${p.code} (n=${p.questionCount})`),
        datasets: [{ label: "Başarı (%)", data: agg.processes.map((p) => p.percent), backgroundColor: agg.processes.map((p) => p.percent >= 80 ? "#10b981" : p.percent >= 60 ? "#f59e0b" : "#f43f5e"), borderRadius: 8 }]
      },
      options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, max: 100, ticks: { callback: (v) => `%${v}` } } }, plugins: { legend: { display: false } } }
    }));
  }
}

// ============================================================================
// 8. BİLİŞSEL BECERİ (BLOOM) ANALİZİ
// ============================================================================
function renderBloom(root) {
  const testId = adminState.ui.selectedTestId || "";
  const cls = adminState.ui.selectedClassFilter || "ALL";
  const evals = testId ? getLatestAttemptsForTest(testId, cls) : adminState.evaluatedAttempts.filter((e) => cls === "ALL" || e.classId === cls);
  const agg = aggregateEvaluations(evals);

  root.innerHTML = `
    <div>
      <h2 class="text-2xl font-black text-slate-900">Bilişsel Beceri Analizi (Bloom Yenilenmiş Taksonomi)</h2>
      <p class="text-xs sm:text-sm text-slate-500 font-semibold">Hatırlama’dan Değerlendirme ve Uyarlanmış Yaratma düzeyine kadar bilişsel profil analizi.</p>
    </div>
    ${renderTestFilterBar(testId, true, cls)}
    ${agg.blooms.length === 0 ? `<div class="bg-white rounded-3xl p-8 text-center border border-slate-200 font-bold text-slate-500">Seçili kapsamda veri bulunmuyor.</div>` : `
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm"><h3 class="font-black text-slate-900 mb-3">Bloom Radar Profili</h3><div class="h-72"><canvas id="chart-bloom-radar"></canvas></div></div>
        <div class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-3">
          <h3 class="font-black text-slate-900">Bilişsel Düzey Başarı Dökümü</h3>
          ${agg.blooms.map((b) => `
            <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
              <div class="flex justify-between items-center text-xs sm:text-sm">
                <span class="font-black text-slate-800">${escapeHtml(b.level)} <span class="text-slate-500 font-bold">(n=${b.questionCount})</span></span>
                <span class="px-2 py-0.5 rounded border font-black text-xs ${pctColor(b.percent)}">%${b.percent}</span>
              </div>
              <div class="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden"><div class="h-full ${barColor(b.percent)}" style="width:${b.percent}%"></div></div>
              ${b.questionCount === 1 ? `<div class="text-[11px] font-bold text-amber-700">⚠️ Ölçüm sayısı n=1${b.note ? ` — ${escapeHtml(b.note)}` : " (tek soruyla kesin yeterlilik hükmü verilmez)."}</div>` : ""}
            </div>`).join("")}
        </div>
      </div>`}
  `;

  bindFilterBar(root, "bloom");
  if (agg.blooms.length) {
    registerChart(new Chart(root.querySelector("#chart-bloom-radar"), {
      type: "radar",
      data: {
        labels: agg.blooms.map((b) => `${b.level} (n=${b.questionCount})`),
        datasets: [{ label: "Başarı (%)", data: agg.blooms.map((b) => b.percent), backgroundColor: "rgba(15,118,110,0.22)", borderColor: "#0f766e", borderWidth: 2.5, pointBackgroundColor: "#0f766e" }]
      },
      options: { responsive: true, maintainAspectRatio: false, scales: { r: { beginAtZero: true, max: 100 } } }
    }));
  }
}

// ============================================================================
// 9. SINIFLAR ARASI KARŞILAŞTIRMA
// ============================================================================
function renderCompare(root) {
  const testId = adminState.ui.selectedTestId || adminState.tests[0]?.id || "";
  const testObj = adminState.tests.find((t) => t.id === testId);

  if (!testObj) {
    root.innerHTML = `<div class="bg-white rounded-3xl p-8 text-center border border-slate-200 font-bold text-slate-500">Karşılaştırma yapabilmek için önce en az bir test yayınlamalısınız.</div>`;
    return;
  }

  const classStats = CLASSES.map((cls) => {
    const rosterCount = adminState.students.filter((s) => s.classId === cls && s.active !== false).length;
    const evals = getLatestAttemptsForTest(testId, cls);
    const agg = aggregateEvaluations(evals);
    return { classId: cls, rosterCount, participantCount: evals.length, agg };
  });

  const allQuestions = (adminState.questionsByTest[testId] || []).sort((a, b) => a.number - b.number);
  const processCodes = [...new Set(allQuestions.map((q) => q.processComponentCode))];
  const outcomeCodes = [...new Set(allQuestions.map((q) => q.learningOutcomeCode))];
  const bloomLevels = BLOOM_ORDER.filter((b) => allQuestions.some((q) => q.bloomLevel === b));

  const palette = ["#0f766e", "#0284c7", "#6366f1", "#d97706", "#10b981", "#ec4899"];

  root.innerHTML = `
    <div>
      <h2 class="text-2xl font-black text-slate-900">Sınıflar Arası Karşılaştırma</h2>
      <p class="text-xs sm:text-sm text-slate-500 font-semibold">Ölçme geçerliliği gereği karşılaştırma <strong>yalnızca seçili aynı test</strong> üzerinden ve katılımcı sayıları (n) dikkate alınarak yapılır.</p>
    </div>

    ${renderTestFilterBar(testId, false, "ALL", true)}

    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
      ${classStats.map((cs) => `
        <div class="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
          <div class="flex items-center justify-between">
            <span class="font-black text-lg text-teal-800">${escapeHtml(cs.classId)}</span>
            <span class="px-2 py-0.5 rounded border text-xs font-black ${cs.participantCount ? pctColor(cs.agg.avgScore) : "bg-slate-100 text-slate-500"}">${cs.participantCount ? `%${cs.agg.avgScore}` : "-"}</span>
          </div>
          <div class="text-xs font-bold text-slate-600 mt-1">Katılım: <strong>${cs.participantCount}</strong> / ${cs.rosterCount} öğrenci</div>
          <div class="text-[11px] text-slate-500 font-semibold">Ort: ${cs.agg.avgCorrect}D • ${cs.agg.avgWrong}Y • ${cs.agg.avgBlank}B</div>
        </div>`).join("")}
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <div class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm"><h3 class="font-black text-slate-900 mb-2">1. Genel Başarı & Çıktı Karşılaştırması</h3><div class="h-64"><canvas id="cmp-general"></canvas></div></div>
      <div class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm"><h3 class="font-black text-slate-900 mb-2">2. Süreç Bileşeni Karşılaştırması</h3><div class="h-64"><canvas id="cmp-process"></canvas></div></div>
    </div>

    <div class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm">
      <h3 class="font-black text-slate-900 mb-2">3. Bilişsel Düzey (Bloom) Karşılaştırması</h3>
      <div class="h-72"><canvas id="cmp-bloom"></canvas></div>
    </div>

    <section class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm space-y-3">
      <h3 class="font-black text-slate-900">4. Soru Bazında Şube Başarı Karşılaştırma Tablosu (S1–S${allQuestions.length})</h3>
      <div class="overflow-x-auto">
        <table class="w-full text-xs border-collapse">
          <thead>
            <tr class="border-b-2 text-left text-slate-500">
              <th class="py-2 px-2">Soru</th>
              <th class="py-2 px-2">Süreç / Bloom</th>
              ${classStats.map((cs) => `<th class="py-2 px-2 text-center">${escapeHtml(cs.classId)} (n=${cs.participantCount})</th>`).join("")}
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            ${allQuestions.map((q) => `
              <tr class="hover:bg-slate-50">
                <td class="py-2 px-2 font-black text-slate-900">Soru ${q.number}</td>
                <td class="py-2 px-2 text-slate-600 font-bold">${escapeHtml(q.processComponentCode)} • ${escapeHtml(q.bloomLevel)}</td>
                ${classStats.map((cs) => {
                  const it = cs.agg.items.find((x) => x.number === q.number);
                  if (!it) return `<td class="py-2 px-2 text-center text-slate-400">-</td>`;
                  return `<td class="py-2 px-2 text-center"><span class="px-2 py-0.5 rounded border font-black ${pctColor(it.successRate)}">%${it.successRate}</span></td>`;
                }).join("")}
              </tr>`).join("")}
          </tbody>
        </table>
      </div>
    </section>
  `;

  bindFilterBar(root, "compare", true);

  registerChart(new Chart(root.querySelector("#cmp-general"), {
    type: "bar",
    data: {
      labels: ["Genel Başarı", ...outcomeCodes],
      datasets: classStats.map((cs, i) => ({
        label: `${cs.classId} (n=${cs.participantCount})`,
        data: [cs.agg.avgScore, ...outcomeCodes.map((oc) => cs.agg.outcomes.find((x) => x.code === oc)?.percent ?? 0)],
        backgroundColor: palette[i % palette.length],
        borderRadius: 6
      }))
    },
    options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, max: 100, ticks: { callback: (v) => `%${v}` } } } }
  }));

  registerChart(new Chart(root.querySelector("#cmp-process"), {
    type: "bar",
    data: {
      labels: processCodes,
      datasets: classStats.map((cs, i) => ({
        label: `${cs.classId} (n=${cs.participantCount})`,
        data: processCodes.map((pc) => cs.agg.processes.find((x) => x.code === pc)?.percent ?? 0),
        backgroundColor: palette[i % palette.length],
        borderRadius: 6
      }))
    },
    options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, max: 100, ticks: { callback: (v) => `%${v}` } } } }
  }));

  registerChart(new Chart(root.querySelector("#cmp-bloom"), {
    type: "bar",
    data: {
      labels: bloomLevels,
      datasets: classStats.map((cs, i) => ({
        label: `${cs.classId} (n=${cs.participantCount})`,
        data: bloomLevels.map((bl) => cs.agg.blooms.find((x) => x.level === bl)?.percent ?? 0),
        backgroundColor: palette[i % palette.length],
        borderRadius: 6
      }))
    },
    options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, max: 100, ticks: { callback: (v) => `%${v}` } } } }
  }));
}
