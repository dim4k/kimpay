// Writes the page of each language (/, /fr/, /de/, /es/, /pt/) and the sitemap
// from index.html, which is both the model and the English page, and from
// js/translations.js. No dependency:
//
//   node build.mjs           write the pages (commit the result)
//   node build.mjs --check   write nothing, fail if a page is out of date
//
// Links to local files get a version taken from their content, so that a new
// deployment is never shown with the style or script of the previous one.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = dirname(fileURLToPath(import.meta.url));
const SITE = "https://kimpay.io/";
const LANGS = {
    en: { dir: "", html: "en", og: "en_GB" },
    fr: { dir: "fr/", html: "fr", og: "fr_FR" },
    de: { dir: "de/", html: "de", og: "de_DE" },
    es: { dir: "es/", html: "es", og: "es_ES" },
    pt: { dir: "pt/", html: "pt-BR", og: "pt_BR" },
};
const codes = Object.keys(LANGS);
const check = process.argv.includes("--check");

// Same result whatever the line endings of the checkout.
const read = (path) => readFileSync(join(ROOT, path), "utf8").replace(/\r\n/g, "\n");
const url = (lang) => SITE + LANGS[lang].dir;
const escapeHtml = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (text) => escapeHtml(text).replace(/"/g, "&quot;");

const sandbox = { window: {} };
vm.runInNewContext(read("js/translations.js"), sandbox);
const { translations } = sandbox.window;

const allKeys = new Set(codes.flatMap((lang) => Object.keys(translations[lang])));
for (const lang of codes) {
    const missing = [...allKeys].filter((key) => !translations[lang][key]);
    if (missing.length) throw new Error(`js/translations.js: ${lang} lacks ${missing.join(", ")}`);
}

const versions = new Map();
function version(path) {
    if (!versions.has(path)) {
        const text = /\.(css|js|svg)$/.test(path);
        const content = text ? read(path) : readFileSync(join(ROOT, path));
        versions.set(path, createHash("sha256").update(content).digest("hex").slice(0, 8));
    }
    return versions.get(path);
}

// Description of the site for search engines (schema.org).
function structuredData(lang, t) {
    const organization = { "@id": `${SITE}#organization` };
    const data = {
        "@context": "https://schema.org",
        "@graph": [
            { "@type": "WebSite", name: "Kimpay", url: SITE, publisher: organization },
            {
                "@type": "Organization",
                ...organization,
                name: "Kimpay",
                url: SITE,
                logo: `${SITE}assets/img/logo.png`,
            },
            {
                "@type": "WebApplication",
                name: "Kimpay",
                url: url(lang),
                inLanguage: LANGS[lang].html,
                image: `${SITE}assets/img/logo.png`,
                description: t("meta.description"),
                applicationCategory: "FinanceApplication",
                operatingSystem: "Any",
                author: organization,
                offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
                featureList: [
                    "screen.2.scan",
                    "feature.currency.title",
                    "feature.readonly.title",
                    "feature.pwa.offline",
                    "feature.lang.title",
                ].map(t),
            },
        ],
    };
    // "<" could close the script element.
    return JSON.stringify(data, null, 4).replace(/</g, "\\u003c");
}

function head(lang, t) {
    const title = escapeAttr(t("meta.title"));
    const description = escapeAttr(t("meta.description"));
    return [
        `<title>${escapeHtml(t("meta.title"))}</title>`,
        `<meta name="description" content="${description}" />`,
        `<link rel="canonical" href="${url(lang)}" />`,
        ...codes.map((code) => `<link rel="alternate" hreflang="${code}" href="${url(code)}" />`),
        `<link rel="alternate" hreflang="x-default" href="${SITE}" />`,
        `<meta property="og:type" content="website" />`,
        `<meta property="og:site_name" content="Kimpay" />`,
        `<meta property="og:url" content="${url(lang)}" />`,
        `<meta property="og:title" content="${title}" />`,
        `<meta property="og:description" content="${description}" />`,
        `<meta property="og:locale" content="${LANGS[lang].og}" />`,
        ...codes
            .filter((code) => code !== lang)
            .map((code) => `<meta property="og:locale:alternate" content="${LANGS[code].og}" />`),
        `<meta property="og:image" content="${SITE}assets/img/og-image.jpg" />`,
        `<meta property="og:image:width" content="1200" />`,
        `<meta property="og:image:height" content="630" />`,
        `<meta name="twitter:card" content="summary_large_image" />`,
        `<script type="application/ld+json">\n${structuredData(lang, t)}\n</script>`,
    ].join("\n").replace(/^/gm, "    ");
}

const used = new Set();

function page(lang, model) {
    const base = LANGS[lang].dir ? "../" : "";
    const t = (key) => {
        const text = translations[lang][key];
        if (text === undefined) throw new Error(`index.html: no text for "${key}"`);
        used.add(key);
        return text.replace("{code}", lang.toUpperCase());
    };

    let html = model
        .replace(/<html lang="[^"]*"/, `<html lang="${LANGS[lang].html}"`)
        .replace(/( *<!-- build:head -->\n)[\s\S]*?( *<!-- \/build:head -->)/, (_, start, end) => `${start}${head(lang, t)}\n${end}`)
        .replace(/(<(\w+)\b[^>]*\sdata-i18n="([^"]+)"[^>]*>)[^<]*(?=<\/\2>)/g, (_, tag, name, key) => tag + escapeHtml(t(key)))
        .replace(/(\sdata-i18n-aria="([^"]+)" aria-label=)"[^"]*"/g, (_, attrs, key) => `${attrs}"${escapeAttr(t(key))}"`)
        .replace(/(<span class="lang-code">)[^<]*/, `$1${lang.toUpperCase()}`)
        // Language links; the one in the features card keeps the reader there.
        .replace(/<a data-lang="(\w+)" href="[^"#]*(#[^"]*)?"[^>]*>/g, (_, code, hash = "") => {
            const href = (base + LANGS[code].dir || "./") + hash;
            const current = code === lang ? ' aria-current="true"' : "";
            return `<a data-lang="${code}" href="${href}" lang="${code}" hreflang="${code}"${current}>`;
        });

    if (lang !== "en") {
        html = html
            .replace(/<!DOCTYPE html>\n<!--[\s\S]*?-->/, "<!DOCTYPE html>\n<!-- Written by build.mjs from ../index.html: do not edit. -->")
            .replace(/ *<!-- build:root-only[\s\S]*?<!-- \/build:root-only -->\n/, "");
    }

    return html.replace(/\s(href|src|srcset)="(?:\.\.\/)?((?:assets|css|js)\/[^"?]+)(?:\?v=\w+)?"/g, (_, attr, path) => {
        // style.css asks for the font without a version: same address here, or
        // the preloaded file would not be the one it uses.
        const query = path.endsWith(".woff2") ? "" : `?v=${version(path)}`;
        return ` ${attr}="${base}${path}${query}"`;
    });
}

const model = read("index.html");
const oldSitemap = existsSync(join(ROOT, "sitemap.xml")) ? read("sitemap.xml") : "";
const today = new Date().toISOString().slice(0, 10);
const stale = [];

function write(path, content) {
    if (existsSync(join(ROOT, path)) && read(path) === content) return false;
    stale.push(path);
    if (!check) {
        mkdirSync(dirname(join(ROOT, path)), { recursive: true });
        writeFileSync(join(ROOT, path), content);
    }
    return true;
}

// A page keeps its date in the sitemap until its content changes.
const entries = codes.map((lang) => {
    const changed = write(`${LANGS[lang].dir}index.html`, page(lang, model));
    const known = oldSitemap.match(new RegExp(`<loc>${url(lang)}</loc>\\s*<lastmod>([^<]+)`))?.[1];
    return [
        "    <url>",
        `        <loc>${url(lang)}</loc>`,
        `        <lastmod>${changed || !known ? today : known}</lastmod>`,
        ...codes.map((code) => `        <xhtml:link rel="alternate" hreflang="${code}" href="${url(code)}" />`),
        `        <xhtml:link rel="alternate" hreflang="x-default" href="${SITE}" />`,
        "    </url>",
    ].join("\n");
});
write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${entries.join("\n")}
</urlset>
`);

const unused = [...allKeys].filter((key) => !used.has(key));
if (unused.length) console.warn(`Texts used nowhere: ${unused.join(", ")}`);
if (!stale.length) console.log("Up to date.");
else if (check) {
    console.error(`Out of date, run "node build.mjs": ${stale.join(", ")}`);
    process.exitCode = 1;
} else console.log(`Written: ${stale.join(", ")}`);
