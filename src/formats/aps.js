/**
 * Formats APS : GBA ("APS1") et N64 ("APS10"), déclarés sous un seul nom.
 */
(function (P) {
    const { hasMagic, u32, grow, checkSize, t } = P.outils;
    const { PatchError, pasUnPatch, badPatch, tailleMismatch } = P;

    // ---------- APS (GBA "APS1" et N64 "APS10") ----------
    function applyAps(src, patch) {
        if (hasMagic(patch, "APS10")) return applyApsN64(src, patch);
        if (hasMagic(patch, "APS1")) return applyApsGba(src, patch);
        throw pasUnPatch("APS");
    }

    function applyApsGba(src, patch) {
        // En-tête : "APS1", taille d'origine (u32), taille finale (u32). Puis blocs de 0x10008 octets :
        // offset (u32), CRC16 avant (u16), CRC16 après (u16), 0x10000 octets de XOR.
        if (patch.length < 12 || (patch.length - 12) % 0x10008 !== 0) throw badPatch("APS");
        const origSize = u32(patch, 4);
        const newSize = u32(patch, 8);
        if (src.length !== origSize) {
            throw tailleMismatch(origSize, src.length);
        }
        checkSize(newSize, src, "APS");
        const out = new Uint8Array(newSize);
        out.set(src.subarray(0, Math.min(src.length, newSize)));
        for (let pos = 12; pos < patch.length; pos += 0x10008) {
            const off = u32(patch, pos);
            const n = Math.max(0, Math.min(0x10000, newSize - off));
            for (let i = 0; i < n; i++) out[off + i] ^= patch[pos + 8 + i];
        }
        return out;
    }

    function applyApsN64(src, patch) {
        // "APS10", type (0 simple, 1 N64), méthode (0), description (50 octets),
        // si N64 : format (1), id cartouche (3), pays (1), CRC (8), 5 octets de bourrage.
        if (patch.length < 61) throw badPatch("APS");
        const type = patch[5];
        if (patch[6] !== 0) throw new PatchError(t("apsMethod"));
        let pos = 57;
        if (type === 1) pos += 18;
        if (pos + 4 > patch.length) throw badPatch("APS");
        const outSize = u32(patch, pos);
        pos += 4;
        checkSize(outSize, src, "APS");
        let out = new Uint8Array(outSize);
        out.set(src.subarray(0, Math.min(src.length, outSize)));
        while (pos < patch.length) {
            if (pos + 5 > patch.length) throw badPatch("APS");
            const off = u32(patch, pos);
            const n = patch[pos + 4];
            pos += 5;
            if (n === 0) {
                if (pos + 2 > patch.length) throw badPatch("APS");
                const val = patch[pos];
                const rle = patch[pos + 1];
                pos += 2;
                checkSize(off + rle, src, "APS");
                out = grow(out, off + rle);
                out.fill(val, off, off + rle);
            } else {
                if (pos + n > patch.length) throw badPatch("APS");
                checkSize(off + n, src, "APS");
                out = grow(out, off + n);
                out.set(patch.subarray(pos, pos + n), off);
                pos += n;
            }
        }
        return out;
    }

    P.applyAps = applyAps;
    P.declarer({
        name: "aps",
        label: "APS",
        extensions: ["aps"],
        signature(head) {
            return hasMagic(head, "APS1");
        },
        // APS N64 ("APS10") n'annonce rien sur le jeu source ; APS GBA annonce sa taille.
        check(patch) {
            return patch && hasMagic(patch, "APS10") ? "aucun" : "taille";
        },
        apply: applyAps
    });
})(typeof module !== "undefined" && module.exports ? require("../noyau.js") : self.GrimoirePatcher);
