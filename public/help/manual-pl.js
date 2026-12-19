// Instrukcja obsługi WebVNA — Polski.
window.WEBVNA_HELP = window.WEBVNA_HELP || {};
window.WEBVNA_HELP["pl"] = {
  "title": "Instrukcja obsługi WebVNA",
  "subtitle": "Analizator sieci wektorowej LiteVNA, nanoVNA i LibreVNA w Twojej przeglądarce",
  "intro": "WebVNA łączy się przez USB z LiteVNA, nanoVNA-H/H4 lub LibreVNA z Chrome lub Edge. Ten przewodnik opisuje połączenie, przemiatanie, charakterystyki, markery, kalibrację, pliki i firmware.",
  "back": "Powrót do WebVNA",
  "langLabel": "Język",
  "sections": [
    {
      "h": "Pierwsze kroki",
      "items": [
        "Otwórz stronę przez HTTPS w Chrome lub Edge (komputer) albo Chrome na Androidzie. Web Serial i WebUSB wymagają bezpiecznego kontekstu; localhost też działa.",
        "Zamknij NanoVNA-App, NanoVNA-Saver i inne programy używające urządzenia — tylko jeden program może zająć port.",
        "Naciśnij `Połącz` i wybierz urządzenie w oknie przeglądarki. LiteVNA i nanoVNA używają Web Serial (lub WebUSB), LibreVNA używa WebUSB.",
        "Brak sprzętu? Wybierz `Symulator` na pasku narzędzi: `LiteVNA` to demonstracja jednego portu, `LibreVNA` — dwóch portów (12-członowa)."
      ]
    },
    {
      "h": "Przemiatanie",
      "items": [
        "Ustaw `Start`, `Koniec`, `Punkty` i `Tryb przemiatania` (`Liniowy`, `Logarytmiczny` lub `CW (zerowa rozpiętość)`) na karcie `Wymuszenie`.",
        "`Start` / `Koniec` (klawisz R) uruchamia ciągłe przemiatanie; `Przemiatanie` (spacja) wykonuje jedno.",
        "`Uśrednianie przemiotań` i `Uśrednianie IF` powtarzają pomiar; `Pasmo IF` to kompromis między szumem a czasem przemiatania (niżej = mniej szumu, wolniej).",
        "Zakres częstotliwości: LiteVNA do 9 GHz (znamionowo 6,3 GHz; powyżej harmoniczne), nanoVNA do 2 GHz (znamionowo 1,5 GHz).",
        "`Skan segmentowy` (Skan): włącz go i zdefiniuj do 9 segmentów, każdy z własnym początkiem/końcem i liczbą punktów. Przerwy między segmentami są dozwolone; wykres je kompresuje.",
        "Zwykły skan ponad limitem urządzenia na przebieg jest dzielony na przebiegi i automatycznie łączony; nanoVNA może zażądać do 2001 punktów. Pomarańczowa podpowiedź pokazuje limit na przebieg.",
        "«Uruchamiaj ciągle po połączeniu» (zakładka Urządzenie) uruchamia ciągły skan po połączeniu urządzenia; ustawienie jest zapisywane dla rodziny (LibreVNA domyślnie włączone)."
      ]
    },
    {
      "h": "Wyświetlanie i wykresy",
      "items": [
        "Karta `Wyświetlanie` zawiera osiem `Charakterystyk`. Każda ma kanał (S11, S21, w LibreVNA też S12/S22), format (LogMag, faza, SWR, Smith, biegunowy, TDR, …), wykres i kolor.",
        "Układy wykresów: jeden, lewo-prawo, góra-dół, cztery układy trzech wykresów i siatka 2×2. Pole pokazuje prostokątny, Smith/biegunowy lub oba, zależnie od charakterystyk.",
        "Przyciski wykresu: zapisz PNG, `Wypełnij obszar wykresów`, pełny ekran. Przeciąganie przesuwa aktywny marker, Shift+przeciąganie zoomuje, podwójne kliknięcie ustawia skalę.",
        "Pod wykresami tabelę markerów i wyniki analizy można rozwinąć przyciskiem ▣; pole zajmuje wtedy cały obszar odczytu.",
        "Gdy skan segmentowy ma przerwy, TDR jest wyłączony do ich zamknięcia; wykres kompresuje przerwy i przerywa na nich charakterystyki."
      ]
    },
    {
      "h": "Markery",
      "items": [
        "Przeciągaj na wykresie, aby przesunąć aktywny marker; na karcie `Markery` wpisz częstotliwość, wybierz charakterystykę i włącz śledzenie.",
        "Śledzenie wyszukuje `Min`, `Max`, lewy lub prawy szczyt. Marker Δ pokazuje różnicę względem aktywnego (lub referencyjnego) markera.",
        "Tabela markerów wymienia każdy włączony marker dla każdej widocznej charakterystyki; odcień wiersza i kolor wartości idą za kolorem charakterystyki."
      ]
    },
    {
      "h": "Kalibracja",
      "items": [
        "Kalibracja urządzenia: zaznacz `Użyj kalibracji urządzenia`, aby wyświetlać dane skalibrowane przez przyrząd.",
        "Kalibracja aplikacji: zmierz OPEN, SHORT i LOAD na porcie, opcjonalnie ISOLATION i THRU, a potem naciśnij `Gotowe (zastosuj)`. Podczas kalibracji aplikacji urządzenie wysyła surowe (nieskalibrowane) dane.",
        "Kalibracje są przechowywane osobno dla każdej rodziny urządzeń (LiteVNA, nanoVNA, LibreVNA); można je zapisać w slotach, wyeksportować/zaimportować jako JSON i przywracane są przy następnym połączeniu.",
        "Zestaw kalibracyjny: edytuj współczynniki OPEN/SHORT/LOAD/THRU, zaimportuj `.calkit` z LibreVNA lub wyeksportuj bieżący zestaw.",
        "`Przedłużenie portu / opóźnienie elektryczne`: wpisz opóźnienie lub zmierz je za pomocą OPEN/SHORT.",
        "LibreVNA: SOL na obu portach plus THRU rozwiązuje pełny model 12-członowy i koryguje S11, S21, S12 i S22. `Kalibracja elektroniczna` (LibreCAL) automatycznie używa tego samego modelu.",
        "Plakietka kalibracji na pasku narzędzi pokazuje, czy kalibracja jest aktywna, interpolowana lub poza zakresem.",
        "Przy przerwach między segmentami przechwytywanie kalibracji (wzorce, przedłużenie portu i e-cal) jest odrzucane; kalibracji urządzenia nie można używać w trybie segmentowym."
      ]
    },
    {
      "h": "Pliki i dane",
      "items": [
        "Zapisz `.s1p`, `.s2p` lub `.csv` na karcie `Pliki`. Plik `.s2p` zawiera S12/S22, jeśli były zmierzone; wiersz komentarza informuje, czy dane są skalibrowane.",
        "Otwieraj `.s1p`/`.s2p` jako charakterystyki referencyjne. Te same pliki mogą służyć jako symulowany DUT przy podłączonym symulatorze.",
        "Eksportuj/importuj wszystkie ustawienia i sloty kalibracji jako JSON oraz automatycznie zapisuj każde przemiatanie do folderu (Chrome/Edge).",
        "Wyeksportuj bieżący zestaw jako `.calkit` LibreVNA."
      ]
    },
    {
      "h": "Narzędzia urządzenia",
      "items": [
        "Karta `Urządzenie` pokazuje model, firmware, numer seryjny, baterię, temperaturę (LibreVNA), `Pasmo IF` i `Moc`.",
        "Firmware LiteVNA / nanoVNA: wejdź w tryb DFU i użyj aktualizatora (STM32 DFU przez WebUSB). Firmware LibreVNA: wybierz plik `.vnafw`.",
        "Nigdy nie odłączaj urządzenia podczas zapisu. Niezgodność protokołu w LibreVNA otwiera aktualizator — najpierw zaktualizuj firmware.",
        "Monitor komunikacji pokazuje surowy ruch USB.",
        "Wynik aktualizacji oprogramowania pozostaje w okienku (sukces, `Flash failed` lub zamknij i połącz ponownie po odłączeniu); po wgraniu zamknij okno i ponownie podłącz urządzenie."
      ]
    },
    {
      "h": "Rozwiązywanie problemów",
      "items": [
        "`Połącz` nie pokazuje urządzenia: użyj Chrome lub Edge przez HTTPS, zamknij inne programy VNA, sprawdź kabel i sterownik (WinUSB dla LibreVNA).",
        "Web Serial niedostępny: strona nie jest w bezpiecznym kontekście lub przeglądarka to Firefox/Safari.",
        "Kalibracja aplikacji nie działa: może być włączona `Użyj kalibracji urządzenia`, wyłączona `Zastosuj kalibrację` lub przemiatanie poza zakresem kalibracji.",
        "Ostrzeżenia interpolacji / poza zakresem: użyj `Zakres kal. → przemiatanie`, aby dopasować przemiatanie do zakresu kalibracji.",
        "Strona instaluje się jako PWA (`Pliki` → `Zainstaluj aplikację`) i działa offline."
      ]
    }
  ],
  "footer": "WebVNA — LiteVNA / nanoVNA / LibreVNA w Twojej przeglądarce"
};
