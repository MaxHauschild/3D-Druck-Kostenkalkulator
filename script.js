/* =====================================================================
   3D-Druck Preisrechner – Logik
   Reine Funktionen ohne DOM-Zugriff. Wird von index.html (app.js)
   und tests.html genutzt.
   ===================================================================== */

'use strict';

/* ---------------------------------------------------------------------
   Standardwerte
   --------------------------------------------------------------------- */

/** Liefert eine frische Kopie der Standardeinstellungen. */
function standardEinstellungen() {
  return {
    filamente: [
      { id: 'pla',  name: 'PLA',  spulengewicht: 1000, spulenpreis: 20 },
      { id: 'petg', name: 'PETG', spulengewicht: 1000, spulenpreis: 25 },
      { id: 'abs',  name: 'ABS',  spulengewicht: 1000, spulenpreis: 25 },
      { id: 'asa',  name: 'ASA',  spulengewicht: 1000, spulenpreis: 30 },
      { id: 'tpu',  name: 'TPU',  spulengewicht: 500,  spulenpreis: 20 }
    ],
    stundensatzKonstruktion: 25,   // €/h
    anschaffungspreis: 600,        // €
    lebensdauerStunden: 3000,      // h
    wartungProStunde: 0.10,        // €/h
    leistungWatt: 150,             // W
    strompreisProKWh: 0.35,        // €/kWh
    gewinnaufschlag: 30,           // %
    angebotGueltigTage: 30,        // Tage
    // Absender für Angebote (PDF)
    absender: { name: '', adresse: '', kontakt: '', fusszeile: '' }
  };
}

/** Leerer Datenbestand: Einstellungen + gespeicherte Aufträge und Angebote. */
function standardDaten() {
  return { einstellungen: standardEinstellungen(), auftraege: [], angebote: [] };
}

/* ---------------------------------------------------------------------
   Berechnung
   --------------------------------------------------------------------- */

/** Preis pro Gramm eines Filaments (0, falls Spulengewicht fehlt). */
function preisProGramm(filament) {
  if (!filament || !(filament.spulengewicht > 0)) return 0;
  return filament.spulenpreis / filament.spulengewicht;
}

/** Maschinenstundensatz, aufgeteilt in Abnutzung, Wartung und Strom. */
function berechneMaschinenstundensatz(einstellungen) {
  const abnutzung = einstellungen.lebensdauerStunden > 0
    ? einstellungen.anschaffungspreis / einstellungen.lebensdauerStunden
    : 0;
  const wartung = einstellungen.wartungProStunde;
  const strom = (einstellungen.leistungWatt / 1000) * einstellungen.strompreisProKWh;
  return { abnutzung, wartung, strom, gesamt: abnutzung + wartung + strom };
}

/**
 * Kernfunktion: berechnet alle Werte eines Auftrags.
 * Rein funktional – kein DOM, keine Seiteneffekte. Es wird ungerundet gerechnet.
 *
 * auftrag = {
 *   filamentId, masseProStueck,
 *   druckStunden, druckMinuten,               // pro Stück
 *   konstruktionStunden, konstruktionMinuten, // einmal pro Auftrag
 *   stueckzahl, rabatt                        // rabatt in %
 * }
 */
function berechnePreis(auftrag, einstellungen) {
  const filament = einstellungen.filamente.find(f => f.id === auftrag.filamentId) || null;
  const proGramm = preisProGramm(filament);
  const satz = berechneMaschinenstundensatz(einstellungen);

  const stueckzahl = auftrag.stueckzahl;
  const druckzeitStunden = auftrag.druckStunden + auftrag.druckMinuten / 60;
  const konstruktionStunden = auftrag.konstruktionStunden + auftrag.konstruktionMinuten / 60;
  const maschinenStunden = druckzeitStunden * stueckzahl;

  // Selbstkosten
  const materialkosten = auftrag.masseProStueck * stueckzahl * proGramm;
  const maschinenkosten = maschinenStunden * satz.gesamt;
  const konstruktionskosten = konstruktionStunden * einstellungen.stundensatzKonstruktion;
  const selbstkosten = materialkosten + maschinenkosten + konstruktionskosten;

  // Preis und Gewinn
  const listenpreis = selbstkosten * (1 + einstellungen.gewinnaufschlag / 100);
  const rabattBetrag = listenpreis * (auftrag.rabatt / 100);
  const endpreis = listenpreis - rabattBetrag;
  const gewinn = endpreis - selbstkosten;
  const gewinnProzent = endpreis > 0 ? gewinn / endpreis * 100 : 0;
  const preisProStueck = endpreis / stueckzahl;

  return {
    filament,
    preisProGramm: proGramm,
    maschinenStundensatz: satz.gesamt,
    druckzeitStunden,
    konstruktionStunden,
    materialkosten,
    maschinenkosten,
    maschinenAbnutzung: maschinenStunden * satz.abnutzung,
    maschinenWartung: maschinenStunden * satz.wartung,
    maschinenStrom: maschinenStunden * satz.strom,
    konstruktionskosten,
    selbstkosten,
    listenpreis,
    rabattProzent: auftrag.rabatt,
    rabattBetrag,
    endpreis,
    gewinn,
    gewinnProzent,
    preisProStueck,
    unterSelbstkosten: gewinn < 0
  };
}

/** Rundet auf 2 Nachkommastellen (EPSILON gleicht Gleitkomma-Ungenauigkeiten aus). */
function runde2(x) {
  return Math.sign(x) * Math.round((Math.abs(x) + Number.EPSILON) * 100) / 100;
}

/* ---------------------------------------------------------------------
   Eingaben prüfen
   --------------------------------------------------------------------- */

/**
 * Wandelt eine Benutzereingabe in eine Zahl um.
 * Akzeptiert Komma und Punkt als Dezimaltrennzeichen.
 * Leere Eingabe → leerWert. Ungültige Eingabe → NaN.
 */
function parseZahl(text, leerWert = 0) {
  const s = String(text ?? '').trim();
  if (s === '') return leerWert;
  if (!/^-?(\d+([.,]\d*)?|[.,]\d+)$/.test(s)) return NaN;
  return Number(s.replace(',', '.'));
}

/**
 * Prüft einen Wert gegen eine Regel.
 * regel = { min, minExklusiv, max, ganzzahl, leer }
 * Rückgabe: { wert, fehler } – fehler ist '' wenn alles in Ordnung ist.
 */
function pruefeWert(text, regel) {
  const wert = parseZahl(text, regel.leer ?? 0);
  if (Number.isNaN(wert)) return { wert, fehler: 'Bitte eine Zahl eingeben.' };
  if (wert < 0) return { wert, fehler: 'Darf nicht negativ sein.' };
  if (regel.ganzzahl && !Number.isInteger(wert)) return { wert, fehler: 'Bitte eine ganze Zahl eingeben.' };
  if (regel.minExklusiv !== undefined && wert <= regel.minExklusiv) {
    return { wert, fehler: `Muss größer als ${regel.minExklusiv} sein.` };
  }
  if (regel.min !== undefined && wert < regel.min) return { wert, fehler: `Mindestens ${regel.min}.` };
  if (regel.max !== undefined && wert > regel.max) return { wert, fehler: `Höchstens ${regel.max}.` };
  return { wert, fehler: '' };
}

/* Prüfregeln der Auftragsfelder (Schlüssel = id im HTML) */
const AUFTRAG_REGELN = {
  masse:               { min: 0 },
  druckStunden:        { min: 0 },
  druckMinuten:        { min: 0, max: 59 },
  konstruktionStunden: { min: 0 },
  konstruktionMinuten: { min: 0, max: 59 },
  stueckzahl:          { min: 1, ganzzahl: true, leer: 1 },
  rabatt:              { min: 0, max: 100 }
};

/* Prüfregeln der Zahlen-Einstellungen (Schlüssel = Feld in einstellungen und id im HTML) */
const EINSTELLUNG_REGELN = {
  stundensatzKonstruktion: { min: 0 },
  anschaffungspreis:       { min: 0 },
  lebensdauerStunden:      { minExklusiv: 0 },
  wartungProStunde:        { min: 0 },
  leistungWatt:            { min: 0 },
  strompreisProKWh:        { min: 0 },
  gewinnaufschlag:         { min: 0 },
  angebotGueltigTage:      { min: 1, ganzzahl: true }
};

/* Prüfregeln für Filamente */
const FILAMENT_REGELN = {
  spulengewicht: { minExklusiv: 0 },
  spulenpreis:   { min: 0 }
};

/* Textfelder des Absenders */
const ABSENDER_FELDER = ['name', 'adresse', 'kontakt', 'fusszeile'];

/* ---------------------------------------------------------------------
   Formatierung (deutsch)
   --------------------------------------------------------------------- */

const euroFormat = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const prozentFormat = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const kleinFormat = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 3, maximumFractionDigits: 4 });
const zahlFormat = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });

function formatEuro(wert) { return euroFormat.format(wert); }
function formatProzent(wert) { return prozentFormat.format(wert) + ' %'; }
function formatEuroKlein(wert) { return kleinFormat.format(wert) + ' €'; }
function formatZahl(wert) { return zahlFormat.format(wert); }
/** Zahl für ein Eingabefeld (Komma statt Punkt). */
function formatEingabe(wert) { return String(wert).replace('.', ','); }

/** „4 h 20 min“, „45 min“, „0 min“ */
function formatDauer(stunden, minuten) {
  const teile = [];
  if (stunden) teile.push(formatZahl(stunden) + ' h');
  if (minuten || !stunden) teile.push(formatZahl(minuten) + ' min');
  return teile.join(' ');
}

/** Liest „JJJJ-MM-TT“ als lokales Datum, sonst einen ISO-Zeitstempel. */
function datumAusText(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text || '');
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(text);
}

/** Datum als „30.11.2026“. */
function formatDatum(text) {
  const d = datumAusText(text);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Lokales Datum als „JJJJ-MM-TT“. */
function datumAlsText(d) {
  const zwei = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
}

function plusTage(d, tage) {
  const neu = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  neu.setDate(neu.getDate() + tage);
  return neu;
}

/* ---------------------------------------------------------------------
   Aufträge und Angebote
   --------------------------------------------------------------------- */

const AUFTRAG_STATUS = [
  { wert: 'offen',         text: 'Offen' },
  { wert: 'inDruck',       text: 'In Druck' },
  { wert: 'fertig',        text: 'Fertig' },
  { wert: 'abgeschlossen', text: 'Abgeschlossen' }
];

const ANGEBOT_STATUS = [
  { wert: 'offen',      text: 'Offen' },
  { wert: 'angenommen', text: 'Angenommen' },
  { wert: 'abgelehnt',  text: 'Abgelehnt' }
];

/**
 * Nächste fortlaufende Nummer im Jahr, z. B. „AU-2026-004“.
 * Zählt ab der höchsten vorhandenen Nummer weiter.
 */
function naechsteNummer(praefix, liste, jahr) {
  const muster = new RegExp(`^${praefix}-${jahr}-(\\d+)$`);
  let hoechste = 0;
  for (const eintrag of liste) {
    const m = muster.exec(eintrag.nummer || '');
    if (m) hoechste = Math.max(hoechste, Number(m[1]));
  }
  return `${praefix}-${jahr}-${String(hoechste + 1).padStart(3, '0')}`;
}

/**
 * Hält eine Kalkulation dauerhaft fest (Grundlage für Auftrag und Angebot).
 * Alle Werte werden kopiert, damit spätere Änderungen an den Einstellungen
 * gespeicherte Vorgänge nicht verändern.
 */
function erstelleVorgang({ eingaben, einstellungen, bezeichnung = '', kunde = {}, jetzt = new Date(), id }) {
  const r = berechnePreis(eingaben, einstellungen);
  return {
    id: id || 'v' + jetzt.getTime().toString(36) + Math.random().toString(36).slice(2, 6),
    erstelltAm: jetzt.toISOString(),
    bezeichnung: bezeichnung.trim(),
    kunde: { name: (kunde.name || '').trim(), adresse: (kunde.adresse || '').trim() },
    filament: r.filament
      ? { name: r.filament.name, preisProGramm: r.preisProGramm }
      : { name: '–', preisProGramm: 0 },
    eingaben: { ...eingaben },
    gewinnaufschlag: einstellungen.gewinnaufschlag,
    ergebnis: {
      materialkosten: r.materialkosten,
      maschinenkosten: r.maschinenkosten,
      konstruktionskosten: r.konstruktionskosten,
      selbstkosten: r.selbstkosten,
      listenpreis: r.listenpreis,
      rabattProzent: r.rabattProzent,
      rabattBetrag: r.rabattBetrag,
      endpreis: r.endpreis,
      gewinn: r.gewinn,
      gewinnProzent: r.gewinnProzent,
      preisProStueck: r.preisProStueck
    }
  };
}

/**
 * Positionen und Summen für das Angebot (PDF).
 * Druck und Konstruktion werden getrennt aufgeführt, jeweils inkl. Aufschlag.
 * Gerundet wird hier auf Cent, damit Menge × Einzelpreis = Gesamt im Dokument
 * aufgeht. Dadurch kann der Angebotsbetrag um wenige Cent vom ungerundeten
 * Endpreis der Kalkulation abweichen.
 */
function angebotsSummen(vorgang) {
  const e = vorgang.eingaben;
  const r = vorgang.ergebnis;
  const faktor = 1 + vorgang.gewinnaufschlag / 100;
  const n = e.stueckzahl;
  const druckAnteil = (r.materialkosten + r.maschinenkosten) * faktor;
  const konstruktionAnteil = r.konstruktionskosten * faktor;

  const positionen = [];
  if (druckAnteil > 0 || konstruktionAnteil === 0) {
    const einzelpreis = runde2(druckAnteil / n);
    positionen.push({
      text: vorgang.bezeichnung || '3D-Druck',
      details: `3D-Druck in ${vorgang.filament.name}, ${formatZahl(e.masseProStueck)} g und ` +
        `${formatDauer(e.druckStunden, e.druckMinuten)} Druckzeit je Stück`,
      menge: n,
      einheit: 'Stk.',
      einzelpreis,
      gesamt: runde2(einzelpreis * n)
    });
  }
  if (konstruktionAnteil > 0) {
    const preis = runde2(konstruktionAnteil);
    positionen.push({
      text: 'Konstruktion / 3D-Modellierung',
      details: `Einmalig, ${formatDauer(e.konstruktionStunden, e.konstruktionMinuten)}`,
      menge: 1,
      einheit: 'pausch.',
      einzelpreis: preis,
      gesamt: preis
    });
  }

  const zwischensumme = runde2(positionen.reduce((s, p) => s + p.gesamt, 0));
  const rabattProzent = e.rabatt;
  const rabatt = runde2(zwischensumme * rabattProzent / 100);
  return { positionen, zwischensumme, rabattProzent, rabatt, gesamt: runde2(zwischensumme - rabatt) };
}

/* ---------------------------------------------------------------------
   Datendatei: Format und Prüfung
   --------------------------------------------------------------------- */

const DATEI_VERSION = 2;

/** Erzeugt den Inhalt der Datendatei (lesbares JSON). */
function erzeugeDateiInhalt(daten, zeitpunkt = new Date()) {
  return JSON.stringify({
    app: '3D-Druck Preisrechner',
    version: DATEI_VERSION,
    gespeichertAm: zeitpunkt.toISOString(),
    einstellungen: daten.einstellungen,
    auftraege: daten.auftraege,
    angebote: daten.angebote
  }, null, 2) + '\n';
}

/** Prüft, ob ein gelesener Wert eine gültige Zahl nach der Regel ist. */
function istGueltigeZahl(wert, regel) {
  return typeof wert === 'number' && Number.isFinite(wert) &&
    pruefeWert(String(wert), regel).fehler === '';
}

/** Prüft und ergänzt die Einstellungen aus einer Datei. */
function pruefeEinstellungen(quelle) {
  if (!quelle || typeof quelle !== 'object') {
    throw new Error('Die Datei ist keine Datendatei des Preisrechners.');
  }
  const ergebnis = standardEinstellungen();

  for (const [key, regel] of Object.entries(EINSTELLUNG_REGELN)) {
    if (quelle[key] === undefined) continue; // Standardwert behalten
    if (!istGueltigeZahl(quelle[key], regel)) {
      throw new Error(`Ungültiger Wert für „${key}“ in der Datei.`);
    }
    ergebnis[key] = quelle[key];
  }

  if (quelle.absender && typeof quelle.absender === 'object') {
    for (const feld of ABSENDER_FELDER) {
      if (typeof quelle.absender[feld] === 'string') ergebnis.absender[feld] = quelle.absender[feld];
    }
  }

  if (quelle.filamente !== undefined) {
    if (!Array.isArray(quelle.filamente)) throw new Error('„filamente“ muss eine Liste sein.');
    const ids = new Set();
    ergebnis.filamente = quelle.filamente.map((f, i) => {
      const nr = i + 1;
      if (!f || typeof f.name !== 'string' || f.name.trim() === '') {
        throw new Error(`Filament ${nr} hat keinen Namen.`);
      }
      if (!istGueltigeZahl(f.spulengewicht, FILAMENT_REGELN.spulengewicht)) {
        throw new Error(`Filament „${f.name}“: Spulengewicht muss größer als 0 sein.`);
      }
      if (!istGueltigeZahl(f.spulenpreis, FILAMENT_REGELN.spulenpreis)) {
        throw new Error(`Filament „${f.name}“: ungültiger Spulenpreis.`);
      }
      // Fehlende oder doppelte IDs ersetzen
      let id = typeof f.id === 'string' && f.id && !ids.has(f.id) ? f.id : 'datei' + nr;
      while (ids.has(id)) id += '_';
      ids.add(id);
      return { id, name: f.name.trim(), spulengewicht: f.spulengewicht, spulenpreis: f.spulenpreis };
    });
  }
  return ergebnis;
}

/** Grobe Prüfung gespeicherter Aufträge bzw. Angebote. */
function pruefeVorgaenge(liste, name) {
  if (liste === undefined) return [];
  if (!Array.isArray(liste)) throw new Error(`„${name}“ muss eine Liste sein.`);
  return liste.map((v, i) => {
    const ok = v && typeof v === 'object' && typeof v.id === 'string' && typeof v.nummer === 'string' &&
      v.ergebnis && typeof v.ergebnis.endpreis === 'number' && v.eingaben && typeof v.eingaben === 'object';
    if (!ok) throw new Error(`Eintrag ${i + 1} in „${name}“ ist unvollständig.`);
    return v;
  });
}

/**
 * Liest den Inhalt einer Datendatei und gibt geprüfte Daten zurück:
 * { einstellungen, auftraege, angebote }. Fehlende Werte werden ergänzt.
 * Versteht auch Dateien der Version 1 (nur Einstellungen).
 * Wirft einen Fehler mit deutscher Meldung, wenn die Datei ungültig ist.
 */
function leseDateiInhalt(text) {
  let daten;
  try {
    daten = JSON.parse(text);
  } catch (e) {
    throw new Error('Die Datei enthält kein gültiges JSON.');
  }
  if (!daten || typeof daten !== 'object') {
    throw new Error('Die Datei ist keine Datendatei des Preisrechners.');
  }
  return {
    einstellungen: pruefeEinstellungen(daten.einstellungen),
    auftraege: pruefeVorgaenge(daten.auftraege, 'auftraege'),
    angebote: pruefeVorgaenge(daten.angebote, 'angebote')
  };
}
