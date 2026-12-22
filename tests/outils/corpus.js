/**
 * Corpus reproductible de cas valides et abîmés (Node seulement).
 * corpus(graine) -> { ips, bps, ups, ppf, aps, xdelta } : tableaux de
 * { id, format, source, patch, fileName }. Même graine, mêmes octets.
 * format : la fonction à appeler, pas forcément le type réel du patch.
 * id : "<format>-<catégorie>-<numéro>". Aucun verdict n'est supposé : un cas
 * abîmé peut rester acceptable. Des cas partagent leurs tampons : ne pas les modifier.
 */
const F = require("./fabrique.js");

const FORMATS = ["ips", "bps", "ups", "ppf", "aps", "xdelta"];
const VALIDES = 90;
// Au-delà, un cas coûterait trop de mémoire : il est tiré à nouveau.
const LIMITE = 4 * 1024 * 1024;
const CROISSANCE_MAX = 256 * 1024 * 1024; // seuil de refus des moteurs

// Un tirage indépendant par cas : en ajouter un ne change pas les autres.
function tirage(...cles) {
    let h = 0x811C9DC5;
    for (const c of cles.join("|")) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
    return F.alea(h >>> 0);
}

const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const commence = (b, s) => b.length >= s.length && [...s].every((c, i) => b[i] === c.charCodeAt(0));

// ---------- Garde-fou mémoire ----------
// Vrai si le patch ferait allouer plus de LIMITE sans être refusé avant.
function excessif(patch, source) {
    const trop = (taille) => taille > LIMITE && taille <= source.length + CROISSANCE_MAX;
    if (commence(patch, "PATCH")) {
        let pos = 5;
        while (pos + 5 <= patch.length) {
            if (commence(patch.subarray(pos), "EOF")) return false;
            const off = (patch[pos] << 16) | (patch[pos + 1] << 8) | patch[pos + 2];
            let n = (patch[pos + 3] << 8) | patch[pos + 4];
            pos += 5;
            if (n === 0) {
                if (pos + 3 > patch.length) return false;
                n = (patch[pos] << 8) | patch[pos + 1];
                pos += 3;
            } else {
                if (pos + n > patch.length) return false;
                pos += n;
            }
            if (off + n > LIMITE) return true;
        }
        return false;
    }
    if (commence(patch, "BPS1") || commence(patch, "UPS1")) {
        let pos = 4;
        const nombre = () => {
            let v = 0, poids = 1;
            while (pos < patch.length) {
                const x = patch[pos++];
                v += (x & 0x7F) * poids;
                if (x & 0x80) break;
                poids *= 128;
                v += poids;
            }
            return v;
        };
        const tailleSource = nombre();
        const tailleCible = nombre();
        // Les tailles ne servent que si le CRC32 du patch est bon.
        const signe = patch.length >= 18 && F.signer(patch.subarray(0, -4)).every((x, i) => x === patch[i]);
        return signe && (tailleCible > LIMITE || (commence(patch, "UPS1") && tailleSource > LIMITE));
    }
    if (commence(patch, "PPF")) {
        const version = patch[3] - 0x30;
        if (patch.length < 60 || version < 1 || version > 3) return false;
        let pos = version === 1 ? 56 : version === 2 ? 1084 : patch[57] === 1 ? 1084 : 60;
        const large = version === 3 ? 8 : 4;
        const pas = version === 3 && patch[58] === 1 ? 2 : 1;
        while (pos + large + 1 <= patch.length) {
            if (commence(patch.subarray(pos), "@BEGIN_FILE_ID.DIZ")) break;
            const off = u32(patch, pos) + (large === 8 ? u32(patch, pos + 4) * 4294967296 : 0);
            const n = patch[pos + large];
            pos += large + 1 + n * pas;
            if (pos > patch.length || off + n > source.length + CROISSANCE_MAX) break;
            if (trop(off + n)) return true;
        }
        return false;
    }
    if (commence(patch, "APS10")) {
        let pos = patch[5] === 1 ? 75 : 57;
        if (patch.length < 61 || patch[6] !== 0 || pos + 4 > patch.length) return false;
        const taille = u32(patch, pos);
        pos += 4;
        if (trop(taille)) return true;
        while (pos + 5 <= patch.length) {
            const off = u32(patch, pos);
            let n = patch[pos + 4];
            pos += 5;
            if (n === 0) {
                n = patch[pos + 1] || 0;
                pos += 2;
            } else {
                pos += n;
            }
            if (pos > patch.length || off + n > source.length + CROISSANCE_MAX) break;
            if (trop(off + n)) return true;
        }
        return false;
    }
    if (commence(patch, "APS1")) return patch.length >= 12 && trop(u32(patch, 8));
    return false;
}

// ---------- Cas valides ----------
const note = (r, i) => (i % 4 === 0 ? "note " + r.entier(0, 999) : undefined);

function paireDe(r, i, memeTaille) {
    const taille = r.entier(1, i % 9 === 0 ? 6000 : 900);
    const tailleCible = memeTaille || i % 3 === 0 ? taille : r.entier(1, 1200);
    return F.paire(r, { taille, tailleCible, modifs: r.entier(1, 8) });
}

// Actions BPS tirées au hasard, avec la cible qu'elles produisent.
function actionsAlea(r, source) {
    const actions = [];
    const cible = [];
    const n = r.entier(3, 14);
    while (actions.length < n) {
        const type = r.choix(["sourceRead", "targetRead", "sourceCopy", "targetCopy"]);
        const longueur = r.entier(1, 40);
        const o = cible.length;
        if (type === "sourceRead") {
            if (o + longueur > source.length) continue;
            for (let k = 0; k < longueur; k++) cible.push(source[o + k]);
            actions.push({ type, longueur });
        } else if (type === "targetRead") {
            const data = r.octets(longueur);
            cible.push(...data);
            actions.push({ type, data });
        } else if (type === "sourceCopy") {
            if (longueur > source.length) continue;
            const offset = r.entier(0, source.length - longueur);
            for (let k = 0; k < longueur; k++) cible.push(source[offset + k]);
            actions.push({ type, offset, longueur });
        } else {
            if (!o) continue;
            const offset = r.entier(0, o - 1); // peut se recouvrir
            for (let k = 0; k < longueur; k++) cible.push(cible[offset + k]);
            actions.push({ type, offset, longueur });
        }
    }
    return { cible: Uint8Array.from(cible), actions };
}

const valides = {
    ips(r, i) {
        const { source, cible } = paireDe(r, i);
        const enregistrements = F.differences(source, cible, i % 5 === 0 ? 7 : 0xFFFF);
        let troncature = cible.length < source.length ? cible.length : undefined;
        if (i % 4 === 1) {
            enregistrements.push({ offset: r.entier(0, 1500), longueur: r.entier(1, 600), valeur: r.entier(0, 255) });
        }
        if (i % 10 === 3) troncature = r.entier(0, 1000);
        if (i % 30 === 7) enregistrements.length = 0;
        return { source, patch: F.ips(enregistrements, troncature) };
    },
    bps(r, i) {
        const meta = i % 7 === 0 ? r.octets(r.entier(1, 30)) : undefined;
        if (i % 2 === 0) {
            const source = r.octets(r.entier(40, 900));
            const { cible, actions } = actionsAlea(r, source);
            return { source, patch: F.bps({ source, cible, actions, meta }) };
        }
        const { source, cible } = paireDe(r, i);
        return { source, patch: F.bps({ source, cible, meta }) };
    },
    ups(r, i) {
        const { source, cible } = paireDe(r, i);
        // Un cas sur quatre applique le patch à sa cible (sens inverse).
        return { source: i % 4 === 3 ? cible : source, patch: F.ups({ source, cible }) };
    },
    ppf(r, i) {
        const version = 1 + (i % 3);
        const blockCheck = version === 3 && i % 2 === 0 && i % 5 === 0;
        const grand = i % 15 === 1 || blockCheck; // assez long pour le contrôle de bloc
        const typeImage = version === 3 && i % 4 < 2 ? 1 : 0;
        const source = r.octets(grand ? 40000 + r.entier(0, 500) : r.entier(1, 900));
        const blocs = [];
        for (let k = r.entier(0, 6); k >= 0; k--) {
            const data = r.octets(r.entier(1, i % 11 === 0 ? 255 : 30));
            const offset = r.entier(0, source.length + 100);
            const ancien = new Uint8Array(data.length);
            ancien.set(source.subarray(offset, offset + data.length));
            blocs.push({ offset, data, ancien });
        }
        let controle = source;
        if (i % 30 === 1 || i === 50) { // bloc de contrôle différent : alerte, pas refus
            controle = source.slice();
            controle[(typeImage === 1 ? 0x80A0 : 0x9320) + r.entier(0, 1023)] ^= 0xFF;
        }
        const patch = F.ppf({
            version, blocs, source: controle, blockCheck, typeImage,
            annulation: version === 3 && i % 4 === 0, diz: note(r, i)
        });
        return { source, patch };
    },
    aps(r, i) {
        if (i % 2 === 0) {
            // Deux blocs de 64 Kio pour quelques cas seulement.
            const grand = i % 44 === 2;
            const taille = grand ? 70001 : r.entier(1, 3000);
            const tailleCible = i % 3 === 0 ? taille : grand ? 70500 : r.entier(1, 3500);
            const g = F.paire(r, { taille, tailleCible });
            const source = g.source;
            let cible = g.cible;
            // Une taille d'origine finissant par 0x30 ferait lire "APS10" (cas à part).
            if ((source.length & 0xFF) === 0x30) return this.aps(r, i);
            if (grand) {
                cible = cible.slice();
                cible[tailleCible - 1] ^= 1;
            }
            return {
                source,
                patch: F.apsGba({ tailleSource: source.length, tailleCible: cible.length, blocs: F.blocsApsGba(source, cible) })
            };
        }
        const { source, cible } = paireDe(r, i);
        const enregistrements = F.differences(source, cible, 255);
        if (i % 4 === 1) {
            enregistrements.push({ offset: r.entier(0, 1500), longueur: r.entier(0, 255), valeur: r.entier(0, 255) });
        }
        return { source, patch: F.apsN64({ n64: i % 6 < 3, tailleCible: cible.length, enregistrements }) };
    },
    xdelta(r, i) {
        const vide = i % 30 === 11;
        const taille = r.entier(1, i % 9 === 0 ? 20000 : 900);
        const g = F.paire(r, { taille, tailleCible: r.entier(1, 1200), modifs: r.entier(1, 8) });
        const source = vide ? new Uint8Array(0) : g.source;
        const fenetres = [F.fenetreVcdiff(source, g.cible)];
        const options = { fenetres, adler: i % 10 !== 4 };
        const genre = i % 8;
        if (genre === 1) options.secondaire = 1; // djw
        else if (genre === 2) options.secondaire = 2; // lzma sans section compressée
        else if (genre === 3) options.secondaire = 16; // fgk
        else if (genre === 4) options.lzma = true;
        else if (genre === 5) options.entete = F.texte("cible//source/");
        else if (genre >= 6) fenetres.push(F.fenetreVcdiff(source, F.paire(r, { taille: r.entier(1, 600) }).cible));
        return { source, patch: F.vcdiff(options) };
    }
};

// ---------- Corpus ----------
// Octets d'en-tête visés par les altérations.
const ENTETE = { ips: 10, bps: 10, ups: 8, ppf: 60, aps: 12, xdelta: 14 };

function corpus(graine) {
    const bases = {};
    for (const format of FORMATS) {
        bases[format] = [];
        for (let i = 0; i < VALIDES; i++) {
            const r = tirage(graine, format, "valide", i);
            bases[format].push(valides[format](r, i));
        }
    }

    const resultat = {};
    for (const format of FORMATS) {
        const cas = [];
        const compte = {};
        // fabrique(r, n) -> { source, patch, nom? } ; recommencée si trop gourmande.
        const ajouter = (categorie, nombre, fabrique) => {
            for (let k = 0; k < nombre; k++) {
                const n = compte[categorie] = (compte[categorie] || 0) + 1;
                const r = tirage(graine, format, categorie, n);
                let c, essais = 0;
                do {
                    if (++essais > 500) throw new Error("cas impossible : " + format + " " + categorie);
                    c = fabrique(r, n - 1);
                } while (excessif(c.patch, c.source));
                cas.push({
                    id: format + "-" + categorie + "-" + String(n).padStart(3, "0"),
                    format, source: c.source, patch: c.patch, fileName: c.nom || "cas." + format
                });
            }
        };
        const base = (r) => r.choix(bases[format]);
        const abimer = (patch, debut, fin, r) => {
            const p = patch.slice();
            p[r.entier(debut, fin - 1)] ^= r.entier(1, 255);
            return p;
        };

        bases[format].forEach((b, i) => {
            const noms = { 13: "CAS." + format.toUpperCase(), 14: "cas.dat", 15: "cas" };
            if (format === "xdelta") noms[16] = "cas.vcdiff";
            ajouter("valide", 1, () => ({ ...b, nom: noms[i] }));
        });
        // Longueurs courtes fixes (en-tête), puis longueurs tirées, puis juste avant la fin.
        const courtes = [1, 2, 3, 4, 5, 7, 11, 12, 18, 19, 56, 60];
        ajouter("tronque", 36, (r, n) => {
            const b = base(r);
            let l;
            if (n < courtes.length) l = courtes[n];
            else if (n < 24) l = r.entier(0, b.patch.length - 1);
            else l = b.patch.length - (n - 23);
            return { source: b.source, patch: b.patch.slice(0, Math.max(0, Math.min(l, b.patch.length - 1))) };
        });
        ajouter("entete", 20, (r) => {
            const b = base(r);
            return { source: b.source, patch: abimer(b.patch, 0, Math.min(ENTETE[format], b.patch.length), r) };
        });
        ajouter("corps", 24, (r) => {
            const b = base(r);
            const debut = Math.min(ENTETE[format], b.patch.length - 1);
            return { source: b.source, patch: abimer(b.patch, debut, b.patch.length, r) };
        });
        ajouter("pied", 14, (r) => {
            const b = base(r);
            return { source: b.source, patch: abimer(b.patch, Math.max(0, b.patch.length - 12), b.patch.length, r) };
        });
        ajouter("source-alteree", 14, (r) => {
            let b;
            do b = base(r); while (!b.source.length);
            return { source: abimer(b.source, 0, b.source.length, r), patch: b.patch };
        });
        ajouter("source-taille", 12, (r, n) => {
            const b = base(r);
            const delta = r.entier(1, 40);
            const source = n % 2 ? b.source.slice(0, Math.max(0, b.source.length - delta))
                : F.concat(b.source, r.octets(delta));
            return { source, patch: b.patch };
        });
        ajouter("source-vide", 4, (r) => ({ source: new Uint8Array(0), patch: base(r).patch }));
        ajouter("magie", 8, (r, n) => {
            const b = base(r);
            return { source: b.source, patch: abimer(b.patch, n % 3, n % 3 + 1, r) };
        });
        ajouter("patch-vide", 1, (r) => ({ source: base(r).source, patch: new Uint8Array(0) }));
        const autres = FORMATS.filter((f) => f !== format);
        ajouter("autre-format", 15, (r, n) => {
            const autre = autres[n % autres.length];
            return { ...r.choix(bases[autre]), nom: "cas." + autre };
        });
        const magies = { ips: "PATCH", bps: "BPS1", ups: "UPS1", ppf: "PPF30", aps: "APS1", xdelta: "\xD6\xC3\xC4\x00" };
        ajouter("aleatoire", 16, (r, n) => {
            const suite = r.octets(r.entier(1, n % 4 === 3 ? 1500 : 90));
            // Un sur deux garde la signature, pour aller plus loin que le premier contrôle.
            const patch = n % 2 ? F.concat(F.texte(n % 8 === 3 && format === "aps" ? "APS10" : magies[format]), suite) : suite;
            return { source: base(r).source, patch };
        });

        // ---------- Cas propres à chaque format ----------
        if (format === "bps" || format === "ups") {
            // CRC32 du patch recalculé : le décodeur voit vraiment les octets abîmés.
            ajouter("resigne", 24, (r, n) => {
                const b = base(r);
                const corps = b.patch.slice(0, -4);
                const fin = corps.length - 8;
                if (n % 6 === 5) corps[fin + 4 + r.entier(0, 3)] ^= r.entier(1, 255); // CRC de sortie
                else if (n % 6 === 4) return { source: b.source, patch: F.signer(F.concat(corps.subarray(0, r.entier(4, fin)), corps.subarray(fin))) };
                else corps[r.entier(Math.min(n % 3 === 0 ? 4 : 8, fin - 1), fin - 1)] ^= r.entier(1, 255);
                return { source: b.source, patch: F.signer(corps) };
            });
        }
        // Un cas par contrôle de bornes que le hasard n'atteint pas ; patchs bien signés.
        if (format === "bps") {
            const lire = (longueur) => ({ type: "sourceRead", longueur });
            const hors = [
                [lire(20)], // lecture au-delà de la source
                [{ type: "targetRead", data: F.texte("abc") }, { type: "targetCopy", offset: 10, longueur: 4 }],
                [{ type: "targetCopy", offset: -1, longueur: 4 }],
                [{ type: "sourceCopy", offset: 8, longueur: 4 }],
                [lire(5)], // cible incomplète
                [lire(10), lire(15)] // dépasse la taille annoncée
            ];
            ajouter("bornes", hors.length, (r, n) => {
                const source = r.octets(10);
                return { source, patch: F.bps({ source, cible: r.octets(20), actions: hors[n] }) };
            });
        }
        if (format === "bps" || format === "ups") {
            // Entier sans octet de fin, puis (UPS) XOR non nul au-delà du fichier.
            ajouter("entier", format === "ups" ? 2 : 1, (r, n) => {
                const source = r.octets(10);
                const crc = F.signer(source).slice(-4);
                const tailles = format === "bps" ? [...F.nombre(10), ...F.nombre(10), ...F.nombre(0)]
                    : [...F.nombre(10), ...F.nombre(10)];
                const suite = n ? [...F.nombre(15), 1, 0] : [1];
                return { source, patch: F.signer(F.concat(F.texte(format.toUpperCase() + "1"), tailles, suite, crc, crc)) };
            });
        }
        if (format === "aps") {
            ajouter("rle-coupe", 1, (r) => {
                const source = r.octets(100);
                const patch = F.apsN64({ tailleCible: 100, enregistrements: [] });
                return { source, patch: F.concat(patch, F.u32le(1), [0, r.entier(0, 255)]) };
            });
        }
        if (format === "ips") {
            ajouter("apres-eof", 3, (r) => {
                const b = base(r);
                return { source: b.source, patch: F.concat(b.patch, r.octets(r.entier(1, 6))) };
            });
        }
        if (format === "ppf") {
            ajouter("offset-64bits", 3, (r) => {
                const source = r.octets(64);
                return { source, patch: F.ppf({ version: 3, blocs: [{ offset: 4294967296 * r.entier(1, 9) + 5, data: r.octets(4) }] }) };
            });
        }
        if (format === "aps") {
            ajouter("gba-lu-n64", 2, (r) => {
                const g = F.paire(r, { taille: 0x130 });
                return { source: g.source, patch: F.apsGba({ tailleSource: 0x130, tailleCible: 0x130, blocs: F.blocsApsGba(g.source, g.cible) }) };
            });
            ajouter("methode", 3, (r) => {
                const source = r.octets(100);
                return { source, patch: F.apsN64({ methode: r.entier(1, 255), tailleCible: 100, enregistrements: [{ offset: 1, data: r.octets(3) }] }) };
            });
        }
        if (format === "xdelta") {
            ajouter("secondaire-inconnu", 3, (r) => {
                const g = F.paire(r, { taille: 200 });
                return { source: g.source, patch: F.vcdiff({ fenetres: [F.fenetreVcdiff(g.source, g.cible)], secondaire: 9 }) };
            });
            // Fichier coupé entre deux fenêtres : ce qui reste est bien formé.
            ajouter("coupe-fenetre", 3, (r) => {
                const g = F.paire(r, { taille: 300 });
                const f = F.fenetreVcdiff(g.source, g.cible);
                const entier = F.vcdiff({ fenetres: [f, f] });
                return { source: g.source, patch: entier.slice(0, F.vcdiff({ fenetres: [f] }).length) };
            });
        }
        resultat[format] = cas;
    }
    return resultat;
}

module.exports = corpus;
