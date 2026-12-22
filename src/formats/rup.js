/**
 * Format RUP (NINJA 2.0). Se charge après src/noyau.js (<script> ou require()).
 *
 * Sources : le texte d'origine de la spécification (Sobodash) n'a pas pu être lu.
 * Écrit d'après le module RUP de RomPatcher.js, recoupé avec un résumé de la
 * spécification (wiki d'UniPatcher) et avec LibRUP (de Paul Kratt, traduite du code
 * PHP de Sobodash).
 *
 * Écarts entre ces sources, et choix suivi :
 * - En-tête : 0x800 octets (RomPatcher.js, LibRUP, somme des champs), et non 1024 (résumé).
 * - MD5 et ROM typées : LibRUP retire l'en-tête ou change l'ordre des octets avant le
 *   MD5 ; RomPatcher.js prend le fichier entier. Suivi : fichier entier, sans conversion.
 *   Un patch typé fait sur une ROM convertie est donc refusé (rupType) pour un fichier
 *   à en-tête, entrelacé ou d'un autre ordre d'octets.
 * - Type 2 : FDS (RomPatcher.js), sans traitement dans LibRUP. Sert au message seulement.
 * - Sans fin 0x00 : LibRUP l'accepte, RomPatcher.js perd le dernier fichier. Ici : refusé.
 * - 0x02 avant 0x01, marqueur ou longueur de débordement incohérents avec les tailles,
 *   en-tête trop court : non vérifiés par RomPatcher.js. Ici : refusés.
 * - Entiers : 4 octets en pratique dans RomPatcher.js. Ici : 8 au plus, jusqu'à 2^53 - 1.
 * - Longueur du débordement : entier variable (RomPatcher.js, résumé) ; l'octet unique
 *   lu dans LibRUP est sans doute le compte de cet entier (non vérifié).
 * - LibRUP attend des noms commençant par « / ». Ici : le nom est rendu tel quel.
 * - Encodage 0 : « page de code du système » (résumé). Ici, limite connue : lu en
 *   Latin-1, comme toute valeur autre que 1 (un patch Shift-JIS ou CP1252 peut donc
 *   montrer de mauvais caractères). Le nom de fichier suit la même règle, ce qu'aucune
 *   source ne confirme.
 * - Bloc XOR dépassant la plus grande taille : accepté par RomPatcher.js (les octets
 *   absents y valent 0). Ici : refusé.
 * - Aucun MD5 ne correspond : LibRUP continue. Ici, comme RomPatcher.js : refusé.
 * - « \n » (deux caractères) dans la description : changé en saut de ligne, comme
 *   RomPatcher.js ; le résumé dit seulement que les sauts de ligne sont « marqués ».
 * - Positions absolues (LibRUP, RomPatcher.js) et zéro codé « 00 » sans autre octet
 *   (RomPatcher.js) : non précisés par le résumé, qui découpe aussi la signature en
 *   « NINJA » puis « 2 » (mêmes octets).
 * Les octets placés après la fin 0x00 sont ignorés.
 */
(function (P) {
    const { PatchError, pasUnPatch, badPatch } = P;
    const { hasMagic, checkSize, t } = P.outils;

    // ---------- MD5 (RFC 1321) ----------
    const MD5_S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
    const MD5_K = new Int32Array(64);
    for (let i = 0; i < 64; i++) MD5_K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;

    function md5(octets) {
        const etat = new Int32Array([0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476]);
        const mots = new Int32Array(16);

        function bloc(buf, p) {
            for (let i = 0; i < 16; i++, p += 4) {
                mots[i] = buf[p] | (buf[p + 1] << 8) | (buf[p + 2] << 16) | (buf[p + 3] << 24);
            }
            let a = etat[0], b = etat[1], c = etat[2], d = etat[3];
            for (let i = 0; i < 64; i++) {
                let f, g;
                if (i < 16) {
                    f = (b & c) | (~b & d);
                    g = i;
                } else if (i < 32) {
                    f = (d & b) | (~d & c);
                    g = (5 * i + 1) & 15;
                } else if (i < 48) {
                    f = b ^ c ^ d;
                    g = (3 * i + 5) & 15;
                } else {
                    f = c ^ (b | ~d);
                    g = (7 * i) & 15;
                }
                const x = (a + f + MD5_K[i] + mots[g]) | 0;
                const s = MD5_S[((i >> 4) << 2) | (i & 3)];
                a = d;
                d = c;
                c = b;
                b = (b + ((x << s) | (x >>> (32 - s)))) | 0;
            }
            etat[0] += a;
            etat[1] += b;
            etat[2] += c;
            etat[3] += d;
        }

        const n = octets.length;
        const entiers = n - (n % 64);
        for (let p = 0; p < entiers; p += 64) bloc(octets, p);

        // Seule la fin est recopiée, puis complétée (0x80, zéros, longueur en bits).
        const reste = n - entiers;
        const fin = new Uint8Array(reste < 56 ? 64 : 128);
        fin.set(octets.subarray(entiers));
        fin[reste] = 0x80;
        const bas = (n % 0x20000000) * 8;
        const haut = Math.floor(n / 0x20000000);
        for (let i = 0; i < 4; i++) {
            fin[fin.length - 8 + i] = bas >>> (8 * i);
            fin[fin.length - 4 + i] = haut >>> (8 * i);
        }
        for (let p = 0; p < fin.length; p += 64) bloc(fin, p);

        let hex = "";
        for (let i = 0; i < 16; i++) {
            hex += ((etat[i >> 2] >>> (8 * (i & 3))) & 0xFF).toString(16).padStart(2, "0");
        }
        return hex;
    }

    // ---------- RUP ----------
    const ENTETE = 0x800;
    const TYPES = ["RAW", "NES", "FDS", "SNES", "N64", "GB", "SMS", "Mega Drive", "PC Engine", "Lynx"];
    const CHAMPS = [
        ["auteur", 84], ["version", 11], ["titre", 256], ["genre", 48],
        ["langue", 48], ["date", 8], ["site", 512], ["description", 1074]
    ];

    // Texte coupé au premier NUL : UTF-8 si encodage vaut 1, sinon un caractère par octet.
    function texte(octets, encodage) {
        const nul = octets.indexOf(0);
        const utile = nul < 0 ? octets : octets.subarray(0, nul);
        if (encodage === 1) return new TextDecoder("utf-8").decode(utile);
        let s = "";
        for (let i = 0; i < utile.length; i++) s += String.fromCharCode(utile[i]);
        return s;
    }

    // Lit tout le patch. Les données XOR et le débordement restent repérés par leur position.
    function lireRup(patch) {
        if (!hasMagic(patch, "NINJA2")) throw pasUnPatch("RUP");
        if (patch.length < ENTETE) throw badPatch("RUP");

        const info = { encodage: patch[6] };
        let pos = 7;
        for (const [nom, largeur] of CHAMPS) {
            info[nom] = texte(patch.subarray(pos, pos + largeur), info.encodage);
            pos += largeur;
        }
        info.description = info.description.replace(/\\n/g, "\n");

        // Avance de n octets après avoir vérifié qu'ils existent ; rend la position de départ.
        function prendre(n) {
            if (n > patch.length - pos) throw badPatch("RUP");
            const debut = pos;
            pos += n;
            return debut;
        }
        function octet() {
            return patch[prendre(1)];
        }
        function suite(n) {
            const debut = prendre(n);
            return patch.subarray(debut, pos);
        }
        // Entier variable : un octet de compte, puis les octets du poids faible au fort.
        function entier() {
            const n = octet();
            if (n > 8) throw badPatch("RUP");
            let v = 0, poids = 1;
            for (let i = 0; i < n; i++, poids *= 256) v += octet() * poids;
            if (v > Number.MAX_SAFE_INTEGER) throw badPatch("RUP");
            return v;
        }
        function empreinte() {
            let hex = "";
            for (const o of suite(16)) hex += o.toString(16).padStart(2, "0");
            return hex;
        }

        const fichiers = [];
        let courant = null;
        for (;;) {
            const commande = octet(); // lève si la fin 0x00 manque
            if (commande === 0x00) break;
            if (commande === 0x01) {
                const nom = texte(suite(entier()), info.encodage);
                const type = octet();
                const tailleSource = entier();
                const tailleCible = entier();
                const md5Source = empreinte();
                const md5Cible = empreinte();
                courant = {
                    nom, type, tailleSource, tailleCible, md5Source, md5Cible,
                    mode: "", debordement: 0, longueur: 0, blocs: []
                };
                if (tailleSource !== tailleCible) {
                    courant.mode = String.fromCharCode(octet());
                    if (courant.mode !== (tailleSource > tailleCible ? "M" : "A")) throw badPatch("RUP");
                    courant.longueur = entier();
                    if (courant.longueur !== Math.abs(tailleSource - tailleCible)) throw badPatch("RUP");
                    courant.debordement = prendre(courant.longueur);
                }
                fichiers.push(courant);
            } else if (commande === 0x02 && courant) {
                const offset = entier();
                const longueur = entier();
                if (offset + longueur > Math.max(courant.tailleSource, courant.tailleCible)) {
                    throw badPatch("RUP");
                }
                courant.blocs.push({ offset, longueur, debut: prendre(longueur) });
            } else {
                throw badPatch("RUP");
            }
        }
        if (!fichiers.length) throw badPatch("RUP");
        return { info, fichiers };
    }

    function rupInfo(patch) {
        const { info, fichiers } = lireRup(patch);
        info.fichiers = fichiers.map(({ nom, type, tailleSource, tailleCible, md5Source, md5Cible }) =>
            ({ nom, type, tailleSource, tailleCible, md5Source, md5Cible }));
        return info;
    }

    function applyRup(src, patch) {
        const { fichiers } = lireRup(patch);
        const found = md5(src);

        // Un patch RUP marche dans les deux sens : l'aller est cherché d'abord.
        let f = fichiers.find((e) => e.tailleSource === src.length && e.md5Source === found);
        const aller = f !== undefined;
        if (!aller) f = fichiers.find((e) => e.tailleCible === src.length && e.md5Cible === found);
        if (!f) {
            const type = fichiers.find((e) => e.type !== 0);
            if (type) throw new PatchError(t("rupType", TYPES[type.type] || String(type.type), found));
            if (fichiers.length > 1) throw new PatchError(t("rupFichiers", fichiers.length, found));
            throw new PatchError(t("md5Mismatch", fichiers[0].md5Source, found));
        }

        const taille = Math.max(f.tailleSource, f.tailleCible);
        checkSize(taille, src, "RUP");
        const out = new Uint8Array(taille);
        out.set(src);
        for (const { offset, longueur, debut } of f.blocs) {
            for (let i = 0; i < longueur; i++) out[offset + i] ^= patch[debut + i];
        }

        // Le débordement (stocké XOR 0xFF) rend la partie qui n'existe que du côté le plus grand.
        if (f.mode === (aller ? "A" : "M")) {
            const base = Math.min(f.tailleSource, f.tailleCible);
            for (let i = 0; i < f.longueur; i++) out[base + i] = patch[f.debordement + i] ^ 0xFF;
        }

        const result = out.slice(0, aller ? f.tailleCible : f.tailleSource);
        if (md5(result) !== (aller ? f.md5Cible : f.md5Source)) {
            throw new PatchError(t("outMd5"));
        }
        return result;
    }

    P.md5 = md5;
    P.rupInfo = rupInfo;
    P.applyRup = applyRup;
    P.declarer({
        name: "rup",
        label: "RUP",
        extensions: ["rup"],
        signature: (head) => hasMagic(head, "NINJA2"),
        check: () => "md5",
        apply: (src, patch) => applyRup(src, patch)
    });
})(typeof module !== "undefined" && module.exports ? require("../noyau.js") : self.GrimoirePatcher);
