# hero.md

[English](../../README.md) | [Português (Brasil)](README.pt-BR.md) | [Español](README.es.md) | **Français** | [简体中文](README.zh-CN.md) | [हिन्दी](README.hi.md) | [العربية](README.ar.md) | [বাংলা](README.bn.md) | [Русский](README.ru.md)

Un lecteur Markdown pour Windows, rapide et sans distraction.

Double-cliquez sur un fichier `.md` et lisez-le comme il a été conçu pour être lu : une typographie soignée, une colonne de texte centrée, et rien d'autre à l'écran.

> **État :** début du développement. Aucune version n'est encore publiée. La liste ci-dessous décrit la première version, en cours de construction.

## Pourquoi

Les fichiers Markdown finissent souvent ouverts dans un éditeur de code ou dans le Bloc-notes. Ces outils sont faits pour écrire, pas pour lire. hero.md ne fait qu'une chose : afficher le document.

## Fonctionnalités

- **S'ouvre depuis l'Explorateur de fichiers.** Associez-le aux fichiers `.md` et un double-clic suffit.
- **Rendu Markdown complet.** CommonMark, tableaux et listes de tâches GitHub, notes de bas de page, coloration syntaxique, mathématiques (KaTeX) et diagrammes Mermaid.
- **Thèmes clair et sombre.** Suit le réglage du système, ou choisissez-en un.
- **Rechargement automatique.** L'affichage se met à jour quand le fichier change sur le disque et conserve la position de défilement.
- **Une barre latérale à votre façon.** Arborescence des fichiers et plan du document, épinglés ou masqués jusqu'à ce que vous les appeliez.
- **Recherche et zoom.** Cherchez dans le document et ajustez la taille du texte.
- **Un raccourci vers votre éditeur.** Ouvrez le fichier courant dans l'éditeur de votre choix.
- **Lecture seule par conception.** hero.md ne modifie jamais vos fichiers.
- **Petit et léger.** Construit avec Tauri, sur le WebView fourni avec Windows.

## Raccourcis clavier

| Raccourci | Action |
| --- | --- |
| `Ctrl+O` | Ouvrir un fichier |
| `Ctrl+Shift+L` | Afficher ou masquer la barre latérale |
| `Ctrl+F` | Rechercher dans le document |
| `Ctrl` `+` / `-` / `0` | Zoom avant, zoom arrière, réinitialiser |
| `Ctrl+E` | Ouvrir le fichier dans l'éditeur externe |
| `Ctrl+Shift+T` | Basculer entre thème clair et thème sombre |

## Installation

Il n'y a pas encore d'installateur à télécharger. D'ici la première version, compilez le projet depuis les sources.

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

L'installateur est généré dans `src-tauri/target/release/bundle/nsis/`.

### En faire l'application par défaut pour Markdown

Windows vous demande de confirmer ce choix vous-même : faites un clic droit sur un fichier `.md`, choisissez **Ouvrir avec** → **Choisir une autre application**, sélectionnez **hero.md** puis cliquez sur **Toujours**.

## Développement

```bash
npm run tauri dev    # lance l'application avec rechargement à chaud
npm test             # tests unitaires de l'interface
npm run check        # vérification des types
cargo test --manifest-path src-tauri/Cargo.toml   # tests du backend
```

## Feuille de route

- [ ] Version 1 : le lecteur décrit ci-dessus
- [ ] Édition en direct dans le texte, sans panneau d'aperçu séparé
- [ ] Thèmes personnalisés
- [ ] Export en PDF et HTML

## Contribuer

Les tickets et les pull requests sont les bienvenus. Les messages de commit suivent [Conventional Commits](https://www.conventionalcommits.org/).

## Remerciements

L'expérience de lecture s'inspire de [Typora](https://typora.io/). hero.md est un projet indépendant, ne partage aucun code avec Typora et n'y est pas affilié.

## Licence

[MIT](../../LICENSE)
