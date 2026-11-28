# ♞ ChessAnaliz

Chess.com oyunlarını doğrudan tarayıcıda **Stockfish 19 (WASM)** ile analiz eden, sade ve tahta odaklı satranç analiz uygulaması. Sunucu kurulumu veya API anahtarı gerektirmez.

[![Canlı Demo](https://img.shields.io/badge/Canl%C4%B1%20Demo-GitHub%20Pages-3f6f58?style=for-the-badge)](https://brkstyl0.github.io/ChessAnaliz/)

👉 **Doğrudan tarayıcıda aç:** https://brkstyl0.github.io/ChessAnaliz/

---

## Ekran Görüntüleri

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
- **Açıklayıcı Hamleler ve Zincirler:** Tüm hamle sınıfları (`!!`, `!`, `★`, `✓`, `?!`, `?`, `??`, `□`), otomatik taktik motif tespiti (çatal, açmaz, asılı taş, rok, merkez, zaman baskısı) ve oynatılabilir devam/çürütme zincirleri.
- **Detaylı İstatistikler:** Doğruluk puanları, 9 sınıflı hamle dağılımı, faz bazlı doğruluk (açılış / orta oyun / oyun sonu), süre kullanımı ve kritik dönüm noktaları.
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
