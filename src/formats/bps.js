/**
 * Format BPS (byuu / near). Se charge après src/noyau.js (<script> ou require()).
 */
(function (P) {
    const { PatchError, crc32, pasUnPatch, badPatch, srcMismatch } = P;
    const { hasMagic, u32, t } = P.outils;

    // ---------- BPS (byuu / near) ----------
    function applyBps(src, patch) {
        if (!hasMagic(patch, "BPS1")) throw pasUnPatch("BPS");
        if (patch.length < 19) throw badPatch("BPS");
        const end = patch.length - 12;
        const srcCrc = u32(patch, end);
        const tgtCrc = u32(patch, end + 4);
        const patchCrc = u32(patch, end + 8);
        if (crc32(patch, 0, patch.length - 4) !== patchCrc) {
            throw badPatch("BPS");
        }

        let pos = 4;
        function vint() {
            let data = 0, shift = 1;
            for (;;) {
                if (pos >= end) throw badPatch("BPS");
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
        const metaSize = vint();
        pos += metaSize;

        const found = crc32(src);
        if (src.length !== srcSize || found !== srcCrc) throw srcMismatch(srcCrc, found);

        const out = new Uint8Array(tgtSize);
        let o = 0;
        let srcRel = 0;
        let tgtRel = 0;

        while (pos < end) {
            const data = vint();
            const cmd = data % 4;
            const length = Math.floor(data / 4) + 1;
            if (o + length > tgtSize) throw badPatch("BPS");
            if (cmd === 0) { // SourceRead
                if (o + length > src.length) throw badPatch("BPS");
                out.set(src.subarray(o, o + length), o);
            } else if (cmd === 1) { // TargetRead
                if (pos + length > end) throw badPatch("BPS");
                out.set(patch.subarray(pos, pos + length), o);
                pos += length;
            } else if (cmd === 2) { // SourceCopy
                const d = vint();
                srcRel += ((d % 2) ? -1 : 1) * Math.floor(d / 2);
                if (srcRel < 0 || srcRel + length > src.length) throw badPatch("BPS");
                out.set(src.subarray(srcRel, srcRel + length), o);
                srcRel += length;
            } else { // TargetCopy (peut se recouvrir : octet par octet)
                const d = vint();
                tgtRel += ((d % 2) ? -1 : 1) * Math.floor(d / 2);
                if (tgtRel < 0 || tgtRel >= o + length) throw badPatch("BPS");
                for (let i = 0; i < length; i++) out[o + i] = out[tgtRel++];
            }
            o += length;
        }
        if (o !== tgtSize) throw badPatch("BPS");
        if (crc32(out) !== tgtCrc) {
            throw new PatchError(t("outCrc"));
        }
        return out;
    }

    P.applyBps = applyBps;
    P.declarer({
        name: "bps",
        label: "BPS",
        extensions: ["bps"],
        signature: (head) => hasMagic(head, "BPS1"),
        check: () => "crc",
        apply: (src, patch) => applyBps(src, patch)
    });
})(typeof module !== "undefined" && module.exports ? require("../noyau.js") : self.GrimoirePatcher);
