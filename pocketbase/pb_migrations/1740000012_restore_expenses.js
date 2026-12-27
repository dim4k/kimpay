migrate((app) => {
    // =========================================================================
    // A deleted expense can be restored from the history, by anyone in the
    // group (see pb_hooks/activity.pb.js):
    //
    //   copy         the whole expense as it was (IDs, split, rate), kept by
    //                the server only: hidden, so never sent to the app
    //   restorable   there is a copy, not restored yet (the app's button)
    //
    // Lines logged before this have no copy: they stay as they are.
    // =========================================================================

    const activities = app.findCollectionByNameOrId("activities");
    activities.fields.add(new JSONField({ name: "copy", maxSize: 100000, hidden: true }));
    activities.fields.add(new BoolField({ name: "restorable" }));
    const action = activities.fields.getByName("action");
    action.values = action.values.concat(["expense_restored", "reimbursement_restored"]);
    app.save(activities);
}, (app) => {
    const restored = ["expense_restored", "reimbursement_restored"];
    // Lines with an action that no longer exists could not be saved any more.
    app.db().newQuery("DELETE FROM activities WHERE action IN ('expense_restored', 'reimbursement_restored')").execute();

    const activities = app.findCollectionByNameOrId("activities");
    ["copy", "restorable"].forEach((name) => activities.fields.removeByName(name));
    const action = activities.fields.getByName("action");
    action.values = action.values.filter((v) => restored.indexOf(v) === -1);
    app.save(activities);
});
