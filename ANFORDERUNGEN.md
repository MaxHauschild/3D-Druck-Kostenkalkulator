# Anforderungen: 3D-Druck Preisrechner

## 1. Ziel

Eine kleine Web-Anwendung, die für einen 3D-Druck-Auftrag automatisch die **Selbstkosten**, den **Gewinn**, einen optionalen **Rabatt** und den **kalkulierten Endpreis** berechnet. Die Berechnung erfolgt live während der Eingabe.

## 2. Technische Vorgaben

- Reines **HTML + CSS + JavaScript (Vanilla)**. Keine Frameworks, kein Build-Schritt, kein Backend.
- Dateien:
  - `index.html` – Oberfläche
  - `style.css` – Gestaltung
  - `script.js` – Logik
  - `tests.html` – einfache Testseite für die Berechnung (siehe Abschnitt 8)
- Die App muss **offline** funktionieren und sich per Doppelklick auf `index.html` im Browser öffnen lassen.
- Die Berechnung steckt in einer **reinen Funktion** `berechnePreis(auftrag, einstellungen)`, die ein Ergebnisobjekt mit allen Einzelwerten zurückgibt. Sie greift nicht auf das DOM zu und ist dadurch testbar.
- Einstellungen (Filamente, Druckerdaten, Stundensätze) werden im **localStorage** gespeichert und beim Start wieder geladen.
- Sprache der Oberfläche: **Deutsch**. Beträge werden im deutschen Format angezeigt (`Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' })`). Bei Eingaben werden Komma und Punkt als Dezimaltrennzeichen akzeptiert.

## 3. Funktionen (Grundumfang)

### 3.1 Filamentverwaltung (Dropdown)

- Ein Dropdown zur Auswahl des Filaments für den Auftrag.
- Jedes Filament hat:
  - **Art / Name** (z. B. „PLA schwarz“)
  - **Spulengewicht** in g (z. B. 1000)
  - **Spulenpreis** in €
- Daraus wird der **Preis pro Gramm** berechnet und neben dem Dropdown angezeigt.
- Im Einstellungsbereich lassen sich Filamente **hinzufügen, bearbeiten und löschen**.
- Standardwerte beim ersten Start:

| Art  | Spulengewicht | Spulenpreis | → €/g |
|------|---------------|-------------|-------|
| PLA  | 1000 g        | 20,00 €     | 0,020 |
| PETG | 1000 g        | 25,00 €     | 0,025 |
| ABS  | 1000 g        | 25,00 €     | 0,025 |
| ASA  | 1000 g        | 30,00 €     | 0,030 |
| TPU  | 500 g         | 20,00 €     | 0,040 |

### 3.2 Eingaben zum Druckobjekt

| Feld | Einheit | Bezug | Hinweis |
|------|---------|-------|---------|
| Bezeichnung | Text | – | optional, z. B. „Halterung Kamera“ |
| Filament | Dropdown | – | aus 3.1 |
| Masse pro Stück | g | pro Stück | Wert aus dem Slicer |
| Stützstrukturen | g | pro Stück | optional, leer = 0 |
| Purge / Farbwechsel-Abfall | g | pro Stück | optional, leer = 0 |
| Druckzeit pro Stück | Stunden + Minuten (zwei Felder) | pro Stück | Wert aus dem Slicer |
| Konstruktionszeit | Stunden + Minuten (zwei Felder) | **einmal pro Auftrag** | 0, wenn das Modell vom Kunden kommt |
| Stückzahl | ganze Zahl ≥ 1 | – | Standard: 1 |
| Rabatt | % (0–100) | auf den Listenpreis | Standard: 0 |
| Fester Endpreis | € (> 0) | pro Auftrag | Alternative zum Rabatt (Umschalter „% / Festpreis“) |

### 3.3 Einstellungen (aufklappbarer Bereich)

| Einstellung | Standardwert |
|-------------|--------------|
| Stundensatz Konstruktion | 25,00 €/h |
| Maschinenkosten-Modus | detailliert (Alternative: pauschal) |
| Maschinenpauschale (nur Modus pauschal) | 2,00 € pro Druckplatte (Anzahl Platten je Auftrag, Standard 1) |
| Anschaffungspreis Drucker | 600,00 € |
| Erwartete Lebensdauer Drucker | 3000 h |
| Wartungskosten | 0,10 €/h |
| Leistungsaufnahme Drucker | 150 W |
| Strompreis | 0,35 €/kWh |
| Gewinnaufschlag | 30 % |

- Der daraus berechnete **Maschinenstundensatz** wird im Einstellungsbereich angezeigt, aufgeteilt in Abnutzung, Wartung und Strom.
- Ein Button **„Auf Standardwerte zurücksetzen“** (mit Bestätigung).

### 3.4 Auswertung

Eine übersichtliche Aufschlüsselung, die sich bei jeder Eingabe sofort aktualisiert:

**Selbstkosten**
- Materialkosten
- Maschinenkosten (darunter klein: Abnutzung / Wartung / Strom)
- Konstruktionskosten
- **= Selbstkosten gesamt**

**Preis und Gewinn**
- Listenpreis (Selbstkosten + Gewinnaufschlag)
- Rabatt (in € und %)
- **Kalkulierter Endpreis** (groß und hervorgehoben)
- Preis pro Stück
- Gewinn (in € und als % vom Endpreis)

Ist der **Gewinn negativ** (Rabatt größer als Aufschlag), werden Gewinn und Endpreis rot markiert und es erscheint ein Hinweis: „Achtung: Der Preis liegt unter den Selbstkosten.“

## 4. Berechnungslogik

Intern wird ungerundet gerechnet. Gerundet wird nur bei der Anzeige, auf 2 Nachkommastellen.

```
preisProGramm        = spulenpreis / spulengewicht

abnutzungProStunde   = anschaffungspreis / lebensdauerStunden
stromProStunde       = (leistungWatt / 1000) * strompreisProKWh
maschinenStundensatz = abnutzungProStunde + wartungProStunde + stromProStunde

druckzeitStunden     = stunden + minuten / 60          (pro Stück)
konstruktionStunden  = stunden + minuten / 60          (pro Auftrag)

materialProStueck    = masseProStueck + supportProStueck + purgeProStueck   (g)
materialkosten       = materialProStueck * stueckzahl * preisProGramm
maschinenkosten      = druckzeitStunden * stueckzahl * maschinenStundensatz
                       (Modus pauschal: pauschale * druckplatten (pro Auftrag) + druckzeitStunden * stueckzahl * stromProStunde;
                        keine Pauschale, wenn weder Druckzeit noch Material > 0)
konstruktionskosten  = konstruktionStunden * stundensatzKonstruktion

selbstkosten         = materialkosten + maschinenkosten + konstruktionskosten
listenpreis          = selbstkosten * (1 + gewinnaufschlag / 100)
rabattBetrag         = listenpreis * (rabatt / 100)
endpreis             = listenpreis - rabattBetrag
                       (Festpreis: endpreis = festpreis; rabattBetrag = listenpreis - festpreis)
gewinn               = endpreis - selbstkosten
gewinnProzent        = endpreis > 0 ? gewinn / endpreis * 100 : 0
preisProStueck       = endpreis / stueckzahl
```

Hinweis: Wegen der Rundung erst bei der Anzeige kann die Summe der angezeigten Einzelwerte in seltenen Fällen um 1 Cent abweichen. Das ist in Ordnung.

## 5. Validierung

- Negative Werte sind nirgends erlaubt. Ungültige Felder werden rot umrandet und mit einem kurzen Hinweis versehen.
- Stückzahl: ganze Zahl ≥ 1.
- Minuten: 0–59.
- Rabatt: 0–100 %.
- Leere Felder zählen als 0 (Ausnahme: Stückzahl → 1).
- Ein Filament mit Spulengewicht 0 darf nicht gespeichert werden (Division durch 0).
- Ist kein Filament vorhanden, erscheint ein Hinweis, zuerst eines anzulegen.

## 6. Oberfläche

- Aufbau: links bzw. oben die Eingaben, rechts bzw. unten die Auswertung. Darunter der aufklappbare Bereich „Einstellungen“.
- Responsiv, auf dem Handy gut bedienbar (einspaltig).
- Schlichtes, sauberes Design. Der Endpreis ist das auffälligste Element.
- Ein Button „Neuer Auftrag“ leert die Auftragsfelder (die Einstellungen bleiben erhalten).

## 7. Nicht im Grundumfang (Phase 2, erst nach Rückfrage umsetzen)

- Mehrwertsteuer bzw. Kleinunternehmer-Hinweis (§ 19 UStG)
- Fehldruck-Zuschlag in %
- Nachbearbeitungszeit (Stützen entfernen, Schleifen) mit Stundensatz
- Mindestpreis pro Auftrag
- Mengenrabatt-Staffel (z. B. ab 10 Stück automatisch 5 %)
- Mehrere Druckobjekte pro Auftrag
- Angebot als Text kopieren, drucken oder als PDF speichern
- G-Code-Datei einlesen und Masse und Druckzeit automatisch übernehmen
- Einstellungen als JSON exportieren/importieren

## 8. Testfälle (Abnahmekriterien)

Alle Tests verwenden die Standardeinstellungen aus 3.1 und 3.3. Daraus ergibt sich ein Maschinenstundensatz von **0,3525 €/h** (0,20 Abnutzung + 0,10 Wartung + 0,0525 Strom).

`tests.html` ruft `berechnePreis()` mit diesen Fällen auf und zeigt für jeden Wert „bestanden“ oder „fehlgeschlagen“ an (Vergleich auf 2 Nachkommastellen gerundet).

**Test 1 – Einzelstück mit Konstruktion**
PLA, 50 g, Druckzeit 4 h 0 min, Konstruktion 1 h 0 min, Stückzahl 1, Rabatt 0 %

| Wert | Erwartet |
|------|----------|
| Materialkosten | 1,00 € |
| Maschinenkosten | 1,41 € |
| Konstruktionskosten | 25,00 € |
| Selbstkosten | 27,41 € |
| Listenpreis | 35,63 € |
| Rabatt | 0,00 € |
| Endpreis | 35,63 € |
| Gewinn | 8,22 € |
| Preis pro Stück | 35,63 € |

**Test 2 – Stückzahl und Rabatt**
PLA, 50 g, Druckzeit 4 h 0 min, Konstruktion 1 h 0 min, Stückzahl 10, Rabatt 10 %

| Wert | Erwartet |
|------|----------|
| Materialkosten | 10,00 € |
| Maschinenkosten | 14,10 € |
| Konstruktionskosten | 25,00 € (nur einmal!) |
| Selbstkosten | 49,10 € |
| Listenpreis | 63,83 € |
| Rabatt | 6,38 € |
| Endpreis | 57,45 € |
| Gewinn | 8,35 € |
| Preis pro Stück | 5,74 € |

**Test 3 – Rabatt größer als Gewinnaufschlag**
Wie Test 1, aber Rabatt 30 %

| Wert | Erwartet |
|------|----------|
| Rabatt | 10,69 € |
| Endpreis | 24,94 € |
| Gewinn | −2,47 € → Warnhinweis wird angezeigt |

**Test 4 – Anderes Filament, Minuten, ohne Konstruktion**
TPU, 25 g, Druckzeit 1 h 20 min, Konstruktion 0, Stückzahl 3, Rabatt 0 %

| Wert | Erwartet |
|------|----------|
| Materialkosten | 3,00 € |
| Maschinenkosten | 1,41 € |
| Konstruktionskosten | 0,00 € |
| Selbstkosten | 4,41 € |
| Endpreis | 5,73 € |
| Gewinn | 1,32 € |
| Preis pro Stück | 1,91 € |

**Weitere Abnahmekriterien (manuell prüfen)**
- Wird der Preis eines Filaments in den Einstellungen geändert, aktualisiert sich die Auswertung sofort.
- Nach dem Neuladen der Seite sind geänderte Einstellungen und angelegte Filamente noch vorhanden.
- Eingaben mit Komma (z. B. `12,5`) werden korrekt verarbeitet.
- Ungültige Eingaben (negativ, Minuten > 59, Rabatt > 100) werden markiert und nicht berechnet.

## 9. Hinweise zur Umsetzung

- Schritt für Schritt vorgehen: zuerst `berechnePreis()` und `tests.html`, bis alle Tests bestehen, danach die Oberfläche.
- Code gut lesbar halten und die wichtigsten Stellen auf Deutsch kommentieren.
- Funktionen aus Abschnitt 7 nicht von selbst einbauen.
