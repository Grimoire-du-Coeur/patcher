# Grimoire du Cœur Patcher

[Version française](README.md)

A JavaScript library that applies a translation or modification patch to a game: ROM and ISO patching with xdelta, IPS, BPS, UPS, PPF, APS, RUP and BDF. No dependency, no build step, in a web page or with Node.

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
| RUP | `.rup` | `NINJA2` | MD5 (`md5`) | NINJA 2.0: applies both ways, several files; output MD5 checked too |
| BDF | `.bdf`, `.bsdiff` | `BSDIFF40` | `aucun` | bsdiff 4, built-in bzip2 decoder |

`sourceCheck` returns `crc`, `md5`, `taille`, `bloc` or `aucun` (the last three are French for size, block and none).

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
- `P.rupInfo(patch)` returns, for a RUP patch, the encoding byte `encodage`, the text fields (`auteur`, `version`, `titre`, `genre`, `langue`, `date`, `site`, `description`) and the `fichiers` list (`nom`, `type`, `tailleSource`, `tailleCible`, `md5Source`, `md5Cible`).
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
- RUP, sources: the original specification text could not be read. The code follows the RUP module of RomPatcher.js, cross-checked with a summary of the specification (UniPatcher wiki) and with LibRUP.
- RUP, agreements: XOR offsets are absolute (LibRUP, RomPatcher.js), zero is encoded as the single byte `00` (RomPatcher.js, not stated in the summary), the signature is `NINJA2` (same bytes, which the summary splits into `NINJA` then `2`).
- RUP, header: 0x800 bytes, not 1024 as in the summary, because RomPatcher.js, LibRUP and the sum of the fields agree.
- RUP, typed ROMs: no header removal and no byte-order change. The MD5 covers the whole file, as in RomPatcher.js (LibRUP converts first), which avoids reproducing unverified conversions. A file that would need converting is refused with a message naming the ROM type.
- RUP, type 2: read as FDS, as in RomPatcher.js (LibRUP does not handle it); it is only used in the message.
- RUP with several files: only the entry matching the given file is applied; the forward direction is tried first.
- RUP: when no MD5 matches, the patch is refused, as in RomPatcher.js (LibRUP carries on), so that no wrong result is returned.
- RUP: a patch without the `0x00` end is refused (LibRUP accepts it, RomPatcher.js loses the last file); bytes after the end are ignored.
- RUP: an XOR block before any file, an overflow marker or length inconsistent with the sizes and a too short header are refused (RomPatcher.js does not check them), as is an XOR block going past the larger of the two sizes (RomPatcher.js accepts it).
- RUP: integers go up to 8 bytes and 2^53 - 1 (4 in practice in RomPatcher.js), so that no value is truncated.
- RUP: the overflow length is read as a variable-length integer (RomPatcher.js, summary); the single byte read by LibRUP is probably the byte count of that integer (not verified).
- RUP: file names are returned as is (LibRUP expects a leading `/`).
- RUP: any encoding other than 1 (UTF-8), including 0 ("system code page" according to the summary), is read as Latin-1: Shift-JIS or CP1252 text may show wrong characters. File names follow the same rule, which no source confirms.
- RUP: `\n` written as two characters in the description becomes a line break, as in RomPatcher.js (the summary only says line breaks are "marked").
- BDF: neither the source game nor the output is checked; a wrong source file gives a wrong result without any error.
- BDF: trailing bytes after a bzip2 stream, unused control triples or data bytes and "randomised" bzip2 blocks are refused.
- BDF: a patch with more than size + 1 control triples (size of the output) is refused, to bound memory; that bsdiff never writes more is not verified.
- BDF, sources: the BDF module of RomPatcher.js and the original bspatch could not be consulted. The bspatch mirrors that were read disagree on reads before the start of the source; here, outside the source, the difference byte is used alone.

## Licences

The code is under the [MIT licence](LICENSE). xdelta3, its WebAssembly wrapper, Emscripten and liblzma keep their own licences: see [NOTICE.md](NOTICE.md). The non-commercial licence of the web site does not cover this repository.
