// =============================================================================
// The two emails (login link, link of a new group) in German, Spanish and
// Portuguese: they fell back to English. In French and English, a few words
// only: how long the link works, no capitals inside a sentence, and a group's
// link named for what it is (it goes to the person who created the group).
//
// Templates already there are not rewritten: known sentences are replaced
// where they are found, and a language added by hand is left as it is.
// =============================================================================

// Texts of the new languages, with the layout of the first two.
const TEXTS = {
    login_magic_link: {
        de: {
            subject: "Anmeldung bei Kimpay",
            title: "Anmeldung bei Kimpay",
            text: "Tippe auf den Button, um dich sofort anzumelden. Der Link gilt 24 Stunden.",
            button: "Anmelden",
        },
        es: {
            subject: "Iniciar sesión en Kimpay",
            title: "Iniciar sesión en Kimpay",
            text: "Pulsa el botón para iniciar sesión al instante. El enlace es válido durante 24 horas.",
            button: "Iniciar sesión",
        },
        pt: {
            subject: "Entrar no Kimpay",
            title: "Entrar no Kimpay",
            text: "Toque no botão para entrar na hora. O link vale por 24 horas.",
            button: "Entrar",
        },
    },
    share_kimpay: {
        de: {
            subject: "Hallo {creator}, dein Kimpay „{name}“ ist bereit!",
            title: "Dein Kimpay-Link",
            text: 'Öffne <strong style="color: #4f46e5;">{name}</strong>, um Ausgaben ganz einfach unter Freunden zu teilen. Dieser Link läuft nicht ab: Bewahre diese E-Mail auf, um die Gruppe wiederzufinden.',
            button: "Gruppe öffnen",
        },
        es: {
            subject: "Hola {creator}, ¡tu Kimpay «{name}» está listo!",
            title: "Tu enlace de Kimpay",
            text: 'Abre <strong style="color: #4f46e5;">{name}</strong> para seguir y compartir los gastos fácilmente entre amigos. Este enlace no caduca: guarda este correo para volver a encontrar el grupo.',
            button: "Abrir el Kimpay",
        },
        pt: {
            subject: "Olá {creator}, seu Kimpay “{name}” está pronto!",
            title: "Seu link do Kimpay",
            text: 'Abra <strong style="color: #4f46e5;">{name}</strong> para acompanhar e dividir as despesas entre amigos com facilidade. Este link não expira: guarde este e-mail para encontrar o grupo de novo.',
            button: "Abrir o Kimpay",
        },
    },
};

const COMMON = {
    de: { help: "Falls der Button nicht funktioniert, kopiere diesen Link:", footer: "Gemeinsame Ausgaben, ganz einfach" },
    es: { help: "Si el botón no funciona, copia este enlace:", footer: "Gastos compartidos, sin complicaciones" },
    pt: { help: "Se o botão não funcionar, copie este link:", footer: "Despesas compartilhadas, sem complicação" },
};

const bodyOf = (text, common) => `
<div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f8fafc; padding: 40px 20px;">
  <div style="max-width: 500px; margin: 0 auto; background: white; border-radius: 24px; padding: 40px; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1);">

    <div style="text-align: center; margin-bottom: 30px;">
       <img src="https://app.kimpay.io/icon-192x192.png" width="64" height="64" alt="Kimpay" style="border-radius: 12px;" />
    </div>

    <h2 style="color: #0f172a; font-size: 24px; font-weight: 800; margin-bottom: 16px; text-align: center; letter-spacing: -0.025em;">
       ${text.title}
    </h2>

    <p style="color: #475569; font-size: 16px; line-height: 1.6; margin-bottom: 32px; text-align: center;">
       ${text.text}
    </p>

    <div style="text-align: center; margin-bottom: 40px;">
       <a href="{url}" style="background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%); color: white; padding: 16px 32px; text-decoration: none; border-radius: 16px; font-weight: 700; font-size: 16px; display: inline-block; box-shadow: 0 4px 12px rgba(79, 70, 229, 0.3); transition: transform 0.2s;">
         ${text.button}
       </a>
    </div>

    <div style="border-top: 1px solid #e2e8f0; padding-top: 24px; text-align: center;">
       <p style="color: #94a3b8; font-size: 12px; margin: 0;">
         ${common.help}<br>
         <a href="{url}" style="color: #64748b; text-decoration: none; word-break: break-all;">{url}</a>
       </p>
    </div>

  </div>
  <div style="text-align: center; margin-top: 24px;">
     <p style="color: #cbd5e1; font-size: 12px;">© Kimpay - ${common.footer}</p>
  </div>
</div>
`;

// [slug, locale, sentence as written by the earlier migrations, new one]
const SENTENCES = [
    [
        "login_magic_link", "fr",
        "Cliquez sur le bouton ci-dessous pour vous connecter instantanément.",
        "Cliquez sur le bouton ci-dessous pour vous connecter instantanément. Ce lien est valable 24 heures.",
    ],
    ["login_magic_link", "fr", "Me Connecter", "Me connecter"],
    [
        "login_magic_link", "en",
        "Click the button below to log in instantly.",
        "Click the button below to log in instantly. This link works for 24 hours.",
    ],
    ["login_magic_link", "en", "Log In", "Log in"],
    ["share_kimpay", "fr", "{creator} vous invite !", "Votre lien Kimpay"],
    [
        "share_kimpay", "fr",
        "partager les dépenses simplement entre amis.",
        "partager les dépenses simplement entre amis. Ce lien n'expire pas : gardez cet e-mail pour retrouver le groupe.",
    ],
    ["share_kimpay", "fr", "Rejoindre le Groupe", "Ouvrir le Kimpay"],
    ["share_kimpay", "en", "{creator} invited you!", "Your Kimpay link"],
    ["share_kimpay", "en", "Join the Kimpay group : <strong", "Join the Kimpay group <strong"],
    [
        "share_kimpay", "en",
        "to easily track and split expenses with friends.",
        "to easily track and split expenses with friends. This link does not expire: keep this email to find the group again.",
    ],
    ["share_kimpay", "en", "Join the Group", "Open the Kimpay"],
];

const findTemplate = (app, slug, locale) => {
    try {
        return app.findFirstRecordByFilter(
            "email_templates",
            "slug = {:slug} && locale = {:locale}",
            { slug: slug, locale: locale },
        );
    } catch (err) {
        return null; // Not there
    }
};

migrate((app) => {
    SENTENCES.forEach(([slug, locale, before, after]) => {
        const record = findTemplate(app, slug, locale);
        if (!record) return;
        const body = record.getString("body");
        if (body.indexOf(before) === -1) return;
        record.set("body", body.split(before).join(after));
        app.save(record);
    });

    const collection = app.findCollectionByNameOrId("email_templates");
    Object.keys(TEXTS).forEach((slug) => {
        // The sender may have been changed by hand: the same in every language.
        const english = findTemplate(app, slug, "en");
        Object.keys(TEXTS[slug]).forEach((locale) => {
            if (findTemplate(app, slug, locale)) return;
            const record = new Record(collection);
            record.set("slug", slug);
            record.set("locale", locale);
            record.set("sender_name", english ? english.getString("sender_name") : "");
            record.set("sender_address", english ? english.getString("sender_address") : "");
            record.set("subject", TEXTS[slug][locale].subject);
            record.set("body", bodyOf(TEXTS[slug][locale], COMMON[locale]));
            app.save(record);
        });
    });
}, (app) => {
    // Only the templates still as they were added.
    Object.keys(TEXTS).forEach((slug) => {
        Object.keys(TEXTS[slug]).forEach((locale) => {
            const record = findTemplate(app, slug, locale);
            if (record && record.getString("body") === bodyOf(TEXTS[slug][locale], COMMON[locale])) app.delete(record);
        });
    });

    SENTENCES.slice().reverse().forEach(([slug, locale, before, after]) => {
        const record = findTemplate(app, slug, locale);
        if (!record) return;
        const body = record.getString("body");
        if (body.indexOf(after) === -1) return;
        record.set("body", body.split(after).join(before));
        app.save(record);
    });
});
