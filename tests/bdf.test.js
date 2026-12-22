const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const P = require("../src/noyau.js");
require("../src/formats/bdf.js");
const F = require("./outils/fabrique.js");

const sha = (octets) => createHash("sha256").update(octets).digest("hex");
const verifie = (octets, somme) => assert.equal(sha(octets), somme);

const PAS_UN_PATCH = "Ce fichier n'est pas un patch BDF valide. Vérifiez que vous avez choisi le bon fichier, ou téléchargez-le à nouveau.";
const ABIME = "Le fichier de patch BDF est corrompu ou incomplet. Téléchargez-le à nouveau.";

const refus = (message) => (e) => e instanceof P.PatchError && e.message === message;

// Données inventées : source de 200 octets, cible de 260.
const paire = (tailleCible = 260) => F.paire(F.alea(31), { taille: 200, tailleCible });

// Patch monté à la main : les trois blocs sont donnés tels quels.
function monter({ triplets, diff = new Uint8Array(0), extra = new Uint8Array(0), taille }) {
    const c = F.bzip2(F.concat(...triplets.flat().map(F.entier64)));
    const d = F.bzip2(diff);
    return F.concat(F.texte("BSDIFF40"), F.entier64(c.length), F.entier64(d.length), F.entier64(taille), c, d, F.bzip2(extra));
}

// Copie du patch avec un champ de 8 octets de l'en-tête remplacé
function avecChamp(patch, position, octets) {
    const copie = patch.slice();
    copie.set(octets, position);
    return copie;
}

const CAS = [
    ["même taille", 200, "51feaa60875ea24ba7895a6678079703c9828be7146afcf8b2cab4236f64b93f", "e9d030c7c8e9c8d6f75920cbe61a609f2bae9952d286d4a1484cf9f0933fb9a9"],
    ["cible plus grande", 260, "6e7efb484e821f87e41207346edf7284fc4a6acd936211f77f9c3cd9ad375e86", "ec0dc521f26d1617958b1fe83f51f61ad41c56cbfc082d61d6ed633eb84da48d"],
    ["cible plus petite", 120, "fc3fa64c22e4ddaf921e3f7fafabecee0d702ebd70189c7e86b263bedbc2cf9c", "858149b9dcf309550ca035500d4dfc51224ad447b943992060830a9570e73ad7"],
    ["cible vide", 0, "82d27a0bd77c668d2ab2c3ca96aeffae567bd4c8313786c610704410bf2dc42e", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"]
];

for (const [nom, tailleCible, sommePatch, sommeSortie] of CAS) {
    test("patch valide : " + nom, () => {
        const g = paire(tailleCible);
        const patch = F.bdf(g);
        verifie(patch, sommePatch);
        const sortie = P.applyBdf(g.source, patch);
        verifie(sortie, sommeSortie);
        assert.deepEqual(sortie, g.cible);
    });
}

test("déplacements : en arrière, avant le début et après la fin de la source", () => {
    const src = paire().source;
    // Différences toutes nulles : la sortie recopie la source, ou des zéros hors de celle-ci.
    const patch = monter({
        triplets: [
            [30, 4, 20],   // source 0 à 30, puis "abcd", position 50
            [20, 0, -60],  // source 50 à 70, recul jusqu'à 10
            [15, 0, -40],  // source 10 à 25, recul jusqu'à -15
            [25, 0, 180],  // 15 zéros puis source 0 à 10, position 190
            [20, 0, 50],   // source 190 à 200 puis 10 zéros, position 260
            [10, 2, 0]     // entièrement après la fin : 10 zéros, puis "ef"
        ],
        diff: new Uint8Array(120),
        extra: F.texte("abcdef"),
        taille: 126
    });
    const attendu = F.concat(
        src.subarray(0, 30), F.texte("abcd"), src.subarray(50, 70), src.subarray(10, 25),
        new Uint8Array(15), src.subarray(0, 10), src.subarray(190, 200), new Uint8Array(10),
        new Uint8Array(10), F.texte("ef"));
    verifie(patch, "a8ce6b24036f4e6e97e5b296720fab095b343897fabd4b80445746c2e360c18f");
    const sortie = P.applyBdf(src, patch);
    verifie(sortie, "181edf3c331785035e291ae4f0df051cb2d0f434595456ab991a8684669eee78");
    assert.deepEqual(sortie, attendu);
});

test("triplets choisis, différences calculées par la fabrique", () => {
    const g = paire();
    const controle = [
        { diff: 100, extra: 10, saut: -80 },
        { diff: 60, extra: 0, saut: 150 },
        { diff: 50, extra: 40, saut: 0 }
    ];
    const patch = F.bdf({ ...g, controle });
    verifie(patch, "1e53e8f2f898a248d14bc99d32bfe4778d84476334d00e3b4e96443d68ab977c");
    const sortie = P.applyBdf(g.source, patch);
    verifie(sortie, "ec0dc521f26d1617958b1fe83f51f61ad41c56cbfc082d61d6ed633eb84da48d");
    assert.deepEqual(sortie, g.cible);
});

test("mauvaise source : aucun refus, résultat différent (le format ne contrôle rien)", () => {
    const g = paire();
    const patch = F.bdf(g);
    verifie(patch, "6e7efb484e821f87e41207346edf7284fc4a6acd936211f77f9c3cd9ad375e86");
    const autre = g.source.slice();
    // Un octet que la cible garde : la différence y est nulle
    const i = g.source.findIndex((v, k) => v === g.cible[k]);
    autre[i] ^= 1;
    const sortie = P.applyBdf(autre, patch);
    verifie(sortie, "7bd4e7e325d9250bdc98afd73075cbce84723c38e6db16f2b550a5aff31285cf");
    const attendu = g.cible.slice();
    attendu[i] = (attendu[i] + autre[i] - g.source[i]) & 0xFF;
    assert.deepEqual(sortie, attendu);
    assert.notDeepEqual(sortie, g.cible);
    assert.equal(P.sourceCheck("bdf", patch), "aucun");
});

test("mauvaise signature : refusé", () => {
    const g = paire();
    const patch = F.bdf(g);
    patch[0] = 0x51;
    verifie(patch, "a20f1fc6ba6547d9ccc993a97d9beceb234f11c947a2a28af99573c5108dfa03");
    assert.throws(() => P.applyBdf(g.source, patch), refus(PAS_UN_PATCH));
});

test("patch coupé : refusé", () => {
    const g = paire();
    const entier = F.bdf(g);
    const coupes = [entier.slice(0, 10), entier.slice(0, 31), entier.slice(0, -1), entier.slice(0, -20)];
    verifie(F.concat(...coupes), "216f6451ab6165f9757aadbadd29dfe56bb6b8cca605b956fc720ed6ed25c753");
    for (const patch of coupes) assert.throws(() => P.applyBdf(g.source, patch), refus(ABIME), "longueur " + patch.length);
    P.setLang("en");
    try {
        assert.throws(() => P.applyBdf(g.source, coupes[2]), refus("The BDF patch file is damaged or incomplete. Download it again."));
    } finally {
        P.setLang("fr");
    }
});

test("un octet changé dans chacun des trois blocs : refusé (CRC)", () => {
    const g = paire();
    const entier = F.bdf(g);
    const debutDiff = 32 + P.outils.u32(entier, 8);
    const debutExtra = debutDiff + P.outils.u32(entier, 16);
    // Octet 10 d'un flux : CRC de son bloc
    const abimes = [32, debutDiff, debutExtra].map((debut) => {
        const patch = entier.slice();
        patch[debut + 10] ^= 0xFF;
        return patch;
    });
    verifie(F.concat(...abimes), "378f0fc8e3637c1e10ec8110885dd0e0b4c42e3a39c4854b3a9df9f6c03bcf09");
    for (const patch of abimes) assert.throws(() => P.applyBdf(g.source, patch), refus(ABIME));
});

test("blocs incohérents : refusé", () => {
    const src = paire().source;
    const bon = { triplets: [[10, 2, 0]], diff: new Uint8Array(10), extra: F.texte("ab"), taille: 12 };
    // Le patch de départ est accepté
    const sortie = P.applyBdf(src, monter(bon));
    verifie(sortie, "932f6f822468ee77e33b2e4849a3a8c92db747346aa1431028e3214bbba7d5ed");
    assert.deepEqual(sortie, F.concat(src.subarray(0, 10), F.texte("ab")));

    const cas = {
        "x négatif": { ...bon, triplets: [[-1, 13, 0]] },
        "total plus petit que la taille": { ...bon, taille: 13 },
        "total plus grand que la taille": { ...bon, taille: 11 },
        "bloc diff trop court": { ...bon, diff: new Uint8Array(9) },
        "bloc extra trop court": { ...bon, extra: F.texte("a") },
        "triplet en trop": { ...bon, triplets: [[10, 2, 0], [0, 0, 0]] }
    };
    const patchs = Object.values(cas).map(monter);
    patchs.push(F.concat(monter(bon), F.texte("xx"))); // octets après le bloc extra
    verifie(F.concat(...patchs), "5cb0e49cf89515e9bf0db00da493985c96a6ae690d77fb86030c11a4f37974fe");
    patchs.forEach((patch, i) => {
        assert.throws(() => P.applyBdf(src, patch), refus(ABIME), Object.keys(cas)[i] || "octets en trop");
    });
});

test("taille annoncée démesurée ou négative : refusé", () => {
    const g = paire();
    const entier = F.bdf(g);
    const patchs = [
        avecChamp(entier, 24, F.entier64(2 ** 40)),
        avecChamp(entier, 24, [0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0x7F]), // 0x7FFFFFFFFFFFFFFF
        avecChamp(entier, 24, F.entier64(-1)),
        avecChamp(entier, 8, F.entier64(entier.length)), // bloc de contrôle plus long que le fichier
        avecChamp(entier, 8, F.entier64(-1)),
        avecChamp(entier, 16, F.entier64(2 ** 40))
    ];
    verifie(F.concat(...patchs), "d20ca5b60f0ed0931bf680baf03789c826dad8c98ddcf5b591d6eb820117de2b");
    for (const patch of patchs) assert.throws(() => P.applyBdf(g.source, patch), refus(ABIME));
});

test("200 patchs abîmés au hasard : PatchError ou Uint8Array", () => {
    const g = paire();
    const entier = F.bdf(g);
    const r = F.alea(77);
    const patchs = [];
    for (let n = 0; n < 200; n++) {
        let patch = entier.slice();
        for (let k = r.entier(1, 4); k > 0; k--) patch[r.entier(0, patch.length - 1)] ^= r.entier(1, 255);
        if (r() < 0.2) patch = patch.slice(0, r.entier(0, patch.length - 1));
        patchs.push(patch);
    }
    verifie(F.concat(...patchs), "0ebfeb8f564243388d6b7339f5393ac2acb437fa215013b581a539265717e7d2");
    patchs.forEach((patch, n) => {
        try {
            assert.ok(P.applyBdf(g.source, patch) instanceof Uint8Array, "cas " + n);
        } catch (e) {
            if (!(e instanceof P.PatchError)) throw e;
        }
    });
});

test("déclaration du format", () => {
    const g = paire();
    const patch = F.bdf(g);
    verifie(patch, "6e7efb484e821f87e41207346edf7284fc4a6acd936211f77f9c3cd9ad375e86");
    assert.equal(P.detectFormat(patch, "sans-extension"), "bdf");
    assert.equal(P.detectFormat(new Uint8Array(0), "CAS.BDF"), "bdf");
    assert.equal(P.detectFormat(new Uint8Array(0), "cas.bsdiff"), "bdf");
    assert.equal(P.sourceCheck("bdf", patch), "aucun");
    const sortie = P.applyPatch("bdf", g.source, patch);
    verifie(sortie, "ec0dc521f26d1617958b1fe83f51f61ad41c56cbfc082d61d6ed633eb84da48d");
    assert.deepEqual(sortie, g.cible);
});
