/* =====================================================================
   3D-Druck Preisrechner – PDF-Erzeugung für Angebote
   Erzeugt ohne Bibliothek ein einseitiges A4-PDF mit den Standardschriften
   Helvetica / Helvetica-Bold (in jedem PDF-Betrachter vorhanden).
   Reine Funktionen ohne DOM-Zugriff → testbar in tests.html.
   ===================================================================== */

'use strict';

/* ---------- Zeichensatz und Zeichenbreiten ---------- */

/* Sonderzeichen → Code in WinAnsiEncoding (Latin-1 wird direkt übernommen) */
const PDF_WINANSI = {
  '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92,
  '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97,
  '−': 0x2D, ' ': 0xA0, ' ': 0x20
};

/* Zeichenbreiten in 1/1000 Schriftgröße für die Codes 32–126 (Adobe-Metriken) */
const PDF_BREITEN_NORMAL = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584
];
const PDF_BREITEN_FETT = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
  611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584
];
/* Breiten wichtiger Zeichen außerhalb von ASCII: [normal, fett] */
const PDF_BREITEN_EXTRA = {
  0x80: [556, 556], 0x84: [333, 500], 0x85: [1000, 1000], 0x93: [333, 500], 0x94: [333, 500],
  0x95: [350, 350], 0x96: [556, 556], 0x97: [1000, 1000], 0xA0: [278, 278], 0xA7: [556, 556],
  0xB0: [400, 400], 0xB7: [278, 278], 0xC4: [667, 722], 0xD6: [778, 778], 0xDC: [722, 722],
  0xDF: [611, 611], 0xE4: [556, 556], 0xE9: [556, 556], 0xF6: [556, 611], 0xFC: [556, 611],
  0xD7: [584, 584]
};

/** Wandelt Text in eine Bytefolge (als String mit Codes 0–255) in WinAnsi. */
function pdfKodiere(text) {
  let aus = '';
  for (const zeichen of String(text)) {
    const code = zeichen.codePointAt(0);
    if (PDF_WINANSI[zeichen] !== undefined) aus += String.fromCharCode(PDF_WINANSI[zeichen]);
    else if ((code >= 32 && code <= 126) || (code >= 160 && code <= 255)) aus += zeichen;
    else aus += '?';
  }
  return aus;
}

/** Breite eines Textes in Punkt. */
function pdfTextBreite(text, groesse, fett = false) {
  let summe = 0;
  for (const z of pdfKodiere(text)) {
    const code = z.charCodeAt(0);
    if (code >= 32 && code <= 126) summe += (fett ? PDF_BREITEN_FETT : PDF_BREITEN_NORMAL)[code - 32];
    else summe += (PDF_BREITEN_EXTRA[code] || [556, 556])[fett ? 1 : 0];
  }
  return summe * groesse / 1000;
}

/** Bricht Text so um, dass jede Zeile höchstens maxBreite Punkt breit ist. */
function pdfUmbrechen(text, maxBreite, groesse, fett = false) {
  const zeilen = [];
  for (const absatz of String(text).split('\n')) {
    let zeile = '';
    for (const wort of absatz.split(/\s+/).filter(Boolean)) {
      const versuch = zeile ? zeile + ' ' + wort : wort;
      if (zeile && pdfTextBreite(versuch, groesse, fett) > maxBreite) {
        zeilen.push(zeile);
        zeile = wort;
      } else {
        zeile = versuch;
      }
    }
    zeilen.push(zeile);
  }
  return zeilen;
}

/* ---------- Seite zeichnen ---------- */

const PDF_BREITE = 595.28;  // A4 in Punkt
const PDF_HOEHE = 841.89;

/**
 * Sammelt Zeichenbefehle. Koordinaten werden von oben gemessen
 * (oben = 0), das ist beim Gestalten einfacher.
 */
class PdfSeite {
  constructor() { this.befehle = []; }

  text(x, oben, inhalt, { groesse = 10, fett = false, grau = 0, ausrichtung = 'links' } = {}) {
    if (inhalt === '' || inhalt == null) return;
    let px = x;
    if (ausrichtung === 'rechts') px = x - pdfTextBreite(inhalt, groesse, fett);
    if (ausrichtung === 'mitte') px = x - pdfTextBreite(inhalt, groesse, fett) / 2;
    const s = pdfKodiere(inhalt).replace(/[\\()]/g, m => '\\' + m);
    this.befehle.push(
      `BT ${grau} g /${fett ? 'F2' : 'F1'} ${groesse} Tf ${px.toFixed(2)} ${(PDF_HOEHE - oben).toFixed(2)} Td (${s}) Tj ET`
    );
  }

  linie(x1, oben1, x2, oben2, { dicke = 0.5, grau = 0 } = {}) {
    this.befehle.push(
      `${grau} G ${dicke} w ${x1.toFixed(2)} ${(PDF_HOEHE - oben1).toFixed(2)} m ` +
      `${x2.toFixed(2)} ${(PDF_HOEHE - oben2).toFixed(2)} l S`
    );
  }

  rechteck(x, oben, breite, hoehe, grau) {
    this.befehle.push(
      `${grau} g ${x.toFixed(2)} ${(PDF_HOEHE - oben - hoehe).toFixed(2)} ${breite.toFixed(2)} ${hoehe.toFixed(2)} re f`
    );
  }
}

/** Baut aus einer Seite eine vollständige PDF-Datei (Uint8Array). */
function pdfErzeugen(seite, titel = '') {
  const inhalt = seite.befehle.join('\n');
  const objekte = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PDF_BREITE} ${PDF_HOEHE}] ` +
      '/Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${inhalt.length} >>\nstream\n${inhalt}\nendstream`,
    `<< /Title (${pdfKodiere(titel).replace(/[\\()]/g, m => '\\' + m)}) /Producer (3D-Druck Preisrechner) >>`
  ];

  // Jedes Zeichen ist genau ein Byte → String-Länge = Byte-Position
  let pdf = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const positionen = [];
  objekte.forEach((obj, i) => {
    positionen.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objekte.length + 1}\n0000000000 65535 f \n`;
  for (const pos of positionen) pdf += String(pos).padStart(10, '0') + ' 00000 n \n';
  pdf += `trailer\n<< /Size ${objekte.length + 1} /Root 1 0 R /Info ${objekte.length} 0 R >>\n` +
    `startxref\n${xref}\n%%EOF\n`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i);
  return bytes;
}

/* ---------- Angebot ---------- */

/**
 * Erzeugt das Angebots-PDF.
 * angebot: gespeichertes Angebot (siehe erstelleVorgang + nummer, gueltigBis, summen)
 * absender: { name, adresse, kontakt, fusszeile }
 */
function erzeugeAngebotPdf(angebot, absender) {
  const s = new PdfSeite();
  const L = 56.7;                 // linker Rand (20 mm)
  const R = PDF_BREITE - 56.7;    // rechter Rand
  const summen = angebot.summen || angebotsSummen(angebot);
  const adresszeilen = t => String(t || '').split('\n').map(z => z.trim()).filter(Boolean);

  // Absender oben rechts
  let y = 62;
  if (absender.name) { s.text(R, y, absender.name, { groesse: 14, fett: true, ausrichtung: 'rechts' }); y += 16; }
  for (const z of [...adresszeilen(absender.adresse), ...adresszeilen(absender.kontakt)]) {
    s.text(R, y, z, { groesse: 9, grau: 0.35, ausrichtung: 'rechts' });
    y += 12;
  }

  // Absenderzeile über der Empfängeradresse (Fensterumschlag)
  const kurz = [absender.name, ...adresszeilen(absender.adresse)].filter(Boolean).join(' · ');
  if (kurz) {
    s.text(L, 150, kurz, { groesse: 7, grau: 0.45 });
    s.linie(L, 153, L + Math.min(pdfTextBreite(kurz, 7), 240), 153, { dicke: 0.3, grau: 0.6 });
  }

  // Empfänger
  y = 168;
  s.text(L, y, angebot.kunde.name || '', { groesse: 10, fett: true });
  for (const z of adresszeilen(angebot.kunde.adresse)) { y += 13; s.text(L, y, z, { groesse: 10 }); }

  // Angebotsdaten rechts
  const info = [
    ['Angebotsnummer', angebot.nummer],
    (angebot.version || 1) > 1 ? ['Version', String(angebot.version)] : null,
    ['Datum', formatDatum(angebot.geaendertAm || angebot.erstelltAm)],
    ['Gültig bis', formatDatum(angebot.gueltigBis)]
  ].filter(Boolean);
  info.forEach(([titel, wert], i) => {
    s.text(370, 168 + i * 14, titel, { groesse: 9, grau: 0.35 });
    s.text(R, 168 + i * 14, wert, { groesse: 9, ausrichtung: 'rechts' });
  });

  // Titel und Einleitung
  s.text(L, 262, 'Angebot', { groesse: 20, fett: true });
  s.text(L, 290, 'Vielen Dank für Ihre Anfrage. Gerne bieten wir Ihnen folgende Leistungen an:', { groesse: 10 });

  // Tabelle
  const sp = { pos: L, text: L + 28, menge: 370, einzel: 452, gesamt: R };
  y = 322;
  s.rechteck(L, y - 13, R - L, 20, 0.93);
  s.text(sp.pos + 4, y, 'Pos.', { groesse: 9, fett: true });
  s.text(sp.text, y, 'Beschreibung', { groesse: 9, fett: true });
  s.text(sp.menge, y, 'Menge', { groesse: 9, fett: true, ausrichtung: 'rechts' });
  s.text(sp.einzel, y, 'Einzelpreis', { groesse: 9, fett: true, ausrichtung: 'rechts' });
  s.text(sp.gesamt - 4, y, 'Gesamt', { groesse: 9, fett: true, ausrichtung: 'rechts' });
  y += 26;

  summen.positionen.forEach((p, i) => {
    s.text(sp.pos + 4, y, String(i + 1), { groesse: 10 });
    s.text(sp.text, y, p.text, { groesse: 10, fett: true });
    s.text(sp.menge, y, `${formatZahl(p.menge)} ${p.einheit}`, { groesse: 10, ausrichtung: 'rechts' });
    s.text(sp.einzel, y, formatEuro(p.einzelpreis), { groesse: 10, ausrichtung: 'rechts' });
    s.text(sp.gesamt - 4, y, formatEuro(p.gesamt), { groesse: 10, ausrichtung: 'rechts' });
    for (const z of pdfUmbrechen(p.details, 245, 9)) { y += 12; s.text(sp.text, y, z, { groesse: 9, grau: 0.35 }); }
    y += 10;
    s.linie(L, y, R, y, { dicke: 0.4, grau: 0.8 });
    y += 18;
  });

  // Summen
  const summenZeile = (titel, wert, fett = false, groesse = 10) => {
    s.text(sp.einzel, y, titel, { groesse, fett, ausrichtung: 'rechts' });
    s.text(sp.gesamt - 4, y, wert, { groesse, fett, ausrichtung: 'rechts' });
    y += 16;
  };
  if (summen.rabatt !== 0) {
    // Rabatt in % oder (beim Festpreis) Nachlass bzw. Zuschlag
    const text = summen.rabattText || `Rabatt (${formatProzent(summen.rabattProzent)})`;
    const vorzeichen = summen.rabatt > 0 ? '− ' : '+ ';
    summenZeile('Zwischensumme', formatEuro(summen.zwischensumme));
    summenZeile(text, vorzeichen + formatEuro(Math.abs(summen.rabatt)));
  }
  s.linie(330, y - 9, R, y - 9, { dicke: 1 });
  y += 4;
  summenZeile('Gesamtbetrag', formatEuro(summen.gesamt), true, 12);

  // Fußtext
  y += 22;
  if (absender.fusszeile) {
    for (const z of pdfUmbrechen(absender.fusszeile, R - L, 9)) { s.text(L, y, z, { groesse: 9 }); y += 12; }
    y += 10;
  }
  s.text(L, y, `Dieses Angebot ist gültig bis zum ${formatDatum(angebot.gueltigBis)}. ` +
    'Wir freuen uns auf Ihren Auftrag.', { groesse: 10 });
  y += 28;
  s.text(L, y, 'Mit freundlichen Grüßen', { groesse: 10 });
  if (absender.name) s.text(L, y + 16, absender.name, { groesse: 10 });

  // Fußzeile unten
  const fuss = [absender.name, ...adresszeilen(absender.kontakt)].filter(Boolean).join(' · ');
  s.linie(L, 800, R, 800, { dicke: 0.4, grau: 0.75 });
  s.text(PDF_BREITE / 2, 813, fuss, { groesse: 8, grau: 0.45, ausrichtung: 'mitte' });

  return pdfErzeugen(s, `Angebot ${angebotNummerMitVersion(angebot)}`);
}

/**
 * Dateiname für das Angebots-PDF, z. B.
 * „Angebot_AN-2026-003_V2_Kamera-GmbH_Halterung-Kamera.pdf“.
 * Version nur ab V2, Kunde und Bezeichnung nur, wenn vorhanden.
 */
function angebotDateiname(angebot) {
  const teile = [
    'Angebot',
    angebot.nummer,
    (angebot.version || 1) > 1 ? `V${angebot.version}` : '',
    dateinameTeil(angebot.kunde && angebot.kunde.name, 30),
    dateinameTeil(angebot.bezeichnung, 40)
  ];
  return teile.filter(Boolean).join('_') + '.pdf';
}

/** Nummer mit Version für die Anzeige, z. B. „AN-2026-003 (Version 2)“. */
function angebotNummerMitVersion(angebot) {
  return (angebot.version || 1) > 1 ? `${angebot.nummer} (Version ${angebot.version})` : angebot.nummer;
}
