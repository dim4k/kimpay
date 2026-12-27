migrate((app) => {
    // =========================================================================
    // 1. participants.listRule: for a guest, `@request.auth.id` is empty, and so
    //    is the `user` of a participant without an account: the rule matched,
    //    and anyone could list them all, with the ID of their group (which is
    //    enough to read and edit it). An account is now required.
    //
    // 2. kimpays.deleteRule: the owner only. It also asked the creator's
    //    participant to be linked to the owner: once the creator had left the
    //    group, nobody could delete it anymore. Claiming a participant still
    //    does not make anyone the owner (see 1740000000_kimpay_owner).
    //
    // 3. Sessions last 60 days, renewed whenever the app is opened: with a few
    //    days only, an occasional user was logged out between two visits.
    // =========================================================================

    const participants = app.findCollectionByNameOrId("participants");
    participants.listRule = "@request.auth.id != '' && user = @request.auth.id";
    app.save(participants);

    const kimpays = app.findCollectionByNameOrId("kimpays");
    kimpays.deleteRule = "@request.auth.id != '' && owner = @request.auth.id";
    app.save(kimpays);

    const users = app.findCollectionByNameOrId("users");
    users.authToken.duration = 60 * 24 * 60 * 60;
    app.save(users);
}, (app) => {
    // The listRule stays closed: reopening it would expose every group.
    const kimpays = app.findCollectionByNameOrId("kimpays");
    kimpays.deleteRule = "@request.auth.id != '' && owner = @request.auth.id && created_by.user = @request.auth.id";
    app.save(kimpays);

    const users = app.findCollectionByNameOrId("users");
    users.authToken.duration = 7 * 24 * 60 * 60;
    app.save(users);
});
