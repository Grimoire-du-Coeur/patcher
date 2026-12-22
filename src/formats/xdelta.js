/**
 * Format xdelta / VCDIFF : détection, vérification de la chaîne de fenêtres, puis
 * décodage par xdelta3 en WebAssembly (src/xdelta3/, recopié sans modification).
 * Se charge avec un <script> classique, après src/noyau.js, ou avec require() dans Node.
 *
 * applyXdelta(source, patch, opts) rend une promesse.
 *   Node : source et patch sont des Uint8Array ; la promesse donne un Uint8Array.
 *   Navigateur : Blob, File ou Uint8Array ; le décodage se fait dans un worker et la
 *   promesse donne un Blob, ou un Uint8Array avec opts.bytes === true.
 *   opts.progress(octetsÉcrits) suit l'avancement.
 *
 * Limite du navigateur : le worker écrit dans un fichier OPFS au nom fixe
 * (p2_patched_temp.bin). Il faut donc un seul patch xdelta à la fois par origine
 * (tous onglets compris). Le Blob rendu peut s'appuyer sur ce fichier : il cesse
 * d'être lisible à l'application suivante ou après P.xdeltaCleanup().
 *
 * Refus : PatchError pour ce qui vient du patch ou du jeu (err.xdelta précise le cas
 * « mauvais jeu ») ; Error nommée XdeltaError (code, raw) pour ce qui vient du
 * navigateur ou de la machine (espace, mémoire, moteur non démarré).
 */
(function (P) {
    // Adresse de ce script : document.currentScript est nul une fois la page chargée.
    const SCRIPT_URL = (typeof document !== "undefined" && document.currentScript && document.currentScript.src) || "";
    const NODE = typeof module !== "undefined" && !!module.exports;
    const OPFS_TEMP_NAME = "p2_patched_temp.bin";

    function isVcdiff(head) {
        return !!head && head.length >= 3 && head[0] === 0xD6 && head[1] === 0xC3 && head[2] === 0xC4;
    }

    // Parcourt la chaîne de fenêtres d'un fichier VCDIFF sans le décoder.
    // readBytes(offset, len) -> Uint8Array (ou promesse). Retourne { ok, windows, reason }.
    async function vcdiffScan(readBytes, size) {
        const fail = (reason) => ({ ok: false, windows: 0, reason });
        if (size < 5) return fail("trop court");
        const head = await readBytes(0, 5);
        if (!isVcdiff(head) || head[3] !== 0 || (head[4] & ~0x07)) return fail("en-tête");
        const hdr = head[4];
        let pos = 5;
        async function vint() {
            const buf = await readBytes(pos, Math.min(10, size - pos));
            let v = 0;
            for (let i = 0; i < buf.length; i++) {
                v = v * 128 + (buf[i] & 0x7F);
                if (!(buf[i] & 0x80)) { pos += i + 1; return v; }
            }
            return -1;
        }
        if (hdr & 0x01) pos += 1;
        if (hdr & 0x02) { const l = await vint(); if (l < 0) return fail("tronqué"); pos += l; }
        if (hdr & 0x04) { const a = await vint(); if (a < 0) return fail("tronqué"); pos += a; }
        if (pos > size) return fail("tronqué");
        let windows = 0;
        while (pos < size) {
            const w = await readBytes(pos, 1);
            if (!w.length) return fail("tronqué");
            pos += 1;
            if ((w[0] & ~0x07) || ((w[0] & 3) === 3)) return fail("fenêtre invalide");
            if (w[0] & 3) {
                if ((await vint()) < 0) return fail("tronqué");
                if ((await vint()) < 0) return fail("tronqué");
            }
            const enc = await vint();
            if (enc < 0) return fail("tronqué");
            pos += enc;
            if (pos > size) return { ok: false, windows, reason: "tronqué" };
            windows++;
        }
        return { ok: windows > 0 && pos === size, windows, reason: windows ? "" : "aucune fenêtre" };
    }

    // ---------- Résultat du moteur ----------
    function erreurMoteur(raw, code) {
        const err = new Error(raw || "xdelta3");
        err.name = "XdeltaError";
        err.code = code;
        err.raw = raw;
        return err;
    }

    // Même ordre de tri que la page : le message d'abord, le code ensuite.
    function refus(errorMessage, code) {
        const raw = String(errorMessage || "");
        if (/source file too short|checksum mismatch/i.test(raw)) {
            const err = new P.PatchError(P.outils.t("xdeltaMismatch") + (code ? P.outils.t("codeXdelta", String(code)) : ""));
            err.xdelta = { kind: "mismatch", code, raw };
            return err;
        }
        if (/quota|space|storage/i.test(raw)) return erreurMoteur(raw, code);
        if (/memory|allocation|out of bounds|RangeError/i.test(raw)) return erreurMoteur(raw, code);
        if (code) return P.badPatch("xdelta");
        return erreurMoteur(raw, code);
    }

    // L'avancement n'est qu'un affichage : son échec ne change pas le résultat.
    function avancer(opts, total) {
        if (!opts.progress) return;
        try { opts.progress(total); } catch (err) { console.error(err); }
    }

    function assembler(morceaux, total) {
        const out = new Uint8Array(total);
        let pos = 0;
        for (const m of morceaux) {
            out.set(m, pos);
            pos += m.length;
        }
        return out;
    }

    // ---------- Node : le module est appelé directement, avec les mêmes crochets que le worker ----------
    async function moteurNode(source, patch, opts) {
        const path = require("node:path");
        const fs = require("node:fs");
        const { pathToFileURL } = require("node:url");
        const dossier = path.join(__dirname, "..", "xdelta3");
        const morceaux = [];
        let total = 0;
        let message;
        let code;
        try {
            const { default: createXdelta3Module } = await import(pathToFileURL(path.join(dossier, "xdelta3.js")).href);
            // Un module neuf à chaque fois, comme dans le worker.
            const moteur = await createXdelta3Module({
                wasmBinary: fs.readFileSync(path.join(dossier, "xdelta3.wasm")),
                print: () => {},
                printErr: () => {}
            });
            const lire = (octets, buffer, offset, size) => {
                const end = Math.min(octets.length, offset + size);
                moteur.HEAP8.set(octets.subarray(offset, end), buffer);
                return end - offset;
            };
            moteur.readSource = (buffer, offset, size) => lire(source, buffer, Number(offset), size);
            moteur.readPatch = (buffer, offset, size) => lire(patch, buffer, Number(offset), size);
            moteur.outputFile = (buffer, size) => {
                // Copie : la mémoire du module est réutilisée ensuite.
                morceaux.push(new Uint8Array(moteur.HEAP8.slice(buffer, buffer + size).buffer));
                total += size;
                avancer(opts, total);
            };
            moteur.reportError = (buffer) => { message = moteur.UTF8ToString(buffer); };
            code = moteur.callMain(["4194304", "32", "0"]);
        } catch (err) {
            throw refus(message || (err && err.message), undefined);
        }
        if (code !== 0) throw refus(message, code);
        if (total === 0) throw P.badPatch("xdelta");
        return assembler(morceaux, total);
    }

    // ---------- Navigateur : worker ----------
    // Supprime le fichier temporaire OPFS. À appeler une fois le résultat enregistré.
    async function xdeltaCleanup() {
        try {
            const racine = await navigator.storage.getDirectory();
            await racine.removeEntry(OPFS_TEMP_NAME);
        } catch (_) {
            // Pas d'OPFS, ou rien à supprimer.
        }
    }

    function lancerWorker(source, patch, opts) {
        return new Promise((resolve, reject) => {
            let worker;
            try {
                const url = P.xdeltaWorkerUrl || new URL("../xdelta3/xdelta3.worker.js", SCRIPT_URL);
                worker = new Worker(url, { type: "module" });
            } catch (err) {
                reject(erreurMoteur(String((err && err.message) || ""), undefined));
                return;
            }

            const morceaux = [];
            let total = 0;
            let fini = false;
            const terminer = () => {
                fini = true;
                worker.terminate();
            };
            const echouer = async (err) => {
                terminer();
                await xdeltaCleanup();
                reject(err);
            };

            const reussir = async (data) => {
                terminer();
                if (data.opfs) {
                    if (data.totalSize === 0) return echouer(P.badPatch("xdelta"));
                    const racine = await navigator.storage.getDirectory();
                    const poignee = await racine.getFileHandle(data.opfsFileName);
                    const fichier = await poignee.getFile();
                    if (opts.bytes !== true) return resolve(fichier);
                    const octets = new Uint8Array(await fichier.arrayBuffer());
                    await xdeltaCleanup();
                    return resolve(octets);
                }
                if (total === 0) return echouer(P.badPatch("xdelta"));
                // Sans accès synchrone, le worker a pu laisser un fichier vide.
                await xdeltaCleanup();
                if (opts.bytes === true) return resolve(assembler(morceaux, total));
                resolve(new Blob(morceaux, { type: "application/octet-stream" }));
            };

            worker.onmessage = (e) => {
                if (fini || !e.data) return;
                const data = e.data;
                if (!data.final) {
                    if (data.bytes) {
                        const morceau = new Uint8Array(data.bytes);
                        morceaux.push(morceau);
                        total += morceau.length;
                    } else if (data.totalWritten !== undefined) {
                        total = data.totalWritten;
                    }
                    avancer(opts, total);
                    return;
                }
                if (data.error) {
                    echouer(refus(data.errorMessage, data.errorCode));
                    return;
                }
                reussir(data).catch(async (err) => {
                    await xdeltaCleanup();
                    reject(err);
                });
            };

            worker.onerror = (err) => {
                if (fini) return;
                echouer(erreurMoteur(String((err && err.message) || ""), undefined));
            };

            try {
                worker.postMessage({ command: "start", sourceFile: source, patchFile: patch, disableChecksum: false });
            } catch (err) {
                echouer(erreurMoteur(String((err && err.message) || ""), undefined));
            }
        });
    }

    // ---------- Application ----------
    async function applyXdelta(source, patch, opts) {
        const options = opts || {};
        const enBlob = (d) => (d instanceof Uint8Array ? new Blob([d]) : d);
        const src = NODE ? source : enBlob(source);
        const pat = NODE ? patch : enBlob(patch);
        const taille = NODE ? pat.length : pat.size;
        const lire = NODE
            ? (o, l) => pat.subarray(o, o + l)
            : (o, l) => pat.slice(o, o + l).arrayBuffer().then((b) => new Uint8Array(b));

        if (!isVcdiff(await lire(0, 5))) throw P.pasUnPatch("xdelta");
        if (!(await vcdiffScan(lire, taille)).ok) throw P.badPatch("xdelta");
        return NODE ? moteurNode(src, pat, options) : lancerWorker(src, pat, options);
    }

    Object.assign(P, { isVcdiff, vcdiffScan, applyXdelta, xdeltaCleanup });
    P.declarer({
        name: "xdelta",
        label: "xdelta",
        extensions: ["xdelta", "vcdiff"],
        signature: isVcdiff,
        check: () => "aucun",
        apply: applyXdelta
    });
})(typeof module !== "undefined" && module.exports ? require("../noyau.js") : self.GrimoirePatcher);
