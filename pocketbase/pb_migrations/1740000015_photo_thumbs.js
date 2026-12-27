migrate((app) => {
    // =========================================================================
    // The size the expense form shows its photos at. A size that is not listed
    // here is answered with the original file (100x100 is always available).
    // =========================================================================

    const expenses = app.findCollectionByNameOrId("expenses");
    expenses.fields.getByName("photos").thumbs = ["200x200"];
    app.save(expenses);
}, (app) => {
    const expenses = app.findCollectionByNameOrId("expenses");
    expenses.fields.getByName("photos").thumbs = [];
    app.save(expenses);
});
