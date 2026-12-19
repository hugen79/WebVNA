// Manuel d'utilisation de WebVNA — Français.
window.WEBVNA_HELP = window.WEBVNA_HELP || {};
window.WEBVNA_HELP["fr"] = {
  "title": "Manuel d'utilisation de WebVNA",
  "subtitle": "Analyseur de réseaux vectoriel LiteVNA, nanoVNA et LibreVNA dans votre navigateur",
  "intro": "WebVNA se connecte à un LiteVNA, nanoVNA-H/H4 ou LibreVNA par USB depuis Chrome ou Edge. Ce guide couvre la connexion, les balayages, les courbes, les marqueurs, l'étalonnage, les fichiers et le micrologiciel.",
  "back": "Retour à WebVNA",
  "langLabel": "Langue",
  "sections": [
    {
      "h": "Premiers pas",
      "items": [
        "Ouvrez le site en HTTPS dans Chrome ou Edge (ordinateur) ou Chrome sur Android. Web Serial et WebUSB nécessitent un contexte sécurisé ; localhost fonctionne aussi.",
        "Fermez NanoVNA-App, NanoVNA-Saver et tout autre programme utilisant l'appareil : un seul programme peut occuper le port.",
        "Appuyez sur `Connecter` et choisissez l'appareil dans la boîte du navigateur. Le LiteVNA et le nanoVNA utilisent Web Serial (ou WebUSB) ; le LibreVNA utilise WebUSB.",
        "Pas de matériel ? Choisissez `Simulateur` dans la barre d'outils : `LiteVNA` pour une démo à un port ou `LibreVNA` pour une démo à deux ports (12 termes)."
      ]
    },
    {
      "h": "Balayage",
      "items": [
        "Réglez `Début`, `Fin`, `Points` et le `Mode de balayage` (`Linéaire`, `Logarithmique` ou `CW (largeur nulle)`) dans l'onglet `Stimulus`.",
        "`Lancer` / `Fin` (touche R) démarre le balayage continu ; `Balayage` (espace) effectue un balayage unique.",
        "`Moyennage des balayages` et `Moyennage FI` répètent la mesure ; la `Bande FI` échange bruit contre temps de balayage (plus bas = moins de bruit, plus lent).",
        "Plage de fréquences : LiteVNA jusqu'à 9 GHz (6,3 GHz nominal, harmoniques au-delà), nanoVNA jusqu'à 2 GHz (1,5 GHz nominal).",
        "`Balayage segmenté` (Sweep) : activez-le et définissez jusqu'à 9 segments, chacun avec ses propres début/fin et points. Les trous entre segments sont autorisés ; le graphique les comprime.",
        "Un balayage normal dépassant la limite par passe de l'appareil est découpé en passes puis assemblé automatiquement ; un nanoVNA peut demander jusqu'à 2001 points. L'avertissement orange indique la limite par passe.",
        "« Exécuter en continu après connexion » (onglet Appareil) démarre le balayage continu dès qu'un appareil se connecte ; le réglage est conservé par famille (LibreVNA activé par défaut)."
      ]
    },
    {
      "h": "Affichage et graphiques",
      "items": [
        "L'onglet `Affichage` contient huit `Courbes`. Chaque courbe a un canal (S11, S21, et S12/S22 sur LibreVNA), un format (LogMag, Phase, TOS, Smith, Polaire, TDR, …), un graphique et une couleur.",
        "Dispositions : une, gauche-droite, haut-bas, quatre dispositions à trois graphiques et une grille 2×2. Chaque case montre rectangulaire, Smith/polaire ou les deux selon ses courbes.",
        "Boutons du graphique : enregistrer en PNG, `Remplir la zone des graphiques`, plein écran. Glisser déplace le marqueur actif, Maj+glisser zoome, double-clic ajuste l'échelle.",
        "Sous les graphiques, le tableau des marqueurs et les résultats d'analyse s'agrandissent avec le bouton ▣ ; la zone remplit tout l'espace de lecture.",
        "Quand un balayage segmenté comporte des trous, la TDR est désactivée jusqu'à leur fermeture ; le graphique comprime les trous et coupe les courbes à leur niveau."
      ]
    },
    {
      "h": "Marqueurs",
      "items": [
        "Glissez sur un graphique pour déplacer le marqueur actif ; dans l'onglet `Marqueurs`, saisissez la fréquence, choisissez la courbe et activez le suivi.",
        "Le suivi recherche `Min`, `Max`, pic gauche ou droit. Un marqueur Δ affiche l'écart par rapport au marqueur actif (ou de référence).",
        "Le tableau des marqueurs liste chaque marqueur actif pour chaque courbe visible ; la teinte de ligne et la couleur de valeur suivent la courbe."
      ]
    },
    {
      "h": "Étalonnage",
      "items": [
        "Étalonnage de l'appareil : cochez `Utiliser l'étalonnage propre à l'appareil` pour afficher les données déjà étalonnées par l'instrument.",
        "Étalonnage de l'application : mesurez OPEN, SHORT et LOAD au port, puis éventuellement ISOLATION et THRU, et appuyez sur `Terminé (appliquer)`. Pendant l'étalonnage, l'appareil envoie des données brutes (non étalonnées).",
        "Les étalonnages sont conservés par famille d'appareil (LiteVNA, nanoVNA, LibreVNA) ; ils peuvent être enregistrés dans des emplacements, exportés/importés en JSON et restaurés à la prochaine connexion.",
        "Kit d'étalonnage : modifiez les coefficients OPEN/SHORT/LOAD/THRU, importez un `.calkit` LibreVNA ou exportez le kit actuel.",
        "`Extension de port / retard électrique` : saisissez le retard ou mesurez-le avec OPEN/SHORT.",
        "LibreVNA : SOL sur les deux ports plus THRU résout le modèle complet à 12 termes et corrige S11, S21, S12 et S22. L'`Étalonnage électronique` (LibreCAL) utilise automatiquement le même modèle.",
        "Le badge d'étalonnage de la barre d'outils indique si l'étalonnage est actif, interpolé ou hors plage.",
        "En présence de trous entre segments, la capture d'étalonnage (étalons, extension de port et e-cal) est refusée ; l'étalonnage de l'appareil ne peut pas être utilisé en mode segmenté."
      ]
    },
    {
      "h": "Fichiers et données",
      "items": [
        "Enregistrez `.s1p`, `.s2p` ou `.csv` dans l'onglet `Fichiers`. Le `.s2p` contient S12/S22 s'ils ont été mesurés ; la ligne de commentaire indique si les données sont étalonnées.",
        "Ouvrez `.s1p`/`.s2p` comme courbes de référence. Les mêmes fichiers servent de DUT simulé quand le simulateur est connecté.",
        "Exportez/importez tous les réglages et emplacements d'étalonnage en JSON, et enregistrez automatiquement chaque balayage dans un dossier (Chrome/Edge).",
        "Exportez le kit actuel au format `.calkit` LibreVNA."
      ]
    },
    {
      "h": "Outils de l'appareil",
      "items": [
        "L'onglet `Appareil` montre le modèle, le micrologiciel, le numéro de série, la batterie, la température (LibreVNA), la `Bande FI` et la `Puissance`.",
        "Micrologiciel LiteVNA / nanoVNA : passez en mode DFU et utilisez le programmeur (STM32 DFU via WebUSB). Micrologiciel LibreVNA : choisissez un fichier `.vnafw`.",
        "Ne débranchez jamais l'appareil pendant l'écriture. Un protocole non concordant sur le LibreVNA ouvre le programmeur : mettez d'abord le micrologiciel à jour.",
        "Le moniteur de communication affiche le trafic USB brut.",
        "Le résultat de la mise à jour du firmware reste dans la boîte de dialogue (succès, « Flash failed », ou fermer-et-reconnecter après une déconnexion) ; après le flash, fermez et reconnectez l'appareil."
      ]
    },
    {
      "h": "Dépannage",
      "items": [
        "`Connecter` n'affiche aucun appareil : utilisez Chrome ou Edge en HTTPS, fermez les autres logiciels VNA, vérifiez le câble et le pilote (WinUSB pour LibreVNA).",
        "Web Serial indisponible : la page n'est pas en contexte sécurisé, ou le navigateur est Firefox/Safari.",
        "L'étalonnage de l'application semble sans effet : `Utiliser l'étalonnage propre à l'appareil` est peut-être coché, `Appliquer l'étalonnage` décoché, ou le balayage hors de la plage étalonnée.",
        "Avertissements d'interpolation / hors plage : utilisez `Plage étal. → balayage` pour caler le balayage sur la plage d'étalonnage.",
        "Le site s'installe comme PWA (`Fichiers` → `Installer l'application`) et fonctionne hors ligne."
      ]
    }
  ],
  "footer": "WebVNA — LiteVNA / nanoVNA / LibreVNA dans votre navigateur"
};
