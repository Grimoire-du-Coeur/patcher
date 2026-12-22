/**
 * Format PPF (versions 1, 2 et 3), avec contrôle de bloc et description FILE_ID.DIZ.
 */
(function (P) {
    const { hasMagic, u32, grow, sameBytes, checkSize, t } = P.outils;
    const { pasUnPatch, badPatch, tailleMismatch } = P;

    // ---------- PPF (PlayStation) ----------
    const DIZ = "@BEGIN_FILE_ID.DIZ";

    function applyPpf(src, patch, opts) {
        const warnings = (opts && opts.warnings) || [];
        if (!hasMagic(patch, "PPF") || (patch.length > 3 && (patch[3] < 0x31 || patch[3] > 0x33))) throw pasUnPatch("PPF");
        if (patch.length < 56) throw badPatch("PPF");
        const version = patch[3] - 0x30; // 1, 2 ou 3
        let pos;
        let wide = false; // offsets sur 64 bits (PPF3)
        let undo = false;

        if (version === 1) {
            pos = 56;
        } else if (version === 2) {
            if (patch.length < 1084) throw badPatch("PPF");
            const expected = u32(patch, 56);
            if (expected !== src.length) {
                throw tailleMismatch(expected, src.length);
            }
            if (src.length >= 0x9320 + 1024 && !sameBytes(src, 0x9320, patch, 60, 1024)) {
                warnings.push(t("ppfBlock"));
            }
            pos = 1084;
        } else {
            if (patch.length < 60) throw badPatch("PPF");
            wide = true;
            const imageType = patch[56];
            const blockCheck = patch[57];
            undo = patch[58] === 1;
            pos = 60;
            if (blockCheck === 1) {
                if (patch.length < 1084) throw badPatch("PPF");
                const at = imageType === 1 ? 0x80A0 : 0x9320;
                if (src.length >= at + 1024 && !sameBytes(src, at, patch, 60, 1024)) {
                    warnings.push(t("ppfBlock"));
                }
                pos = 1084;
            }
        }

        let out = src.slice();
        const offSize = wide ? 8 : 4;
        while (pos < patch.length) {
            if (hasMagic(patch, DIZ, pos)) break; // description FILE_ID.DIZ en fin de fichier
            if (pos + offSize + 1 > patch.length) throw badPatch("PPF");
            let off = u32(patch, pos);
            if (wide) off += u32(patch, pos + 4) * 4294967296;
            const n = patch[pos + offSize];
            pos += offSize + 1;
            if (pos + n * (undo ? 2 : 1) > patch.length) throw badPatch("PPF");
            checkSize(off + n, src, "PPF");
            out = grow(out, off + n);
            out.set(patch.subarray(pos, pos + n), off);
            pos += n * (undo ? 2 : 1);
        }
        return out;
    }

    P.applyPpf = applyPpf;
    P.declarer({
        name: "ppf",
        label: "PPF",
        extensions: ["ppf"],
        signature(head) {
            return hasMagic(head, "PPF") && head.length >= 5 && head[3] >= 0x31 && head[3] <= 0x33;
        },
        // Ce qui est vérifiable sur le jeu source : 'taille', 'bloc' ou 'aucun'.
        check(patch) {
            const v = patch && patch.length > 3 ? patch[3] - 0x30 : 0;
            if (v === 2) return "taille";
            if (v === 3 && patch.length > 57 && patch[57] === 1) return "bloc";
            return "aucun";
        },
        apply: applyPpf
    });
})(typeof module !== "undefined" && module.exports ? require("../noyau.js") : self.GrimoirePatcher);
