const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const P = require("../src/noyau.js");
require("../src/formats/bps.js");
const F = require("./outils/fabrique.js");

const sha = (octets) => createHash("sha256").update(octets).digest("hex");

const PAS_UN_PATCH = "Ce fichier n'est pas un patch BPS valide. Vérifiez que vous avez choisi le bon fichier, ou téléchargez-le à nouveau.";
const ABIME = "Le fichier de patch BPS est corrompu ou incomplet. Téléchargez-le à nouveau.";
const SORTIE = "Le résultat ne correspond pas à ce que le patch annonce (CRC32 de sortie incorrect). Repartez d'une copie propre du jeu.";

const refus = (message) => (e) => e instanceof P.PatchError && e.message === message;

// Données inventées : source de 200 octets, cible de 260.
const paire = () => F.paire(F.alea(21), { taille: 200, tailleCible: 260 });
const patchDe = (g) => F.bps(g);

test("patch valide", () => {
    const g = paire();
    const patch = patchDe(g);
    assert.equal(sha(patch), "88507833c4258c87ebd829c0854a687b0fb1f0302d7e22b62359ce6e1b072524");
    const sortie = P.applyBps(g.source, patch);
    assert.equal(sha(sortie), "89b4274d83289f0c8d0cd3406083ec947899fc4e6101d4bdb7382160d482f14b");
    assert.deepEqual(sortie, g.cible);
});

test("copies depuis la source (en arrière) et depuis la cible (avec recouvrement)", () => {
    const src = paire().source;
    const actions = [
        { type: "sourceCopy", offset: 100, longueur: 20 },
        { type: "sourceCopy", offset: 10, longueur: 15 }, // recul
        { type: "targetRead", data: F.texte("ab") },
        { type: "targetCopy", offset: 35, longueur: 9 } // relit ce qu'elle écrit
    ];
    const cible = F.concat(src.subarray(100, 120), src.subarray(10, 25), F.texte("ab"), F.texte("ababababa"));
    const patch = F.bps({ source: src, cible, actions });
    assert.equal(sha(patch), "42f8c4f49ffc4d535a7a6a92038a9c6bca4bf61603b074a849cd3e3704088909");
    const sortie = P.applyBps(src, patch);
    assert.equal(sha(sortie), "8aa4eb318e36ead4589bbb59a0e5596a68f8790eb1cfcdb4dac1c5f4bd563912");
    assert.deepEqual(sortie, cible);
});

test("mauvaise source : le message donne les deux CRC32", () => {
    const g = paire();
    const patch = patchDe(g);
    assert.equal(sha(patch), "88507833c4258c87ebd829c0854a687b0fb1f0302d7e22b62359ce6e1b072524");
    const autre = g.source.slice();
    autre[0] ^= 1;
    assert.throws(() => P.applyBps(autre, patch), refus("Ce patch attend une autre version du jeu (CRC32 attendu 6A3BF5F8, trouvé 565E9915). Repartez d'une copie propre de la bonne version."));
    // Mauvaise taille : même refus.
    assert.throws(() => P.applyBps(g.source.slice(0, -1), patch), refus("Ce patch attend une autre version du jeu (CRC32 attendu 6A3BF5F8, trouvé 84BF7AB4). Repartez d'une copie propre de la bonne version."));
    P.setLang("en");
    try {
        assert.throws(() => P.applyBps(autre, patch), refus("This patch expects a different version of the game (expected CRC32 6A3BF5F8, found 565E9915). Start again from a clean copy of the right version."));
    } finally {
        P.setLang("fr");
    }
});

test("mauvaise signature : refusé", () => {
    const g = paire();
    const patch = patchDe(g);
    patch[0] = 0x51;
    assert.equal(sha(patch), "5503557ee1f3bab85884e2703ddc9f5f7c57f7a85a2d2f1ce7556cfe252ee02a");
    assert.throws(() => P.applyBps(g.source, patch), refus(PAS_UN_PATCH));
});

test("patch coupé : refusé", () => {
    const g = paire();
    const entier = patchDe(g);
    const coupes = [entier.slice(0, 10), entier.slice(0, -1), entier.slice(0, -20)];
    assert.equal(sha(F.concat(...coupes)), "1c97c4c3b91a96ec1bf60520fe88d0b8d1629aa675f8725a173abf3663045ea5");
    for (const patch of coupes) assert.throws(() => P.applyBps(g.source, patch), refus(ABIME));
});

test("patch abîmé (CRC32 du patch faux) : refusé", () => {
    const g = paire();
    const patch = patchDe(g);
    patch[patch.length >> 1] ^= 0xFF;
    assert.equal(sha(patch), "c50cefac32a48534fa1dbcc7b06262a906023a715f5ec5ad90a20835ed7382af");
    assert.throws(() => P.applyBps(g.source, patch), refus(ABIME));
});

test("CRC32 de sortie faux : refusé", () => {
    const g = paire();
    const corps = patchDe(g).slice(0, -4);
    corps[corps.length - 1] ^= 0xFF; // CRC32 de la cible, puis patch signé à nouveau
    const patch = F.signer(corps);
    assert.equal(sha(patch), "ee66358bae4a7d3d508343c5df3db482e38fbf9f761175d32ac8a85b087cf048");
    assert.throws(() => P.applyBps(g.source, patch), refus(SORTIE));
});

test("déclaration du format", () => {
    const g = paire();
    const patch = patchDe(g);
    assert.equal(sha(patch), "88507833c4258c87ebd829c0854a687b0fb1f0302d7e22b62359ce6e1b072524");
    assert.equal(sha(P.applyBps(g.source, patch)), "89b4274d83289f0c8d0cd3406083ec947899fc4e6101d4bdb7382160d482f14b");
    assert.equal(P.detectFormat(patch, "sans-extension"), "bps");
    assert.equal(P.detectFormat(new Uint8Array(0), "CAS.BPS"), "bps");
    assert.equal(P.sourceCheck("bps", patch), "crc");
    assert.deepEqual(P.applyPatch("bps", g.source, patch), P.applyBps(g.source, patch));
});
