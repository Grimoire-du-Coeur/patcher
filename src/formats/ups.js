/**
 * Format UPS. Se charge après src/noyau.js (<script> ou require()).
 */
(function (P) {
    const { PatchError, crc32, pasUnPatch, badPatch, srcMismatch } = P;
    const { hasMagic, u32, t } = P.outils;

    // ---------- UPS ----------
    function applyUps(src, patch) {
        if (!hasMagic(patch, "UPS1")) throw pasUnPatch("UPS");
        if (patch.length < 18) throw badPatch("UPS");
        const end = patch.length - 12;
        const srcCrc = u32(patch, end);
        const tgtCrc = u32(patch, end + 4);
        const patchCrc = u32(patch, end + 8);
        if (crc32(patch, 0, patch.length - 4) !== patchCrc) {
            throw badPatch("UPS");
        }

        let pos = 4;
        function vint() {
            let data = 0, shift = 1;
            for (;;) {
                if (pos >= end) throw badPatch("UPS");
                const x = patch[pos++];
                data += (x & 0x7F) * shift;
                if (x & 0x80) break;
                shift *= 128;
                data += shift;
            }
            return data;
        }

        const srcSize = vint();
        const tgtSize = vint();

        // Un patch UPS marche dans les deux sens : on regarde dans quel sens il s'applique.
        const found = crc32(src);
        let outSize, expectOut;
        if (src.length === srcSize && found === srcCrc) {
            outSize = tgtSize;
            expectOut = tgtCrc;
        } else if (src.length === tgtSize && found === tgtCrc) {
            outSize = srcSize;
            expectOut = srcCrc;
        } else {
            throw srcMismatch(srcCrc, found);
        }

        const out = new Uint8Array(Math.max(srcSize, tgtSize));
        out.set(src);
        let offset = 0;
        while (pos < end) {
            offset += vint();
            for (;;) {
                if (pos >= end) throw badPatch("UPS");
                const x = patch[pos++];
                if (offset >= out.length) {
                    if (x !== 0) throw badPatch("UPS");
                } else {
                    out[offset] ^= x;
                }
                offset++;
                if (x === 0) break;
            }
        }
        const result = out.slice(0, outSize);
        if (crc32(result) !== expectOut) {
            throw new PatchError(t("outCrc"));
        }
        return result;
    }

    P.applyUps = applyUps;
    P.declarer({
        name: "ups",
        label: "UPS",
        extensions: ["ups"],
        signature: (head) => hasMagic(head, "UPS1"),
        check: () => "crc",
        apply: (src, patch) => applyUps(src, patch)
    });
})(typeof module !== "undefined" && module.exports ? require("../noyau.js") : self.GrimoirePatcher);
