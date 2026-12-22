const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const P = require("../src/noyau.js");
require("../src/formats/aps.js");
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

const appliquer = (source, patch) => P.applyPatch("aps", source, patch);

// Copie dont un octet est changé.
function alterer(octets, position) {
    const copie = octets.slice();
    copie[position] ^= 0xFF;
    return copie;
}

function gba(graine, taille, tailleCible) {
    const { source, cible } = F.paire(F.alea(graine), { taille, tailleCible });
    const patch = F.apsGba({ tailleSource: source.length, tailleCible: cible.length, blocs: F.blocsApsGba(source, cible) });
    return { source, cible, patch };
}

function n64(graine, cartouche) {
    const { source, cible } = F.paire(F.alea(graine), { taille: 600, tailleCible: 700 });
    const patch = F.apsN64({ n64: cartouche, tailleCible: cible.length, enregistrements: F.differences(source, cible, 255) });
    return { source, cible, patch };
}

for (const [nom, cartouche, hPatch, hSortie] of [
    ["simple", false, "1dc7bd39fbba93c6917023160b9b156e8af9e660466f20fec2a3e78f59b42487", "0bea4ef87bae7130f712143d5a7a7cd60cf9b48294cd4071f2f638440a8d9e21"],
    ["cartouche", true, "f528dae90c1f8a602195e7fe4449d961a64842776b835d8493d3b7540d935b64", "0bea4ef87bae7130f712143d5a7a7cd60cf9b48294cd4071f2f638440a8d9e21"]
]) {
    test("APS N64 " + nom + " : appliqué, rien à vérifier sur la source", () => {
        const { source, cible, patch } = n64(101, cartouche);
        assert.equal(sha(patch), hPatch);
        assert.equal(sha(appliquer(source, patch)), hSortie);
        assert.deepEqual(appliquer(source, patch), cible);
        assert.equal(P.detectFormat(patch.subarray(0, 16), ""), "aps");
        assert.equal(P.sourceCheck("aps", patch), "aucun");
    });
}

test("APS N64 : répétition (RLE) qui agrandit la sortie", () => {
    const source = F.alea(102).octets(100);
    const patch = F.apsN64({ tailleCible: 100, enregistrements: [{ offset: 90, longueur: 30, valeur: 0x5A }] });
    const sortie = appliquer(source, patch);
    assert.equal(sha(patch), "74da221599f5d38a7b7eb666987ec4bf60f004792d2d680831740603d404e977");
    assert.equal(sha(sortie), "615abf2d9eab8057dea11d1d6887d712ffc3b5aa339b37930c1c680bb5823228");
    assert.equal(sortie.length, 120);
});

test("APS GBA : appliqué sur deux blocs, taille de la source vérifiée", () => {
    const { source, cible, patch } = gba(201, 70000, 70500);
    assert.equal(patch.length, 12 + 2 * 0x10008);
    assert.equal(sha(patch), "4fc7677f67f6997690e1bf3f35a167d15ac4c874b73710f7e935da629d022c3f");
    assert.equal(sha(appliquer(source, patch)), "674458141172a421c2bd9e9908750187971cd9c1f0da85fbe59cce6b713de8ed");
    assert.deepEqual(appliquer(source, patch), cible);
    assert.equal(P.detectFormat(patch.subarray(0, 16), ""), "aps");
    assert.equal(P.sourceCheck("aps", patch), "taille");
});

test("APS GBA : sortie plus courte que la source", () => {
    const { source, cible, patch } = gba(202, 900, 500);
    assert.equal(sha(patch), "829368cce3b8743611db2c003fb9437c61a1d592c0f15748986a10c75fe552ee");
    assert.equal(sha(appliquer(source, patch)), "652fd9ae60eccaea746c6297c910e3cb7e30efe97f9e0878ff1e011003294943");
    assert.deepEqual(appliquer(source, patch), cible);
});

test("APS GBA : source d'une autre taille refusée", () => {
    const { source, patch } = gba(203, 900, 900);
    assert.equal(sha(patch), "ff9c44db1e04ea1669f45d9d6345bdbc2417d14dcf4483d4a266ad2fca3c7afd");
    refuse(() => appliquer(source.subarray(0, 899), patch), "tailleMismatch", 900, 899);
});

test("méthode d'encodage inconnue", () => {
    const source = F.alea(301).octets(100);
    const patch = F.apsN64({ methode: 1, tailleCible: 100, enregistrements: [] });
    assert.equal(sha(patch), "abdaba99da6018bb5f0522eb73c2a14dfb78cdee87ca64dda1090aad03a3359d");
    refuse(() => appliquer(source, patch), "apsMethod");
});

test("tailles démesurées refusées", () => {
    const source = F.alea(401).octets(100);
    const cas = [
        [F.apsN64({ tailleCible: 0xFFFFFFFF, enregistrements: [] }), "de249653ba4bf1e669c8fe83c24de4009839daf08803fc9dfbf1f8034a3e0ab9"],
        [F.apsN64({ tailleCible: 100, enregistrements: [{ offset: 0xFFFFFFF0, data: F.texte("abcd") }] }), "285a7af9f63844c17cb08de15fe798b2a6abab7bb851c48c05aca77a6f9e24d6"],
        [F.apsN64({ tailleCible: 100, enregistrements: [{ offset: 0xFFFFFFF0, longueur: 9, valeur: 1 }] }), "cdb2306a5cd1ae24bfc13953d9d3b64d865a8aeac4801671dfaf4d9e69bad62e"],
        [F.apsGba({ tailleSource: 100, tailleCible: 0xFFFFFFFF, blocs: [] }), "23f5efcd069e37ac3b11af05d6af4bcac9e414fc0e15abe75ba3f1343ffd0b16"]
    ];
    for (const [patch, empreinte] of cas) {
        assert.equal(sha(patch), empreinte);
        refuse(() => appliquer(source, patch), "badPatch", "APS");
    }
});

test("patch tronqué", () => {
    const g = gba(501, 900, 900);
    const n = n64(502, false);
    const c = n64(502, true);
    assert.equal(sha(g.patch), "c629a0f84bc423ccd10543b59f60f470cc2a303540f3bbd713a89e67d3d42e5d");
    assert.equal(sha(n.patch), "53a3edb1c11a4b8e8e1d8368b1aa1bebd413c80ca62ae258850dc7448034f913");
    assert.equal(sha(c.patch), "df9f77871b66b8d055ff27cdca7e52f83deb0985e57ab448afda65942f087f21");
    const cas = [
        g.patch.subarray(0, 11), g.patch.subarray(0, 13), g.patch.subarray(0, g.patch.length - 1),
        n.patch.subarray(0, 60), n.patch.subarray(0, 63), n.patch.subarray(0, n.patch.length - 1),
        c.patch.subarray(0, 78)
    ];
    for (const patch of cas) refuse(() => appliquer(g.source, patch), "badPatch", "APS");
    // Coupé après l'en-tête ou un bloc entier, le patch reste bien formé : il est accepté.
    assert.equal(sha(appliquer(g.source, g.patch.subarray(0, 12))), "099ea3192576ed8dc5fef5c90e1834f04036e088c3b0d03abdfb0bebcb9b6914");
    assert.equal(sha(appliquer(n.source, n.patch.subarray(0, 61))), "6a41d5434453db464b9bc3fda03dc4d05e86f4c3ec4570e866884770138f61ac");
});

test("patch abîmé", () => {
    const { source, patch } = gba(601, 900, 900);
    assert.equal(sha(patch), "ea47d335902c93ee7546a3d6443c9a3486ad4b80b1ef4cc38ac0fa8ca7396303");
    refuse(() => appliquer(source, alterer(patch, 0)), "pasUnPatch", "APS");
    refuse(() => appliquer(source, F.texte("APS")), "pasUnPatch", "APS");
    // Un octet de XOR changé ne se voit pas : les CRC16 des blocs ne sont pas lus.
    assert.equal(sha(appliquer(source, alterer(patch, 25))), "74205a63bfa72b763f9998ef989a19a1cf7dd2e5195b1c93b30e2130a53a286a");
    // Un bloc placé au-delà de la sortie est ignoré.
    assert.equal(sha(appliquer(source, alterer(patch, 15))), "7641fd45417436cf17428979fd1ea0bc1db228389949ce7308cc090384d6daca");
});

test("une mauvaise source de bonne taille est acceptée", () => {
    const g = gba(701, 900, 900);
    const n = n64(702, false);
    assert.equal(sha(g.patch), "1f1c256bb184e8fdb65515a9e910652d0eaa9f30dc53d4e6ae18558d83c625fa");
    assert.equal(sha(n.patch), "69e8e24e74553efc691506e6b3c5c4d767ef31474112062a241dddbb50d73c2d");
    assert.equal(sha(appliquer(F.alea(703).octets(900), g.patch)), "8811fc99d5bb16105a6f603e843ff8b4c89599496b1f87379976ef13315f198a");
    assert.equal(sha(appliquer(F.alea(704).octets(600), n.patch)), "19a683e4333f18db220c03a0e6b86752aec8b9415d1271b720379fcc2c1d800c");
});

// Particularité conservée : "APS1" suivi d'une taille dont l'octet de poids faible vaut 0x30
// se lit "APS10". Le patch GBA est alors décodé comme un patch N64.
test("APS GBA de taille d'origine finissant par 0x30 : lu comme N64", () => {
    const { source, patch } = gba(801, 0x130, 0x130);
    assert.equal(sha(patch), "11fd33570895c2b89c3e45efe7f4c128259c1b9db105a32c4d9faee3fe6d9137");
    assert.equal(P.sourceCheck("aps", patch), "aucun");
    refuse(() => appliquer(source, patch), "badPatch", "APS");
});

test.todo("à faire : appliquer un APS GBA dont la taille d'origine finit par 0x30");
