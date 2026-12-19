// Manual do usuário do WebVNA — Português.
window.WEBVNA_HELP = window.WEBVNA_HELP || {};
window.WEBVNA_HELP["pt"] = {
  "title": "Manual do usuário do WebVNA",
  "subtitle": "Analisador de redes vetorial LiteVNA, nanoVNA e LibreVNA no seu navegador",
  "intro": "O WebVNA conecta a um LiteVNA, nanoVNA-H/H4 ou LibreVNA via USB pelo Chrome ou Edge. Este guia cobre conexão, varreduras, traços, marcadores, calibração, arquivos e firmware.",
  "back": "Voltar ao WebVNA",
  "langLabel": "Idioma",
  "sections": [
    {
      "h": "Primeiros passos",
      "items": [
        "Abra o site em HTTPS no Chrome ou Edge (computador) ou Chrome no Android. Web Serial e WebUSB exigem um contexto seguro; localhost também funciona.",
        "Feche o NanoVNA-App, NanoVNA-Saver e qualquer outro programa que use o dispositivo — apenas um programa pode usar a porta.",
        "Clique em `Conectar` e escolha o dispositivo na caixa do navegador. LiteVNA e nanoVNA usam Web Serial (ou WebUSB); o LibreVNA usa WebUSB.",
        "Sem hardware? Escolha `Simulador` na barra de ferramentas: `LiteVNA` para uma demonstração de uma porta ou `LibreVNA` para uma demonstração de duas portas (12 termos)."
      ]
    },
    {
      "h": "Varredura",
      "items": [
        "Ajuste `Início`, `Fim`, `Pontos` e o `Modo de varredura` (`Linear`, `Logarítmico` ou `CW (faixa zero)`) na aba `Estímulo`.",
        "`Executar` / `Fim` (tecla R) inicia a varredura contínua; `Varredura` (espaço) faz uma varredura única.",
        "`Média de varreduras` e `Média da FI` repetem a medição; a `Largura de banda da FI` troca ruído por tempo de varredura (menor = menos ruído, mais lento).",
        "Faixa de frequência: LiteVNA até 9 GHz (6,3 GHz nominal; acima disso usa harmônicos), nanoVNA até 2 GHz (1,5 GHz nominal).",
        "`Varredura segmentada` (Varredura): ative e defina até 9 segmentos, cada um com seu próprio início/fim e pontos. Lacunas entre segmentos são permitidas; o gráfico as comprime.",
        "Uma varredura normal acima do limite por passada do dispositivo é dividida em passadas e emendada automaticamente; um nanoVNA pode pedir até 2001 pontos. O aviso laranja mostra o limite por passada.",
        "«Executar continuamente após conectar» (aba Dispositivo) inicia a varredura contínua assim que um dispositivo conecta; a opção é mantida por família (LibreVNA ativada por padrão)."
      ]
    },
    {
      "h": "Exibição e gráficos",
      "items": [
        "A aba `Exibição` lista oito `Traços`. Cada traço tem um canal (S11, S21 e S12/S22 no LibreVNA), um formato (LogMag, Fase, ROE, Smith, Polar, TDR, …), um gráfico e uma cor.",
        "Layouts de gráfico: um, esquerda-direita, cima-baixo, quatro layouts de três gráficos e uma grade 2×2. Cada área mostra retangular, Smith/polar ou ambos dependendo dos traços.",
        "Botões do gráfico: salvar PNG, `Preencher área dos gráficos`, tela cheia. Arrastar move o marcador ativo, Shift+arrastar faz zoom, clique duplo ajusta a escala.",
        "Abaixo dos gráficos, a tabela de marcadores e os resultados de análise podem ser expandidos pelo botão ▣; a caixa ocupa toda a área de leitura.",
        "Quando uma varredura segmentada tem lacunas, o TDR fica desativado até fechá-las; o gráfico comprime as lacunas e quebra os traços nelas."
      ]
    },
    {
      "h": "Marcadores",
      "items": [
        "Arraste no gráfico para mover o marcador ativo; na aba `Marcadores` digite a frequência, escolha o traço e ligue o rastreamento.",
        "O rastreamento encontra `Mín`, `Máx`, pico esquerdo ou direito. Um marcador Δ mostra a diferença em relação ao marcador ativo (ou de referência).",
        "A tabela de marcadores lista cada marcador ativo para cada traço visível; o tom da linha e a cor do valor seguem a cor do traço."
      ]
    },
    {
      "h": "Calibração",
      "items": [
        "Calibração do dispositivo: marque `Usar a calibração do próprio dispositivo` para exibir os dados já calibrados pelo instrumento.",
        "Calibração do app: meça OPEN, SHORT e LOAD na porta e, opcionalmente, ISOLATION e THRU; pressione `Concluir (aplicar)`. Enquanto o app calibra, o dispositivo envia dados brutos (não calibrados).",
        "As calibrações ficam separadas por família de dispositivo (LiteVNA, nanoVNA, LibreVNA); podem ser salvas em espaços, exportadas/importadas em JSON e são restauradas na próxima conexão.",
        "Kit de calibração: edite os coeficientes OPEN/SHORT/LOAD/THRU, importe um `.calkit` do LibreVNA ou exporte o kit atual.",
        "`Extensão de porta / atraso elétrico`: informe o atraso ou meça com OPEN/SHORT.",
        "LibreVNA: SOL nas duas portas mais THRU resolve o modelo completo de 12 termos e corrige S11, S21, S12 e S22. A `Calibração eletrônica` (LibreCAL) usa o mesmo modelo automaticamente.",
        "O selo de calibração na barra de ferramentas mostra se a calibração está ativa, interpolada ou fora da faixa.",
        "Com lacunas entre segmentos, a captura de calibração (padrões, extensão de porta e e-cal) é recusada; a calibração do dispositivo não pode ser usada no modo segmentado."
      ]
    },
    {
      "h": "Arquivos e dados",
      "items": [
        "Salve `.s1p`, `.s2p` ou `.csv` na aba `Arquivos`. O `.s2p` inclui S12/S22 quando medidos; a linha de comentário indica se os dados estão calibrados.",
        "Abra `.s1p`/`.s2p` como traços de referência. Os mesmos arquivos servem como DUT simulado com o simulador conectado.",
        "Exporte/importe todas as configurações e espaços de calibração em JSON e salve automaticamente cada varredura em uma pasta (Chrome/Edge).",
        "Exporte o kit atual como `.calkit` do LibreVNA."
      ]
    },
    {
      "h": "Ferramentas do dispositivo",
      "items": [
        "A aba `Dispositivo` mostra modelo, firmware, número de série, bateria, temperatura (LibreVNA), `Largura de banda da FI` e `Potência`.",
        "Firmware LiteVNA / nanoVNA: entre no modo DFU e use o atualizador (STM32 DFU via WebUSB). Firmware LibreVNA: escolha um arquivo `.vnafw`.",
        "Nunca desconecte o dispositivo durante a gravação. Um protocolo divergente no LibreVNA abre o atualizador — atualize o firmware primeiro.",
        "O monitor de comunicação mostra o tráfego USB bruto.",
        "O resultado da atualização de firmware permanece no diálogo (sucesso, «Flash failed» ou fechar e reconectar após desconectar); após gravar, feche e reconecte o dispositivo."
      ]
    },
    {
      "h": "Solução de problemas",
      "items": [
        "`Conectar` não mostra o dispositivo: use Chrome ou Edge com HTTPS, feche outros softwares de VNA, verifique o cabo e o driver (WinUSB para o LibreVNA).",
        "Web Serial indisponível: a página não está em contexto seguro ou o navegador é Firefox/Safari.",
        "A calibração do app parece não ter efeito: `Usar a calibração do próprio dispositivo` pode estar marcado, `Aplicar calibração` desmarcado, ou a varredura fora da faixa calibrada.",
        "Avisos de interpolação / fora da faixa: use `Faixa cal. → varredura` para ajustar a varredura à faixa de calibração.",
        "O site instala como PWA (`Arquivos` → `Instalar app`) e funciona offline."
      ]
    }
  ],
  "footer": "WebVNA — LiteVNA / nanoVNA / LibreVNA no seu navegador"
};
