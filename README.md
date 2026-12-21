# ♞ ChessAnaliz

Chess.com oyunlarını doğrudan tarayıcıda **Stockfish 19 (WASM)** ile analiz eden, sade ve tahta odaklı satranç analiz uygulaması. Sunucu kurulumu veya API anahtarı gerektirmez.

[![Canlı Demo](https://img.shields.io/badge/Canl%C4%B1%20Demo-GitHub%20Pages-3f6f58?style=for-the-badge)](https://brkstyl0.github.io/ChessAnaliz/)

👉 **Doğrudan tarayıcıda aç:** https://brkstyl0.github.io/ChessAnaliz/

---

## Oyun inceleme ve çalışma

**Kitap hamlesi** bilinen bir açılış konumuna ulaşan hamledir. Konumlar [Lichess açılış verilerinden](https://github.com/lichess-org/chess-openings) (CC0, `data/openings/a.tsv` ile `e.tsv` arası) derlenir. Yalnızca standart başlangıç kullanılır. Bariz hatalar ve kaçırılan fırsatlar kitap etiketinden önce gelir.

**Kaçırılan fırsat** motorun kazanma tahmininde en az 10 puanlık kayıpla birlikte kaçan matı, rakibin verdiği şansı veya kısa bir devamda kaçan materyal kazancını işaretler. Bu uygulamanın kendi sezgisel ölçütleridir. Hamleler tek sınıfta sayılır, doğruluk hesabı bağımsızdır.

Ana sayfadan Chess.com, Lichess, PGN veya FEN seç. **Örnek oyun incele** ile hesapsız başlayabilirsin. PGN girişinde tek oyun ve kendi rengini seç. FEN girişinde hamle sırası otomatik belirlenir. Lichess son 30 oyun içinden desteklenen bitmiş oyunları listeler.

- Oyun doğrudan **Hamleler** sekmesinde açılır. Açıklamayı görmek için bir hamle seç. Analiz tamamlandığında kendi hatalarında **Tekrar dene** ile hamleden önceki konuma dönebilirsin.
- **Çalışmalarım** bölümünde geçmiş, gelişim, notlar, favoriler ve repertuvar bulunur. İlk 30 yarım hamlede bir açılış dizisini kaydedebilirsin. Konumu PNG olarak indirmek veya FEN kopyalamak için tahtanın yanındaki paylaşım bölümünü aç.
- Bulmaca alternatifleri motorun kazanma tahmininde iki puana kadar farkla kabul edilir. Tek hamlede mat varsa mat aranır. Yardımsız ilk denemede başarı tekrar aralığını 1, 3, 7, 14 ve 30 güne çıkarır. Yardımla çözülen veya çözümü açılan konumlar 10 dakika sonra tekrar sıraya girer.
- Gelişim raporu oyuncu başına son 30 analizi kullanır. Örnek oyunlar ayrı tutulur. PGN dosyalarında seçtiğin taraf yerel çalışma grubuna girer. Motor puanları ve taktik etiketleri tahminidir.
- Oyunlar, notlar ve çalışmalar bu tarayıcıda saklanır. Site verileri silinirse kayıtlar kaybolur. Kayıtlı oyun bağlantıları başka bir cihazda kendiliğinden açılmaz.
- Üretim sürümünde HTTPS veya localhost üzerinden ilk yüklemeden sonra ayarlarda **Çevrimdışı kullanıma hazır** yazısını bekle. Yerel oyunlar ve motor çevrimdışı çalışır. Yeni çevrimiçi oyunlar için internet gerekir.

`npm test` ile testleri, `npm run build` ve ardından `npm run preview` ile çevrimdışı destekli üretim sürümünü çalıştırabilirsin.

## Önceki sürümden ekran görüntüleri

### Analiz Ekranı ve Türkçe Hamle Açıklamaları
![Analiz ekranı](docs/analysis.png)

### Detaylı Maç İstatistikleri
![İstatistikler](docs/stats.png)

<details>
<summary>Diğer ekran görüntüleri (Ana Sayfa ve Oyun Listesi)</summary>

![Ana sayfa](docs/home.png)
![Oyun listesi](docs/games.png)

</details>

---

## Özellikler

- **Chess.com Entegrasyonu:** Kullanıcı adıyla aylık arşivleri ve oyunları doğrudan çeker (Chess960 ve `%clk` süre verisi dahil), geçmiş ayları IndexedDB'de önbellekler.
- **Paralel Stockfish 19 Motoru:** Birden fazla Web Worker ile paralel oyun taraması, küresel FEN önbelleği ve tahtada kendi varyantını denerken anlık canlı analiz.
- **Açıklayıcı Hamleler ve Zincirler:** Kitap hamleleri ve kaçırılan fırsatlar dahil tüm hamle sınıfları, otomatik taktik motif tespiti (çatal, açmaz, asılı taş, rok, merkez, zaman baskısı) ve oynatılabilir devam/çürütme zincirleri.
- **Detaylı İstatistikler:** Doğruluk puanları, 11 sınıflı hamle dağılımı, faz bazlı doğruluk (açılış / orta oyun / oyun sonu), süre kullanımı ve kritik dönüm noktaları.
- **Sade ve Ferah Arayüz:** Ekranın çoğunluğunu kaplayan düşük kontrastlı tahta, atlar için gerçek **L biçimli oklar**, gerçek ahşap satranç ses efektleri ve açık/koyu tema desteği.

## Klavye Kısayolları

| Tuş | İşlev |
|---|---|
| `←` / `→` | Önceki / sonraki hamle |
| `Shift + ←` / `Shift + →` | Önceki / sonraki hata |
| `Home` / `End` | Oyunun başına / sonuna git |
| `F` | Tahtayı çevir |
| `Space` | Zincir önizlemesini oynat / duraklat |
| `Esc` | Zincir önizlemesini kapat |

## Yerelde Çalıştırma

```bash
npm install
npm run dev
```

Üretim derlemesi için:

```bash
npm run build
```

Oluşan `dist/` klasörü herhangi bir statik barındırıcıda (GitHub Pages, Netlify, Cloudflare Pages) doğrudan çalışır.

## Teknolojiler ve Lisans

- **Arayüz:** React, TypeScript, Vite, [Chessground](https://github.com/lichess-org/chessground)
- **Kurallar & Motor:** [Chessops](https://github.com/niklasf/chessops), [Stockfish.js 19 (WASM)](https://github.com/nmrugg/stockfish.js)
- **Sesler:** Lichess standart ahşap ses seti
- **Lisans:** GPL-3.0
