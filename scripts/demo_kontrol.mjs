#!/usr/bin/env node
// Demo güvenlik kontrolü (Node 20+, bağımlılık yok).
//
// Depodaki her üst düzey klasör için (içinde index.html varsa) şunları denetler:
//   1. <meta name="robots"> etiketinde "noindex" var.
//   2. robots.txt var; "User-agent: *" ve "Disallow: /" satırlarını içeriyor.
//   3. Altbilgi (<footer>) metni "tanıtım demosudur" ve "resmî web sitesi değildir" içeriyor.
//   4. og.jpg var. Şablon A (styles.css ile gelen demolar) için eksikse hata,
//      şablon B (tek dosyalık, satır içi index.html) için uyarı.
//   5. Hiçbir metin dosyasında izleyici (tracker) adresi geçmiyor.
//   6. Sayfada <form> varsa demo uyarısı metni sayfada bulunuyor ve form dış bir adrese
//      (http, mailto, tel, WhatsApp) gönderim yapmıyor.
//
// Kullanım: node scripts/demo_kontrol.mjs [depo-kökü]
// Hata varsa çıkış kodu 1'dir.

import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname, extname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const KOK = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..');

const ALTBILGI_IFADELERI = ['tanıtım demosudur', 'resmî web sitesi değildir'];
const FORM_UYARISI =
  'Bu bir tanıtım demosudur; form gönderim yapmaz. Randevu veya sipariş için işletmeyle doğrudan iletişime geçin.';
const IZLEYICILER = [
  'googletagmanager',
  'google-analytics',
  'connect.facebook.net',
  'fbevents',
  'hotjar',
  'clarity.ms',
];
const METIN_UZANTILARI = new Set(['.html', '.htm', '.js', '.mjs', '.cjs', '.css', '.json', '.txt', '.xml', '.svg', '.webmanifest']);
const ATLANAN_KLASORLER = new Set(['node_modules']);

const hatalar = [];
const uyarilar = [];
const hata = (demo, mesaj) => hatalar.push(`HATA  ${demo}: ${mesaj}`);
const uyari = (demo, mesaj) => uyarilar.push(`UYARI ${demo}: ${mesaj}`);

function metneCevir(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
}

function oznitelik(etiket, ad) {
  const m = etiket.match(new RegExp(`\\s${ad}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return m ? (m[1] ?? m[2] ?? m[3]) : null;
}

function metinDosyalari(klasor) {
  const sonuc = [];
  for (const ad of readdirSync(klasor)) {
    const yol = join(klasor, ad);
    const bilgi = statSync(yol);
    if (bilgi.isDirectory()) sonuc.push(...metinDosyalari(yol));
    else if (METIN_UZANTILARI.has(extname(ad).toLowerCase())) sonuc.push(yol);
  }
  return sonuc;
}

function demoyuDenetle(demo) {
  const klasor = join(KOK, demo);
  const html = readFileSync(join(klasor, 'index.html'), 'utf8').normalize('NFC');
  const sablonA = existsSync(join(klasor, 'styles.css'));

  // 1. noindex
  const robotsMeta = (html.match(/<meta\b[^>]*>/gi) ?? []).filter(
    (m) => (oznitelik(m, 'name') ?? '').toLowerCase() === 'robots',
  );
  if (!robotsMeta.some((m) => /noindex/i.test(oznitelik(m, 'content') ?? ''))) {
    hata(demo, '<meta name="robots" content="noindex…"> etiketi yok; demo arama motorlarında dizine girebilir.');
  }

  // 2. robots.txt
  const robotsYolu = join(klasor, 'robots.txt');
  if (!existsSync(robotsYolu)) {
    hata(demo, 'robots.txt dosyası yok.');
  } else {
    const robots = readFileSync(robotsYolu, 'utf8');
    if (!/^\s*User-agent:\s*\*\s*$/im.test(robots) || !/^\s*Disallow:\s*\/\s*$/im.test(robots)) {
      hata(demo, 'robots.txt içinde "User-agent: *" ve "Disallow: /" satırları olmalı.');
    }
  }

  // 3. Altbilgi uyarısı
  const altbilgiler = html.match(/<footer\b[\s\S]*?<\/footer>/gi) ?? [];
  if (altbilgiler.length === 0) {
    hata(demo, 'Altbilgi (<footer>) bulunamadı; demo uyarısı görünür bir altbilgide olmalı.');
  } else {
    const altMetin = metneCevir(altbilgiler.join(' '));
    for (const ifade of ALTBILGI_IFADELERI) {
      if (!altMetin.includes(ifade)) hata(demo, `Altbilgi metninde "${ifade}" ifadesi yok.`);
    }
  }

  // 4. og.jpg
  if (!existsSync(join(klasor, 'og.jpg'))) {
    if (sablonA) hata(demo, 'og.jpg (paylaşım önizlemesi) yok.');
    else uyari(demo, 'og.jpg (paylaşım önizlemesi) yok (tek dosyalık şablon, hata sayılmadı).');
  }

  // 5. İzleyiciler
  for (const dosya of metinDosyalari(klasor)) {
    const icerik = readFileSync(dosya, 'utf8').toLowerCase();
    for (const iz of IZLEYICILER) {
      if (icerik.includes(iz)) hata(demo, `${relative(KOK, dosya)} içinde izleyici adresi var: ${iz}`);
    }
  }

  // 6. Formlar
  const formlar = html.match(/<form\b[^>]*>/gi) ?? [];
  if (formlar.length > 0) {
    if (!html.includes(FORM_UYARISI)) {
      hata(demo, `Sayfada form var ama demo uyarısı yok: "${FORM_UYARISI}"`);
    }
    for (const etiket of formlar) {
      const action = (oznitelik(etiket, 'action') ?? '').trim();
      if (/^(https?:|mailto:|tel:|sms:|whatsapp:|\/\/)/i.test(action) || /wa\.me|whatsapp/i.test(action)) {
        hata(demo, `Form dış bir adrese gönderim yapıyor (action="${action}").`);
      }
      if ((oznitelik(etiket, 'method') ?? '').toLowerCase() !== 'dialog') {
        uyari(demo, 'Form method="dialog" değil; JavaScript çalışmazsa tarayıcı form verisiyle sayfayı yeniden yükler.');
      }
    }
  }
}

const demolar = readdirSync(KOK, { withFileTypes: true })
  .filter((g) => g.isDirectory() && !g.name.startsWith('.') && !ATLANAN_KLASORLER.has(g.name))
  .map((g) => g.name)
  .filter((ad) => existsSync(join(KOK, ad, 'index.html')))
  .sort();

if (demolar.length === 0) {
  console.error(`HATA  Kontrol edilecek demo bulunamadı (${KOK}).`);
  process.exit(1);
}

for (const demo of demolar) demoyuDenetle(demo);

for (const satir of uyarilar) console.log(satir);
for (const satir of hatalar) console.log(satir);
console.log(
  `\nKontrol edilen demo: ${demolar.length} · Hata: ${hatalar.length} · Uyarı: ${uyarilar.length}` +
    (hatalar.length ? '\nSonuç: BAŞARISIZ. Yukarıdaki hataları düzeltin.' : '\nSonuç: TAMAM.'),
);
process.exit(hatalar.length ? 1 : 0);
