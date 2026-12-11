# hero.md

[English](../../README.md) | [Português (Brasil)](README.pt-BR.md) | [Español](README.es.md) | **Français** | [简体中文](README.zh-CN.md) | [हिन्दी](README.hi.md) | [العربية](README.ar.md) | [বাংলা](README.bn.md) | [Русский](README.ru.md)

Un lecteur Markdown pour Windows, rapide et sans distraction.

Double-cliquez sur un fichier `.md` et lisez-le comme il a été conçu pour être lu : une typographie soignée, une colonne de texte centrée, et rien d'autre à l'écran.

> **État :** la version 0.1.0 est complète côté fonctionnalités et est livrée sous forme d'installateur Windows par utilisateur (environ 4 Mo). Elle est en lecture seule : l'édition est prévue pour une version ultérieure. Il n'existe pas encore de version publique, l'installateur doit donc être compilé depuis les sources pour l'instant.

## Pourquoi

Les fichiers Markdown finissent souvent ouverts dans un éditeur de code ou dans le Bloc-notes. Ces outils sont faits pour écrire, pas pour lire. hero.md ne fait qu'une chose : afficher le document.

## Fonctionnalités

- **S'ouvre depuis l'Explorateur de fichiers.** Associez-le aux fichiers `.md` et un double-clic suffit.
- **Rendu Markdown complet.** CommonMark, tableaux et listes de tâches GitHub, notes de bas de page, coloration syntaxique, mathématiques (KaTeX) et diagrammes Mermaid.
- **Thèmes clair et sombre.** Suit le réglage du système, ou choisissez-en un.
- **Rechargement automatique.** L'affichage se met à jour quand le fichier change sur le disque et conserve la position de défilement.
- **Une barre latérale à votre façon.** Arborescence des fichiers et plan du document, épinglés ou masqués jusqu'à ce que vous les appeliez.
- **Recherche et zoom.** Cherchez dans le document et ajustez la taille du texte, au clavier ou avec `Ctrl` et la molette de la souris.
- **Des liens qui se comportent bien.** Les titres, les autres fichiers Markdown, les adresses web et les fichiers locaux s'ouvrent chacun là où il faut, et rien n'est jamais exécuté.
- **Un raccourci vers votre éditeur.** Ouvrez le fichier courant dans l'éditeur de votre choix.
- **Lecture seule par conception.** hero.md ne modifie jamais vos fichiers.
- **Petit et rapide.** Construit avec Tauri, sur le WebView fourni avec Windows. L'installateur pèse environ 4 Mo, et un document s'affiche en environ 0,7 seconde (médiane de cinq lancements de la version release, mesurée du démarrage du programme au premier contenu affiché).

## Raccourcis clavier

| Raccourci | Action |
| --- | --- |
| `Ctrl+O` | Ouvrir un fichier |
| `Ctrl+Shift+L` | Afficher ou masquer la barre latérale |
| `Ctrl+F` | Rechercher dans le document |
| `Ctrl` `+` / `-` / `0` | Zoom avant, zoom arrière, réinitialiser |
| `Ctrl` + molette de la souris | Zoom |
| `Esc` | Fermer la barre de recherche, ou masquer la barre latérale si elle n'est pas épinglée |
| `Ctrl+E` | Ouvrir le fichier dans l'éditeur externe |
| `Ctrl+Shift+T` | Basculer entre thème clair et thème sombre |

## Installation

Il n'existe pas encore de version publique. Compilez l'installateur depuis les sources (ci-dessous) et exécutez-le : il s'installe uniquement pour l'utilisateur courant et ne demande pas de droits d'administrateur. L'installateur est disponible en anglais et en portugais du Brésil et suit la langue de Windows.

### Compiler depuis les sources

Prérequis :

- Windows 10 ou 11
- [Node.js](https://nodejs.org/) (LTS actuelle)
- [Rust](https://www.rust-lang.org/tools/install) (stable)
- [Microsoft Edge WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) (déjà inclus dans Windows 11)

```bash
git clone https://github.com/dk-1ng/hero.md.git
cd hero.md
npm install
npm run tauri build
```

L'installateur est généré dans `src-tauri/target/release/bundle/nsis/` (`hero.md_0.1.0_x64-setup.exe`, environ 4 Mo). Il associe hero.md aux fichiers `.md` et `.markdown`.

Pour mesurer vous-même le temps d'ouverture, lancez l'exécutable release avec la variable d'environnement `HEROMD_TIMING=1` et un fichier Markdown en argument. Le nombre de millisecondes écoulées est écrit sur la sortie d'erreur standard et ajouté à `heromd-timing.log` dans votre dossier temporaire.

### En faire l'application par défaut pour Markdown

L'installateur rend hero.md disponible pour les fichiers Markdown, mais Windows vous demande de confirmer ce choix vous-même : faites un clic droit sur un fichier `.md`, choisissez **Ouvrir avec** → **Choisir une autre application**, sélectionnez **hero.md** puis cliquez sur **Toujours**.

## Développement

```bash
npm run tauri dev    # run the app with hot reload
npm test             # frontend unit tests
npm run check        # type checking
cargo test --manifest-path src-tauri/Cargo.toml   # backend tests
```

La liste des points à vérifier dans une version installée se trouve dans [docs/manual-verification.md](../manual-verification.md).

## Feuille de route

- [x] Version 1 : le lecteur décrit ci-dessus
- [ ] Édition en direct dans le texte, sans panneau d'aperçu séparé
- [ ] Thèmes personnalisés
- [ ] Export en PDF et HTML

## Contribuer

Les tickets et les pull requests sont les bienvenus. Les messages de commit suivent [Conventional Commits](https://www.conventionalcommits.org/).

## Remerciements

L'expérience de lecture s'inspire de [Typora](https://typora.io/). hero.md est un projet indépendant, ne partage aucun code avec Typora et n'y est pas affilié.

## Licence

[MIT](../../LICENSE)
