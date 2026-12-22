# Patcher du Grimoire du Cœur

[English version](README.en.md)

Une bibliothèque JavaScript pour appliquer un patch de traduction ou de modification à un jeu : patch ROM et ISO aux formats xdelta, IPS, BPS, UPS, PPF, APS, RUP et BDF. Sans dépendance ni compilation, dans une page web ou avec Node.

Tout se passe sur votre machine : ni le jeu ni le patch ne sont envoyés où que ce soit.

Pour patcher en ligne sans rien installer : https://personalegrimoireducoeur.fr/patcher/

## Formats

| Format | Extensions | Signature | Vérification du jeu source | Variantes et remarques |
| --- | --- | --- | --- | --- |
| IPS | `.ips` | `PATCH` | `aucun` | RLE et troncature |
| BPS | `.bps` | `BPS1` | CRC32 (`crc`) | CRC32 du patch et du résultat aussi contrôlés |
| UPS | `.ups` | `UPS1` | CRC32 (`crc`) | s'applique dans les deux sens |
| PPF | `.ppf` | `PPF` + version | PPF1 : `aucun` ; PPF2 : `taille` ; PPF3 : `bloc` ou `aucun` | versions 1, 2 et 3 |
| APS | `.aps` | `APS10` (N64) ou `APS1` (GBA) | N64 : `aucun` ; GBA : `taille` | deux formats différents, distingués par la signature |
| xdelta | `.xdelta`, `.vcdiff` | VCDIFF | `aucun` | les sommes de contrôle des fenêtres sont vérifiées pendant l'application |
| RUP | `.rup` | `NINJA2` | MD5 (`md5`) | NINJA 2.0 : s'applique dans les deux sens, plusieurs fichiers ; MD5 du résultat aussi contrôlé |
| BDF | `.bdf`, `.bsdiff` | `BSDIFF40` | `aucun` | bsdiff 4, décodeur bzip2 intégré |

## Dans une page

```html
<script src="patcher.js"></script>
<script>
async function patcher(fichierJeu, fichierPatch) {
  await GrimoirePatcher.ready;
  const P = GrimoirePatcher;
  const jeu = new Uint8Array(await fichierJeu.arrayBuffer());
  const patch = new Uint8Array(await fichierPatch.arrayBuffer());
  const format = P.detectFormat(patch.subarray(0, 8), fichierPatch.name);
  if (!format) throw new Error("Format de patch non reconnu");
  const warnings = [];
  const resultat = await P.applyPatch(format, jeu, patch, { warnings, bytes: true });
  return { resultat, warnings };
}
</script>
```

- Les formats natifs rendent directement un `Uint8Array`. xdelta rend une promesse : avec Node, d'un `Uint8Array` ; dans une page, d'un `Blob`, ou d'un `Uint8Array` avec `bytes: true`.
- Pour xdelta, vous pouvez passer directement les objets `File` à la place des `Uint8Array`, pour ne pas charger le jeu en mémoire. Sans `bytes: true`, le `Blob` rendu peut ne plus être lisible après l'application suivante ou `xdeltaCleanup()`.
- `opts.warnings` reçoit les avertissements (contrôle de bloc PPF).
- Pour xdelta, `opts.progress(totalOctets)` suit l'avancement, et `P.xdeltaCleanup()` supprime le fichier temporaire.
- Un refus lève une `P.PatchError`. Avec xdelta, un problème de la machine ou du navigateur (espace, mémoire, moteur non démarré) lève une `Error` nommée `XdeltaError`. Les messages sont en français ou en anglais (`P.setLang("fr")` ou `P.setLang("en")`).
- `P.sourceCheck(format, patch)` indique ce que le format permet de vérifier.
- `P.rupInfo(patch)` rend, pour un patch RUP, l'octet d'encodage `encodage`, les champs texte (`auteur`, `version`, `titre`, `genre`, `langue`, `date`, `site`, `description`) et la liste `fichiers` (`nom`, `type`, `tailleSource`, `tailleCible`, `md5Source`, `md5Cible`).
- xdelta demande une page servie en HTTP : il ne fonctionne pas en `file://`.
- Pour un usage synchrone des formats natifs, chargez `src/noyau.js` puis les fichiers `src/formats/*.js` voulus.

## Avec Node

Node 20 ou plus récent. Le paquet n'est pas publié sur npm : copiez le dossier.

```js
const fs = require("fs");
const P = require("./patcher.js");

async function main() {
  const jeu = new Uint8Array(fs.readFileSync("original.rom"));
  const patch = new Uint8Array(fs.readFileSync("traduction.bps"));
  const format = P.detectFormat(patch.subarray(0, 8), "traduction.bps");
  const resultat = await P.applyPatch(format, jeu, patch);
  fs.writeFileSync("patche.rom", resultat);
}
main();
```

## Tests

```sh
npm test                  # tests avec Node, sans réseau
npm run test:navigateur   # test dans un navigateur
```

Les tests fabriquent leurs propres fichiers : aucun fichier de jeu.

## Ajouter un format

Voir [CONTRIBUTING.md](CONTRIBUTING.md).

## Limites connues

- IPS : un enregistrement à l'adresse `0x454F46` est lu comme la marque de fin `EOF`.
- IPS : après la marque `EOF` et sa taille de troncature facultative (3 octets, elle est appliquée), tout ce qui suit est ignoré.
- APS GBA : si l'octet de poids faible de la taille d'origine vaut `0x30`, le patch est lu comme un APS N64 (`APS10`).
- PPF2 et PPF3 : un bloc de contrôle différent donne un avertissement, pas un refus.
- PPF : les données d'annulation sont ignorées.
- VCDIFF : un fichier coupé exactement entre deux fenêtres est accepté (le format n'a pas de marque de fin).
- `sourceCheck("xdelta")` répond `aucun`.
- `detectFormat` : un nom sans point est pris en entier comme extension.
- `applyPatch` attend le nom en minuscules : `"IPS"` est refusé.
- Compression secondaire xdelta : djw et fgk non vérifiés ; lzma vérifié seulement avec une section construite à la main.
- xdelta : une seule application à la fois par origine (site web).
- Les formats natifs travaillent en mémoire : le jeu entier doit y tenir.
- RUP, sources : le texte d'origine de la spécification n'a pas pu être lu. Le code suit le module RUP de RomPatcher.js, recoupé avec un résumé de la spécification (wiki d'UniPatcher) et avec LibRUP.
- RUP, accords : positions XOR absolues (LibRUP, RomPatcher.js), zéro codé par le seul octet `00` (RomPatcher.js, non précisé par le résumé), signature `NINJA2` (mêmes octets, que le résumé découpe en `NINJA` puis `2`).
- RUP, en-tête : 0x800 octets, et non 1024 comme dans le résumé, car RomPatcher.js, LibRUP et la somme des champs concordent.
- RUP, ROM typées : ni retrait d'en-tête ni changement d'ordre des octets. Le MD5 porte sur le fichier entier, comme dans RomPatcher.js (LibRUP convertit avant), ce qui évite de reproduire des conversions non vérifiées. Un fichier qu'il faudrait convertir est refusé avec un message qui nomme le type de ROM.
- RUP, type 2 : lu comme FDS, comme dans RomPatcher.js (LibRUP ne le traite pas) ; il ne sert qu'au message.
- RUP avec plusieurs fichiers : seule l'entrée qui correspond au fichier donné est appliquée ; le sens aller est cherché d'abord.
- RUP : si aucun MD5 ne correspond, le patch est refusé, comme dans RomPatcher.js (LibRUP continue), pour ne pas rendre un résultat faux.
- RUP : un patch sans fin `0x00` est refusé (LibRUP l'accepte, RomPatcher.js perd le dernier fichier) ; les octets après la fin sont ignorés.
- RUP : un bloc XOR avant tout fichier, un marqueur ou une longueur de débordement incohérents avec les tailles et un en-tête trop court sont refusés (RomPatcher.js ne les vérifie pas), comme un bloc XOR qui dépasse la plus grande des deux tailles (RomPatcher.js l'accepte).
- RUP : les entiers vont jusqu'à 8 octets et 2^53 - 1 (4 en pratique dans RomPatcher.js), pour ne pas tronquer une valeur.
- RUP : la longueur du débordement est lue comme un entier variable (RomPatcher.js, résumé) ; l'octet unique lu dans LibRUP est sans doute le compte de cet entier (non vérifié).
- RUP : les noms de fichiers sont rendus tels quels (LibRUP attend un `/` au début).
- RUP : tout encodage autre que 1 (UTF-8), dont 0 (« page de code du système » selon le résumé), est lu en Latin-1 : un texte Shift-JIS ou CP1252 peut montrer de mauvais caractères. Le nom de fichier suit la même règle, qu'aucune source ne confirme.
- RUP : `\n` écrit en deux caractères dans la description devient un saut de ligne, comme dans RomPatcher.js (le résumé dit seulement que les sauts de ligne sont « marqués »).
- BDF : ni le jeu source ni le résultat ne sont vérifiés ; un mauvais fichier source donne un résultat faux sans erreur.
- BDF : les octets en trop après un flux bzip2, les triplets de contrôle ou les octets de données inutilisés et les blocs bzip2 « randomisés » sont refusés.
- BDF : un patch de plus de taille + 1 triplets de contrôle (taille du résultat) est refusé, pour borner la mémoire ; que bsdiff n'en écrive jamais plus n'est pas vérifié.
- BDF, sources : le module BDF de RomPatcher.js et le bspatch d'origine n'ont pas pu être consultés. Les miroirs de bspatch consultés ne concordent pas sur la lecture avant le début de la source ; ici, hors de la source, l'octet de différence est pris seul.

## Licences

Code sous licence [MIT](LICENSE). xdelta3, son enveloppe WebAssembly, Emscripten et liblzma gardent leurs licences : voir [NOTICE.md](NOTICE.md). La licence non commerciale du site ne s'applique pas à ce dépôt.
