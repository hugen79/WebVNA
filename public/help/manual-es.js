// Manual de usuario de WebVNA — Español.
window.WEBVNA_HELP = window.WEBVNA_HELP || {};
window.WEBVNA_HELP["es"] = {
  "title": "Manual de usuario de WebVNA",
  "subtitle": "Analizador vectorial de redes LiteVNA, nanoVNA y LibreVNA en tu navegador",
  "intro": "WebVNA se conecta a un LiteVNA, nanoVNA-H/H4 o LibreVNA por USB desde Chrome o Edge. Esta guía cubre conexión, barridos, curvas, marcadores, calibración, archivos y firmware.",
  "back": "Volver a WebVNA",
  "langLabel": "Idioma",
  "sections": [
    {
      "h": "Primeros pasos",
      "items": [
        "Abra el sitio con HTTPS en Chrome o Edge (escritorio) o Chrome en Android. Web Serial y WebUSB requieren un contexto seguro; localhost también funciona.",
        "Cierre NanoVNA-App, NanoVNA-Saver y cualquier otro programa que use el dispositivo: solo un programa puede ocupar el puerto.",
        "Pulse `Conectar` y elija el dispositivo en el cuadro del navegador. LiteVNA y nanoVNA usan Web Serial (o WebUSB); el LibreVNA usa WebUSB.",
        "¿Sin hardware? Elija `Simulador` en la barra de herramientas: `LiteVNA` para una demo de un puerto o `LibreVNA` para una demo de dos puertos (12 términos)."
      ]
    },
    {
      "h": "Barrido",
      "items": [
        "Ajuste `Inicio`, `Fin`, `Puntos` y el `Modo de barrido` (`Lineal`, `Logarítmico` o `CW (ancho cero)`) en la pestaña `Estímulo`.",
        "`Ejecutar` / `Fin` (tecla R) inicia el barrido continuo; `Barrido` (barra espaciadora) hace un barrido único.",
        "`Promediado de barridos` y `Promediado de FI` repiten la medición; el `Ancho de banda de FI` intercambia ruido por tiempo de barrido (más bajo = menos ruido, más lento).",
        "Rango de frecuencia: LiteVNA hasta 9 GHz (6,3 GHz nominales; por encima usa armónicos), nanoVNA hasta 2 GHz (1,5 GHz nominales).",
        "`Barrido segmentado` (Sweep): actívelo y defina hasta 9 segmentos, cada uno con su propio inicio/fin y puntos. Se permiten huecos entre segmentos; el gráfico los comprime.",
        "Un barrido normal que supera el límite de una pasada del dispositivo se divide en pasadas y se une automáticamente; un nanoVNA puede pedir hasta 2001 puntos. La pista naranja indica el límite por pasada.",
        "«Ejecutar continuamente tras conectar» (pestaña Dispositivo) inicia el barrido continuo en cuanto se conecta un dispositivo; la opción se guarda por familia (LibreVNA activada por defecto)."
      ]
    },
    {
      "h": "Pantalla y gráficos",
      "items": [
        "La pestaña `Pantalla` muestra ocho `Curvas`. Cada curva tiene un canal (S11, S21 y S12/S22 en LibreVNA), un formato (LogMag, Fase, ROE, Smith, Polar, TDR, …), un gráfico y un color.",
        "Diseños de gráficos: uno, izquierda-derecha, arriba-abajo, cuatro diseños de tres gráficos y una cuadrícula 2×2. Cada casilla muestra rectangular, Smith/polar o ambos según sus curvas.",
        "Botones del gráfico: guardar PNG, `Ampliar área de gráficos`, pantalla completa. Arrastrar mueve el marcador activo, Mayús+arrastrar hace zoom, doble clic ajusta la escala.",
        "Debajo de los gráficos, la tabla de marcadores y los resultados de análisis se pueden expandir con el botón ▣; la caja ocupa todo el área de lectura.",
        "Cuando un barrido segmentado tiene huecos, TDR permanece desactivado hasta cerrarlos; el gráfico comprime los huecos y rompe las curvas a través de ellos."
      ]
    },
    {
      "h": "Marcadores",
      "items": [
        "Arrastre en un gráfico para mover el marcador activo; en la pestaña `Marcadores` escriba la frecuencia, elija la curva y active el seguimiento.",
        "El seguimiento busca `Mín`, `Máx`, pico izquierdo o derecho. Un marcador Δ muestra la diferencia respecto al marcador activo (o de referencia).",
        "La tabla de marcadores muestra cada marcador activo para cada curva visible; el color de la fila y del valor sigue el color de la curva."
      ]
    },
    {
      "h": "Calibración",
      "items": [
        "Calibración del dispositivo: marque `Usar la calibración del propio dispositivo` para mostrar los datos ya calibrados por el instrumento.",
        "Calibración de la app: mida OPEN, SHORT y LOAD en el puerto y, opcionalmente, ISOLATION y THRU; pulse `Listo (aplicar)`. Mientras calibra la app, el dispositivo envía datos brutos (sin calibrar).",
        "Las calibraciones se guardan por familia de dispositivo (LiteVNA, nanoVNA, LibreVNA); se pueden guardar en ranuras, exportar/importar como JSON y se restauran en la siguiente conexión.",
        "Kit de calibración: edite los coeficientes OPEN/SHORT/LOAD/THRU, importe un `.calkit` de LibreVNA o exporte el kit actual.",
        "`Extensión de puerto / retardo eléctrico`: introduzca el retardo o mídalo con OPEN/SHORT.",
        "LibreVNA: SOL en ambos puertos más THRU resuelve el modelo completo de 12 términos y corrige S11, S21, S12 y S22. La `Calibración electrónica` (LibreCAL) usa el mismo modelo automáticamente.",
        "La insignia de calibración en la barra de herramientas indica si la calibración está activa, interpolada o fuera de rango.",
        "Con huecos entre segmentos, se rechaza la captura de calibración (patrones, extensión de puerto y e-cal); la calibración del dispositivo no puede usarse en modo segmentado."
      ]
    },
    {
      "h": "Archivos y datos",
      "items": [
        "Guarde `.s1p`, `.s2p` o `.csv` en la pestaña `Archivos`. El `.s2p` incluye S12/S22 si se midieron; la línea de comentario indica si los datos están calibrados.",
        "Abra `.s1p`/`.s2p` como curvas de referencia. Los mismos archivos sirven como DUT simulado cuando el simulador está conectado.",
        "Exporte/importe todos los ajustes y ranuras de calibración como JSON, y guarde automáticamente cada barrido en una carpeta (Chrome/Edge).",
        "Exporte el kit actual como `.calkit` de LibreVNA."
      ]
    },
    {
      "h": "Herramientas del dispositivo",
      "items": [
        "La pestaña `Dispositivo` muestra modelo, firmware, número de serie, batería, temperatura (LibreVNA), `Ancho de banda de FI` y `Potencia`.",
        "Firmware LiteVNA / nanoVNA: entre en modo DFU y use el actualizador (STM32 DFU por WebUSB). Firmware LibreVNA: elija un archivo `.vnafw`.",
        "Nunca desconecte el dispositivo durante la grabación. Si el LibreVNA muestra un protocolo no coincidente, se abre el actualizador: actualice primero el firmware.",
        "El monitor de comunicaciones muestra el tráfico USB sin procesar.",
        "El resultado de la actualización de firmware permanece en el diálogo (éxito, «Flash failed» o cerrar y reconectar tras desconectar); después de grabar, cierre y reconecte el dispositivo."
      ]
    },
    {
      "h": "Solución de problemas",
      "items": [
        "`Conectar` no muestra dispositivo: use Chrome o Edge con HTTPS, cierre otro software de VNA, compruebe el cable y el controlador (WinUSB para LibreVNA).",
        "Web Serial no está disponible: la página no está en un contexto seguro, o el navegador es Firefox/Safari.",
        "La calibración de la app no parece tener efecto: `Usar la calibración del propio dispositivo` puede estar activo, `Aplicar calibración` desactivado, o el barrido fuera del rango calibrado.",
        "Avisos de interpolación / fuera de rango: use `Rango cal. → barrido` para ajustar el barrido al rango de calibración.",
        "El sitio se instala como PWA (`Archivos` → `Instalar aplicación`) y funciona sin conexión."
      ]
    }
  ],
  "footer": "WebVNA — LiteVNA / nanoVNA / LibreVNA en tu navegador"
};
