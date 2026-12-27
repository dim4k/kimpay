migrate((app) => {
    // =========================================================================
    // The logo at the top of the emails: its address never existed on the
    // website (404, an empty frame). The app's icon is there and stays there.
    // Only the address changes, wherever it is: templates edited by hand keep
    // everything else.
    // =========================================================================

    const LOGO = "https://app.kimpay.io/icon-192x192.png";
    const records = app.findRecordsByFilter("email_templates", "body ~ 'https://kimpay.io/logo.'", "", 0, 0);
    for (let i = 0; i < records.length; i++) {
        const record = records[i];
        const body = record.getString("body");
        const next = body
            .split("https://kimpay.io/logo.png").join(LOGO)
            .split("https://kimpay.io/logo.svg").join(LOGO);
        if (next === body) continue;
        record.set("body", next);
        app.save(record);
    }
}, (app) => {
    const records = app.findRecordsByFilter("email_templates", "body ~ 'https://app.kimpay.io/icon-192x192.png'", "", 0, 0);
    for (let i = 0; i < records.length; i++) {
        const record = records[i];
        record.set("body", record.getString("body").split("https://app.kimpay.io/icon-192x192.png").join("https://kimpay.io/logo.png"));
        app.save(record);
    }
});
