const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const P = require("../src/noyau.js");
require("../src/formats/ppf.js");
const F = require("./outils/fabrique.js");

const sha = (o) => createHash("sha256").update(o).digest("hex");

// Le refus doit porter le même message qu'aujourd'hui, en français et en anglais.
function refuse(appel, cle, ...args) {
    try {
        for (const langue of ["fr", "en"]) {
            P.setLang(langue);
            const m = P.messages[langue][cle];
            const message = typeof m === "function" ? m(...args) : m;
            assert.throws(appel, (e) => e instanceof P.PatchError && e.message === message);
        }
    } finally {
        P.setLang("fr");
    }
}

function appliquer(source, patch) {
    const warnings = [];
    const sortie = P.applyPatch("ppf", source, patch, { warnings });
    return { sortie, warnings };
}

// Paire assez longue (40000 octets) pour les deux positions du contrôle de bloc.
function grande(graine) {
    const { source, cible } = F.paire(F.alea(graine), { taille: 40000 });
    return { source, cible, blocs: F.differences(source, cible, 255) };
}

// Copie dont un octet est changé.
function alterer(octets, position) {
    const copie = octets.slice();
    copie[position] ^= 0xFF;
    return copie;
}

test("détection : versions 1 à 3 seulement", () => {
    for (const v of ["1", "2", "3"]) assert.equal(P.detectFormat(F.texte("PPF" + v + "0"), ""), "ppf");
    assert.equal(P.detectFormat(F.texte("PPF00"), ""), null);
    assert.equal(P.detectFormat(F.texte("PPF40"), ""), null);
    assert.equal(P.detectFormat(F.texte("PPF3"), ""), null);
    assert.equal(P.detectFormat(F.texte("inconnu"), "essai.PPF"), "ppf");
});

test("PPF1 : appliqué, rien à vérifier sur la source", () => {
    const { source, cible } = F.paire(F.alea(101), { taille: 600, tailleCible: 700 });
    const patch = F.ppf({ version: 1, blocs: F.differences(source, cible, 255) });
    const { sortie, warnings } = appliquer(source, patch);
    assert.equal(sha(patch), "7cb62d77bed28361373fa9d63b223be968f0a56e784cd34092290fc198f4c652");
    assert.equal(sha(sortie), "0bea4ef87bae7130f712143d5a7a7cd60cf9b48294cd4071f2f638440a8d9e21");
    assert.deepEqual(sortie, cible);
    assert.deepEqual(warnings, []);
    assert.equal(P.sourceCheck("ppf", patch), "aucun");
});

test("PPF1 : une mauvaise source est acceptée", () => {
    const { source, cible } = F.paire(F.alea(101), { taille: 600, tailleCible: 700 });
    const patch = F.ppf({ version: 1, blocs: F.differences(source, cible, 255) });
    const { sortie, warnings } = appliquer(F.alea(102).octets(600), patch);
    assert.equal(sha(patch), "7cb62d77bed28361373fa9d63b223be968f0a56e784cd34092290fc198f4c652");
    assert.equal(sha(sortie), "b4cf4c91016892c47ba01815737639dc32993b02b09dcfdfef6cebdd6087f5eb");
    assert.deepEqual(warnings, []);
});

test("PPF2 : appliqué, taille et bloc de contrôle conformes", () => {
    const { source, cible, blocs } = grande(201);
    const patch = F.ppf({ version: 2, blocs, source });
    const { sortie, warnings } = appliquer(source, patch);
    assert.equal(sha(patch), "aa624670006af646facdbaf8d5b47f7118ca2ecb7ee11e59732275ab561651f2");
    assert.equal(sha(sortie), "df65340b1b04f57475cb596bc5f2bf90af7cbd3086e60d12b6cd9480218a4771");
    assert.deepEqual(sortie, cible);
    assert.deepEqual(warnings, []);
    assert.equal(P.sourceCheck("ppf", patch), "taille");
});

test("PPF2 : source d'une autre taille refusée", () => {
    const { source, blocs } = grande(201);
    const patch = F.ppf({ version: 2, blocs, source });
    assert.equal(sha(patch), "aa624670006af646facdbaf8d5b47f7118ca2ecb7ee11e59732275ab561651f2");
    refuse(() => appliquer(source.subarray(0, 39999), patch), "tailleMismatch", 40000, 39999);
});

test("PPF2 : bloc de contrôle différent, alerte et non refus", () => {
    const { source, blocs } = grande(201);
    const patch = F.ppf({ version: 2, blocs, source });
    const { sortie, warnings } = appliquer(alterer(source, 0x9320), patch);
    assert.equal(sha(patch), "aa624670006af646facdbaf8d5b47f7118ca2ecb7ee11e59732275ab561651f2");
    assert.equal(sha(sortie), "777379235ecbecff2be62a2121bb9003d99705284cfba1688ab499f73427f4ec");
    assert.deepEqual(warnings, [P.messages.fr.ppfBlock]);
    try {
        P.setLang("en");
        assert.deepEqual(appliquer(alterer(source, 0x9320), patch).warnings, [P.messages.en.ppfBlock]);
    } finally {
        P.setLang("fr");
    }
    // Sans tableau d'alertes, l'application réussit quand même.
    assert.equal(sha(P.applyPpf(alterer(source, 0x9320), patch)), "777379235ecbecff2be62a2121bb9003d99705284cfba1688ab499f73427f4ec");
});

for (const [typeImage, position, autre, hPatch, hSortie, hAlerte] of [
    [0, 0x9320, 0x80A0, "172aad9bcdb31a3aed919b2de0079fee616802e24a66f9eba8948bf2dd3ee055", "48ada314dbb72e13fb3c5021b6370d1d0802d57e7b2a2ce85d462a2c15f44621", "233811b95705e0f351dbce4e01b4f0368d4cabda72a68e7dc272016c086a0453"],
    [1, 0x80A0, 0x9320, "57081133effc0cdfe3af3be17f0b67f9b4263fc722cccc2996e8b0b504ad6c21", "48ada314dbb72e13fb3c5021b6370d1d0802d57e7b2a2ce85d462a2c15f44621", "118911fd91a8398deea9c2ac87e135f54ea0cef8959dd9b9b94e4b579304c232"]
]) {
    test("PPF3 : contrôle de bloc, type d'image " + typeImage, () => {
        const { source, cible, blocs } = grande(301);
        const patch = F.ppf({ version: 3, blocs, source, blockCheck: true, typeImage });
        const { sortie, warnings } = appliquer(source, patch);
        assert.equal(sha(patch), hPatch);
        assert.equal(sha(sortie), hSortie);
        assert.deepEqual(sortie, cible);
        assert.deepEqual(warnings, []);
        assert.equal(P.sourceCheck("ppf", patch), "bloc");

        const fausse = appliquer(alterer(source, position), patch);
        assert.equal(sha(fausse.sortie), hAlerte);
        assert.deepEqual(fausse.warnings, [P.messages.fr.ppfBlock]);
        // La position de l'autre type d'image n'est pas contrôlée.
        assert.deepEqual(appliquer(alterer(source, autre), patch).warnings, []);
    });
}

test("PPF3 sans contrôle de bloc : rien à vérifier", () => {
    const { source, cible } = F.paire(F.alea(302), { taille: 500 });
    const patch = F.ppf({ version: 3, blocs: F.differences(source, cible, 255) });
    assert.equal(sha(patch), "37318b8e852ced17d44a62a7cc01af4c68cab06ba4857d902187ee5a2e62a6af");
    assert.equal(sha(appliquer(source, patch).sortie), "3cd22a4ccad1f2927b58190947afc2df07d806c029d2957530e114d2263d7cf4");
    assert.deepEqual(appliquer(source, patch).sortie, cible);
    assert.equal(P.sourceCheck("ppf", patch), "aucun");
});

test("PPF3 : les données d'annulation sont sautées", () => {
    const { source, cible } = F.paire(F.alea(303), { taille: 500 });
    const blocs = F.differences(source, cible, 255).map((b) =>
        ({ ...b, ancien: source.slice(b.offset, b.offset + b.data.length) }));
    const patch = F.ppf({ version: 3, blocs, annulation: true });
    assert.equal(sha(patch), "b4f4b0bb15ce68d6b09d8348edf529f8b9ce67535ca9de97e23c849aeec50e3e");
    assert.equal(sha(appliquer(source, patch).sortie), "54be233d43c8ad44b86df5cf3c6fb42b2076f25065b4a53a97fe1d076d79f82e");
    assert.deepEqual(appliquer(source, patch).sortie, cible);
    // Appliquer une seconde fois ne revient pas en arrière.
    assert.deepEqual(appliquer(cible, patch).sortie, cible);
});

test("description FILE_ID.DIZ en fin de patch", () => {
    const { source, cible, blocs } = grande(401);
    for (const [version, hPatch] of [[1, "a6b0b0d769d2475262c87048077b4d99f977a747335c5e39d8d9017314fb124a"], [2, "a69fedeb5d957fafa7558037e967ade4b13b618ba292e9e06e26b8020bfc58fd"], [3, "0085103f3ce75851bdd9e9734b7229d73e99d40952cb75a6f2c4b9cd76157416"]]) {
        const patch = F.ppf({ version, blocs, source, diz: "Essai de description" });
        assert.equal(sha(patch), hPatch);
        assert.equal(sha(appliquer(source, patch).sortie), "9dc3dce28ee89bad902b625d36b799b27e5d918b68b03bd232cc243a77a443a3");
        assert.deepEqual(appliquer(source, patch).sortie, cible);
    }
});

test("offset démesuré refusé", () => {
    const source = F.alea(501).octets(64);
    const loin = F.ppf({ version: 3, blocs: [{ offset: 4294967296 * 3 + 5, data: F.texte("abcd") }] });
    const loin1 = F.ppf({ version: 1, blocs: [{ offset: 0xFFFFFF00, data: F.texte("abcd") }] });
    assert.equal(sha(loin), "401a77aa06fdc09d9f959221ce1668102cb4f8d533b2be21c4b25b104c06926e");
    assert.equal(sha(loin1), "c66446792b6ab87b8874204e820a67b6591a0f865dab5eca8554e563b6d95fb1");
    refuse(() => appliquer(source, loin), "badPatch", "PPF");
    refuse(() => appliquer(source, loin1), "badPatch", "PPF");
});

test("patch tronqué", () => {
    const { source, blocs } = grande(601);
    const v1 = F.ppf({ version: 1, blocs: [{ offset: 3, data: F.texte("abcd") }, { offset: 20, data: F.texte("efgh") }] });
    const v2 = F.ppf({ version: 2, blocs, source });
    const v3 = F.ppf({ version: 3, blocs, source });
    const v3bloc = F.ppf({ version: 3, blocs, source, blockCheck: true });
    assert.equal(sha(v1), "8b3faa9b157b0651c444d33ecb02edb53d20cfec4439220173f3c6897ece932f");
    assert.equal(sha(v2), "4e147e959da512c308361369a8d981bf8b0f5b6a5aac637cd630e80504ee97b8");
    assert.equal(sha(v3), "1c05c2a0587c9253c747b2ffcd283524c52331da7b193085cdbf45707d012d92");
    assert.equal(sha(v3bloc), "e2c4efa182c12c3b0388488e4a6d6839077da1f56303275a925d8025a8739a74");
    const cas = [
        v1.subarray(0, 4), v1.subarray(0, 55), v1.subarray(0, 60), v1.subarray(0, v1.length - 1),
        v2.subarray(0, 1083), v2.subarray(0, v2.length - 1),
        v3.subarray(0, 59), v3.subarray(0, 68), v3bloc.subarray(0, 1083)
    ];
    for (const patch of cas) refuse(() => appliquer(source, patch), "badPatch", "PPF");
    // Coupé entre deux blocs, le patch reste bien formé : il est accepté.
    assert.equal(sha(appliquer(source, v1.subarray(0, 65)).sortie), "58cf79c8e66d94fdd991acbbb61aa63f385ab61ea0c854028015a8a911913f21");
});

test("patch abîmé", () => {
    const source = F.alea(701).octets(100);
    const patch = F.ppf({ version: 1, blocs: [{ offset: 3, data: F.texte("abcd") }] });
    assert.equal(sha(patch), "7e9006f8838382895c3bd4cedf837812324bfe24adefcaa6cc6439abd9cb6459");
    refuse(() => appliquer(source, alterer(patch, 0)), "pasUnPatch", "PPF");
    refuse(() => appliquer(source, F.concat(F.texte("PPF4"), patch.subarray(4))), "pasUnPatch", "PPF");
    refuse(() => appliquer(source, alterer(patch, 60)), "badPatch", "PPF"); // longueur du bloc
    // Un octet de données changé ne se voit pas : PPF n'a pas de somme de contrôle.
    assert.equal(sha(appliquer(source, alterer(patch, 61)).sortie), "bbf27457746d9361b639ac7db20eee134a0d5c476951bf0979691fe6d0c587f1");
});

test("moins de quatre octets : « corrompu » et non « pas un patch »", () => {
    refuse(() => appliquer(new Uint8Array(8), F.texte("PPF")), "badPatch", "PPF");
});
