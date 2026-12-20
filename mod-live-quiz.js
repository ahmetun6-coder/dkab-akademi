import {
  adminState, CLASSES, db, doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, serverTimestamp,
  escapeHtml, setLoading, showToast, getGradeFromClass, getGradesFromClasses
} from "./admin-core.js";
import { onSnapshot } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

let liveQuizzes = [];
let activeTab = "list"; // "list" | "create" | "host"
let draftQuestions = [];
let editingQuizId = null;

// Host room state
let hostRoomCode = null;
let hostRoomData = null;
let hostPlayers = [];
let unsubRoom = null;
let unsubPlayers = null;
let hostTimerInterval = null;
let hostNavCleanupBound = false;

// Host Audio Manager (Single persistent <audio> element, synchronous gesture playback + Web Audio SFX)
let hostSoundEnabled = true;
let hostVolume = 0.55;
let hostBgAudio = null;
let hostCurrentTrack = "";
let hostDesiredTrack = "";
let hostAudioState = "idle"; // "idle" | "playing" | "blocked" | "error" | "muted"
let hostAudioCtx = null;
let hostLastAudioPhase = "";
let hostLastAudioQIdx = -99;
let hostPendingPlayRetry = false;
let hostBlockedToastShown = false;

function getHostAudioCtx() {
  if (!hostAudioCtx) hostAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (hostAudioCtx.state === "suspended") hostAudioCtx.resume().catch(() => {});
  return hostAudioCtx;
}

function unlockHostAudio() {
  try { getHostAudioCtx(); } catch {}
  try { ensureHostAudioEl(); } catch {}
}

function getHostTrackForPhase(d) {
  if (!d) return "lobi";
  if (d.phase === "lobby") return "lobi";
  if (d.phase === "question" || d.phase === "reveal") {
    const qIdx = d.currentQuestionIndex ?? 0;
    const isFinal = qIdx >= Math.max(0, (d.totalQuestions || 0) - 3);
    return isFinal ? "final" : "yarisma";
  }
  if (d.phase === "leaderboard") return hostDesiredTrack || "yarisma";
  return "";
}

function getHostTrackLabel(trackName) {
  if (trackName === "lobi") return "Lobi";
  if (trackName === "yarisma") return "Yarışma";
  if (trackName === "final") return "Final";
  return "";
}

function getHostSoundButtonLabel() {
  if (!hostSoundEnabled) return "🔇 Müzik: Kapalı";
  if (hostAudioState === "blocked") return "▶ Müziği Başlat";
  if (hostAudioState === "error") return "⚠ Ses Hatası (Tekrar)";
  const lbl = getHostTrackLabel(hostDesiredTrack);
  return lbl ? `🔊 Müzik: ${lbl}` : "🔊 Müzik: Açık";
}

function updateHostSoundPill() {
  const btn = document.getElementById("btn-host-sound");
  if (!btn) return;
  btn.textContent = getHostSoundButtonLabel();
  const wrap = btn.closest(".host-audio-pill");
  if (!wrap) return;
  wrap.classList.remove("bg-white/15", "border-white/20", "bg-amber-400", "border-amber-300", "bg-rose-500/80", "border-rose-300");
  btn.classList.remove("text-white", "text-amber-950");
  if (hostSoundEnabled && hostAudioState === "blocked") {
    wrap.classList.add("bg-amber-400", "border-amber-300");
    btn.classList.add("text-amber-950");
  } else if (hostSoundEnabled && hostAudioState === "error") {
    wrap.classList.add("bg-rose-500/80", "border-rose-300");
    btn.classList.add("text-white");
  } else {
    wrap.classList.add("bg-white/15", "border-white/20");
    btn.classList.add("text-white");
  }
}

function ensureHostAudioEl() {
  if (hostBgAudio) return hostBgAudio;
  const el = new Audio();
  el.preload = "auto";
  el.loop = true;
  el.addEventListener("playing", () => {
    hostAudioState = "playing";
    hostBlockedToastShown = false;
    updateHostSoundPill();
  });
  el.addEventListener("error", () => {
    if (!hostCurrentTrack) return;
    const track = hostCurrentTrack;
    hostAudioState = "error";
    console.warn(`[DKAB Host Audio] yüklenemedi: audio/${track}.mp3`, el.error);
    showToast(`Müzik dosyası yüklenemedi: audio/${track}.mp3`, "warn");
    updateHostSoundPill();
  });
  hostBgAudio = el;
  return el;
}

function getHostVolumeMultiplier(phase) {
  if (phase === "reveal") return 0.35;
  if (phase === "leaderboard") return 0.55;
  return 1;
}

function setHostBgVolume(volMult = 1) {
  if (!hostBgAudio) return;
  hostBgAudio.volume = Math.max(0, Math.min(1, hostVolume * volMult));
}

function playHostBgMusic(trackName, volMult = 1) {
  hostDesiredTrack = trackName;
  if (!trackName) return;
  if (!hostSoundEnabled) {
    hostAudioState = "muted";
    updateHostSoundPill();
    return;
  }

  const el = ensureHostAudioEl();
  const targetVol = Math.max(0, Math.min(1, hostVolume * volMult));
  el.volume = targetVol;

  const isSameLoaded = el.dataset.track === trackName && hostCurrentTrack === trackName;
  if (isSameLoaded) {
    if (!el.paused) {
      hostAudioState = "playing";
      updateHostSoundPill();
      return;
    }
  } else {
    el.dataset.track = trackName;
    el.src = `audio/${trackName}.mp3`;
    hostCurrentTrack = trackName;
    try { el.currentTime = 0; } catch {}
  }

  try {
    const playPromise = el.play();
    if (playPromise && typeof playPromise.then === "function") {
      playPromise.then(() => {
        if (hostSoundEnabled && hostCurrentTrack === trackName) {
          hostAudioState = "playing";
          hostBlockedToastShown = false;
          updateHostSoundPill();
        }
      }).catch((err) => {
        if (err?.name === "AbortError") return;
        console.warn(`[DKAB Host Audio] oynatma engellendi/hata (${trackName}):`, err?.name, err?.message);
        if (err?.name === "NotAllowedError") {
          hostAudioState = "blocked";
          updateHostSoundPill();
          if (!hostBlockedToastShown) {
            hostBlockedToastShown = true;
            showToast("Tarayıcı otomatik sesi engelledi; üstteki '▶ Müziği Başlat' butonuna basın.", "warn");
          }
          scheduleHostAudioRetry();
        } else {
          hostAudioState = "error";
          updateHostSoundPill();
        }
      });
    }
  } catch (err) {
    console.warn("[DKAB Host Audio] play exception:", err);
    hostAudioState = "error";
    updateHostSoundPill();
  }
  updateHostSoundPill();
}

function scheduleHostAudioRetry() {
  if (hostPendingPlayRetry) return;
  hostPendingPlayRetry = true;
  const retry = () => {
    hostPendingPlayRetry = false;
    if (hostSoundEnabled && hostDesiredTrack && hostBgAudio && hostBgAudio.paused) {
      playHostBgMusic(hostDesiredTrack, getHostVolumeMultiplier(hostRoomData?.phase));
    }
  };
  document.addEventListener("pointerdown", retry, { once: true });
}

function stopHostBgMusic(clearDesired = false) {
  if (hostBgAudio) {
    try { hostBgAudio.pause(); hostBgAudio.currentTime = 0; } catch {}
  }
  hostCurrentTrack = "";
  if (clearDesired) {
    hostDesiredTrack = "";
    hostAudioState = hostSoundEnabled ? "idle" : "muted";
  } else {
    hostAudioState = hostSoundEnabled ? "idle" : "muted";
  }
  updateHostSoundPill();
}

function playHostSfx(type) {
  if (!hostSoundEnabled) return;
  try {
    const ctx = getHostAudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);

    if (type === "reveal") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.18);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.start(now); osc.stop(now + 0.26);
    } else if (type === "leaderboard") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(330, now);
      osc.frequency.setValueAtTime(440, now + 0.1);
      osc.frequency.setValueAtTime(554.37, now + 0.2);
      osc.frequency.setValueAtTime(659.25, now + 0.3);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
      osc.start(now); osc.stop(now + 0.5);
    } else if (type === "tick") {
      osc.type = "square";
      osc.frequency.setValueAtTime(880, now);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.start(now); osc.stop(now + 0.06);
    } else if (type === "podium") {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = "triangle";
        o.frequency.setValueAtTime(freq, now + i * 0.12);
        g.gain.setValueAtTime(0.22, now + i * 0.12);
        g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.12 + 0.45);
        o.connect(g); g.connect(ctx.destination);
        o.start(now + i * 0.12); o.stop(now + i * 0.12 + 0.45);
      });
    }
  } catch {}
}

function syncHostAudioForPhase(d) {
  if (!d) return;
  const ph = d.phase;
  const qIdx = d.currentQuestionIndex;

  if (ph === "lobby") {
    if (hostLastAudioPhase !== "lobby") {
      hostLastAudioPhase = "lobby";
      hostLastAudioQIdx = -1;
      playHostBgMusic("lobi", 1);
    }
    return;
  }

  if (ph === "question") {
    if (hostLastAudioPhase !== "question" || hostLastAudioQIdx !== qIdx) {
      hostLastAudioPhase = "question";
      hostLastAudioQIdx = qIdx;
      const isFinal = qIdx >= Math.max(0, (d.totalQuestions || 0) - 3);
      playHostBgMusic(isFinal ? "final" : "yarisma", 1);
    } else {
      setHostBgVolume(1);
    }
    return;
  }

  if (ph === "reveal") {
    if (hostLastAudioPhase !== "reveal" || hostLastAudioQIdx !== qIdx) {
      hostLastAudioPhase = "reveal";
      hostLastAudioQIdx = qIdx;
      playHostSfx("reveal");
      const isFinal = qIdx >= Math.max(0, (d.totalQuestions || 0) - 3);
      playHostBgMusic(isFinal ? "final" : "yarisma", getHostVolumeMultiplier("reveal"));
    }
    return;
  }

  if (ph === "leaderboard") {
    if (hostLastAudioPhase !== "leaderboard") {
      hostLastAudioPhase = "leaderboard";
      playHostSfx("leaderboard");
      playHostBgMusic(hostDesiredTrack || getHostTrackForPhase(d), getHostVolumeMultiplier("leaderboard"));
    }
    return;
  }

  if (ph === "podium") {
    if (hostLastAudioPhase !== "podium") {
      hostLastAudioPhase = "podium";
      stopHostBgMusic(true);
      playHostSfx("podium");
    }
  }
}

function bindAdminNavAudioCleanup() {
  if (hostNavCleanupBound) return;
  const nav = document.getElementById("admin-nav");
  if (!nav) return;
  hostNavCleanupBound = true;
  nav.addEventListener("click", (e) => {
    const btn = e.target.closest?.("[data-section]");
    if (btn && btn.dataset.section !== "livequiz") {
      stopHostListeners();
    }
  });
}


const TR_OFFSET_MS = 3 * 60 * 60 * 1000;
function trNowMs() {
  return Date.now();
}
function formatTrTime(ms) {
  try {
    return new Date(ms).toLocaleTimeString("tr-TR", {
      timeZone: "Europe/Istanbul",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
  } catch { return ""; }
}

function stopHostListeners(keepAudio = false) {
  if (unsubRoom) { try { unsubRoom(); } catch {} unsubRoom = null; }
  if (unsubPlayers) { try { unsubPlayers(); } catch {} unsubPlayers = null; }
  if (hostTimerInterval) { clearInterval(hostTimerInterval); hostTimerInterval = null; }
  if (!keepAudio) {
    stopHostBgMusic(true);
    hostLastAudioPhase = "";
    hostLastAudioQIdx = -99;
  }
}

async function fetchLiveQuizzes() {
  try {
    const snap = await getDocs(collection(db, "liveQuizzes"));
    liveQuizzes = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
  } catch (err) {
    console.error("liveQuizzes load error:", err);
  }
}

export async function renderLiveQuizModule(root) {
  stopHostListeners();
  await fetchLiveQuizzes();
  renderCurrentView(root);
}

function renderCurrentView(root) {
  if (activeTab === "host" && hostRoomCode) {
    renderHostControlView(root);
    return;
  }

  root.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="text-2xl font-black text-slate-900">🏆 Canlı Yarışma Odası</h2>
        <p class="text-xs sm:text-sm text-slate-500 font-semibold">Kazanım zorunluluğu olmadan sınırsız soru ekleyin, oda koduyla canlı yarışma başlatın veya bireysel tekrara açın.</p>
      </div>
      <div class="flex gap-2 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-xs">
        <button type="button" data-lq-tab="list" class="px-4 py-2 rounded-xl text-xs font-extrabold ${activeTab === "list" ? "bg-teal-700 text-white" : "text-slate-700 hover:bg-slate-100"}">📚 Yarışmalarım (${liveQuizzes.length})</button>
        <button type="button" data-lq-tab="create" class="px-4 py-2 rounded-xl text-xs font-extrabold ${activeTab === "create" ? "bg-teal-700 text-white" : "text-slate-700 hover:bg-slate-100"}">➕ Yeni Yarışma Oluştur</button>
      </div>
    </div>
    <div id="lq-body"></div>
  `;

  root.querySelectorAll("[data-lq-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeTab = btn.dataset.lqTab;
      if (activeTab === "create" && !editingQuizId) {
        draftQuestions = [];
      }
      renderCurrentView(root);
    });
  });

  const body = root.querySelector("#lq-body");
  if (activeTab === "create") renderCreateTab(body, root);
  else renderListTab(body, root);
}

function renderListTab(container, root) {
  if (!liveQuizzes.length) {
    container.innerHTML = `
      <div class="bg-white rounded-3xl p-8 text-center border border-slate-200 space-y-3">
        <div class="text-4xl">🏆</div>
        <div class="font-black text-slate-900 text-lg">Henüz Canlı Yarışma Oluşturulmadı</div>
        <p class="text-xs text-slate-500 font-semibold max-w-md mx-auto">Hızlı soru ekleyerek veya mevcut bir testten soruları tek tıkla çekerek ilk canlı yarışmanızı başlatabilirsiniz.</p>
        <button id="btn-empty-create" type="button" class="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-black text-sm shadow">➕ İlk Yarışmayı Oluştur</button>
      </div>`;
    container.querySelector("#btn-empty-create")?.addEventListener("click", () => {
      editingQuizId = null; draftQuestions = []; activeTab = "create"; renderCurrentView(root);
    });
    return;
  }

  container.innerHTML = `
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      ${liveQuizzes.map((q) => `
        <div class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm flex flex-col justify-between gap-4">
          <div class="space-y-2">
            <div class="flex items-center justify-between gap-2">
              <span class="px-2.5 py-1 rounded-full text-xs font-black ${q.liveOnly ? "bg-amber-100 text-amber-900" : "bg-emerald-100 text-emerald-800"}">
                ${q.liveOnly ? "🔒 Sadece Canlı Yarışma (Gizli)" : "🌐 Canlı + Bireysel Açık"}
              </span>
              <span class="text-xs font-bold text-slate-500">⏱ ${q.timePerQuestion || 20} sn/soru</span>
            </div>
            <h3 class="text-lg font-black text-slate-900">${escapeHtml(q.title)}</h3>
            <div class="flex flex-wrap gap-1.5 text-xs font-bold">
              <span class="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700">📋 ${(q.questions || []).length} Soru</span>
              <span class="px-2.5 py-1 rounded-lg bg-teal-50 text-teal-800">🏫 ${(q.assignedClasses || []).join(", ") || "Tüm Sınıflar"}</span>
            </div>
          </div>
          <div class="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
            <button type="button" data-host-quiz="${escapeHtml(q.id)}" class="flex-1 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-black text-xs shadow">🚀 Canlı Oda Aç</button>
            <button type="button" data-toggle-solo="${escapeHtml(q.id)}" class="px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-extrabold text-xs">${q.liveOnly ? "Bireysele Aç" : "Gizle"}</button>
            <button type="button" data-edit-quiz="${escapeHtml(q.id)}" class="px-3 py-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-extrabold text-xs">Düzenle</button>
            <button type="button" data-del-quiz="${escapeHtml(q.id)}" class="px-3 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-extrabold text-xs">Sil</button>
          </div>
        </div>`).join("")}
    </div>
  `;

  container.querySelectorAll("[data-host-quiz]").forEach((btn) => {
    btn.addEventListener("click", () => startLiveRoom(btn.dataset.hostQuiz, root));
  });

  container.querySelectorAll("[data-toggle-solo]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const q = liveQuizzes.find((x) => x.id === btn.dataset.toggleSolo);
      if (!q) return;
      setLoading(true, "Güncelleniyor...");
      try {
        await updateDoc(doc(db, "liveQuizzes", q.id), { liveOnly: !q.liveOnly });
        await fetchLiveQuizzes();
        showToast(q.liveOnly ? "Yarışma bireysel oynamaya açıldı." : "Yarışma sadece canlı mod (gizli) yapıldı.");
        renderCurrentView(root);
      } catch (err) { showToast(err.message, "err"); } finally { setLoading(false); }
    });
  });

  container.querySelectorAll("[data-edit-quiz]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const q = liveQuizzes.find((x) => x.id === btn.dataset.editQuiz);
      if (!q) return;
      editingQuizId = q.id;
      draftQuestions = (q.questions || []).map((item) => ({ ...item }));
      activeTab = "create";
      renderCurrentView(root);
    });
  });

  container.querySelectorAll("[data-del-quiz]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Bu yarışmayı silmek istediğinize emin misiniz?")) return;
      setLoading(true, "Siliniyor...");
      try {
        await deleteDoc(doc(db, "liveQuizzes", btn.dataset.delQuiz));
        await fetchLiveQuizzes();
        showToast("Yarışma silindi.");
        renderCurrentView(root);
      } catch (err) { showToast(err.message, "err"); } finally { setLoading(false); }
    });
  });
}

function renderCreateTab(container, root) {
  const editing = editingQuizId ? liveQuizzes.find((x) => x.id === editingQuizId) : null;
  const assignedSet = new Set(editing?.assignedClasses || CLASSES);

  container.innerHTML = `
    <div class="space-y-5">
      <section class="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-black text-slate-900 text-base">${editing ? "✏️ Yarışmayı Düzenle" : "✨ Yeni Canlı Yarışma Bilgileri"}</h3>
          ${adminState.tests.length ? `
          <div class="flex items-center gap-2">
            <select id="lq-import-test" class="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold">
              <option value="">Mevcut testten soru çek...</option>
              ${adminState.tests.map((t) => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.title)}</option>`).join("")}
            </select>
            <button id="btn-lq-import" type="button" class="px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-extrabold text-xs">İçe Aktar</button>
          </div>` : ""}
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div class="md:col-span-2">
            <label class="block text-xs font-black text-slate-600 mb-1">Yarışma Başlığı</label>
            <input id="lq-title" type="text" value="${escapeHtml(editing?.title || "")}" placeholder="Örn: 5. Sınıf Namaz Büyük Yarışması"
              class="w-full px-3.5 py-2.5 rounded-xl border-2 border-slate-200 font-bold text-sm" />
          </div>
          <div>
            <label class="block text-xs font-black text-slate-600 mb-1">Soru Başına Süre (sn)</label>
            <input id="lq-time" type="number" min="5" max="120" value="${editing?.timePerQuestion || 20}"
              class="w-full px-3.5 py-2.5 rounded-xl border-2 border-slate-200 font-black text-sm" />
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-4">
          <label class="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 cursor-pointer text-xs font-black text-amber-900">
            <input id="lq-live-only" type="checkbox" class="accent-amber-600 w-4 h-4" ${editing ? (editing.liveOnly ? "checked" : "") : "checked"} />
            <span>🔒 Sadece Canlı Yarışma (Öğrenci ekranında gizli kalsın)</span>
          </label>
        </div>

        <div class="space-y-2">
          <div class="text-xs font-black text-slate-600">Hedef Sınıflar</div>
          <div class="flex flex-wrap gap-1.5">
            ${getGradesFromClasses().map((g) => `<button type="button" data-lq-grade="${escapeHtml(g)}" class="px-2.5 py-1 rounded-lg bg-teal-100 text-teal-900 font-black text-[11px]">🎯 Sadece ${escapeHtml(g)}. Sınıflar</button>`).join("")}
            <button type="button" data-lq-grade="ALL" class="px-2.5 py-1 rounded-lg bg-slate-200 text-slate-800 font-bold text-[11px]">Tümü</button>
          </div>
          <div class="flex flex-wrap gap-2">
            ${CLASSES.map((c) => `
              <label class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-extrabold cursor-pointer">
                <input type="checkbox" class="lq-cls-chk accent-teal-700" value="${escapeHtml(c)}" ${assignedSet.has(c) ? "checked" : ""} />
                <span>${escapeHtml(c)}</span>
              </label>`).join("")}
          </div>
        </div>
      </section>

      <!-- HIZLI SORU EKLEME -->
      <section class="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
        <h3 class="font-black text-slate-900 text-base">⚡ Hızlı Soru Ekle (Sınırsız — Kazanım Gerekmez)</h3>
        <form id="lq-add-q-form" class="space-y-3">
          <textarea id="lq-q-stem" rows="2" required placeholder="Soru metnini buraya yazın..."
            class="w-full p-3 rounded-xl border-2 border-slate-200 font-bold text-sm focus:border-teal-600 focus:outline-none"></textarea>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input id="lq-opt-A" type="text" required placeholder="A şıkkı" class="px-3 py-2 rounded-xl border-2 border-slate-200 text-sm font-bold" />
            <input id="lq-opt-B" type="text" required placeholder="B şıkkı" class="px-3 py-2 rounded-xl border-2 border-slate-200 text-sm font-bold" />
            <input id="lq-opt-C" type="text" required placeholder="C şıkkı" class="px-3 py-2 rounded-xl border-2 border-slate-200 text-sm font-bold" />
            <input id="lq-opt-D" type="text" required placeholder="D şıkkı" class="px-3 py-2 rounded-xl border-2 border-slate-200 text-sm font-bold" />
          </div>
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-2 text-xs font-black">
              <span class="text-slate-600">Doğru Cevap:</span>
              ${["A", "B", "C", "D"].map((l, idx) => `
                <label class="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 cursor-pointer">
                  <input type="radio" name="lq-correct" value="${l}" ${idx === 0 ? "checked" : ""} class="accent-emerald-600" />
                  <span>${l}</span>
                </label>`).join("")}
            </div>
            <button type="submit" class="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-black text-xs">➕ Soruyu Listeye Ekle</button>
          </div>
        </form>

        <!-- ADDED QUESTIONS LIST -->
        <div class="pt-3 border-t border-slate-100 space-y-2">
          <div class="flex items-center justify-between">
            <span class="font-black text-sm text-teal-800">Eklenen Sorular (${draftQuestions.length})</span>
            ${draftQuestions.length ? `<button id="btn-lq-clear-qs" type="button" class="text-xs font-bold text-rose-600 hover:underline">Tümünü Temizle</button>` : ""}
          </div>
          <div id="lq-draft-list" class="space-y-2 max-h-80 overflow-y-auto">
            ${draftQuestions.length === 0 ? `<div class="text-xs text-slate-400 font-bold py-3 text-center">Henüz soru eklenmedi.</div>` : draftQuestions.map((q, i) => `
              <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-start justify-between gap-3 text-xs">
                <div class="space-y-1">
                  <div class="font-black text-slate-900">${i + 1}. ${q.contextHtml ? `<span class="mr-1 px-1.5 py-0.5 rounded bg-teal-100 text-teal-800 text-[10px]">📄 Bağlamlı</span>` : ""}${escapeHtml(q.stem)}</div>
                  <div class="text-slate-600 font-semibold">
                    A) ${escapeHtml(q.options.A)} • B) ${escapeHtml(q.options.B)} • C) ${escapeHtml(q.options.C)} • D) ${escapeHtml(q.options.D)}
                    <span class="ml-2 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-black">Doğru: ${escapeHtml(q.correctOption)}</span>
                  </div>
                </div>
                <button type="button" data-rm-draft="${i}" class="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 font-black shrink-0">✕</button>
              </div>`).join("")}
          </div>
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <button id="btn-lq-save" type="button" class="px-6 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm shadow-lg">💾 Yarışmayı Kaydet</button>
        </div>
      </section>
    </div>
  `;

  container.querySelectorAll("[data-lq-grade]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const g = btn.dataset.lqGrade;
      container.querySelectorAll(".lq-cls-chk").forEach((chk) => {
        chk.checked = g === "ALL" ? true : getGradeFromClass(chk.value) === g;
      });
    });
  });

  container.querySelector("#btn-lq-import")?.addEventListener("click", () => {
    const tid = container.querySelector("#lq-import-test").value;
    if (!tid) return;
    const qs = adminState.questionsByTest[tid] || [];
    const keys = adminState.keysByTest[tid] || {};
    if (!qs.length) { showToast("Bu testte soru bulunamadı.", "warn"); return; }
    qs.sort((a, b) => a.number - b.number).forEach((q) => {
      const cor = keys[String(q.number)]?.correctOption || "A";
      const cleanStem = String(q.stem || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      draftQuestions.push({
        contextTitle: q.contextTitle || "",
        contextHtml: q.contextHtml || "",
        stem: cleanStem,
        options: { A: q.options?.A || "", B: q.options?.B || "", C: q.options?.C || "", D: q.options?.D || "" },
        correctOption: cor
      });
    });
    const tObj = adminState.tests.find((t) => t.id === tid);
    if (tObj && !container.querySelector("#lq-title").value.trim()) {
      container.querySelector("#lq-title").value = `${tObj.title} (Canlı Yarışma)`;
    }
    showToast(`${qs.length} soru içe aktarıldı.`);
    renderCreateTab(container, root);
  });

  container.querySelector("#lq-add-q-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const stem = container.querySelector("#lq-q-stem").value.trim();
    const options = {
      A: container.querySelector("#lq-opt-A").value.trim(),
      B: container.querySelector("#lq-opt-B").value.trim(),
      C: container.querySelector("#lq-opt-C").value.trim(),
      D: container.querySelector("#lq-opt-D").value.trim()
    };
    const correctOption = container.querySelector("input[name='lq-correct']:checked")?.value || "A";
    if (!stem) return;
    draftQuestions.push({ stem, options, correctOption });
    renderCreateTab(container, root);
  });

  container.querySelectorAll("[data-rm-draft]").forEach((b) => {
    b.addEventListener("click", () => {
      draftQuestions.splice(Number(b.dataset.rmDraft), 1);
      renderCreateTab(container, root);
    });
  });

  container.querySelector("#btn-lq-clear-qs")?.addEventListener("click", () => {
    draftQuestions = [];
    renderCreateTab(container, root);
  });

  container.querySelector("#btn-lq-save").addEventListener("click", async () => {
    const title = container.querySelector("#lq-title").value.trim();
    const timePerQuestion = Math.max(5, Math.min(120, Number(container.querySelector("#lq-time").value || 20)));
    const liveOnly = container.querySelector("#lq-live-only").checked;
    const assignedClasses = [...container.querySelectorAll(".lq-cls-chk:checked")].map((c) => c.value);

    if (!title) { showToast("Yarışma başlığı girin.", "warn"); return; }
    if (!draftQuestions.length) { showToast("En az 1 soru eklemelisiniz.", "warn"); return; }

    const qId = editingQuizId || `lq_${Date.now()}`;
    setLoading(true, "Yarışma kaydediliyor...");
    try {
      await setDoc(doc(db, "liveQuizzes", qId), {
        title,
        timePerQuestion,
        liveOnly,
        assignedClasses,
        questions: draftQuestions,
        createdAt: editing?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      editingQuizId = null;
      draftQuestions = [];
      activeTab = "list";
      await fetchLiveQuizzes();
      showToast("Canlı yarışma kaydedildi!");
      renderCurrentView(root);
    } catch (err) {
      showToast("Kayıt hatası: " + err.message, "err");
    } finally {
      setLoading(false);
    }
  });
}

// ============================================================================
// CANLI ODA YÖNETİMİ (ÖĞRETMEN KONTROL PANELİ)
// ============================================================================
async function startLiveRoom(quizId, root) {
  const quiz = liveQuizzes.find((q) => q.id === quizId);
  if (!quiz || !quiz.questions?.length) { showToast("Bu yarışmada soru yok.", "warn"); return; }
  unlockHostAudio();
  bindAdminNavAudioCleanup();
  hostLastAudioPhase = "lobby";
  hostLastAudioQIdx = -1;
  playHostBgMusic("lobi", 1);

  const roomCode = String(Math.floor(100000 + Math.random() * 900000));
  setLoading(true, "Canlı yarışma odası açılıyor...");
  try {
    await setDoc(doc(db, "liveRooms", roomCode), {
      roomCode,
      quizId: quiz.id,
      title: quiz.title,
      timePerQuestion: quiz.timePerQuestion || 20,
      totalQuestions: quiz.questions.length,
      questions: quiz.questions,
      phase: "lobby", // lobby | question | reveal | leaderboard | podium
      currentQuestionIndex: -1,
      questionStartedAt: 0,
      createdAt: serverTimestamp(),
      active: true,
      timeZone: "Europe/Istanbul"
    });
    hostRoomCode = roomCode;
    activeTab = "host";
    attachHostListeners(roomCode, root, true);
  } catch (err) {
    stopHostBgMusic(true);
    hostLastAudioPhase = "";
    hostLastAudioQIdx = -99;
    showToast("Oda açılamadı: " + err.message, "err");
  } finally {
    setLoading(false);
  }
}

function attachHostListeners(roomCode, root, preserveAudio = false) {
  stopHostListeners(preserveAudio);
  unsubRoom = onSnapshot(doc(db, "liveRooms", roomCode), (snap) => {
    if (!snap.exists()) return;
    hostRoomData = snap.data();
    syncHostAudioForPhase(hostRoomData);
    renderHostControlView(root);
    manageHostQuestionTimer();
  });

  unsubPlayers = onSnapshot(collection(db, "liveRooms", roomCode, "players"), (snap) => {
    hostPlayers = snap.docs.map((d) => ({ uid: d.id, ...d.data() }))
      .sort((a, b) => (b.score || 0) - (a.score || 0));
    renderHostControlView(root);

    // Erken kapanış kontrolü: Herkes cevapladıysa soruyu kapatıp doğru cevabı göster
    if (hostRoomData && hostRoomData.phase === "question" && hostPlayers.length > 0) {
      const qIdx = hostRoomData.currentQuestionIndex;
      const answeredCount = hostPlayers.filter((p) => p.answers && Object.prototype.hasOwnProperty.call(p.answers, String(qIdx))).length;
      if (answeredCount >= hostPlayers.length) {
        revealCurrentQuestion();
      }
    }
  });
}

function manageHostQuestionTimer() {
  if (hostTimerInterval) { clearInterval(hostTimerInterval); hostTimerInterval = null; }
  if (!hostRoomData || hostRoomData.phase !== "question") return;

  const limit = Number(hostRoomData.timePerQuestion || 20);
  const rawStarted = Number(hostRoomData.questionStartedAt || 0);
  const now = trNowMs();
  const started = rawStarted > 0 && rawStarted <= now + 5000 ? rawStarted : now;

  let lastHostTickSec = -1;
  const updateTimerEl = () => {
    const elapsed = Math.max(0, Math.floor((trNowMs() - started) / 1000));
    const left = Math.max(0, limit - elapsed);
    const el = document.getElementById("host-timer-val");
    if (el) el.textContent = String(left);
    const clk = document.getElementById("host-tr-clock");
    if (clk) clk.textContent = `TR ${formatTrTime(trNowMs())}`;
    if (left > 0 && left <= 5 && left !== lastHostTickSec) {
      lastHostTickSec = left;
      playHostSfx("tick");
    }
    return left;
  };

  if (updateTimerEl() <= 0) {
    revealCurrentQuestion();
    return;
  }

  hostTimerInterval = setInterval(() => {
    const left = updateTimerEl();
    if (left <= 0) {
      clearInterval(hostTimerInterval);
      hostTimerInterval = null;
      revealCurrentQuestion();
    }
  }, 300);
}

async function revealCurrentQuestion() {
  if (!hostRoomCode || !hostRoomData || hostRoomData.phase !== "question") return;
  try {
    await updateDoc(doc(db, "liveRooms", hostRoomCode), { phase: "reveal" });
  } catch (err) { console.error(err); }
}

async function showLeaderboardPhase() {
  if (!hostRoomCode) return;
  await updateDoc(doc(db, "liveRooms", hostRoomCode), { phase: "leaderboard" });
}

async function pushNextQuestion() {
  if (!hostRoomCode || !hostRoomData) return;
  unlockHostAudio();
  const nextIdx = (hostRoomData.currentQuestionIndex ?? -1) + 1;
  if (nextIdx >= hostRoomData.totalQuestions) {
    hostLastAudioPhase = "podium";
    stopHostBgMusic(true);
    playHostSfx("podium");
    await updateDoc(doc(db, "liveRooms", hostRoomCode), { phase: "podium" });
    return;
  }
  const isFinal = nextIdx >= Math.max(0, (hostRoomData.totalQuestions || 0) - 3);
  hostLastAudioPhase = "question";
  hostLastAudioQIdx = nextIdx;
  playHostBgMusic(isFinal ? "final" : "yarisma", 1);
  await updateDoc(doc(db, "liveRooms", hostRoomCode), {
    phase: "question",
    currentQuestionIndex: nextIdx,
    questionStartedAt: trNowMs()
  });
}

function renderHostControlView(root) {
  if (!hostRoomData) return;
  const d = hostRoomData;
  const qIdx = d.currentQuestionIndex;
  const curQ = qIdx >= 0 ? d.questions[qIdx] : null;
  const isFinalRound = qIdx >= Math.max(0, d.totalQuestions - 3);
  const answeredCount = qIdx >= 0 ? hostPlayers.filter((p) => p.answers && Object.prototype.hasOwnProperty.call(p.answers, String(qIdx))).length : 0;
  const qLimit = Number(d.timePerQuestion || 20);
  const qNow = trNowMs();
  const qRawStart = Number(d.questionStartedAt || 0);
  const qSafeStart = qRawStart > 0 && qRawStart <= qNow + 5000 ? qRawStart : qNow;
  const remainingSec = d.phase === "question" ? Math.max(0, qLimit - Math.max(0, Math.floor((qNow - qSafeStart) / 1000))) : 0;

  const dist = { A: 0, B: 0, C: 0, D: 0 };
  if (qIdx >= 0) {
    hostPlayers.forEach((p) => {
      const ans = p.answers?.[String(qIdx)]?.option;
      if (ans && dist[ans] !== undefined) dist[ans]++;
    });
  }

  root.innerHTML = `
    <div class="space-y-5">
      <section class="geo-bg rounded-3xl p-5 sm:p-6 text-white shadow-lg flex flex-wrap items-center justify-between gap-4">
        <div>
          <div class="text-xs font-extrabold text-teal-100 uppercase tracking-wider">CANLI YARIŞMA ODASI • ${escapeHtml(d.title)} • <span id="host-tr-clock">TR ${formatTrTime(trNowMs())}</span></div>
          <div class="flex items-center gap-3 mt-1">
            <span class="text-3xl sm:text-4xl font-black tracking-widest bg-white/15 px-4 py-1.5 rounded-2xl border border-white/25">${escapeHtml(d.roomCode)}</span>
            <button id="btn-copy-room" type="button" class="px-3 py-2 rounded-xl bg-amber-400 text-amber-950 font-black text-xs">📋 Kodu Kopyala</button>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2.5">
          <div class="host-audio-pill flex items-center gap-2 px-3 py-2 rounded-xl border transition ${hostSoundEnabled && hostAudioState === "blocked" ? "bg-amber-400 border-amber-300" : hostSoundEnabled && hostAudioState === "error" ? "bg-rose-500/80 border-rose-300" : "bg-white/15 border-white/20"}">
            <button id="btn-host-sound" type="button" class="text-xs font-black whitespace-nowrap ${hostSoundEnabled && hostAudioState === "blocked" ? "text-amber-950" : "text-white"}">${getHostSoundButtonLabel()}</button>
            <input id="inp-host-vol" type="range" min="0" max="100" value="${Math.round(hostVolume * 100)}" title="Ses Seviyesi" class="w-16 accent-amber-400 cursor-pointer" />
          </div>
          <div class="px-4 py-2 rounded-2xl bg-white/15 text-center">
            <div class="text-2xl font-black">${hostPlayers.length}</div>
            <div class="text-[11px] font-bold text-teal-100">Oyuncu</div>
          </div>
          <button id="btn-close-room" type="button" class="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs">Odayı Kapat ✕</button>
        </div>
      </section>

      ${d.phase === "lobby" ? `
        <section class="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 class="text-xl font-black text-slate-900">⏳ Lobi — Öğrenciler Katılıyor...</h3>
              <p class="text-xs text-slate-500 font-semibold">Öğrenciler kendi ekranlarından <strong>🏆 Canlı Yarışma</strong> butonuna basıp <strong>${escapeHtml(d.roomCode)}</strong> kodunu girerek katılabilir.</p>
            </div>
            <button id="btn-host-start" type="button" class="px-6 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm shadow-lg">🚀 Yarışmayı Başlat (${d.totalQuestions} Soru)</button>
          </div>
          <div class="flex flex-wrap gap-2 pt-2">
            ${hostPlayers.length === 0 ? `<div class="text-xs font-bold text-slate-400 py-4">Henüz katılan öğrenci yok...</div>` : hostPlayers.map((p) => `
              <div class="px-3.5 py-2 rounded-2xl bg-teal-50 border border-teal-200 font-extrabold text-xs text-teal-900 flex items-center gap-2">
                <span class="text-lg">${escapeHtml(p.avatar || "🌟")}</span>
                <span>${escapeHtml(p.name)}</span>
                <span class="text-[10px] px-1.5 py-0.5 rounded bg-white text-teal-700">${escapeHtml(p.classId || "")}</span>
              </div>`).join("")}
          </div>
        </section>` : ""}

      ${(d.phase === "question" || d.phase === "reveal") && curQ ? `
        <section class="bg-white rounded-3xl p-6 border-2 ${isFinalRound ? "border-amber-400" : "border-teal-200"} shadow-sm space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span class="px-3 py-1 rounded-full bg-teal-700 text-white font-black text-xs">Soru ${qIdx + 1} / ${d.totalQuestions}</span>
              ${isFinalRound ? `<span class="px-3 py-1 rounded-full bg-amber-400 text-amber-950 font-black text-xs">🔥 FİNAL ETABI (2X PUAN)</span>` : ""}
              <span class="px-3 py-1 rounded-full bg-indigo-50 text-indigo-800 font-black text-xs">Cevaplayan: ${answeredCount} / ${hostPlayers.length}</span>
            </div>
            <div class="flex items-center gap-2">
              ${d.phase === "question" ? `
                <span class="px-3.5 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-black text-lg">⏱ <span id="host-timer-val">${remainingSec}</span>s</span>
                <button id="btn-host-reveal" type="button" class="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-black text-xs shadow">Soruyu Kapat & Cevabı Göster</button>
              ` : `
                <button id="btn-host-leaderboard" type="button" class="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs shadow">📊 Sıralamayı & Parkuru Göster →</button>
                <button id="btn-host-next-from-reveal" type="button" class="px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-black text-xs shadow">${qIdx + 1 >= d.totalQuestions ? "🏆 Podyum →" : "Sonraki Soru →"}</button>
              `}
            </div>
          </div>

          ${curQ.contextHtml ? `
            <div class="rounded-2xl bg-slate-50 border border-slate-200 p-4 text-sm text-slate-800 leading-relaxed overflow-x-auto space-y-1.5">
              ${curQ.contextTitle ? `<div class="text-xs font-black text-teal-700 uppercase tracking-wide">${escapeHtml(curQ.contextTitle)}</div>` : ""}
              <div>${curQ.contextHtml}</div>
            </div>` : ""}
          <h3 class="text-xl font-black text-slate-900">${escapeHtml(curQ.stem)}</h3>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            ${["A", "B", "C", "D"].map((l) => {
              const isCor = d.phase === "reveal" && curQ.correctOption === l;
              return `
                <div class="p-3.5 rounded-2xl border-2 flex items-center justify-between gap-2 ${isCor ? "border-emerald-500 bg-emerald-50" : "border-slate-200 bg-slate-50"}">
                  <div class="font-extrabold text-sm text-slate-800"><span class="font-black mr-2">${l})</span>${escapeHtml(curQ.options[l])}</div>
                  ${d.phase === "reveal" ? `<span class="px-2.5 py-1 rounded-lg bg-white border font-black text-xs">${dist[l]} kişi</span>` : ""}
                </div>`;
            }).join("")}
          </div>
        </section>
        <section class="bg-white rounded-3xl p-4 border border-slate-200 shadow-xs flex flex-wrap items-center gap-2">
          <span class="text-xs font-black text-slate-500 mr-1">Oyuncu Durumu:</span>
          ${hostPlayers.length === 0
            ? `<span class="text-xs font-bold text-slate-400">Odada oyuncu yok</span>`
            : hostPlayers.map((p) => {
                const done = Boolean(p.answers && Object.prototype.hasOwnProperty.call(p.answers, String(qIdx)));
                return `<span class="px-2.5 py-1 rounded-xl text-xs font-extrabold border ${done ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-amber-50 border-amber-200 text-amber-800"}">${escapeHtml(p.avatar || "🌟")} ${escapeHtml(p.name)} ${done ? "✓" : "⏳"}</span>`;
              }).join("")}
        </section>` : ""}

      ${d.phase === "leaderboard" || d.phase === "podium" ? `
        <section class="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-xl font-black text-slate-900">${d.phase === "podium" ? "🏆 FİNAL PODYUMU" : "🏁 Canlı Parkur & Sıralama"}</h3>
            ${d.phase === "leaderboard" ? `
              <button id="btn-host-next" type="button" class="px-6 py-3 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white font-black text-sm shadow">
                ${qIdx + 1 >= d.totalQuestions ? "🏆 Final Podyumunu Aç →" : `Sonraki Soru (${qIdx + 2}/${d.totalQuestions}) →`}
              </button>` : ""}
          </div>
          <div class="space-y-2.5">
            ${hostPlayers.slice(0, 15).map((p, idx) => {
              const maxScore = Math.max(1000, hostPlayers[0]?.score || 1000);
              const pct = Math.min(100, Math.round(((p.score || 0) / maxScore) * 100));
              const medal = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `#${idx + 1}`;
              return `
                <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <div class="flex items-center justify-between text-xs sm:text-sm font-black">
                    <span>${medal} ${escapeHtml(p.avatar || "🌟")} ${escapeHtml(p.name)} <span class="text-slate-400 font-bold">(${escapeHtml(p.classId || "")})</span></span>
                    <span class="text-teal-800">${p.score || 0} Puan</span>
                  </div>
                  <div class="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                    <div class="h-full bg-gradient-to-r from-teal-500 to-emerald-500 transition-all duration-500" style="width:${Math.max(4, pct)}%"></div>
                  </div>
                </div>`;
            }).join("")}
          </div>
        </section>` : ""}
    </div>
  `;

  root.querySelector("#btn-copy-room")?.addEventListener("click", () => {
    navigator.clipboard?.writeText(d.roomCode);
    showToast(`Oda kodu kopyalandı: ${d.roomCode}`);
  });
  root.querySelector("#btn-host-sound")?.addEventListener("click", () => {
    const needsRetry = hostSoundEnabled && (
      hostAudioState === "blocked" ||
      hostAudioState === "error" ||
      (hostDesiredTrack && hostBgAudio && hostBgAudio.paused)
    );
    if (needsRetry) {
      unlockHostAudio();
      const targetTrack = hostDesiredTrack || getHostTrackForPhase(hostRoomData);
      if (targetTrack) playHostBgMusic(targetTrack, getHostVolumeMultiplier(hostRoomData?.phase));
      return;
    }

    hostSoundEnabled = !hostSoundEnabled;
    if (!hostSoundEnabled) {
      stopHostBgMusic(false);
      updateHostSoundPill();
    } else {
      unlockHostAudio();
      const targetTrack = hostDesiredTrack || getHostTrackForPhase(hostRoomData);
      if (targetTrack) playHostBgMusic(targetTrack, getHostVolumeMultiplier(hostRoomData?.phase));
      else updateHostSoundPill();
    }
  });
  root.querySelector("#inp-host-vol")?.addEventListener("input", (e) => {
    hostVolume = Math.max(0, Math.min(1, Number(e.target.value) / 100));
    setHostBgVolume(getHostVolumeMultiplier(hostRoomData?.phase));
  });
  root.querySelector("#btn-close-room")?.addEventListener("click", async () => {
    if (!confirm("Canlı odayı kapatmak istiyor musunuz?")) return;
    try { await updateDoc(doc(db, "liveRooms", hostRoomCode), { active: false }); } catch {}
    stopHostListeners();
    hostRoomCode = null; hostRoomData = null; hostPlayers = [];
    activeTab = "list";
    renderCurrentView(root);
  });
  root.querySelector("#btn-host-start")?.addEventListener("click", pushNextQuestion);
  root.querySelector("#btn-host-reveal")?.addEventListener("click", revealCurrentQuestion);
  root.querySelector("#btn-host-leaderboard")?.addEventListener("click", showLeaderboardPhase);
  root.querySelector("#btn-host-next-from-reveal")?.addEventListener("click", pushNextQuestion);
  root.querySelector("#btn-host-next")?.addEventListener("click", pushNextQuestion);
}
