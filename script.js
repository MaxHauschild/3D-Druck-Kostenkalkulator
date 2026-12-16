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
    // Maschinenkosten: 'detailliert' = Abnutzung + Wartung + Strom pro Stunde,
    //                  'pauschal'    = fester Betrag pro Druck + Strom pro Stunde
    maschinenModus: 'detailliert',
    maschinenPauschale: 2,         // € pro Druckplatte, nur im Modus 'pauschal'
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

/**
 * Leerer Datenbestand: Einstellungen + gespeicherte Aufträge und Angebote.
 * zaehler merkt sich die zuletzt vergebene Nummer je Art und Jahr
 * (z. B. { 'AN-2026': 3 }), damit Nummern nach dem Löschen nicht erneut vergeben werden.
 */
function standardDaten() {
  return { einstellungen: standardEinstellungen(), auftraege: [], angebote: [], zaehler: {} };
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
 *   supportProStueck, purgeProStueck,         // optional: Stützen, Farbwechsel-Abfall (g)
 *   druckStunden, druckMinuten,               // pro Stück
 *   konstruktionStunden, konstruktionMinuten, // einmal pro Auftrag
 *   stueckzahl,
 *   preisModus,                               // 'rabatt' (Standard) oder 'festpreis'
 *   rabatt,                                   // in %, nur bei preisModus 'rabatt'
 *   festpreis                                 // fester Endpreis in €, nur bei 'festpreis'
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

  // Material: Modell + optional Stützstrukturen + Purge (Farbwechsel-Abfall), jeweils pro Stück.
  // Fehlende Werte (z. B. in älteren gespeicherten Aufträgen) zählen als 0.
  const supportProStueck = auftrag.supportProStueck || 0;
  const purgeProStueck = auftrag.purgeProStueck || 0;
  const materialProStueck = auftrag.masseProStueck + supportProStueck + purgeProStueck;

  // Selbstkosten
  const materialModell = auftrag.masseProStueck * stueckzahl * proGramm;
  const materialSupport = supportProStueck * stueckzahl * proGramm;
  const materialPurge = purgeProStueck * stueckzahl * proGramm;
  const materialkosten = materialProStueck * stueckzahl * proGramm;

  // Maschinenkosten: Strom wird immer nach Druckzeit berechnet.
  // Detailliert: zusätzlich Abnutzung + Wartung pro Stunde.
  // Pauschal: zusätzlich ein fester Betrag einmal pro Druckauftrag – unabhängig von der
  // Stückzahl (nur wenn gedruckt wird). Bei mehreren Bauteilen zählt sie nur einmal (berechneAngebot).
  const pauschal = einstellungen.maschinenModus === 'pauschal';
  const wirdGedruckt = druckzeitStunden > 0 || materialProStueck > 0;
  const maschinenAbnutzung = pauschal ? 0 : maschinenStunden * satz.abnutzung;
  const maschinenWartung = pauschal ? 0 : maschinenStunden * satz.wartung;
  const maschinenPauschale = pauschal && wirdGedruckt ? einstellungen.maschinenPauschale : 0;
  const maschinenStrom = maschinenStunden * satz.strom;
  const maschinenkosten = maschinenAbnutzung + maschinenWartung + maschinenPauschale + maschinenStrom;
  const konstruktionskosten = konstruktionStunden * einstellungen.stundensatzKonstruktion;
  const selbstkosten = materialkosten + maschinenkosten + konstruktionskosten;

  // Preis und Gewinn
  const listenpreis = selbstkosten * (1 + einstellungen.gewinnaufschlag / 100);

  // Preisanpassung: Rabatt in % oder fester Endpreis.
  // Beim Festpreis ist rabattBetrag die Differenz zum Listenpreis
  // (negativ, wenn der Festpreis über dem Listenpreis liegt).
  const preis = preisanpassung(listenpreis, selbstkosten, auftrag);
  const preisProStueck = preis.endpreis / stueckzahl;

  return {
    filament,
    preisProGramm: proGramm,
    maschinenModus: pauschal ? 'pauschal' : 'detailliert',
    maschinenStundensatz: pauschal ? satz.strom : satz.gesamt,
    druckzeitStunden,
    konstruktionStunden,
    materialProStueck,
    materialGesamtGramm: materialProStueck * stueckzahl,
    materialkosten,
    materialModell,
    materialSupport,
    materialPurge,
    maschinenkosten,
    maschinenAbnutzung,
    maschinenWartung,
    maschinenPauschale,
    maschinenStrom,
    konstruktionskosten,
    selbstkosten,
    listenpreis,
    ...preis,
    preisProStueck
  };
}

/**
 * Rabatt in % oder fester Endpreis auf einen Listenpreis anwenden.
 * preis = { preisModus: 'rabatt' | 'festpreis', rabatt, festpreis }
 * Beim Festpreis ist rabattBetrag die Differenz zum Listenpreis
 * (negativ, wenn der Festpreis über dem Listenpreis liegt).
 */
function preisanpassung(listenpreis, selbstkosten, preis) {
  const festpreisModus = preis.preisModus === 'festpreis';
  let rabattBetrag, endpreis, rabattProzent;
  if (festpreisModus) {
    endpreis = preis.festpreis;
    rabattBetrag = listenpreis - endpreis;
    rabattProzent = listenpreis > 0 ? rabattBetrag / listenpreis * 100 : 0;
  } else {
    rabattBetrag = listenpreis * ((preis.rabatt || 0) / 100);
    endpreis = listenpreis - rabattBetrag;
    rabattProzent = preis.rabatt || 0;
  }
  const gewinn = endpreis - selbstkosten;
  return {
    preisModus: festpreisModus ? 'festpreis' : 'rabatt',
    rabattProzent,
    rabattBetrag,
    endpreis,
    gewinn,
    gewinnProzent: endpreis > 0 ? gewinn / endpreis * 100 : 0,
    unterSelbstkosten: gewinn < 0
  };
}

/* Kostenwerte, die über mehrere Bauteile aufsummiert werden */
const SUMMEN_FELDER = [
  'materialGesamtGramm', 'materialkosten', 'materialModell', 'materialSupport', 'materialPurge',
  'maschinenkosten', 'maschinenAbnutzung', 'maschinenWartung', 'maschinenPauschale', 'maschinenStrom',
  'konstruktionskosten', 'selbstkosten', 'listenpreis'
];

/**
 * Berechnet ein Angebot bzw. einen Auftrag mit mehreren Bauteilen.
 * Jedes Bauteil wird wie mit berechnePreis() einzeln kalkuliert (ohne Rabatt),
 * die Kosten werden addiert. Rabatt oder Festpreis gelten für die Summe.
 * Die Maschinenpauschale zählt pro Druckplatte des ganzen Auftrags
 * (preis.druckplatten, Standard 1), nicht pro Bauteil oder Stück: Sie wird dem
 * ersten gedruckten Bauteil zugerechnet, alle weiteren rechnen ohne Pauschale.
 *
 * bauteile = [{ bezeichnung, filamentId, masseProStueck, supportProStueck, purgeProStueck,
 *               druckStunden, druckMinuten, konstruktionStunden, konstruktionMinuten, stueckzahl }]
 * preis    = { preisModus, rabatt, festpreis, druckplatten }
 */
function berechneAngebot(bauteile, preis, einstellungen) {
  const druckplatten = preis.druckplatten || 1;
  const mitPauschale = { ...einstellungen, maschinenPauschale: einstellungen.maschinenPauschale * druckplatten };
  const ohnePauschale = { ...einstellungen, maschinenPauschale: 0 };
  let pauschaleVergeben = false;
  const teile = bauteile.map(b => {
    const t = berechnePreis({ ...b, preisModus: 'rabatt', rabatt: 0 }, pauschaleVergeben ? ohnePauschale : mitPauschale);
    if (t.maschinenPauschale > 0) pauschaleVergeben = true;
    return t;
  });
  const summen = {};
  for (const feld of SUMMEN_FELDER) summen[feld] = teile.reduce((s, t) => s + t[feld], 0);
  const stueckzahlGesamt = bauteile.reduce((s, b) => s + b.stueckzahl, 0);
  const angepasst = preisanpassung(summen.listenpreis, summen.selbstkosten, preis);
  return {
    teile,
    ...summen,
    ...angepasst,
    stueckzahlGesamt,
    druckplatten,
    // Preis pro Stück ist nur bei einem einzigen Bauteil eindeutig
    preisProStueck: bauteile.length === 1 ? angepasst.endpreis / bauteile[0].stueckzahl : null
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
  support:             { min: 0 },
  purge:               { min: 0 },
  druckStunden:       { min: 0 },
  druckMinuten:        { min: 0, max: 59 },
  konstruktionStunden: { min: 0 },
  konstruktionMinuten: { min: 0, max: 59 },
  stueckzahl:          { min: 1, ganzzahl: true, leer: 1 },
  rabatt:              { min: 0, max: 100 },
  festpreis:           { minExklusiv: 0 },
  druckplatten:        { min: 1, ganzzahl: true, leer: 1 }
};

/* Prüfregeln der Zahlen-Einstellungen (Schlüssel = Feld in einstellungen und id im HTML) */
const EINSTELLUNG_REGELN = {
  stundensatzKonstruktion: { min: 0 },
  maschinenPauschale:      { min: 0 },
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
  { wert: 'abgeschlossen', text: 'Abgeschlossen' }
];

const ANGEBOT_STATUS = [
  { wert: 'offen',      text: 'Offen' },
  { wert: 'angenommen', text: 'Angenommen' },
  { wert: 'abgelehnt',  text: 'Abgelehnt' }
];

/**
 * Nächste fortlaufende Nummer im Jahr, z. B. „AU-2026-004“.
 * Zählt ab der höchsten vorhandenen Nummer weiter – mindestens aber ab
 * „bisher“ (zuletzt vergebene Nummer laut Zähler).
 */
function naechsteNummer(praefix, liste, jahr, bisher = 0) {
  const muster = new RegExp(`^${praefix}-${jahr}-(\\d+)$`);
  let hoechste = bisher;
  for (const eintrag of liste) {
    const m = muster.exec(eintrag.nummer || '');
    if (m) hoechste = Math.max(hoechste, Number(m[1]));
  }
  return `${praefix}-${jahr}-${String(hoechste + 1).padStart(3, '0')}`;
}

/**
 * Vergibt die nächste Nummer und merkt sie sich im Zähler von daten.
 * So wird eine Nummer nie zweimal vergeben, auch wenn Einträge gelöscht werden.
 */
function vergibNummer(daten, praefix, liste, jahr) {
  const schluessel = `${praefix}-${jahr}`;
  daten.zaehler = daten.zaehler || {};
  const nummer = naechsteNummer(praefix, liste, jahr, daten.zaehler[schluessel] || 0);
  daten.zaehler[schluessel] = Number(nummer.split('-').pop());
  return nummer;
}

/** Macht aus beliebigem Text einen sicheren Teil eines Dateinamens („Kamera GmbH“ → „Kamera-GmbH“). */
function dateinameTeil(text, maxLaenge = 40) {
  return String(text || '')
    .replace(/[\\/:*?"<>|.,;'`´„“”‚‘’()[\]{}#%&$!@+=~^]/g, ' ') // im Dateisystem unpraktische Zeichen
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, maxLaenge)
    .replace(/-+$/, '');
}

/**
 * Hält eine Kalkulation dauerhaft fest (Grundlage für Auftrag und Angebot).
 * Alle Werte werden kopiert, damit spätere Änderungen an den Einstellungen
 * gespeicherte Vorgänge nicht verändern.
 */
function erstelleVorgang({ bauteile, preis, eingaben, einstellungen, bezeichnung, kunde = {}, jetzt = new Date(), id }) {
  // Kurzform mit nur einem Druckobjekt: eingaben enthält Bauteil und Preisanpassung zusammen
  if (eingaben) {
    bauteile = [{ ...eingaben, bezeichnung: bezeichnung || eingaben.bezeichnung || '' }];
    preis = { preisModus: eingaben.preisModus || 'rabatt', rabatt: eingaben.rabatt || 0, festpreis: eingaben.festpreis ?? null };
  }
  const r = berechneAngebot(bauteile, preis, einstellungen);

  const positionen = bauteile.map((b, i) => {
    const t = r.teile[i];
    const { bezeichnung: name, preisModus, rabatt, festpreis, ...werte } = b; // nur die Bauteilwerte
    return {
      bezeichnung: (name || '').trim(),
      filament: t.filament
        ? { name: t.filament.name, preisProGramm: t.preisProGramm }
        : { name: '–', preisProGramm: 0 },
      eingaben: werte,
      ergebnis: {
        materialkosten: t.materialkosten,
        maschinenkosten: t.maschinenkosten,
        konstruktionskosten: t.konstruktionskosten,
        selbstkosten: t.selbstkosten,
        listenpreis: t.listenpreis
      }
    };
  });

  return {
    id: id || 'v' + jetzt.getTime().toString(36) + Math.random().toString(36).slice(2, 6),
    erstelltAm: jetzt.toISOString(),
    bezeichnung: bauteilTitel(positionen),
    kunde: { name: (kunde.name || '').trim(), adresse: (kunde.adresse || '').trim() },
    positionen,
    preis: { preisModus: r.preisModus, rabatt: r.preisModus === 'rabatt' ? r.rabattProzent : 0,
      festpreis: r.preisModus === 'festpreis' ? r.endpreis : null, druckplatten: r.druckplatten },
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
      gewinnProzent: r.gewinnProzent
    }
  };
}

/** Titel aus den Bauteilnamen, z. B. „Halterung, Deckel“ (leer, wenn keins benannt ist). */
function bauteilTitel(positionen) {
  return positionen.map(p => p.bezeichnung).filter(Boolean).join(', ');
}

/**
 * Wandelt einen gespeicherten Vorgang aus der Zeit vor den Bauteilen
 * (ein Druckobjekt: eingaben + filament) in das neue Format um.
 * Vorgänge im neuen Format werden unverändert zurückgegeben.
 */
function normalisiereVorgang(v) {
  if (Array.isArray(v.positionen)) return v;
  const { eingaben: e = {}, filament, ...rest } = v;
  const { preisModus, rabatt, festpreis, ...werte } = e;
  const r = v.ergebnis || {};
  return {
    ...rest,
    positionen: [{
      bezeichnung: v.bezeichnung || '',
      filament: filament || { name: '–', preisProGramm: 0 },
      eingaben: werte,
      ergebnis: {
        materialkosten: r.materialkosten || 0,
        maschinenkosten: r.maschinenkosten || 0,
        konstruktionskosten: r.konstruktionskosten || 0,
        selbstkosten: r.selbstkosten || 0,
        listenpreis: r.listenpreis ?? (r.selbstkosten || 0) * (1 + (v.gewinnaufschlag || 0) / 100)
      }
    }],
    preis: { preisModus: preisModus || 'rabatt', rabatt: rabatt || 0, festpreis: festpreis ?? null }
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
  const v = normalisiereVorgang(vorgang);
  const faktor = 1 + v.gewinnaufschlag / 100;
  const mehrere = v.positionen.length > 1;

  // Eine Position je Bauteil (Material + Maschine inkl. Aufschlag)
  const druckPositionen = v.positionen.map((p, i) => {
    const e = p.eingaben;
    const n = e.stueckzahl;
    const druckAnteil = (p.ergebnis.materialkosten + p.ergebnis.maschinenkosten) * faktor;
    const einzelpreis = runde2(druckAnteil / n);
    const support = e.supportProStueck || 0;
    const purge = e.purgeProStueck || 0;
    const zusatz = [support > 0 ? 'Stützstrukturen' : '', purge > 0 ? 'Farbwechsel' : ''].filter(Boolean).join(' und ');
    return {
      druckAnteil,
      text: p.bezeichnung || (mehrere ? `Bauteil ${i + 1}` : '3D-Druck'),
      details: `3D-Druck in ${p.filament.name}, ` +
        `${formatZahl(e.masseProStueck + support + purge)} g Material${zusatz ? ` (inkl. ${zusatz})` : ''} und ` +
        `${formatDauer(e.druckStunden, e.druckMinuten)} Druckzeit je Stück`,
      menge: n,
      einheit: 'Stk.',
      einzelpreis,
      gesamt: runde2(einzelpreis * n)
    };
  });

  // Konstruktion aller Bauteile in einer Position zusammenfassen
  const mitKonstruktion = v.positionen.filter(p => p.ergebnis.konstruktionskosten > 0);
  const konstruktionAnteil = mitKonstruktion.reduce((s, p) => s + p.ergebnis.konstruktionskosten, 0) * faktor;

  // Bauteile ohne Druckkosten weglassen – außer es gäbe sonst gar keine Position
  let positionen = druckPositionen.filter(p => p.druckAnteil > 0);
  if (positionen.length === 0 && konstruktionAnteil === 0) positionen = druckPositionen;
  positionen = positionen.map(({ druckAnteil, ...p }) => p);

  if (konstruktionAnteil > 0) {
    const preis = runde2(konstruktionAnteil);
    const dauer = p => formatDauer(p.eingaben.konstruktionStunden, p.eingaben.konstruktionMinuten);
    positionen.push({
      text: 'Konstruktion / 3D-Modellierung',
      details: mehrere
        ? 'Einmalig: ' + mitKonstruktion.map(p => `${p.bezeichnung || 'Bauteil ' + (v.positionen.indexOf(p) + 1)} ${dauer(p)}`).join(', ')
        : `Einmalig, ${dauer(mitKonstruktion[0])}`,
      menge: 1,
      einheit: 'pausch.',
      einzelpreis: preis,
      gesamt: preis
    });
  }

  const zwischensumme = runde2(positionen.reduce((s, p) => s + p.gesamt, 0));
  const e = v.preis;

  // Festpreis: der Gesamtbetrag ist fest, die Differenz wird als Nachlass
  // (oder Zuschlag, falls der Festpreis höher ist) ausgewiesen.
  if (e.preisModus === 'festpreis') {
    const gesamt = runde2(e.festpreis);
    const rabatt = runde2(zwischensumme - gesamt);
    return { positionen, zwischensumme, rabattProzent: null, rabatt,
      rabattText: rabatt >= 0 ? 'Nachlass' : 'Zuschlag', gesamt };
  }

  const rabattProzent = e.rabatt;
  const rabatt = runde2(zwischensumme * rabattProzent / 100);
  return { positionen, zwischensumme, rabattProzent, rabatt,
    rabattText: `Rabatt (${formatProzent(rabattProzent)})`, gesamt: runde2(zwischensumme - rabatt) };
}

/**
 * Übernimmt die Änderungen an einem bestehenden Angebot.
 * Nummer, Erstellungsdatum, Status und Verknüpfung zum Auftrag bleiben erhalten.
 * neu: frisch berechneter Vorgang (erstelleVorgang) mit den geänderten Eingaben.
 */
function ueberarbeiteAngebot(alt, neu, { gueltigBis, absender, jetzt = new Date() }) {
  const angebot = {
    ...neu,
    id: alt.id,
    nummer: alt.nummer,
    erstelltAm: alt.erstelltAm,
    geaendertAm: jetzt.toISOString(),
    version: (alt.version || 1) + 1,   // jede Bearbeitung ergibt eine neue Version
    status: alt.status,
    gueltigBis,
    absender: { ...absender }
  };
  if (alt.auftragNummer) angebot.auftragNummer = alt.auftragNummer;
  angebot.summen = angebotsSummen(angebot);
  return angebot;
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
    angebote: daten.angebote,
    zaehler: daten.zaehler || {}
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

  if (quelle.maschinenModus !== undefined) {
    if (!['detailliert', 'pauschal'].includes(quelle.maschinenModus)) {
      throw new Error('Ungültiger Wert für „maschinenModus“ in der Datei.');
    }
    ergebnis.maschinenModus = quelle.maschinenModus;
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
    const neuesFormat = v && Array.isArray(v.positionen) && v.positionen.length > 0 &&
      v.positionen.every(p => p && p.eingaben && p.ergebnis && p.filament) && v.preis;
    const altesFormat = v && v.eingaben && typeof v.eingaben === 'object';
    const ok = v && typeof v === 'object' && typeof v.id === 'string' && typeof v.nummer === 'string' &&
      v.ergebnis && typeof v.ergebnis.endpreis === 'number' && (neuesFormat || altesFormat);
    if (!ok) throw new Error(`Eintrag ${i + 1} in „${name}“ ist unvollständig.`);
    const vorgang = normalisiereVorgang(v);   // ältere Einträge (ein Druckobjekt) ins Bauteil-Format bringen
    // Den früheren Status „Fertig“ gibt es nicht mehr – fertig heißt jetzt abgeschlossen
    if (vorgang.status === 'fertig') vorgang.status = 'abgeschlossen';
    return vorgang;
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
    // Eine BOM am Dateianfang (von manchen Editoren gespeichert) würde JSON.parse scheitern lassen
    daten = JSON.parse(String(text).replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new Error('Die Datei enthält kein gültiges JSON.');
  }
  if (!daten || typeof daten !== 'object') {
    throw new Error('Die Datei ist keine Datendatei des Preisrechners.');
  }
  return {
    einstellungen: pruefeEinstellungen(daten.einstellungen),
    auftraege: pruefeVorgaenge(daten.auftraege, 'auftraege'),
    angebote: pruefeVorgaenge(daten.angebote, 'angebote'),
    zaehler: pruefeZaehler(daten.zaehler)
  };
}

/** Zähler: nur Einträge wie „AN-2026“: 3 übernehmen, alles andere ignorieren. */
function pruefeZaehler(quelle) {
  const zaehler = {};
  if (quelle && typeof quelle === 'object') {
    for (const [schluessel, wert] of Object.entries(quelle)) {
      if (/^[A-Z]+-\d{4}$/.test(schluessel) && Number.isInteger(wert) && wert >= 0) zaehler[schluessel] = wert;
    }
  }
  return zaehler;
}
