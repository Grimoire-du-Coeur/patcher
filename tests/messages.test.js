const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../src/noyau.js");

const { fr, en } = P.messages;
const rendre = (table, cle) => typeof table[cle] === "function" ? table[cle]("A", "B") : table[cle];

test("mêmes clés en français et en anglais", () => {
    assert.deepEqual(Object.keys(en).sort(), Object.keys(fr).sort());
});

test("mêmes types et même nombre d'arguments", () => {
    for (const cle of Object.keys(fr)) {
        assert.equal(typeof en[cle], typeof fr[cle], cle);
        if (typeof fr[cle] === "function") assert.equal(en[cle].length, fr[cle].length, cle);
    }
});

test("setLang : aller et retour, langue inconnue ramenée au français", () => {
    try {
        for (const [langue, table] of [["en", en], ["fr", fr], ["en", en], ["xx", fr]]) {
            P.setLang(langue);
            for (const cle of Object.keys(fr)) assert.equal(P.outils.t(cle, "A", "B"), rendre(table, cle), cle);
        }
        P.setLang("en");
        assert.equal(P.badPatch("IPS").message, en.badPatch("IPS"));
        assert.ok(P.badPatch("IPS") instanceof P.PatchError);
    } finally {
        P.setLang("fr");
    }
});

test("clé absente en anglais : repli sur le français", () => {
    const garde = en.outCrc;
    try {
        delete en.outCrc;
        P.setLang("en");
        assert.equal(P.outils.t("outCrc"), fr.outCrc);
    } finally {
        en.outCrc = garde;
        P.setLang("fr");
    }
});
