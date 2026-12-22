/**
 * Outil de mainteneur (npm test ne le lance pas) : fige les résultats des moteurs du
 * site dans tests/reference/site-3d0030a.json.
 *
 *   node tests/outils/figer-reference.js <patcher.js du site> <dossier xdelta3 du site>
 *
 * Les fichiers viennent du commit 3d0030a du dépôt du site (www/patcher/). Le JSON ne
 * doit jamais venir de la bibliothèque, ni être retouché à la main.
 *
 * tests/reference.test.js charge aussi ce fichier, pour observer et relire les cas
 * de la même façon que lors du figement.
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { pathToFileURL } = require("node:url");
const corpus = require("./corpus.js");

const COMMIT = "3d0030a";
const SHA_PATCHER = "209332db64504640a6abb16c9abf94d3d64a15bd2a49ab824ed3fafa5421ed7f";
const GRAINE = 97;
const REFERENCE = path.join(__dirname, "..", "reference", "site-" + COMMIT + ".json");

const sha = (octets, forme) => createHash("sha256").update(octets).digest(forme || "hex");

// Empreinte des entrées d'un format : distingue un corpus modifié d'un moteur différent.
function empreinte(cas) {
    const h = createHash("sha256");
    for (const c of cas) {
        h.update(JSON.stringify([c.id, c.format, c.fileName, c.source.length, c.patch.length]));
        h.update(c.source);
        h.update(c.patch);
    }
    return h.digest("base64url");
}

// [["valide", 90], ["tronque", 36], ...] : suffit à reconstruire les identifiants.
function categories(cas) {
    const liste = [];
    for (const c of cas) {
        const nom = c.id.slice(c.format.length + 1, -4);
        const dernier = liste[liste.length - 1];
        if (dernier && dernier[0] === nom) dernier[1]++;
        else liste.push([nom, 1]);
    }
    return liste;
}

// ---------- Observation d'un cas ----------
// moteur : { PatchError, setLang, detectFormat, sourceCheck, appliquer(format, source, patch, opts) }
async function essayer(moteur, c, langue) {
    moteur.setLang(langue);
    const warnings = [];
    try {
        const sortie = await moteur.appliquer(c.format, c.source, c.patch, { warnings });
        return { ok: sha(sortie, "base64url"), len: sortie.length, warn: warnings };
    } catch (err) {
        const patchError = err instanceof moteur.PatchError;
        const name = err.name === "XdeltaError" ? "XdeltaError" : err.constructor.name;
        return { err: { patchError, name, message: err.message } };
    } finally {
        moteur.setLang("fr");
    }
}

async function observer(moteur, c) {
    const detect = moteur.detectFormat(c.patch.subarray(0, 16), c.fileName);
    const check = moteur.sourceCheck(c.format, c.patch);
    const fr = await essayer(moteur, c, "fr");
    const en = await essayer(moteur, c, "en");
    if (fr.ok !== en.ok || fr.len !== en.len || !fr.err !== !en.err ||
        (fr.err && (fr.err.name !== en.err.name || fr.err.patchError !== en.err.patchError))) {
        throw new Error(c.id + " : le résultat change avec la langue");
    }
    if (!fr.err) {
        return { detect, check, ok: fr.ok, len: fr.len, warn: { fr: fr.warn, en: en.warn } };
    }
    const { patchError, name } = fr.err;
    // XdeltaError : la page garde ses propres textes, seule la nature du refus est figée.
    const textes = name === "XdeltaError" ? {} : { fr: fr.err.message, en: en.err.message };
    return { detect, check, err: { patchError, name, ...textes } };
}

// ---------- Encodage compact ----------
// Cas accepté : [paire, sha256, longueur, alerte...] ; cas refusé : [paire, erreur].
// Les nombres paire, erreur et alerte renvoient aux tables communes.
function encodeur() {
    const tables = { paires: [], erreurs: [], alertes: [] };
    const index = new Map();
    const numero = (table, valeur) => {
        const cle = table + JSON.stringify(valeur);
        if (!index.has(cle)) index.set(cle, tables[table].push(valeur) - 1);
        return index.get(cle);
    };
    const encoder = (o) => {
        const paire = numero("paires", [o.detect, o.check]);
        if (o.err) {
            const e = o.err;
            const ligne = [e.patchError ? 1 : 0, e.name];
            if (e.fr !== undefined) ligne.push(e.fr, e.en);
            return [paire, numero("erreurs", ligne)];
        }
        if (o.warn.fr.length !== o.warn.en.length) throw new Error("alertes différentes selon la langue");
        return [paire, o.ok, o.len, ...o.warn.fr.map((fr, i) => numero("alertes", [fr, o.warn.en[i]]))];
    };
    return { tables, encoder };
}

function decoder(ref, ligne) {
    const [detect, check] = ref.paires[ligne[0]];
    if (typeof ligne[1] === "number") {
        const [patchError, name, fr, en] = ref.erreurs[ligne[1]];
        const textes = fr === undefined ? {} : { fr, en };
        return { detect, check, err: { patchError: patchError === 1, name, ...textes } };
    }
    const alertes = ligne.slice(3).map((n) => ref.alertes[n]);
    return {
        detect, check, ok: ligne[1], len: ligne[2],
        warn: { fr: alertes.map((a) => a[0]), en: alertes.map((a) => a[1]) }
    };
}

// ---------- Moteurs du site ----------
// Chaîne xdelta de la page du site (patcher.js et xdelta3.worker.js), retranscrite.
async function moteurSite(cheminPatcher, dossierXdelta, temporaire) {
    // Copies .cjs et .mjs : le type de module ne dépend plus des package.json voisins.
    const copie = (source, nom) => {
        const cible = path.join(temporaire, nom);
        fs.copyFileSync(source, cible);
        return cible;
    };
    const E = require(copie(cheminPatcher, "patcher.cjs"));
    const moduleXdelta = copie(path.join(dossierXdelta, "xdelta3.js"), "xdelta3.mjs");
    const { default: creer } = await import(pathToFileURL(moduleXdelta).href);
    const wasmBinary = fs.readFileSync(path.join(dossierXdelta, "xdelta3.wasm"));
    let langue = "fr";
    const setLang = (l) => { langue = l; E.setLang(l); };

    const nature = (message) => {
        const err = new Error(message || "xdelta3");
        err.name = "XdeltaError";
        return err;
    };
    // Même tri que la page : le message d'abord, le code ensuite.
    const refus = (errorMessage, code) => {
        const brut = String(errorMessage || "");
        if (/source file too short|checksum mismatch/i.test(brut)) {
            const textes = E.messages[langue];
            return new E.PatchError(textes.xdeltaMismatch + (code ? textes.codeXdelta(String(code)) : ""));
        }
        if (/quota|space|storage/i.test(brut)) return nature(brut); // « espace disque »
        if (/memory|allocation|out of bounds|RangeError/i.test(brut)) return nature(brut); // « mémoire »
        if (code) return E.badPatch("xdelta");
        return nature(brut); // « le moteur n'a pas démarré »
    };

    async function xdelta(source, patch) {
        if (!E.isVcdiff(patch.subarray(0, 5))) throw E.pasUnPatch("xdelta");
        const scan = await E.vcdiffScan((o, l) => patch.subarray(o, o + l), patch.length);
        if (!scan.ok) throw E.badPatch("xdelta");

        const morceaux = [];
        let message;
        let code;
        try {
            const moteur = await creer({ wasmBinary, print: () => {}, printErr: () => {} });
            const lire = (octets, buffer, offset, size) => {
                const fin = Math.min(octets.length, offset + size);
                moteur.HEAP8.set(octets.subarray(offset, fin), buffer);
                return fin - offset;
            };
            moteur.readSource = (buffer, offset, size) => lire(source, buffer, Number(offset), size);
            moteur.readPatch = (buffer, offset, size) => lire(patch, buffer, Number(offset), size);
            moteur.outputFile = (buffer, size) => {
                morceaux.push(Buffer.from(moteur.HEAP8.slice(buffer, buffer + size).buffer));
            };
            moteur.reportError = (buffer) => { message = moteur.UTF8ToString(buffer); };
            code = moteur.callMain(["4194304", "32", "0"]);
        } catch (err) {
            throw refus(message || (err && err.message), undefined);
        }
        if (code !== 0) throw refus(message, code);
        const sortie = Buffer.concat(morceaux);
        if (!sortie.length) throw E.badPatch("xdelta");
        return sortie;
    }

    return {
        PatchError: E.PatchError,
        setLang,
        detectFormat: E.detectFormat,
        sourceCheck: E.sourceCheck,
        appliquer: (format, source, patch, opts) =>
            format === "xdelta" ? xdelta(source, patch) : E.applyPatch(format, source, patch, opts)
    };
}

// ---------- Figement ----------
async function figer(cheminPatcher, dossierXdelta) {
    const shaPatcher = sha(fs.readFileSync(cheminPatcher));
    if (shaPatcher !== SHA_PATCHER) {
        throw new Error("patcher.js inattendu (sha256 " + shaPatcher + "), il faut celui du commit " + COMMIT);
    }
    const fichiers = { "patcher.js": shaPatcher };
    for (const nom of ["xdelta3.js", "xdelta3.wasm"]) {
        fichiers[nom] = sha(fs.readFileSync(path.join(dossierXdelta, nom)));
    }

    const temporaire = fs.mkdtempSync(path.join(os.tmpdir(), "figer-"));
    const lignes = [];
    let total = 0;
    const { tables, encoder } = encodeur();
    try {
        const moteur = await moteurSite(path.resolve(cheminPatcher), path.resolve(dossierXdelta), temporaire);
        for (const [format, cas] of Object.entries(corpus(GRAINE))) {
            const entrees = empreinte(cas);
            const codes = [];
            for (const c of cas) codes.push(JSON.stringify(encoder(await observer(moteur, c))));
            if (empreinte(cas) !== entrees) throw new Error("un moteur a modifié les entrées " + format);
            total += cas.length;
            lignes.push(JSON.stringify(format) + ":{\"entrees\":" + JSON.stringify(entrees) +
                ",\"categories\":" + JSON.stringify(categories(cas)) +
                ",\"cas\":[\n" + codes.join(",\n") + "\n]}");
        }
    } finally {
        fs.rmSync(temporaire, { recursive: true, force: true });
    }

    const tete = JSON.stringify({ commit: COMMIT, fichiers, graine: GRAINE, ...tables });
    const json = tete.slice(0, -1) + ",\"formats\":{\n" + lignes.join(",\n") + "\n}}\n";
    fs.mkdirSync(path.dirname(REFERENCE), { recursive: true });
    fs.writeFileSync(REFERENCE, json);
    console.log(total + " cas figés, " + Buffer.byteLength(json) + " octets, sha256 " + sha(json));
}

module.exports = { REFERENCE, SHA_PATCHER, GRAINE, empreinte, categories, observer, decoder };

if (require.main === module) {
    const args = process.argv.slice(2);
    if (args.length !== 2) {
        console.error("Usage : node tests/outils/figer-reference.js <patcher.js du site> <dossier xdelta3 du site>");
        process.exitCode = 2;
    } else {
        figer(args[0], args[1]).catch((err) => {
            console.error(err.message);
            process.exitCode = 1;
        });
    }
}
