import {
  adminState, CLASSES, PLATFORM_TITLE, db, doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, serverTimestamp,
  escapeHtml, formatDateTr, setLoading, showToast, openModal, triggerPrintHtml, downloadCsv, copyToClipboard,
  getGradeFromClass, getGradesFromClasses
} from "./admin-core.js";
import { onSnapshot } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

let liveQuizzes = [];
let liveRoomReports = [];
let selectedReportRoomCode = null;
let reportClassFilter = "ALL";
let reportModeFilter = "combined"; // "combined" | "all" | "live" | "solo"
let reportTimeFilter = "today19"; // "today19" | "today" | "all"
let activeTab = "list"; // "list" | "create" | "reports" | "host"
let draftQuestions = [];
let editingQuizId = null;

// Host room state
let hostRoomCode = null;
let hostRoomData = null;
let hostPlayers = [];
let unsubRoom = null;
let unsubPlayers = null;
let hostTimerInterval = null;
let hostHeartbeatInterval = null;
let lastHostRoomSig = "";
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
function toMillisSafe(val) {
  if (!val) return 0;
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (val?.toMillis) return val.toMillis();
  if (typeof val?.seconds === "number") return val.seconds * 1000;
  const t = new Date(val).getTime();
  return Number.isFinite(t) ? t : 0;
}

function stopHostListeners(keepAudio = false) {
  if (unsubRoom) { try { unsubRoom(); } catch {} unsubRoom = null; }
  if (unsubPlayers) { try { unsubPlayers(); } catch {} unsubPlayers = null; }
  if (hostTimerInterval) { clearInterval(hostTimerInterval); hostTimerInterval = null; }
  if (hostHeartbeatInterval) { clearInterval(hostHeartbeatInterval); hostHeartbeatInterval = null; }
  lastHostRoomSig = "";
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
      .sort((a, b) => toMillisSafe(b.createdAt) - toMillisSafe(a.createdAt));
  } catch (err) {
    console.error("liveQuizzes load error:", err);
  }
}

// Bireysel açık yarışmalar için liveRooms/solo_{quizId} üst dokümanını güvence altına alır
// (Güvenlik kuralları üst oda dokümanı arıyorsa öğrencilerin bireysel sonuç kaydı kesintisiz çalışır)
async function ensureSoloBucketForQuiz(quiz, existingRoomsMap = null) {
  if (!quiz?.id) return;
  const bucketId = `solo_${quiz.id}`;
  const existing = existingRoomsMap ? existingRoomsMap.get(bucketId) : null;
  const qLen = (quiz.questions || []).length;
  if (existing && existing.title === quiz.title && (existing.questions || []).length === qLen) {
    return;
  }
  try {
    await setDoc(doc(db, "liveRooms", bucketId), {
      roomCode: bucketId,
      quizId: quiz.id,
      title: quiz.title || "Bireysel Yarışma",
      timePerQuestion: Math.max(45, Number(quiz.timePerQuestion || 45)),
      totalQuestions: qLen,
      questions: quiz.questions || [],
      phase: "solo",
      isSoloBucket: true,
      active: false,
      createdAt: existing?.createdAt || quiz.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp()
    }, { merge: true });
  } catch (err) {
    console.warn("ensureSoloBucketForQuiz warn:", err);
  }
}

async function fetchLiveRoomReports() {
  try {
    const roomsSnap = await getDocs(collection(db, "liveRooms"));
    const rawRoomsMap = new Map();
    roomsSnap.docs.forEach((d) => {
      rawRoomsMap.set(d.id, { roomCode: d.id, ...d.data() });
    });

    // Bireysel açık tüm yarışmaların solo üst dokümanlarını sessizce hazırla
    await Promise.all(
      liveQuizzes
        .filter((q) => !q.liveOnly)
        .map((q) => ensureSoloBucketForQuiz(q, rawRoomsMap))
    );

    const quizzesById = new Map(liveQuizzes.map((q) => [q.id, q]));
    const reports = [];
    const seenSoloQuizIds = new Set();

    // 1) Mevcut tüm liveRooms kayıtlarını (canlı + solo) oku
    const enrichedRooms = await Promise.all([...rawRoomsMap.values()].map(async (r) => {
      const isSolo = Boolean(r.isSoloBucket || String(r.roomCode).startsWith("solo_"));
      const quizId = r.quizId || (isSolo ? String(r.roomCode).replace(/^solo_/, "") : "");
      const quizRef = quizId ? quizzesById.get(quizId) : null;
      if (isSolo && quizId) seenSoloQuizIds.add(quizId);

      try {
        const pSnap = await getDocs(collection(db, "liveRooms", r.roomCode, "players"));
        const players = pSnap.docs.map((p) => ({ uid: p.id, ...p.data() }))
          .sort((a, b) => (b.score || 0) - (a.score || 0) || (b.correctCount || 0) - (a.correctCount || 0));

        const latestPlayMs = players.reduce((mx, p) => Math.max(mx, toMillisSafe(p.lastPlayedAt) || toMillisSafe(p.joinedAt)), 0);
        return {
          ...r,
          isSolo,
          quizId: quizId || r.quizId || "",
          title: quizRef?.title || r.title || (isSolo ? "Bireysel Yarışma" : "Canlı Yarışma"),
          questions: (Array.isArray(r.questions) && r.questions.length ? r.questions : (quizRef?.questions || [])),
          totalQuestions: (Array.isArray(r.questions) && r.questions.length ? r.questions.length : (quizRef?.questions?.length || r.totalQuestions || 0)),
          players,
          sortMs: isSolo ? (latestPlayMs || toMillisSafe(r.updatedAt) || toMillisSafe(r.createdAt)) : (toMillisSafe(r.createdAt) || latestPlayMs)
        };
      } catch {
        return { ...r, isSolo, players: [], sortMs: toMillisSafe(r.createdAt) };
      }
    }));

    enrichedRooms.forEach((r) => {
      // Bireysel kovası boşsa ve yarışma gizliyse listeyi kalabalıklaştırma
      if (r.isSolo) {
        const qObj = quizzesById.get(r.quizId);
        if (r.players.length > 0 || (qObj && !qObj.liveOnly)) {
          reports.push(r);
        }
      } else {
        reports.push(r);
      }
    });

    // 2) Henüz üst dokümanı olmayan ama liveQuizzes içinde bulunan yarışmaların solo players alt koleksiyonunu da tara
    const missingQuizzes = liveQuizzes.filter((q) => !seenSoloQuizIds.has(q.id));
    await Promise.all(missingQuizzes.map(async (q) => {
      const bucketId = `solo_${q.id}`;
      try {
        const pSnap = await getDocs(collection(db, "liveRooms", bucketId, "players"));
        const players = pSnap.docs.map((p) => ({ uid: p.id, ...p.data() }))
          .sort((a, b) => (b.score || 0) - (a.score || 0) || (b.correctCount || 0) - (a.correctCount || 0));
        if (players.length > 0 || !q.liveOnly) {
          const latestPlayMs = players.reduce((mx, p) => Math.max(mx, toMillisSafe(p.lastPlayedAt) || toMillisSafe(p.joinedAt)), 0);
          reports.push({
            roomCode: bucketId,
            quizId: q.id,
            title: q.title,
            questions: q.questions || [],
            totalQuestions: (q.questions || []).length,
            isSolo: true,
            isSoloBucket: true,
            active: false,
            phase: "solo",
            createdAt: q.createdAt,
            players,
            sortMs: latestPlayMs || toMillisSafe(q.updatedAt) || toMillisSafe(q.createdAt)
          });
        }
      } catch {}
    }));

    liveRoomReports = reports.sort((a, b) => (b.sortMs || 0) - (a.sortMs || 0));

    if (!selectedReportRoomCode || !liveRoomReports.some((r) => r.roomCode === selectedReportRoomCode)) {
      const withPlayers = liveRoomReports.find((r) => r.players.length > 0);
      selectedReportRoomCode = (withPlayers || liveRoomReports[0])?.roomCode || null;
    }
  } catch (err) {
    console.error("liveRooms load error:", err);
  }
}

function computeRoomAnalytics(room, classFilter = "ALL") {
  const qs = Array.isArray(room?.questions) ? room.questions : [];
  const totalQ = qs.length || Number(room?.totalQuestions || 0);
  const allPlayers = Array.isArray(room?.players) ? room.players : [];
  const classes = [...new Set(allPlayers.map((p) => p.classId).filter(Boolean))].sort();
  const filteredPlayers = classFilter === "ALL"
    ? allPlayers
    : allPlayers.filter((p) => p.classId === classFilter);

  const playerStats = filteredPlayers.map((p) => {
    const ansMap = p.answers && typeof p.answers === "object" ? p.answers : {};
    let correct = 0, wrong = 0, blank = 0, earnedSum = 0;
    for (let i = 0; i < totalQ; i++) {
      const a = ansMap[String(i)];
      if (!a || !a.option) blank++;
      else {
        if (a.isCorrect) {
          correct++;
          earnedSum += Number(a.earned || 0);
        } else {
          wrong++;
        }
      }
    }
    const pct = totalQ > 0 ? Math.round((correct / totalQ) * 100) : 0;
    const safeScore = Math.max(Number(p.score || 0), earnedSum);
    return {
      ...p,
      correct,
      wrong,
      blank,
      pct,
      score: safeScore,
      bestScore: Number(p.bestScore || p.score || 0),
      attemptCount: Number(p.attemptCount || (p.completed ? 1 : 0)),
      completed: room?.isSolo ? Boolean(p.completed) : true,
      lastPlayedAt: toMillisSafe(p.lastPlayedAt) || toMillisSafe(p.joinedAt),
      streak: Number(p.streak || 0)
    };
  }).sort((a, b) => b.score - a.score || b.correct - a.correct);

  const count = playerStats.length;
  const avgScore = count ? Math.round(playerStats.reduce((s, p) => s + p.score, 0) / count) : 0;
  const avgPct = count ? Math.round(playerStats.reduce((s, p) => s + p.pct, 0) / count) : 0;
  const topScore = count ? playerStats[0].score : 0;

  const questionStats = qs.map((q, idx) => {
    const dist = { A: 0, B: 0, C: 0, D: 0, blank: 0 };
    let correctCnt = 0, wrongCnt = 0;
    playerStats.forEach((p) => {
      const a = p.answers?.[String(idx)];
      if (!a || !a.option) {
        dist.blank++;
      } else {
        if (dist[a.option] !== undefined) dist[a.option]++;
        if (a.isCorrect) correctCnt++;
        else wrongCnt++;
      }
    });
    const pct = count > 0 ? Math.round((correctCnt / count) * 100) : 0;
    return {
      index: idx,
      number: idx + 1,
      stem: q.stem || "",
      options: q.options || {},
      correctOption: q.correctOption || "",
      dist,
      correctCnt,
      wrongCnt,
      blankCnt: dist.blank,
      pct
    };
  });

  return { totalQ, classes, allPlayersCount: allPlayers.length, playerStats, avgScore, avgPct, topScore, questionStats };
}

export async function renderLiveQuizModule(root) {
  stopHostListeners();
  await fetchLiveQuizzes();
  await fetchLiveRoomReports();
  renderCurrentView(root);
}

function renderCurrentView(root) {
  if (activeTab === "host" && hostRoomCode) {
    renderHostControlView(root);
    return;
  }

  const reportCount = liveRoomReports.length;

  root.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="text-2xl font-black text-slate-900">🏆 Canlı Yarışma Odası</h2>
        <p class="text-xs sm:text-sm text-slate-500 font-semibold">Sınırsız soru ekleyin, canlı yarışma başlatın; hem canlı hem bireysel oynayanların raporlarını inceleyin.</p>
      </div>
      <div class="flex flex-wrap gap-1.5 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-xs">
        <button type="button" data-lq-tab="list" class="px-3.5 py-2 rounded-xl text-xs font-extrabold ${activeTab === "list" ? "bg-teal-700 text-white" : "text-slate-700 hover:bg-slate-100"}">📚 Yarışmalarım (${liveQuizzes.length})</button>
        <button type="button" data-lq-tab="create" class="px-3.5 py-2 rounded-xl text-xs font-extrabold ${activeTab === "create" ? "bg-teal-700 text-white" : "text-slate-700 hover:bg-slate-100"}">➕ Yeni Oluştur</button>
        <button type="button" data-lq-tab="reports" class="px-3.5 py-2 rounded-xl text-xs font-extrabold ${activeTab === "reports" ? "bg-indigo-700 text-white" : "text-slate-700 hover:bg-slate-100"}">📊 Raporlar (${reportCount})</button>
      </div>
    </div>
    <div id="lq-body"></div>
  `;

  root.querySelectorAll("[data-lq-tab]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      activeTab = btn.dataset.lqTab;
      if (activeTab === "create" && !editingQuizId) {
        draftQuestions = [];
      }
      if (activeTab === "reports") {
        setLoading(true, "Canlı ve bireysel raporlar yükleniyor...");
        try { await fetchLiveRoomReports(); } finally { setLoading(false); }
      }
      renderCurrentView(root);
    });
  });

  const body = root.querySelector("#lq-body");
  if (activeTab === "create") renderCreateTab(body, root);
  else if (activeTab === "reports") renderReportsTab(body, root);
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

  const openLiveRooms = liveRoomReports.filter((r) => !r.isSolo && r.active === true && r.phase !== "podium");
  container.innerHTML = `
    ${openLiveRooms.length ? `
    <div class="mb-4 p-4 rounded-3xl bg-gradient-to-r from-emerald-50 to-teal-50 border-2 border-emerald-400 shadow-sm space-y-2.5">
      <div class="font-black text-emerald-900 text-sm">🟢 Devam Eden Açık Canlı Oda (${openLiveRooms.length})</div>
      <div class="space-y-2">
        ${openLiveRooms.map((r) => `
          <div class="p-3 rounded-2xl bg-white border border-emerald-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div class="font-black text-slate-900 text-sm">${escapeHtml(r.title)} <span class="ml-1 px-2 py-0.5 rounded-lg bg-teal-100 text-teal-900 text-xs">#${escapeHtml(r.roomCode)}</span></div>
              <div class="text-[11px] font-bold text-slate-500">👥 ${(r.players || []).length} Oyuncu • Sayfayı yenilediyseniz buradan tek tıkla yönetime dönebilirsiniz.</div>
            </div>
            <button type="button" data-resume-host="${escapeHtml(r.roomCode)}" class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow">🚀 Odaya Geri Dön →</button>
          </div>`).join("")}
      </div>
    </div>` : ""}
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      ${liveQuizzes.map((q) => {
        const liveSessions = liveRoomReports.filter((r) => !r.isSolo && (r.quizId === q.id || r.title === q.title));
        const soloReport = liveRoomReports.find((r) => r.isSolo && (r.quizId === q.id || r.roomCode === `solo_${q.id}`)) || null;
        const latestLive = liveSessions[0] || null;
        const soloCount = soloReport ? (soloReport.players || []).length : 0;
        return `
        <div class="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm flex flex-col justify-between gap-4">
          <div class="space-y-2">
            <div class="flex items-center justify-between gap-2">
              <span class="px-2.5 py-1 rounded-full text-xs font-black ${q.liveOnly ? "bg-amber-100 text-amber-900" : "bg-emerald-100 text-emerald-800"}">
                ${q.liveOnly ? "🔒 Sadece Canlı Yarışma (Gizli)" : "🌐 Canlı + Bireysel Açık"}
              </span>
              <span class="text-xs font-bold text-slate-500">⏱ ${Math.max(45, Number(q.timePerQuestion || 45))} sn/soru</span>
            </div>
            <h3 class="text-lg font-black text-slate-900">${escapeHtml(q.title)}</h3>
            <div class="flex flex-wrap gap-1.5 text-xs font-bold">
              <span class="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700">📋 ${(q.questions || []).length} Soru</span>
              <span class="px-2.5 py-1 rounded-lg bg-teal-50 text-teal-800">🏫 ${(q.assignedClasses || []).join(", ") || "Tüm Sınıflar"}</span>
              ${liveSessions.length ? `<span class="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800">🚀 ${liveSessions.length} Canlı</span>` : ""}
              ${soloCount > 0 ? `<span class="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800">🎮 ${soloCount} Bireysel</span>` : ""}
            </div>
          </div>
          <div class="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
            <button type="button" data-host-quiz="${escapeHtml(q.id)}" class="flex-1 min-w-[125px] py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-black text-xs shadow">🚀 Canlı Oda Aç</button>
            ${latestLive ? `<button type="button" data-open-report="${escapeHtml(latestLive.roomCode)}" data-open-mode="live" class="px-3 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs shadow">📊 Canlı Rapor</button>` : ""}
            ${soloReport ? `<button type="button" data-open-report="${escapeHtml(soloReport.roomCode)}" data-open-mode="solo" class="px-3 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow">🎮 Bireysel (${soloCount})</button>` : ""}
            <button type="button" data-toggle-solo="${escapeHtml(q.id)}" class="px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-extrabold text-xs">${q.liveOnly ? "Bireysele Aç" : "Gizle"}</button>
            <button type="button" data-edit-quiz="${escapeHtml(q.id)}" class="px-3 py-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-extrabold text-xs">Düzenle</button>
            <button type="button" data-del-quiz="${escapeHtml(q.id)}" class="px-3 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-extrabold text-xs">Sil</button>
          </div>
        </div>`;
      }).join("")}
    </div>
  `;

  container.querySelectorAll("[data-resume-host]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const code = btn.dataset.resumeHost;
      unlockHostAudio();
      bindAdminNavAudioCleanup();
      hostRoomCode = code;
      activeTab = "host";
      attachHostListeners(code, root, false);
    });
  });

  container.querySelectorAll("[data-host-quiz]").forEach((btn) => {
    btn.addEventListener("click", () => startLiveRoom(btn.dataset.hostQuiz, root));
  });

  container.querySelectorAll("[data-open-report]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedReportRoomCode = btn.dataset.openReport;
      reportModeFilter = btn.dataset.openMode || "all";
      reportClassFilter = "ALL";
      activeTab = "reports";
      renderCurrentView(root);
    });
  });

  container.querySelectorAll("[data-toggle-solo]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const q = liveQuizzes.find((x) => x.id === btn.dataset.toggleSolo);
      if (!q) return;
      const nextLiveOnly = !q.liveOnly;
      setLoading(true, "Güncelleniyor...");
      try {
        await updateDoc(doc(db, "liveQuizzes", q.id), { liveOnly: nextLiveOnly });
        if (!nextLiveOnly) {
          await ensureSoloBucketForQuiz({ ...q, liveOnly: false });
        }
        await fetchLiveQuizzes();
        await fetchLiveRoomReports();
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
        await fetchLiveRoomReports();
        showToast("Yarışma silindi.");
        renderCurrentView(root);
      } catch (err) { showToast(err.message, "err"); } finally { setLoading(false); }
    });
  });
}


function getReportTimeCutoffMs(timeFilter) {
  const now = new Date();
  if (timeFilter === "today19") {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 19, 0, 0, 0);
    return d.getTime();
  }
  if (timeFilter === "today") {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    return d.getTime();
  }
  return 0;
}

function buildCombinedParticipants(classFilter = "ALL", timeFilter = "today19") {
  const cutoff = getReportTimeCutoffMs(timeFilter);
  const rows = [];
  const allClassesSet = new Set();

  liveRoomReports.forEach((room) => {
    const stats = computeRoomAnalytics(room, "ALL");
    const roomFallbackMs = toMillisSafe(room.createdAt) || toMillisSafe(room.sortMs);
    stats.playerStats.forEach((p) => {
      if (p.classId) allClassesSet.add(p.classId);
      const ansArr = Object.values(p.answers || {});
      const lastAnsMs = ansArr.reduce((mx, a) => Math.max(mx, toMillisSafe(a?.at)), 0);
      const playMs = toMillisSafe(p.lastPlayedAt) || toMillisSafe(p.lastSyncAt) || lastAnsMs || toMillisSafe(p.joinedAt) || roomFallbackMs;
      if (cutoff > 0 && playMs > 0 && playMs < cutoff) return;
      if (classFilter !== "ALL" && p.classId !== classFilter) return;
      rows.push({
        room,
        player: p,
        isSolo: Boolean(room.isSolo),
        quizTitle: room.title || (room.isSolo ? "Bireysel Yarışma" : "Canlı Yarışma"),
        roomCode: room.roomCode,
        playMs
      });
    });
  });

  rows.sort((a, b) => (b.playMs || 0) - (a.playMs || 0) || (b.player.score || 0) - (a.player.score || 0));
  return { rows, classes: [...allClassesSet].sort() };
}

// ============================================================================
// 📊 YARIŞMA RAPORLARI SEKMESİ (CANLI + BİREYSEL)
// ============================================================================
function renderReportsTab(container, root) {
  if (!liveRoomReports.length) {
    container.innerHTML = `
      <div class="bg-white rounded-3xl p-8 text-center border border-slate-200 space-y-3">
        <div class="text-4xl">📊</div>
        <div class="font-black text-slate-900 text-lg">Henüz Yarışma Kaydı Bulunamadı</div>
        <p class="text-xs text-slate-500 font-semibold max-w-md mx-auto">Canlı yarışma açtığınızda veya öğrenciler bireysel tekrar çözdüğünde puanlar ve soru bazlı doğruluk oranları otomatik olarak burada raporlanır.</p>
      </div>`;
    return;
  }

  const liveCount = liveRoomReports.filter((r) => !r.isSolo).length;
  const soloCount = liveRoomReports.filter((r) => r.isSolo).length;

  if (reportModeFilter === "combined") {
    const comb = buildCombinedParticipants(reportClassFilter, reportTimeFilter);
    const liveRowsCnt = comb.rows.filter((x) => !x.isSolo).length;
    const soloRowsCnt = comb.rows.filter((x) => x.isSolo).length;
    const uniqueStudents = new Set(comb.rows.map((x) => x.player.uid)).size;

    container.innerHTML = `
      <div class="space-y-5">
        <section class="bg-white rounded-3xl p-4 sm:p-5 border border-slate-200 shadow-sm space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1.5">
              <button type="button" data-rep-mode="combined" class="px-3 py-1.5 rounded-xl text-xs font-black bg-amber-500 text-slate-950 shadow-xs">🔥 Tüm Katılımcılar (Canlı + Bireysel)</button>
              <button type="button" data-rep-mode="all" class="px-3 py-1.5 rounded-xl text-xs font-black bg-slate-100 text-slate-700 hover:bg-slate-200">Oturumlar (${liveRoomReports.length})</button>
              <button type="button" data-rep-mode="live" class="px-3 py-1.5 rounded-xl text-xs font-black bg-indigo-50 text-indigo-800 hover:bg-indigo-100">🚀 Canlı (${liveCount})</button>
              <button type="button" data-rep-mode="solo" class="px-3 py-1.5 rounded-xl text-xs font-black bg-emerald-50 text-emerald-800 hover:bg-emerald-100">🎮 Bireysel (${soloCount})</button>
            </div>
            <button id="btn-rep-refresh" type="button" class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-extrabold text-xs">↻ Yenile</button>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <div class="flex flex-wrap items-center gap-1.5">
              <button type="button" data-rep-time="today19" class="px-3 py-1.5 rounded-xl text-xs font-black ${reportTimeFilter === "today19" ? "bg-teal-700 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}">🕖 Bugün 19:00'dan Beri</button>
              <button type="button" data-rep-time="today" class="px-3 py-1.5 rounded-xl text-xs font-black ${reportTimeFilter === "today" ? "bg-teal-700 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}">📅 Bugün Tümü</button>
              <button type="button" data-rep-time="all" class="px-3 py-1.5 rounded-xl text-xs font-black ${reportTimeFilter === "all" ? "bg-teal-700 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}">🗓️ Tüm Zamanlar</button>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              ${comb.classes.length > 1 ? `
                <select id="comb-class-filter" class="px-3 py-1.5 rounded-xl border-2 border-slate-200 bg-white text-xs font-extrabold text-slate-800">
                  <option value="ALL" ${reportClassFilter === "ALL" ? "selected" : ""}>Tüm Sınıflar</option>
                  ${comb.classes.map((c) => `<option value="${escapeHtml(c)}" ${reportClassFilter === c ? "selected" : ""}>${escapeHtml(c)}</option>`).join("")}
                </select>` : ""}
              <button id="btn-comb-csv" type="button" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow">📥 Excel (CSV)</button>
            </div>
          </div>
        </section>

        <section class="bg-white rounded-3xl p-5 sm:p-6 border-2 border-amber-200 shadow-sm space-y-4">
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
            <div class="p-3 rounded-2xl bg-slate-50 border border-slate-200"><div class="text-2xl font-black text-slate-900">${uniqueStudents}</div><div class="text-[11px] font-extrabold text-slate-500">Farklı Öğrenci</div></div>
            <div class="p-3 rounded-2xl bg-amber-50 border border-amber-200"><div class="text-2xl font-black text-amber-800">${comb.rows.length}</div><div class="text-[11px] font-extrabold text-amber-700">Toplam Katılım</div></div>
            <div class="p-3 rounded-2xl bg-indigo-50 border border-indigo-200"><div class="text-2xl font-black text-indigo-800">${liveRowsCnt}</div><div class="text-[11px] font-extrabold text-indigo-700">🚀 Canlı Katılım</div></div>
            <div class="p-3 rounded-2xl bg-emerald-50 border border-emerald-200"><div class="text-2xl font-black text-emerald-800">${soloRowsCnt}</div><div class="text-[11px] font-extrabold text-emerald-700">🎮 Bireysel Katılım</div></div>
          </div>

          ${comb.rows.length === 0 ? `
            <div class="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-center text-sm font-bold text-slate-500">Seçili zaman aralığında kayıtlı katılım bulunamadı.</div>
          ` : `
          <div class="overflow-x-auto rounded-2xl border border-slate-200">
            <table class="w-full text-xs sm:text-sm border-collapse">
              <thead>
                <tr class="bg-slate-800 text-white text-left">
                  <th class="p-2.5 text-center w-10">#</th>
                  <th class="p-2.5">Öğrenci</th>
                  <th class="p-2.5">Sınıf</th>
                  <th class="p-2.5">Tür / Yarışma</th>
                  <th class="p-2.5 text-center">D / Y / B</th>
                  <th class="p-2.5 text-center">Başarı</th>
                  <th class="p-2.5 text-right">Puan</th>
                  <th class="p-2.5 text-center">Saat</th>
                  <th class="p-2.5 text-center">Detay</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-200 bg-white font-bold">
                ${comb.rows.map((item, idx) => {
                  const p = item.player;
                  const pctCls = p.pct >= 80 ? "bg-emerald-100 text-emerald-800" : p.pct >= 50 ? "bg-amber-100 text-amber-900" : "bg-rose-100 text-rose-800";
                  const modeBadge = item.isSolo
                    ? `<span class="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-900 text-[10px] font-black">🎮 Bireysel</span>`
                    : `<span class="px-2 py-0.5 rounded-lg bg-indigo-100 text-indigo-800 text-[10px] font-black">🚀 Canlı</span>`;
                  return `
                    <tr class="hover:bg-slate-50 transition">
                      <td class="p-2.5 text-center font-black text-slate-500">${idx + 1}</td>
                      <td class="p-2.5 font-black text-slate-900 whitespace-nowrap">${escapeHtml(p.avatar || "🌟")} ${escapeHtml(p.name)}</td>
                      <td class="p-2.5 text-slate-600 whitespace-nowrap">${escapeHtml(p.classId || "-")}</td>
                      <td class="p-2.5">${modeBadge} <span class="text-xs text-slate-700 font-extrabold ml-1">${escapeHtml(item.quizTitle)}</span></td>
                      <td class="p-2.5 text-center whitespace-nowrap"><span class="text-emerald-700">${p.correct}</span> / <span class="text-rose-700">${p.wrong}</span> / <span class="text-amber-700">${p.blank}</span></td>
                      <td class="p-2.5 text-center"><span class="px-2 py-0.5 rounded-lg text-xs font-black ${pctCls}">%${p.pct}</span></td>
                      <td class="p-2.5 text-right font-black text-teal-800">${p.score}</td>
                      <td class="p-2.5 text-center text-[11px] text-slate-500 whitespace-nowrap">${item.playMs ? escapeHtml(formatDateTr(item.playMs)) : "-"}</td>
                      <td class="p-2.5 text-center">
                        <button type="button" data-comb-idx="${idx}" class="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-black text-xs">İncele</button>
                      </td>
                    </tr>`;
                }).join("")}
              </tbody>
            </table>
          </div>`}
        </section>
      </div>
    `;

    container.querySelectorAll("[data-rep-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        reportModeFilter = btn.dataset.repMode;
        reportClassFilter = "ALL";
        renderReportsTab(container, root);
      });
    });
    container.querySelectorAll("[data-rep-time]").forEach((btn) => {
      btn.addEventListener("click", () => {
        reportTimeFilter = btn.dataset.repTime;
        renderReportsTab(container, root);
      });
    });
    container.querySelector("#comb-class-filter")?.addEventListener("change", (e) => {
      reportClassFilter = e.target.value;
      renderReportsTab(container, root);
    });
    container.querySelector("#btn-rep-refresh")?.addEventListener("click", async () => {
      setLoading(true, "Raporlar yenileniyor...");
      try { await fetchLiveRoomReports(); } finally { setLoading(false); }
      renderCurrentView(root);
    });
    container.querySelectorAll("[data-comb-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = comb.rows[Number(btn.dataset.combIdx)];
        if (item) openPlayerReportModal(item.room, item.player);
      });
    });
    container.querySelector("#btn-comb-csv")?.addEventListener("click", () => {
      const headers = ["Sıra", "Ad Soyad", "Sınıf", "Tür", "Yarışma", "Doğru", "Yanlış", "Boş", "Başarı (%)", "Puan", "Tarih/Saat"];
      const csvRows = comb.rows.map((item, i) => [
        i + 1, item.player.name, item.player.classId || "-", item.isSolo ? "Bireysel" : "Canlı",
        item.quizTitle, item.player.correct, item.player.wrong, item.player.blank, item.player.pct, item.player.score,
        item.playMs ? formatDateTr(item.playMs) : "-"
      ]);
      downloadCsv(`dkab-tum-katilimcilar-${reportTimeFilter}.csv`, headers, csvRows);
      showToast("Birleşik Excel (CSV) raporu indirildi.");
    });
    return;
  }

  const visibleRooms = liveRoomReports.filter((r) => {
    if (reportModeFilter === "live") return !r.isSolo;
    if (reportModeFilter === "solo") return r.isSolo;
    return true;
  });

  let selectedRoom = visibleRooms.find((r) => r.roomCode === selectedReportRoomCode) || visibleRooms[0] || null;
  if (selectedRoom) selectedReportRoomCode = selectedRoom.roomCode;

  const stats = selectedRoom ? computeRoomAnalytics(selectedRoom, reportClassFilter) : null;
  const top3 = stats ? stats.playerStats.slice(0, 3) : [];
  const isSoloSelected = Boolean(selectedRoom?.isSolo);

  container.innerHTML = `
    <div class="space-y-5">
      <!-- OTURUM SEÇİCİ & MOD FİLTRESİ -->
      <section class="bg-white rounded-3xl p-4 sm:p-5 border border-slate-200 shadow-sm space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5">
            <button type="button" data-rep-mode="combined" class="px-3 py-1.5 rounded-xl text-xs font-black transition ${reportModeFilter === "combined" ? "bg-amber-500 text-slate-950 shadow-xs" : "bg-amber-50 text-amber-900 hover:bg-amber-100"}">🔥 Tüm Katılımcılar (Canlı + Bireysel)</button>
            <button type="button" data-rep-mode="all" class="px-3 py-1.5 rounded-xl text-xs font-black transition ${reportModeFilter === "all" ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}">Oturumlar (${liveRoomReports.length})</button>
            <button type="button" data-rep-mode="live" class="px-3 py-1.5 rounded-xl text-xs font-black transition ${reportModeFilter === "live" ? "bg-indigo-700 text-white" : "bg-indigo-50 text-indigo-800 hover:bg-indigo-100"}">🚀 Canlı (${liveCount})</button>
            <button type="button" data-rep-mode="solo" class="px-3 py-1.5 rounded-xl text-xs font-black transition ${reportModeFilter === "solo" ? "bg-emerald-700 text-white" : "bg-emerald-50 text-emerald-800 hover:bg-emerald-100"}">🎮 Bireysel (${soloCount})</button>
          </div>
          <button id="btn-rep-refresh" type="button" class="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-extrabold text-xs">↻ Yenile</button>
        </div>

        ${visibleRooms.length === 0 ? `
          <div class="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-center text-xs font-bold text-slate-500">Bu filtrede henüz kayıt bulunmuyor.</div>
        ` : `
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-60 overflow-y-auto pr-1">
          ${visibleRooms.map((r) => {
            const isSel = selectedRoom && r.roomCode === selectedRoom.roomCode;
            const pCount = (r.players || []).length;
            const badgeCls = r.isSolo
              ? (isSel ? "bg-emerald-600 text-white" : "bg-emerald-100 text-emerald-900")
              : (isSel ? "bg-indigo-600 text-white" : "bg-white text-slate-700 border border-slate-200");
            const badgeTxt = r.isSolo ? "🎮 Bireysel" : `#${r.roomCode}`;
            const statusText = r.isSolo
              ? `${pCount} katılımcı`
              : (r.active ? "🟢 Açık" : (r.phase === "podium" ? "🏆 Bitti" : "✓ Kapalı"));
            const borderCls = isSel
              ? (r.isSolo ? "border-emerald-600 bg-emerald-50/70 shadow-xs" : "border-indigo-600 bg-indigo-50/70 shadow-xs")
              : "border-slate-200 bg-slate-50/60 hover:bg-slate-100";
            return `
              <button type="button" data-select-room="${escapeHtml(r.roomCode)}" class="text-left p-3.5 rounded-2xl border-2 transition ${borderCls}">
                <div class="flex items-center justify-between gap-1 text-[11px] font-black">
                  <span class="px-2 py-0.5 rounded-lg ${badgeCls}">${escapeHtml(badgeTxt)}</span>
                  <span class="text-slate-500">${escapeHtml(statusText)}</span>
                </div>
                <div class="font-black text-sm text-slate-900 mt-1.5 truncate">${escapeHtml(r.title || "Yarışma")}</div>
                <div class="flex items-center justify-between text-[11px] font-bold text-slate-500 mt-1">
                  <span>👥 ${pCount} Öğrenci • 📋 ${(r.questions || []).length || r.totalQuestions || 0} Soru</span>
                  <span>${escapeHtml(formatDateTr(r.sortMs || r.createdAt).split(" ").slice(0, 3).join(" "))}</span>
                </div>
              </button>`;
          }).join("")}
        </div>`}
      </section>

      ${selectedRoom && stats ? `
      <!-- SEÇİLİ OTURUM BAŞLIK & AKSİYONLAR -->
      <section class="bg-white rounded-3xl p-5 sm:p-6 border-2 ${isSoloSelected ? "border-emerald-200" : "border-indigo-200"} shadow-sm space-y-5">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <span class="px-2.5 py-1 rounded-full ${isSoloSelected ? "bg-emerald-100 text-emerald-900" : "bg-indigo-100 text-indigo-800"} text-xs font-black">
                ${isSoloSelected ? "🎮 BİREYSEL TEKRAR SONUÇLARI" : `🚀 CANLI ODA #${escapeHtml(selectedRoom.roomCode)}`}
              </span>
              <span class="text-xs font-bold text-slate-500">📅 ${isSoloSelected ? "Son Aktivite: " : ""}${escapeHtml(formatDateTr(selectedRoom.sortMs || selectedRoom.createdAt))}</span>
            </div>
            <h3 class="text-xl sm:text-2xl font-black text-slate-900 mt-1">${escapeHtml(selectedRoom.title || "Yarışma")}</h3>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            ${stats.classes.length > 1 ? `
              <select id="rep-class-filter" class="px-3 py-2 rounded-xl border-2 border-slate-200 bg-white text-xs font-extrabold text-slate-800">
                <option value="ALL" ${reportClassFilter === "ALL" ? "selected" : ""}>Tüm Sınıflar (${stats.allPlayersCount})</option>
                ${stats.classes.map((c) => `<option value="${escapeHtml(c)}" ${reportClassFilter === c ? "selected" : ""}>${escapeHtml(c)}</option>`).join("")}
              </select>` : ""}
            <button id="btn-rep-copy" type="button" class="px-3.5 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 font-black text-xs">📋 Özeti Kopyala</button>
            <button id="btn-rep-csv" type="button" class="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow">📥 Excel (CSV)</button>
            <button id="btn-rep-print" type="button" class="px-3.5 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-black text-xs shadow">🖨️ Yazdır / PDF</button>
            <button id="btn-rep-delete" type="button" class="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-black text-xs border border-rose-200">${isSoloSelected ? "🗑 Temizle" : "🗑 Sil"}</button>
          </div>
        </div>

        <!-- ÖZET KARTLARI -->
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
          <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
            <div class="text-2xl font-black text-slate-900">${stats.playerStats.length}</div>
            <div class="text-[11px] font-extrabold text-slate-500">${isSoloSelected ? "Çözen Öğrenci" : "Katılan Öğrenci"}</div>
          </div>
          <div class="p-3.5 rounded-2xl bg-teal-50 border border-teal-200">
            <div class="text-2xl font-black text-teal-800">%${stats.avgPct}</div>
            <div class="text-[11px] font-extrabold text-teal-700">Ortalama Başarı</div>
          </div>
          <div class="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200">
            <div class="text-2xl font-black text-indigo-800">${stats.avgScore}</div>
            <div class="text-[11px] font-extrabold text-indigo-700">Ortalama Puan</div>
          </div>
          <div class="p-3.5 rounded-2xl bg-amber-50 border border-amber-200">
            <div class="text-2xl font-black text-amber-800">${stats.topScore}</div>
            <div class="text-[11px] font-extrabold text-amber-700">En Yüksek Puan</div>
          </div>
        </div>

        <!-- PODYUM -->
        ${top3.length ? `
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          ${top3.map((p, idx) => {
            const medal = idx === 0 ? "🥇 1. ŞAMPİYON" : idx === 1 ? "🥈 2. İKİNCİ" : "🥉 3. ÜÇÜNCÜ";
            const cls = idx === 0
              ? "bg-gradient-to-br from-amber-50 to-yellow-100 border-amber-300"
              : idx === 1
                ? "bg-gradient-to-br from-slate-50 to-slate-100 border-slate-300"
                : "bg-gradient-to-br from-orange-50 to-amber-50 border-orange-200";
            return `
              <div class="p-4 rounded-2xl border-2 ${cls} flex items-center gap-3">
                <div class="text-3xl shrink-0">${escapeHtml(p.avatar || "🌟")}</div>
                <div class="min-w-0 flex-1">
                  <div class="text-[11px] font-black text-slate-600">${medal}</div>
                  <div class="font-black text-slate-900 truncate">${escapeHtml(p.name)}</div>
                  <div class="text-xs font-bold text-slate-600">${escapeHtml(p.classId || "")} • ${p.correct}D / ${p.wrong}Y / ${p.blank}B</div>
                  <div class="text-sm font-black text-teal-800 mt-0.5">${p.score} Puan (%${p.pct})</div>
                </div>
              </div>`;
          }).join("")}
        </div>` : `<div class="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-center text-sm font-bold text-slate-500">${isSoloSelected ? "Bu yarışmayı henüz bireysel çözen öğrenci yok. Öğrenciler çözdükçe sonuçları anında buraya düşecektir." : "Bu oturuma henüz katılan öğrenci kaydı yok."}</div>`}

        <!-- ÖĞRENCİ SIRALAMA TABLOSU -->
        ${stats.playerStats.length ? `
        <div class="space-y-2.5">
          <div class="flex items-center justify-between">
            <h4 class="font-black text-slate-900 text-base">🏅 Öğrenci Bazlı Sonuç Tablosu</h4>
            <span class="text-[11px] font-bold text-slate-500">Detay için öğrenciye tıklayın</span>
          </div>
          <div class="overflow-x-auto rounded-2xl border border-slate-200">
            <table class="w-full text-xs sm:text-sm border-collapse">
              <thead>
                <tr class="bg-slate-800 text-white text-left">
                  <th class="p-2.5 text-center w-12">Sıra</th>
                  <th class="p-2.5">Öğrenci</th>
                  <th class="p-2.5">Sınıf</th>
                  <th class="p-2.5 text-center">Doğru</th>
                  <th class="p-2.5 text-center">Yanlış</th>
                  <th class="p-2.5 text-center">Boş</th>
                  <th class="p-2.5 text-center">Başarı</th>
                  ${isSoloSelected ? `<th class="p-2.5 text-center">Durum / Deneme</th>` : ""}
                  <th class="p-2.5 text-right">Puan</th>
                  <th class="p-2.5 text-center">Detay</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-200 bg-white font-bold">
                ${stats.playerStats.map((p, idx) => {
                  const medal = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `#${idx + 1}`;
                  const pctCls = p.pct >= 80 ? "bg-emerald-100 text-emerald-800" : p.pct >= 50 ? "bg-amber-100 text-amber-900" : "bg-rose-100 text-rose-800";
                  const statusCell = isSoloSelected
                    ? `<td class="p-2.5 text-center whitespace-nowrap">
                        ${p.completed
                          ? `<span class="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-800 text-[11px] font-black">✓ ${Math.max(1, p.attemptCount)} kez</span>`
                          : `<span class="px-2 py-0.5 rounded-lg bg-amber-50 text-amber-900 text-[11px] font-black">⏳ Yarım</span>`}
                        ${p.lastPlayedAt ? `<div class="text-[10px] text-slate-400 font-bold mt-0.5">${escapeHtml(formatDateTr(p.lastPlayedAt))}</div>` : ""}
                      </td>`
                    : "";
                  return `
                    <tr class="hover:bg-slate-50 transition">
                      <td class="p-2.5 text-center font-black">${medal}</td>
                      <td class="p-2.5 font-black text-slate-900 whitespace-nowrap">${escapeHtml(p.avatar || "🌟")} ${escapeHtml(p.name)}</td>
                      <td class="p-2.5 text-slate-600 whitespace-nowrap">${escapeHtml(p.classId || "-")}</td>
                      <td class="p-2.5 text-center text-emerald-700 font-black">${p.correct}</td>
                      <td class="p-2.5 text-center text-rose-700 font-black">${p.wrong}</td>
                      <td class="p-2.5 text-center text-amber-700 font-black">${p.blank}</td>
                      <td class="p-2.5 text-center"><span class="px-2 py-0.5 rounded-lg text-xs font-black ${pctCls}">%${p.pct}</span></td>
                      ${statusCell}
                      <td class="p-2.5 text-right font-black text-teal-800">
                        ${p.score}
                        ${isSoloSelected && p.bestScore > p.score ? `<div class="text-[10px] text-amber-700 font-bold">En iyi: ${p.bestScore}</div>` : ""}
                      </td>
                      <td class="p-2.5 text-center">
                        <button type="button" data-rep-player="${escapeHtml(p.uid)}" class="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-black text-xs">İncele</button>
                      </td>
                    </tr>`;
                }).join("")}
              </tbody>
            </table>
          </div>
        </div>` : ""}

        <!-- SORU BAZLI ANALİZ -->
        ${stats.questionStats.length && stats.playerStats.length ? `
        <div class="space-y-2.5 pt-2">
          <div class="flex items-center justify-between">
            <h4 class="font-black text-slate-900 text-base">🔎 Soru Bazlı Başarı Analizi</h4>
            <span class="text-[11px] font-bold text-slate-500">Hangi sorularda zorlanıldı?</span>
          </div>
          <div class="space-y-2.5">
            ${stats.questionStats.map((qs) => {
              const barCls = qs.pct >= 75 ? "bg-emerald-500" : qs.pct >= 45 ? "bg-amber-500" : "bg-rose-500";
              const badgeCls = qs.pct >= 75 ? "bg-emerald-100 text-emerald-800" : qs.pct >= 45 ? "bg-amber-100 text-amber-900" : "bg-rose-100 text-rose-800";
              return `
                <div class="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <span class="font-black text-sm text-slate-900">Soru ${qs.number}: <span class="font-bold text-slate-700">${escapeHtml(qs.stem)}</span></span>
                    <span class="px-2.5 py-1 rounded-full text-xs font-black shrink-0 ${badgeCls}">%${qs.pct} Doğru (${qs.correctCnt}/${stats.playerStats.length})</span>
                  </div>
                  <div class="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                    <div class="h-full ${barCls}" style="width:${Math.max(2, qs.pct)}%"></div>
                  </div>
                  <div class="flex flex-wrap gap-1.5 text-xs font-bold pt-0.5">
                    ${["A", "B", "C", "D"].map((l) => {
                      const isCor = qs.correctOption === l;
                      return `<span class="px-2.5 py-1 rounded-lg border ${isCor ? "bg-emerald-100 border-emerald-400 text-emerald-900 font-black" : "bg-white border-slate-200 text-slate-600"}">${l}: ${qs.dist[l]} kişi ${isCor ? "✓" : ""}</span>`;
                    }).join("")}
                    <span class="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">Boş: ${qs.blankCnt} kişi</span>
                  </div>
                </div>`;
            }).join("")}
          </div>
        </div>` : ""}
      </section>` : ""}
    </div>
  `;

  // Event listeners
  container.querySelectorAll("[data-rep-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      reportModeFilter = btn.dataset.repMode;
      reportClassFilter = "ALL";
      const nextList = liveRoomReports.filter((r) => reportModeFilter === "all" ? true : (reportModeFilter === "solo" ? r.isSolo : !r.isSolo));
      selectedReportRoomCode = nextList[0]?.roomCode || null;
      renderReportsTab(container, root);
    });
  });

  container.querySelector("#btn-rep-refresh")?.addEventListener("click", async () => {
    setLoading(true, "Raporlar yenileniyor...");
    try { await fetchLiveRoomReports(); } finally { setLoading(false); }
    renderCurrentView(root);
  });

  container.querySelectorAll("[data-select-room]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedReportRoomCode = btn.dataset.selectRoom;
      reportClassFilter = "ALL";
      renderReportsTab(container, root);
    });
  });

  container.querySelector("#rep-class-filter")?.addEventListener("change", (e) => {
    reportClassFilter = e.target.value;
    renderReportsTab(container, root);
  });

  container.querySelectorAll("[data-rep-player]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = stats?.playerStats.find((x) => x.uid === btn.dataset.repPlayer);
      if (!p || !selectedRoom) return;
      openPlayerReportModal(selectedRoom, p);
    });
  });

  container.querySelector("#btn-rep-copy")?.addEventListener("click", () => {
    if (!selectedRoom || !stats) return;
    const modeLabel = isSoloSelected ? "Bireysel Tekrar" : "Canlı Yarışma";
    const lines = [
      `🏆 ${selectedRoom.title || "Yarışma"} — ${modeLabel} Özeti`,
      `📅 ${formatDateTr(selectedRoom.sortMs || selectedRoom.createdAt)} | 👥 ${stats.playerStats.length} Öğrenci | 📊 Ortalama Başarı: %${stats.avgPct}`,
      ""
    ];
    stats.playerStats.slice(0, 15).forEach((p, idx) => {
      const m = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : `${idx + 1}.`;
      lines.push(`${m} ${p.name} (${p.classId || "-"}) — ${p.score} Puan (${p.correct}D / ${p.wrong}Y / ${p.blank}B • %${p.pct})`);
    });
    copyToClipboard(lines.join("\n"), "Yarışma sonuç özeti panoya kopyalandı!");
  });

  container.querySelector("#btn-rep-csv")?.addEventListener("click", () => {
    if (!selectedRoom || !stats) return;
    const headers = isSoloSelected
      ? ["Sıra", "Ad Soyad", "Sınıf", "Son Puan", "En Yüksek Puan", "Deneme Sayısı", "Durum", "Doğru", "Yanlış", "Boş", "Başarı (%)", "Son Oynama"]
      : ["Sıra", "Ad Soyad", "Sınıf", "Puan", "Doğru", "Yanlış", "Boş", "Başarı (%)"];
    const rows = stats.playerStats.map((p, i) => isSoloSelected
      ? [i + 1, p.name, p.classId || "-", p.score, p.bestScore, Math.max(1, p.attemptCount), p.completed ? "Tamamladı" : "Yarım", p.correct, p.wrong, p.blank, p.pct, p.lastPlayedAt ? formatDateTr(p.lastPlayedAt) : "-"]
      : [i + 1, p.name, p.classId || "-", p.score, p.correct, p.wrong, p.blank, p.pct]);
    downloadCsv(`${isSoloSelected ? "bireysel" : "canli"}-yarisma-${selectedRoom.roomCode}.csv`, headers, rows);
    showToast("CSV (Excel) raporu indirildi.");
  });

  container.querySelector("#btn-rep-print")?.addEventListener("click", () => {
    if (!selectedRoom || !stats) return;
    printLiveQuizReport(selectedRoom, stats);
  });

  container.querySelector("#btn-rep-delete")?.addEventListener("click", async () => {
    if (!selectedRoom) return;
    const msg = isSoloSelected
      ? "Bu yarışmanın bireysel oynama kayıtlarını temizlemek istiyor musunuz? (Yarışma soruları silinmez)"
      : `#${selectedRoom.roomCode} kodlu canlı oturumun rapor kaydını kalıcı olarak silmek istiyor musunuz?`;
    if (!confirm(msg)) return;
    setLoading(true, isSoloSelected ? "Bireysel kayıtlar temizleniyor..." : "Oturum kaydı siliniyor...");
    try {
      const pSnap = await getDocs(collection(db, "liveRooms", selectedRoom.roomCode, "players"));
      await Promise.all(pSnap.docs.map((d) => deleteDoc(d.ref)));
      if (!isSoloSelected) {
        await deleteDoc(doc(db, "liveRooms", selectedRoom.roomCode));
        selectedReportRoomCode = null;
      }
      await fetchLiveRoomReports();
      showToast(isSoloSelected ? "Bireysel sonuç kayıtları temizlendi." : "Oturum raporu silindi.");
      renderCurrentView(root);
    } catch (err) {
      showToast("Silme hatası: " + err.message, "err");
    } finally {
      setLoading(false);
    }
  });
}

function openPlayerReportModal(room, player) {
  const qs = Array.isArray(room.questions) ? room.questions : [];
  const ansMap = player.answers || {};
  const hist = Array.isArray(player.history) ? player.history : [];
  const html = `
    <div class="space-y-4">
      <div class="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-sm">
        <div>
          <div class="font-black text-slate-900 text-base">${escapeHtml(player.avatar || "🌟")} ${escapeHtml(player.name)}</div>
          <div class="text-xs font-bold text-slate-500">
            ${escapeHtml(player.classId || "-")} • ${escapeHtml(room.title || "")}
            ${room.isSolo ? ` • 🎮 Bireysel (${Math.max(1, player.attemptCount || 0)} deneme)` : ""}
          </div>
        </div>
        <div class="flex flex-wrap gap-2 text-xs font-black">
          <span class="px-2.5 py-1 rounded-xl bg-teal-100 text-teal-900">${player.score} Puan</span>
          ${room.isSolo && player.bestScore > player.score ? `<span class="px-2.5 py-1 rounded-xl bg-amber-100 text-amber-900">En iyi: ${player.bestScore}</span>` : ""}
          <span class="px-2.5 py-1 rounded-xl bg-emerald-100 text-emerald-800">${player.correct}D</span>
          <span class="px-2.5 py-1 rounded-xl bg-rose-100 text-rose-800">${player.wrong}Y</span>
          <span class="px-2.5 py-1 rounded-xl bg-amber-100 text-amber-900">${player.blank}B</span>
        </div>
      </div>

      ${hist.length > 1 ? `
      <div class="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-2">
        <div class="text-xs font-black text-indigo-900">📜 Bireysel Deneme Geçmişi (${hist.length} deneme)</div>
        <div class="space-y-1.5 text-xs">
          ${hist.map((h) => `
            <div class="px-3 py-2 rounded-xl bg-white border border-indigo-100 flex flex-wrap items-center justify-between gap-2 font-bold">
              <span>Deneme #${h.attemptNumber || "-"} • ${escapeHtml(formatDateTr(h.finishedAt))}</span>
              <span class="text-teal-800 font-black">${h.score} Puan (${h.correct}D / ${h.wrong}Y / ${h.blank}B • %${h.pct})</span>
            </div>`).join("")}
        </div>
      </div>` : ""}

      <div class="space-y-2.5">
        <div class="text-xs font-black text-slate-600 uppercase">${room.isSolo ? "Son Denemenin Soru Bazlı Cevapları" : "Soru Bazlı Cevaplar"}</div>
        ${qs.map((q, idx) => {
          const a = ansMap[String(idx)];
          const isBlank = !a || !a.option;
          const isCor = !isBlank && a.isCorrect;
          const wrapCls = isBlank ? "border-amber-200 bg-amber-50/50" : (isCor ? "border-emerald-200 bg-emerald-50/50" : "border-rose-200 bg-rose-50/50");
          const status = isBlank ? "○ Boş" : (isCor ? `✓ Doğru (+${a.earned || 0})` : "✕ Yanlış");
          return `
            <div class="p-3.5 rounded-2xl border-2 ${wrapCls} text-xs sm:text-sm space-y-1">
              <div class="flex items-center justify-between gap-2 font-black">
                <span>Soru ${idx + 1}</span>
                <span>${status}</span>
              </div>
              <div class="font-bold text-slate-900">${escapeHtml(q.stem)}</div>
              <div class="text-xs text-slate-700 font-semibold">
                Öğrencinin Cevabı: <strong>${isBlank ? "Boş" : `${escapeHtml(a.option)}) ${escapeHtml(q.options?.[a.option] || "")}`}</strong>
                • Doğru Cevap: <strong class="text-emerald-800">${escapeHtml(q.correctOption)}) ${escapeHtml(q.options?.[q.correctOption] || "")}</strong>
              </div>
              ${a?.bonusNote ? `<div class="text-[11px] font-black text-indigo-700">✨ ${escapeHtml(a.bonusNote)}</div>` : ""}
            </div>`;
        }).join("")}
      </div>
    </div>`;
  openModal(`📊 ${player.name} – ${room.isSolo ? "Bireysel Yarışma" : "Canlı Yarışma"} Detayı`, html);
}

function printLiveQuizReport(room, stats) {
  const isSolo = Boolean(room.isSolo);
  const html = `
    <div style="font-family:'Nunito',sans-serif; color:#0f172a;">
      <div style="border-bottom:3px solid #0f766e; padding-bottom:10px; margin-bottom:14px; display:flex; justify-content:space-between; align-items:flex-end;">
        <div>
          <div style="font-size:11px; font-weight:800; color:#0f766e; letter-spacing:1px;">${escapeHtml(PLATFORM_TITLE)}</div>
          <h1 style="margin:4px 0 0; font-size:20px; font-weight:900;">${isSolo ? "BİREYSEL YARIŞMA SONUÇ RAPORU" : "CANLI YARIŞMA SONUÇ RAPORU"}</h1>
          <div style="font-size:13px; font-weight:700; color:#334155; margin-top:2px;">${escapeHtml(room.title || "")} ${isSolo ? "(Bireysel Tekrar)" : `(Oda #${escapeHtml(room.roomCode)})`}</div>
        </div>
        <div style="text-align:right; font-size:11px; font-weight:700; color:#475569;">
          <div>Tarih: ${escapeHtml(formatDateTr(room.sortMs || room.createdAt))}</div>
          <div>Sınıf Filtresi: ${escapeHtml(reportClassFilter === "ALL" ? "Tümü" : reportClassFilter)}</div>
        </div>
      </div>

      <div style="display:grid; grid-template-columns:repeat(4,1fr); gap:8px; margin-bottom:14px; text-align:center;">
        <div style="border:1px solid #cbd5e1; border-radius:10px; padding:8px;"><div style="font-size:18px; font-weight:900;">${stats.playerStats.length}</div><div style="font-size:10px; font-weight:700; color:#64748b;">Katılımcı</div></div>
        <div style="border:1px solid #cbd5e1; border-radius:10px; padding:8px;"><div style="font-size:18px; font-weight:900; color:#0f766e;">%${stats.avgPct}</div><div style="font-size:10px; font-weight:700; color:#64748b;">Ort. Başarı</div></div>
        <div style="border:1px solid #cbd5e1; border-radius:10px; padding:8px;"><div style="font-size:18px; font-weight:900; color:#3730a3;">${stats.avgScore}</div><div style="font-size:10px; font-weight:700; color:#64748b;">Ort. Puan</div></div>
        <div style="border:1px solid #cbd5e1; border-radius:10px; padding:8px;"><div style="font-size:18px; font-weight:900; color:#b45309;">${stats.topScore}</div><div style="font-size:10px; font-weight:700; color:#64748b;">En Yüksek Puan</div></div>
      </div>

      <h2 style="font-size:14px; font-weight:900; margin:12px 0 6px;">Öğrenci Sıralama Tablosu</h2>
      <table style="width:100%; border-collapse:collapse; font-size:11px; margin-bottom:16px;">
        <thead>
          <tr style="background:#0f766e; color:#fff;">
            <th style="padding:6px; border:1px solid #0f766e;">Sıra</th>
            <th style="padding:6px; border:1px solid #0f766e; text-align:left;">Ad Soyad</th>
            <th style="padding:6px; border:1px solid #0f766e;">Sınıf</th>
            <th style="padding:6px; border:1px solid #0f766e;">Doğru</th>
            <th style="padding:6px; border:1px solid #0f766e;">Yanlış</th>
            <th style="padding:6px; border:1px solid #0f766e;">Boş</th>
            <th style="padding:6px; border:1px solid #0f766e;">Başarı</th>
            ${isSolo ? `<th style="padding:6px; border:1px solid #0f766e;">Deneme</th>` : ""}
            <th style="padding:6px; border:1px solid #0f766e; text-align:right;">Puan</th>
          </tr>
        </thead>
        <tbody>
          ${stats.playerStats.map((p, i) => `
            <tr style="background:${i % 2 === 0 ? "#ffffff" : "#f8fafc"};">
              <td style="padding:5px 6px; border:1px solid #cbd5e1; text-align:center; font-weight:800;">${i + 1}</td>
              <td style="padding:5px 6px; border:1px solid #cbd5e1; font-weight:800;">${escapeHtml(p.name)}</td>
              <td style="padding:5px 6px; border:1px solid #cbd5e1; text-align:center;">${escapeHtml(p.classId || "-")}</td>
              <td style="padding:5px 6px; border:1px solid #cbd5e1; text-align:center; color:#047857; font-weight:800;">${p.correct}</td>
              <td style="padding:5px 6px; border:1px solid #cbd5e1; text-align:center; color:#be123c; font-weight:800;">${p.wrong}</td>
              <td style="padding:5px 6px; border:1px solid #cbd5e1; text-align:center; color:#b45309; font-weight:800;">${p.blank}</td>
              <td style="padding:5px 6px; border:1px solid #cbd5e1; text-align:center; font-weight:800;">%${p.pct}</td>
              ${isSolo ? `<td style="padding:5px 6px; border:1px solid #cbd5e1; text-align:center;">${p.completed ? `${Math.max(1, p.attemptCount)} kez` : "Yarım"}</td>` : ""}
              <td style="padding:5px 6px; border:1px solid #cbd5e1; text-align:right; font-weight:900; color:#0f766e;">${p.score}</td>
            </tr>`).join("")}
        </tbody>
      </table>

      <h2 style="font-size:14px; font-weight:900; margin:12px 0 6px;">Soru Bazlı Analiz</h2>
      <table style="width:100%; border-collapse:collapse; font-size:11px;">
        <thead>
          <tr style="background:#334155; color:#fff;">
            <th style="padding:6px; border:1px solid #334155; width:36px;">No</th>
            <th style="padding:6px; border:1px solid #334155; text-align:left;">Soru</th>
            <th style="padding:6px; border:1px solid #334155; width:50px;">Doğru</th>
            <th style="padding:6px; border:1px solid #334155; width:130px;">Dağılım (A/B/C/D/Boş)</th>
            <th style="padding:6px; border:1px solid #334155; width:65px;">Başarı</th>
          </tr>
        </thead>
        <tbody>
          ${stats.questionStats.map((qs, i) => `
            <tr style="background:${i % 2 === 0 ? "#ffffff" : "#f8fafc"};">
              <td style="padding:5px 6px; border:1px solid #cbd5e1; text-align:center; font-weight:800;">${qs.number}</td>
              <td style="padding:5px 6px; border:1px solid #cbd5e1;">${escapeHtml(qs.stem)}</td>
              <td style="padding:5px 6px; border:1px solid #cbd5e1; text-align:center; font-weight:900; color:#047857;">${escapeHtml(qs.correctOption)}</td>
              <td style="padding:5px 6px; border:1px solid #cbd5e1; text-align:center;">${qs.dist.A} / ${qs.dist.B} / ${qs.dist.C} / ${qs.dist.D} / ${qs.blankCnt}</td>
              <td style="padding:5px 6px; border:1px solid #cbd5e1; text-align:center; font-weight:900;">%${qs.pct}</td>
            </tr>`).join("")}
        </tbody>
      </table>
    </div>`;
  triggerPrintHtml(html);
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
            <input id="lq-time" type="number" min="45" max="180" value="${Math.max(45, Number(editing?.timePerQuestion || 45))}"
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
    const timePerQuestion = Math.max(45, Math.min(180, Number(container.querySelector("#lq-time").value || 45)));
    const liveOnly = container.querySelector("#lq-live-only").checked;
    const assignedClasses = [...container.querySelectorAll(".lq-cls-chk:checked")].map((c) => c.value);

    if (!title) { showToast("Yarışma başlığı girin.", "warn"); return; }
    if (!draftQuestions.length) { showToast("En az 1 soru eklemelisiniz.", "warn"); return; }

    const qId = editingQuizId || `lq_${Date.now()}`;
    setLoading(true, "Yarışma kaydediliyor...");
    try {
      const quizDoc = {
        title,
        timePerQuestion,
        liveOnly,
        assignedClasses,
        questions: draftQuestions,
        createdAt: editing?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp()
      };
      await setDoc(doc(db, "liveQuizzes", qId), quizDoc);
      if (!liveOnly) {
        await ensureSoloBucketForQuiz({ id: qId, ...quizDoc });
      }
      editingQuizId = null;
      draftQuestions = [];
      activeTab = "list";
      await fetchLiveQuizzes();
      await fetchLiveRoomReports();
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

  const ROOM_LETTERS = "ABCDEFGHJKLMNPRSTUVYZ";
  let roomCode = "";
  for (let attempt = 0; attempt < 15; attempt++) {
    let candidate = "";
    for (let i = 0; i < 5; i++) {
      candidate += ROOM_LETTERS[Math.floor(Math.random() * ROOM_LETTERS.length)];
    }
    try {
      const existsSnap = await getDoc(doc(db, "liveRooms", candidate));
      if (!existsSnap.exists()) { roomCode = candidate; break; }
    } catch {
      roomCode = candidate;
      break;
    }
  }
  if (!roomCode) {
    roomCode = Array.from({ length: 5 }, () => ROOM_LETTERS[Math.floor(Math.random() * ROOM_LETTERS.length)]).join("");
  }
  setLoading(true, "Canlı yarışma odası açılıyor...");
  try {
    await setDoc(doc(db, "liveRooms", roomCode), {
      roomCode,
      quizId: quiz.id,
      title: quiz.title,
      timePerQuestion: Math.max(45, Number(quiz.timePerQuestion || 45)),
      totalQuestions: quiz.questions.length,
      questions: quiz.questions,
      phase: "lobby", // lobby | question | reveal | leaderboard | podium
      currentQuestionIndex: -1,
      questionStartedAt: 0,
      createdAt: serverTimestamp(),
      hostHeartbeatAt: Date.now(),
      active: true,
      lateJoinAllowed: true,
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

function startHostHeartbeat(roomCode) {
  if (hostHeartbeatInterval) { clearInterval(hostHeartbeatInterval); hostHeartbeatInterval = null; }
  const beat = () => {
    if (!hostRoomCode || hostRoomCode !== roomCode) return;
    if (hostRoomData && (hostRoomData.active === false || hostRoomData.phase === "podium")) return;
    updateDoc(doc(db, "liveRooms", roomCode), { hostHeartbeatAt: Date.now() }).catch(() => {});
  };
  beat();
  hostHeartbeatInterval = setInterval(beat, 12000);
}

function attachHostListeners(roomCode, root, preserveAudio = false) {
  stopHostListeners(preserveAudio);
  startHostHeartbeat(roomCode);
  unsubRoom = onSnapshot(doc(db, "liveRooms", roomCode), (snap) => {
    if (!snap.exists()) return;
    hostRoomData = snap.data();
    const sig = `${hostRoomData.phase}|${hostRoomData.currentQuestionIndex}|${hostRoomData.questionStartedAt}|${hostRoomData.active}|${hostRoomData.totalQuestions}`;
    if (sig === lastHostRoomSig) return;
    lastHostRoomSig = sig;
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

  const limit = Math.max(45, Number(hostRoomData.timePerQuestion || 45));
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
  const qLimit = Math.max(45, Number(d.timePerQuestion || 45));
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
              <p class="text-xs text-slate-500 font-semibold">Öğrenciler kendi ekranlarından <strong>🏆 Canlı Yarışma</strong> butonuna basıp 5 harfli <strong>${escapeHtml(d.roomCode)}</strong> kodunu girerek katılabilir.</p>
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
              </button>` : `
              <button id="btn-host-open-report" type="button" class="px-5 py-3 rounded-2xl bg-indigo-700 hover:bg-indigo-800 text-white font-black text-sm shadow">📊 Detaylı Raporu Aç & PDF →</button>`}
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
    if (!confirm("Canlı odayı kapatmak istiyor musunuz? (Bağlı tüm öğrencilere yarışmanın bittiği bildirilecek.)")) return;
    const finishedCode = hostRoomCode;
    try { await updateDoc(doc(db, "liveRooms", hostRoomCode), { active: false, closedReason: "host_closed", closedAt: Date.now() }); } catch {}
    stopHostListeners();
    hostRoomCode = null; hostRoomData = null; hostPlayers = [];
    selectedReportRoomCode = finishedCode;
    reportModeFilter = "live";
    reportClassFilter = "ALL";
    await fetchLiveRoomReports();
    activeTab = "reports";
    renderCurrentView(root);
  });
  root.querySelector("#btn-host-open-report")?.addEventListener("click", async () => {
    const finishedCode = hostRoomCode;
    try { await updateDoc(doc(db, "liveRooms", hostRoomCode), { active: false, closedReason: "completed", closedAt: Date.now() }); } catch {}
    stopHostListeners();
    hostRoomCode = null; hostRoomData = null; hostPlayers = [];
    selectedReportRoomCode = finishedCode;
    reportModeFilter = "live";
    reportClassFilter = "ALL";
    await fetchLiveRoomReports();
    activeTab = "reports";
    renderCurrentView(root);
  });
  root.querySelector("#btn-host-start")?.addEventListener("click", pushNextQuestion);
  root.querySelector("#btn-host-reveal")?.addEventListener("click", revealCurrentQuestion);
  root.querySelector("#btn-host-leaderboard")?.addEventListener("click", showLeaderboardPhase);
  root.querySelector("#btn-host-next-from-reveal")?.addEventListener("click", pushNextQuestion);
  root.querySelector("#btn-host-next")?.addEventListener("click", pushNextQuestion);
}
