// Détection, contrôle de la source, nature des fichiers, mémoire et registre des formats.
// Les résultats attendus sont ceux du moteur d'origine, écrits en clair.
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../patcher.js");

const b = (chaine) => Uint8Array.from(chaine, (c) => c.charCodeAt(0));
const VCDIFF = "\xD6\xC3\xC4\x00\x00";
const inconnu = (nom) => "Format de patch non géré : " + nom;

test("liste et ordre des formats", () => {
    assert.deepEqual(P.formats().map((f) => f.name), ["xdelta", "bps", "ups", "ppf", "aps", "ips", "rup", "bdf"]);
});

test("détection par signature, quel que soit le nom", () => {
    const cas = [
        [VCDIFF, "xdelta"], ["\xD6\xC3\xC4", "xdelta"], ["BPS1", "bps"], ["UPS1", "ups"],
        ["PPF10", "ppf"], ["PPF20", "ppf"], ["PPF30", "ppf"], ["APS1", "aps"], ["APS10", "aps"], ["PATCH", "ips"],
        ["NINJA2", "rup"], ["BSDIFF40", "bdf"]
    ];
    for (const [tete, format] of cas) {
        assert.equal(P.detectFormat(b(tete)), format, tete);
        assert.equal(P.detectFormat(b(tete), "traduction.zip"), format, tete);
    }
    // La signature passe avant l'extension.
    assert.equal(P.detectFormat(b("BPS1"), "a.ips"), "bps");
});

test("extension en secours", () => {
    const tete = b("zzzzz");
    const cas = [
        ["a.xdelta", "xdelta"], ["a.VCDIFF", "xdelta"], ["a.bps", "bps"], ["a.ups", "ups"],
        ["a.PPF", "ppf"], ["a.aps", "aps"], ["a.ips", "ips"], ["a.zip.ips", "ips"], [".ips", "ips"],
        ["a.rup", "rup"], ["a.BDF", "bdf"], ["a.bsdiff", "bdf"],
        ["a.ips.zip", null], ["a.", null], ["a.txt", null], ["", null], [undefined, null]
    ];
    for (const [nom, format] of cas) assert.equal(P.detectFormat(tete, nom), format, String(nom));
});

test("un nom sans point est pris en entier comme extension", () => {
    assert.equal(P.detectFormat(b("zzzzz"), "ips"), "ips");
    assert.equal(P.detectFormat(b("zzzzz"), "VCDIFF"), "xdelta");
});

test("PPF : tête de moins de 5 octets ou version inconnue", () => {
    for (const tete of ["PPF", "PPF3", "PPF40"]) {
        assert.equal(P.detectFormat(b(tete)), null, tete);
        assert.equal(P.detectFormat(b(tete), "a.ppf"), "ppf", tete);
    }
});

test("sniff : archive, cso, jeu ou rien", () => {
    for (const tete of ["PK\x03\x04", "7z\xBC\xAF\x27\x1C", "Rar!", "\x1F\x8B"]) {
        assert.equal(P.sniff(b(tete), "jeu.iso"), "archive", tete);
    }
    assert.equal(P.sniff(b("CISO"), "jeu.iso"), "cso");
    for (const nom of ["a.iso", "a.ISO", "a.3ds", "a.vb", "a.gba", "a.n64"]) {
        assert.equal(P.sniff(b("zzzz"), nom), "jeu", nom);
    }
    for (const nom of ["iso", "a.txt", "a.ips", "", undefined]) {
        assert.equal(P.sniff(b("zzzz"), nom), null, String(nom));
    }
    assert.equal(P.sniff(undefined, "a.iso"), "jeu");
    assert.equal(P.sniff(b("PK"), "a"), null);
});

test("sourceCheck", () => {
    const ppf = (version, bloc) => {
        const p = new Uint8Array(60);
        p.set(b("PPF" + version));
        p[57] = bloc;
        return p;
    };
    const cas = [
        ["bps", undefined, "crc"], ["ups", undefined, "crc"], ["BPS", undefined, "crc"],
        ["ips", b("PATCH"), "aucun"], ["xdelta", b(VCDIFF), "aucun"],
        ["ppf", ppf("1", 0), "aucun"], ["ppf", ppf("2", 0), "taille"], ["ppf", ppf("3", 1), "bloc"],
        ["ppf", ppf("3", 0), "aucun"], ["ppf", b("PPF3"), "aucun"], ["ppf", undefined, "aucun"],
        ["aps", b("APS10"), "aucun"], ["aps", b("APS1"), "taille"], ["aps", undefined, "taille"],
        ["rup", undefined, "md5"], ["bdf", undefined, "aucun"],
        ["inconnu", undefined, "aucun"], ["", undefined, "aucun"], [undefined, undefined, "aucun"]
    ];
    for (const [format, patch, attendu] of cas) {
        assert.equal(P.sourceCheck(format, patch), attendu, format + " " + patch);
    }
});

test("applyPatch : nom inconnu ou en majuscules refusé", () => {
    for (const nom of ["IPS", "Ips", "vcdiff", "", "__proto__"]) {
        assert.throws(() => P.applyPatch(nom, new Uint8Array(4), b("PATCHEOF")),
            (e) => e instanceof P.PatchError && e.message === inconnu(nom), nom);
    }
});

test("applyPatch xdelta rend une promesse", async () => {
    const promesse = P.applyPatch("xdelta", new Uint8Array(4), b("zzzzz"));
    assert.ok(promesse instanceof Promise);
    await assert.rejects(promesse, (e) => e instanceof P.PatchError);
});

test("memoryAdvice : seuils, mobile et langue", () => {
    const G = 1073741824;
    const android = { userAgent: "Android" };
    const faible = { userAgent: "iPhone", deviceMemory: 2 };
    const ordinateur = (go) => "Ce fichier fait " + go + " Go : le navigateur risque de manquer de mémoire. Fermez les autres onglets avant de continuer.";
    const telephone = (go) => "Ce fichier fait " + go + " Go : sur téléphone, le navigateur risque de manquer de mémoire. Préférez un ordinateur.";

    assert.equal(P.memoryAdvice(2 * G), null);
    assert.equal(P.memoryAdvice(2 * G, android), null);
    assert.equal(P.memoryAdvice(G / 2, faible), null);
    assert.equal(P.memoryAdvice(G, { userAgent: "Android", deviceMemory: 4 }), null);
    assert.equal(P.memoryAdvice(G, { deviceMemory: 1 }), null);
    assert.deepEqual(P.memoryAdvice(2 * G + 1), { mobile: false, message: ordinateur("2,0") });
    assert.deepEqual(P.memoryAdvice(3.25 * G, android), { mobile: true, message: telephone("3,3") });
    assert.deepEqual(P.memoryAdvice(G / 2 + 1, faible), { mobile: true, message: telephone("0,5") });
    // iPad récent : se présente comme un Macintosh, mais tactile.
    assert.equal(P.memoryAdvice(3 * G, { userAgent: "Macintosh", maxTouchPoints: 5 }).mobile, true);
    assert.equal(P.memoryAdvice(3 * G, { userAgent: "Macintosh", maxTouchPoints: 0 }).mobile, false);

    P.setLang("en");
    try {
        assert.equal(P.memoryAdvice(3.25 * G).message,
            "This file is 3.3 GB: the browser may run out of memory. Close your other tabs before continuing.");
    } finally {
        P.setLang("fr");
    }
});

test("noms exportés", () => {
    const fonctions = ["PatchError", "crc32", "applyIps", "applyBps", "applyUps", "applyPpf", "applyAps",
        "applyRup", "rupInfo", "md5", "applyBdf", "bunzip2",
        "detectFormat", "applyPatch", "memoryAdvice", "checkSize", "sourceCheck", "sniff", "isVcdiff",
        "vcdiffScan", "pasUnPatch", "badPatch", "setLang"];
    for (const nom of fonctions) assert.equal(typeof P[nom], "function", nom);
    assert.equal(typeof P.messages.fr, "object");
    assert.equal(typeof P.messages.en, "object");
    // La promesse ready rend cet objet : il ne doit pas avoir de then.
    assert.equal(P.then, undefined);
});

// En dernier : le format factice reste inscrit jusqu'à la fin de ce processus.
test("registre : un format déclaré est détecté, appliqué et contrôlé", () => {
    const appels = [];
    const resultat = new Uint8Array([1, 2, 3]);
    P.declarer({
        name: "factice-registre",
        label: "Factice",
        extensions: ["factice-registre"],
        signature: (tete) => tete[0] === 0x7E && tete[1] === 0x46,
        check: (patch) => { appels.push(["check", patch]); return "crc"; },
        apply: (src, patch, opts) => { appels.push(["apply", src, patch, opts]); return resultat; }
    });
    const src = new Uint8Array(4);
    const patch = b("~Fzzz");
    const opts = { warnings: [] };

    assert.equal(P.detectFormat(patch), "factice-registre");
    assert.equal(P.detectFormat(b("zzzzz"), "a.FACTICE-REGISTRE"), "factice-registre");
    assert.equal(P.applyPatch("factice-registre", src, patch, opts), resultat);
    assert.equal(P.sourceCheck("factice-registre", patch), "crc");
    assert.equal(appels.length, 2);
    const [application, controle] = appels;
    assert.equal(application[1], src);
    assert.equal(application[2], patch);
    assert.equal(application[3], opts);
    assert.equal(controle[1], patch);
});
