/* =====================================================================
   3D-Druck Preisrechner
   Teil 1: reine Logik (ohne DOM) – wird auch von tests.html genutzt
   Teil 2: Oberfläche (läuft nur, wenn index.html geladen ist)
   ===================================================================== */

'use strict';

/* ---------------------------------------------------------------------
   Teil 1: Logik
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
    gewinnaufschlag: 30            // %
  };
}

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

/* Formatierung im deutschen Format */
const euroFormat = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const prozentFormat = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const kleinFormat = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 3, maximumFractionDigits: 4 });

function formatEuro(wert) { return euroFormat.format(wert); }
function formatProzent(wert) { return prozentFormat.format(wert) + ' %'; }
function formatEuroKlein(wert) { return kleinFormat.format(wert) + ' €'; }
/** Zahl für ein Eingabefeld (Komma statt Punkt). */
function formatEingabe(wert) { return String(wert).replace('.', ','); }

/* Prüfregeln der Einstellungen (Schlüssel = Feld in einstellungen und id im HTML) */
const EINSTELLUNG_REGELN = {
  stundensatzKonstruktion: { min: 0 },
  anschaffungspreis:       { min: 0 },
  lebensdauerStunden:      { minExklusiv: 0 },
  wartungProStunde:        { min: 0 },
  leistungWatt:            { min: 0 },
  strompreisProKWh:        { min: 0 },
  gewinnaufschlag:         { min: 0 }
};

/* Prüfregeln für Filamente */
const FILAMENT_REGELN = {
  spulengewicht: { minExklusiv: 0 },
  spulenpreis:   { min: 0 }
};

/* ---------- Datendatei: Format und Prüfung ---------- */

const DATEI_VERSION = 1;

/** Erzeugt den Inhalt der Datendatei (lesbares JSON). */
function erzeugeDateiInhalt(einstellungen, zeitpunkt = new Date()) {
  return JSON.stringify({
    app: '3D-Druck Preisrechner',
    version: DATEI_VERSION,
    gespeichertAm: zeitpunkt.toISOString(),
    einstellungen
  }, null, 2) + '\n';
}

/** Prüft, ob ein gelesener Wert eine gültige Zahl nach der Regel ist. */
function istGueltigeZahl(wert, regel) {
  return typeof wert === 'number' && Number.isFinite(wert) &&
    pruefeWert(String(wert), regel).fehler === '';
}

/**
 * Liest den Inhalt einer Datendatei und gibt geprüfte Einstellungen zurück.
 * Fehlende Werte werden mit Standardwerten ergänzt.
 * Wirft einen Fehler mit deutscher Meldung, wenn die Datei ungültig ist.
 */
function leseDateiInhalt(text) {
  let daten;
  try {
    daten = JSON.parse(text);
  } catch (e) {
    throw new Error('Die Datei enthält kein gültiges JSON.');
  }
  const quelle = daten && daten.einstellungen;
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


/* ---------------------------------------------------------------------
   Teil 2: Oberfläche
   --------------------------------------------------------------------- */

const SPEICHER_SCHLUESSEL = 'preisrechner3d.einstellungen';

/* Prüfregeln der Auftragsfelder */
const AUFTRAG_REGELN = {
  masse:               { min: 0 },
  druckStunden:        { min: 0 },
  druckMinuten:        { min: 0, max: 59 },
  konstruktionStunden: { min: 0 },
  konstruktionMinuten: { min: 0, max: 59 },
  stueckzahl:          { min: 1, ganzzahl: true, leer: 1 },
  rabatt:              { min: 0, max: 100 }
};

let einstellungen = null;

/* ---------- Speichern / Laden ---------- */

function ladeEinstellungen() {
  try {
    const roh = localStorage.getItem(SPEICHER_SCHLUESSEL);
    if (roh) {
      // Gespeicherte Werte über die Standardwerte legen (falls neue Felder dazukommen)
      return Object.assign(standardEinstellungen(), JSON.parse(roh));
    }
  } catch (e) {
    console.warn('Einstellungen konnten nicht geladen werden:', e);
  }
  return standardEinstellungen();
}

/** Zwischenspeicher im Browser (ohne Datei). */
function speichereImBrowser() {
  try {
    localStorage.setItem(SPEICHER_SCHLUESSEL, JSON.stringify(einstellungen));
  } catch (e) {
    console.warn('Einstellungen konnten nicht gespeichert werden:', e);
  }
}

/** Wird bei jeder Änderung aufgerufen: Browser-Speicher + Datendatei. */
function speichereEinstellungen() {
  speichereImBrowser();
  aenderungenSeitStart = true;
  planeDateiSpeichern();
}

/** Übernimmt komplett neue Einstellungen (z. B. aus einer Datei) und zeichnet alles neu. */
function uebernehmeEinstellungen(neu) {
  einstellungen = neu;
  speichereImBrowser();
  fuelleEinstellungsFelder();
  zeichneFilamentListe();
  zeichneFilamentAuswahl();
  aktualisiere();
}

/* ---------- Datendatei im Projektordner ----------
   Ein Browser darf nur in Dateien schreiben, die der Nutzer einmal selbst
   ausgewählt hat (File System Access API, Chrome/Edge). Die Auswahl wird in
   der IndexedDB gemerkt, damit die Datei beim nächsten Start wieder benutzt
   wird. Browser ohne diese Schnittstelle (Safari, Firefox) bekommen
   „Herunterladen“ und „Laden“ als Ersatz. */

const DATEI_NAME = 'preisrechner-daten.json';
const DATEI_TYPEN = [{ description: 'Preisrechner-Daten', accept: { 'application/json': ['.json'] } }];
const DATEI_API = typeof window !== 'undefined' && 'showSaveFilePicker' in window;

let dateiHandle = null;          // ausgewählte Datei
let dateiBerechtigt = false;     // Schreibzugriff erteilt?
let aenderungenSeitStart = false;
let speicherTimer = null;

/* Kleine Helfer für die IndexedDB (dort lässt sich der Datei-Verweis speichern) */
function idbAnfrage(modus, aktion) {
  return new Promise((resolve, reject) => {
    // Sicherheitsnetz: nie endlos warten, falls die IndexedDB nicht antwortet
    setTimeout(() => reject(new Error('IndexedDB antwortet nicht.')), 3000);
    const oeffnen = indexedDB.open('preisrechner3d', 1);
    oeffnen.onupgradeneeded = () => oeffnen.result.createObjectStore('verweise');
    oeffnen.onerror = () => reject(oeffnen.error);
    oeffnen.onsuccess = () => {
      const db = oeffnen.result;
      const anfrage = aktion(db.transaction('verweise', modus).objectStore('verweise'));
      anfrage.onsuccess = () => { resolve(anfrage.result); db.close(); };
      anfrage.onerror = () => { reject(anfrage.error); db.close(); };
    };
  });
}
const idbHole = key => idbAnfrage('readonly', s => s.get(key));
const idbSetze = (key, wert) => idbAnfrage('readwrite', s => s.put(wert, key));
const idbLoesche = key => idbAnfrage('readwrite', s => s.delete(key));

/** Zeigt den Speicherstatus an. art: 'ok' | 'warnung' | 'fehler' | '' */
function zeigeDateiStatus(text, art = '') {
  const status = elem('datei-status');
  status.textContent = text;
  status.className = 'datei-status' + (art ? ' st-' + art : '');

  const verbunden = !!dateiHandle;
  elem('datei-neu').hidden = !DATEI_API;
  elem('datei-oeffnen').hidden = !DATEI_API;
  elem('datei-verbinden').hidden = !(verbunden && !dateiBerechtigt);
  elem('datei-trennen').hidden = !verbunden;
  elem('datei-export').hidden = DATEI_API;
  elem('datei-import').hidden = DATEI_API;
}

function uhrzeit() {
  return new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/** Speichert kurz nach der letzten Änderung (nicht bei jedem Tastendruck einzeln). */
function planeDateiSpeichern() {
  if (!dateiHandle || !dateiBerechtigt) return;
  clearTimeout(speicherTimer);
  zeigeDateiStatus(`Speichere in „${dateiHandle.name}“ …`, 'ok');
  speicherTimer = setTimeout(schreibeDatei, 400);
}

async function schreibeDatei() {
  if (!dateiHandle || !dateiBerechtigt) return;
  try {
    const schreiber = await dateiHandle.createWritable();
    await schreiber.write(erzeugeDateiInhalt(einstellungen));
    await schreiber.close();
    zeigeDateiStatus(`Gespeichert in „${dateiHandle.name}“ um ${uhrzeit()}`, 'ok');
  } catch (e) {
    console.error(e);
    zeigeDateiStatus(`Speichern in „${dateiHandle.name}“ fehlgeschlagen: ${e.message}`, 'fehler');
  }
}

async function leseVerbundeneDatei() {
  const datei = await dateiHandle.getFile();
  return leseDateiInhalt(await datei.text());
}

/**
 * Verbindet eine Datei. laden = true: Inhalt der Datei übernehmen,
 * sonst die aktuellen Einstellungen hineinschreiben.
 */
async function verbindeDatei(handle, laden) {
  if (await handle.requestPermission({ mode: 'readwrite' }) !== 'granted') {
    zeigeDateiStatus('Kein Schreibzugriff auf die Datei erteilt.', 'fehler');
    return;
  }
  // Erst prüfen, dann verbinden – eine fremde Datei wird so nicht überschrieben
  const neu = laden ? leseDateiInhalt(await (await handle.getFile()).text()) : null;

  dateiHandle = handle;
  dateiBerechtigt = true;
  await idbSetze('datei', handle).catch(e => console.warn('Datei-Verweis nicht gemerkt:', e));
  if (neu) uebernehmeEinstellungen(neu);
  await schreibeDatei();
}

async function dateiNeuAnlegen() {
  try {
    const handle = await window.showSaveFilePicker({ suggestedName: DATEI_NAME, types: DATEI_TYPEN, id: 'preisrechner' });
    await verbindeDatei(handle, false);
  } catch (e) {
    if (e.name !== 'AbortError') zeigeDateiStatus(e.message, 'fehler');
  }
}

async function dateiOeffnen() {
  try {
    const [handle] = await window.showOpenFilePicker({ types: DATEI_TYPEN, id: 'preisrechner', multiple: false });
    await verbindeDatei(handle, true);
  } catch (e) {
    if (e.name !== 'AbortError') zeigeDateiStatus('Datei konnte nicht geladen werden: ' + e.message, 'fehler');
  }
}

/** Nach einem Neustart des Browsers muss der Zugriff per Klick bestätigt werden. */
async function dateiWiederVerbinden() {
  try {
    if (await dateiHandle.requestPermission({ mode: 'readwrite' }) !== 'granted') {
      zeigeDateiStatus('Zugriff wurde nicht erteilt.', 'warnung');
      return;
    }
    dateiBerechtigt = true;
    if (aenderungenSeitStart) {
      // In der Zwischenzeit wurde etwas geändert → diese Änderungen sichern
      await schreibeDatei();
    } else {
      uebernehmeEinstellungen(await leseVerbundeneDatei());
      zeigeDateiStatus(`Geladen aus „${dateiHandle.name}“ um ${uhrzeit()}`, 'ok');
    }
  } catch (e) {
    zeigeDateiStatus('Datei nicht erreichbar (verschoben oder gelöscht?): ' + e.message, 'fehler');
  }
}

async function dateiTrennen() {
  if (!confirm('Verbindung zur Datendatei trennen? Die Datei selbst bleibt erhalten.')) return;
  clearTimeout(speicherTimer);
  dateiHandle = null;
  dateiBerechtigt = false;
  await idbLoesche('datei').catch(() => {});
  zeigeDateiStatus('Keine Datendatei verbunden. Die Daten liegen nur im Browser.', 'warnung');
}

/* Ersatz für Safari/Firefox: Datei herunterladen bzw. hochladen */
function dateiExportieren() {
  const blob = new Blob([erzeugeDateiInhalt(einstellungen)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = DATEI_NAME;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  zeigeDateiStatus(`„${DATEI_NAME}“ heruntergeladen. Bitte in den Projektordner verschieben.`, 'ok');
}

async function dateiImportieren(datei) {
  try {
    uebernehmeEinstellungen(leseDateiInhalt(await datei.text()));
    zeigeDateiStatus(`Daten aus „${datei.name}“ geladen um ${uhrzeit()}`, 'ok');
  } catch (e) {
    zeigeDateiStatus('Datei konnte nicht geladen werden: ' + e.message, 'fehler');
  }
}

/** Beim Start: gemerkte Datei wieder verwenden. */
async function starteDateiAnbindung() {
  if (!DATEI_API) {
    zeigeDateiStatus('Dieser Browser kann nicht direkt in eine Datei speichern (nur Chrome/Edge). ' +
      'Nutzen Sie „Daten herunterladen“ und „Daten laden“.', 'warnung');
    return;
  }
  const handle = await idbHole('datei').catch(() => null);
  if (!handle) {
    zeigeDateiStatus(`Noch keine Datendatei verbunden. Legen Sie „${DATEI_NAME}“ im Projektordner an.`, 'warnung');
    return;
  }
  dateiHandle = handle;
  if (await handle.queryPermission({ mode: 'readwrite' }) === 'granted') {
    dateiBerechtigt = true;
    try {
      uebernehmeEinstellungen(await leseVerbundeneDatei());
      zeigeDateiStatus(`Geladen aus „${handle.name}“ um ${uhrzeit()}`, 'ok');
    } catch (e) {
      dateiBerechtigt = false;
      zeigeDateiStatus(`„${handle.name}“ konnte nicht gelesen werden: ${e.message}`, 'fehler');
    }
  } else {
    zeigeDateiStatus(`Datendatei „${handle.name}“: Bitte Zugriff bestätigen.`, 'warnung');
  }
}

/* ---------- Fehleranzeige an Feldern ---------- */

/**
 * Markiert ein Eingabefeld als (un)gültig. Mehrere Felder in einem
 * .feld-Block teilen sich eine Fehlerzeile.
 */
function setzeFehler(input, fehler) {
  input.classList.toggle('ungueltig', fehler !== '');
  input.setAttribute('aria-invalid', fehler !== '' ? 'true' : 'false');
  input.dataset.fehler = fehler;
  const block = input.closest('.feld, .filament-zeile');
  const ausgabe = block && block.querySelector('.fehler');
  if (!ausgabe) return;
  const meldungen = [...block.querySelectorAll('input')]
    .map(i => i.dataset.fehler)
    .filter(Boolean);
  ausgabe.textContent = [...new Set(meldungen)].join(' ');
}

function pruefeInput(input, regel) {
  const ergebnis = pruefeWert(input.value, regel);
  setzeFehler(input, ergebnis.fehler);
  return ergebnis;
}

/* ---------- Auftrag ---------- */

const elem = id => document.getElementById(id);

/** Liest den Auftrag aus dem Formular. Gibt null zurück, wenn etwas ungültig ist. */
function leseAuftrag() {
  let gueltig = true;
  const werte = {};
  for (const [id, regel] of Object.entries(AUFTRAG_REGELN)) {
    const { wert, fehler } = pruefeInput(elem(id), regel);
    if (fehler) gueltig = false;
    werte[id] = wert;
  }
  if (!gueltig) return null;
  return {
    filamentId: elem('filament').value,
    masseProStueck: werte.masse,
    druckStunden: werte.druckStunden,
    druckMinuten: werte.druckMinuten,
    konstruktionStunden: werte.konstruktionStunden,
    konstruktionMinuten: werte.konstruktionMinuten,
    stueckzahl: werte.stueckzahl,
    rabatt: werte.rabatt
  };
}

function leereAuftrag() {
  elem('bezeichnung').value = '';
  for (const id of ['masse', 'druckStunden', 'druckMinuten', 'konstruktionStunden', 'konstruktionMinuten']) {
    elem(id).value = '';
  }
  elem('stueckzahl').value = '1';
  elem('rabatt').value = '0';
  aktualisiere();
  elem('bezeichnung').focus();
}

/* ---------- Filament-Dropdown ---------- */

function zeichneFilamentAuswahl() {
  const select = elem('filament');
  const vorher = select.value;
  select.innerHTML = '';
  for (const f of einstellungen.filamente) {
    const option = document.createElement('option');
    option.value = f.id;
    option.textContent = f.name || '(ohne Namen)';
    select.appendChild(option);
  }
  if (einstellungen.filamente.some(f => f.id === vorher)) select.value = vorher;

  const keine = einstellungen.filamente.length === 0;
  select.disabled = keine;
  elem('kein-filament').hidden = !keine;
  zeigePreisProGramm();
}

function zeigePreisProGramm() {
  const f = einstellungen.filamente.find(x => x.id === elem('filament').value);
  elem('preis-pro-gramm').textContent = f ? formatEuroKlein(preisProGramm(f)) + '/g' : '';
}

/* ---------- Auswertung ---------- */

function setzeText(id, text) { elem(id).textContent = text; }

function aktualisiere() {
  zeigePreisProGramm();
  setzeText('r-bezeichnung', elem('bezeichnung').value.trim());
  const auftrag = leseAuftrag();
  const auswertung = elem('auswertung');
  const hinweis = elem('auswertung-hinweis');

  let meldung = '';
  if (einstellungen.filamente.length === 0) meldung = 'Bitte zuerst in den Einstellungen ein Filament anlegen.';
  else if (!auftrag) meldung = 'Bitte die rot markierten Eingaben korrigieren.';
  else if (!einstellungenGueltig) meldung = 'Bitte die rot markierten Einstellungen korrigieren.';

  if (meldung) {
    auswertung.classList.add('inaktiv');
    hinweis.textContent = meldung;
    hinweis.hidden = false;
    elem('warnung').hidden = true;
    auswertung.classList.remove('negativ');
    for (const el of auswertung.querySelectorAll('[data-wert]')) el.textContent = '–';
    return;
  }

  auswertung.classList.remove('inaktiv');
  hinweis.hidden = true;

  const r = berechnePreis(auftrag, einstellungen);

  setzeText('r-material', formatEuro(r.materialkosten));
  setzeText('r-maschine', formatEuro(r.maschinenkosten));
  setzeText('r-abnutzung', formatEuro(r.maschinenAbnutzung));
  setzeText('r-wartung', formatEuro(r.maschinenWartung));
  setzeText('r-strom', formatEuro(r.maschinenStrom));
  setzeText('r-konstruktion', formatEuro(r.konstruktionskosten));
  setzeText('r-selbstkosten', formatEuro(r.selbstkosten));
  setzeText('r-aufschlag', formatProzent(einstellungen.gewinnaufschlag));
  setzeText('r-listenpreis', formatEuro(r.listenpreis));
  setzeText('r-rabatt-prozent', formatProzent(r.rabattProzent));
  setzeText('r-rabatt', '− ' + formatEuro(r.rabattBetrag));
  setzeText('r-endpreis', formatEuro(r.endpreis));
  setzeText('r-endpreis-zeile', formatEuro(r.endpreis));
  setzeText('r-stueck', formatEuro(r.preisProStueck));
  setzeText('r-stueckzahl', String(auftrag.stueckzahl));
  setzeText('r-gewinn', formatEuro(r.gewinn));
  setzeText('r-gewinn-prozent', formatProzent(r.gewinnProzent));

  auswertung.classList.toggle('negativ', r.unterSelbstkosten);
  elem('warnung').hidden = !r.unterSelbstkosten;
}

/* ---------- Einstellungen ---------- */

let einstellungenGueltig = true;

function fuelleEinstellungsFelder() {
  for (const key of Object.keys(EINSTELLUNG_REGELN)) {
    elem(key).value = formatEingabe(einstellungen[key]);
    setzeFehler(elem(key), '');
  }
  einstellungenGueltig = true;
  zeigeMaschinenstundensatz();
}

function onEinstellungGeaendert() {
  let gueltig = true;
  const neu = {};
  for (const [key, regel] of Object.entries(EINSTELLUNG_REGELN)) {
    const { wert, fehler } = pruefeInput(elem(key), regel);
    if (fehler) gueltig = false;
    else neu[key] = wert;
  }
  einstellungenGueltig = gueltig;
  if (gueltig) {
    Object.assign(einstellungen, neu);
    speichereEinstellungen();
    zeigeMaschinenstundensatz();
  }
  aktualisiere();
}

function zeigeMaschinenstundensatz() {
  const s = berechneMaschinenstundensatz(einstellungen);
  setzeText('ms-abnutzung', formatEuroKlein(s.abnutzung) + '/h');
  setzeText('ms-wartung', formatEuroKlein(s.wartung) + '/h');
  setzeText('ms-strom', formatEuroKlein(s.strom) + '/h');
  setzeText('ms-gesamt', formatEuroKlein(s.gesamt) + '/h');
}

/* ---------- Filamentverwaltung ---------- */

function neueFilamentId() {
  return 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function zeichneFilamentListe() {
  const liste = elem('filament-liste');
  liste.innerHTML = '';
  const vorlage = elem('filament-vorlage');

  for (const f of einstellungen.filamente) {
    const zeile = vorlage.content.firstElementChild.cloneNode(true);
    const name = zeile.querySelector('[data-feld="name"]');
    const gewicht = zeile.querySelector('[data-feld="spulengewicht"]');
    const preis = zeile.querySelector('[data-feld="spulenpreis"]');
    const proGramm = zeile.querySelector('[data-feld="proGramm"]');

    name.value = f.name;
    gewicht.value = formatEingabe(f.spulengewicht);
    preis.value = formatEingabe(f.spulenpreis);
    proGramm.textContent = formatEuroKlein(preisProGramm(f));

    // Änderungen sofort prüfen, speichern und neu berechnen
    zeile.addEventListener('input', () => {
      const nameFehler = name.value.trim() === '' ? 'Bitte einen Namen angeben.' : '';
      setzeFehler(name, nameFehler);
      const g = pruefeInput(gewicht, FILAMENT_REGELN.spulengewicht);
      const p = pruefeInput(preis, FILAMENT_REGELN.spulenpreis);
      if (nameFehler || g.fehler || p.fehler) return; // ungültig → nicht speichern

      f.name = name.value.trim();
      f.spulengewicht = g.wert;
      f.spulenpreis = p.wert;
      proGramm.textContent = formatEuroKlein(preisProGramm(f));
      speichereEinstellungen();
      zeichneFilamentAuswahl();
      aktualisiere();
    });

    zeile.querySelector('.loeschen').addEventListener('click', () => {
      if (!confirm(`Filament „${f.name}“ wirklich löschen?`)) return;
      einstellungen.filamente = einstellungen.filamente.filter(x => x !== f);
      speichereEinstellungen();
      zeichneFilamentListe();
      zeichneFilamentAuswahl();
      aktualisiere();
    });

    liste.appendChild(zeile);
  }
}

function filamentHinzufuegen() {
  einstellungen.filamente.push({
    id: neueFilamentId(),
    name: 'Neues Filament',
    spulengewicht: 1000,
    spulenpreis: 20
  });
  speichereEinstellungen();
  zeichneFilamentListe();
  zeichneFilamentAuswahl();
  aktualisiere();
  // Namensfeld des neuen Filaments direkt zum Bearbeiten markieren
  const namen = elem('filament-liste').querySelectorAll('[data-feld="name"]');
  const letztes = namen[namen.length - 1];
  letztes.focus();
  letztes.select();
}

function aufStandardZuruecksetzen() {
  if (!confirm('Alle Einstellungen und Filamente auf die Standardwerte zurücksetzen?')) return;
  einstellungen = standardEinstellungen();
  speichereEinstellungen();
  fuelleEinstellungsFelder();
  zeichneFilamentListe();
  zeichneFilamentAuswahl();
  aktualisiere();
}

/* ---------- Start ---------- */

function starteApp() {
  einstellungen = ladeEinstellungen();

  fuelleEinstellungsFelder();
  zeichneFilamentListe();
  zeichneFilamentAuswahl();

  elem('auftrag-form').addEventListener('input', aktualisiere);
  elem('auftrag-form').addEventListener('change', aktualisiere);
  elem('auftrag-form').addEventListener('submit', e => e.preventDefault());
  elem('neuer-auftrag').addEventListener('click', leereAuftrag);

  for (const key of Object.keys(EINSTELLUNG_REGELN)) {
    elem(key).addEventListener('input', onEinstellungGeaendert);
  }
  elem('filament-hinzufuegen').addEventListener('click', filamentHinzufuegen);
  elem('zuruecksetzen').addEventListener('click', aufStandardZuruecksetzen);
  elem('zum-filament-anlegen').addEventListener('click', () => {
    elem('einstellungen').open = true;
    filamentHinzufuegen();
  });

  // Datendatei
  elem('datei-neu').addEventListener('click', dateiNeuAnlegen);
  elem('datei-oeffnen').addEventListener('click', dateiOeffnen);
  elem('datei-verbinden').addEventListener('click', dateiWiederVerbinden);
  elem('datei-trennen').addEventListener('click', dateiTrennen);
  elem('datei-export').addEventListener('click', dateiExportieren);
  elem('datei-import').addEventListener('click', () => elem('datei-import-input').click());
  elem('datei-import-input').addEventListener('change', e => {
    const datei = e.target.files[0];
    if (datei) dateiImportieren(datei);
    e.target.value = ''; // gleiche Datei erneut wählbar
  });

  aktualisiere();
  starteDateiAnbindung();
}

// Die Oberfläche nur starten, wenn wir in index.html sind (nicht in tests.html)
if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => {
    if (document.getElementById('auftrag-form')) starteApp();
  });
}
