/**
 * Noyau du patcher : outils communs, messages (FR/EN) et registre des formats.
 * Se charge avec un <script> classique ou avec require() dans Node.
 * Chaque format vit dans son propre fichier et s'inscrit avec declarer().
 */
(function (root) {
    var P = root.GrimoirePatcher || (root.GrimoirePatcher = {});

    // ---------- Langue et messages (FR/EN selon <html lang>) ----------
    let LANG = (typeof document !== "undefined" && /^en\b/i.test(document.documentElement.lang || "")) ? "en" : "fr";

    // Uniquement les messages des moteurs : ceux de l'interface restent dans la page.
    const I18N = {
        fr: {
            srcMismatch: (e, f) => "Ce patch attend une autre version du jeu (CRC32 attendu " + e + ", trouvé " + f + "). Repartez d'une copie propre de la bonne version.",
            pasUnPatch: (f) => "Ce fichier n'est pas un patch " + f + " valide. Vérifiez que vous avez choisi le bon fichier, ou téléchargez-le à nouveau.",
            tailleMismatch: (e, f) => "Ce patch attend une autre version du jeu (taille attendue " + e + " octets, trouvée " + f + " octets). Repartez d'une copie propre de la bonne version.",
            badPatch: (f) => "Le fichier de patch " + f + " est corrompu ou incomplet. Téléchargez-le à nouveau.",
            outCrc: "Le résultat ne correspond pas à ce que le patch annonce (CRC32 de sortie incorrect). Repartez d'une copie propre du jeu.",
            ppfBlock: "Le contrôle de bloc du patch PPF ne correspond pas à votre image : ce n'est sans doute pas la bonne version du jeu.",
            apsMethod: "Ce fichier APS utilise une méthode d'encodage inconnue.",
            unknownFormat: (f) => "Format de patch non géré : " + f,
            memMobile: (gb) => "Ce fichier fait " + gb + " Go : sur téléphone, le navigateur risque de manquer de mémoire. Préférez un ordinateur.",
            memDesktop: (gb) => "Ce fichier fait " + gb + " Go : le navigateur risque de manquer de mémoire. Fermez les autres onglets avant de continuer.",
            xdeltaMismatch: "Ce jeu ne correspond pas à ce patch : le patch attend une autre version, ou votre copie a été modifiée. Repartez d'une copie propre de la bonne version. Si c'est déjà le cas, téléchargez le patch à nouveau.",
            codeXdelta: (c) => "\n(code xdelta " + c + ")",
            md5Mismatch: (e, f) => "Ce patch attend une autre version du jeu (MD5 attendu " + e + ", trouvé " + f + "). Repartez d'une copie propre de la bonne version.",
            outMd5: "Le résultat ne correspond pas à ce que le patch annonce (MD5 de sortie incorrect). Repartez d'une copie propre du jeu.",
            rupFichiers: (n, f) => "Ce patch RUP décrit " + n + " fichiers et aucun ne correspond au vôtre (MD5 trouvé " + f + "). Vérifiez que vous avez choisi le bon fichier du jeu, dans la bonne version.",
            rupType: (type, f) => "Ce patch RUP vise une ROM " + type + " et votre fichier ne correspond pas (MD5 trouvé " + f + "). Si votre ROM porte un en-tête de copieur ou un autre ordre d'octets, cette conversion n'est pas gérée : utilisez une ROM sans en-tête. Sinon, ce n'est pas la bonne version du jeu."
        },
        en: {
            srcMismatch: (e, f) => "This patch expects a different version of the game (expected CRC32 " + e + ", found " + f + "). Start again from a clean copy of the right version.",
            pasUnPatch: (f) => "This file is not a valid " + f + " patch. Check that you picked the right file, or download it again.",
            tailleMismatch: (e, f) => "This patch expects a different version of the game (expected size " + e + " bytes, found " + f + " bytes). Start again from a clean copy of the right version.",
            badPatch: (f) => "The " + f + " patch file is damaged or incomplete. Download it again.",
            outCrc: "The result does not match what the patch announces (wrong output CRC32). Start again from a clean copy of the game.",
            ppfBlock: "The PPF patch block check does not match your image: this is probably not the right version of the game.",
            apsMethod: "This APS file uses an unknown encoding method.",
            unknownFormat: (f) => "Unrecognised patch format: " + f,
            memMobile: (gb) => "This file is " + gb + " GB: on a phone, the browser may run out of memory. Use a computer instead.",
            memDesktop: (gb) => "This file is " + gb + " GB: the browser may run out of memory. Close your other tabs before continuing.",
            xdeltaMismatch: "This game does not match this patch: the patch expects another version, or your copy has been modified. Start again from a clean copy of the right version. If it already is one, download the patch again.",
            codeXdelta: (c) => "\n(xdelta code " + c + ")",
            md5Mismatch: (e, f) => "This patch expects a different version of the game (expected MD5 " + e + ", found " + f + "). Start again from a clean copy of the right version.",
            outMd5: "The result does not match what the patch announces (wrong output MD5). Start again from a clean copy of the game.",
            rupFichiers: (n, f) => "This RUP patch describes " + n + " files and none of them matches yours (found MD5 " + f + "). Check that you picked the right game file, in the right version.",
            rupType: (type, f) => "This RUP patch is for a " + type + " ROM and your file does not match (found MD5 " + f + "). If your ROM has a copier header or another byte order, that conversion is not handled: use a ROM without a header. Otherwise this is not the right version of the game."
        }
    };

    function t(key, ...args) {
        const v = (I18N[LANG] && I18N[LANG][key] !== undefined) ? I18N[LANG][key] : I18N.fr[key];
        return typeof v === "function" ? v(...args) : v;
    }

    function setLang(l) {
        LANG = l === "en" ? "en" : "fr";
    }

    class PatchError extends Error {}

    // ---------- Outils ----------
    const CRC_TABLE = (function () {
        const t = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
            t[n] = c >>> 0;
        }
        return t;
    })();

    function crc32(buf, start, end) {
        let c = 0xFFFFFFFF;
        const s = start || 0;
        const e = end === undefined ? buf.length : end;
        for (let i = s; i < e; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
        return (c ^ 0xFFFFFFFF) >>> 0;
    }

    function hex8(n) {
        return (n >>> 0).toString(16).toUpperCase().padStart(8, "0");
    }

    function u32(b, o) {
        return ((b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0);
    }

    function hasMagic(b, str, at) {
        const o = at || 0;
        if (b.length < o + str.length) return false;
        for (let i = 0; i < str.length; i++) {
            if (b[o + i] !== str.charCodeAt(i)) return false;
        }
        return true;
    }

    function srcMismatch(expected, found) {
        return new PatchError(t("srcMismatch", hex8(expected), hex8(found)));
    }

    function pasUnPatch(format) {
        return new PatchError(t("pasUnPatch", format));
    }

    function tailleMismatch(expected, found) {
        return new PatchError(t("tailleMismatch", expected, found));
    }

    // Refuse une taille annoncée démesurée (patch corrompu) avant toute allocation.
    const MAX_GROWTH = 268435456;
    function checkSize(size, src, format) {
        if (!(size <= src.length + MAX_GROWTH)) throw badPatch(format);
    }

    function badPatch(format) {
        return new PatchError(t("badPatch", format));
    }

    // Agrandit (copie) un tableau si besoin, rempli de zéros
    function grow(out, size) {
        if (size <= out.length) return out;
        const n = new Uint8Array(size);
        n.set(out);
        return n;
    }

    function sameBytes(a, ao, b, bo, n) {
        for (let i = 0; i < n; i++) if (a[ao + i] !== b[bo + i]) return false;
        return true;
    }

    // ---------- Registre des formats ----------
    // L'ordre de déclaration est l'ordre de détection.
    const liste = [];
    const parNom = new Map();

    // format : { name, label, extensions, signature(head), check(patch), apply(src, patch, opts) }
    function declarer(format) {
        liste.push(format);
        parNom.set(format.name, format);
    }

    function formats() {
        return liste.slice();
    }

    // head : premiers octets du patch (Uint8Array). Signature d'abord, extension en secours.
    function detectFormat(head, fileName) {
        for (const f of liste) if (f.signature(head)) return f.name;
        const ext = (fileName || "").split(".").pop().toLowerCase();
        for (const f of liste) if (f.extensions.includes(ext)) return f.name;
        return null;
    }

    // Ce que le format permet de vérifier sur le jeu source : 'crc', 'md5', 'taille', 'bloc' ou 'aucun'.
    function sourceCheck(format, patch) {
        const f = parNom.get(String(format || "").toLowerCase());
        return f ? f.check(patch) : "aucun";
    }

    function applyPatch(format, src, patch, opts) {
        const f = parNom.get(format);
        if (!f) throw new PatchError(t("unknownFormat", format));
        return f.apply(src, patch, opts);
    }

    // ---------- Nature d'un fichier ----------
    const GAME_EXT = ["iso", "bin", "img", "cue", "chd", "pbp", "gba", "gb", "gbc", "nes", "sfc", "smc",
        "n64", "z64", "v64", "nds", "3ds", "md", "gen", "sms", "gg", "pce", "vb", "ws", "ngp"];

    // Type du fichier d'après sa signature puis son extension : 'archive', 'cso', 'jeu' ou null.
    function sniff(head, fileName) {
        const h = head || [];
        const at = (...b) => h.length >= b.length && b.every((v, i) => h[i] === v);
        if (at(0x50, 0x4B, 0x03, 0x04) || at(0x37, 0x7A, 0xBC, 0xAF, 0x27, 0x1C) ||
            at(0x52, 0x61, 0x72, 0x21) || at(0x1F, 0x8B)) return "archive";
        if (at(0x43, 0x49, 0x53, 0x4F)) return "cso";
        const name = String(fileName || "");
        const ext = name.indexOf(".") >= 0 ? name.split(".").pop().toLowerCase() : "";
        if (GAME_EXT.indexOf(ext) >= 0) return "jeu";
        return null;
    }

    // ---------- Mémoire ----------
    const GIB = 1073741824;

    // Retourne un message d'avertissement (ou null). Ne bloque jamais seul.
    function memoryAdvice(size, nav) {
        const n = nav || {};
        const ua = n.userAgent || "";
        const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) ||
            (n.maxTouchPoints > 1 && /Macintosh/.test(ua));
        const lowMem = typeof n.deviceMemory === "number" && n.deviceMemory <= 2;
        const gb = LANG === "fr" ? (size / GIB).toFixed(1).replace(".", ",") : (size / GIB).toFixed(1);
        if (mobile && (size > 2 * GIB || (lowMem && size > GIB / 2))) {
            return { mobile: true, message: t("memMobile", gb) };
        }
        if (size > 2 * GIB) {
            return { mobile: false, message: t("memDesktop", gb) };
        }
        return null;
    }

    Object.assign(P, {
        version: "0.2.0",
        PatchError, crc32, detectFormat, applyPatch, memoryAdvice,
        checkSize, sourceCheck, sniff, pasUnPatch, badPatch, srcMismatch, tailleMismatch,
        messages: I18N, setLang,
        declarer, formats,
        outils: { hasMagic, u32, hex8, grow, sameBytes, checkSize, t }
    });
    if (typeof module !== "undefined" && module.exports) module.exports = P;
})(typeof self !== "undefined" ? self : globalThis);
