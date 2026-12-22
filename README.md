# Patcher du Grimoire du Cœur

[English version](README.en.md)

Une bibliothèque JavaScript pour appliquer un patch de traduction ou de modification à un jeu : patch ROM et ISO aux formats xdelta, IPS, BPS, UPS, PPF et APS. Sans dépendance ni compilation, dans une page web ou avec Node.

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

## Licences

Code sous licence [MIT](LICENSE). xdelta3, son enveloppe WebAssembly, Emscripten et liblzma gardent leurs licences : voir [NOTICE.md](NOTICE.md). La licence non commerciale du site ne s'applique pas à ce dépôt.
