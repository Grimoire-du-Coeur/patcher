/**
 * Fabrique de petits patchs pour les tests. Toutes les données sont inventées par un PRNG.
 * Node : require(). Navigateur : <script> classique, après src/noyau.js, puis self.Fabrique.
 * Les fabriques prennent et rendent des Uint8Array ; elles ne modifient jamais leurs entrées.
 */
(function (root) {
    // Le CRC32 vient de la bibliothèque, lu au moment de l'appel.
    function crc32(octets, debut, fin) {
        const P = (typeof module !== "undefined" && module.exports)
            ? require("../../src/noyau.js")
            : root.GrimoirePatcher;
        return P.crc32(octets, debut, fin);
    }

    // ---------- Hasard reproductible ----------
    // alea(graine) -> r : r() dans [0,1[ (mulberry32) ; r.entier(min, max) bornes comprises ;
    // r.octets(n) -> Uint8Array ; r.choix(tableau).
    function alea(graine) {
        let a = graine >>> 0;
        const r = function () {
            a = (a + 0x6D2B79F5) >>> 0;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
        r.entier = (min, max) => min + Math.floor(r() * (max - min + 1));
        r.octets = (n) => {
            const b = new Uint8Array(n);
            for (let i = 0; i < n; i++) b[i] = (r() * 256) | 0;
            return b;
        };
        r.choix = (tableau) => tableau[Math.floor(r() * tableau.length)];
        return r;
    }

    // paire(r, { taille = 512, tailleCible = taille, modifs = 6 }) -> { source, cible }
    // La cible est la source redimensionnée puis modifiée par zones (dont des répétitions).
    function paire(r, options) {
        const o = options || {};
        const taille = o.taille === undefined ? 512 : o.taille;
        const tailleCible = o.tailleCible === undefined ? taille : o.tailleCible;
        const modifs = o.modifs === undefined ? 6 : o.modifs;
        const source = r.octets(taille);
        const cible = new Uint8Array(tailleCible);
        cible.set(source.subarray(0, Math.min(taille, tailleCible)));
        if (tailleCible > taille) cible.set(r.octets(tailleCible - taille), taille);
        for (let m = 0; m < modifs && tailleCible > 0; m++) {
            const debut = r.entier(0, tailleCible - 1);
            const n = Math.min(r.entier(1, 40), tailleCible - debut);
            if (r() < 0.3) cible.fill(r.entier(0, 255), debut, debut + n);
            else cible.set(r.octets(n), debut);
        }
        return { source, cible };
    }

    // ---------- Octets ----------
    // texte(chaine) -> Uint8Array (un octet par caractère).
    function texte(chaine) {
        return Uint8Array.from(chaine, (c) => c.charCodeAt(0) & 0xFF);
    }

    // concat(...morceaux) -> Uint8Array ; un morceau est un Uint8Array ou un tableau d'octets.
    function concat(...morceaux) {
        let n = 0;
        for (const m of morceaux) n += m.length;
        const out = new Uint8Array(n);
        let pos = 0;
        for (const m of morceaux) {
            out.set(m, pos);
            pos += m.length;
        }
        return out;
    }

    // u32le(n) / u32be(n) -> 4 octets ; u16be(n) -> 2 octets ; u24be(n) -> 3 octets.
    const u32le = (n) => [n & 0xFF, (n >>> 8) & 0xFF, (n >>> 16) & 0xFF, (n >>> 24) & 0xFF];
    const u32be = (n) => u32le(n).reverse();
    const u16be = (n) => [(n >>> 8) & 0xFF, n & 0xFF];
    const u24be = (n) => [(n >>> 16) & 0xFF, (n >>> 8) & 0xFF, n & 0xFF];

    // differences(source, cible, max = 0xFFFF) -> [{ offset, data }] : zones de la cible
    // qui diffèrent de la source (au-delà de la source, comparée à zéro ; le dernier
    // octet d'une cible plus longue est toujours inclus, pour qu'elle ait sa taille).
    function differences(source, cible, max) {
        const limite = max || 0xFFFF;
        const differe = (i) => cible[i] !== (source[i] || 0) ||
            (i === cible.length - 1 && cible.length > source.length);
        const zones = [];
        let i = 0;
        while (i < cible.length) {
            if (!differe(i)) { i++; continue; }
            let j = i + 1;
            while (j < cible.length && j - i < limite && differe(j)) j++;
            zones.push({ offset: i, data: cible.slice(i, j) });
            i = j;
        }
        return zones;
    }

    // ---------- IPS ----------
    // ips(enregistrements, troncature?) -> patch. Enregistrement : { offset, data }
    // ou RLE { offset, longueur, valeur }. troncature : taille finale écrite après EOF.
    function ips(enregistrements, troncature) {
        const m = [texte("PATCH")];
        for (const e of enregistrements) {
            if (e.data) m.push(u24be(e.offset), u16be(e.data.length), e.data);
            else m.push(u24be(e.offset), u16be(0), u16be(e.longueur), [e.valeur]);
        }
        m.push(texte("EOF"));
        if (troncature !== undefined) m.push(u24be(troncature));
        return concat(...m);
    }

    // ---------- BPS et UPS ----------
    // nombre(n) -> entier de longueur variable de byuu (BPS et UPS).
    function nombre(n) {
        const out = [];
        for (;;) {
            const x = n % 128;
            n = Math.floor(n / 128);
            if (n === 0) {
                out.push(0x80 | x);
                return out;
            }
            out.push(x);
            n--;
        }
    }

    // signer(corps) -> corps suivi de son CRC32 (dernier champ des patchs BPS et UPS).
    function signer(corps) {
        return concat(corps, u32le(crc32(corps)));
    }

    // bps({ source, cible, actions?, meta? }) -> patch. Actions, dans l'ordre de la cible :
    // { type: "sourceRead", longueur } | { type: "targetRead", data }
    // | { type: "sourceCopy", offset, longueur } | { type: "targetCopy", offset, longueur }
    // (offset absolu). Sans actions : sourceRead et targetRead tirés de la comparaison.
    // Les trois CRC32 sont calculés ; les actions doivent produire la cible.
    function bps({ source, cible, actions, meta }) {
        const liste = actions || actionsBps(source, cible);
        const donnees = meta || new Uint8Array(0);
        const m = [texte("BPS1"), nombre(source.length), nombre(cible.length), nombre(donnees.length), donnees];
        const types = ["sourceRead", "targetRead", "sourceCopy", "targetCopy"];
        const relatif = { sourceCopy: 0, targetCopy: 0 };
        for (const a of liste) {
            const cmd = types.indexOf(a.type);
            const longueur = a.type === "targetRead" ? a.data.length : a.longueur;
            m.push(nombre((longueur - 1) * 4 + cmd));
            if (cmd === 1) m.push(a.data);
            if (cmd >= 2) {
                const d = a.offset - relatif[a.type];
                m.push(nombre(Math.abs(d) * 2 + (d < 0 ? 1 : 0)));
                relatif[a.type] = a.offset + longueur;
            }
        }
        m.push(u32le(crc32(source)), u32le(crc32(cible)));
        return signer(concat(...m));
    }

    function actionsBps(source, cible) {
        const actions = [];
        let i = 0;
        while (i < cible.length) {
            const pareil = i < source.length && source[i] === cible[i];
            let j = i + 1;
            while (j < cible.length && (j < source.length && source[j] === cible[j]) === pareil) j++;
            actions.push(pareil ? { type: "sourceRead", longueur: j - i } : { type: "targetRead", data: cible.slice(i, j) });
            i = j;
        }
        return actions;
    }

    // ups({ source, cible }) -> patch (XOR par blocs, les trois CRC32 calculés).
    function ups({ source, cible }) {
        const m = [texte("UPS1"), nombre(source.length), nombre(cible.length)];
        const n = Math.max(source.length, cible.length);
        const xor = (i) => (source[i] || 0) ^ (cible[i] || 0);
        let fin = 0; // position qui suit le zéro du bloc précédent
        let i = 0;
        while (i < n) {
            if (!xor(i)) { i++; continue; }
            const bloc = [];
            let j = i;
            while (j < n && xor(j)) bloc.push(xor(j++));
            bloc.push(0);
            m.push(nombre(i - fin), bloc);
            fin = j + 1;
            i = j + 1;
        }
        m.push(u32le(crc32(source)), u32le(crc32(cible)));
        return signer(concat(...m));
    }

    // ---------- PPF ----------
    // ppf({ version: 1|2|3, blocs: [{ offset, data, ancien? }], source?, blockCheck?,
    //       typeImage = 0, annulation?, diz?, description? }) -> patch.
    // data : 255 octets au plus. Version 2 : source obligatoire (taille et bloc de contrôle).
    // Version 3 : offsets sur 64 bits ; blockCheck prend 1024 octets de la source à
    // 0x9320 (0x80A0 si typeImage vaut 1) ; annulation ajoute les octets d'origine (ancien).
    // Une source trop courte pour le bloc de contrôle donne un bloc complété par des zéros.
    function ppf(options) {
        const { version, blocs, source, blockCheck, annulation, diz } = options;
        const typeImage = options.typeImage || 0;
        const description = new Uint8Array(50).fill(32);
        description.set(texte((options.description || "essai").slice(0, 50)));
        const controle = (at) => {
            const b = new Uint8Array(1024);
            if (source) b.set(source.subarray(at, at + 1024));
            return b;
        };
        const m = [texte("PPF" + version + "0"), [version - 1], description];
        if (version === 2) m.push(u32le(source.length), controle(0x9320));
        if (version === 3) {
            m.push([typeImage, blockCheck ? 1 : 0, annulation ? 1 : 0, 0]);
            if (blockCheck) m.push(controle(typeImage === 1 ? 0x80A0 : 0x9320));
        }
        for (const b of blocs) {
            m.push(u32le(b.offset % 4294967296));
            if (version === 3) m.push(u32le(Math.floor(b.offset / 4294967296)));
            m.push([b.data.length], b.data);
            if (version === 3 && annulation) m.push(b.ancien || new Uint8Array(b.data.length));
        }
        if (diz !== undefined) {
            m.push(texte("@BEGIN_FILE_ID.DIZ"), texte(diz), texte("@END_FILE_ID.DIZ"));
            m.push(version === 2 ? u32le(diz.length) : [diz.length & 0xFF, (diz.length >> 8) & 0xFF]);
        }
        return concat(...m);
    }

    // ---------- APS (GBA) ----------
    // apsGba({ tailleSource, tailleCible, blocs: [{ offset, xor }] }) -> patch "APS1".
    // xor : 65536 octets au plus (complétés par des zéros). Les CRC16 valent zéro.
    function apsGba({ tailleSource, tailleCible, blocs }) {
        const m = [texte("APS1"), u32le(tailleSource), u32le(tailleCible)];
        for (const b of blocs) {
            const xor = new Uint8Array(0x10000);
            xor.set(b.xor);
            m.push(u32le(b.offset), [0, 0, 0, 0], xor);
        }
        return concat(...m);
    }

    // blocsApsGba(source, cible) -> blocs alignés sur 64 Kio, pour apsGba().
    function blocsApsGba(source, cible) {
        const blocs = [];
        for (let offset = 0; offset < cible.length; offset += 0x10000) {
            const n = Math.min(0x10000, cible.length - offset);
            const xor = new Uint8Array(n);
            let utile = false;
            for (let i = 0; i < n; i++) {
                xor[i] = (source[offset + i] || 0) ^ cible[offset + i];
                if (xor[i]) utile = true;
            }
            if (utile) blocs.push({ offset, xor });
        }
        return blocs;
    }

    // ---------- APS (N64) ----------
    // apsN64({ tailleCible, enregistrements, n64 = false, methode = 0, description? }) -> patch "APS10".
    // Enregistrement : { offset, data } (1 à 255 octets) ou RLE { offset, longueur, valeur }.
    // n64 : ajoute l'en-tête cartouche de 18 octets (type 1).
    function apsN64(options) {
        const description = new Uint8Array(50);
        description.set(texte((options.description || "essai").slice(0, 50)));
        const m = [texte("APS10"), [options.n64 ? 1 : 0, options.methode || 0], description];
        if (options.n64) m.push([0], texte("NZZ"), [0x45], [1, 2, 3, 4, 5, 6, 7, 8], [0, 0, 0, 0, 0]);
        m.push(u32le(options.tailleCible));
        for (const e of options.enregistrements) {
            if (e.data) m.push(u32le(e.offset), [e.data.length], e.data);
            else m.push(u32le(e.offset), [0, e.valeur, e.longueur]);
        }
        return concat(...m);
    }

    // ---------- VCDIFF (xdelta3) ----------
    // entierVcdiff(n) -> entier en base 128, poids fort d'abord (RFC 3284).
    function entierVcdiff(n) {
        const out = [n % 128];
        n = Math.floor(n / 128);
        while (n > 0) {
            out.unshift(0x80 | (n % 128));
            n = Math.floor(n / 128);
        }
        return out;
    }

    // adler32(octets) -> somme de contrôle d'une fenêtre VCDIFF.
    function adler32(octets) {
        let a = 1, b = 0;
        for (let i = 0; i < octets.length; i++) {
            a = (a + octets[i]) % 65521;
            b = (b + a) % 65521;
        }
        return ((b * 65536) + a) >>> 0;
    }

    // xzOuvert(donnees) -> flux xz laissé ouvert (en-tête, bloc, morceaux LZMA2 non
    // compressés, sans fin de flux) : la forme que xdelta3 attend d'une section lzma.
    function xzOuvert(donnees) {
        const drapeaux = [0, 0];
        const bloc = [2, 0, 0x21, 1, 0x16, 0, 0, 0];
        const m = [[0xFD, 0x37, 0x7A, 0x58, 0x5A, 0x00], drapeaux, u32le(crc32(Uint8Array.from(drapeaux))),
            bloc, u32le(crc32(Uint8Array.from(bloc)))];
        for (let pos = 0; pos < donnees.length; pos += 0x10000) {
            const morceau = donnees.subarray(pos, pos + 0x10000);
            m.push([pos === 0 ? 1 : 2], u16be(morceau.length - 1), morceau);
        }
        return concat(...m);
    }

    // fenetreVcdiff(source, cible) -> fenêtre pour vcdiff() : COPY des zones communes à la
    // même position, RUN des répétitions, ADD du reste. Le segment source est la source entière.
    function fenetreVcdiff(source, cible) {
        const donnees = [], instructions = [], adresses = [];
        const commun = (i) => {
            let n = 0;
            while (i + n < cible.length && i + n < source.length && source[i + n] === cible[i + n]) n++;
            return n;
        };
        const repete = (i) => {
            let n = 1;
            while (i + n < cible.length && cible[i + n] === cible[i]) n++;
            return n;
        };
        let ajout = 0; // début de la zone ADD en cours
        const vider = (fin) => {
            if (fin === ajout) return;
            instructions.push(1, ...entierVcdiff(fin - ajout));
            for (let k = ajout; k < fin; k++) donnees.push(cible[k]);
        };
        let i = 0;
        while (i < cible.length) {
            const c = commun(i);
            const n = c >= 4 ? c : repete(i);
            if (c >= 4) {
                vider(i);
                instructions.push(19, ...entierVcdiff(n));
                adresses.push(...entierVcdiff(i));
            } else if (n >= 8) {
                vider(i);
                instructions.push(0, ...entierVcdiff(n));
                donnees.push(cible[i]);
            } else {
                i++;
                continue;
            }
            i += n;
            ajout = i;
        }
        vider(cible.length);
        return {
            source: source.length ? { longueur: source.length, position: 0 } : undefined,
            cible,
            donnees: Uint8Array.from(donnees),
            instructions: Uint8Array.from(instructions),
            adresses: Uint8Array.from(adresses)
        };
    }

    // vcdiff({ fenetres, secondaire?, lzma?, adler = true, entete? }) -> patch.
    // fenetres : résultats de fenetreVcdiff(). secondaire : identifiant annoncé dans l'en-tête
    // (1 djw, 2 lzma, 16 fgk). lzma : compresse la section de données en xz ouvert
    // (une seule fenêtre ; impose secondaire = 2). entete : octets d'en-tête applicatif.
    function vcdiff(options) {
        const { fenetres, lzma, entete } = options;
        const secondaire = lzma ? 2 : options.secondaire;
        const adler = options.adler !== false;
        const indicateur = (secondaire !== undefined ? 1 : 0) | (entete ? 4 : 0);
        const m = [[0xD6, 0xC3, 0xC4, 0x00, indicateur]];
        if (secondaire !== undefined) m.push([secondaire]);
        if (entete) m.push(entierVcdiff(entete.length), entete);
        for (const f of fenetres) {
            const compresse = lzma && f.donnees.length > 0;
            const donnees = compresse ? concat(entierVcdiff(f.donnees.length), xzOuvert(f.donnees)) : f.donnees;
            const corps = concat(
                entierVcdiff(f.cible.length), [compresse ? 1 : 0],
                entierVcdiff(donnees.length), entierVcdiff(f.instructions.length), entierVcdiff(f.adresses.length),
                adler ? u32be(adler32(f.cible)) : [],
                donnees, f.instructions, f.adresses);
            m.push([(f.source ? 1 : 0) | (adler ? 4 : 0)]);
            if (f.source) m.push(entierVcdiff(f.source.longueur), entierVcdiff(f.source.position));
            m.push(entierVcdiff(corps.length), corps);
        }
        return concat(...m);
    }

    const api = {
        alea, paire, texte, concat, u32le, u32be, u16be, u24be, differences,
        ips, nombre, signer, bps, ups, ppf, apsGba, blocsApsGba, apsN64,
        entierVcdiff, adler32, xzOuvert, fenetreVcdiff, vcdiff
    };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.Fabrique = api;
})(typeof self !== "undefined" ? self : globalThis);
