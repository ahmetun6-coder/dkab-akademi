import {
  adminState, CLASSES, PLATFORM_TITLE, BLOOM_ORDER,
  getLatestAttemptsForTest, aggregateEvaluations, computeClassroomPerformance,
  escapeHtml, formatDateTr, formatDuration, downloadCsv, triggerPrintHtml, showToast
} from "./admin-core.js";

let repTestId = "";
let repClass = "ALL";

function buildPdfShell(title, subtitle, tableHeaders, tableRows) {
  return `
    <div class="space-y-4">
      <div class="border-b-2 border-teal-700 pb-2.5 flex items-end justify-between">
        <div>
          <div class="text-xs font-extrabold text-teal-700 uppercase">${escapeHtml(PLATFORM_TITLE)}</div>
          <h1 class="text-xl font-black text-slate-900 mt-0.5">${escapeHtml(title)}</h1>
          <div class="text-xs font-semibold text-slate-600">${escapeHtml(subtitle)}</div>
        </div>
        <div class="text-xs font-bold text-slate-500">Tarih: ${new Date().toLocaleDateString("tr-TR")}</div>
      </div>
      <table class="w-full text-xs border-collapse border border-slate-300">
        <thead>
          <tr class="bg-slate-100">${tableHeaders.map((h) => `<th class="border border-slate-300 p-1.5 text-left font-black">${escapeHtml(h)}</th>`).join("")}</tr>
        </thead>
        <tbody>
          ${tableRows.map((r) => `<tr>${r.map((cell) => `<td class="border border-slate-300 p-1.5">${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}
        </tbody>
      </table>
      <div class="pt-4 flex justify-end text-xs">
        <div class="text-center min-w-[160px]"><div class="border-b border-slate-400 pb-4 mb-1"></div><strong>DKAB Öğretmeni</strong></div>
      </div>
    </div>`;
}

export function renderReportsModule(root) {
  if (!repTestId && adminState.tests.length) repTestId = adminState.tests[0].id;
  const selectedTest = adminState.tests.find((t) => t.id === repTestId);
  const scopeLabel = `${selectedTest ? selectedTest.title : "Tüm Testler"} • ${repClass === "ALL" ? "Tüm Sınıflar" : repClass}`;

  const cards = [
    { id: "student_results", icon: "📄", title: "1. Öğrenci Sınav Sonuçları", desc: "Tüm sınav girişimleri (D/Y/B, puan, süre, tarih)." },
    { id: "class_summary", icon: "🏫", title: "2. Sınıf Başarı Raporu", desc: "5/A–5/D mevcut, çözen/çözmeyen ve ortalamalar." },
    { id: "outcome_report", icon: "🎯", title: "3. Öğrenme Çıktısı Raporu", desc: "Maarif Modeli öğrenme çıktısı başarı oranları ve n sayısı." },
    { id: "process_report", icon: "🧩", title: "4. Süreç Bileşeni Raporu", desc: "DKAB süreç bileşenleri (a/b/c) başarı dökümü." },
    { id: "bloom_report", icon: "🧠", title: "5. Bilişsel Düzey (Bloom) Raporu", desc: "Hatırlama’dan Yaratma’ya Bloom başarı analizi." },
    { id: "compare_report", icon: "⚖️", title: "6. Sınıflar Arası Karşılaştırma", desc: "Yalnızca seçili aynı test üzerinden şube kıyaslaması." },
    { id: "growth_report", icon: "📈", title: "7. Öğrenci Gelişim Raporu", desc: "Öğrencilerin ilk ve son deneme / haftalık gelişim seyri." },
    { id: "classroom_report", icon: "📋", title: "8. Sınıf İçi Takip Raporu", desc: "Yoklama, ödev tamamlama ve davranış puanı performansı." }
  ];

  root.innerHTML = `
    <div>
      <h2 class="text-2xl font-black text-slate-900">Raporlar (Excel Uyumlu CSV & A4 PDF)</h2>
      <p class="text-xs sm:text-sm text-slate-500 font-semibold">İndirilen CSV dosyaları UTF-8 BOM ve noktalı virgül (;) biçimindedir; Türkçe Excel’de karakter bozulmadan doğrudan sütunlara açılır.</p>
    </div>

    <div class="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm flex flex-wrap items-center gap-3">
      <div class="flex items-center gap-2 flex-1 min-w-[220px]">
        <label class="text-xs font-black text-slate-600">Test:</label>
        <select id="rep-test-sel" class="flex-1 px-3 py-2 rounded-xl border-2 border-slate-200 font-bold text-xs sm:text-sm">
          <option value="" ${!repTestId ? "selected" : ""}>Tüm Testler</option>
          ${adminState.tests.map((t) => `<option value="${escapeHtml(t.id)}" ${repTestId === t.id ? "selected" : ""}>${escapeHtml(t.title)}</option>`).join("")}
        </select>
      </div>
      <div class="flex items-center gap-2">
        <label class="text-xs font-black text-slate-600">Sınıf:</label>
        <select id="rep-cls-sel" class="px-3 py-2 rounded-xl border-2 border-slate-200 font-bold text-xs sm:text-sm">
          <option value="ALL" ${repClass === "ALL" ? "selected" : ""}>Tüm Sınıflar</option>
          ${CLASSES.map((c) => `<option value="${escapeHtml(c)}" ${repClass === c ? "selected" : ""}>${escapeHtml(c)}</option>`).join("")}
        </select>
      </div>
    </div>

    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      ${cards.map((c) => `
        <div class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm flex flex-col justify-between gap-4">
          <div class="space-y-1">
            <div class="font-black text-slate-900 text-base">${c.icon} ${c.title}</div>
            <p class="text-xs text-slate-500 font-semibold">${c.desc}</p>
          </div>
          <div class="flex gap-2">
            <button type="button" data-rep-csv="${c.id}" class="flex-1 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-extrabold text-xs">📥 CSV (Excel)</button>
            <button type="button" data-rep-pdf="${c.id}" class="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-extrabold text-xs">🖨️ A4 PDF</button>
          </div>
        </div>`).join("")}
    </div>
  `;

  root.querySelector("#rep-test-sel").addEventListener("change", (e) => { repTestId = e.target.value; renderReportsModule(root); });
  root.querySelector("#rep-cls-sel").addEventListener("change", (e) => { repClass = e.target.value; renderReportsModule(root); });

  function getReportDataset(type) {
    const allFiltered = adminState.evaluatedAttempts.filter((e) => (!repTestId || e.testId === repTestId) && (repClass === "ALL" || e.classId === repClass));
    const latestFiltered = repTestId ? getLatestAttemptsForTest(repTestId, repClass) : allFiltered;
    const agg = aggregateEvaluations(latestFiltered);

    if (type === "student_results") {
      return {
        filename: "dkab-ogrenci-sinav-sonuclari",
        title: "Öğrenci Sınav Sonuçları Raporu",
        headers: ["Sınıf", "Öğrenci", "Test", "Deneme", "Doğru", "Yanlış", "Boş", "Puan", "Başarı %", "Süre", "Tarih"],
        rows: allFiltered.map((e) => [e.classId, e.studentName, e.testTitle, `#${e.attemptNumber}`, e.correct, e.wrong, e.blank, e.score, `%${e.percent}`, formatDuration(e.durationSeconds), formatDateTr(e.submittedAt)])
      };
    }

    if (type === "class_summary") {
      const targetClasses = repClass === "ALL" ? CLASSES : [repClass];
      return {
        filename: "dkab-sinif-basari-raporu",
        title: "Sınıf Bazında Başarı Raporu",
        headers: ["Sınıf", "Mevcut", "Çözen", "Çözmeyen", "Başarı Ort. %", "Doğru Ort.", "Yanlış Ort.", "Boş Ort."],
        rows: targetClasses.map((c) => {
          const roster = adminState.students.filter((s) => s.classId === c && s.active !== false).length;
          const evs = repTestId ? getLatestAttemptsForTest(repTestId, c) : adminState.evaluatedAttempts.filter((e) => e.classId === c);
          const a = aggregateEvaluations(evs);
          const uniqueSolved = new Set(evs.map((e) => e.studentUid)).size;
          return [c, roster, uniqueSolved, Math.max(0, roster - uniqueSolved), a.count ? `%${a.avgScore}` : "-", a.avgCorrect, a.avgWrong, a.avgBlank];
        })
      };
    }

    if (type === "outcome_report") {
      return {
        filename: "dkab-ogrenme-ciktisi-raporu",
        title: "Öğrenme Çıktısı Analiz Raporu",
        headers: ["Kod", "Öğrenme Alanı", "Öğrenme Çıktısı", "Soru Sayısı (n)", "Katılımcı", "Başarı %", "Not"],
        rows: agg.outcomes.map((o) => [o.code, o.area, o.text, o.questionCount, agg.count, `%${o.percent}`, o.questionCount === 1 ? "Tek soru (n=1): Kesin hüküm verilmez" : ""])
      };
    }

    if (type === "process_report") {
      return {
        filename: "dkab-surec-bileseni-raporu",
        title: "Süreç Bileşeni Analiz Raporu",
        headers: ["Kod", "Süreç Bileşeni", "Soru Sayısı (n)", "Katılımcı", "Başarı %", "Not"],
        rows: agg.processes.map((p) => [p.code, p.text, p.questionCount, agg.count, `%${p.percent}`, p.questionCount === 1 ? "Tek soru (n=1)" : ""])
      };
    }

    if (type === "bloom_report") {
      return {
        filename: "dkab-bloom-bilissel-rapor",
        title: "Bilişsel Düzey (Bloom) Analiz Raporu",
        headers: ["Bilişsel Düzey", "Soru Sayısı (n)", "Katılımcı", "Başarı %", "Pedagojik Not"],
        rows: agg.blooms.map((b) => [b.level, b.questionCount, agg.count, `%${b.percent}`, b.questionCount === 1 ? (b.note || "Tek soru (n=1): Kesin yeterlilik hükmü verilmez") : ""])
      };
    }

    if (type === "compare_report") {
      const tid = repTestId || adminState.tests[0]?.id;
      if (!tid) return { filename: "dkab-karsilastirma", title: "Sınıflar Arası Karşılaştırma", headers: ["Bilgi"], rows: [["Yayınlı test yok"]] };
      const qs = adminState.questionsByTest[tid] || [];
      const pcCodes = [...new Set(qs.map((q) => q.processComponentCode))];
      return {
        filename: "dkab-siniflar-arasi-karsilastirma",
        title: `Sınıflar Arası Karşılaştırma (${adminState.tests.find((t) => t.id === tid)?.title || tid})`,
        headers: ["Sınıf", "Katılım", "Genel Ort. %", ...pcCodes, ...BLOOM_ORDER.filter((b) => qs.some((q) => q.bloomLevel === b))],
        rows: CLASSES.map((c) => {
          const roster = adminState.students.filter((s) => s.classId === c && s.active !== false).length;
          const evs = getLatestAttemptsForTest(tid, c);
          const a = aggregateEvaluations(evs);
          const bloomCols = BLOOM_ORDER.filter((b) => qs.some((q) => q.bloomLevel === b)).map((b) => {
            const m = a.blooms.find((x) => x.level === b);
            return m ? `%${m.percent}` : "-";
          });
          return [
            c, `${evs.length}/${roster}`, a.count ? `%${a.avgScore}` : "-",
            ...pcCodes.map((pc) => { const m = a.processes.find((x) => x.code === pc); return m ? `%${m.percent}` : "-"; }),
            ...bloomCols
          ];
        })
      };
    }

    if (type === "growth_report") {
      const students = adminState.students.filter((s) => repClass === "ALL" || s.classId === repClass);
      return {
        filename: "dkab-ogrenci-gelisim-raporu",
        title: "Öğrenci Gelişim Raporu",
        headers: ["Sınıf", "Öğrenci", "Toplam Çözüm", "İlk Puan", "Son Puan", "Değişim", "Genel Ort."],
        rows: students.map((s) => {
          const evs = adminState.evaluatedAttempts.filter((e) => e.studentUid === s.uid).sort((a, b) => a.tsMillis - b.tsMillis);
          if (!evs.length) return [s.classId, s.fullName, 0, "-", "-", "-", "-"];
          const first = evs[0].score;
          const last = evs[evs.length - 1].score;
          const diff = last - first;
          const avg = Math.round(evs.reduce((acc, x) => acc + x.score, 0) / evs.length);
          return [s.classId, s.fullName, evs.length, first, last, `${diff >= 0 ? "+" : ""}${diff}`, `%${avg}`];
        })
      };
    }

    // classroom_report
    const clsRows = computeClassroomPerformance(repClass);
    return {
      filename: "dkab-sinif-ici-takip-raporu",
      title: "Sınıf İçi Takip (Yoklama, Ödev & Davranış) Raporu",
      headers: ["Sınıf", "Öğrenci", "Oturum", "Var/Yok/Geç", "Ödev (✓/~/✕)", "Ödev %", "Davranış Net", "Öneri Puan"],
      rows: clsRows.map((r) => [r.student.classId, r.student.fullName, r.sessionCount, `${r.varCount}/${r.yokCount}/${r.gecCount}`, `${r.hwDone}/${r.hwPartial}/${r.hwMissing}`, r.hwPercent !== null ? `%${r.hwPercent}` : "-", `${r.netPts >= 0 ? "+" : ""}${r.netPts}`, r.suggestedScore ?? "-"])
    };
  }

  root.querySelectorAll("[data-rep-csv]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const ds = getReportDataset(btn.dataset.repCsv);
      if (!ds.rows.length) { showToast("Bu rapor için henüz kayıtlı veri bulunmuyor.", "warn"); return; }
      downloadCsv(ds.filename, ds.headers, ds.rows);
    });
  });

  root.querySelectorAll("[data-rep-pdf]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const ds = getReportDataset(btn.dataset.repPdf);
      if (!ds.rows.length) { showToast("Bu rapor için henüz kayıtlı veri bulunmuyor.", "warn"); return; }
      triggerPrintHtml(buildPdfShell(ds.title, scopeLabel, ds.headers, ds.rows));
    });
  });
}
