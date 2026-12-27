/**
 * The pictures of the link previews (og:image), one per language:
 * - og-home.<lang>.jpg    the app itself, a read-only link
 * - og-image.<lang>.jpg   an invitation (English: og-image.jpg, drawn first)
 *
 * Usage: node scripts/og-images.mjs (writes into static/). Which one is served
 * is decided in nginx.conf.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const file = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const TEXTS = {
    en: {
        invite: "You're invited to a Kimpay",
        title: ['Split expenses,', 'not friendships.'],
        text: 'Add what you paid. Kimpay works out who owes whom, to the cent.',
        group: 'Weekend in Lisbon', summary: '4 people · 12 expenses', total: 'Total spent',
        lines: [['Dinner at Time Out', 'Paid by Léa'], ['Apartment', 'Paid by Tom']],
        amounts: ['€1,284.60', '€86.40', '€540.00'],
        debt: ['Marc owes Tom', '€42.15'], free: 'Free, no account needed',
    },
    fr: {
        invite: 'Vous êtes invité dans un Kimpay',
        title: ['Partagez vos', 'dépenses entre amis.'],
        text: 'Ajoutez ce que vous avez payé. Kimpay calcule qui doit quoi, au centime près.',
        group: 'Week-end à Lisbonne', summary: '4 personnes · 12 dépenses', total: 'Total dépensé',
        lines: [['Dîner au Time Out', 'Payé par Léa'], ['Appartement', 'Payé par Tom']],
        amounts: ['1 284,60 €', '86,40 €', '540,00 €'],
        debt: ['Marc doit à Tom', '42,15 €'], free: 'Gratuit, sans compte',
    },
    de: {
        invite: 'Du bist zu einem Kimpay eingeladen',
        title: ['Ausgaben mit', 'Freunden teilen.'],
        text: 'Trag ein, was du bezahlt hast. Kimpay rechnet aus, wer wem was schuldet.',
        group: 'Wochenende in Lissabon', summary: '4 Personen · 12 Ausgaben', total: 'Gesamtausgaben',
        lines: [['Essen im Time Out', 'Bezahlt von Léa'], ['Wohnung', 'Bezahlt von Tom']],
        amounts: ['1.284,60 €', '86,40 €', '540,00 €'],
        debt: ['Marc schuldet Tom', '42,15 €'], free: 'Kostenlos, ohne Konto',
    },
    es: {
        invite: 'Te han invitado a un Kimpay',
        title: ['Divide los gastos', 'con amigos.'],
        text: 'Añade lo que has pagado. Kimpay calcula quién debe a quién, al céntimo.',
        group: 'Finde en Lisboa', summary: '4 personas · 12 gastos', total: 'Total gastado',
        lines: [['Cena en Time Out', 'Pagado por Léa'], ['Apartamento', 'Pagado por Tom']],
        amounts: ['1284,60 €', '86,40 €', '540,00 €'],
        debt: ['Marc debe a Tom', '42,15 €'], free: 'Gratis, sin cuenta',
    },
    pt: {
        invite: 'Você foi convidado para um Kimpay',
        title: ['Divida as despesas', 'com amigos.'],
        text: 'Adicione o que você pagou. O Kimpay calcula quem deve a quem, até o último centavo.',
        group: 'Fim de semana em Lisboa', summary: '4 pessoas · 12 despesas', total: 'Total gasto',
        lines: [['Jantar no Time Out', 'Pago por Léa'], ['Apartamento', 'Pago por Tom']],
        amounts: ['€ 1.284,60', '€ 86,40', '€ 540,00'],
        debt: ['Marc deve a Tom', '€ 42,15'], free: 'Grátis, sem conta',
    },
};

const font = readFileSync(file('static/fonts/Outfit.woff2')).toString('base64');
const logo = readFileSync(file('static/logo.svg'), 'utf8')
    .replace(/^[\s\S]*?<svg/, '<svg')
    .replace(/fill="#[0-9a-f]+"/gi, 'fill="#fff"');

const icon = (path, color, background) =>
    `<i style="background:${background}"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${path}</svg></i>`;
const SUN = '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>';
const FORK = '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2M7 2v20M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>';
const HOUSE = '<path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM9 22V12h6v10"/>';

const page = (lang, t, invite) => `<!doctype html><html lang="${lang}"><meta charset="utf-8"><style>
@font-face { font-family: Outfit; font-weight: 100 900; src: url(data:font/woff2;base64,${font}); }
* { box-sizing: border-box; margin: 0; }
body { width: 1200px; height: 630px; overflow: hidden; position: relative; color: #fff; font-family: Outfit;
  background: radial-gradient(600px 420px at 12% 105%, #8b45cf, transparent 70%), linear-gradient(120deg, #4338ca, #4f46e5 45%, #2563eb); }
.logo { position: absolute; left: 76px; top: 68px; display: flex; align-items: center; gap: 14px; font-size: 40px; font-weight: 600; }
.logo svg { width: 54px; height: 54px; }
.left { position: absolute; left: 76px; top: 186px; width: 560px; }
.pill { display: inline-flex; align-items: center; gap: 10px; height: 46px; padding: 0 19px 0 12px; border-radius: 23px; margin-bottom: 26px;
  background: rgb(255 255 255 / .16); border: 1px solid rgb(255 255 255 / .28); font-size: 21px; font-weight: 500; }
.pill b { width: 10px; height: 10px; border-radius: 5px; background: #4ade80; box-shadow: 0 0 0 4px rgb(74 222 128 / .3); }
h1 { font-size: ${Math.max(...t.title.map((l) => l.length)) > 16 ? 62 : 74}px; line-height: 1; font-weight: 700; letter-spacing: -.02em; white-space: nowrap; }
h1 span { color: #c7d2fe; }
.left p { margin-top: 28px; font-size: 25px; line-height: 34px; color: #dbe1ff; width: 520px; }
.card { position: absolute; left: 690px; top: 60px; width: 440px; padding: 24px 26px; border-radius: 28px; background: #fff; color: #0f172a;
  transform: rotate(3deg); box-shadow: 0 30px 60px rgb(15 23 42 / .35); }
.row { display: flex; align-items: center; gap: 14px; }
.row div { flex: 1; min-width: 0; }
.row strong { display: block; font-size: 20px; font-weight: 500; white-space: nowrap; }
.row small { font-size: 16px; color: #64748b; }
.row em { font-style: normal; font-size: 20px; font-weight: 600; white-space: nowrap; }
i { display: flex; align-items: center; justify-content: center; width: 42px; height: 42px; border-radius: 12px; flex: none; }
.head strong { font-size: 25px; font-weight: 600; }
.total { display: flex; justify-content: space-between; align-items: center; margin: 18px 0 14px; padding: 16px 18px; border-radius: 18px; background: #eef2ff; color: #4338ca; font-size: 18px; }
.total b { font-size: 34px; font-weight: 700; color: #312e81; white-space: nowrap; }
.line { padding: 12px 0; border-bottom: 1px solid #eef0f4; }
.debt { margin-top: 14px; padding: 14px 18px; border-radius: 16px; background: #ecfdf5; color: #065f46; font-size: 18px; display: flex; justify-content: space-between; }
.free { position: absolute; left: 640px; top: 470px; height: 58px; padding: 0 20px 0 13px; border-radius: 18px; background: #fff; color: #0f172a; display: flex; align-items: center; gap: 11px;
  font-size: 19px; font-weight: 500; transform: rotate(-4deg); box-shadow: 0 16px 34px rgb(15 23 42 / .3); }
.free i { width: 34px; height: 34px; border-radius: 17px; background: #22c55e; }
</style>
<div class="logo">${logo}Kimpay</div>
<div class="left">${invite ? `<div class="pill"><b></b>${t.invite}</div>` : ''}<h1>${t.title[0]}<br><span>${t.title[1]}</span></h1><p>${t.text}</p></div>
<div class="card">
  <div class="row head">${icon(SUN, '#d97706', '#fef3c7')}<div><strong>${t.group}</strong><small>${t.summary}</small></div></div>
  <div class="total">${t.total}<b>${t.amounts[0]}</b></div>
  <div class="row line">${icon(FORK, '#db2777', '#fce7f3')}<div><strong>${t.lines[0][0]}</strong><small>${t.lines[0][1]}</small></div><em>${t.amounts[1]}</em></div>
  <div class="row line">${icon(HOUSE, '#2563eb', '#dbeafe')}<div><strong>${t.lines[1][0]}</strong><small>${t.lines[1][1]}</small></div><em>${t.amounts[2]}</em></div>
  <div class="debt"><span>${t.debt[0]} <b>${t.debt[1]}</b></span>→</div>
</div>
<div class="free"><i><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5L20 7"/></svg></i>${t.free}</div>`;

const browser = await chromium.launch();
const tab = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const [lang, texts] of Object.entries(TEXTS)) {
    for (const invite of [false, true]) {
        // The English invitation is a drawing of its own (og-image.jpg).
        if (invite && lang === 'en') continue;
        await tab.setContent(page(lang, texts, invite));
        await tab.evaluate(() => document.fonts.ready);
        await tab.screenshot({ path: file(`static/${invite ? 'og-image' : 'og-home'}.${lang}.jpg`), type: 'jpeg', quality: 82 });
    }
}
await browser.close();
