/* =====================================================================
   3D-Druck Preisrechner – Oberfläche
   Benötigt script.js (Logik) und pdf.js (Angebots-PDF).
   Die App besteht aus einer HTML-Seite; die „Seiten“ werden über die
   Adresse (#/kalkulation, #/auftraege, …) umgeschaltet. So bleibt der
   Zugriff auf die Datendatei beim Seitenwechsel erhalten.
   ===================================================================== */

'use strict';

/* ---------------------------------------------------------------------
   Zustand
   --------------------------------------------------------------------- */

const SPEICHER_SCHLUESSEL = 'preisrechner3d.daten';
const ALTER_SCHLUESSEL = 'preisrechner3d.einstellungen'; // Version 1: nur Einstellungen

let daten = standardDaten();          // { einstellungen, auftraege, angebote }
let einstellungenGueltig = true;      // alle Einstellungsfelder gültig?
let aktuelleKalkulation = null;       // { bauteile, preis, ergebnis } der gültigen Kalkulation
let bauteile = [];                    // Rohwerte (Texte aus den Feldern) je Bauteil
let aktivesBauteil = 0;               // Index des Bauteils, das gerade im Formular steht
let dialogArt = 'auftrag';            // 'auftrag' | 'angebot'
let bearbeitung = null;               // { id } des Angebots, das gerade bearbeitet wird
let letzterEndpreis = null;           // zum Vorausfüllen des Festpreises

/* ---------------------------------------------------------------------
   Kleine Helfer
   --------------------------------------------------------------------- */

const elem = id => document.getElementById(id);
function setzeText(id, text) { elem(id).textContent = text; }

/** Erzeugt ein DOM-Element. Texte werden immer als Text (nicht als HTML) eingefügt. */
function h(tag, attrs = {}, ...kinder) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kind of kinder.flat()) {
    if (kind == null || kind === false || kind === '') continue;
    el.append(kind instanceof Node ? kind : String(kind));
  }
  return el;
}

/** Definitionsliste aus [Begriff, Wert, Klasse]-Zeilen. */
function dlListe(zeilen, klasse = 'posten') {
  return h('dl', { class: klasse }, zeilen.filter(Boolean).map(([dt, dd, k]) =>
    h('div', { class: k }, h('dt', {}, dt), h('dd', {}, dd))));
}

let toastTimer = null;
/** Kurze Rückmeldung unten im Bild, optional mit Link. */
function zeigeToast(text, link) {
  const toast = elem('toast');
  toast.replaceChildren(h('span', { text }), link ? h('a', { href: link.href, text: link.text }) : '');
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 6000);
}

/* ---------------------------------------------------------------------
   Fehleranzeige an Feldern
   --------------------------------------------------------------------- */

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
  const meldungen = [...block.querySelectorAll('input')].map(i => i.dataset.fehler).filter(Boolean);
  ausgabe.textContent = [...new Set(meldungen)].join(' ');
}

function pruefeInput(input, regel) {
  const ergebnis = pruefeWert(input.value, regel);
  setzeFehler(input, ergebnis.fehler);
  return ergebnis;
}

/* ---------------------------------------------------------------------
   Speichern / Laden
   --------------------------------------------------------------------- */

/** Gibt es in diesem Browser schon gespeicherte Daten? (Dann werden sie nie ungefragt ersetzt.) */
function hatLokaleDaten() {
  try {
    return !!(localStorage.getItem(SPEICHER_SCHLUESSEL) || localStorage.getItem(ALTER_SCHLUESSEL));
  } catch (e) {
    return false;
  }
}

function ladeDaten() {
  try {
    const roh = localStorage.getItem(SPEICHER_SCHLUESSEL);
    if (roh) return leseDateiInhalt(roh);
    // Übernahme aus Version 1 (nur Einstellungen gespeichert)
    const alt = localStorage.getItem(ALTER_SCHLUESSEL);
    if (alt) return leseDateiInhalt(JSON.stringify({ einstellungen: JSON.parse(alt) }));
  } catch (e) {
    console.warn('Gespeicherte Daten konnten nicht geladen werden:', e);
  }
  return standardDaten();
}

/** Zwischenspeicher im Browser. */
function speichereImBrowser() {
  try {
    localStorage.setItem(SPEICHER_SCHLUESSEL, JSON.stringify(daten));
    localStorage.removeItem(ALTER_SCHLUESSEL);
  } catch (e) {
    console.warn('Daten konnten nicht im Browser gespeichert werden:', e);
  }
}

/** Wird bei jeder Änderung aufgerufen: Browser-Speicher + Datendatei. */
function speichereDaten() {
  speichereImBrowser();
  aenderungenSeitStart = true;
  planeDateiSpeichern();
  aktualisiereZaehler();
}

/**
 * Übernimmt einen komplett neuen Datenbestand (z. B. aus einer Datei) und zeichnet alles neu.
 * Die Seite bleibt dabei an ihrer Stelle stehen (kein Sprung nach oben), damit
 * Rückmeldungen wie „Daten geladen“ sichtbar bleiben.
 */
function uebernehmeDaten(neu) {
  daten = neu;
  speichereImBrowser();
  fuelleEinstellungsFelder();
  zeichneFilamentListe();
  zeichneFilamentAuswahl();
  if (bauteile.length) ladeBauteilInForm();   // Filament des aktiven Bauteils evtl. nicht mehr vorhanden
  zeigeBearbeitung();                         // bearbeitetes Angebot evtl. nicht mehr vorhanden
  aktualisiere();
  aktualisiereZaehler();
  zeigeRoute({ scrollen: false });
}

/** Kurzbeschreibung eines Datenbestands für Rückfragen und Meldungen. */
function datenUmfang(d) {
  return `${d.einstellungen.filamente.length} Filamente, ${d.auftraege.length} Aufträge, ${d.angebote.length} Angebote`;
}

/**
 * Ersetzt die Browser-Daten nach Rückfrage durch `neu` (Import oder Vorlage).
 * `texte(umfang)` liefert { frage, status, toast }.
 */
function ersetzeDatenNachRueckfrage(neu, texte) {
  const t = texte(datenUmfang(neu));
  if (!confirm(t.frage)) return;
  uebernehmeDaten(neu);
  aenderungenSeitStart = true;
  planeDateiSpeichern();   // falls eine Datendatei verbunden ist, auch dort übernehmen
  zeigeDateiStatus(t.status, 'ok', navigationsStatus());
  zeigeToast(t.toast);
}

/** Ladefehler gut sichtbar melden (nicht nur in der Statuszeile unten). */
function meldeLadefehler(status, toast) {
  zeigeDateiStatus(status, 'fehler', 'Ladefehler');
  zeigeToast(toast);
}

/* ---------- Vorlage vom Server (preisrechner-daten.json neben index.html) ---------- */

/* Relativer Pfad: funktioniert, egal ob die App im Hauptverzeichnis oder in einem Unterordner liegt */
const VORLAGE_URL = 'preisrechner-daten.json';

/** Lädt die Vorlage vom Server und prüft sie wie einen Import. Wirft bei Problemen einen Fehler. */
async function holeVorlage() {
  const antwort = await fetch(VORLAGE_URL, { cache: 'no-store' });
  if (!antwort.ok) throw new Error(`Der Server antwortet mit Status ${antwort.status}.`);
  return leseDateiInhalt(await antwort.text());
}

/**
 * Beim allerersten Start (noch keine Daten im Browser): Vorlage still übernehmen.
 * Klappt das nicht (z. B. per file:// geöffnet), bleiben die Standardwerte – ohne Meldung.
 */
async function ladeVorlageBeimStart() {
  try {
    const neu = await holeVorlage();
    // Inzwischen etwas geändert, eine Datendatei geladen oder Daten gespeichert? Dann nichts überschreiben.
    if (hatLokaleDaten() || aenderungenSeitStart || dateiHandle) return;
    uebernehmeDaten(neu);
    console.info('Startdaten aus', VORLAGE_URL, 'übernommen.');
  } catch (e) {
    console.info('Keine Vorlage vom Server – es gelten die Standardwerte.', e.message);
  }
}

/** Knopf „Vorlage vom Server laden“: ersetzt die Browser-Daten nach Rückfrage. */
async function vorlageVomServerLaden() {
  let neu;
  try {
    neu = await holeVorlage();
  } catch (e) {
    const hinweis = location.protocol === 'file:'
      ? 'Das geht nur, wenn die App über den Webserver geöffnet ist.'
      : e.message;
    const text = 'Vorlage konnte nicht geladen werden. ' + hinweis;
    meldeLadefehler(text, text);
    return;
  }
  ersetzeDatenNachRueckfrage(neu, umfang => ({
    frage: `Vorlage vom Server: ${umfang}.\n\n` +
      'Alle Daten in diesem Browser (Einstellungen, Filamente, Aufträge und Angebote) werden dadurch ersetzt.\n' +
      'Tipp: Vorher mit „Daten herunterladen“ sichern.\n\nJetzt ersetzen?',
    status: `Vorlage vom Server übernommen um ${uhrzeit()} (${umfang}).`,
    toast: `Vorlage vom Server übernommen: ${umfang}.`
  }));
}

/* ---------------------------------------------------------------------
   Kalkulation
   --------------------------------------------------------------------- */

/* ---------- Bauteile ----------
   Jedes Bauteil wird als Satz von Feldtexten gespeichert (genau wie im Formular).
   Das Formular zeigt immer das aktive Bauteil; beim Reiterwechsel werden die
   Werte zwischen Formular und Liste ausgetauscht. */

/* Formularfelder, die zu einem Bauteil gehören (= ids im HTML) */
const BAUTEIL_FELDER = ['bezeichnung', 'filament', 'masse', 'support', 'purge',
  'druckStunden', 'druckMinuten', 'konstruktionStunden', 'konstruktionMinuten', 'stueckzahl'];
/* davon die Zahlenfelder (Prüfregeln aus AUFTRAG_REGELN) */
const BAUTEIL_ZAHLEN = BAUTEIL_FELDER.filter(id => AUFTRAG_REGELN[id]);

function neuesBauteil(filamentId) {
  const b = Object.fromEntries(BAUTEIL_FELDER.map(id => [id, '']));
  b.filament = filamentId || (daten.einstellungen.filamente[0] || {}).id || '';
  b.stueckzahl = '1';
  return b;
}

function speichereFormInBauteil() {
  const b = bauteile[aktivesBauteil];
  if (b) for (const id of BAUTEIL_FELDER) b[id] = elem(id).value;
}

function ladeBauteilInForm() {
  const b = bauteile[aktivesBauteil];
  for (const id of BAUTEIL_FELDER) elem(id).value = b[id];
  // Filament gibt es nicht mehr → erstes vorhandenes wählen
  if (elem('filament').value !== b.filament) {
    elem('filament').selectedIndex = 0;
    b.filament = elem('filament').value;
  }
}

/** Prüft ein Bauteil (Rohwerte) und gibt die Zahlenwerte zurück – oder null, wenn etwas ungültig ist. */
function parseBauteil(roh) {
  const w = {};
  for (const id of BAUTEIL_ZAHLEN) {
    const { wert, fehler } = pruefeWert(roh[id], AUFTRAG_REGELN[id]);
    if (fehler) return null;
    w[id] = wert;
  }
  if (!daten.einstellungen.filamente.some(f => f.id === roh.filament)) return null;
  return {
    bezeichnung: roh.bezeichnung.trim(),
    filamentId: roh.filament,
    masseProStueck: w.masse,
    supportProStueck: w.support,
    purgeProStueck: w.purge,
    druckStunden: w.druckStunden,
    druckMinuten: w.druckMinuten,
    konstruktionStunden: w.konstruktionStunden,
    konstruktionMinuten: w.konstruktionMinuten,
    stueckzahl: w.stueckzahl
  };
}

/** Liest alle Bauteile. Fehler werden am aktiven Bauteil direkt an den Feldern angezeigt. */
function leseBauteile() {
  for (const id of BAUTEIL_ZAHLEN) pruefeInput(elem(id), AUFTRAG_REGELN[id]);
  const teile = [];
  const ungueltig = new Set();
  bauteile.forEach((roh, i) => {
    const t = parseBauteil(roh);
    if (t) teile.push(t); else ungueltig.add(i);
  });
  return { teile, ungueltig };
}

/** Liest Rabatt bzw. Festpreis (gilt für alle Bauteile). Null, wenn ungültig. */
function lesePreis() {
  const modus = preisModus();
  const inaktiv = modus === 'festpreis' ? 'rabatt' : 'festpreis';
  setzeFehler(elem(inaktiv), '');
  const { wert, fehler } = pruefeInput(elem(modus), AUFTRAG_REGELN[modus]);
  if (fehler) return null;
  // Druckplatten zählen nur bei der Maschinenpauschale (sonst ist das Feld ausgeblendet)
  let druckplatten = 1;
  if (daten.einstellungen.maschinenModus === 'pauschal') {
    const platten = pruefeInput(elem('druckplatten'), AUFTRAG_REGELN.druckplatten);
    if (platten.fehler) return null;
    druckplatten = platten.wert;
  }
  return { preisModus: modus, rabatt: modus === 'rabatt' ? wert : 0, festpreis: modus === 'festpreis' ? wert : null, druckplatten };
}

const bauteilName = (b, i) => (b.bezeichnung || '').trim() || `Bauteil ${i + 1}`;

/** Reiterleiste: ein Reiter je Bauteil (rot, wenn ungültig) und „+ Bauteil“. */
function zeichneBauteilTabs(ungueltig = new Set()) {
  elem('bauteil-tabs').replaceChildren(
    ...bauteile.map((b, i) => h('button', {
      type: 'button',
      role: 'tab',
      class: 'bauteil-tab' + (i === aktivesBauteil ? ' aktiv' : '') + (ungueltig.has(i) ? ' ungueltig' : ''),
      'aria-selected': String(i === aktivesBauteil),
      title: ungueltig.has(i) ? 'Dieses Bauteil enthält ungültige Werte' : null,
      onclick: () => wechsleBauteil(i)
    }, h('span', { class: 'tab-nr', text: String(i + 1) }), h('span', { class: 'tab-name', text: bauteilName(b, i) }))),
    h('button', { type: 'button', class: 'bauteil-tab neu', text: '+ Bauteil', onclick: bauteilHinzufuegen })
  );
  elem('bauteil-entfernen').hidden = bauteile.length < 2;
}

function wechsleBauteil(i) {
  if (i === aktivesBauteil) return;
  speichereFormInBauteil();
  aktivesBauteil = i;
  ladeBauteilInForm();
  aktualisiere();
}

function bauteilHinzufuegen() {
  speichereFormInBauteil();
  // Neues Bauteil übernimmt das Filament des aktuellen (oft gleich)
  bauteile.push(neuesBauteil(elem('filament').value));
  aktivesBauteil = bauteile.length - 1;
  ladeBauteilInForm();
  aktualisiere();
  elem('bezeichnung').focus();
}

function bauteilEntfernen() {
  if (bauteile.length < 2) return;
  speichereFormInBauteil();
  const name = bauteilName(bauteile[aktivesBauteil], aktivesBauteil);
  if (!confirm(`„${name}“ aus der Kalkulation entfernen?`)) return;
  bauteile.splice(aktivesBauteil, 1);
  aktivesBauteil = Math.min(aktivesBauteil, bauteile.length - 1);
  ladeBauteilInForm();
  aktualisiere();
}

/** 'rabatt' oder 'festpreis' */
function preisModus() {
  const gewaehlt = document.querySelector('input[name="preisModus"]:checked');
  return gewaehlt ? gewaehlt.value : 'rabatt';
}

function setzePreisModus(modus) {
  for (const radio of document.querySelectorAll('input[name="preisModus"]')) radio.checked = radio.value === modus;
  zeigePreisModus();
}

/** Zeigt je nach Modus das Rabatt- oder das Festpreisfeld. */
function zeigePreisModus() {
  const modus = preisModus();
  for (const el of document.querySelectorAll('[data-preis]')) el.hidden = el.dataset.preis !== modus;
  const label = elem('preis-label');
  label.textContent = modus === 'festpreis' ? 'Fester Endpreis' : 'Rabatt';
  label.htmlFor = modus;
}

/** Beim Wechsel auf Festpreis den aktuellen Endpreis als Startwert eintragen. */
function onPreisModusGeaendert() {
  if (preisModus() === 'festpreis' && !elem('festpreis').value.trim() && letzterEndpreis > 0) {
    elem('festpreis').value = formatEingabe(runde2(letzterEndpreis).toFixed(2));
  }
  zeigePreisModus();
  aktualisiere();
  elem(preisModus()).focus();
}

function leereAuftrag() {
  bauteile = [neuesBauteil(elem('filament').value)];
  aktivesBauteil = 0;
  ladeBauteilInForm();
  elem('rabatt').value = '0';
  elem('festpreis').value = '';
  elem('druckplatten').value = '1';
  setzePreisModus('rabatt');
  for (const id of ['kunde-name', 'kunde-adresse', 'auftrag-termin', 'auftrag-notiz', 'angebot-gueltig']) elem(id).value = '';
  bearbeitungBeenden();
  aktualisiere();
  elem('bezeichnung').focus();
}

/** Zeigt oder verbirgt den Bearbeitungsmodus (Angebot wird geändert). */
function zeigeBearbeitung() {
  const angebot = bearbeitung && daten.angebote.find(a => a.id === bearbeitung.id);
  if (bearbeitung && !angebot) bearbeitung = null; // Angebot gibt es nicht mehr
  elem('bearbeiten-banner').hidden = !angebot;
  if (angebot) setzeText('bearbeiten-nummer', `Angebot ${angebot.nummer}`);
  elem('auftrag-ausloesen').hidden = !!angebot;
  setzeText('angebot-erstellen', angebot ? 'Änderungen speichern (PDF)' : 'Angebot erstellen (PDF)');
  elem('angebot-erstellen').classList.toggle('knopf-haupt', !!angebot);
  elem('angebot-erstellen').classList.toggle('knopf-zweit', !angebot);
}

function bearbeitungBeenden() {
  bearbeitung = null;
  zeigeBearbeitung();
}

/** Lädt ein Angebot zum Bearbeiten in die Kalkulation. */
function angebotBearbeiten(angebot) {
  if (angebot.auftragNummer && !confirm(
    `Angebot ${angebot.nummer} wurde bereits als Auftrag ${angebot.auftragNummer} übernommen.\n` +
    'Der Auftrag wird durch die Bearbeitung nicht verändert. Trotzdem bearbeiten?')) return;
  inKalkulationLaden(angebot, true);
}

/**
 * Lädt die Eingaben eines gespeicherten Auftrags/Angebots zurück in die Kalkulation.
 * bearbeiten = true: Das Angebot wird danach mit „Änderungen speichern“ überschrieben.
 */
function inKalkulationLaden(vorgang, bearbeiten = false) {
  const fehlend = new Set();   // Filamente, die es nicht mehr gibt
  const zahl = (x, leer = '') => (x ? formatEingabe(x) : leer);
  bauteile = vorgang.positionen.map(p => {
    const e = p.eingaben;
    const filament = daten.einstellungen.filamente.find(f => f.name === p.filament.name);
    if (!filament) fehlend.add(p.filament.name);
    return {
      bezeichnung: p.bezeichnung || '',
      filament: filament ? filament.id : ((daten.einstellungen.filamente[0] || {}).id || ''),
      masse: zahl(e.masseProStueck, '0'),
      support: zahl(e.supportProStueck),
      purge: zahl(e.purgeProStueck),
      druckStunden: zahl(e.druckStunden, '0'),
      druckMinuten: zahl(e.druckMinuten, '0'),
      konstruktionStunden: zahl(e.konstruktionStunden, '0'),
      konstruktionMinuten: zahl(e.konstruktionMinuten, '0'),
      stueckzahl: zahl(e.stueckzahl, '1')
    };
  });
  aktivesBauteil = 0;
  ladeBauteilInForm();
  const festpreis = vorgang.preis.preisModus === 'festpreis';
  elem('rabatt').value = festpreis ? '0' : formatEingabe(vorgang.preis.rabatt || 0);
  elem('festpreis').value = festpreis ? formatEingabe(vorgang.preis.festpreis) : '';
  setzePreisModus(festpreis ? 'festpreis' : 'rabatt');
  elem('druckplatten').value = String(vorgang.preis.druckplatten || 1);
  elem('kunde-name').value = vorgang.kunde.name || '';
  elem('kunde-adresse').value = vorgang.kunde.adresse || '';
  elem('angebot-gueltig').value = bearbeiten ? vorgang.gueltigBis || '' : '';

  bearbeitung = bearbeiten ? { id: vorgang.id } : null;
  zeigeBearbeitung();
  location.hash = '#/kalkulation';
  aktualisiere();

  const hinweis = bearbeiten
    ? `Angebot ${vorgang.nummer} zum Bearbeiten geladen (Preise nach aktuellen Einstellungen).`
    : `${vorgang.nummer} in die Kalkulation geladen (mit aktuellen Preisen).`;
  zeigeToast(fehlend.size === 0 ? hinweis
    : `${vorgang.nummer} geladen – Filament ${[...fehlend].map(n => `„${n}“`).join(', ')} gibt es nicht mehr, bitte neu wählen.`);
}

function zeichneFilamentAuswahl() {
  const select = elem('filament');
  const vorher = select.value;
  select.replaceChildren(...daten.einstellungen.filamente.map(f =>
    h('option', { value: f.id, text: f.name || '(ohne Namen)' })));
  if (daten.einstellungen.filamente.some(f => f.id === vorher)) select.value = vorher;

  const keine = daten.einstellungen.filamente.length === 0;
  select.disabled = keine;
  elem('kein-filament').hidden = !keine;
  zeigePreisProGramm();
}

function zeigePreisProGramm() {
  const f = daten.einstellungen.filamente.find(x => x.id === elem('filament').value);
  setzeText('preis-pro-gramm', f ? formatEuroKlein(preisProGramm(f)) + '/g' : '');
}

/** Berechnet die Kalkulation neu und zeigt das Ergebnis an. */
function aktualisiere() {
  if (bauteile.length === 0) bauteile = [neuesBauteil()];
  speichereFormInBauteil();
  zeigePreisProGramm();
  zeigePreisModus();
  const { teile, ungueltig } = leseBauteile();
  const preis = lesePreis();
  zeichneBauteilTabs(ungueltig);
  setzeText('r-bezeichnung', bauteile.map(b => b.bezeichnung.trim()).filter(Boolean).join(', '));
  const auswertung = elem('auswertung');
  const hinweis = elem('auswertung-hinweis');
  aktuelleKalkulation = null;

  let meldung = '';
  if (daten.einstellungen.filamente.length === 0) meldung = 'Bitte zuerst in den Einstellungen ein Filament anlegen.';
  else if (ungueltig.has(aktivesBauteil) || !preis) meldung = 'Bitte die rot markierten Eingaben korrigieren.';
  else if (ungueltig.size) {
    meldung = `Bitte ${[...ungueltig].map(i => `„${bauteilName(bauteile[i], i)}“`).join(', ')} prüfen – dort ist etwas ungültig.`;
  }
  else if (!einstellungenGueltig) meldung = 'Bitte die rot markierten Einstellungen korrigieren.';

  if (meldung) {
    auswertung.classList.add('inaktiv');
    hinweis.textContent = meldung;
    hinweis.hidden = false;
    elem('warnung').hidden = true;
    auswertung.classList.remove('negativ');
    for (const el of auswertung.querySelectorAll('[data-wert]')) el.textContent = '–';
    setzeText('r-material-gramm', '');
    for (const el of auswertung.querySelectorAll('[data-material-detail]')) el.hidden = true;
    elem('bauteil-uebersicht').hidden = true;
    aktualisiereAktionen(meldung);
    return;
  }

  auswertung.classList.remove('inaktiv');
  hinweis.hidden = true;

  const r = berechneAngebot(teile, preis, daten.einstellungen);
  aktuelleKalkulation = { bauteile: teile, preis, ergebnis: r };
  letzterEndpreis = r.endpreis;

  // Übersicht je Bauteil (nur bei mehreren)
  elem('bauteil-uebersicht').hidden = teile.length < 2;
  elem('bauteil-liste').replaceChildren(...teile.map((t, i) => h('div', {},
    h('dt', {}, `${i + 1}. ${bauteilName(t, i)} `, h('span', { class: 'klein', text: `${formatZahl(t.stueckzahl)} Stk.` })),
    h('dd', { text: formatEuro(r.teile[i].listenpreis) }))));

  setzeText('r-material', formatEuro(r.materialkosten));
  setzeText('r-material-gramm', `(${formatZahl(r.materialGesamtGramm)} g)`);
  setzeText('r-mat-modell', formatEuro(r.materialModell));
  setzeText('r-mat-support', formatEuro(r.materialSupport));
  setzeText('r-mat-purge', formatEuro(r.materialPurge));
  // Aufschlüsselung nur zeigen, wenn Stützen oder Purge eingetragen sind
  const mitZusatz = r.materialSupport > 0 || r.materialPurge > 0;
  for (const el of auswertung.querySelectorAll('[data-material-detail]')) el.hidden = !mitZusatz;
  setzeText('r-maschine', formatEuro(r.maschinenkosten));
  setzeText('r-pauschale', formatEuro(r.maschinenPauschale));
  setzeText('r-pauschale-text', r.maschinenPauschale > 0
    ? `(${r.druckplatten} ${r.druckplatten === 1 ? 'Druckplatte' : 'Druckplatten'} × ${formatEuro(daten.einstellungen.maschinenPauschale)})` : '');
  setzeText('r-abnutzung', formatEuro(r.maschinenAbnutzung));
  setzeText('r-wartung', formatEuro(r.maschinenWartung));
  setzeText('r-strom', formatEuro(r.maschinenStrom));
  setzeText('r-konstruktion', formatEuro(r.konstruktionskosten));
  setzeText('r-selbstkosten', formatEuro(r.selbstkosten));
  setzeText('r-aufschlag', formatProzent(daten.einstellungen.gewinnaufschlag));
  setzeText('r-listenpreis', formatEuro(r.listenpreis));
  if (r.preisModus === 'festpreis') {
    // Festpreis: Differenz zum Listenpreis als Preisanpassung anzeigen
    setzeText('r-rabatt-titel', 'Anpassung auf Festpreis');
    setzeText('r-rabatt-prozent', r.rabattBetrag >= 0
      ? `entspricht ${formatProzent(r.rabattProzent)} Rabatt`
      : `${formatProzent(-r.rabattProzent)} über Listenpreis`);
  } else {
    setzeText('r-rabatt-titel', 'Rabatt');
    setzeText('r-rabatt-prozent', formatProzent(r.rabattProzent));
  }
  setzeText('r-rabatt', (r.rabattBetrag >= 0 ? '− ' : '+ ') + formatEuro(Math.abs(r.rabattBetrag)));
  setzeText('r-endpreis', formatEuro(r.endpreis));
  setzeText('r-endpreis-zeile', formatEuro(r.endpreis));
  setzeText('r-stueck-zeile', teile.length === 1
    ? `${formatEuro(r.preisProStueck)} pro Stück (${formatZahl(r.stueckzahlGesamt)} Stk.)`
    : `${teile.length} Bauteile · ${formatZahl(r.stueckzahlGesamt)} Stück gesamt`);
  setzeText('r-gewinn', formatEuro(r.gewinn));
  setzeText('r-gewinn-prozent', formatProzent(r.gewinnProzent));

  auswertung.classList.toggle('negativ', r.unterSelbstkosten);
  elem('warnung').hidden = !r.unterSelbstkosten;
  aktualisiereAktionen(r.endpreis > 0 ? '' : 'Geben Sie zuerst Masse, Druck- oder Konstruktionszeit ein.');
}

/** Knöpfe „Angebot erstellen“ / „Auftrag auslösen“ nur bei gültiger Kalkulation aktivieren. */
function aktualisiereAktionen(sperrgrund) {
  const aktiv = !sperrgrund;
  elem('auftrag-ausloesen').disabled = !aktiv;
  elem('angebot-erstellen').disabled = !aktiv;
  setzeText('aktionen-hinweis', sperrgrund);
}

/* ---------------------------------------------------------------------
   Dialog: Auftrag auslösen / Angebot erstellen
   --------------------------------------------------------------------- */

/** Erstellt aus der aktuellen Kalkulation einen Vorgang (noch ohne Nummer). */
function vorgangAusKalkulation(jetzt = new Date()) {
  return erstelleVorgang({
    bauteile: aktuelleKalkulation.bauteile,
    preis: aktuelleKalkulation.preis,
    einstellungen: daten.einstellungen,
    kunde: { name: elem('kunde-name').value, adresse: elem('kunde-adresse').value },
    jetzt
  });
}

function oeffneDialog(art) {
  if (!aktuelleKalkulation) return;
  dialogArt = art;
  const angebot = art === 'angebot';
  const dialog = elem('vorgang-dialog');

  const alt = angebot && bearbeitung && daten.angebote.find(a => a.id === bearbeitung.id);
  setzeText('dialog-titel', alt ? `Angebot ${alt.nummer} ändern` : angebot ? 'Angebot erstellen' : 'Auftrag auslösen');
  setzeText('dialog-ok', alt ? 'Änderungen speichern und PDF erstellen' : angebot ? 'PDF erstellen und speichern' : 'Auftrag speichern');
  // Neues Angebot: Gültigkeit aus den Einstellungen; beim Bearbeiten bleibt das gespeicherte Datum
  if (angebot && (!alt || !elem('angebot-gueltig').value)) {
    elem('angebot-gueltig').value = datumAlsText(plusTage(new Date(), daten.einstellungen.angebotGueltigTage));
  }
  setzeFehler(elem('angebot-gueltig'), '');
  setzeText('kunde-pflicht', angebot ? 'Pflichtfeld' : 'optional');
  for (const el of dialog.querySelectorAll('[data-nur]')) el.hidden = el.dataset.nur !== art;
  elem('dialog-absender-hinweis').hidden = !angebot || !!daten.einstellungen.absender.name.trim();
  setzeFehler(elem('kunde-name'), '');

  const vorschau = vorgangAusKalkulation();
  setzeText('dialog-bezeichnung', vorschau.bezeichnung || '3D-Druck');
  setzeText('dialog-betrag', formatEuro(angebot ? angebotsSummen(vorschau).gesamt : vorschau.ergebnis.endpreis));
  setzeText('dialog-gueltig', alt
    ? `Die Nummer ${alt.nummer} bleibt erhalten. Das PDF wird neu erstellt und heruntergeladen.`
    : 'Das PDF wird heruntergeladen und unter „Angebote“ gespeichert.');

  dialog.showModal();
  elem('kunde-name').focus();
}

function dialogBestaetigen(event) {
  event.preventDefault();
  if (dialogArt === 'angebot' && !elem('kunde-name').value.trim()) {
    setzeFehler(elem('kunde-name'), 'Bitte einen Kunden angeben – er steht als Empfänger auf dem Angebot.');
    elem('kunde-name').focus();
    return;
  }
  if (dialogArt === 'angebot' && !elem('angebot-gueltig').value) {
    setzeFehler(elem('angebot-gueltig'), 'Bitte ein Datum angeben.');
    return;
  }
  if (dialogArt === 'angebot' && bearbeitung) angebotAktualisieren();
  else if (dialogArt === 'angebot') angebotErstellen();
  else auftragAusloesen();
  elem('vorgang-dialog').close();
}

function auftragAusloesen() {
  const jetzt = new Date();
  const auftrag = vorgangAusKalkulation(jetzt);
  auftrag.nummer = vergibNummer(daten, 'AU', daten.auftraege, jetzt.getFullYear());
  auftrag.status = 'offen';
  auftrag.liefertermin = elem('auftrag-termin').value;
  auftrag.notiz = elem('auftrag-notiz').value.trim();
  daten.auftraege.unshift(auftrag);
  speichereDaten();
  zeigeToast(`Auftrag ${auftrag.nummer} gespeichert.`, { href: `#/auftraege/${auftrag.id}`, text: 'Anzeigen' });
}

function angebotErstellen() {
  const jetzt = new Date();
  const angebot = vorgangAusKalkulation(jetzt);
  angebot.nummer = vergibNummer(daten, 'AN', daten.angebote, jetzt.getFullYear());
  angebot.version = 1;
  angebot.status = 'offen';
  angebot.gueltigBis = elem('angebot-gueltig').value;
  angebot.summen = angebotsSummen(angebot);
  angebot.absender = { ...daten.einstellungen.absender }; // so bleibt das PDF später identisch
  daten.angebote.unshift(angebot);
  speichereDaten();
  pdfHerunterladen(angebot);
  zeigeToast(`Angebot ${angebot.nummer} erstellt und gespeichert.`, { href: `#/angebote/${angebot.id}`, text: 'Anzeigen' });
}

/** Speichert die Änderungen am Angebot in Bearbeitung (gleiche Nummer, neues PDF). */
function angebotAktualisieren() {
  const index = daten.angebote.findIndex(a => a.id === bearbeitung.id);
  if (index < 0) {
    bearbeitungBeenden();
    zeigeToast('Das Angebot gibt es nicht mehr – es wurde nichts gespeichert.');
    return;
  }
  const angebot = ueberarbeiteAngebot(daten.angebote[index], vorgangAusKalkulation(), {
    gueltigBis: elem('angebot-gueltig').value,
    absender: daten.einstellungen.absender
  });
  daten.angebote[index] = angebot;
  speichereDaten();
  pdfHerunterladen(angebot);
  bearbeitungBeenden();
  location.hash = `#/angebote/${angebot.id}`;
  zeigeToast(`Angebot ${angebot.nummer} als Version ${angebot.version} gespeichert.`);
}

/* ---------------------------------------------------------------------
   PDF
   --------------------------------------------------------------------- */

function angebotPdfUrl(angebot) {
  const bytes = erzeugeAngebotPdf(angebot, angebot.absender || daten.einstellungen.absender);
  return URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
}

function pdfHerunterladen(angebot) {
  const url = angebotPdfUrl(angebot);
  h('a', { href: url, download: angebotDateiname(angebot) }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function pdfOeffnen(angebot) {
  const url = angebotPdfUrl(angebot);
  if (!window.open(url, '_blank')) pdfHerunterladen(angebot); // Pop-up blockiert → herunterladen
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/* ---------------------------------------------------------------------
   Seiten: Aufträge und Angebote
   --------------------------------------------------------------------- */

const heute = () => datumAlsText(new Date());
const statusText = (liste, wert) => (liste.find(s => s.wert === wert) || liste[0]).text;
const istAbgelaufen = a => a.status === 'offen' && a.gueltigBis && a.gueltigBis < heute();
const angebotBetrag = a => (a.summen ? a.summen.gesamt : a.ergebnis.endpreis);

function badge(text, klasse) {
  return h('span', { class: `badge ${klasse}`, text });
}

/** Zähler in der Navigation: aktive Aufträge, offene Angebote. */
function aktualisiereZaehler() {
  const auftraege = daten.auftraege.filter(a => a.status !== 'abgeschlossen').length;
  const angebote = daten.angebote.filter(a => a.status === 'offen' && !istAbgelaufen(a)).length;
  for (const [id, n] of [['zaehler-auftraege', auftraege], ['zaehler-angebote', angebote]]) {
    elem(id).textContent = n;
    elem(id).hidden = n === 0;
  }
}

/** Gemeinsamer Aufbau eines Listeneintrags (aufklappbar). */
function vorgangKarte(v, { betrag, statusBadge, statusLeiste, details, aktionen }) {
  const p = v.positionen;
  const filamente = [...new Set(p.map(x => x.filament.name))].join(', ');
  const menge = p.length === 1
    ? `${formatZahl(p[0].eingaben.stueckzahl)} Stk.`
    : `${p.length} Bauteile`;
  const unterzeile = [v.kunde.name || 'ohne Kunde', menge, filamente].join(' · ');
  return h('details', { class: 'vorgang karte', 'data-id': v.id },
    h('summary', { class: 'vorgang-kopf' },
      h('span', { class: 'v-nummer' }, v.nummer,
        (v.version || 1) > 1 ? h('span', { class: 'v-version', text: `V${v.version}` }) : null,
        h('small', { text: formatDatum(v.geaendertAm || v.erstelltAm) })),
      h('span', { class: 'v-titel' }, v.bezeichnung || '3D-Druck', h('small', { text: unterzeile })),
      statusBadge,
      h('span', { class: 'v-betrag', text: formatEuro(betrag) })
    ),
    h('div', { class: 'vorgang-inhalt' },
      statusLeiste,   // Status direkt oben ändern, ohne nach unten scrollen zu müssen
      h('div', { class: 'vorgang-spalten' }, details),
      h('div', { class: 'knopf-reihe vorgang-aktionen' }, aktionen)
    )
  );
}

/** Linke Spalte: Kunde und Eingaben. */
function vorgangAngaben(v, extra = []) {
  return h('div', {},
    h('h4', { text: 'Angaben' }),
    dlListe([
      ['Kunde', v.kunde.name || '–'],
      v.kunde.adresse ? ['Adresse', h('span', { class: 'umbruch', text: v.kunde.adresse })] : null,
      ...extra,
      v.preis.druckplatten > 1 ? ['Druckplatten', String(v.preis.druckplatten)] : null,
      v.preis.preisModus === 'festpreis'
        ? ['Fester Endpreis', formatEuro(v.preis.festpreis)]
        : ['Rabatt', formatProzent(v.preis.rabatt)]
    ], 'posten kompakt'),
    h('h4', { class: 'abstand-oben', text: v.positionen.length === 1 ? 'Bauteil' : `Bauteile (${v.positionen.length})` }),
    dlListe(v.positionen.map((p, i) => [
      h('span', {}, h('strong', { text: `${i + 1}. ${p.bezeichnung || 'Bauteil ' + (i + 1)}` }),
        h('span', { class: 'umbruch bauteil-details', text: bauteilBeschreibung(p) })),
      formatEuro(p.ergebnis.listenpreis)
    ]), 'posten kompakt bauteil-posten')
  );
}

/** Kurzbeschreibung eines gespeicherten Bauteils, z. B. „10 Stk. · PLA · 50 g + 5 g Stützen · Druck 4 h“. */
function bauteilBeschreibung(p) {
  const e = p.eingaben;
  const material = [`${formatZahl(e.masseProStueck)} g`,
    e.supportProStueck ? `${formatZahl(e.supportProStueck)} g Stützen` : '',
    e.purgeProStueck ? `${formatZahl(e.purgeProStueck)} g Purge` : ''].filter(Boolean).join(' + ');
  const konstruktion = e.konstruktionStunden || e.konstruktionMinuten
    ? `Konstruktion ${formatDauer(e.konstruktionStunden, e.konstruktionMinuten)}` : '';
  return [`${formatZahl(e.stueckzahl)} Stk.`, p.filament.name, `${material} je Stück`,
    `Druck ${formatDauer(e.druckStunden, e.druckMinuten)} je Stück`, konstruktion].filter(Boolean).join(' · ');
}

/** Rechte Spalte: Kostenaufschlüsselung (intern, nicht für den Kunden). */
function vorgangKosten(v) {
  const r = v.ergebnis;
  return h('div', {},
    h('h4', { text: 'Kalkulation' }),
    dlListe([
      ['Materialkosten', formatEuro(r.materialkosten)],
      ['Maschinenkosten', formatEuro(r.maschinenkosten)],
      ['Konstruktionskosten', formatEuro(r.konstruktionskosten)],
      ['Selbstkosten', formatEuro(r.selbstkosten), 'summe'],
      [`Listenpreis (+ ${formatProzent(v.gewinnaufschlag)})`, formatEuro(r.listenpreis)],
      [v.preis.preisModus === 'festpreis' ? 'Anpassung auf Festpreis' : `Rabatt (${formatProzent(r.rabattProzent)})`,
        (r.rabattBetrag >= 0 ? '− ' : '+ ') + formatEuro(Math.abs(r.rabattBetrag))],
      ['Endpreis', formatEuro(r.endpreis), 'summe'],
      ['Gewinn', `${formatEuro(r.gewinn)} (${formatProzent(r.gewinnProzent)})`, r.gewinn < 0 ? 'negativ-text' : '']
    ], 'posten kompakt')
  );
}

/** Knopfleiste zum Ändern des Status mit einem Klick (oben in der Detailansicht). */
function statusLeiste(liste, v, beiAenderung) {
  const knoepfe = liste.map(s => h('button', {
    type: 'button',
    class: 'status-knopf',
    'data-status': s.wert,
    text: s.text,
    onclick: () => {
      if (v.status === s.wert) return;
      v.status = s.wert;
      speichereDaten();
      markiere();
      beiAenderung();
    }
  }));
  const markiere = () => {
    for (const k of knoepfe) {
      const aktiv = k.dataset.status === v.status;
      k.className = 'status-knopf' + (aktiv ? ' aktiv status-' + v.status : '');
      k.setAttribute('aria-pressed', String(aktiv));
    }
  };
  markiere();
  return h('div', { class: 'status-leiste', role: 'group', 'aria-label': 'Status ändern' },
    h('span', { class: 'status-leiste-titel', text: 'Status' }), knoepfe);
}

function leererZustand(text, linkText) {
  return h('div', { class: 'leer karte' },
    h('p', { text }),
    h('a', { href: '#/kalkulation', class: 'knopf knopf-haupt', text: linkText }));
}

function renderAuftraege() {
  const liste = elem('liste-auftraege');
  const nurAktive = elem('filter-auftraege').value === 'aktiv';
  const auftraege = daten.auftraege.filter(a => !nurAktive || a.status !== 'abgeschlossen');

  // Kennzahlen
  const aktiv = daten.auftraege.filter(a => a.status !== 'abgeschlossen');
  const summe = (l, f) => l.reduce((s, a) => s + f(a), 0);
  elem('kennzahlen-auftraege').replaceChildren(
    ...[
      ['Nicht abgeschlossen', String(aktiv.length)],
      ['Offenes Auftragsvolumen', formatEuro(summe(aktiv, a => a.ergebnis.endpreis))],
      ['Auftragswert gesamt', formatEuro(summe(daten.auftraege, a => a.ergebnis.endpreis))],
      ['Kalkulierter Gewinn gesamt', formatEuro(summe(daten.auftraege, a => a.ergebnis.gewinn))]
    ].map(([titel, wert]) => h('div', { class: 'kennzahl' }, h('span', { text: titel }), h('strong', { text: wert })))
  );

  if (daten.auftraege.length === 0) {
    liste.replaceChildren(leererZustand('Noch keine Aufträge. Erstellen Sie eine Kalkulation und klicken Sie auf „Auftrag auslösen“.', 'Zur Kalkulation'));
    return;
  }
  if (auftraege.length === 0) {
    liste.replaceChildren(h('p', { class: 'nebenwert', text: 'Alle Aufträge sind abgeschlossen. Wählen Sie „Alle“, um sie anzuzeigen.' }));
    return;
  }

  liste.replaceChildren(...auftraege.map(a => {
    const statusBadge = badge(statusText(AUFTRAG_STATUS, a.status), 'status-' + a.status);
    const extra = [
      a.liefertermin ? ['Liefertermin', formatDatum(a.liefertermin)] : null,
      a.angebotNummer ? ['Aus Angebot', a.angebotNummer] : null,
      a.notiz ? ['Notiz', h('span', { class: 'umbruch', text: a.notiz })] : null
    ];
    return vorgangKarte(a, {
      betrag: a.ergebnis.endpreis,
      statusBadge,
      statusLeiste: statusLeiste(AUFTRAG_STATUS, a, () => {
        statusBadge.textContent = statusText(AUFTRAG_STATUS, a.status);
        statusBadge.className = 'badge status-' + a.status;
        renderAuftraegeKennzahlenNurNeu();
        if (a.status === 'abgeschlossen' && elem('filter-auftraege').value === 'aktiv') {
          zeigeToast(`Auftrag ${a.nummer} abgeschlossen und ausgeblendet.`,
            { href: `#/auftraege/${a.id}`, text: 'Anzeigen' });
        }
      }),
      details: [vorgangAngaben(a, extra), vorgangKosten(a)],
      aktionen: [
        h('span', { class: 'abstand' }),
        h('button', { type: 'button', class: 'knopf knopf-zweit', text: 'In Kalkulation laden', onclick: () => inKalkulationLaden(a) }),
        h('button', { type: 'button', class: 'knopf knopf-gefahr', text: 'Löschen', onclick: () => {
          if (!confirm(`Auftrag ${a.nummer} wirklich löschen?`)) return;
          daten.auftraege = daten.auftraege.filter(x => x !== a);
          speichereDaten();
          renderAuftraege();
        } })
      ]
    });
  }));
}

/** Nach einer Statusänderung nur die Kennzahlen neu berechnen (aufgeklappte Einträge bleiben offen). */
function renderAuftraegeKennzahlenNurNeu() {
  const offen = [...document.querySelectorAll('#liste-auftraege details[open]')].map(d => d.dataset.id);
  renderAuftraege();
  for (const id of offen) {
    const d = document.querySelector(`#liste-auftraege details[data-id="${CSS.escape(id)}"]`);
    if (d) d.open = true;
  }
}

/** Übernimmt ein Angebot als Auftrag (vereinbarter Preis = Angebotsbetrag). */
function angebotAnnehmen(angebot) {
  if (!confirm(`Angebot ${angebot.nummer} als Auftrag übernehmen?`)) return;
  const jetzt = new Date();
  const auftrag = JSON.parse(JSON.stringify(angebot));
  delete auftrag.summen; delete auftrag.gueltigBis; delete auftrag.absender; delete auftrag.auftragNummer;
  delete auftrag.version; delete auftrag.geaendertAm;
  auftrag.id = 'v' + jetzt.getTime().toString(36) + Math.random().toString(36).slice(2, 6);
  auftrag.erstelltAm = jetzt.toISOString();
  auftrag.nummer = vergibNummer(daten, 'AU', daten.auftraege, jetzt.getFullYear());
  auftrag.status = 'offen';
  auftrag.angebotNummer = angebot.nummer;
  auftrag.liefertermin = '';
  auftrag.notiz = '';
  // Preis aus dem Angebot übernehmen (kann wegen Rundung um Cent abweichen)
  const r = auftrag.ergebnis;
  if (angebot.summen) {
    r.listenpreis = angebot.summen.zwischensumme;
    r.rabattBetrag = angebot.summen.rabatt;
  }
  r.endpreis = angebotBetrag(angebot);
  r.gewinn = r.endpreis - r.selbstkosten;
  r.gewinnProzent = r.endpreis > 0 ? r.gewinn / r.endpreis * 100 : 0;

  daten.auftraege.unshift(auftrag);
  angebot.status = 'angenommen';
  angebot.auftragNummer = auftrag.nummer;
  speichereDaten();
  renderAngebote();
  zeigeToast(`Auftrag ${auftrag.nummer} aus Angebot ${angebot.nummer} angelegt.`, { href: `#/auftraege/${auftrag.id}`, text: 'Anzeigen' });
}

function renderAngebote() {
  const liste = elem('liste-angebote');
  if (daten.angebote.length === 0) {
    liste.replaceChildren(leererZustand('Noch keine Angebote. Erstellen Sie eine Kalkulation und klicken Sie auf „Angebot erstellen“.', 'Zur Kalkulation'));
    return;
  }
  liste.replaceChildren(...daten.angebote.map(a => {
    const abgelaufen = istAbgelaufen(a);
    const statusBadge = badge(abgelaufen ? 'Abgelaufen' : statusText(ANGEBOT_STATUS, a.status),
      'status-' + (abgelaufen ? 'abgelaufen' : a.status));
    const extra = [
      a.geaendertAm ? ['Zuletzt geändert', formatDatum(a.geaendertAm)] : null,
      ['Gültig bis', formatDatum(a.gueltigBis)],
      a.auftragNummer ? ['Auftrag', a.auftragNummer] : null,
      ['Angebotsbetrag', formatEuro(angebotBetrag(a))]
    ];
    return vorgangKarte(a, {
      betrag: angebotBetrag(a),
      statusBadge,
      statusLeiste: statusLeiste(ANGEBOT_STATUS, a, () => {
        const abg = istAbgelaufen(a);
        statusBadge.textContent = abg ? 'Abgelaufen' : statusText(ANGEBOT_STATUS, a.status);
        statusBadge.className = 'badge status-' + (abg ? 'abgelaufen' : a.status);
      }),
      details: [vorgangAngaben(a, extra), vorgangKosten(a)],
      aktionen: [
        h('button', { type: 'button', class: 'knopf knopf-haupt', text: 'PDF öffnen', onclick: () => pdfOeffnen(a) }),
        h('button', { type: 'button', class: 'knopf knopf-zweit', text: 'PDF herunterladen', onclick: () => pdfHerunterladen(a) }),
        h('button', { type: 'button', class: 'knopf knopf-zweit', text: 'Bearbeiten', onclick: () => angebotBearbeiten(a) }),
        a.status !== 'angenommen'
          ? h('button', { type: 'button', class: 'knopf knopf-zweit', text: 'Als Auftrag übernehmen', onclick: () => angebotAnnehmen(a) })
          : null,
        h('span', { class: 'abstand' }),
        h('button', { type: 'button', class: 'knopf knopf-leise', text: 'In Kalkulation laden', onclick: () => inKalkulationLaden(a) }),
        h('button', { type: 'button', class: 'knopf knopf-gefahr', text: 'Löschen', onclick: () => {
          if (!confirm(`Angebot ${a.nummer} wirklich löschen?`)) return;
          daten.angebote = daten.angebote.filter(x => x !== a);
          speichereDaten();
          zeigeBearbeitung(); // falls genau dieses Angebot gerade bearbeitet wurde
          renderAngebote();
        } })
      ]
    });
  }));
}

/* ---------------------------------------------------------------------
   Seite: Einstellungen
   --------------------------------------------------------------------- */

function fuelleEinstellungsFelder() {
  for (const key of Object.keys(EINSTELLUNG_REGELN)) {
    elem(key).value = formatEingabe(daten.einstellungen[key]);
    setzeFehler(elem(key), '');
  }
  for (const feld of document.querySelectorAll('[data-absender]')) {
    feld.value = daten.einstellungen.absender[feld.dataset.absender] || '';
  }
  for (const radio of document.querySelectorAll('input[name="maschinenModus"]')) {
    radio.checked = radio.value === daten.einstellungen.maschinenModus;
  }
  einstellungenGueltig = true;
  zeigeMaschinenModus();
  zeigeMaschinenstundensatz();
}

/** Blendet je nach Modus (pauschal/detailliert) die passenden Felder und Zeilen ein. */
function zeigeMaschinenModus() {
  const modus = daten.einstellungen.maschinenModus;
  for (const el of document.querySelectorAll('[data-modus]')) el.hidden = el.dataset.modus !== modus;
}

function onMaschinenModusGeaendert(event) {
  daten.einstellungen.maschinenModus = event.target.value;
  speichereDaten();
  zeigeMaschinenModus();
  zeigeMaschinenstundensatz();
  aktualisiere();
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
    Object.assign(daten.einstellungen, neu);
    speichereDaten();
    zeigeMaschinenstundensatz();
  }
  aktualisiere();
}

function onAbsenderGeaendert(event) {
  daten.einstellungen.absender[event.target.dataset.absender] = event.target.value;
  speichereDaten();
}

function zeigeMaschinenstundensatz() {
  const e = daten.einstellungen;
  const s = berechneMaschinenstundensatz(e);
  const pauschal = e.maschinenModus === 'pauschal';
  setzeText('ms-pauschale', formatEuro(e.maschinenPauschale));
  setzeText('ms-abnutzung', formatEuroKlein(s.abnutzung) + '/h');
  setzeText('ms-wartung', formatEuroKlein(s.wartung) + '/h');
  setzeText('ms-strom', formatEuroKlein(s.strom) + '/h');
  // Im Pauschal-Modus wird pro Stunde nur noch der Strom berechnet
  setzeText('ms-gesamt', formatEuroKlein(pauschal ? s.strom : s.gesamt) + '/h');
}

function neueFilamentId() {
  return 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function zeichneFilamentListe() {
  const liste = elem('filament-liste');
  liste.replaceChildren();
  const vorlage = elem('filament-vorlage');

  for (const f of daten.einstellungen.filamente) {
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
      speichereDaten();
      zeichneFilamentAuswahl();
      aktualisiere();
    });

    zeile.querySelector('.loeschen').addEventListener('click', () => {
      if (!confirm(`Filament „${f.name}“ wirklich löschen?`)) return;
      daten.einstellungen.filamente = daten.einstellungen.filamente.filter(x => x !== f);
      speichereDaten();
      zeichneFilamentListe();
      zeichneFilamentAuswahl();
      aktualisiere();
    });

    liste.appendChild(zeile);
  }
}

function filamentHinzufuegen() {
  daten.einstellungen.filamente.push({ id: neueFilamentId(), name: 'Neues Filament', spulengewicht: 1000, spulenpreis: 20 });
  speichereDaten();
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
  if (!confirm('Alle Einstellungen und Filamente auf die Standardwerte zurücksetzen?\nAufträge und Angebote bleiben erhalten.')) return;
  daten.einstellungen = standardEinstellungen();
  speichereDaten();
  fuelleEinstellungsFelder();
  zeichneFilamentListe();
  zeichneFilamentAuswahl();
  aktualisiere();
}

/* ---------------------------------------------------------------------
   Datendatei im Projektordner
   Ein Browser darf nur in Dateien schreiben, die der Nutzer einmal selbst
   ausgewählt hat (File System Access API, Chrome/Edge). Die Auswahl wird in
   der IndexedDB gemerkt, damit die Datei beim nächsten Start wieder benutzt
   wird. Browser ohne diese Schnittstelle (Safari, Firefox) bekommen
   „Herunterladen“ und „Laden“ als Ersatz.
   --------------------------------------------------------------------- */

const DATEI_NAME = 'preisrechner-daten.json';
const DATEI_TYPEN = [{ description: 'Preisrechner-Daten', accept: { 'application/json': ['.json'] } }];
const DATEI_API = 'showSaveFilePicker' in window;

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

/**
 * Zeigt den Speicherstatus an (Einstellungsseite + Navigation).
 * art: 'ok' | 'warnung' | 'fehler' | ''   kurz: Text für die Navigation
 */
function zeigeDateiStatus(text, art, kurz) {
  const status = elem('datei-status');
  status.textContent = text;
  status.className = 'datei-status' + (art ? ' st-' + art : '');

  const navi = elem('navi-speicher');
  navi.className = 'navi-speicher' + (art ? ' st-' + art : '');
  navi.title = text;
  setzeText('navi-speicher-text', kurz);

  const verbunden = !!dateiHandle;
  elem('zugriff-banner').hidden = !(verbunden && !dateiBerechtigt);
  if (verbunden) setzeText('zugriff-dateiname', dateiHandle.name);
  elem('datei-neu').hidden = !DATEI_API;
  elem('datei-oeffnen').hidden = !DATEI_API;
  elem('datei-trennen').hidden = !verbunden;
}

function uhrzeit() {
  return new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/** Speichert kurz nach der letzten Änderung (nicht bei jedem Tastendruck einzeln). */
function planeDateiSpeichern() {
  if (!dateiHandle || !dateiBerechtigt) return;
  clearTimeout(speicherTimer);
  zeigeDateiStatus(`Speichere in „${dateiHandle.name}“ …`, 'ok', 'Speichere …');
  speicherTimer = setTimeout(schreibeDatei, 400);
}

async function schreibeDatei() {
  if (!dateiHandle || !dateiBerechtigt) return;
  try {
    const schreiber = await dateiHandle.createWritable();
    await schreiber.write(erzeugeDateiInhalt(daten));
    await schreiber.close();
    zeigeDateiStatus(`Gespeichert in „${dateiHandle.name}“ um ${uhrzeit()}`, 'ok', 'Gespeichert');
  } catch (e) {
    console.error(e);
    zeigeDateiStatus(`Speichern in „${dateiHandle.name}“ fehlgeschlagen: ${e.message}`, 'fehler', 'Speicherfehler');
  }
}

async function leseVerbundeneDatei() {
  const datei = await dateiHandle.getFile();
  return leseDateiInhalt(await datei.text());
}

/**
 * Verbindet eine Datei. laden = true: Inhalt der Datei übernehmen,
 * sonst die aktuellen Daten hineinschreiben.
 */
async function verbindeDatei(handle, laden) {
  if (await handle.requestPermission({ mode: 'readwrite' }) !== 'granted') {
    zeigeDateiStatus('Kein Schreibzugriff auf die Datei erteilt.', 'fehler', 'Kein Zugriff');
    return;
  }
  // Erst prüfen, dann verbinden – eine fremde Datei wird so nicht überschrieben
  const neu = laden ? leseDateiInhalt(await (await handle.getFile()).text()) : null;

  dateiHandle = handle;
  dateiBerechtigt = true;
  await idbSetze('datei', handle).catch(e => console.warn('Datei-Verweis nicht gemerkt:', e));
  if (neu) uebernehmeDaten(neu);
  await schreibeDatei();
}

async function dateiNeuAnlegen() {
  try {
    const handle = await window.showSaveFilePicker({ suggestedName: DATEI_NAME, types: DATEI_TYPEN, id: 'preisrechner' });
    await verbindeDatei(handle, false);
  } catch (e) {
    if (e.name !== 'AbortError') zeigeDateiStatus(e.message, 'fehler', 'Speicherfehler');
  }
}

async function dateiOeffnen() {
  try {
    const [handle] = await window.showOpenFilePicker({ types: DATEI_TYPEN, id: 'preisrechner', multiple: false });
    await verbindeDatei(handle, true);
  } catch (e) {
    if (e.name !== 'AbortError') zeigeDateiStatus('Datei konnte nicht geladen werden: ' + e.message, 'fehler', 'Ladefehler');
  }
}

/** Nach einem Neustart des Browsers muss der Zugriff per Klick bestätigt werden. */
async function dateiWiederVerbinden() {
  try {
    if (await dateiHandle.requestPermission({ mode: 'readwrite' }) !== 'granted') {
      zeigeDateiStatus('Zugriff wurde nicht erteilt.', 'warnung', 'Zugriff bestätigen');
      return;
    }
    dateiBerechtigt = true;
    if (aenderungenSeitStart) {
      // In der Zwischenzeit wurde etwas geändert → diese Änderungen sichern
      await schreibeDatei();
    } else {
      uebernehmeDaten(await leseVerbundeneDatei());
      zeigeDateiStatus(`Geladen aus „${dateiHandle.name}“ um ${uhrzeit()}`, 'ok', 'Gespeichert');
    }
  } catch (e) {
    dateiBerechtigt = false;
    zeigeDateiStatus('Datei nicht erreichbar (verschoben oder gelöscht?): ' + e.message, 'fehler', 'Datei fehlt');
  }
}

async function dateiTrennen() {
  if (!confirm('Verbindung zur Datendatei trennen? Die Datei selbst bleibt erhalten.')) return;
  clearTimeout(speicherTimer);
  dateiHandle = null;
  dateiBerechtigt = false;
  await idbLoesche('datei').catch(() => {});
  zeigeDateiStatus('Keine Datendatei verbunden. Die Daten liegen nur im Browser.', 'warnung', 'Keine Datei');
}

/* Ersatz für Safari/Firefox: Datei herunterladen bzw. hochladen */
function dateiExportieren() {
  const url = URL.createObjectURL(new Blob([erzeugeDateiInhalt(daten)], { type: 'application/json' }));
  h('a', { href: url, download: DATEI_NAME }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  zeigeDateiStatus(`„${DATEI_NAME}“ heruntergeladen. Bitte in den Projektordner verschieben.`, 'ok', 'Nur im Browser');
}

async function dateiImportieren(datei) {
  let neu;
  try {
    neu = leseDateiInhalt(await datei.text());
  } catch (e) {
    meldeLadefehler(`„${datei.name}“ konnte nicht geladen werden: ${e.message}`, `Import fehlgeschlagen: ${e.message}`);
    return;
  }
  ersetzeDatenNachRueckfrage(neu, umfang => ({
    frage: `„${datei.name}“ enthält ${umfang}.\n\nAlle Daten in diesem Browser werden dadurch ersetzt. Jetzt importieren?`,
    status: `Daten aus „${datei.name}“ importiert um ${uhrzeit()} (${umfang}).`,
    toast: `Import erfolgreich: ${umfang}.`
  }));
}

/** Kurztext für die Navigation, passend zum aktuellen Speicherort. */
function navigationsStatus() {
  if (dateiHandle && dateiBerechtigt) return 'Gespeichert';
  return 'Nur im Browser';
}

/** Beim Start: gemerkte Datei wieder verwenden. */
async function starteDateiAnbindung() {
  if (!DATEI_API) {
    // Über http:// (z. B. Raspberry Pi im Heimnetz) erlauben Browser kein direktes Schreiben in Dateien
    const grund = window.isSecureContext
      ? 'Dieser Browser kann nicht direkt in eine Datei speichern (nur Chrome/Edge).'
      : 'Über eine http://-Adresse kann der Browser nicht direkt in eine Datei speichern.';
    zeigeDateiStatus(`${grund} Die Daten werden in diesem Browser gespeichert. ` +
      'Sichern Sie sie mit „Daten herunterladen“.', 'warnung', 'Nur im Browser');
    return;
  }
  const handle = await idbHole('datei').catch(() => null);
  if (!handle) {
    zeigeDateiStatus(`Noch keine Datendatei verbunden. Legen Sie „${DATEI_NAME}“ im Projektordner an.`, 'warnung', 'Keine Datei');
    return;
  }
  dateiHandle = handle;
  if (await handle.queryPermission({ mode: 'readwrite' }) === 'granted') {
    dateiBerechtigt = true;
    try {
      uebernehmeDaten(await leseVerbundeneDatei());
      zeigeDateiStatus(`Geladen aus „${handle.name}“ um ${uhrzeit()}`, 'ok', 'Gespeichert');
    } catch (e) {
      dateiBerechtigt = false;
      zeigeDateiStatus(`„${handle.name}“ konnte nicht gelesen werden: ${e.message}`, 'fehler', 'Ladefehler');
    }
  } else {
    zeigeDateiStatus(`Datendatei „${handle.name}“: Bitte Zugriff bestätigen.`, 'warnung', 'Zugriff bestätigen');
  }
}

/* ---------------------------------------------------------------------
   Navigation (Seiten über die Adresse umschalten)
   --------------------------------------------------------------------- */

const SEITEN = {
  kalkulation: 'Kalkulation',
  auftraege: 'Aufträge',
  angebote: 'Angebote',
  einstellungen: 'Einstellungen'
};

/** Zeigt die Seite aus der Adresse, z. B. #/auftraege/<id> öffnet einen Auftrag. */
/** Zeigt die Seite aus dem Hash. `scrollen: false` lässt die Scrollposition unverändert (z. B. nach einem Import). */
function zeigeRoute({ scrollen = true } = {}) {
  let [seite, ziel] = location.hash.replace(/^#\/?/, '').split('/');
  if (!SEITEN[seite]) seite = 'kalkulation';

  for (const s of document.querySelectorAll('[data-seite]')) s.hidden = s.dataset.seite !== seite;
  for (const a of document.querySelectorAll('.navi-links a')) {
    if (a.dataset.ziel === seite) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  document.title = `${SEITEN[seite]} – 3D-Druck Preisrechner`;

  if (seite === 'auftraege') {
    // Ein bestimmter Auftrag soll sichtbar sein, auch wenn er abgeschlossen ist
    const gesucht = daten.auftraege.find(a => a.id === ziel);
    if (gesucht && gesucht.status === 'abgeschlossen') elem('filter-auftraege').value = 'alle';
    renderAuftraege();
  }
  if (seite === 'angebote') renderAngebote();
  if (!scrollen) return;

  const zielElement = ziel && (document.querySelector(`[data-seite="${seite}"] [data-id="${CSS.escape(ziel)}"]`) || elem(ziel));
  if (zielElement) {
    if (zielElement.tagName === 'DETAILS') zielElement.open = true;
    zielElement.scrollIntoView({ block: 'start', behavior: 'smooth' });
    zielElement.classList.add('hervorheben');
    setTimeout(() => zielElement.classList.remove('hervorheben'), 1600);
  } else {
    window.scrollTo(0, 0);
  }
}

/* ---------------------------------------------------------------------
   Start
   --------------------------------------------------------------------- */

function starteApp() {
  const ersterStart = !hatLokaleDaten();   // vor allem anderen prüfen
  daten = ladeDaten();

  fuelleEinstellungsFelder();
  zeichneFilamentListe();
  zeichneFilamentAuswahl();
  bauteile = [neuesBauteil()];   // Kalkulation beginnt mit einem leeren Bauteil
  aktivesBauteil = 0;
  ladeBauteilInForm();

  // Kalkulation
  elem('bauteil-entfernen').addEventListener('click', bauteilEntfernen);
  elem('auftrag-form').addEventListener('input', aktualisiere);
  elem('auftrag-form').addEventListener('change', aktualisiere);
  elem('auftrag-form').addEventListener('submit', e => e.preventDefault());
  elem('neuer-auftrag').addEventListener('click', leereAuftrag);
  elem('auftrag-ausloesen').addEventListener('click', () => oeffneDialog('auftrag'));
  elem('angebot-erstellen').addEventListener('click', () => oeffneDialog('angebot'));

  // Dialog
  elem('vorgang-form').addEventListener('submit', dialogBestaetigen);
  elem('dialog-abbrechen').addEventListener('click', () => elem('vorgang-dialog').close());
  elem('dialog-zu-einstellungen').addEventListener('click', () => elem('vorgang-dialog').close());
  elem('kunde-name').addEventListener('input', e => setzeFehler(e.target, ''));
  elem('angebot-gueltig').addEventListener('input', e => setzeFehler(e.target, ''));
  elem('bearbeiten-abbrechen').addEventListener('click', leereAuftrag);
  for (const radio of document.querySelectorAll('input[name="preisModus"]')) {
    radio.addEventListener('change', onPreisModusGeaendert);
  }

  // Listen
  elem('filter-auftraege').addEventListener('change', renderAuftraege);

  // Einstellungen
  for (const key of Object.keys(EINSTELLUNG_REGELN)) elem(key).addEventListener('input', onEinstellungGeaendert);
  for (const feld of document.querySelectorAll('[data-absender]')) feld.addEventListener('input', onAbsenderGeaendert);
  for (const radio of document.querySelectorAll('input[name="maschinenModus"]')) {
    radio.addEventListener('change', onMaschinenModusGeaendert);
  }
  elem('filament-hinzufuegen').addEventListener('click', filamentHinzufuegen);
  elem('zuruecksetzen').addEventListener('click', aufStandardZuruecksetzen);

  // Datendatei
  elem('datei-neu').addEventListener('click', dateiNeuAnlegen);
  elem('datei-oeffnen').addEventListener('click', dateiOeffnen);
  elem('datei-verbinden').addEventListener('click', dateiWiederVerbinden);
  elem('datei-trennen').addEventListener('click', dateiTrennen);
  elem('datei-export').addEventListener('click', dateiExportieren);
  // „Datei importieren …“ ist ein <label for="datei-import-input"> – der Browser öffnet den Dialog selbst
  elem('vorlage-laden').addEventListener('click', vorlageVomServerLaden);
  elem('datei-import-input').addEventListener('change', e => {
    const datei = e.target.files[0];
    if (datei) dateiImportieren(datei);
    e.target.value = ''; // gleiche Datei erneut wählbar
  });

  // Navigation
  window.addEventListener('hashchange', zeigeRoute);

  aktualisiere();
  aktualisiereZaehler();
  zeigeRoute();
  // Noch keine Daten in diesem Browser → Vorlage vom Server als Startdaten (still, ohne Fehlermeldung)
  if (ersterStart) ladeVorlageBeimStart();
  starteDateiAnbindung();
}

document.addEventListener('DOMContentLoaded', starteApp);
