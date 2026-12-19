// WebVNA Benutzerhandbuch — Deutsch.
window.WEBVNA_HELP = window.WEBVNA_HELP || {};
window.WEBVNA_HELP["de"] = {
  "title": "WebVNA Benutzerhandbuch",
  "subtitle": "LiteVNA-, nanoVNA- und LibreVNA-Vektor-Netzwerkanalysator im Browser",
  "intro": "WebVNA verbindet sich in Chrome oder Edge über USB mit einem LiteVNA, nanoVNA-H/H4 oder LibreVNA. Diese Anleitung beschreibt Verbinden, Sweepen, Kurven, Marker, Kalibrierung, Dateien und Firmware.",
  "back": "Zurück zu WebVNA",
  "langLabel": "Sprache",
  "sections": [
    {
      "h": "Erste Schritte",
      "items": [
        "Öffnen Sie die Seite über HTTPS in Chrome oder Edge (Desktop) bzw. Chrome auf Android. Web Serial und WebUSB benötigen einen sicheren Kontext; localhost funktioniert ebenfalls.",
        "Schließen Sie NanoVNA-App, NanoVNA-Saver und alle weiteren Programme, die das Gerät nutzen — nur ein Programm kann den Anschluss belegen.",
        "Drücken Sie `Verbinden` und wählen Sie das Gerät im Browserdialog. LiteVNA und nanoVNA nutzen Web Serial (oder WebUSB), der LibreVNA nutzt WebUSB.",
        "Keine Hardware? Wählen Sie in der Werkzeugleiste `Simulator`: `LiteVNA` als Ein-Tor-Demo oder `LibreVNA` als Zwei-Tor-Demo (12-Term)."
      ]
    },
    {
      "h": "Sweepen",
      "items": [
        "Setzen Sie `Start`, `Ende`, `Punkte` und den `Sweep-Modus` (`Linear`, `Logarithmisch` oder `CW (Nullspanne)`) im Reiter `Stimulus`.",
        "`Starten` / `Ende` (Taste R) startet den kontinuierlichen Sweep; `Sweep` (Leertaste) führt einen einzelnen Sweep aus.",
        "`Sweep-Mittelung` und `ZF-Mittelung` wiederholen die Messung; die `ZF-Bandbreite` tauscht Rauschen gegen Messzeit (niedriger = weniger Rauschen, langsamer).",
        "Frequenzbereich: LiteVNA bis 9 GHz (6,3 GHz Nennbereich, darüber Oberwellen), nanoVNA bis 2 GHz (1,5 GHz Nennbereich).",
        "`Segmentierter Sweep` (Sweep): Einschalten und bis zu 9 Bänder mit eigenem Start/Stopp und Punkten definieren. Lücken zwischen den Bändern sind erlaubt; der Chart komprimiert sie.",
        "Ein normaler Sweep über der Einpassgrenze des Geräts wird in Durchgänge zerlegt und automatisch zusammengesetzt; ein nanoVNA darf bis 2001 Punkte anfragen. Der orange Hinweis nennt die Grenze pro Durchgang.",
        "„Nach dem Verbinden kontinuierlich ausführen“ (Reiter Gerät) startet den kontinuierlichen Sweep, sobald ein Gerät verbindet; die Einstellung wird pro Gerätefamilie gespeichert (LibreVNA standardmäßig an)."
      ]
    },
    {
      "h": "Anzeige und Diagramme",
      "items": [
        "Der Reiter `Anzeige` enthält acht `Kurven`. Jede Kurve hat einen Kanal (S11, S21, beim LibreVNA auch S12/S22), ein Format (LogMag, Phase, SWR, Smith, Polar, TDR, …), ein Diagramm und eine Farbe.",
        "Diagramm-Layouts: eins, links-rechts, oben-unten, vier Dreier-Layouts und ein 2×2-Raster. Ein Feld zeigt je nach Kurven Rechteck, Smith/Polar oder beides.",
        "Diagramm-Knöpfe: PNG speichern, `Diagrammfläche füllen`, Vollbild. Ziehen verschiebt den aktiven Marker, Shift-Ziehen zoomt, Doppelklick passt die Skala an.",
        "Unter den Diagrammen lassen sich Markertabelle und Analyseergebnisse über die ▣-Schaltfläche ausklappen; das Feld füllt dann den Auslesebereich.",
        "Hat ein segmentierter Sweep Lücken, ist TDR deaktiviert, bis die Lücken geschlossen sind; der Chart komprimiert die Lücken und trennt Kurven an ihnen."
      ]
    },
    {
      "h": "Marker",
      "items": [
        "Ziehen Sie im Diagramm, um den aktiven Marker zu verschieben; im Reiter `Marker` tippen Sie die Frequenz, wählen die Kurve und schalten die Trackingsuche ein.",
        "Die Suche findet `Min`, `Max`, linke oder rechte Spitzen. Ein Δ-Marker zeigt Werte relativ zum aktiven (oder Referenz-) Marker.",
        "Die Markertabelle listet jeden aktiven Marker für jede sichtbare Kurve; Zeilentönung und Wertfarbe folgen der Kurvenfarbe."
      ]
    },
    {
      "h": "Kalibrierung",
      "items": [
        "Gerätekalibrierung: `Geräteeigene Kalibrierung verwenden` anhaken, um die vom Gerät selbst kalibrierten Daten anzuzeigen.",
        "App-Kalibrierung: OPEN, SHORT und LOAD am Port messen, optional ISOLATION und THRU, dann `Fertig (anwenden)` drücken. Während der App-Kalibrierung liefert das Gerät Rohdaten (unkalibriert).",
        "Kalibriersätze werden je Gerätefamilie (LiteVNA, nanoVNA, LibreVNA) getrennt gehalten; sie lassen sich in Plätzen speichern, als JSON exportieren/importieren und werden bei der nächsten Verbindung wiederhergestellt.",
        "Kalibrierkit: OPEN/SHORT/LOAD/THRU-Koeffizienten bearbeiten, ein LibreVNA-`.calkit` importieren oder das aktuelle Kit exportieren.",
        "`Port-Verlängerung / elektrische Verzögerung`: Verzögerung eintragen oder mit OPEN/SHORT messen.",
        "LibreVNA: SOL an beiden Toren plus THRU löst das vollständige 12-Term-Modell und korrigiert S11, S21, S12 und S22. Die `Elektronische Kalibrierung` (LibreCAL) nutzt dasselbe Modell automatisch.",
        "Das Kalibrierungs-Abzeichen in der Werkzeugleiste zeigt, ob eine Kalibrierung aktiv, interpoliert oder außerhalb ihres Bereichs ist.",
        "Bei Lücken zwischen segmentierten Bändern wird die Kalibrierungsaufnahme (Standards, Port-Verlängerung und E-Kal) abgelehnt; die Gerätekalibrierung kann im segmentierten Modus nicht verwendet werden."
      ]
    },
    {
      "h": "Dateien und Daten",
      "items": [
        "Speichern Sie `.s1p`, `.s2p` oder `.csv` im Reiter `Dateien`. Die `.s2p`-Datei enthält S12/S22, wenn sie gemessen wurden; die Kommentarzeile vermerkt, ob die Daten kalibriert sind.",
        "`.s1p`/`.s2p` als Referenzkurven öffnen. Dieselben Dateien können bei verbundenem Simulator als simuliertes DUT verwendet werden.",
        "Alle Einstellungen und Kalibrierplätze als JSON exportieren/importieren und jeden Sweep automatisch in einen Ordner speichern (Chrome/Edge).",
        "Das aktuelle Kit als LibreVNA-`.calkit` exportieren."
      ]
    },
    {
      "h": "Gerätewerkzeuge",
      "items": [
        "Der Reiter `Gerät` zeigt Modell, Firmware, Seriennummer, Batterie, Temperatur (LibreVNA), `ZF-Bandbreite` und `Leistung`.",
        "LiteVNA-/nanoVNA-Firmware: DFU-Modus und Firmware-Aktualisierung (STM32 DFU über WebUSB). LibreVNA-Firmware: `.vnafw`-Datei auswählen.",
        "Gerät während des Schreibvorgangs nicht trennen. Bei einer Protokollabweichung des LibreVNA öffnet sich die Firmware-Aktualisierung — bitte zuerst die Firmware aktualisieren.",
        "Der Kommunikationsmonitor zeigt den rohen USB-Verkehr.",
        "Ergebnisse der Firmware-Aktualisierung bleiben im Dialog (Erfolg, `Flash failed` oder Schließen-und-erneut-verbinden nach dem Abstecken); nach dem Flashen schließen und das Gerät neu verbinden."
      ]
    },
    {
      "h": "Fehlerbehebung",
      "items": [
        "`Verbinden` zeigt kein Gerät: Chrome oder Edge über HTTPS, andere VNA-Software schließen, Kabel und Treiber prüfen (WinUSB für LibreVNA).",
        "Web Serial nicht verfügbar: Die Seite ist kein sicherer Kontext oder der Browser ist Firefox/Safari.",
        "Die App-Kalibrierung scheint wirkungslos: `Geräteeigene Kalibrierung verwenden` ist aktiv, `Kalibrierung anwenden` ist aus, oder der Sweep liegt außerhalb des Kalibrierbereichs.",
        "Warnungen Interpoliert/außerhalb des Bereichs: Mit `Kal.-Bereich → Sweep` den Sweep auf den Kalibrierbereich setzen.",
        "Die Seite lässt sich als PWA installieren (`Dateien` → `App installieren`) und funktioniert offline weiter."
      ]
    }
  ],
  "footer": "WebVNA — LiteVNA / nanoVNA / LibreVNA im Browser"
};
