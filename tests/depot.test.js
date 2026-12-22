/**
 * Garde-fous du dépôt : xdelta3 recopié à l'identique, paquet sans dépendance, aucun
 * fichier de jeu ni gros fichier, liste des formats à jour. Sans git : le dossier est
 * parcouru tel quel, une copie sans .git passe aussi.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const P = require("../patcher.js");

const RACINE = path.join(__dirname, "..");
const lire = (...chemin) => fs.readFileSync(path.join(RACINE, ...chemin));

function fichiers(dossier = RACINE) {
    return fs.readdirSync(dossier, { withFileTypes: true }).flatMap((e) => {
        if (e.name === ".git") return [];
        const chemin = path.join(dossier, e.name);
        return e.isDirectory() ? fichiers(chemin) : [path.relative(RACINE, chemin).split(path.sep).join("/")];
    });
}

// La liste de la bibliothèque, plus "cso" et "cia", sans "md" : ici ce sont des fichiers
// Markdown, pas des jeux Mega Drive.
const EXTENSIONS_DE_JEU = ["iso", "cso", "bin", "img", "cue", "chd", "pbp", "gba", "gb", "gbc", "nes", "sfc",
    "smc", "n64", "z64", "v64", "nds", "3ds", "cia", "gen", "sms", "gg", "pce", "vb", "ws", "ngp"];

test("xdelta3 et ses licences sont recopiés sans modification", () => {
    const attendus = {
        "xdelta3.js": "ff68d9b7d206ae69293ce789f88717ef0f0638ba49f87b8d01795ef15a9a9ef2",
        "xdelta3.wasm": "c03ecdf1220f1901349f1041da49113d668cb70827cba4bcf627feae86acf982",
        "xdelta3.worker.js": "d0b163e2cae499abfe0bb85c199ed606a6270be08ac73ad33a3a1f50593bfcb5",
        "LICENSE-xdelta3.txt": "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30",
        "LICENSE-emscripten.txt": "620a78084fc7ca97c0b5dea9abf891f3ffcadfdbf305276f099c9c4e12fc1d86"
    };
    for (const [nom, sha] of Object.entries(attendus)) {
        assert.equal(createHash("sha256").update(lire("src", "xdelta3", nom)).digest("hex"), sha, nom);
    }
});

test("package.json : version 0.2.0, aucune dépendance", () => {
    const paquet = JSON.parse(lire("package.json"));
    assert.equal(paquet.version, "0.2.0");
    assert.equal(P.version, paquet.version);
    assert.deepEqual(Object.keys(paquet).filter((c) => /dependencies/i.test(c)), []);
});

test("aucun fichier de jeu, aucun fichier de plus de 200 Ko", () => {
    const liste = fichiers();
    assert.ok(liste.includes("patcher.js"), "le parcours ne voit pas le dépôt");
    assert.deepEqual(liste.filter((f) => EXTENSIONS_DE_JEU.includes(path.extname(f).slice(1).toLowerCase())), []);
    assert.deepEqual(liste.filter((f) => fs.statSync(path.join(RACINE, f)).size > 200 * 1024), []);
});

test("chaque format de src/formats est listé dans patcher.js, et inversement", () => {
    const trouve = /var FORMATS = (\[[^\]]*\]);/.exec(lire("patcher.js").toString("utf8"));
    assert.ok(trouve, "liste FORMATS introuvable dans patcher.js");
    const listes = JSON.parse(trouve[1]);
    const presents = fs.readdirSync(path.join(RACINE, "src", "formats")).map((f) => f.replace(/\.js$/, ""));
    assert.deepEqual([...listes].sort(), presents.sort());
    assert.deepEqual(P.formats().map((f) => f.name), listes);
});
