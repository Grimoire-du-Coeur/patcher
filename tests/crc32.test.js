const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../src/noyau.js");

const octets = (texte) => new Uint8Array(Buffer.from(texte, "latin1"));

test("vecteurs connus", () => {
    assert.equal(P.crc32(octets("123456789")), 0xCBF43926);
    assert.equal(P.crc32(new Uint8Array(0)), 0x00000000);
});

test("plage début et fin", () => {
    const buf = octets("xx123456789yy");
    assert.equal(P.crc32(buf, 2, 11), 0xCBF43926);
    assert.equal(P.crc32(octets("xx123456789"), 2), 0xCBF43926);
    assert.equal(P.crc32(octets("123456789yy"), 0, 9), 0xCBF43926);
    assert.equal(P.crc32(buf, 5, 5), 0x00000000);
});

test("résultat non signé, affiché sur huit chiffres", () => {
    assert.equal(P.outils.hex8(P.crc32(octets("123456789"))), "CBF43926");
    assert.equal(P.outils.hex8(P.crc32(new Uint8Array(0))), "00000000");
});
