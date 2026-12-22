const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const P = require("../src/noyau.js");
require("../src/formats/rup.js");
const F = require("./outils/fabrique.js");

const sha = (octets) => createHash("sha256").update(octets).digest("hex");
const empreinte = (octets, attendu) => assert.equal(sha(octets), attendu);

const PAS_UN_PATCH = "Ce fichier n'est pas un patch RUP valide. Vérifiez que vous avez choisi le bon fichier, ou téléchargez-le à nouveau.";
const ABIME = "Le fichier de patch RUP est corrompu ou incomplet. Téléchargez-le à nouveau.";
const SORTIE = "Le résultat ne correspond pas à ce que le patch annonce (MD5 de sortie incorrect). Repartez d'une copie propre du jeu.";
const AUTRE_VERSION = (attendu, trouve) => "Ce patch attend une autre version du jeu (MD5 attendu " + attendu + ", trouvé " + trouve + "). Repartez d'une copie propre de la bonne version.";
const AUCUN_FICHIER = (n, trouve) => "Ce patch RUP décrit " + n + " fichiers et aucun ne correspond au vôtre (MD5 trouvé " + trouve + "). Vérifiez que vous avez choisi le bon fichier du jeu, dans la bonne version.";
const ROM_TYPEE = (type, trouve) => "Ce patch RUP vise une ROM " + type + " et votre fichier ne correspond pas (MD5 trouvé " + trouve + "). Si votre ROM porte un en-tête de copieur ou un autre ordre d'octets, cette conversion n'est pas gérée : utilisez une ROM sans en-tête. Sinon, ce n'est pas la bonne version du jeu.";

const refus = (message) => (e) => e instanceof P.PatchError && e.message === message;

// Données inventées : même taille, cible plus grande (A), cible plus petite (M).
const meme = () => F.paire(F.alea(31), { taille: 300 });
const grande = () => F.paire(F.alea(32), { taille: 300, tailleCible: 420 });
const petite = () => F.paire(F.alea(33), { taille: 420, tailleCible: 300 });
const patchDe = (g, options) => F.rup({ fichiers: [{ ...g, ...options }] });

test("MD5 : vecteurs de la RFC 1321 et comparaison avec node:crypto", () => {
    assert.equal(P.md5(new Uint8Array(0)), "d41d8cd98f00b204e9800998ecf8427e");
    assert.equal(P.md5(F.texte("abc")), "900150983cd24fb0d6963f7d28e17f72");
    const r = F.alea(30);
    for (const n of [0, 1, 55, 56, 57, 63, 64, 65, 119, 120, 1000]) {
        const octets = r.octets(n);
        assert.equal(P.md5(octets), createHash("md5").update(octets).digest("hex"), "longueur " + n);
    }
});

// Aller et retour d'une paire : le même patch s'applique dans les deux sens.
function allerRetour(g, shaPatch, shaSource, shaCible) {
    const patch = patchDe(g);
    const sortie = P.applyRup(g.source, patch);
    assert.deepEqual(sortie, g.cible);
    const retour = P.applyRup(g.cible, patch);
    assert.deepEqual(retour, g.source);
    empreinte(patch, shaPatch);
    empreinte(sortie, shaCible);
    empreinte(retour, shaSource);
}

test("patch valide, même taille : aller et retour", () => {
    allerRetour(meme(), "64e9be8cef7bf4fa14621452dee0d6af59d6c45d74d48c34769b751d5e98337e", "4501dfe5d37daf7eef25088199804ffe608b504e16edc81ef3b56aff966c885e", "0f791950ab06ebdf657cad7fb661e009d059b12024be63ef2eb22383f41e6a59");
});

test("cible plus grande (débordement A) : aller et retour", () => {
    allerRetour(grande(), "35f4bfabea0bd9f7a4ba7b75e439c84b0b0c9029e82f4d92c7362b5a7016b4ea", "c51a396fd41aff1c7d3f8fa97fbefc63a541a92abe2e69bf8a870cd396e581b1", "5fe0bf19dd26012afeea0bb66458a1b8297b8a0509e374117b00b17724471ada");
});

test("cible plus petite (débordement M) : aller et retour", () => {
    allerRetour(petite(), "53381a3dafcc640e72013620f6adf515ab201cbedb6a24a223a5159040eb8629", "f46ca5ea4d596def98758097e43b75ba92aae0f7703fdbefbda4c93b6baa916c", "a982dfe15d14e50f8b755060af19655e9764dfd98072a91a9853d9f8502b0cd5");
});

test("informations : champs UTF-8, saut de ligne de la description, liste des fichiers", () => {
    const entete = {
        encodage: 1, auteur: "Zoé Œuvre", version: "1.2", titre: "Essai « été » ★", genre: "RPG",
        langue: "français", date: "20261222", site: "https://exemple.test/é", description: "ligne une\nligne deux ★"
    };
    const a = meme();
    const b = grande();
    const patch = F.rup({ entete, fichiers: [{ nom: "né.bin", type: 3, ...a }, { nom: "b.bin", ...b }] });
    // La description porte bien les deux caractères « \n », pas un saut de ligne.
    assert.ok(Buffer.from(patch.subarray(0, 0x800)).includes("ligne une\\nligne deux"));
    empreinte(patch, "9093e26872a90bd7b17c042b5b0c3113411de931b360c688e09474c035006901");
    assert.deepEqual(P.rupInfo(patch), {
        ...entete,
        fichiers: [
            { nom: "né.bin", type: 3, tailleSource: 300, tailleCible: 300, md5Source: F.md5(a.source), md5Cible: F.md5(a.cible) },
            { nom: "b.bin", type: 0, tailleSource: 300, tailleCible: 420, md5Source: F.md5(b.source), md5Cible: F.md5(b.cible) }
        ]
    });
});

test("informations : champs Latin-1 (encodage 0)", () => {
    const entete = {
        encodage: 0, auteur: "Zoé", version: "v2", titre: "Été à Noël", genre: "Aventure",
        langue: "français", date: "20260101", site: "exemple.test", description: "déjà\nvu"
    };
    const patch = F.rup({ entete, fichiers: [meme()] });
    assert.equal(patch[7 + 2], 0xE9); // « é » sur un seul octet
    empreinte(patch, "5a8326cf7ad1c75216061a0a73dd5bd2b4a016b249af42363858ac2b4ab16c8c");
    const info = P.rupInfo(patch);
    for (const [cle, valeur] of Object.entries(entete)) assert.equal(info[cle], valeur, cle);
});

test("plusieurs fichiers : la bonne entrée est appliquée, sinon refus", () => {
    const a = meme();
    const b = grande();
    const patch = F.rup({ fichiers: [{ nom: "a", ...a }, { nom: "b", ...b }] });
    const sortie = P.applyRup(b.source, patch);
    assert.deepEqual(sortie, b.cible);
    const retour = P.applyRup(b.cible, patch);
    assert.deepEqual(retour, b.source);
    empreinte(retour, "c51a396fd41aff1c7d3f8fa97fbefc63a541a92abe2e69bf8a870cd396e581b1");
    empreinte(patch, "322a605b9230a469dfa440f34d1af86fda1e2beafd912f461b746812e1a21dd2");
    empreinte(sortie, "5fe0bf19dd26012afeea0bb66458a1b8297b8a0509e374117b00b17724471ada");
    const autre = petite().source;
    assert.throws(() => P.applyRup(autre, patch), refus(AUCUN_FICHIER(2, "b4a29aa906835a4397014c63936f3767")));
});

test("mauvaise source : le message donne les deux MD5", () => {
    const g = meme();
    const patch = patchDe(g);
    empreinte(patch, "64e9be8cef7bf4fa14621452dee0d6af59d6c45d74d48c34769b751d5e98337e");
    const autre = g.source.slice();
    autre[0] ^= 1;
    assert.throws(() => P.applyRup(autre, patch), refus(AUTRE_VERSION("8be85b93d26dfb43fdb7e5bed8dae8b1", "fea8a78efb134dcadf5e6001d02bbbfc")));
    // Mauvaise taille : même refus.
    assert.throws(() => P.applyRup(g.source.slice(0, -1), patch), refus(AUTRE_VERSION("8be85b93d26dfb43fdb7e5bed8dae8b1", "0f211cf232662d344953d97f88f86090")));
    P.setLang("en");
    try {
        assert.throws(() => P.applyRup(autre, patch), refus("This patch expects a different version of the game (expected MD5 8be85b93d26dfb43fdb7e5bed8dae8b1, found fea8a78efb134dcadf5e6001d02bbbfc). Start again from a clean copy of the right version."));
    } finally {
        P.setLang("fr");
    }
});

test("ROM typée : appliquée si le MD5 correspond, refusée avec un en-tête en plus", () => {
    const g = meme();
    const patch = patchDe(g, { type: 3 });
    const sortie = P.applyRup(g.source, patch);
    assert.deepEqual(sortie, g.cible);
    empreinte(patch, "6f759745a235c9c0ed420e62ea57b9b220acf7de56e1bc0dd1e5747366e32634");
    empreinte(sortie, "0f791950ab06ebdf657cad7fb661e009d059b12024be63ef2eb22383f41e6a59");
    const entetee = F.concat(new Uint8Array(16), g.source);
    assert.throws(() => P.applyRup(entetee, patch), refus(ROM_TYPEE("SNES", "03b5bfd6c5e5306f531b4339603c18e0")));
    // Type inconnu : montré par son numéro.
    const inconnu = patchDe(g, { type: 42 });
    empreinte(inconnu, "ef7b9c38a372d47abb85c8f878d6f71ab520bdce8e10aabcda034711caf39d47");
    assert.throws(() => P.applyRup(entetee, inconnu), refus(ROM_TYPEE("42", "03b5bfd6c5e5306f531b4339603c18e0")));
});

test("mauvaise signature : refusé", () => {
    const g = meme();
    const patch = patchDe(g);
    patch[5] = 0x31; // « NINJA1 »
    empreinte(patch, "51906218a8c4c344d2fc71606b84f085f9ed4d438922643518063d49afe46bfc");
    assert.throws(() => P.applyRup(g.source, patch), refus(PAS_UN_PATCH));
    assert.throws(() => P.rupInfo(patch), refus(PAS_UN_PATCH));
});

test("patch coupé : refusé", () => {
    const g = grande();
    const entier = patchDe(g);
    const coupes = [
        entier.slice(0, 6), // dans l'en-tête
        entier.slice(0, 0x7FF),
        entier.slice(0, 0x800), // aucune commande
        entier.slice(0, -5), // dans un bloc XOR
        patchDeSansFin(g)
    ];
    empreinte(F.concat(...coupes), "60005e50daa4ed485c4cb06f48b9b883410473eb8b85aa29ec12b0315fb8997e");
    for (const patch of coupes) assert.throws(() => P.applyRup(g.source, patch), refus(ABIME));
});

function patchDeSansFin(g) {
    return F.rup({ fichiers: [g], fin: false });
}

test("patch abîmé : commande, marqueur, débordement, bloc ou entier faux", () => {
    const g = grande();
    const surplus = g.cible.subarray(300);
    const sansFin = patchDeSansFin(g);
    const abimes = {
        "commande inconnue": F.concat(sansFin, [0x03, 0x00]),
        "bloc avant tout fichier": F.concat(F.rup({ fichiers: [], fin: false }), [0x02, 0x00, 1, 1, 0, 0x00]),
        "aucun fichier": F.rup({ fichiers: [] }),
        "marqueur inconnu": patchDe(g, { surplus: { marqueur: "X", data: surplus } }),
        "marqueur contraire aux tailles": patchDe(g, { surplus: { marqueur: "M", data: surplus } }),
        "longueur de débordement fausse": patchDe(g, { surplus: { marqueur: "A", data: surplus, longueur: 119 } }),
        "bloc hors limites": patchDe(g, { enregistrements: [{ offset: 419, data: [1, 2] }] }),
        "compte d'entier à 9": F.concat(sansFin, [0x02, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0x00])
    };
    empreinte(F.concat(...Object.values(abimes)), "cb32e48c0e176794eab9c21f0c6f3bf6420596902bd8862c447ce2e8af23969b");
    for (const [nom, patch] of Object.entries(abimes)) {
        assert.throws(() => P.applyRup(g.source, patch), refus(ABIME), nom);
    }
});

test("MD5 de sortie faux : refusé", () => {
    const g = meme();
    const xor = patchDe(g);
    xor[xor.length - 2] ^= 0xFF; // dernier octet du dernier bloc XOR
    empreinte(xor, "3b5a0665049a8ee864645622bfa214a0f33a024b726c76205a8b1ccc920cb74f");
    assert.throws(() => P.applyRup(g.source, xor), refus(SORTIE));
    const annonce = patchDe(g, { md5Cible: "0".repeat(32) });
    empreinte(annonce, "3fa0697d994f813ec149a1af8eaba390b1d1d4c3d79584019ca750dbc44b20c9");
    assert.throws(() => P.applyRup(g.source, annonce), refus(SORTIE));
});

test("taille annoncée démesurée : refusée sans allocation", () => {
    const g = grande();
    const enorme = 2 ** 40;
    const patch = patchDe(g, {
        tailleCible: enorme,
        surplus: { marqueur: "A", data: g.cible.subarray(300), longueur: enorme - 300 }
    });
    empreinte(patch, "799f02a73aad8cf740ed4ae81e8eeeaec194794674047870155f794d1b2af3c0");
    const avant = process.memoryUsage().arrayBuffers;
    assert.throws(() => P.applyRup(g.source, patch), refus(ABIME));
    assert.ok(process.memoryUsage().arrayBuffers - avant < 1 << 20);
});

test("200 patchs abîmés au hasard : refus ou résultat exact, jamais autre chose", () => {
    const r = F.alea(34);
    const paires = [meme(), grande(), petite()];
    const patchs = paires.map((g) => patchDe(g));
    const tous = createHash("sha256");
    let refuses = 0;
    for (let n = 0; n < 200; n++) {
        const i = n % 3;
        const g = paires[i];
        const patch = patchs[i].slice();
        for (let k = r.entier(1, 3); k > 0; k--) {
            // Surtout dans les commandes : le texte de l'en-tête ne change rien au résultat.
            const position = r() < 0.05 ? r.entier(0, 6) : r.entier(0x800, patch.length - 1);
            patch[position] ^= r.entier(1, 255);
        }
        tous.update(patch);
        const source = r() < 0.5 ? g.source : g.cible;
        let sortie;
        try {
            sortie = P.applyRup(source, patch);
        } catch (e) {
            assert.ok(e instanceof P.PatchError, "essai " + n + " : " + e.stack);
            refuses++;
            continue;
        }
        const s = sha(sortie);
        assert.ok(s === sha(g.source) || s === sha(g.cible), "essai " + n);
    }
    assert.equal(tous.digest("hex"), "6337c49ddeaecf567f4c6bea46f200793a885b87c9440bd2e1dc319230d93c07");
    assert.ok(refuses > 100, "refus : " + refuses);
});

test("déclaration du format", () => {
    const g = meme();
    const patch = patchDe(g);
    empreinte(patch, "64e9be8cef7bf4fa14621452dee0d6af59d6c45d74d48c34769b751d5e98337e");
    empreinte(P.applyRup(g.source, patch), "0f791950ab06ebdf657cad7fb661e009d059b12024be63ef2eb22383f41e6a59");
    assert.equal(P.detectFormat(patch, "sans-extension"), "rup");
    assert.equal(P.detectFormat(new Uint8Array(0), "CAS.RUP"), "rup");
    assert.equal(P.sourceCheck("rup", patch), "md5");
    assert.deepEqual(P.applyPatch("rup", g.source, patch), P.applyRup(g.source, patch));
});
