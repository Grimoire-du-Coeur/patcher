/**
 * Format IPS. Se charge après src/noyau.js (<script> ou require()).
 */
(function (P) {
    const { pasUnPatch, badPatch } = P;
    const { hasMagic, grow } = P.outils;

    // ---------- IPS ----------
    function applyIps(src, patch) {
        if (!hasMagic(patch, "PATCH")) throw pasUnPatch("IPS");
        let pos = 5;
        const len = patch.length;
        let out = src.slice();
        let sawEof = false;

        while (pos < len) {
            if (pos + 3 <= len && patch[pos] === 0x45 && patch[pos + 1] === 0x4F && patch[pos + 2] === 0x46) {
                pos += 3;
                if (pos + 3 <= len) {
                    const trunc = (patch[pos] << 16) | (patch[pos + 1] << 8) | patch[pos + 2];
                    out = out.slice(0, trunc);
                }
                sawEof = true;
                break;
            }
            if (pos + 5 > len) throw badPatch("IPS");
            const off = (patch[pos] << 16) | (patch[pos + 1] << 8) | patch[pos + 2];
            const size = (patch[pos + 3] << 8) | patch[pos + 4];
            pos += 5;
            if (size === 0) {
                if (pos + 3 > len) throw badPatch("IPS");
                const rle = (patch[pos] << 8) | patch[pos + 1];
                const val = patch[pos + 2];
                pos += 3;
                out = grow(out, off + rle);
                out.fill(val, off, off + rle);
            } else {
                if (pos + size > len) throw badPatch("IPS");
                out = grow(out, off + size);
                out.set(patch.subarray(pos, pos + size), off);
                pos += size;
            }
        }
        if (!sawEof) throw badPatch("IPS");
        return out;
    }

    P.applyIps = applyIps;
    P.declarer({
        name: "ips",
        label: "IPS",
        extensions: ["ips"],
        signature: (head) => hasMagic(head, "PATCH"),
        check: () => "aucun",
        apply: (src, patch) => applyIps(src, patch)
    });
})(typeof module !== "undefined" && module.exports ? require("../noyau.js") : self.GrimoirePatcher);
