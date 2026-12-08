# Architektur

## Aktueller Aufbau

HotWireCamSoftware ist derzeit eine lokale Flask-Anwendung. Python erzeugt die
HTML-Seite mit Jinja; der Browser bedient die Planungs-API per JavaScript und zeigt
ein Canvas-Drahtmodell. Es gibt keine Datenbank und keine Anbindung an eine Maschine.
Uploads und Aufträge bleiben im Speicher; Profile werden nach dem Import im Browser
gehalten und für jede Berechnung erneut gesendet.
Nur die Anordnung der Bedienfelder wird auf Wunsch im lokalen Browserspeicher
gehalten; Aufträge und Profile werden dort nicht gespeichert.

| Bestandteil | Aufgabe |
| --- | --- |
| `start.cmd` | Windows-Starter: lokale Python-Umgebung, aktueller Projektordner und Browseröffnung |
| `scripts/install-debian.sh` | Interaktive Erstinstallation aus GitHub auf Debian 13 mit eigenem Dienstbenutzer |
| `scripts/hotwirecam.service.in` | Vorlage für Gunicorn und systemd im LXC-Container |
| `requirements-debian.txt` | Linux-Betrieb: bestehende Anforderungen plus Gunicorn |
| `app.py` | Flask-App: `GET /`, `POST /api/import`, `POST /api/plan`, Eingabefehler als JSON |
| `profiles.py` | Vektorimport mit ezdxf/svgelements; Kurvenannäherung, Einheiten und Konturverschachtelung |
| `cam.py` | Konturen, gemeinsame Liniensequenzen, Abbrand, Projektion, Raumprüfung, G-Code |
| `routing.py` | Räumliche Zuordnung von Innenkonturen, kurze geprüfte Verbindungen und rekursiver Schnittweg |
| `nc_program.py` | Eigenen G-Code rücklesen, Modal-/Heizstatus prüfen, ausgegebene Bahn mit Planung vergleichen |
| `version.py` | Enthält `__version__` als zentrale Versionsnummer |
| `templates/index.html` | Deutschsprachiges Auftragsformular und Vorschau-/Exportbereich |
| `static/css/style.css` | Gestaltung und responsive Darstellung |
| `static/js/cam.js` | Imports, Formularzustand, Aufbereitung der Live-Szene, Animation, `.nc`-Download |
| `static/js/bridges.js` | Relative Übergangspositionen, Regler, Griffziehen und Abbruch der Lochverbindungen |
| `static/js/layout.js` | Bedienfelder verschieben, Breite wählen, Layoutentwurf und lokale Speicherung |
| `static/js/program.js` | Zwischenposition und Wiedergabe aus rückgelesenen G0/G1-Sätzen, F und Heizstatus |
| `static/js/workspace.js` | Canvas-Zeichnung von Arbeitsraum, Block, Bemaßung, Konturentwurf und berechneten Bahnen |
| `requirements.txt` | Flask, ezdxf, svgelements und Shapely; Versionsbereiche in der Datei |
| `tests/` | Import-, Planungs- und API-Tests sowie optionaler Edge-/Chrome-Browsertest |

## Ablauf einer Anfrage

Die Seitennavigation markiert den aktuellen Arbeitsbereich dynamisch in `cam.js`.
Ankerklicks und Hashwechsel aktualisieren die Auswahl direkt; beim Scrollen und
bei Größenänderungen folgt sie der Abschnittsposition im Browser. Die Linkziele
werden anhand ihrer tatsächlichen Position sortiert, auch nach Layoutänderungen.
Am Seitenende wird der letzte dieser Bereiche aktiv. `aria-current="location"` kennzeichnet
den aktiven Link zusätzlich für assistive Technologien.

1. Der Browser ruft `http://127.0.0.1:5001/` auf.
2. Die Route `index()` rendert `templates/index.html`.
3. Der Context Processor `inject_version()` stellt `app_version` aus `version.py` bereit.
4. Der Browser lädt das Stylesheet über die statische Flask-Route nach.

## Anpassbares Bedienlayout

`#workspace-panels` ist ein CSS-Grid mit zehn eigenständigen Karten. Alle Karten,
einschließlich Vorschau und Export, gehören zu `#job-form`. Stabile `data-layout-id`
kennzeichnen Maschinenmaße, Rohteil, Nullpunkte, Vorschau, Schneidparameter,
Zugänge, Stromregler, XY-/UV-Profileinstellungen und Export. `data-layout-width` enthält `full`
oder `half`. Oberhalb von 1100 px Fensterbreite stehen zwei halbe Karten bei
passender Reihenfolge nebeneinander; darunter werden alle Karten einspaltig.

`layout.js` lädt vor der CAM-Bedienung die gespeicherte Reihenfolge und verschiebt
die vorhandenen DOM-Knoten. Feldnamen, Formularzuordnung, Ereignisbehandlung,
Dateiauswahl, Canvas und laufender CAM-Zustand bleiben erhalten. Die DOM-Reihenfolge
bestimmt auch die Tastaturreihenfolge; CSS-`order` wird nicht verwendet.
Layoutwerkzeuge haben keine Auftragsfeldnamen und sind von der
Eingabeinvalidierung in `cam.js` ausgenommen. Ein Formularreset durch den
Demoauftrag übernimmt anschließend wieder die aktuelle Layoutbreite.

Der Layoutmodus arbeitet mit einer Kopie des aktuellen Layouts. Pointer-Ereignisse
am Griff unterstützen Maus und Touch; Zielmarkierung und automatisches Scrollen
am Fensterrand begleiten das Ziehen. Erst Loslassen verschiebt die Karte; Escape,
Pointerabbruch oder Fokusverlust brechen den Ziehvorgang ab. Schaltflächen und
Pfeiltasten/Pos1/Ende bieten eine Tastaturalternative. „Abbrechen“ stellt die Kopie
wieder her; „Standardlayout“ setzt nur den Entwurf zurück. Ein
`workspace-layout-change`-Ereignis aktualisiert die Seitennavigation.

Erst „Speichern“ schreibt `localStorage['hotwirecam.workspace-layout.v1']` als
`{version: 1, panels: [{id, width}, ...]}`. Die Schemaversion ist unabhängig von
der Anwendungsversion, damit das Layout bei Updates erhalten bleibt. Unbekannte
oder doppelte Kennungen werden ignoriert, fehlende Karten mit ihren Standardbreiten
ergänzt und ungültige Breiten ersetzt. Ungültiges JSON oder eine unbekannte
Schemaversion laden das Standardlayout mit Hinweis. Bei gesperrtem Speicher bleibt
das Layout für die aktuelle Seite bedienbar; fehlende Persistenz wird angezeigt.

Es gibt keine Layout-API, keine neue Abhängigkeit und keine Anmeldung für diesen
Modus. Die Einstellung gilt je Browserprofil und Origin (Protokoll/Host/Port),
nicht zentral für alle Benutzer oder Geräte. Auftrags-/Profildaten und
Maschinenfreigaben sind kein Bestandteil des gespeicherten Layouts.

## Betrieb im Debian-13-LXC-Container

Der Installer läuft innerhalb des vorhandenen Containers als root. Er prüft Debian
13, systemd, neue Zielpfade und Benutzer, fragt GitHub-Quelle/Branch oder Tag,
Dienstbenutzer, Verzeichnis, Bind-Adresse und Port ab und zeigt die Auswahl vor
der Installation. Standard: `wyro`, `/opt/hotwirecam`, `0.0.0.0:5001` und `main`.
Er installiert Betriebssystempakete, klont das öffentliche HTTPS-Repository als
Dienstbenutzer, erstellt eine eigene Python-Umgebung und installiert
`requirements-debian.txt`. Der App-Import und die vorhandenen Unit-Tests müssen
vor der Dienstaktivierung erfolgreich sein.

Die aus dem geklonten Repository geladene Dienstvorlage wird nach
`/etc/systemd/system/hotwirecam.service` geschrieben. Gunicorn lädt `app:app`
direkt; der lokale `__main__`-Starter mit Browseröffnung wird nicht ausgeführt.
Zwei Worker mit je zwei Threads bedienen HTTP; das Zeitlimit beträgt 120 Sekunden.
Diese Werte sind Betriebsvorschläge, keine gemessenen Leistungsgrenzen.
Der Dienst läuft ohne Root-Rechte mit `NoNewPrivileges` und protokolliert in das
systemd-Journal. Die Vorlage verlangt für die LXC-Kompatibilität keine zusätzlichen
Mount-Namespaces. `/var/lib/hotwirecam` ist das Home-Verzeichnis des Dienstbenutzers.
Nach Aktivierung prüft der Installer Dienststatus und HTTP-Erreichbarkeit lokal.
Die Erreichbarkeit vom PC muss zusätzlich geprüft werden.

`/etc/hotwirecam/install.conf` hält Repository, gewählten Ref, installierten Commit,
Benutzer, Pfad und Netzwerkparameter für ein späteres Update-Script fest; sie
steuert den Dienst nicht unmittelbar. Erstinstallation und späteres Update werden
getrennt: Vorhandene Pfade, Benutzer oder Dienste führen zum Abbruch, es gibt keinen
automatischen Rollback. Abgebrochene Installationen bleiben zur Diagnose erhalten.

Der manuell geprüfte Updateweg verwendet eine Sicherung und einen separaten
Git-Worktree für Tests mit der vorhandenen Python-Umgebung. Nach Fast-forward
im Installationsverzeichnis und systemd-Neustart wird die Anwendung extern
geprüft. `INSTALLED_COMMIT` in `install.conf` muss separat nachgeführt werden.
Details und Prüfgrenzen stehen in
[INSTALLATION_DEBIAN.md](INSTALLATION_DEBIAN.md#7-updates-und-prüfstand).

Das Update-Script ist noch nicht implementiert. Python-Abhängigkeiten sind über
Versionsbereiche definiert, nicht vollständig durch eine Lockdatei festgeschrieben.

Der Standardbetrieb ist HTTP im vertrauenswürdigen LAN. Anmeldung, TLS und
öffentlicher Internetbetrieb sind nicht eingerichtet; Firewalls und LXC-Host
werden nicht verändert. Die vollständige Installation auf Debian 13 LXC ist noch
auf dem Zielsystem zu prüfen. Siehe [Installationsanleitung](INSTALLATION_DEBIAN.md).

## Import und Planungsdaten

Der Dateiimport befindet sich ausschließlich in „Arbeitsraum & Drahtweg“.
Ein gemeinsames verborgenes Dateifeld wird über den Importknopf geöffnet;
`insert-side` bestimmt für Dateiauswahl und Drop das Ziel XY oder UV.
Ein gemeinsamer Einheitenfaktor unter „DXF-Importoptionen“ gilt für den nächsten
Import einer einheitenlosen DXF. Die separaten Profilkarten enthalten nur noch
Dateiinformationen, Konturauswahl, Position, Skalierung, Start/Ende und Richtung.
Die Checkbox im Importbereich verwendet im Browser dieselben importierten Daten
und dieselbe Konturauswahl für beide Seiten. Währenddessen ist das UV-Importziel
gesperrt und eine zuvor gewählte UV-Seite wird auf XY umgestellt. Die UV-Konturauswahl
ist ebenfalls gesperrt; Start/Ende und Richtung bleiben unabhängig.
Der Browser koppelt die Mittelpunkte der skalierten gesamten Dateiausdehnungen:
`Zentrum = Position + skalierte Ausdehnung / 2`. Bei Positions-/Skalierungsänderung
einer Seite wird die andere Positionsangabe entsprechend nachgeführt. Dies gilt
auch für verschiedene Dateien, Import, Zentrierung und Umschalten der Übernahme.
Die API erhält weiterhin explizite Koordinaten und erzwingt diese UI-Kopplung nicht.
Ein separates UV-Profil samt Konturauswahl bleibt zum Wiederherstellen erhalten.
XY-Neuimporte und Konturwechsel aktualisieren die Übernahme; ein ungültiger oder
laufender XY-Import verhindert die Planung auch für UV. Die Planungsanfrage enthält
weiterhin beide Profile und übernimmt explizit `uv_contour` aus `xy_contour`.
Umschalten verwirft vorhandene Vorschau und Export. Das Demobeispiel setzt die
Option zurück und lädt wieder zwei getrennte Profile.

`POST /api/import` erhält ein Multipart-Feld `file` und optional `unit_scale`
(mm pro Einheit für einheitenlose DXF). Die Antwort enthält `contours` als Listen
von `[x,y]`-Punkten in mm, `notes` und `parents` (Index der kleinsten umschließenden
Kontur oder `null`). Die Verschachtelung wird geometrisch bestimmt, unabhängig
von SVG-Füllung, Unterpfad-Reihenfolge oder Laufrichtung. Es wird kein Serverpfad geöffnet oder gespeichert.
Maximal 4 MiB pro Anfrage, 100 Konturen und insgesamt 20000 Punkte je Profil.
Dateiendung und Inhalte werden auf unterstütztes Format geprüft, nicht der Dateipfad.

SVG: physische Maße, viewBox und Transformationen über svgelements, 96 dpi und
Y-Spiegelung. Unterstützt werden Pfade und geometrische Grundformen; mehrere
Unterpfade werden getrennte Konturen. Text, Bilder, Masken, Clipping, Scripts und
externe Referenzen werden abgewiesen. Texte vorher in Pfade umwandeln.
Die Kurvenannäherung prüft Zwischenpunkte rekursiv mit 0,03 mm Zielabweichung;
dies ist keine garantierte maximale Gesamtabweichung für jede SVG-Geometrie.

DXF: ASCII-DXF im Modellbereich mit LINE, ARC, CIRCLE, ELLIPSE, SPLINE,
LWPOLYLINE und POLYLINE. ezdxf nähert Kurven mit 0,03 mm Abflachungstoleranz an.
Konturen müssen in Z=0 liegen. Eindeutige Endpunkte loser Linien werden innerhalb
von 0,00001 mm verbunden; Lücken werden nicht automatisch überbrückt.
Andere Objekte (z. B. INSERT, TEXT, HATCH) werden mit Fehler abgewiesen und müssen
vorher aufgelöst werden. Header-Einheiten haben Vorrang vor dem Eingabefaktor.

`POST /api/plan` erhält zwei importierte Profile (`xy`, `uv`) und die Formularfelder
als JSON. Fehlerhafte Eingaben ergeben HTTP 400 mit `error`, zu große Anfragen 413.
SVG-Importantworten enthalten zusätzlich `corners`: je Kontur die Koordinaten
echter Ecken an nicht tangentialen Segmentübergängen, einschließlich Konturschluss.
Diese Informationen bleiben beim Senden des Profils erhalten. Intern trägt
`Contour` sie durch Positionierung, Richtungswahl, Teilschnitt und Abbrandkorrektur.
DXF und ältere Profildaten ohne `corners` verwenden weiterhin die konservative
Eckerkennung an allen nichtkollinearen Stützpunkten. SVG-Dateien müssen nach
dem Update erneut importiert werden; reine Linienpolygone besitzen keine
Informationen über ursprüngliche Kurven.
Die Antwort enthält die nominelle Achsbahn `nominal`, korrigierte Achsbahn `path`,
Punkte in den Profilebenen `sections`, Start/Ende, Raummaße, Blockmaße (`block`),
Hinweise und optional `gcode`. `auto_access: true` aktiviert die automatische
Randzugangssuche, `access: true` weiterhin manuelle Zugangspunkte; beide zusammen
oder automatische Randzugänge zu einer einzeln gewählten Kontur im Modus `inner`
werden abgewiesen. Die gemeinsame Außen-/Lochplanung kann den automatischen
Randzugang der Außenkontur verwenden. Ohne diese Flags bleibt
die Kontur ohne zusätzliche heiße Zugänge. Die Oberfläche aktiviert `auto_access`
standardmäßig. `access_enabled` kennzeichnet die heißen Zugangssegmente in der
Antwort. `approach` enthält die kalten XYUV-Achspositionen im Planungsraum vom
Maschinennullpunkt zum Einschaltpunkt oder `null`; sie sind getrennt von
`path`/`sections`. `approach_error` enthält
eine fehlende freie Anfahrt/Ausfahrt als Exporthindernis, ohne die geometrische
Schnittvorschau zu verwerfen. `start`/`end` bezeichnen weiterhin den
Materialweg ab Zugang beziehungsweise bis Austritt, nicht den M3-Einschaltpunkt.

Seit 0.2.9 aktiviert `auto_start: true` bei automatischem Randzugang und zwei
vollständigen geschlossenen Umläufen die gemeinsame Startwahl auf gleicher
nomineller Höhe. Die Oberfläche aktiviert diese Option standardmäßig; fehlt
sie in einer API-Anfrage, bleiben die eingestellten Konturstarts erhalten.
`contour_phase` in der Antwort ist der gewählte gemeinsame Umlaufparameter
zwischen 0 und 1 oder `null`, wenn keine Startwahl übernommen wurde. Er ist
kein Prozentwert der einzelnen Konturlängen. Beim manuellen Versetzen eines
Zugangs sendet der Browser diesen Parameter zurück, einschließlich Phase 0,
damit Nenn-/Abbrandstart und Eckpaare erhalten bleiben. Datei-, Kontur-,
Start-/End-, Richtungs-, Korrekturmodus-, Lochoptions- oder Profilübernahmewechsel
verwerfen diesen Parameter; Platzierung und Skalierung erhalten ihn.
`heating_start` ist dieser Einschaltpunkt als XYUV-Achsposition im Planungsraum.
`heat_lead` enthält bei zusätzlichem Vorlauf `[heating_start, start]`, sonst
`null`. `heat_lead_mm: 10` ist der geforderte Mindestabstand zum Rohteil;
bei schon außen liegenden manuellen Zugängen kann der ergänzte Weg kürzer sein
oder entfallen. `path`, `sections` und `machine_path` behalten den Materialweg;
`program` enthält zusätzlich den tatsächlich ausgegebenen äußeren Vorlauf.
`machine_zero_x` und `machine_zero_u` sind optional, positiv und höchstens
`width/2`; ohne Angabe gilt `width/2`. Y/V-Schalter liegen fest bei 0. Die Antwort
enthält `machine_zero` und den getrennten `raw_origin` (untere linke Blockecke)
im Planungsraum. `machine_path` enthält `path` minus `machine_zero`, also die
Maschinenkoordinaten für den Materialweg. Änderungen der
Schalterlage verschieben keine Profile und keinen Rohteil.
`program` enthält die geprüfte Rücklesung des ausgegebenen Textes: je Bewegung
`from`/`to` in Maschinenkoordinaten, `command`, `heater_on` (M3-Anforderung),
`power_s`, `feed`, vierdimensionale `length`, `duration_seconds` (nur G1),
`line`/`text` der tatsächlichen Codezeile und `phase`
(Anfahrt/Heizvorlauf/Ein-/Ausfahrt/Kontur).
Positionswerte entsprechen der ausgegebenen Rundung auf fünf Nachkommastellen.
`source: export` kennzeichnet genau den Downloadtext. Ohne bestätigten S-Bereich
wird derselbe Postprozessor intern mit M3 ohne S verwendet und als
`source: preview` geprüft. Dieser Text wird nicht als Export bereitgestellt;
es wird kein Hardware-S-Wert erfunden. `power_percent` bleibt die angeforderte
Leistung. Bei fehlender freier Anfahrt/Ausfahrt ist `program: null` und die
geometrische Vorschau bleibt ohne Programmwiedergabe erhalten.
Seit 0.2.0 sind `block_width`, `block_height` und `block_span` Pflichtfelder.
Manuelle Eingaben `z_xy`/`z_uv` werden nicht mehr ausgewertet; diese Werte werden
nur noch als berechnete Profilebenen in `room` zurückgegeben.

## Geometrie und Abbrand

1. Gesamte Datei an ihrer unteren linken Ecke normalisieren, skalieren und im Raum
   positionieren. Eine ausgewählte Kontur je Datei verwenden. Geschlossene Konturen
   gegen den Uhrzeigersinn orientieren; danach optionale Umkehr und Start-/Endanteile.
2. Konturen an echten Ecken aufteilen und diese ab dem gewählten Start
   in Laufrichtung paarweise zuordnen. Beim SVG-Import werden einseitige
   Tangentennäherungen der ursprünglichen Segmente verglichen (Parameterabstand
   1e-6, relative Kreuzprodukt-Toleranz 1e-4); Abflachungsstützpunkte innerhalb
   eines Bogens oder einer Bezierkurve sind keine Ecken. Kreise können daher
   unterschiedliche Radien und Stützpunktzahlen haben. Ohne SVG-Eckinformationen
   zählen weiterhin alle Richtungswechsel (relative Kreuzprodukt-Toleranz 1e-10);
   zusätzliche kollineare Punkte zählen nicht als Ecken.
   Bei unterschiedlicher Anzahl der Teilabschnitte wird die Planung abgewiesen.
   Nur innerhalb jedes Eckpaars proportional zur jeweiligen Abschnittslänge
   interpolieren: Beide Profile erreichen die nächste Ecke im selben G1-Block.
   Die Unterteilung entsteht automatisch ausschließlich aus den relativen
   Wegpositionen aller Stützpunkte beider Abschnitte. Dadurch bleibt die
   Kurvenauflösung erhalten, gerade Strecken erhalten keine künstlichen
   Zwischenpunkte. Es gibt keine einstellbare Mindestanzahl; ältere
   `segments`-Anfragefelder werden ignoriert. Die Antwort enthält unter `segments`
   weiterhin die tatsächlich berechnete Anzahl korrigierter Kontursegmente.
   Positionen innerhalb von 1e-7 mm auf dem längeren Abschnitt werden zusammengeführt.
   Eckkoordinaten werden exakt übernommen. Maximal 5999 gemeinsame
   Segmente; bei Überschreitung Geometrie vereinfachen. Diese konservative Zuordnung
   setzt korrespondierende Start-/Endpunkte, Laufrichtungen und echte Eckfolgen
   voraus; eine semantische Erkennung von Formmerkmalen ist nicht implementiert.
3. Zuerst das vollständige **Nennprogramm als strukturierte Bewegungsblöcke** auf der
   Kontur einschließlich gerader Ein-/Ausfahrt erzeugen. Danach Abbrand anwenden:
   Shapely-Polygonbuffer außen positiv/innen negativ, offene Linien mit offset_curve.
   Ecken verwenden Mitre-Verbindungen mit dem Bibliothekslimit. Leere/zerfallene
   Offsets und stark entfernte innere Details werden abgewiesen. Den ursprünglichen
   Anfang auf die korrigierte Kontur projizieren, Start/Endanteile dort anwenden und
   erneut über Eckpaare unterteilen. Echte SVG-Ecken werden über den Schnitt
   der versetzten Nachbarkanten übertragen; entfernte oder durch das Mitre-Limit
   begrenzte Ecken werden abgewiesen. Beginnt ein SVG an einer echten Ecke,
   beginnt auch die Abbrandbahn an deren versetzter Ecke. Vollständige Runden
   schließen mit exakt gleichen Anfangs-/Endkoordinaten, um numerische
   Selbstüberschneidungen am Konturschluss zu vermeiden. Durch Offsets veränderte Eckanzahlen
   müssen zusammenpassen; andernfalls wird abgebrochen. Erst zum Schluss werden
   die G-Code-Textzeilen geschrieben.
4. Der Block steht mittig in X/U und zwischen den Achsebenen, unten bei Y/V = 0.
   `block_width <= width`, `block_height <= height`, `block_span <= span`;
   alle Maße müssen positiv sein (Blocklänge mindestens 0,001 mm).
   Die Stirnflächen ergeben `z_xy = (span − block_span)/2` und
   `z_uv = (span + block_span)/2`, beide ab linker Achsebene gemessen.
   Der gerade Draht wird linear auf die Achsebenen bei z=0 und z=span extrapoliert.
   Auch dort müssen nominelle und korrigierte Wege inklusive Ein-/Ausfahrt im Raum
   bleiben. X/U reicht von `−width/2` bis `+width/2`, Y/V von 0 bis `height`.
   Alle importierten Nennkonturen müssen in die Blockstirnflächen passen;
   die Achsprojektion wird für das ausgewählte Konturpaar geprüft.
   Bei manuellen Zugängen oder deaktivierter Automatik dürfen Abbrandwege und
   Zugangspunkte außerhalb des Blocks liegen, müssen aber einschließlich
   Achsprojektion innerhalb des Maschinenraums bleiben. Bei automatischem Zugang
   muss auch die vollständige korrigierte Kontur in die Blockstirnflächen passen;
   die geraden Zugänge zwischen Rand und Kontur bleiben dadurch ebenfalls im Block.
5. Nominelle und korrigierte vollständige Profile und tatsächliche Teilschnitte
   werden an 21 Positionen zwischen den Profilebenen auf Überschneidung/Kollaps geprüft.
   Eine konische Form ist zulässig; auf einen Punkt kollabierte Profile sind es nicht.

Ein Auftrag bearbeitet das gewählte Konturpaar und standardmäßig seine enthaltenen
geschlossenen Konturen. `include_holes: false` beschränkt ihn auf das gewählte Paar,
etwa für Teilschnitte. Im Modus `inner` bleibt die bisherige manuelle Planung einer
einzeln gewählten Innenkontur erhalten. Manuelle Ein-/Ausfahrt bleibt bei der
Abbrandkorrektur am benutzerdefinierten Zugangspunkt verankert. Danebenliegende
Außenkonturen werden nicht automatisch verkettet.

### Gemeinsame Außen-/Innenkonturplanung

`contour_route()` berechnet die Verschachtelung aus den übergebenen Punkten erneut;
Importmetadaten sind keine Vertrauensgrundlage. Sich berührende oder überlappende
geschlossene Konturen werden bei gemeinsamer Planung abgewiesen. Beide gewählten
Außenprofile müssen einen vollständigen Umlauf beschreiben. Pro Elternpaar müssen
gleich viele Kinder vorhanden sein. `routing.match_children()` minimiert die Summe
der quadrierten Abstände ihrer Flächenschwerpunkte, normiert auf die jeweilige
Eltern-Boundingbox (ungarisches Verfahren). Die Zuordnung ist geometrisch, keine
semantische Erkennung von Formmerkmalen. Sie wird rekursiv auch auf Inseln angewendet.

Jedes Konturpaar wird einzeln synchronisiert. Die gemeinsame Parametrisierung teilt
die echten Eckabschnitte gleichmäßig auf; innerhalb eines Abschnitts gilt die
normierte Bogenlänge. Dadurch bleiben beide Drahtenden und Nenn-/Abbrandbahn
beim Verschieben eines Übergangs korrespondierend.
Für DXF-/Altdaten werden die bisherigen nichtkollinearen Ecken auch zur
Übertragung auf die Abbrandkontur verwendet. Der Außenstart wird innerhalb
desselben Eckabschnitts auf den Offset abgebildet; numerisch doppelte Punkte
an einem prozentual gewählten Eckstart werden vor der Zuordnung entfernt.
Die Außenkorrektur wechselt
mit der Verschachtelung zu Innenkorrektur und zurück; `center` belässt alle Umläufe
auf der Kontur. Kollaps- und Achsraumprüfungen gelten für jeden Umlauf.

Verbindungskandidaten entstehen aus nächsten Randpunkten beider Stirnflächen,
Stützpunkten und zusätzlichen Parameterproben. Kurze geradlinige Kandidaten werden
zuerst geprüft; innerhalb der Importauflösung gleichwertige Längen bevorzugen
einen Übergang nahe dem Konturanfang. Das ergibt beim konzentrischen Ring einen
radialen Zugang am Anfang. Es ist eine lokale Kandidatensuche ohne Nachweis eines
globalen Optimums. In 21 Querschnitten werden Nenn- und Abbrandgeometrie geprüft:
Kinder müssen vollständig und ohne Berührung innerhalb ihrer Eltern liegen,
Geschwister bleiben getrennt. Schlitze dürfen die Elternkontur nicht verlassen,
kein Lochinneres vorzeitig durchqueren und keine andere Verbindung kreuzen.
Manuelle Schlitze werden zuerst berücksichtigt, automatische daran vorbeigeplant.

`routing.stitch()` baut den durchgehenden Weg auf: auf der Elternkontur bis zum
Übergang, geradlinig zum Kind, dessen vollständiger Umlauf samt weiterer Abstecher,
exakt über dieselbe Verbindung zurück und auf der Elternkontur weiter. Die bewusst
rückverfolgten Schlitze sind kein einfacher Polygonring; deshalb erfolgt die
Flächenprüfung auf den einzelnen Umläufen und der Verschachtelung. Jeder Schlitz
bleibt als Schnitt im Werkstück. Höchstens 20000 Bewegungspunkte im gemeinsamen
Materialweg; die Begrenzung auf 6000 Punkte je synchronisiertem Umlauf bleibt bestehen.
Der gesamte Materialweg durchläuft die vorhandene Achsprojektion, Raumprüfung,
G-Code-Ausgabe und Rückprüfung mit G1/F und eingeschalteter Heizung.

Manuelle Parameter stehen in `bridges: [{xy_contour, uv_contour, parent, child}]`;
Konturindizes sind ganzzahlig, Positionen reichen von 0 bis 100. Ungültige,
doppelte oder nicht mehr zugehörige Einträge ergeben HTTP 400. Die Antwort enthält
`contour_count`, `bridges` mit Nenn-/Abbrand-Endpunkten, Zuordnung und manueller
Kennzeichnung sowie `route_contours` mit den einzeln parametrisierten Umläufen.
Diese Führungsdaten dienen der Vorschau und Griffprojektion, nicht einer zweiten
Planung im Browser. Prozentwerte der Übergänge folgen der gemeinsamen
Eckabschnittsparametrisierung und sind unabhängig von Start-/End-Weganteilen.

`bridges.js` hält nur manuelle relative Positionen. Rosa Griffe rasten auf den
zugehörigen Umläufen ein, auch in räumlicher Ansicht; Regler bieten eine
Tastaturalternative. Beide Drahtenden werden gemeinsam entlang ihrer Zuordnung
verstellt. Escape/Pointerabbruch stellt den vorherigen Entwurf wieder her. Jede
Änderung verwirft Export/Programm und wird mit dem bestehenden Revisionsschutz
neu geprüft. Während einer ungültigen Anpassung bleiben Führungsdaten und Regler
zur Korrektur verfügbar; ihre gestrichelte Vorschau ist keine Freigabe. Datei-,
Kontur-, Start-/End-, Richtungs- oder Profilübernahmewechsel verwerfen Anpassungen;
Platzierung und Skalierung erhalten die relativen Positionen. Es erfolgt keine
Speicherung der Lochverbindungen im Browserspeicher.

Ohne zusätzliche Startwahl erhält der automatische Zugang die korrespondierenden Konturstarts/-enden.
Er sucht je Ein- und Ausfahrt einen gemeinsamen Punkt beider Blockstirnflächen:
auf Oberkante und beiden Seiten werden die Projektionen der vier nominellen/korrigierten
Endpunkte, deren Mittelwert und die oberen Kantenecken als Kandidaten geprüft.
Unterkante und beide unteren Ecken sind gesperrt, weil der Block direkt aufliegt.
Dies gilt auch für ausdrücklich manuelle Ein-/Austrittspunkte an der Unterkante. Die
Summe der vier geraden Zugangslängen bestimmt den günstigsten gültigen Kandidaten;
dies ist keine globale Optimierung von Konturstart oder Materialausnutzung.
Nenn- und Abbrandzugänge werden an denselben 21 Zwischenquerschnitten gegen
die jeweils vollständige Kontur geprüft. Bei geschlossenen Konturen darf die
Gerade das um 1e-7 mm verkleinerte Polygon nicht berühren; Randberührung ist erlaubt.
Bei offenen Konturen werden die letzten 1e-6 mm des Zugangs für den erlaubten
Endpunktkontakt ausgenommen. Ohne gültigen Kandidaten erfolgt ein Fehler mit
Hinweis auf Start-/Endänderung oder manuelle Zugänge. Einzeln gewählte Innenkonturen
im Modus `inner` bleiben bei manuellen Randzugängen.

Bei aktivierter Startwahl kommen gemeinsame Parameter der Nennkonturknoten
und Schnittpunkte mit den bisherigen Starthöhen als Alternativen hinzu. Beide
Profile müssen an derselben Parameterposition wieder ihre eigene bisherige
Höhe erreichen. Nenn- und Abbrandumlauf werden gemeinsam zyklisch verschoben,
ohne Richtungswechsel oder unabhängiges Neuzuordnen von XY-/UV-Ecken. Bei
DXF/älteren Profildaten werden erkannte Ecken auch für die Abbildung des
Nennstarts auf den Offset verwendet. Für jede Alternative werden freie Zugänge
und Heizvorlauf geprüft. Die Summe der vierdimensionalen Achsweglängen von
G0-Kaltanfahrt, äußerem Heizvorlauf und Ein-/Ausfahrt entscheidet; der unveränderte
Konturumfang muss nicht erneut bewertet werden. Ein- und Ausfahrt verwenden
denselben Randpunkt und Schlitz. Dies ist eine lokale Auswahl auf gleicher Höhe,
keine globale Startpunkt- oder Zeitoptimierung. Offene Konturen und Teilschnitte
werden nicht verschoben. Bei Lochschnitten beginnt `routing.stitch()` den
äußeren Umlauf am gewählten Parameter; Lage und identischer Rückweg der
vorhandenen Lochverbindungen bleiben erhalten.

Für Eintrittskandidaten prüft die Automatik zusätzlich eine freie Kaltanfahrt
mit 10 mm Heizvorlauf. Sie bevorzugt unter den gültigen Kandidaten die mit
ausreichendem Verfahrraum; ohne geeigneten Heizpunkt bleibt eine geometrische
Zugangsvariante als Entwurf sichtbar, Export und Programmwiedergabe sind gesperrt.
`heating_approach()` versetzt den gemeinsamen Randpunkt auf beiden Seiten um
genau 10 mm normal nach außen: links/rechts in X/U, oben in Y/V. Das ist eine
räumliche Strecke je Blockseite, keine 10-mm-Länge des vierdimensionalen
Achsvektors. Bei einem bereits außen liegenden manuellen Zugang wird nur der
fehlende Abstand bis mindestens 10 mm ergänzt; größere Abstände bleiben bestehen.
Alle Achspunkte müssen im Schneidraum liegen. Der anschließende G1-Vorlauf
erfolgt in Luft bis zum Zugang und wird getrennt vom Materialweg geführt.

Die Kaltanfahrt beginnt im Planungsraum bei `machine_zero`, standardmäßig
`[width/2,0,width/2,0]`. Dieser Punkt entspricht im Export den per Kontaktschalter
gesetzten Maschinenkoordinaten `[0,0,0,0]`; er ist weder Rohteilnullpunkt noch
Konturstart. Der Rohteil bleibt mittig mit Unterseite bei Y/V = 0.

`cold_approach()` sucht einen Weg im Graphen aus Maschinenstart, Einschaltpunkt,
bei Heizvorlauf um 10 mm nach außen versetzten oberen Blockecken und beiden
oberen Raumecken. Außerhalb des Raums liegende Hilfsknoten entfallen. Dijkstra minimiert die
Summe der vierdimensionalen Achsweglängen. Eine Teilbewegung ist nur zulässig,
wenn ihre gesamte X/Y/U/V-Koordinatenhülle links, rechts oder oberhalb des Blocks
liegt. Die konservative Prüfung umfasst auch zeitlich unabhängig schnellfahrende
Achsen; ein gerader, koordinierter G0-Verlauf wird nicht vorausgesetzt. Eine
Anfahrt zur gegenüberliegenden Seite führt dadurch über den Block statt unter
ihm hindurch. Alle Knoten bleiben im Maschinenraum. Eine positive Schalterlage
innerhalb des aufliegenden Rohteils führt zur Exportsperre. Auch der heiße
Endpunkt muss außerhalb seitlich oder oben liegen; es wird keine zusätzliche
Rückfahrt exportiert. Diese Prüfung gilt für automatische und manuelle Zugänge.
Ein innerer Einfädelpunkt ohne von außen erreichbaren Zugang liefert weiterhin
eine geometrische Schnittvorschau, aber keinen Export ab Maschinennullpunkt.

Außenkanten dürfen berührt werden; Drahtdicke, Spannmittel und Hindernisse im
Außenraum sind nicht modelliert. Der aufliegende Block wird berücksichtigt,
eine zusätzliche Sicherheitszugabe wird ohne Hardwaredaten nicht erfunden.

Die Prüfung von 21 Querschnitten ist eine Stichprobe, kein vollständiger Nachweis
der Schneidbarkeit. Thermik, Drahtdurchhang, lokale Schnittgeschwindigkeit,
Neigungsabhängigkeit des Abbrands, Spannmittel und Hindernisse sind nicht modelliert.
Der Abbrandradius gilt konstant in beiden Profilebenen. Er ist ein Mess-/Erfahrungswert.

## G-Code und Vorschau

Der Maschinenablauf setzt alle Maschinennullpunkte per Kontaktschalter: X/U auf
der positiven Seite, Y/V unten auf Auflagehöhe. Die Vorschau verwendet weiterhin
den mittigen Planungsraum, der G-Code wird in die Schalterkoordinaten umgerechnet.
Maschinen- und Rohteilnullpunkt sind getrennt gekennzeichnet;
Schalterauswertung, Tastatur-Jogging und Maschinenanbindung sind nicht implementiert.
Die Canvas-Vorschau zeigt Blockstirnflächen und die
X/U-Mittellinie; das statische Maschinenmodell bleibt illustrativ.

Die Canvas-Ansicht wird bereits während der Eingabe aufgebaut: Raum aus
`width/height/span`, Block aus seinen drei Maßen und automatisch ermittelten
Profilebenen. Halbtransparente Blockflächen und Maßlinien zeigen Breite, Höhe,
Länge, beide Achsebenenabstände, X/U-Randabstände und oberen Freiraum.
`cam.js` normalisiert importierte Konturen wie der Planner an der unteren linken
Dateiecke, skaliert und verschiebt sie für die unverbindliche Sofortanzeige.
Alle Konturen bleiben sichtbar, die gewählte wird stärker gezeichnet. Die
Orientierung und Start-/Endanteile des Schnitts stammen erst aus der Berechnung.
Außerhalb des Blocks liegende Nennkonturen erhalten einen Hinweis; diese
Anzeige ersetzt die serverseitige Prüfung nicht. Pointer-Ereignisse in XY/UV
verschieben die gekoppelten Profile. Die Canvas-Abbildung bleibt während des
Ziehens konstant, damit eine außerhalb liegende Kontur keine Sprünge durch
automatische Neuskalierung auslöst. Pointer Capture beendet die Geste auch
außerhalb der Ansicht; Pfeiltasten bieten 1-mm-, mit Umschalt 10-mm-Schritte.

Manuelle Ein-/Ausfahrtspunkte werden in derselben Canvas-Ansicht ausgewählt.
`cam.js` verwaltet Auswahlphase, XY-/UV-/Parallelauswahl und Fadenkreuz.
Standardmäßig bleibt `auto_access` aktiv. `showResult()` übernimmt die automatisch
berechneten ersten/letzten `sections` in die verborgenen Zugangsfelder; diese
werden während der Automatik nicht an den Planner gesendet. Bei Profil- oder
Parameteränderungen werden alte Vorschläge sofort entfernt und nach erfolgreicher
Neuberechnung ersetzt. Solange ein automatischer Vorschlag noch aussteht, ist
die Bearbeitung gesperrt. Bei abgewiesener Automatik bleibt freie Punktwahl möglich.
Die Versetzen-Schaltflächen und ein Griffklick öffnen zunächst nur die Auswahl.
Erst eine übernommene Punktänderung aktiviert `access` und deaktiviert `auto_access`.
Unveränderte Zugänge werden dabei aus dem aktuellen Vorschlag übernommen;
manuelle Zugänge bleiben bis zum Zurücksetzen fest im Planungsraum verankert.
„Automatik wiederherstellen“ verwirft die Anpassungen und plant neu.
Sichtbare Koordinatenfelder gibt es nicht mehr; acht verborgene
Formularfelder halten die numerischen `entry_x/y/u/v`- und `exit_x/y/u/v`-Werte
für die unveränderte Planungs-API. Unvollständige Auswahl verhindert sowohl die
Live-Anfrage als auch manuelles Berechnen; einzelne bereits gesetzte Punkte
werden trotzdem als Entwurf angezeigt.

`workspace.js` stellt die Vorwärts- und Rückprojektion für beide Ansichtsarten
bereit. Im räumlichen Modell wird auf die explizit gewählte Blockstirnebene
`z0` oder `z1` zurückprojiziert; die Projektion `[x + 0,65z, -y + 0,25z]`
wird bei festem z invertiert. Die aktive Raum-/Blockebene ist hervorgehoben.
Gemeinsame Klickauswahl verwendet dieselbe Position auf beiden Seiten, standardmäßig
die XY-Ebene; ein Griffklick wählt dessen Ebene, im UV-Seitenschnitt die UV-Ebene.
Gemeinsames Ziehen verschiebt beide vorhandenen Endpunkte um dieselbe Differenz
und erhält damit eine eventuelle Drahtneigung. Bei einer einzelnen Seite folgt
der Seitenschnitt der Auswahl und umgekehrt. Nah an Raum- oder Blockkanten
(vier interne Canvaspixel) rasten Klickpunkte auf die exakte Kante ein.
Außerhalb des Maschinenraums oder auf der aufliegenden Blockunterkante wird
kein Punkt übernommen. Innenpunkte sind für manuelle Einfädelentwürfe weiterhin
zulässig; die Serverprüfung entscheidet über Export und Wiedergabe.

Kreis-/Rautengriffe mit Verbindung zum tatsächlichen Zugangspunkt sind auch bei
zusammenliegender Ein-/Ausfahrt getrennt greifbar. `canvas.accessHandles` enthält
Phase, Seite, Weltpunkt und Bildschirmposition für den Treffertest; Griffe und
Trefferradius berücksichtigen die CSS-Größe des Canvas. Punktgriffe haben Vorrang
vor Profilziehen. Pointer Capture hält die Geste außerhalb des Canvas. Die
Bewegungsdifferenz wird vom tatsächlichen Anfangspunkt aus berechnet, sodass
der versetzte Griff keinen Positionssprung erzeugt. Erst ab drei CSS-Pixeln
Bewegung wird eine Änderung übernommen. Escape, Pointerabbruch und Captureverlust
stellen Punkte und Modus vom Beginn der Geste wieder her. Ein Griffklick ohne
Bewegung öffnet die Auswahl zum anschließenden Umsetzen und verändert keine Daten.

Während der Auswahl haben Punktklicks und Pfeiltasten Vorrang vor Profilziehen
und Profilverschiebung. Die Tastatur beginnt am vorhandenen Zugangspunkt.
Enter/Leertaste setzt das Fadenkreuz, Escape oder „Abbrechen“ übernimmt keinen
Vorschaupunkt. Übernommene Punkte invalidieren alte Ergebnisse über denselben
Revisionsschutz wie andere Auftragsänderungen. Der Demoauftrag löscht die
verborgenen Punkte ausdrücklich, da der Wert eines Hidden-Inputs auch dessen
Resetwert verändert. Die Modellansicht speichert keine Punkte im Browserspeicher.

Nach 250 ms Eingabepause ruft `cam.js` automatisch dieselbe Planungs-API wie der
Berechnungsknopf auf. Blocküberschreitungen werden sofort rot dargestellt;
während der Serverprüfung bleibt die Platzierung ungeprüft. Erfolg zeigt grünes
Feedback und die vollständige Bahn, Fehler zeigen den Serverhinweis. Fehlende
Pflichtangaben zählen nicht als erfolgreiche Prüfung. Änderungen brechen laufende
Live-Anfragen ab; zusätzlich verhindert der Revisionszähler die Übernahme alter
Antworten, auch wenn ein Request nicht mehr abgebrochen werden kann.

Dateiauswahl neben der Ansicht und Drag-and-drop auf `#workspace-dropzone`
einschließlich Canvas nutzen dieselbe Importfunktion und Import-API. Datei-Dragover
markiert den Bereich und erlaubt Kopieren; Verlassen oder Drop entfernt die
Markierung. Drops mit mehr oder weniger als einer Datei werden abgewiesen.
Dokumentweite Dateidrops werden abgefangen, damit der Browser keine lokale Datei
anstelle der Anwendung öffnet. Gültige Blockhöhe und Skalierung erlauben die
Zentrierung der gesamten Dateiausdehnung in X/U und Y/V. Der Zentrierknopf ist ein
SVG-Symbol mit `aria-label` und Tooltip. Eine separate UV-Datei erfordert das
Abwählen der XY-Profilübernahme. Die Layoutkennungen der Profilkarten bleiben
erhalten; gespeicherte Anordnungen benötigen keine Migration.

Nach Berechnung zeichnet `workspace.js` die tatsächlichen `sections` an den
Blockstirnflächen, die Achsbahnen aus `path` dünn an den Drahtführungen und
optional `nominal` gestrichelt. Aktivierte Zugänge sind der erste und letzte
Abschnitt von `sections`; Farbe und Pfeile zeigen Ein-/Ausfahrt. Regler und
Animation bewegen den Draht ausschließlich aus `program`, einschließlich G0.
`programPosition()` rechnet die rückgelesene Maschinenposition zurück in den
Planungsraum und projiziert den Draht auf beide Blockstirnflächen. Der aktuelle
Draht ist bei angeforderter Heizleistung orange, bei ausgeschalteter Leistung
blau; M3 mit S0 wird als Leistung 0 angezeigt. Die Zustandszeile nennt Phase,
G-Code-Zeile, G0/G1, F und M3/M5. Die Farbe ist keine Temperaturmessung.
Bei Änderungen verschwindet die geprüfte Bahn sofort, während Block und
Konturentwurf erhalten bleiben. Ansichtswechsel und Reglerbewegungen verwerfen
das Ergebnis nicht. Nach gültigen Änderungen entsteht der neue Weg automatisch.

Die Maschinenparameter enthalten ein statisches SVG-Maschinenmodell in räumlicher
Projektion. Zwei Führungssäulen mit Schlitten und parallelen Grundschienen,
Metallverläufe, Schatten und ein Bodenraster veranschaulichen den Maschinenaufbau.
Ein transparenter gelber Quader markiert den Arbeitsraum, eine orange Linie den
Schneiddraht. Breite X/U liegt entlang der Grundschienen, Höhe Y/V entlang der
Säulen und der Achsebenenabstand zwischen den Maschinenseiten XY und UV.
Reguläre HTML-Zahlenfelder für `width`, `height` und `span`
liegen auf den zugehörigen Maßlinien; Feldnamen, Pflichtangaben und Grenzwerte
bleiben Teil des Auftragsformulars. CSS hebt bei Fokus die jeweilige Maßlinie hervor.
Das illustrative Modell benötigt weder Profile noch eine Berechnung und ist ausdrücklich nicht
maßstabsgetreu: Eingegebene Werte verändern ihre Proportionen nicht. Auf kleinen
Bildschirmen ist nur der Skizzenbereich horizontal scrollbar. Es entstehen keine
zusätzlichen Bibliotheksabhängigkeiten.

Generisches Profil: G21 (mm), G90 (absolut), G94; synchronisierte G1-Sätze mit
X/Y/U/V und konstantem F, M3/S für Leistung und M5/M2 am Ende. F ist als mm/min
entlang des vierdimensionalen Achsvektors definiert. Die Firmware muss diese
Interpretation unterstützen. `S = Leistung / 100 × s_max` nimmt eine lineare
Zuordnung zum Stromregler an; eine Stromregelung wird hier nicht implementiert.
Es gibt bewusst keinen erfundenen S-Maximalwert. Die Oberfläche benötigt ihn und
die Bestätigung des Steuerungsprofils einschließlich G0/G1 für den Export.
Jeder Export beginnt bei Maschinenkoordinaten X0/Y0/U0/V0 am zuvor per Schalter
gesetzten Nullpunkt. Nach G21/G90/G94 und M5 folgen G0-Sätze ohne F zum
Einschaltpunkt mindestens 10 mm außerhalb des Rohteils. Dort M3/S, anschließend
ein zusätzlicher G1-Satz mit F zur Eintrittskante, dann die Materialbahn bis
zur Ausfahrt und M5/M2. Eine zusätzliche Aufheizpause wird nicht erfunden;
die Vorlaufzeit ergibt sich aus der Strecke und dem ausgegebenen F.
G0 verwendet den Eilgang der Steuerung; der eingestellte Schneidvorschub begrenzt
ihn nicht. Alle absoluten Positionen werden vor Ausgabe um `machine_zero` versetzt.
Es gibt kein G92 oder anderes Setzen eines Nullpunkts am Rohteil. Ohne freie
Kaltanfahrt oder freien Austritt wird kein G-Code erzeugt. Eine Referenzfahrt
ist nicht implementiert.

Nach dem Schreiben liest `nc_program.read_program()` den tatsächlichen Text
zurück. Unterstützt ist ausschließlich der eigene Dialekt G21/G90/G94,
G0/G1 mit vollständigen XYUV-Achsen, F bei G1 und M3/S, M5, M2. Unbekannte
Befehle, nicht endliche Zahlen, doppelte Parameter, G0 bei M3, G1 ohne M3 oder
ein Programmende ohne M5 werden abgewiesen. `verify_program()` vergleicht
Bewegungsanzahl, G0/G1, alle Zielpositionen, F und S mit der freigegebenen
Planung (5,01e-6 Rundungstoleranz) und prüft den lückenlosen Übergang von G0
zum Heizvorlauf sowie dessen G1-Ziel am ursprünglichen Zugangspunkt. Die
eigentliche Materialeinfahrt bleibt eine eigene Phase. Die Rückprüfung erfolgt vor Export und API-Antwort.
Ein fehlerhafter Postprozessor liefert einen Eingabefehler statt eines Downloads.
Das ist eine Prüfung des eigenen Dialekts, kein allgemeiner Firmwareinterpreter.

Canvas zeigt beide Achsbahnen und die Drahtverbindungen in fester räumlicher
Projektion oder als XY-/UV-Ansicht. `advanceProgramCursor()` integriert G1 ideal
mit `Zeit = 60 × XYUV-Weglänge / ausgegebenem F` in Sekunden und interpoliert
auch innerhalb eines einzigen langen Ein-/Ausfahrtsatzes. Wiedergabe 1×, 10×
(Standard) oder 50× verändert nur die Anzeige. Für G0 ist mangels realem Eilgang
eine ausdrücklich schematische Sekunde je nicht leerem Satz vorgesehen.
Nullbewegungen benötigen keine Anzeigezeit. Pause, Scrubbing und verborgene
Browserseiten unterbrechen die Wiedergabe ohne konkurrierende Animationsschleifen.
Beschleunigung, Aufheizung und Thermik bleiben unmodelliert. Die Nennbahn lässt
sich zusätzlich anzeigen. Änderungen verwerfen Vorschau und Export; veraltete
asynchrone Antworten dürfen keine aktuellen Ergebnisse überschreiben.

## Bestehende Entscheidungen

- Flask liefert das lokale Grundgerüst und die serverseitigen Templates.
- Beim direkten Start mit `python app.py` bindet der Entwicklungsserver an
  `127.0.0.1:5001`; der Debug-Modus ist ausgeschaltet. Der lokale, mehrthreadige
  Werkzeug-Server bindet den Port vor der optionalen Browseröffnung
  (`--open-browser`). `start.cmd` verwendet diese Option. Port und Host sind
  zentral in `app.py` festgelegt; bei belegtem Port wird der Start abgebrochen.
- Die Versionsnummer wird zentral gepflegt, damit Anzeige und Quellcode zusammenpassen.
- Maschinenmaße und Schnittparameter sind nutzerdefiniert. Demoangaben sind Beispiele.
- Bibliotheksgrundlagen: [ezdxf Path](https://ezdxf.readthedocs.io/en/stable/path.html),
  [svgelements](https://github.com/meerk40t/svgelements),
  [Shapely buffer](https://shapely.readthedocs.io/en/stable/reference/shapely.buffer.html)
  und [offset_curve](https://shapely.readthedocs.io/en/stable/reference/shapely.offset_curve.html).

## Offene Architekturfragen

Mit der Hardwaregruppe sind das tatsächliche Koordinatensystem, G-Code-Dialekt,
Vorschubinterpretation, Stromregler-Anbindung und Kommunikationsschnittstelle
abzustimmen. Der vorhandene Export ist ein konfigurierbarer generischer Entwurf.

Den geplanten Ausbau beschreibt die [Roadmap](ROADMAP.md).
