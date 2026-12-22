# Grimoire du Cœur Patcher

[Version française](README.md)

A JavaScript library that applies a translation or modification patch to a game: ROM and ISO patching with xdelta, IPS, BPS, UPS, PPF and APS. No dependency, no build step, in a web page or with Node.

Everything runs locally: neither the game nor the patch is sent anywhere.

To patch online without installing anything: https://personalegrimoireducoeur.fr/patcher/

## Formats

| Format | Extensions | Signature | Source check | Variants and notes |
| --- | --- | --- | --- | --- |
| IPS | `.ips` | `PATCH` | `aucun` | RLE and truncation |
| BPS | `.bps` | `BPS1` | CRC32 (`crc`) | patch and output CRC32 checked too |
| UPS | `.ups` | `UPS1` | CRC32 (`crc`) | applies both ways |
| PPF | `.ppf` | `PPF` + version | PPF1: `aucun`; PPF2: `taille`; PPF3: `bloc` or `aucun` | versions 1, 2 and 3 |
| APS | `.aps` | `APS10` (N64) or `APS1` (GBA) | N64: `aucun`; GBA: `taille` | two different formats, told apart by the signature |
| xdelta | `.xdelta`, `.vcdiff` | VCDIFF | `aucun` | window checksums are verified while applying |

`sourceCheck` returns the French words `crc`, `taille` (size), `bloc` (block) and `aucun` (none).

## In a page

```html
<script src="patcher.js"></script>
<script>
async function patch(gameFile, patchFile) {
  await GrimoirePatcher.ready;
  const P = GrimoirePatcher;
  P.setLang("en");
  const game = new Uint8Array(await gameFile.arrayBuffer());
  const data = new Uint8Array(await patchFile.arrayBuffer());
  const format = P.detectFormat(data.subarray(0, 8), patchFile.name);
  if (!format) throw new Error("Unrecognised patch format");
  const warnings = [];
  const result = await P.applyPatch(format, game, data, { warnings, bytes: true });
  return { result, warnings };
}
</script>
```

- Native formats return a `Uint8Array` directly. xdelta returns a Promise: in Node, of a `Uint8Array`; in a page, of a `Blob`, or of a `Uint8Array` with `bytes: true`.
- For xdelta, you can pass the `File` objects instead of `Uint8Array`, so the game is not loaded into memory. Without `bytes: true`, the returned `Blob` may no longer be readable after the next apply or `xdeltaCleanup()`.
- `opts.warnings` receives the warnings (PPF block check).
- For xdelta, `opts.progress(totalBytes)` reports progress and `P.xdeltaCleanup()` removes the temporary file.
- A refusal throws `P.PatchError`. With xdelta, a machine or browser problem (space, memory, engine not started) throws an `Error` named `XdeltaError`. Messages are in French or English (`P.setLang`).
- `P.sourceCheck(format, patch)` tells what the format can check.
- xdelta needs a page served over HTTP: it does not work from `file://`.
- For synchronous use of the native formats, load `src/noyau.js`, then the `src/formats/*.js` files you want.

## With Node

Node 20 or later. The package is not published on npm: copy the folder.

```js
const fs = require("fs");
const P = require("./patcher.js");

async function main() {
  const game = new Uint8Array(fs.readFileSync("original.rom"));
  const patch = new Uint8Array(fs.readFileSync("translation.bps"));
  const format = P.detectFormat(patch.subarray(0, 8), "translation.bps");
  const result = await P.applyPatch(format, game, patch);
  fs.writeFileSync("patched.rom", result);
}
main();
```

## Tests

```sh
npm test                  # Node tests, no network
npm run test:navigateur   # browser test
```

Tests build their own files: no game file.

## Adding a format

See [CONTRIBUTING.md](CONTRIBUTING.md) (in French).

## Known limits

- IPS: a record at offset `0x454F46` is read as the `EOF` marker.
- IPS: anything after the `EOF` marker and its optional 3-byte truncation size (which is applied) is ignored.
- GBA APS: if the low byte of the original size is `0x30`, the patch is read as N64 APS (`APS10`).
- PPF2 and PPF3: a block check mismatch is a warning, not a refusal.
- PPF: undo data is skipped.
- VCDIFF: a file cut exactly between two windows is accepted (the format has no end marker).
- `sourceCheck("xdelta")` returns `aucun`.
- `detectFormat`: a name without a dot is used whole as the extension.
- `applyPatch` expects the lower-case name: `"IPS"` is refused.
- xdelta secondary compression: djw and fgk are not verified; lzma is verified only with a hand-built section.
- xdelta: one apply at a time per origin (web site).
- Native formats work in memory: the whole game must fit.

## Licences

The code is under the [MIT licence](LICENSE). xdelta3, its WebAssembly wrapper, Emscripten and liblzma keep their own licences: see [NOTICE.md](NOTICE.md). The non-commercial licence of the web site does not cover this repository.
