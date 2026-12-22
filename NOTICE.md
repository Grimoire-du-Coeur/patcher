# Composants tiers

Le code de ce dépôt est sous licence MIT (voir [LICENSE](LICENSE)), sauf les composants ci-dessous, qui gardent leur propre licence.

La licence non commerciale du site personalegrimoireducoeur.fr ne s'applique pas à ce dépôt.

## xdelta3

- Auteur : Joshua MacDonald. Source : https://github.com/jmacd/xdelta
- Licence : Apache 2.0, texte dans [src/xdelta3/LICENSE-xdelta3.txt](src/xdelta3/LICENSE-xdelta3.txt)
- Présent sous forme compilée dans `src/xdelta3/xdelta3.wasm`.

## Enveloppe WebAssembly (xdelta-wasm)

- Auteur : kotcrab. Source : https://github.com/kotcrab/xdelta-wasm
- Licence du projet : Apache 2.0 (même texte que [src/xdelta3/LICENSE-xdelta3.txt](src/xdelta3/LICENSE-xdelta3.txt))
- Concerne `src/xdelta3/xdelta3.wasm`, `xdelta3.js` et `xdelta3.worker.js`.
- `xdelta3.worker.js` est une version modifiée de celui du projet (notamment l'écriture progressive dans le stockage privé du navigateur).
- Identification : le wasm contient le message affiché par le code C de ce projet (`native/xdelta3-wasm.c`). Les binaires n'ont pas été comparés octet par octet.

## Environnement d'exécution Emscripten

- Licences : MIT et University of Illinois/NCSA, texte dans [src/xdelta3/LICENSE-emscripten.txt](src/xdelta3/LICENSE-emscripten.txt)

## liblzma (XZ Utils)

- Source : https://github.com/tukaani-project/xz
- Présent dans le wasm (le décodage lzma a été vérifié avec une section construite à la main).
- Licence : domaine public jusqu'à XZ Utils 5.4.6, 0BSD à partir de 5.6.0.
- La version exacte incluse dans le wasm n'est pas identifiée. Le script de compilation de xdelta-wasm utilise la 5.4.6.
