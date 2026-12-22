# Contribuer

Merci de votre aide. Le code, les commentaires et la documentation sont en français.

## Jamais de fichier de jeu

N'ajoutez aucun fichier de jeu (ROM, ISO, extrait), ni dans les tests, ni dans une issue, ni dans une pull request. Les tests fabriquent eux-mêmes leurs petits fichiers.

## Ajouter un format

1. Créez `src/formats/<nom>.js` et déclarez le format avec `declarer()` :

   | Champ | Rôle |
   | --- | --- |
   | `name` | identifiant en minuscules, par exemple `ips` |
   | `label` | nom affiché, par exemple `IPS` |
   | `extensions` | extensions reconnues, sans le point |
   | `signature(head)` | vrai si les premiers octets du patch sont ceux du format |
   | `check(patch)` | ce que le format vérifie sur le jeu : `"crc"`, `"md5"`, `"taille"`, `"bloc"` ou `"aucun"` |
   | `apply(src, patch, opts)` | applique le patch et rend le résultat |

   Un patch invalide ou abîmé doit lever une `PatchError` : utilisez `P.pasUnPatch`, `P.badPatch`, `P.srcMismatch` ou `P.tailleMismatch`. Un message nouveau s'ajoute en français et en anglais dans `src/noyau.js`.
   Reprenez la forme d'un fichier existant (par exemple `src/formats/ips.js`) pour qu'il se charge avec un `<script>` comme avec `require()`.
2. Ajoutez une entrée dans la liste `FORMATS` de `patcher.js`. L'ordre de la liste est l'ordre de détection.
3. Écrivez le fichier de test `tests/<nom>.test.js` : les fichiers d'entrée sont construits par le test, et la somme de contrôle attendue y est écrite en clair. Couvrez au moins le cas normal, le mauvais fichier source, le patch tronqué et le patch abîmé.
4. Ajoutez une ligne dans le tableau des formats de [README.md](README.md) et de [README.en.md](README.en.md).

Aucune dépendance et aucune étape de compilation.

## Tests

```sh
npm test
npm run test:navigateur
```

## Résultats de référence

Les moteurs d'origine sont comparés à des résultats fixes, dans `tests/reference/site-3d0030a.json`. Ce fichier est produit par `tests/outils/figer-reference.js`, que les mainteneurs lancent sur le moteur du site. Ne le modifiez pas à la main.

## Signaler un problème

Utilisez les modèles d'issues « Bug » et « Nouveau format ».
