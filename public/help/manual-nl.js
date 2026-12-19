// WebVNA-gebruikershandleiding — Nederlands.
window.WEBVNA_HELP = window.WEBVNA_HELP || {};
window.WEBVNA_HELP["nl"] = {
  "title": "WebVNA-gebruikershandleiding",
  "subtitle": "LiteVNA-, nanoVNA- en LibreVNA-vectornetwerkanalyser in je browser",
  "intro": "WebVNA verbindt via USB met een LiteVNA, nanoVNA-H/H4 of LibreVNA vanuit Chrome of Edge. Deze gids behandelt verbinden, sweepen, traces, markers, kalibratie, bestanden en firmware.",
  "back": "Terug naar WebVNA",
  "langLabel": "Taal",
  "sections": [
    {
      "h": "Aan de slag",
      "items": [
        "Open de site via HTTPS in Chrome of Edge (desktop) of Chrome op Android. Web Serial en WebUSB vereisen een beveiligde context; localhost werkt ook.",
        "Sluit NanoVNA-App, NanoVNA-Saver en elk ander programma dat het apparaat gebruikt — slechts één programma kan de poort bezetten.",
        "Klik op `Verbinden` en kies het apparaat in het browserdialoogvenster. LiteVNA en nanoVNA gebruiken Web Serial (of WebUSB); de LibreVNA gebruikt WebUSB.",
        "Geen hardware? Kies `Simulator` in de werkbalk: `LiteVNA` voor een demo met één poort of `LibreVNA` voor een demo met twee poorten (12-term)."
      ]
    },
    {
      "h": "Sweepen",
      "items": [
        "Stel `Start`, `Einde`, `Punten` en de `Sweepmodus` (`Lineair`, `Logaritmisch` of `CW (nulspan)`) in op het tabblad `Stimulus`.",
        "`Starten` / `Einde` (toets R) start doorlopend sweepen; `Sweep` (spatie) doet één sweep.",
        "`Sweepmiddeling` en `IF-middeling` herhalen de meting; de `IF-bandbreedte` ruilt ruis voor sweeptijd (lager = minder ruis, langzamer).",
        "Frequentiebereik: LiteVNA tot 9 GHz (6,3 GHz nominaal; daarboven harmonischen), nanoVNA tot 2 GHz (1,5 GHz nominaal).",
        "`Gesegmenteerde sweep` (Sweep): schakel in en definieer maximaal 9 segmenten, elk met eigen start/stop en punten. Gaten tussen segmenten zijn toegestaan; de grafiek comprimeert ze.",
        "Een normale sweep boven de limiet per pass van het apparaat wordt in passes gesplitst en automatisch aan elkaar gezet; een nanoVNA mag tot 2001 punten vragen. De oranje hint toont de limiet per pass.",
        "“Na verbinden continu uitvoeren” (tab Apparaat) start de continue sweep zodra een apparaat verbindt; de instelling wordt per apparaatfamilie bewaard (LibreVNA standaard aan)."
      ]
    },
    {
      "h": "Weergave en grafieken",
      "items": [
        "Het tabblad `Weergave` toont acht `Traces`. Elke trace heeft een kanaal (S11, S21 en S12/S22 op LibreVNA), een formaat (LogMag, fase, SWR, Smith, polar, TDR, …), een grafiek en een kleur.",
        "Grafiekindelingen: één, links-rechts, boven-onder, vier indelingen met drie grafieken en een 2×2-raster. Een vak toont rechthoekig, Smith/polar of beide, afhankelijk van de traces.",
        "Grafiekknoppen: PNG opslaan, `Grafiekvlak vullen`, volledig scherm. Slepen verplaatst de actieve marker, Shift+slepen zoomt, dubbelklikken past de schaal aan.",
        "Onder de grafieken kunnen de markertabel en analyseresultaten worden uitgeklapt met de ▣-knop; het vak vult dan het hele leesgebied.",
        "Als een gesegmenteerde sweep gaten heeft, is TDR uitgeschakeld tot de gaten gesloten zijn; de grafiek comprimeert de gaten en breekt de traces erover."
      ]
    },
    {
      "h": "Markers",
      "items": [
        "Sleep op een grafiek om de actieve marker te verplaatsen; op het tabblad `Markers` typ je de frequentie, kies je de trace en schakel je tracking in.",
        "Tracking zoekt `Min`, `Max`, linker- of rechterpiek. Een Δ-marker toont het verschil ten opzichte van de actieve (of referentie-)marker.",
        "De markertabel toont elke actieve marker voor elke zichtbare trace; de rijtoon en de waarde kleur volgen de tracekleur."
      ]
    },
    {
      "h": "Kalibratie",
      "items": [
        "Apparaatkalibratie: vink `Eigen kalibratie van het apparaat gebruiken` aan om de door het instrument gekalibreerde gegevens te tonen.",
        "App-kalibratie: meet OPEN, SHORT en LOAD op de poort, optioneel ISOLATION en THRU, en druk op `Klaar (toepassen)`. Tijdens de app-kalibratie levert het apparaat ruwe (niet-gekalibreerde) gegevens.",
        "Kalibraties worden per apparaatfamilie (LiteVNA, nanoVNA, LibreVNA) bewaard; ze kunnen in slots worden opgeslagen, als JSON worden geëxporteerd/geïmporteerd en worden bij de volgende verbinding hersteld.",
        "Kalibratieset: bewerk de OPEN/SHORT/LOAD/THRU-coëfficiënten, importeer een LibreVNA-`.calkit` of exporteer de huidige set.",
        "`Poortverlenging / elektrische vertraging`: voer de vertraging in of meet deze met OPEN/SHORT.",
        "LibreVNA: SOL op beide poorten plus THRU lost het volledige 12-term-model op en corrigeert S11, S21, S12 en S22. `Elektronische kalibratie` (LibreCAL) gebruikt automatisch hetzelfde model.",
        "De kalibratiebadge in de werkbalk toont of een kalibratie actief, geïnterpoleerd of buiten bereik is.",
        "Bij gaten tussen segmenten wordt het opnemen van kalibratie (standaarden, poortverlenging en e-cal) geweigerd; apparaatkalibratie kan in de gesegmenteerde modus niet worden gebruikt."
      ]
    },
    {
      "h": "Bestanden en gegevens",
      "items": [
        "Sla `.s1p`, `.s2p` of `.csv` op via het tabblad `Bestanden`. Het `.s2p`-bestand bevat S12/S22 als ze zijn gemeten; de commentaarregel vermeldt of de gegevens gekalibreerd zijn.",
        "Open `.s1p`/`.s2p` als referentietraces. Dezelfde bestanden kunnen als gesimuleerde DUT worden gebruikt wanneer de simulator verbonden is.",
        "Exporteer/importeer alle instellingen en kalibratieslots als JSON en sla elke sweep automatisch op in een map (Chrome/Edge).",
        "Exporteer de huidige set als LibreVNA-`.calkit`."
      ]
    },
    {
      "h": "Apparaatgereedschap",
      "items": [
        "Het tabblad `Apparaat` toont model, firmware, serienummer, batterij, temperatuur (LibreVNA), `IF-bandbreedte` en `Vermogen`.",
        "LiteVNA-/nanoVNA-firmware: ga naar DFU-modus en gebruik de firmware-updater (STM32 DFU via WebUSB). LibreVNA-firmware: kies een `.vnafw`-bestand.",
        "Verbreek de verbinding nooit tijdens het schrijven. Bij een protocolafwijking van de LibreVNA opent de updater — werk eerst de firmware bij.",
        "De communicatiemonitor toont het ruwe USB-verkeer.",
        "Het resultaat van de firmware-update blijft in het venster (succes, `Flash failed`, of sluiten en opnieuw verbinden na loskoppelen); sluit na het flashen het venster en verbind het apparaat opnieuw."
      ]
    },
    {
      "h": "Problemen oplossen",
      "items": [
        "`Verbinden` toont geen apparaat: gebruik Chrome of Edge via HTTPS, sluit andere VNA-software, controleer de kabel en het stuurprogramma (WinUSB voor LibreVNA).",
        "Web Serial niet beschikbaar: de pagina heeft geen beveiligde context, of de browser is Firefox/Safari.",
        "De app-kalibratie lijkt geen effect te hebben: `Eigen kalibratie van het apparaat gebruiken` staat mogelijk aan, `Kalibratie toepassen` mogelijk uit, of de sweep ligt buiten het gekalibreerde bereik.",
        "Waarschuwingen geïnterpoleerd / buiten bereik: gebruik `Kal.-bereik → sweep` om de sweep op het kalibratiebereik te zetten.",
        "De site installeert als PWA (`Bestanden` → `App installeren`) en werkt offline."
      ]
    }
  ],
  "footer": "WebVNA — LiteVNA / nanoVNA / LibreVNA in je browser"
};
