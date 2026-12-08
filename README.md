# Převodník souborů

Převod souborů přímo v prohlížeči, nic se neodesílá na server. Běží na **https://prevodnik.ondrejskovajsa.cz**.

- **obrázky** (HEIC, JPG, PNG, WebP, AVIF, GIF, BMP, SVG) → JPG, PNG, WebP, ICO, PDF (i víc obrázků do jednoho PDF)
- **PDF** → JPG / PNG po stránkách, nebo prostý text
- **zvuk a video** (MP4, MOV, WebM, MP3, WAV, M4A, OGG, FLAC) → MP3 nebo WAV
- **tabulky** CSV → JSON, JSON → CSV (středník a BOM pro český Excel, CSV z Excelu ve windows-1250 se pozná samo)

Bez sestavování: `index.html`, `style.css`, `app.js`. PDF výstup a ICO a ZIP jsou napsané ručně, knihovny se načítají až při potřebě:

| knihovna | k čemu | licence |
| --- | --- | --- |
| [pdf.js](https://github.com/mozilla/pdf.js) 6.5 (legacy build) | čtení PDF | Apache-2.0 |
| [heic-to](https://github.com/hoppergee/heic-to) 1.6.7 (libheif) | dekódování HEIC | LGPL-3.0 |
| [@breezystack/lamejs](https://github.com/breezystack/lamejs) 1.2.7 | kódování MP3 | LGPL-3.0 |

Knihovny jsou ve složce `lib/` beze změny, i s licencemi.
