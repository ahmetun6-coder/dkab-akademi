// ============================================================================
// DKAB AKADEMİ – ORTAK YAPILANDIRMA DOSYASI
// ============================================================================
// 1) Firebase Console > Proje Ayarları > Web Uygulaması bilgilerini aşağıya girin.
// 2) İleride yeni şube (örn. "5/E") veya farklı sınıf düzeyi eklemek isterseniz
//    yalnızca DKAB_CLASSES listesine eklemeniz yeterlidir; hiçbir HTML bozulmaz.
// ============================================================================

window.DKAB_FIREBASE_CONFIG = {
  apiKey: "AIzaSyByKIJM49zNYnuwowGrJAqeFCMVu_cpgXQ",
  authDomain: "dkab-akademi-6e866.firebaseapp.com",
  projectId: "dkab-akademi-6e866",
  storageBucket: "dkab-akademi-6e866.firebasestorage.app",
  messagingSenderId: "64365779216",
  appId: "1:64365779216:web:1169c0b3c6cb5cd378ad95"
};

// Sınıflar (Hem öğrenci giriş ekranında hem öğretmen panelinde otomatik görünür)
window.DKAB_CLASSES = ["4/A", "4/B", "4/C", "4/D", "4/A (1)", "4/B (1)", "5/A", "5/B", "5/C"];

// Dersler (Gelecekte farklı dersler eklenmek istenirse hazır yapı)
window.DKAB_COURSES = ["DKAB"];

// Kurum / Platform Başlığı (Belge ve Raporlarda görünür)
window.DKAB_PLATFORM_TITLE = "DKAB Akademi – Etkileşimli Ölçme ve Değerlendirme";

// Telegram Anlık Öğretmen Bildirimi (Öğrenci testi bitirdiğinde telefonunuza bildirim gelir)
// @BotFather'dan aldığınız botToken ve @userinfobot'tan aldığınız chatId değerlerini aşağıya yazın.
window.DKAB_TELEGRAM_CONFIG = {
  enabled: true,
  botToken: "8791969116:AAG19E2bYRdIWdLYKicDaV_ObwijA-2mhGg",
  chatId: "963770271"
};
