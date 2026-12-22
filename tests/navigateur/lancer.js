/**
 * Test navigateur : sert le dépôt sur 127.0.0.1, ouvre page.html dans un Chrome sans
 * fenêtre et muet, attend le résultat envoyé par la page.
 * Chrome : variable CHROME, sinon les emplacements habituels.
 * Codes de sortie : 0 réussite, 1 échec, 2 Chrome introuvable.
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { spawn, spawnSync } = require("node:child_process");

const RACINE = path.resolve(__dirname, "..", "..");
const DELAI = 60000;
const ATTENDUS = ["xdelta", "bps", "ups", "ppf", "aps-gba", "aps-n64", "ips", "rup", "bdf", "xdelta-mauvaise-source"];
const TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".wasm": "application/wasm"
};

function trouverChrome() {
    // CHROME, s'il est défini, est seul pris en compte.
    if (process.env.CHROME) return fs.existsSync(process.env.CHROME) ? process.env.CHROME : null;
    const chemins = [];
    if (process.platform === "win32") {
        for (const base of [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"], process.env.LOCALAPPDATA]) {
            if (base) chemins.push(path.join(base, "Google", "Chrome", "Application", "chrome.exe"));
        }
    } else if (process.platform === "darwin") {
        chemins.push("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
    } else {
        chemins.push("/usr/bin/google-chrome", "/usr/bin/google-chrome-stable",
            "/usr/bin/chromium", "/usr/bin/chromium-browser");
    }
    return chemins.find((c) => fs.existsSync(c)) || null;
}

function servir(recevoir) {
    return http.createServer((req, res) => {
        if (req.method === "POST" && req.url === "/resultat") {
            const morceaux = [];
            req.on("data", (m) => morceaux.push(m));
            req.on("end", () => {
                res.end();
                recevoir(Buffer.concat(morceaux).toString("utf8"));
            });
            return;
        }
        let fichier = null;
        try {
            fichier = path.join(RACINE, decodeURIComponent(new URL(req.url, "http://local").pathname));
        } catch (_) {
            // Adresse illisible : 404.
        }
        const type = fichier && TYPES[path.extname(fichier)];
        if (!type || !fichier.startsWith(RACINE + path.sep)) {
            res.writeHead(404).end();
            return;
        }
        fs.readFile(fichier, (err, contenu) => {
            if (err) {
                res.writeHead(404).end();
                return;
            }
            res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" }).end(contenu);
        });
    });
}

// Arrête le Chrome lancé ici, et ses processus fils, par son PID seulement.
function arreter(chrome) {
    if (!chrome.pid) return;
    if (process.platform === "win32") {
        if (chrome.exitCode === null && chrome.signalCode === null) {
            spawnSync("taskkill", ["/pid", String(chrome.pid), "/T", "/F"], { stdio: "ignore" });
        }
        return;
    }
    try {
        process.kill(-chrome.pid, "SIGKILL"); // le groupe créé par detached
    } catch (_) {
        // Déjà arrêté.
    }
}

// Un essai : rend { corps } si la page a répondu, sinon { echec, journal, arretSeul }
// (arretSeul : Chrome s'est arrêté de lui-même avant toute réponse).
async function essayer(executable, url, sansBac, attente) {
    const profil = fs.mkdtempSync(path.join(os.tmpdir(), "patcher-chrome-"));
    let journal = "";
    let chrome;
    let minuteur;
    try {
        const args = ["--headless=new", "--mute-audio", "--no-first-run", "--disable-gpu",
            "--user-data-dir=" + profil];
        if (sansBac) args.push("--no-sandbox");
        args.push(url);
        return await new Promise((resolve) => {
            attente.recevoir = (corps) => resolve({ corps });
            attente.interrompre = () => resolve({ echec: "interrompu", journal });
            chrome = spawn(executable, args, {
                stdio: ["ignore", "ignore", "pipe"],
                detached: process.platform !== "win32"
            });
            chrome.stderr.on("data", (m) => { journal = (journal + m).slice(-4000); });
            chrome.on("error", (err) => resolve({ echec: "lancement impossible : " + err.message, journal }));
            chrome.on("exit", (code, signal) => {
                // Court délai : un résultat déjà envoyé peut encore arriver.
                setTimeout(() => resolve({ echec: "Chrome s'est arrêté (" + (signal || code) + ")", journal, arretSeul: true }), 500);
            });
            minuteur = setTimeout(() => resolve({ echec: "aucun résultat après " + DELAI / 1000 + " s", journal }), DELAI);
        });
    } finally {
        clearTimeout(minuteur);
        if (chrome && chrome.pid) {
            const fini = chrome.exitCode !== null || chrome.signalCode !== null
                ? Promise.resolve()
                : new Promise((resolve) => chrome.once("exit", resolve));
            arreter(chrome);
            let garde;
            await Promise.race([fini, new Promise((resolve) => { garde = setTimeout(resolve, 10000); })]);
            clearTimeout(garde);
        }
        // Sous Windows, les fichiers restent verrouillés un court instant.
        fs.rmSync(profil, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
    }
}

function juger(corps) {
    const r = JSON.parse(corps);
    if (r.fatale) {
        console.error("ÉCHEC : " + JSON.stringify(r.fatale));
        return false;
    }
    let bon = true;
    for (const nom of ATTENDUS) {
        const cas = r.resultats.find((c) => c.nom === nom);
        if (cas && cas.ok) console.log("ok    " + nom);
        else {
            bon = false;
            console.error("ÉCHEC " + nom + " : " + (cas ? JSON.stringify(cas.erreur) : "cas absent"));
        }
    }
    if (r.sansCas.length) {
        bon = false;
        console.error("ÉCHEC formats sans cas dans page.html : " + r.sansCas.join(", "));
    }
    return bon;
}

async function main() {
    const executable = trouverChrome();
    if (!executable) {
        console.error("Chrome introuvable. Indiquez son chemin dans la variable CHROME.");
        return 2;
    }
    const attente = { recevoir: () => {}, interrompre: () => {} };
    const serveur = servir((corps) => attente.recevoir(corps));
    await new Promise((resolve, reject) => {
        serveur.once("error", reject);
        serveur.listen(0, "127.0.0.1", resolve);
    });
    let interrompu = false;
    const interrompre = () => {
        interrompu = true;
        attente.interrompre();
    };
    process.on("SIGINT", interrompre);
    process.on("SIGTERM", interrompre);
    try {
        const url = "http://127.0.0.1:" + serveur.address().port + "/tests/navigateur/page.html";
        let essai = await essayer(executable, url, false, attente);
        // Sur une machine d'intégration continue seulement, et seulement si Chrome s'arrête
        // de lui-même au démarrage (bac à sable indisponible, le plus souvent).
        if (essai.arretSeul && !interrompu && process.env.CI) {
            console.log(essai.echec + " : nouvel essai avec --no-sandbox.");
            if (essai.journal) console.log(essai.journal);
            essai = await essayer(executable, url, true, attente);
        }
        if (!essai.corps) {
            console.error("ÉCHEC : " + essai.echec);
            if (essai.journal) console.error(essai.journal);
            return 1;
        }
        return juger(essai.corps) ? 0 : 1;
    } finally {
        serveur.closeAllConnections();
        serveur.close();
    }
}

main().then(
    (code) => { process.exitCode = code; },
    (err) => {
        console.error(err);
        process.exitCode = 1;
    }
);
