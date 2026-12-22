/**
 * Format BDF / BSDIFF40 : trois blocs bzip2, décodés ici. Refusés : patch abîmé, tailles incohérentes, blocs « randomisés » (bzip2 0.9.0), octets en trop après un flux. Se charge après src/noyau.js.
 */
(function (P) {
    const { pasUnPatch, badPatch } = P;
    const { hasMagic, u32, checkSize } = P.outils;

    const abime = () => badPatch("BDF");

    // Allocation : un manque de mémoire devient une PatchError
    function allouer(taille) {
        try {
            return new Uint8Array(taille);
        } catch (e) {
            if (e instanceof RangeError) throw abime();
            throw e;
        }
    }

    // ---------- bzip2 ----------
    // CRC-32 de bzip2 : bit de poids fort en premier (différent de P.crc32)
    const CRC_BZ = (function () {
        const table = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = (n << 24) >>> 0;
            for (let k = 0; k < 8; k++) c = ((c & 0x80000000) ? ((c << 1) ^ 0x04C11DB7) : (c << 1)) >>> 0;
            table[n] = c;
        }
        return table;
    })();

    // Décode les flux bzip2 placés dans [debut, fin[ ; au plus max octets en sortie
    function decompresser(octets, debut, fin, max) {
        let pos = debut;
        let acc = 0, nbits = 0;
        let sortie = new Uint8Array(0);
        let long = 0;
        let ll = null, tt = null; // bloc et vecteur de la BWT inverse

        // n <= 24
        function lire(n) {
            while (nbits < n) {
                if (pos >= fin) throw abime();
                acc = ((acc << 8) | octets[pos++]) >>> 0;
                nbits += 8;
            }
            nbits -= n;
            return (acc >>> nbits) & ((1 << n) - 1);
        }
        const lire32 = () => lire(16) * 65536 + lire(16);

        // Doublement, sans jamais allouer à partir de max
        function agrandir(besoin) {
            if (besoin > max) throw abime();
            const n = allouer(Math.min(Math.max(besoin, sortie.length * 2, 4096), max));
            n.set(sortie.subarray(0, long));
            sortie = n;
        }

        // Table de Huffman canonique
        function table(longueurs) {
            const nb = new Int32Array(21);
            let plusLong = 0;
            for (const l of longueurs) {
                nb[l]++;
                if (l > plusLong) plusLong = l;
            }
            const rang = new Int32Array(21);
            for (let l = 1; l < 20; l++) rang[l + 1] = rang[l] + nb[l];
            const symboles = new Uint16Array(longueurs.length);
            for (let s = 0; s < longueurs.length; s++) symboles[rang[longueurs[s]]++] = s;
            return { nb, symboles, plusLong };
        }

        function symbole(h) {
            let code = 0, premier = 0, index = 0;
            for (let l = 1; l <= h.plusLong; l++) {
                code |= lire(1);
                const ecart = code - premier;
                if (ecart < 0) throw abime();
                if (ecart < h.nb[l]) return h.symboles[index + ecart];
                index += h.nb[l];
                premier = (premier + h.nb[l]) << 1;
                code <<= 1;
            }
            throw abime();
        }

        // Décode un bloc (après son nombre magique) et rend son CRC
        function bloc(limite) {
            const crcAnnonce = lire32();
            if (lire(1)) throw abime(); // bloc « randomisé »
            const origine = lire(24);

            // Octets utilisés : 16 groupes de 16
            const groupes = lire(16);
            const utilises = [];
            for (let i = 0; i < 16; i++) {
                if (!(groupes & (0x8000 >> i))) continue;
                const bits = lire(16);
                for (let j = 0; j < 16; j++) if (bits & (0x8000 >> j)) utilises.push(i * 16 + j);
            }
            if (!utilises.length) throw abime();

            const nTables = lire(3);
            if (nTables < 2 || nTables > 6) throw abime();
            const nSelecteurs = lire(15);
            if (nSelecteurs < 1 || nSelecteurs > 18002) throw abime();
            const selecteurs = new Uint8Array(nSelecteurs);
            const ordre = [0, 1, 2, 3, 4, 5];
            for (let i = 0; i < nSelecteurs; i++) {
                let j = 0;
                while (lire(1)) if (++j >= nTables) throw abime();
                const v = ordre[j];
                ordre.copyWithin(1, 0, j);
                ordre[0] = v;
                selecteurs[i] = v;
            }

            const nSymboles = utilises.length + 2;
            const tables = [];
            for (let g = 0; g < nTables; g++) {
                const longueurs = new Uint8Array(nSymboles);
                let l = lire(5);
                for (let s = 0; s < nSymboles; s++) {
                    for (;;) {
                        if (l < 1 || l > 20) throw abime();
                        if (!lire(1)) break;
                        l += lire(1) ? -1 : 1;
                    }
                    longueurs[s] = l;
                }
                tables.push(table(longueurs));
            }

            // Huffman, longueurs de répétition (RUNA/RUNB) et « move to front »
            const finBloc = utilises.length + 1;
            const mtf = Uint8Array.from(utilises);
            const comptes = new Int32Array(256);
            let n = 0, selecteur = 0, reste = 0, courante = null;
            let rep = 0, k = 0;
            for (;;) {
                if (!reste) {
                    if (selecteur >= nSelecteurs) throw abime();
                    courante = tables[selecteurs[selecteur++]];
                    reste = 50;
                }
                reste--;
                const s = symbole(courante);
                if (s <= 1) {
                    rep += (s + 1) << k;
                    k++;
                    if (rep > limite - n) throw abime();
                    continue;
                }
                if (rep) {
                    const b = mtf[0];
                    ll.fill(b, n, n + rep);
                    comptes[b] += rep;
                    n += rep;
                    rep = 0;
                    k = 0;
                }
                if (s === finBloc) break;
                const i = s - 1;
                const b = mtf[i];
                mtf.copyWithin(1, 0, i);
                mtf[0] = b;
                if (n >= limite) throw abime();
                ll[n++] = b;
                comptes[b]++;
            }
            if (!n || origine >= n) throw abime();

            // BWT inverse
            for (let i = 0, total = 0; i < 256; i++) {
                const c = comptes[i];
                comptes[i] = total;
                total += c;
            }
            for (let i = 0; i < n; i++) tt[comptes[ll[i]]++] = i;

            // Défait le premier RLE : après 4 octets égaux vient un nombre de répétitions
            let p = tt[origine];
            let precedent = -1, egaux = 0, crc = 0xFFFFFFFF;
            for (let i = 0; i < n; i++) {
                const b = ll[p];
                p = tt[p];
                let valeur = b, fois = 1;
                if (egaux === 4) {
                    valeur = precedent;
                    fois = b;
                    egaux = 0;
                } else if (b === precedent) {
                    egaux++;
                } else {
                    precedent = b;
                    egaux = 1;
                }
                if (long + fois > sortie.length) agrandir(long + fois);
                for (let j = 0; j < fois; j++) {
                    sortie[long++] = valeur;
                    crc = ((crc << 8) ^ CRC_BZ[(crc >>> 24) ^ valeur]) >>> 0;
                }
            }
            if ((~crc >>> 0) !== crcAnnonce) throw abime();
            return crcAnnonce;
        }

        // Flux mis bout à bout ; une plage vide donne un résultat vide
        while (pos < fin) {
            if (lire(24) !== 0x425A68) throw abime(); // « BZh »
            const niveau = lire(8) - 0x30;
            if (niveau < 1 || niveau > 9) throw abime();
            const limite = niveau * 100000;
            if (!ll || ll.length < limite) {
                ll = allouer(limite);
                tt = new Uint32Array(limite);
            }
            let combine = 0;
            for (;;) {
                const haut = lire(24), bas = lire(24);
                if (haut === 0x314159 && bas === 0x265359) {
                    combine = (((combine << 1) | (combine >>> 31)) ^ bloc(limite)) >>> 0;
                } else if (haut === 0x177245 && bas === 0x385090) {
                    if (lire32() !== combine) throw abime();
                    break;
                } else {
                    throw abime();
                }
            }
            nbits = 0; // le flux suivant commence sur un octet entier
        }
        return sortie.subarray(0, long);
    }

    function bunzip2(octets, max = Infinity) {
        return decompresser(octets, 0, octets.length, max);
    }

    // ---------- BDF (BSDIFF40) ----------
    // Entier de 8 octets, signe et valeur absolue, petit-boutiste
    function entier(b, o) {
        const haut = u32(b, o + 4);
        const v = (haut & 0x7FFFFFFF) * 4294967296 + u32(b, o);
        if (v > Number.MAX_SAFE_INTEGER) throw abime();
        return haut >= 0x80000000 ? -v : v;
    }

    function applyBdf(src, patch) {
        if (!hasMagic(patch, "BSDIFF40")) throw pasUnPatch("BDF");
        if (patch.length < 32) throw abime();
        const tailleCtrl = entier(patch, 8);
        const tailleDiff = entier(patch, 16);
        const taille = entier(patch, 24);
        const debutDiff = 32 + tailleCtrl;
        const debutExtra = debutDiff + tailleDiff;
        if (tailleCtrl < 0 || tailleDiff < 0 || taille < 0 || debutExtra > patch.length) throw abime();
        checkSize(taille, src, "BDF");

        // Au plus taille + 1 triplets de 24 octets
        const ctrl = decompresser(patch, 32, debutDiff, 24 * (taille + 1));
        if (ctrl.length % 24) throw abime();
        let total = 0, sommeDiff = 0, sommeExtra = 0;
        for (let o = 0; o < ctrl.length; o += 24) {
            const x = entier(ctrl, o), y = entier(ctrl, o + 8);
            entier(ctrl, o + 16);
            // Aucun triplet ne doit rester une fois la taille atteinte
            if (x < 0 || y < 0 || total === taille) throw abime();
            total += x + y;
            if (total > taille) throw abime();
            sommeDiff += x;
            sommeExtra += y;
        }
        if (total !== taille) throw abime();

        const diff = decompresser(patch, debutDiff, debutExtra, sommeDiff);
        if (diff.length !== sommeDiff) throw abime();
        const extra = decompresser(patch, debutExtra, patch.length, sommeExtra);
        if (extra.length !== sommeExtra) throw abime();

        const out = allouer(taille);
        let n = 0, d = 0, e = 0, ancien = 0;
        for (let o = 0; o < ctrl.length; o += 24) {
            const x = entier(ctrl, o), y = entier(ctrl, o + 8), z = entier(ctrl, o + 16);
            for (let i = 0; i < x; i++) {
                const j = ancien + i;
                // Hors de la source (recul compris) : l'octet de différence seul
                out[n + i] = diff[d + i] + (j >= 0 && j < src.length ? src[j] : 0);
            }
            n += x;
            d += x;
            out.set(extra.subarray(e, e + y), n);
            n += y;
            e += y;
            ancien += x + z;
            if (!Number.isSafeInteger(ancien)) throw abime();
        }
        return out;
    }

    P.bunzip2 = bunzip2;
    P.applyBdf = applyBdf;
    P.declarer({
        name: "bdf",
        label: "BDF",
        extensions: ["bdf", "bsdiff"],
        signature: (head) => hasMagic(head, "BSDIFF40"),
        check: () => "aucun",
        apply: (src, patch) => applyBdf(src, patch)
    });
})(typeof module !== "undefined" && module.exports ? require("../noyau.js") : self.GrimoirePatcher);
