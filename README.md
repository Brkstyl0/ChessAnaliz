<div align="center">

# ♞ ChessAnaliz

**Chess.com, Lichess, PGN ve FEN oyunlarını doğrudan tarayıcıda Stockfish 19 (WASM) ile analiz eden, sade ve tahta odaklı satranç analiz uygulaması.**

*Sunucu kurulumu yok · API anahtarı yok · Verileriniz tarayıcınızda kalır*

[![Canlı Demo](https://img.shields.io/badge/Canl%C4%B1%20Demo-GitHub%20Pages-3f6f58?style=for-the-badge)](https://brkstyl0.github.io/ChessAnaliz/)
[![Motor](https://img.shields.io/badge/Stockfish%2019-WASM-2b2d42?style=for-the-badge)](https://github.com/nmrugg/stockfish.js)
[![Lisans](https://img.shields.io/badge/Lisans-GPL--3.0-4a5568?style=for-the-badge)](https://www.gnu.org/licenses/gpl-3.0.html)

[🚀 Tarayıcıda Aç](https://brkstyl0.github.io/ChessAnaliz/) · [✨ Özellikler](#-özellikler) · [⌨️ Kısayollar](#️-klavye-kısayolları) · [🛠️ Kurulum](#️-yerelde-çalıştırma)

</div>

---

![ChessAnaliz analiz ekranı](docs/analysis.png)

<details>
<summary>📸 Diğer ekran görüntüleri (önceki sürümden)</summary>

<br>

**Detaylı Maç İstatistikleri**
![İstatistikler](docs/stats.png)

**Ana Sayfa**
![Ana sayfa](docs/home.png)

**Oyun Listesi**
![Oyun listesi](docs/games.png)

</details>

---

## ✨ Özellikler

- **Çoklu Oyun Kaynağı:** Chess.com (aylık arşiv, Chess960 ve `%clk` süre verisi dahil), Lichess (son 30 bitmiş oyun), PGN veya FEN ile analiz yapın; isterseniz hesapsız olarak **Örnek oyun incele** ile hemen başlayın.
- **Paralel Stockfish 19 (WASM):** Çoklu Web Worker ile hızlı oyun taraması, küresel FEN önbelleği ve tahtada kendi varyantınızı denerken anlık canlı motor analizi.
- **Türkçe Hamle Açıklamaları & Zincirler:** 11 sınıflı hamle değerlendirmesi (kitap hamlesi ve kaçırılan fırsat dahil), otomatik taktik motif tespiti *(çatal, açmaz, asılı taş, rok, merkez, zaman baskısı)* ve oynatılabilir devam/çürütme zincirleri.
- **Hata Tekrarı & Çalışma Alanı:** Analiz sonrası kendi hatalarınızda **Tekrar dene** ile doğru hamleyi bulun. **Çalışmalarım** altında geçmiş, gelişim raporu, notlar, favoriler ve ilk 30 yarım hamlelik açılış repertuvarı yer alır.
- **Detaylı Maç İstatistikleri:** Doğruluk puanları, faz bazlı performans *(açılış / orta oyun / oyun sonu)*, süre kullanımı ve kritik dönüm noktaları.
- **Ferah Arayüz & Çevrimdışı Kullanım:** Düşük kontrastlı geniş tahta, atlar için **L biçimli oklar**, gerçek ahşap ses efektleri, açık/koyu tema, PNG/FEN paylaşımı ve çevrimdışı çalışma desteği.

---

## 🚀 Hızlı Başlangıç

1. [Canlı demoyu](https://brkstyl0.github.io/ChessAnaliz/) açın ve **Chess.com**, **Lichess**, **PGN**, **FEN** veya **Örnek oyun** seçeneklerinden birini seçin.
2. Oyun doğrudan **Hamleler** sekmesinde açılır; açıklamayı ve motor önerisini görmek için herhangi bir hamleye tıklayın.
3. Analiz bittiğinde kendi hatalarınızı **Tekrar dene** ile yeniden oynayın veya konumu paylaşım menüsünden **PNG / FEN** olarak dışa aktarın.

---

## ⌨️ Klavye Kısayolları

| Tuş | İşlev |
| :--- | :--- |
| `←` / `→` | Önceki / sonraki hamle |
| `Shift + ←` / `Shift + →` | Önceki / sonraki hata |
| `Home` / `End` | Oyunun başına / sonuna git |
| `F` | Tahtayı çevir |
| `Space` | Zincir önizlemesini oynat / duraklat |
| `Esc` | Zincir önizlemesini kapat |

---

<details>
<summary>ℹ️ Analiz ölçütleri, çalışma sistemi ve veri saklama detayları</summary>

- **Kitap Hamlesi:** [Lichess açılış verilerinden](https://github.com/lichess-org/chess-openings) (CC0, `data/openings/a.tsv`–`e.tsv`) derlenen standart açılış konumlarını işaretler. Bariz hatalar ve kaçırılan fırsatlar kitap etiketinden önceliklidir.
- **Kaçırılan Fırsat:** Motorun kazanma tahmininde en az 10 puanlık kayıpla birlikte kaçan matı, rakibin verdiği şansı veya kısa bir devamda kaçan materyal kazancını gösterir. Doğruluk hesabı hamle sınıflarından bağımsızdır.
- **Bulmaca & Aralıklı Tekrar:** Alternatif hamleler motorun kazanma tahmininde 2 puana kadar farkla kabul edilir (tek hamlede mat varsa mat aranır). Yardımsız ilk denemede başarı tekrar aralığını **1 → 3 → 7 → 14 → 30 gün** olarak uzatır; yardımla çözülen konumlar 10 dakika sonra tekrar sıraya girer.
- **Gelişim Raporu:** Oyuncu başına son 30 analizi baz alır (örnek oyunlar ayrı tutulur, PGN'lerde seçilen taraf yerel çalışma grubuna eklenir).
- **Yerel Depolama & Gizlilik:** Oyunlar, notlar, geçmiş ve arşiv önbelleği yalnızca mevcut tarayıcıda (IndexedDB / yerel depolama) saklanır. Site verileri temizlenirse kayıtlar silinir; kayıtlı bağlantılar başka cihazda otomatik açılmaz.
- **Çevrimdışı Mod:** Üretim sürümünde (HTTPS veya `localhost`) ilk yüklemeden sonra ayarlarda **Çevrimdışı kullanıma hazır** ibaresi göründüğünde yerel oyunlar ve motor internetsiz çalışır.

</details>

---

## 🛠️ Yerelde Çalıştırma

```bash
# Bağımlılıkları kur ve geliştirme sunucusunu başlat
npm install
npm run dev
```

Diğer komutlar:

```bash
npm test          # Testleri çalıştır
npm run build     # Üretim derlemesi oluştur (dist/)
npm run preview   # Çevrimdışı destekli üretim sürümünü önizle
```

> Derlenen `dist/` klasörü GitHub Pages, Netlify veya Cloudflare Pages gibi herhangi bir statik barındırıcıda ek ayar gerektirmeden çalışır.

---

## 🧰 Teknolojiler ve Lisans

- **Arayüz:** React, TypeScript, Vite, [Chessground](https://github.com/lichess-org/chessground)
- **Kurallar & Motor:** [Chessops](https://github.com/niklasf/chessops), [Stockfish.js 19 (WASM)](https://github.com/nmrugg/stockfish.js)
- **Açılış & Sesler:** [Lichess Openings (CC0)](https://github.com/lichess-org/chess-openings), Lichess standart ahşap ses seti
- **Lisans:** GPL-3.0
