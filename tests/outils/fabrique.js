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

    // ---------- bzip2 et BDF (BSDIFF40) ----------
    // CRC-32 de bzip2 : bit de poids fort en premier, polynôme 0x04C11DB7.
    function crcBzip2(octets) {
        let c = 0xFFFFFFFF;
        for (const b of octets) {
            c = (c ^ (b << 24)) >>> 0;
            for (let k = 0; k < 8; k++) c = ((c & 0x80000000) ? ((c << 1) ^ 0x04C11DB7) : (c << 1)) >>> 0;
        }
        return (~c) >>> 0;
    }

    // Premier RLE de bzip2 : 4 octets égaux sont suivis du nombre de répétitions (0 à 251).
    function rleBzip2(octets) {
        const out = [];
        for (let i = 0; i < octets.length;) {
            let n = 1;
            while (n < 255 && i + n < octets.length && octets[i + n] === octets[i]) n++;
            for (let k = 0; k < Math.min(n, 4); k++) out.push(octets[i]);
            if (n >= 4) out.push(n - 4);
            i += n;
        }
        return out;
    }

    // bzip2(octets, { niveau = 9 }) -> un flux d'un seul bloc, pour de petites entrées
    // (erreur au-delà d'un bloc). Deux tables de Huffman égales, à longueur de code fixe.
    function bzip2(octets, options) {
        const niveau = (options && options.niveau) || 9;
        const sortie = [];
        let acc = 0, nbits = 0;
        const ecrire = (n, v) => { // n <= 24
            acc = ((acc << n) | v) >>> 0;
            nbits += n;
            while (nbits >= 8) {
                nbits -= 8;
                sortie.push((acc >>> nbits) & 0xFF);
            }
            acc &= (1 << nbits) - 1;
        };
        const ecrire32 = (v) => { ecrire(16, v >>> 16); ecrire(16, v & 0xFFFF); };
        const fin = (crc) => {
            ecrire(24, 0x177245);
            ecrire(24, 0x385090);
            ecrire32(crc);
            if (nbits) ecrire(8 - nbits, 0);
            return Uint8Array.from(sortie);
        };
        for (const c of texte("BZh" + niveau)) ecrire(8, c);
        if (!octets.length) return fin(0);

        const bloc = rleBzip2(octets);
        const n = bloc.length;
        if (n > niveau * 100000 - 19) throw new RangeError("bzip2 : plus d'un bloc");

        // Transformée de Burrows-Wheeler : tri des rotations
        const rotations = Array.from({ length: n }, (_, i) => i);
        rotations.sort((a, b) => {
            for (let k = 0; k < n; k++) {
                const d = bloc[(a + k) % n] - bloc[(b + k) % n];
                if (d) return d;
            }
            return 0;
        });

        // « Move to front », puis répétitions de zéros écrites avec RUNA (0) et RUNB (1)
        const utilises = [...new Set(bloc)].sort((a, b) => a - b);
        const finBloc = utilises.length + 1;
        const ordre = utilises.slice();
        const symboles = [];
        let zeros = 0;
        const viderZeros = () => {
            while (zeros > 0) {
                const s = zeros % 2 ? 0 : 1;
                symboles.push(s);
                zeros = (zeros - s - 1) / 2;
            }
        };
        for (const debut of rotations) {
            const octet = bloc[(debut + n - 1) % n];
            const i = ordre.indexOf(octet);
            if (!i) { zeros++; continue; }
            viderZeros();
            symboles.push(i + 1);
            ordre.splice(i, 1);
            ordre.unshift(octet);
        }
        viderZeros();
        symboles.push(finBloc);

        const crc = crcBzip2(octets);
        ecrire(24, 0x314159);
        ecrire(24, 0x265359);
        ecrire32(crc);
        ecrire(1, 0); // bloc non « randomisé »
        ecrire(24, rotations.indexOf(0));

        // Octets utilisés : 16 groupes de 16
        const bits = new Array(16).fill(0);
        for (const b of utilises) bits[b >> 4] |= 0x8000 >> (b & 15);
        ecrire(16, bits.reduce((g, v, i) => g | (v ? 0x8000 >> i : 0), 0));
        for (const v of bits) if (v) ecrire(16, v);

        const nSelecteurs = Math.ceil(symboles.length / 50);
        ecrire(3, 2);
        ecrire(15, nSelecteurs);
        for (let i = 0; i < nSelecteurs; i++) ecrire(1, 0);
        const longueur = Math.ceil(Math.log2(finBloc + 1));
        for (let t = 0; t < 2; t++) {
            ecrire(5, longueur);
            for (let s = 0; s <= finBloc; s++) ecrire(1, 0);
        }
        for (const s of symboles) ecrire(longueur, s);
        return fin(crc); // un seul bloc : le CRC du flux est celui du bloc
    }

    // entier64(n) -> 8 octets petit-boutistes, signe et valeur absolue (signe : bit de poids fort).
    function entier64(n) {
        const out = new Uint8Array(8);
        let v = Math.abs(n);
        for (let i = 0; i < 8; i++) {
            out[i] = v % 256;
            v = Math.floor(v / 256);
        }
        if (n < 0) out[7] |= 0x80;
        return out;
    }

    // bdf({ source, cible, controle? }) -> patch BSDIFF40. controle : [{ diff, extra, saut }]
    // (longueurs, puis déplacement dans la source, négatif permis). Par défaut un seul triplet,
    // aucun si la cible est vide. Les octets de différence sont calculés depuis la source
    // (zéro hors de la source).
    function bdf({ source, cible, controle }) {
        const commun = Math.min(source.length, cible.length);
        const triplets = controle ||
            (cible.length ? [{ diff: commun, extra: cible.length - commun, saut: 0 }] : []);
        const ctrl = [], diff = [], extra = [];
        let n = 0, ancien = 0;
        for (const t of triplets) {
            ctrl.push(entier64(t.diff), entier64(t.extra), entier64(t.saut));
            for (let i = 0; i < t.diff; i++) diff.push((cible[n + i] - (source[ancien + i] || 0)) & 0xFF);
            n += t.diff;
            for (let i = 0; i < t.extra; i++) extra.push(cible[n + i]);
            n += t.extra;
            ancien += t.diff + t.saut;
        }
        const c = bzip2(concat(...ctrl));
        const d = bzip2(Uint8Array.from(diff));
        return concat(texte("BSDIFF40"), entier64(c.length), entier64(d.length), entier64(cible.length),
            c, d, bzip2(Uint8Array.from(extra)));
    }

    // ---------- RUP (NINJA 2.0) ----------
    // md5(octets) -> empreinte en hexadécimal minuscule. Celle de la bibliothèque. Node : le
    // format RUP est chargé à l'appel. Navigateur : src/formats/rup.js doit déjà l'être.
    function md5(octets) {
        if (typeof module !== "undefined" && module.exports) {
            const P = require("../../src/noyau.js");
            require("../../src/formats/rup.js");
            return P.md5(octets);
        }
        return root.GrimoirePatcher.md5(octets);
    }

    // vlv(n) -> entier variable RUP : un octet de compte, puis n du poids faible au fort.
    function vlv(n) {
        const out = [];
        while (n > 0) {
            out.push(n % 256);
            n = Math.floor(n / 256);
        }
        return [out.length, ...out];
    }

    // Largeurs des champs texte de l'en-tête, après la signature et l'octet d'encodage.
    const CHAMPS_RUP = [["auteur", 84], ["version", 11], ["titre", 256], ["genre", 48],
        ["langue", 48], ["date", 8], ["site", 512], ["description", 1074]];

    // En-tête de 0x800 octets. Encodage 1 : UTF-8, sinon un octet par caractère. Les sauts
    // de ligne de la description sont écrits en deux caractères « \n ».
    function enteteRup(entete) {
        const out = new Uint8Array(0x800);
        const encodage = entete.encodage || 0;
        out.set(texte("NINJA2"));
        out[6] = encodage;
        let pos = 7;
        for (const [nom, largeur] of CHAMPS_RUP) {
            let valeur = entete[nom] || "";
            if (nom === "description") valeur = valeur.replace(/\n/g, "\\n");
            const octets = encodage === 1 ? new TextEncoder().encode(valeur) : texte(valeur);
            out.set(octets.subarray(0, largeur), pos);
            pos += largeur;
        }
        return out;
    }

    // Octets d'une empreinte hexadécimale.
    const octetsHex = (hex) => Uint8Array.from(hex.match(/../g), (h) => parseInt(h, 16));

    // Entrée d'un fichier : commande 0x01, débordement, puis les blocs XOR (0x02).
    function fichierRup(f, encodage) {
        const { source, cible } = f;
        const commun = Math.min(source.length, cible.length);
        const tailleSource = f.tailleSource === undefined ? source.length : f.tailleSource;
        const tailleCible = f.tailleCible === undefined ? cible.length : f.tailleCible;
        const nom = encodage === 1 ? new TextEncoder().encode(f.nom || "") : texte(f.nom || "");
        const m = [[0x01], vlv(nom.length), nom, [f.type || 0], vlv(tailleSource), vlv(tailleCible),
            octetsHex(f.md5Source || md5(source)), octetsHex(f.md5Cible || md5(cible))];

        let surplus = f.surplus;
        if (surplus === undefined && source.length !== cible.length) {
            const grand = source.length > cible.length ? source : cible;
            surplus = { marqueur: source.length > cible.length ? "M" : "A", data: grand.subarray(commun) };
        }
        if (surplus) {
            const longueur = surplus.longueur === undefined ? surplus.data.length : surplus.longueur;
            m.push(texte(surplus.marqueur), vlv(longueur), surplus.data.map((v) => v ^ 0xFF));
        }

        let blocs = f.enregistrements;
        if (!blocs) {
            blocs = [];
            for (let i = 0; i < commun;) {
                if (source[i] === cible[i]) { i++; continue; }
                const data = [];
                const offset = i;
                for (; i < commun && source[i] !== cible[i]; i++) data.push(source[i] ^ cible[i]);
                blocs.push({ offset, data });
            }
        }
        for (const b of blocs) m.push([0x02], vlv(b.offset), vlv(b.data.length), b.data);
        return concat(...m);
    }

    // rup({ entete?, fichiers, fin = true }) -> patch.
    // entete : { encodage, auteur, version, titre, genre, langue, date, site, description }.
    // Fichier : { nom = "", type = 0, source, cible } ; par défaut les blocs couvrent les
    // différences de la partie commune et la fin du plus grand va dans le débordement.
    // Pour les patchs faux : enregistrements [{ offset, data (XOR) }], surplus
    // { marqueur, data (en clair), longueur? } ou null, tailleSource, tailleCible,
    // md5Source, md5Cible (hexadécimal). fin : false retire la commande 0x00.
    function rup({ entete = {}, fichiers, fin = true }) {
        return concat(enteteRup(entete), ...fichiers.map((f) => fichierRup(f, entete.encodage)),
            fin ? [0x00] : []);
    }

    const api = {
        md5, vlv, rup,
        bzip2, entier64, bdf,
        alea, paire, texte, concat, u32le, u32be, u16be, u24be, differences,
        ips, nombre, signer, bps, ups, ppf, apsGba, blocsApsGba, apsN64,
        entierVcdiff, adler32, xzOuvert, fenetreVcdiff, vcdiff
    };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.Fabrique = api;
})(typeof self !== "undefined" ? self : globalThis);
