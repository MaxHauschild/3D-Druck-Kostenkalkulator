# 3D-Druck Preisrechner

Eine kleine Web-App, mit der du für einen 3D-Druck-Auftrag die **Selbstkosten**, den **Gewinn** und einen fairen **Endpreis** berechnest. Aus der Kalkulation erstellst du mit einem Klick ein **Angebot als PDF** oder legst einen **Auftrag** an.

Die App besteht nur aus HTML, CSS und JavaScript. Es gibt keinen Server, keine Installation und keine Abhängigkeiten. Sie läuft offline im Browser, und alle Daten bleiben auf deinem Rechner.

---

## Funktionen

**Kalkulation**
- **Mehrere Bauteile** pro Angebot oder Auftrag, jedes mit eigenem Filament, eigener Druckzeit und Stückzahl
- Materialkosten aus Filament, Masse, **Stützstrukturen** und **Purge/Farbwechsel**, jeweils pro Stück
- Maschinenkosten wahlweise **pauschal pro Druckplatte + Strom** oder **detailliert** (Abnutzung + Wartung + Strom pro Stunde)
- Konstruktionszeit als einmaliger Posten pro Bauteil
- Gewinnaufschlag und dazu wahlweise **Rabatt in %** oder ein **fester Endpreis** für die Summe aller Bauteile
- Die Auswertung aktualisiert sich bei jeder Eingabe und warnt, wenn der Preis unter den Selbstkosten liegt
- Eingaben mit Komma oder Punkt (`12,5` und `12.5`), ungültige Werte werden rot markiert

**Angebote**
- Angebot als **PDF** mit Empfänger, einer Position je Bauteil, Rabatt/Nachlass und Gültigkeitsdatum
- Kunden sehen im PDF keine Selbstkosten und keinen Gewinn
- Angebote lassen sich **bearbeiten**. Jede Änderung ergibt eine neue Version (V2, V3 …), die Nummer bleibt gleich
- Ein angenommenes Angebot kann mit einem Klick **als Auftrag übernommen** werden
- Sprechende Dateinamen, z. B. `Angebot_AN-2026-003_V2_Kamera-GmbH_Halterung-Kamera.pdf`

**Aufträge**
- Liste aller Aufträge mit Status (Offen, In Druck, Abgeschlossen), Liefertermin und Notiz
- Kennzahlen: offenes Auftragsvolumen, Auftragswert gesamt, kalkulierter Gewinn
- Jeder Auftrag lässt sich wieder in die Kalkulation laden

**Allgemein**
- Fortlaufende Nummern pro Jahr (`AN-2026-001`, `AU-2026-001`), die auch nach dem Löschen nicht erneut vergeben werden
- Filamentverwaltung: beliebig viele Filamente mit Spulengewicht und Spulenpreis
- Speichern in einer Datei im Projektordner (siehe [Datenspeicherung](#datenspeicherung))
- Auf dem Handy einspaltig und gut bedienbar

---

## Schnellstart

1. Repository herunterladen oder klonen:
   ```bash
   git clone https://github.com/MaxHauschild/3D-Druck-Kostenkalkulator.git
   ```
2. `index.html` per Doppelklick im Browser öffnen. Empfohlen sind **Chrome** oder **Edge**.
3. Unter **Einstellungen** einmal die eigenen Werte eintragen:
   - Filamente mit Spulengewicht und Spulenpreis
   - Maschinenkosten: pauschal oder detailliert, Leistung und Strompreis
   - Stundensatz für Konstruktion und Gewinnaufschlag
   - Absenderdaten für die Angebots-PDFs
4. Unter **Einstellungen → Datenspeicherung** auf **„Neue Datei anlegen …“** klicken und `preisrechner-daten.json` im Projektordner speichern.

Danach kannst du kalkulieren.

---

## Bedienung

### Kalkulation

Oben im Eingabebereich steht für jedes Bauteil ein Reiter. Mit **„+ Bauteil“** fügst du ein weiteres hinzu, ein Klick auf einen Reiter wechselt zum jeweiligen Bauteil. Ein Bauteil mit ungültigen Werten wird rot markiert. Die Auswertung zeigt die Summe aller Bauteile und darunter den Listenpreis je Bauteil.

Trag für jedes Bauteil die Werte aus deinem Slicer ein:

| Feld | Bedeutung |
|------|-----------|
| Filament | Auswahl aus deinen Filamenten, der Preis pro Gramm steht daneben |
| Masse pro Stück | Gewicht des Modells in g |
| Stützstrukturen | optional, zusätzliches Material in g pro Stück |
| Purge / Farbwechsel | optional, Abfall beim Farbwechsel in g pro Stück |
| Druckzeit pro Stück | Stunden und Minuten |
| Konstruktionszeit | einmal für dieses Bauteil, 0 wenn das Modell vom Kunden kommt |
| Stückzahl | ganze Zahl ab 1 |
| Rabatt % / Festpreis | gilt für alle Bauteile zusammen: prozentualer Rabatt auf den Listenpreis oder ein fester Gesamtpreis |

Unter der Kalkulation stehen zwei Knöpfe:

- **Angebot erstellen (PDF):** Kunde, Adresse und Gültigkeit eintragen. Das PDF wird heruntergeladen und unter *Angebote* gespeichert.
- **Auftrag auslösen:** Kunde, Liefertermin und Notiz eintragen (alles optional). Der Auftrag erscheint unter *Aufträge*.

### Angebote bearbeiten

Unter *Angebote* auf **„Bearbeiten“** klicken. Das Angebot wird in die Kalkulation geladen, und oben erscheint ein Hinweis. Ändere die Werte und klicke auf **„Änderungen speichern (PDF)“**. Das Angebot behält seine Nummer, bekommt die nächste Version, und das PDF wird neu erstellt.

Beim Bearbeiten wird mit den **aktuellen** Einstellungen gerechnet. Hast du zwischendurch zum Beispiel Filamentpreise geändert, ändern sich die Kosten. Bei einem Festpreis bleibt der Endpreis gleich, nur der Gewinn verschiebt sich.

---

## Berechnung

Intern wird ungerundet gerechnet, gerundet wird erst bei der Anzeige.

```
preisProGramm       = Spulenpreis / Spulengewicht
materialProStück    = Masse + Stützstrukturen + Purge
Materialkosten      = materialProStück × Stückzahl × preisProGramm

Strom pro Stunde    = Leistung (W) / 1000 × Strompreis (€/kWh)
Maschinenkosten
  pauschal:           Pauschale × Druckplatten (des ganzen Auftrags) + Druckzeit × Stückzahl × Strom pro Stunde
  detailliert:        Druckzeit × Stückzahl × (Abnutzung + Wartung + Strom pro Stunde)
                      mit Abnutzung = Anschaffungspreis / Lebensdauer in Stunden

Konstruktionskosten = Konstruktionszeit × Stundensatz Konstruktion

Selbstkosten        = Material + Maschine + Konstruktion
Listenpreis         = Selbstkosten × (1 + Gewinnaufschlag / 100)
Endpreis            = Listenpreis − Rabatt     (oder fester Endpreis)
Gewinn              = Endpreis − Selbstkosten
```

Bei mehreren Bauteilen wird jedes Bauteil einzeln so berechnet. Die Kosten werden addiert, und Rabatt oder Festpreis gelten für die Summe.

**Im Angebots-PDF** bekommt jedes Bauteil eine eigene Position. Die Konstruktion aller Bauteile steht in einer gemeinsamen Position, jeweils einschließlich Aufschlag. Damit Menge × Einzelpreis im Dokument genau aufgeht, wird der Stückpreis auf Cent gerundet. Dadurch kann der Angebotsbetrag um wenige Cent vom Endpreis der Kalkulation abweichen. Bei einem Festpreis steht genau dieser Betrag im PDF, die Differenz zum Listenpreis erscheint als „Nachlass“ bzw. „Zuschlag“.

### Standardwerte beim ersten Start

| Einstellung | Wert |
|-------------|------|
| Filamente | PLA 20 €/kg · PETG 25 €/kg · ABS 25 €/kg · ASA 30 €/kg · TPU 20 €/500 g |
| Maschinenkosten | detailliert |
| Pauschale pro Druckplatte | 2,00 € |
| Drucker | 600 € Anschaffung · 3000 h Lebensdauer · 0,10 €/h Wartung |
| Strom | 150 W · 0,35 €/kWh |
| Stundensatz Konstruktion | 25,00 €/h |
| Gewinnaufschlag | 30 % |
| Gültigkeit von Angeboten | 30 Tage |

---

## Datenspeicherung

Alle Einstellungen, Filamente, Aufträge und Angebote stehen in **`preisrechner-daten.json`** im Projektordner. Das ist eine lesbare JSON-Datei, die du sichern oder auf einen anderen Rechner mitnehmen kannst.

| Browser | Verhalten |
|---------|-----------|
| **Chrome / Edge** | Die Datei wird einmal ausgewählt, danach wird jede Änderung automatisch hineingeschrieben. Nach einem Neustart des Browsers fragt die App einmal mit „Zugriff bestätigen“ nach. |
| **Safari / Firefox** und jeder Browser über `http://` | Direktes Schreiben in Dateien ist dort nicht möglich. Über „Daten herunterladen“ und „Datei importieren …“ sicherst bzw. lädst du die Datei von Hand. |

Zusätzlich hält die App eine Kopie im Speicher des Browsers (`localStorage`). So bleibt nichts verloren, auch wenn keine Datei verbunden ist.

### Betrieb auf einem Webserver (z. B. Raspberry Pi mit nginx)

Die App läuft auch auf einem einfachen Webserver. Leg alle Dateien in einen Ordner, den der Server ausliefert. Liegt dort zusätzlich eine `preisrechner-daten.json`, dient sie als **Vorlage**:

- **Erster Start in einem Browser:** Hat der Browser noch keine eigenen Daten, übernimmt die App die Vorlage automatisch als Startdaten. Fehlt die Datei oder ist sie nicht erreichbar, gelten die eingebauten Standardwerte, ohne Fehlermeldung.
- **Danach:** Jeder Browser arbeitet mit seinen eigenen, im Browser gespeicherten Daten. Die Vorlage überschreibt sie nie von selbst.
- **„Vorlage vom Server laden“** (Einstellungen → Datenspeicherung) ersetzt die Browser-Daten nach einer Rückfrage durch die Vorlage.
- Über eine `http://`-Adresse erlauben Browser kein direktes Speichern in Dateien. Die App kann die Vorlage auf dem Server daher **nicht verändern**. Um sie zu aktualisieren, lädst du die Daten mit „Daten herunterladen“ herunter und kopierst die Datei auf den Server.

> **Achtung:** Alles, was in `preisrechner-daten.json` auf dem Server steht, kann jeder herunterladen, der den Server erreicht, also auch Kundennamen und Adressen. Leg dort am besten nur Einstellungen und Filamente ab, oder schütze den Ordner, z. B. mit einem Passwort in nginx.

> **Datenschutz:** `preisrechner-daten.json` steht in der `.gitignore` und wird nicht ins Repository hochgeladen. Kundennamen, Adressen und Preise bleiben auf deinem Rechner.

---

## Projektstruktur

```
├── index.html        Oberfläche: Navigation, Seiten, Dialoge
├── style.css         Gestaltung (responsiv, ohne Framework)
├── script.js         Rechenlogik als reine Funktionen (ohne DOM, testbar)
├── pdf.js            PDF-Erzeugung für Angebote, ohne Bibliothek
├── app.js            Bedienung: Formulare, Listen, Navigation, Datendatei
├── tests.html        Automatische Tests im Browser
└── ANFORDERUNGEN.md  Ursprüngliche Anforderungen und Abnahmekriterien
```

Die Rechenlogik in `script.js` greift nicht auf die Seite zu. Deshalb lässt sie sich einzeln testen. `app.js` verbindet sie mit der Oberfläche. Die PDFs schreibt `pdf.js` direkt im PDF-Format, mit den Standardschriften Helvetica und Helvetica-Bold. Umlaute und € funktionieren ohne eingebettete Schriften.

Die „Seiten“ (Kalkulation, Aufträge, Angebote, Einstellungen) liegen alle in `index.html` und werden über die Adresse umgeschaltet (`#/angebote` usw.). So bleibt der Zugriff auf die Datendatei beim Seitenwechsel erhalten.

---

## Tests

`tests.html` im Browser öffnen. Die Seite führt alle Prüfungen aus und zeigt für jede „bestanden“ oder „fehlgeschlagen“. Geprüft werden unter anderem:

- die vier Abnahmefälle aus [ANFORDERUNGEN.md](ANFORDERUNGEN.md)
- Stützstrukturen und Purge, pauschale Maschinenkosten, Festpreis
- Eingabeprüfung (negative Werte, Minuten > 59, Rabatt > 100 % …)
- Lesen und Schreiben der Datendatei, auch ältere Dateiversionen
- Nummernvergabe, Versionen und Dateinamen
- Angebotssummen und der technische Aufbau der PDF-Datei

---

## Noch nicht enthalten

Bewusst noch nicht umgesetzt, als mögliche Erweiterungen:

- Berechnung der Mehrwertsteuer. Ein Hinweis wie „Gemäß § 19 UStG wird keine Umsatzsteuer berechnet“ lässt sich als Zusatztext im Angebot hinterlegen
- Fehldruck-Zuschlag und Nachbearbeitungszeit
- Mindestpreis pro Auftrag und Mengenrabatt-Staffeln
- Rechnungen
- G-Code-Datei einlesen und Masse und Druckzeit automatisch übernehmen
