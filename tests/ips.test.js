const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const P = require("../src/noyau.js");
require("../src/formats/ips.js");
const F = require("./outils/fabrique.js");

const sha = (octets) => createHash("sha256").update(octets).digest("hex");

const PAS_UN_PATCH = "Ce fichier n'est pas un patch IPS valide. Vérifiez que vous avez choisi le bon fichier, ou téléchargez-le à nouveau.";
const ABIME = "Le fichier de patch IPS est corrompu ou incomplet. Téléchargez-le à nouveau.";

const refus = (message) => (e) => e instanceof P.PatchError && e.message === message;

// Source commune, inventée : 400 octets.
const source = () => F.alea(11).octets(400);

test("patch valide", () => {
    const g = F.paire(F.alea(1), { taille: 300 });
    const patch = F.ips(F.differences(g.source, g.cible));
    assert.equal(sha(patch), "630ecf25f20dc328f151d7d60146893673598aed648835139704ffce8509a754");
    const sortie = P.applyIps(g.source, patch);
    assert.equal(sha(sortie), "c11c0b1a1addb994db64ef5754c1dc548ebc050bd07393cda1346fc92a846ce5");
    assert.deepEqual(sortie, g.cible);
});

test("enregistrements RLE, dont un qui agrandit le fichier", () => {
    const src = source();
    const patch = F.ips([{ offset: 4, longueur: 10, valeur: 0xAB }, { offset: 396, longueur: 20, valeur: 7 }]);
    assert.equal(sha(patch), "3f660ae1589bf49be2ce6a57c76702329b6489a692350fddfc28157e16c05da0");
    const sortie = P.applyIps(src, patch);
    assert.equal(sortie.length, 416);
    assert.equal(sha(sortie), "f9b8404acee89807c00fbca43f2bad92d99ddf1aa003a708f636b482df1d8a47");
});

test("troncature écrite après EOF", () => {
    const patch = F.ips([{ offset: 2, data: F.texte("abc") }], 100);
    assert.equal(sha(patch), "fb62c2d25d601ebc59d836dd49972b66bc67bbf393dc12039db0998741985c90");
    const sortie = P.applyIps(source(), patch);
    assert.equal(sortie.length, 100);
    assert.equal(sha(sortie), "3218c42bb00a9e9b0cead1e17ed883ee169e1961814ff4b9b174e76ca8a9aa1c");
});

test("octets après la troncature ignorés", () => {
    const patch = F.concat(F.ips([], 100), F.texte("suite"));
    assert.equal(sha(patch), "0df4d5150d77c30b8be8b4fcd504562089ca4692399717e35c4384519e62fbd8");
    assert.equal(sha(P.applyIps(source(), patch)), "616c4d10aae1d5cfccdb89f776dbe163cbdf1d9525e86d3c1e5044445999e462");
});

test("un ou deux octets après EOF ignorés (troncature incomplète)", () => {
    const un = F.concat(F.ips([]), [1]);
    assert.equal(sha(un), "9663e26d9d8d0697d257b0dba14f118efe7f971b1b2ff8cb519866ef27db0005");
    assert.equal(sha(P.applyIps(source(), un)), "733aab8e4c1c30c6610cc1cc324833baf88b589859ec33050b7c72462c0cedca");
    const patch = F.concat(F.ips([]), [0, 1]);
    assert.equal(sha(patch), "402890dcc3b918463d0838f5ba05f77083bafa672d827c465c0cf5e5b6df0d3e");
    const sortie = P.applyIps(source(), patch);
    assert.equal(sortie.length, 400);
    assert.equal(sha(sortie), "733aab8e4c1c30c6610cc1cc324833baf88b589859ec33050b7c72462c0cedca");
});

test("trois octets ou plus après EOF sont lus comme une troncature", () => {
    const patch = F.concat(F.ips([]), [0, 0, 50, 9, 9]);
    assert.equal(sha(patch), "9737e14529ab7833d70cd618ad86ba8816260d2f410657d15eb58d4a85a658b2");
    const sortie = P.applyIps(source(), patch);
    assert.equal(sortie.length, 50);
    assert.equal(sha(sortie), "4095ba0c8b4fb9e71caef7fc5f8b843398f07aabd0c75e5f728659fb514f4681");
});

test("sans EOF : refusé", () => {
    const patch = F.ips([{ offset: 2, data: F.texte("abc") }]).slice(0, -3);
    assert.equal(sha(patch), "5a43d6ca3b288a25a9a9bfdd2fc2d21cae9b43a886a9b4c6d0f32022e7d0d6ac");
    assert.throws(() => P.applyIps(source(), patch), refus(ABIME));
});

test("mauvaise signature : refusé", () => {
    const patch = F.ips([]);
    patch[0] = 0x51;
    assert.equal(sha(patch), "699d02085f24b2e1608c49ed0376c9057bd280462c380ceb09f613deae02874a");
    assert.throws(() => P.applyIps(source(), patch), refus(PAS_UN_PATCH));
});

test("patch coupé dans un enregistrement : refusé", () => {
    const simple = F.ips([{ offset: 2, data: F.texte("abcdef") }]);
    const rle = F.ips([{ offset: 2, longueur: 9, valeur: 1 }]);
    const coupes = [simple.slice(0, 8), simple.slice(0, 12), rle.slice(0, 11)];
    assert.equal(sha(F.concat(...coupes)), "985eb0288cf8a91d14a78a94dd83d47b3afaaa1a705feb33d893e9a42bf53ce4");
    for (const patch of coupes) assert.throws(() => P.applyIps(source(), patch), refus(ABIME));
});

test("patch abîmé (longueur démesurée) : refusé", () => {
    const patch = F.ips([{ offset: 2, data: F.texte("abc") }]);
    patch[8] = 0xFF;
    assert.equal(sha(patch), "3668fb2c29ade2fa533933309692ebb7c8b8fe45561216a5b7c70ef0a4819ec9");
    assert.throws(() => P.applyIps(source(), patch), refus(ABIME));
});

test("mauvaise source : IPS ne vérifie rien, le patch s'applique", () => {
    const patch = F.ips([{ offset: 2, data: F.texte("abc") }]);
    assert.equal(sha(patch), "48ef64b2b0417cb188e9be20df1d46b048b53f4e6b2f7bbf3236acb3dfcc388c");
    assert.equal(sha(P.applyIps(F.alea(12).octets(50), patch)), "56ea10333683a29515112b90d74084ecdcf80853c46806289bc9118e7d6cdc93");
});

test("limite connue : un enregistrement à l'offset 0x454F46 est lu comme EOF", () => {
    const patch = F.ips([{ offset: 0x454F46, data: [0x42] }]);
    assert.equal(sha(patch), "a9046bd759d437e231a80c1c528198cb957ea7b7db45cdd04daeb4608c793371");
    // Les octets suivants (00 01 42) deviennent une troncature à 322 octets.
    const sortie = P.applyIps(source(), patch);
    assert.equal(sortie.length, 322);
    assert.equal(sha(sortie), "8bd6225a6d79cea230e3f294d09ee381622e7515fc8d1272db4c30dc8e729ba9");
});

test.todo("à faire : appliquer un enregistrement IPS placé à l'offset 0x454F46");

test("messages en anglais", () => {
    P.setLang("en");
    try {
        assert.equal(sha(F.texte("PATCH")), "8dce33b49f31396a100fb4baf9f8a5dd5d27a4e29d3e244b8eb7b3ae3e619d2c");
        assert.throws(() => P.applyIps(source(), F.texte("PATCH")), refus("The IPS patch file is damaged or incomplete. Download it again."));
    } finally {
        P.setLang("fr");
    }
});

test("déclaration du format", () => {
    const patch = F.ips([{ offset: 2, data: F.texte("abc") }]);
    assert.equal(sha(patch), "48ef64b2b0417cb188e9be20df1d46b048b53f4e6b2f7bbf3236acb3dfcc388c");
    assert.equal(sha(P.applyIps(source(), patch)), "ab0ea2838b8a1a6866ed1587c56cb0882c144d5aad2d65f90735253a5328e304");
    assert.equal(P.detectFormat(patch, "sans-extension"), "ips");
    assert.equal(P.detectFormat(new Uint8Array(0), "CAS.IPS"), "ips");
    assert.equal(P.sourceCheck("ips", patch), "aucun");
    assert.deepEqual(P.applyPatch("ips", source(), patch), P.applyIps(source(), patch));
});
