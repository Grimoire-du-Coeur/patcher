/**
 * Point d'entrée du patcher. C'est ici, et seulement ici, que les formats sont listés.
 * Node : require("./patcher.js") rend la bibliothèque complète.
 * Page : <script src="patcher.js"></script> puis await GrimoirePatcher.ready.
 */
(function () {
    // L'ordre de la liste est l'ordre de détection.
    var FORMATS = ["xdelta", "bps", "ups", "ppf", "aps", "ips", "rup", "bdf"];

    if (typeof module !== "undefined" && module.exports) {
        var P = require("./src/noyau.js");
        FORMATS.forEach(function (n) {
            require("./src/formats/" + n + ".js");
        });
        module.exports = P;
        return;
    }

    var root = typeof self !== "undefined" ? self : globalThis;
    // document.currentScript n'est valable que pendant l'exécution de ce fichier.
    var base = document.currentScript.src;
    // Le noyau complète ce même objet. Il n'a pas de then : la promesse peut le rendre tel quel.
    var lib = root.GrimoirePatcher || (root.GrimoirePatcher = {});

    lib.ready = new Promise(function (resolve, reject) {
        var fichiers = ["src/noyau.js"].concat(FORMATS.map(function (n) {
            return "src/formats/" + n + ".js";
        }));
        fichiers.forEach(function (fichier, i) {
            var script = document.createElement("script");
            script.src = new URL(fichier, base).href;
            script.async = false; // exécution dans l'ordre de la liste
            script.onerror = function () {
                reject(new Error("Chargement impossible : " + script.src));
            };
            if (i === fichiers.length - 1) {
                script.onload = function () {
                    resolve(lib);
                };
            }
            document.head.appendChild(script);
        });
    });
})();
