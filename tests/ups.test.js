const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const P = require("../src/noyau.js");
require("../src/formats/ups.js");
const F = require("./outils/fabrique.js");

const sha = (octets) => createHash("sha256").update(octets).digest("hex");

const PAS_UN_PATCH = "Ce fichier n'est pas un patch UPS valide. Vérifiez que vous avez choisi le bon fichier, ou téléchargez-le à nouveau.";
const ABIME = "Le fichier de patch UPS est corrompu ou incomplet. Téléchargez-le à nouveau.";
const SORTIE = "Le résultat ne correspond pas à ce que le patch annonce (CRC32 de sortie incorrect). Repartez d'une copie propre du jeu.";

const refus = (message) => (e) => e instanceof P.PatchError && e.message === message;

// Données inventées : source de 200 octets, cible de 260.
const paire = () => F.paire(F.alea(21), { taille: 200, tailleCible: 260 });
const patchDe = (g) => F.ups(g);

test("patch valide", () => {
    const g = paire();
    const patch = patchDe(g);
    assert.equal(sha(patch), "3e0481fa24284334b0b837e27614228459a152744128f38b2d8adbb7159f1e05");
    const sortie = P.applyUps(g.source, patch);
    assert.equal(sha(sortie), "89b4274d83289f0c8d0cd3406083ec947899fc4e6101d4bdb7382160d482f14b");
    assert.deepEqual(sortie, g.cible);
});

test("mauvaise source : le message donne les deux CRC32", () => {
    const g = paire();
    const patch = patchDe(g);
    assert.equal(sha(patch), "3e0481fa24284334b0b837e27614228459a152744128f38b2d8adbb7159f1e05");
    const autre = g.source.slice();
    autre[0] ^= 1;
    assert.throws(() => P.applyUps(autre, patch), refus("Ce patch attend une autre version du jeu (CRC32 attendu 6A3BF5F8, trouvé 565E9915). Repartez d'une copie propre de la bonne version."));
    // Mauvaise taille : même refus.
    assert.throws(() => P.applyUps(g.source.slice(0, -1), patch), refus("Ce patch attend une autre version du jeu (CRC32 attendu 6A3BF5F8, trouvé 84BF7AB4). Repartez d'une copie propre de la bonne version."));
    P.setLang("en");
    try {
        assert.throws(() => P.applyUps(autre, patch), refus("This patch expects a different version of the game (expected CRC32 6A3BF5F8, found 565E9915). Start again from a clean copy of the right version."));
    } finally {
        P.setLang("fr");
    }
});

test("mauvaise signature : refusé", () => {
    const g = paire();
    const patch = patchDe(g);
    patch[0] = 0x51;
    assert.equal(sha(patch), "77364ded039a2b640e8f562c988173a90f14efca1c44f54fce152a0db8bfbcc3");
    assert.throws(() => P.applyUps(g.source, patch), refus(PAS_UN_PATCH));
});

test("patch coupé : refusé", () => {
    const g = paire();
    const entier = patchDe(g);
    const coupes = [entier.slice(0, 10), entier.slice(0, -1), entier.slice(0, -20)];
    assert.equal(sha(F.concat(...coupes)), "0ab4d16f5cdd448a82393dfb2a125fb78f97b285a3eb5ea6fcfc77a56f972ce6");
    for (const patch of coupes) assert.throws(() => P.applyUps(g.source, patch), refus(ABIME));
});

test("patch abîmé (CRC32 du patch faux) : refusé", () => {
    const g = paire();
    const patch = patchDe(g);
    patch[patch.length >> 1] ^= 0xFF;
    assert.equal(sha(patch), "3b0c7ee17f9bb26c41895e68599c7b5b03ba04c498457f84afc9075caa404200");
    assert.throws(() => P.applyUps(g.source, patch), refus(ABIME));
});

test("CRC32 de sortie faux : refusé", () => {
    const g = paire();
    const corps = patchDe(g).slice(0, -4);
    corps[corps.length - 1] ^= 0xFF; // CRC32 de la cible, puis patch signé à nouveau
    const patch = F.signer(corps);
    assert.equal(sha(patch), "68c5a354fa55048d85f9053552ae2796bdd4f3cfab66399d18804e6280a2d334");
    assert.throws(() => P.applyUps(g.source, patch), refus(SORTIE));
});

test("déclaration du format", () => {
    const g = paire();
    const patch = patchDe(g);
    assert.equal(sha(patch), "3e0481fa24284334b0b837e27614228459a152744128f38b2d8adbb7159f1e05");
    assert.equal(sha(P.applyUps(g.source, patch)), "89b4274d83289f0c8d0cd3406083ec947899fc4e6101d4bdb7382160d482f14b");
    assert.equal(P.detectFormat(patch, "sans-extension"), "ups");
    assert.equal(P.detectFormat(new Uint8Array(0), "CAS.UPS"), "ups");
    assert.equal(P.sourceCheck("ups", patch), "crc");
    assert.deepEqual(P.applyPatch("ups", g.source, patch), P.applyUps(g.source, patch));
});

test("application en sens inverse : la cible redonne la source", () => {
    const g = paire();
    const patch = patchDe(g);
    assert.equal(sha(patch), "3e0481fa24284334b0b837e27614228459a152744128f38b2d8adbb7159f1e05");
    const sortie = P.applyUps(g.cible, patch);
    assert.equal(sortie.length, 200);
    assert.equal(sha(sortie), "acb411e1fd460b10aa8636b6cbea145b0f58b68f78dabce7e47798dec368ed66");
    assert.deepEqual(sortie, g.source);
});
