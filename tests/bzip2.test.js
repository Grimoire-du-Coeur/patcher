const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const P = require("../src/noyau.js");
require("../src/formats/bdf.js");

const sha = (octets) => createHash("sha256").update(octets).digest("hex");
const b64 = (s) => new Uint8Array(Buffer.from(s, "base64"));
const texte = (s) => new Uint8Array(Buffer.from(s, "utf8"));
const colle = (...parties) => new Uint8Array(Buffer.concat(parties));
const repete = (motif, n) => new Uint8Array(Buffer.alloc(n * motif.length, motif));

const ABIME = "Le fichier de patch BDF est corrompu ou incomplet. Téléchargez-le à nouveau.";
const refus = (e) => e instanceof P.PatchError && e.message === ABIME;

// Flux réels : bz2.compress de Python 3.12.10
const TEXTE1 = "QlpoMTFBWSZTWZICmZcAAAbdgAAQQAUwEAiANiPTECAAIpkBoAZqFGjIGjTI0gqlXVERFJ1pm5GYwYafBDheUZiPi7kinChISQFMy4A=";
const TEXTE9 = "QlpoOTFBWSZTWZzH/a8AAAbdgAAQQAUQMAiANiPTECAAMUaMgaNMjQoyDQAZqGqwTVEqtn2mTqsxAg0+A+Q8ozEfF3JFOFCQnMf9rw==";
const A5000 = "QlpoOTFBWSZTWTlk6fkAAAmBIKAAAIAACCAAIKU0GY1GwTxdyRThQkDlk6fk";
const VIDE = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const HUIT = "25383878dbb486e4bd09527b2db6bcc32f27337bbdbbba8152dafdb79826973d";

// [nom, données reconstruites, base64, sha256 des données]
const FLUX = [
    ["vide, niveau 1", new Uint8Array(0), "QlpoMRdyRThQkAAAAAA=", VIDE],
    ["vide, niveau 9", new Uint8Array(0), "QlpoORdyRThQkAAAAAA=", VIDE],
    ["texte, niveau 1", texte("Grimoire du Coeur : bzip2, niveau 1.\n"), TEXTE1,
        "535c58631e8ecb8b3bf1ca962f6719275eb6c9c24f4b710f7356482ab6cf5d3f"],
    ["texte, niveau 9", texte("Grimoire du Coeur : bzip2, niveau 9.\n"), TEXTE9,
        "107a9bce20ee2e1b8f70258ec2676b30ef17451ce36964b730257fcff93f89fe"],
    ["a x 5000", repete("a", 5000), A5000,
        "c526c6222044dab5674de9c4ac7f4566ebb5e4d8bf9d8ea34c9cc8a7cc3c869c"],
    ["courtes répétitions", colle(new Uint8Array(259), new Uint8Array(4).fill(1), new Uint8Array(5).fill(2), new Uint8Array(3).fill(3)),
        "QlpoMTFBWSZTWQRZWjIAAAFAAPgAAAggADDNAJNTJnMKscDS94u5IpwoSAIsrRkA",
        "28ce2247606936277a64ab164da31c484ae53c998888024e145db0a704d92ea0"],
    ["ab x 60000 (2 blocs)", repete("ab", 60000),
        "QlpoMTFBWSZTWfFLiycAYaMBADAAIAAwgCkZQlBaoSguYoKyTKazW4MiVAAnGQIAYABAAEFIEGShUaKFRxdyRThQkE9Wh2U=",
        "f4232467e48fdde81e442ee74572884b1e4015cb947cf18db1d0a8b85d5013b8"],
    ["abcdefgh x 30000 (3 blocs)", repete("abcdefgh", 30000),
        "QlpoMTFBWSZTWbjbFCIAGGiBAD/AIABwQwIClQB6EoLmUSgtIlBbRKC4iUFuEoLsJQXoSgvmKCskymslprTcwA9BcCAH+AQADghgQFKgDyJQWESgswlBahKC3CUFnkJQXUSgvIlBfMUFZJlNZFHj3PQATjAEAP8AgAHBDAgKVAHihUYKFRjJQqNShUblCo5KFR2UKj0oVHxdyRThQkK1/6ns",
        HUIT],
    ["abcdefgh x 30000 (1 bloc)", repete("abcdefgh", 30000),
        "QlpoOTFBWSZTWWROnTIAOpeBAD/AIABgKVABDAjwUSVgKJKyFElaCiSthRJXAokroUSV4KJK+LuSKcKEgyJ06ZA=",
        HUIT]
];

for (const [nom, donnees, code, somme] of FLUX) {
    test("flux réel : " + nom, () => {
        assert.equal(sha(donnees), somme);
        const sortie = P.bunzip2(b64(code));
        assert.equal(sha(sortie), somme);
        assert.deepEqual(sortie, donnees);
        // max égal à la taille : accepté
        assert.equal(sha(P.bunzip2(b64(code), donnees.length)), somme);
    });
}

test("les 256 valeurs d'octet", () => {
    const flux = b64("QlpoOTFBWSZTWba17pUAAAB/////////////////////////////////////////////sADFUgAAAAAAAAAAAAAAAAAAAAABMAmAAAAAAAAAAAAAAEwABMAEmAAmAAJgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAkwAEwABMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPwCAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8gISIjJCUmJygpKissLS4vMDEyMzQ1Njc4OTo7PD0+P0BBQkNERUZHSElKS0xNTk9QUVJTVFVWV1hZWltcXV5fYGFiY2RhYmNkZWZnaGlqa2xtbm9wcXJzdHV2d3h5ent8fX5/gIGCg4SFhoeIiYqLjI2Oj5CRkpWWl5iZmpucnZ6foKGio6SlpqeoqaqrrK2ur7CxsrO0tba3uLm6u7y9vr/AwcLDxMXGxcbHyMnKy8zNzs/Q0dLT1NXW19jZ2tvc3d7f4OHi4+Tl5ufo6err7O3u7/Dx8vP09fb3+Pn6+/z9F3JFOFCQtrXulQ=");
    assert.equal(flux.length, 425);
    const sortie = P.bunzip2(flux);
    assert.equal(sha(sortie), "40aff2e9d2d8922e47afd4648e6967497158785fbd1da870e7110266bf944880");
    assert.deepEqual(sortie, Uint8Array.from({ length: 256 }, (_, i) => i));
});

test("deux flux bout à bout", () => {
    const sortie = P.bunzip2(colle(b64(TEXTE1), b64(TEXTE9)));
    assert.deepEqual(sortie, texte("Grimoire du Coeur : bzip2, niveau 1.\nGrimoire du Coeur : bzip2, niveau 9.\n"));
    // max porte sur le total des flux
    assert.throws(() => P.bunzip2(colle(b64(TEXTE1), b64(TEXTE9)), sortie.length - 1), refus);
});

test("plage vide : résultat vide", () => {
    assert.deepEqual(P.bunzip2(new Uint8Array(0)), new Uint8Array(0));
});

test("flux coupé à toute longueur : refusé", () => {
    const flux = b64(TEXTE1);
    for (let n = 1; n < flux.length; n++) {
        assert.throws(() => P.bunzip2(flux.subarray(0, n)), refus, "longueur " + n);
    }
});

test("un bit changé : refusé", () => {
    const flux = b64(TEXTE1);
    const cas = {
        "CRC du bloc": 10,
        "données": flux.length >> 1,
        "CRC du flux": flux.length - 3 // le dernier octet contient du bourrage
    };
    for (const [nom, i] of Object.entries(cas)) {
        const abime = flux.slice();
        abime[i] ^= 0x10;
        assert.throws(() => P.bunzip2(abime), refus, nom);
    }
});

test("bit « randomisé » : refusé", () => {
    const flux = b64(TEXTE1);
    flux[14] ^= 0x80;
    assert.throws(() => P.bunzip2(flux), refus);
});

test("niveau 0 : refusé", () => {
    const flux = b64(TEXTE1);
    flux[3] = 0x30;
    assert.throws(() => P.bunzip2(flux), refus);
});

test("octets en trop après le flux : refusé", () => {
    assert.throws(() => P.bunzip2(colle(b64(TEXTE1), texte("xx"))), refus);
});

test("sortie plus grande que max : refusé", () => {
    assert.throws(() => P.bunzip2(b64(A5000), 4999), refus);
    assert.throws(() => P.bunzip2(b64(TEXTE1), 0), refus);
});

// Aller-retour avec la fabrique (sorties vérifiées à part par le module bz2 de Python)
const F = require("./outils/fabrique.js");

const ALLERS = [
    ["données au hasard", F.alea(41).octets(3000), "a49450790a0b3c95955d94a435e587dd8bae80393281e8d2059052d56b00d0b0", "ef8adcc8bf58432767f8db3085aea79f06e7bc82be02b87ce15722eb15cef49c"],
    ["octets répétés", repete("a", 5000), "c3538eddf6f170e1299616d1cb1cda5bbd4e801365a517f2c19bf8cd049640b0", "f0a2712d4b8be6d0cb4ff44228cc59b5487d645012aa56fd6e444fe2a4de615c"],
    ["entrée vide", new Uint8Array(0), "d3dda84eb03b9738d118eb2be78e246106900493c0ae07819ad60815134a8058", "c82685296a2d914c9acd6f6f6db1d1ad364f502b26af5e6ca8874c09880d5cf9"]
];

for (const [nom, donnees, somme9, somme1] of ALLERS) {
    test("aller-retour fabrique : " + nom, () => {
        for (const [niveau, somme] of [[9, somme9], [1, somme1]]) {
            const flux = F.bzip2(donnees, { niveau });
            assert.equal(sha(flux), somme);
            const sortie = P.bunzip2(flux);
            assert.deepEqual(sortie, donnees);
        }
    });
}

test("fabrique : plus d'un bloc refusé", () => {
    assert.throws(() => F.bzip2(F.alea(42).octets(100000), { niveau: 1 }), RangeError);
});
