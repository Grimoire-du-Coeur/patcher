/**
 * Rejoue le corpus dans la bibliothèque et compare aux résultats figés des moteurs du
 * site (tests/outils/figer-reference.js). Un écart se corrige dans la bibliothèque ou
 * dans le corpus, jamais à la main dans le JSON.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { isDeepStrictEqual } = require("node:util");
const P = require("../patcher.js");
const corpus = require("./outils/corpus.js");
const R = require("./outils/figer-reference.js");

const ref = JSON.parse(fs.readFileSync(R.REFERENCE, "utf8"));
const cas = corpus(R.GRAINE);

const bibliotheque = {
    PatchError: P.PatchError,
    setLang: P.setLang,
    detectFormat: P.detectFormat,
    sourceCheck: P.sourceCheck,
    appliquer: P.applyPatch
};

test("la référence vient du site et couvre tout le corpus", () => {
    assert.equal(ref.fichiers["patcher.js"], R.SHA_PATCHER);
    assert.equal(ref.graine, R.GRAINE);
    assert.deepEqual(Object.keys(ref.formats), Object.keys(cas));
    const total = Object.values(ref.formats).reduce((n, f) => n + f.cas.length, 0);
    assert.ok(total >= 1200, total + " cas seulement");
});

for (const [format, liste] of Object.entries(cas)) {
    test("mêmes résultats que le site : " + format, async () => {
        const attendu = ref.formats[format];
        assert.equal(R.empreinte(liste), attendu.entrees,
            "le corpus a changé : refaire la référence avec figer-reference.js");
        assert.deepEqual(R.categories(liste), attendu.categories);
        assert.equal(attendu.cas.length, liste.length);

        const ecarts = [];
        for (let i = 0; i < liste.length; i++) {
            const voulu = R.decoder(ref, attendu.cas[i]);
            const obtenu = await R.observer(bibliotheque, liste[i]);
            if (!isDeepStrictEqual(obtenu, voulu)) ecarts.push({ id: liste[i].id, site: voulu, bibliotheque: obtenu });
        }
        assert.equal(ecarts.length, 0,
            ecarts.length + " cas différents du site, dont :\n" + JSON.stringify(ecarts.slice(0, 5), null, 1));
    });
}
