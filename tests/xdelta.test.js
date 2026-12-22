const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const P = require("../src/noyau.js");
require("../src/formats/xdelta.js");
const F = require("./outils/fabrique.js");

const sha = (octets) => createHash("sha256").update(octets).digest("hex");
const lire = (octets) => (o, l) => octets.subarray(o, o + l);
const scan = (patch) => P.vcdiffScan(lire(patch), patch.length);

// Données communes, toutes inventées.
const { source, cible } = F.paire(F.alea(1), { taille: 600, tailleCible: 640 });
const fenetre = F.fenetreVcdiff(source, cible);
const patch = F.vcdiff({ fenetres: [fenetre] });
const cible2 = F.paire(F.alea(2), { taille: 600, tailleCible: 300 }).cible;
const fenetre2 = F.fenetreVcdiff(source, cible2);
const deuxFenetres = F.concat(patch, F.vcdiff({ fenetres: [fenetre2] }).subarray(5));

const SHA_SOURCE = "5727c8e20a6a3e0932b4a361dd9d75e8ac3f634a8daa5fade222cdfdd144c831";
const SHA_PATCH = "7ec13d6e539456c54cd2d21f1b8a6d994c45e5da0ce1a02de6b029127a4b33d9";
const SHA_CIBLE = "c0ad317b2dcd70c5876f516e70cb59488356c9a6a01c8b4838718d5de7aa85c9";
const SHA_DEUX = "fce88fee10e4deaad982f0c14881b4906516f53cde6e81aa514fae928aa34913";
const SHA_CIBLE_DEUX = "9326cfb2198afc4e1c19ab352971dec2d053013d0c49413482149e7199a98f7b";
const SHA_TRONQUE = "a0cc2bb7c2e75ce62f0e8b46c4bd870f296f3b384e3f9ee83d739c18e55f1299";

// Début de la section de données (dernière fenêtre : données, instructions, adresses).
const debutDonnees = patch.length - fenetre.adresses.length - fenetre.instructions.length - fenetre.donnees.length;

async function reussit(src, p, shaPatch, shaSortie, opts) {
    assert.equal(sha(p), shaPatch);
    const sortie = await P.applyXdelta(src, p, opts);
    assert.ok(sortie instanceof Uint8Array);
    assert.equal(sha(sortie), shaSortie);
}

async function corrompu(src, p, shaPatch) {
    assert.equal(sha(p), shaPatch);
    await assert.rejects(P.applyXdelta(src, p), (err) => {
        assert.ok(err instanceof P.PatchError);
        assert.equal(err.message, P.badPatch("xdelta").message);
        return true;
    });
}

async function mauvaisJeu(src, p, shaPatch, brut) {
    assert.equal(sha(p), shaPatch);
    await assert.rejects(P.applyXdelta(src, p), (err) => {
        assert.ok(err instanceof P.PatchError);
        assert.deepEqual(err.xdelta, { kind: "mismatch", code: -17712, raw: brut });
        assert.equal(err.message, P.outils.t("xdeltaMismatch") + "\n(code xdelta -17712)");
        return true;
    });
}

test("déclaration dans le registre", async () => {
    assert.equal(sha(source), SHA_SOURCE);
    assert.equal(P.detectFormat(patch.subarray(0, 5), "essai.bin"), "xdelta");
    assert.equal(P.detectFormat(new Uint8Array(5), "essai.VCDIFF"), "xdelta");
    assert.equal(P.detectFormat(new Uint8Array(5), "essai.xdelta"), "xdelta");
    assert.equal(P.sourceCheck("xdelta", patch), "aucun");
    assert.equal(sha(await P.applyPatch("xdelta", source, patch)), SHA_CIBLE);
});

test("patch valide, avec suivi de l'avancement", async () => {
    const suivi = [];
    await reussit(source, patch, SHA_PATCH, SHA_CIBLE, { progress: (n) => suivi.push(n) });
    assert.equal(suivi.at(-1), 640);
});

test("un suivi qui échoue ne change pas le résultat", async (t) => {
    t.mock.method(console, "error", () => {});
    await reussit(source, patch, SHA_PATCH, SHA_CIBLE, { progress: () => { throw new Error("affichage"); } });
});

test("deux fenêtres", async () => {
    await reussit(source, deuxFenetres, SHA_DEUX, SHA_CIBLE_DEUX);
});

test("coupé exactement entre deux fenêtres : accepté, comme sur le site", async () => {
    await reussit(source, deuxFenetres.subarray(0, patch.length), SHA_PATCH, SHA_CIBLE);
});

test("mauvaise source", async () => {
    await mauvaisJeu(F.alea(99).octets(600), patch, SHA_PATCH, "target window checksum mismatch");
});

test("source trop courte", async () => {
    await mauvaisJeu(source.subarray(0, 100), patch, SHA_PATCH, "source file too short");
});

test("message en anglais", async () => {
    assert.equal(sha(patch), SHA_PATCH);
    P.setLang("en");
    try {
        await assert.rejects(P.applyXdelta(F.alea(99).octets(600), patch),
            /^Error: This game does not match this patch[^]*\(xdelta code -17712\)$/);
    } finally {
        P.setLang("fr");
    }
});

test("pas un VCDIFF", async () => {
    const autre = F.texte("PATCHEOF");
    assert.equal(sha(autre), "50f16c2cddd8ac7a8ef5fb70d2c66fd25d1d33a35ad10707ee464138368753ea");
    await assert.rejects(P.applyXdelta(source, autre), (err) =>
        err instanceof P.PatchError && err.message === P.pasUnPatch("xdelta").message);
});

test("tronqué dans une fenêtre", async () => {
    const tronque = patch.subarray(0, patch.length - 7);
    assert.equal((await scan(tronque)).ok, false);
    await corrompu(source, tronque, SHA_TRONQUE);
});

test("abîmé dans les données : la somme de la fenêtre ne correspond plus", async () => {
    const abime = patch.slice();
    abime[debutDonnees] ^= 1;
    await mauvaisJeu(source, abime, "d364d18d7ee7d3713e5d3daafddcde6df1d7c3d52031558d8353be0ce33beb1e",
        "target window checksum mismatch");
});

test("abîmé dans les instructions : refus du moteur", async () => {
    const abime = patch.slice();
    abime[debutDonnees + fenetre.donnees.length] = 0xFF;
    assert.equal((await scan(abime)).ok, true);
    await corrompu(source, abime, "fe9596cc6c51c94c6f7d302e386d5af0e9965ae4453ff77dd166c1b064d96923");
});

test("résultat vide (code 0, aucun octet)", async () => {
    const vide = F.vcdiff({ fenetres: [F.fenetreVcdiff(source, new Uint8Array(0))] });
    assert.equal((await scan(vide)).ok, true);
    await corrompu(source, vide, "c61e6f60157e4b581891b9293afa2d901d213b06dc17db21e39c87bf93f9abb3");
});

test("vcdiffScan : chaîne valide", async () => {
    assert.equal(sha(deuxFenetres), SHA_DEUX);
    assert.deepEqual(await scan(deuxFenetres), { ok: true, windows: 2, reason: "" });
});

test("vcdiffScan : tronqué", async () => {
    const tronque = patch.subarray(0, patch.length - 7);
    assert.equal(sha(tronque), SHA_TRONQUE);
    assert.deepEqual(await scan(tronque), { ok: false, windows: 0, reason: "tronqué" });
});

test("vcdiffScan : octets en trop", async () => {
    const ff = F.concat(patch, [0xFF]);
    assert.equal(sha(ff), "2901de2e100d528aeb4d418814dad2e9de3bf8fc3d6199102dc451ea06c97afa");
    assert.equal((await scan(ff)).reason, "fenêtre invalide");
    const zero = F.concat(patch, [0]);
    assert.equal(sha(zero), "368ac95ab0ab05aaee5dec7dc01cb51d9c6ea1ad8d1c6b91329c8ce262d6a75f");
    assert.equal((await scan(zero)).ok, false);
    await corrompu(source, ff, "2901de2e100d528aeb4d418814dad2e9de3bf8fc3d6199102dc451ea06c97afa");
});

test("vcdiffScan : aucune fenêtre", async () => {
    const seul = Uint8Array.from([0xD6, 0xC3, 0xC4, 0, 0]);
    assert.deepEqual(await scan(seul), { ok: false, windows: 0, reason: "aucune fenêtre" });
    await corrompu(source, seul, "fce6da28d8109f505ea78ad636f40fc70a724445338288572816135cf577c807");
});

test("en-tête applicatif", async () => {
    const p = F.vcdiff({ fenetres: [fenetre], entete: F.texte("essai//essai/") });
    assert.deepEqual(await scan(p), { ok: true, windows: 1, reason: "" });
    await reussit(source, p, "69194b986c8100e24dad785c7f33543fec30e7519534de0038e4e2330d1471f9", SHA_CIBLE);
});

// Identifiant de compression secondaire annoncé, mais aucune section compressée.
for (const [nom, id, shaPatch] of [
    ["djw", 1, "b230b1b9f010de155168cf1c33e89733c8e5ca1cb1287e3bdbbe9d2daa2660bf"],
    ["lzma", 2, "af44cc50c906f0f885f43b72ed7c6b157636122507021af9107a7db45cc8b9d8"],
    ["fgk", 16, "2a367aaba3d948bc11429b58d627a7a608adc2abe9e67fe825da1d7c958c710f"]
]) {
    test("identifiant " + id + " (" + nom + ") dans l'en-tête, sans section compressée : accepté", async () => {
        await reussit(source, F.vcdiff({ fenetres: [fenetre], secondaire: id }), shaPatch, SHA_CIBLE);
    });
}

test("identifiant secondaire 9 : refusé", async () => {
    await corrompu(source, F.vcdiff({ fenetres: [fenetre], secondaire: 9 }),
        "809e1e2a505cd4e1289401148642f1502135711e00815f95e4f3576ba69a476e");
});

const patchLzma = F.vcdiff({ fenetres: [fenetre], lzma: true });

test("section lzma : flux xz ouvert", async () => {
    assert.ok(Buffer.from(patchLzma).includes(Buffer.from("fd377a585a00", "hex")));
    await reussit(source, patchLzma, "2c09fd6d10b4184c59fef5e581cb274540af1879db25624ee9c761e69afeeeac", SHA_CIBLE);
});

test("section lzma : la seconde fenêtre continue le même flux", async () => {
    // Seconde fenêtre faite à la main : un morceau LZMA2 non compressé, sans en-tête xz.
    const n = fenetre2.donnees.length;
    const donnees = F.concat(F.entierVcdiff(n), [2, ...F.u16be(n - 1)], fenetre2.donnees);
    const corps = F.concat(
        F.entierVcdiff(cible2.length), [1],
        F.entierVcdiff(donnees.length), F.entierVcdiff(fenetre2.instructions.length), F.entierVcdiff(fenetre2.adresses.length),
        F.u32be(F.adler32(cible2)), donnees, fenetre2.instructions, fenetre2.adresses);
    const seconde = F.concat([5], F.entierVcdiff(source.length), [0], F.entierVcdiff(corps.length), corps);
    await reussit(source, F.concat(patchLzma, seconde),
        "af1e69fb2801bfc5034e7231bf0aa5079da864462be884821b7af122afb8d79b", SHA_CIBLE_DEUX);
});

// 680 octets de texte inventé, compressés par liblzma (module lzma de Python, format xz,
// sans somme de contrôle). Les 58 premiers octets sont le flux avant sa fin.
const FLUX_XZ = Buffer.from("fd377a585a000000ff12d9410200210116000000742fe5a3e002a7001b5d00239c8926fe" +
    "07134142b8a68bab131be72418f2b8766695f9389400000000012fa8050000005b472642a8000afc020000000000595a", "hex");

function patchCompresse(flux) {
    const texte = F.texte("Grimoire invente ".repeat(40));
    const donnees = F.concat(F.entierVcdiff(texte.length), flux);
    const instructions = [1, ...F.entierVcdiff(texte.length)];
    const corps = F.concat(
        F.entierVcdiff(texte.length), [1],
        F.entierVcdiff(donnees.length), F.entierVcdiff(instructions.length), [0],
        F.u32be(F.adler32(texte)), donnees, instructions);
    return F.concat([0xD6, 0xC3, 0xC4, 0, 1, 2, 4], F.entierVcdiff(corps.length), corps);
}

test("section lzma réellement compressée, flux ouvert", async () => {
    await reussit(new Uint8Array(0), patchCompresse(FLUX_XZ.subarray(0, 58)),
        "f038e23483a1228c1fab76e5777b0a7de65c231e85fe8462c2d981ea7a0df6d1",
        "457149a2c4f80d1bd1f0ae481f0c477924ae3dba841029b2902331eb5f27698c");
});

test("section lzma terminée (fin de flux xz) : refusée", async () => {
    await corrompu(new Uint8Array(0), patchCompresse(FLUX_XZ),
        "a7d2f409a9b953ffacecf65a5b505024285c43714ea6ccfdd91def9f06472f98");
});

// Fautes de la machine : provoquées par une source factice dont la lecture échoue.
const sourceEnPanne = (message) => ({ length: 600, subarray: () => { throw new Error(message); } });

for (const [cas, message] of [
    ["espace", "Quota exceeded"],
    ["mémoire", "Array buffer allocation failed"],
    ["moteur", "panne inconnue"]
]) {
    test("erreur sans code (" + cas + ") : XdeltaError, pas PatchError", async () => {
        assert.equal(sha(patch), SHA_PATCH);
        await assert.rejects(P.applyXdelta(sourceEnPanne(message), patch), (err) => {
            assert.equal(err.name, "XdeltaError");
            assert.ok(!(err instanceof P.PatchError));
            assert.equal(err.raw, message);
            assert.equal(err.code, undefined);
            return true;
        });
    });
}

test("le message passe avant le code : somme fausse sans code", async () => {
    assert.equal(sha(patch), SHA_PATCH);
    await assert.rejects(P.applyXdelta(sourceEnPanne("checksum mismatch"), patch), (err) => {
        assert.ok(err instanceof P.PatchError);
        assert.equal(err.message, P.outils.t("xdeltaMismatch"));
        assert.deepEqual(err.xdelta, { kind: "mismatch", code: undefined, raw: "checksum mismatch" });
        return true;
    });
});

test.todo("à faire : section djw produite par un vrai xdelta3");
test.todo("à faire : section fgk produite par un vrai xdelta3");
test.todo("à faire : section lzma produite par un vrai xdelta3");

test("xdeltaCleanup : sans effet dans Node", async () => {
    await P.xdeltaCleanup();
});
