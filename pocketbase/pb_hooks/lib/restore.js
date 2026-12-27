/// <reference path="../../pb_data/types.d.ts" />

// =============================================================================
// Restore a deleted expense from the history: the copy kept when it was
// deleted, and the way back (see activity.pb.js).
//
//   const restore = require(`${__hooks}/lib/restore.js`);
// =============================================================================

// Everything of an expense but its photos (their files go with the record).
var TEXTS = [
    "id", "description", "currency", "date", "icon", "notes",
    "payer", "created_by", "repeat_every", "repeat_next", "repeat_of",
];
var NUMBERS = ["amount", "exchange_rate", "repeat_day"];
var FLAGS = ["is_reimbursement", "is_income"];

/**
 * An expense in full, as JSON. `names` ({ participant ID: name }) says later
 * who is missing. Null when it cannot be read (never throws: the history must
 * not block a deletion).
 *
 * @param {core.App} app
 * @param {core.Record} record
 */
function copyOf(app, record) {
    try {
        var copy = {};
        TEXTS.forEach(function (field) {
            copy[field] = field === "id" ? record.id : record.getString(field);
        });
        NUMBERS.forEach(function (field) {
            copy[field] = record.getFloat(field);
        });
        FLAGS.forEach(function (field) {
            copy[field] = record.getBool(field);
        });
        copy.involved = toArray(record.getStringSlice("involved"));
        copy.split = JSON.parse(record.getString("split") || "null");
        copy.names = {};
        copy.involved.concat([copy.payer]).forEach(function (id) {
            var participant = findIn(app, "participants", id);
            if (participant) copy.names[id] = participant.getString("name");
        });
        return copy;
    } catch (err) {
        app.logger().warn("restore: expense not copied", "id", record.id, "error", String(err));
        return null;
    }
}

/** Go slice -> plain JS array. */
function toArray(list) {
    var result = [];
    for (var i = 0; i < list.length; i++) result.push(list[i]);
    return result;
}

/** A record, or null. */
function findIn(app, collection, id) {
    try {
        return id ? app.findRecordById(collection, id) : null;
    } catch (err) {
        return null;
    }
}

/**
 * The frozen rate today: the group may have changed currency since the
 * deletion. Each change is applied like /api/kimpay/{id}/currency did to the
 * expenses that were there (see currency.pb.js).
 */
function currentRate(app, kimpayId, copy, since) {
    var changes = app.findRecordsByFilter(
        "activities",
        "kimpay = {:id} && action = 'currency_changed' && created >= {:since}",
        "created",
        0,
        0,
        { id: kimpayId, since: since },
    );
    var currency = copy.currency || "EUR";
    var rate = copy.exchange_rate || 0;
    for (var i = 0; i < changes.length; i++) {
        var change = JSON.parse(changes[i].getString("data") || "{}");
        var factor = Number(change.rate) || 0;
        if (currency === change.to) rate = 0;
        else if (currency === change.from) rate = factor;
        else rate = rate > 0 ? rate * factor : 0;
        rate = Math.round(rate * 1e8) / 1e8;
    }
    return rate;
}

/**
 * Put the expense of a deleted line back, under its former ID, in one
 * transaction (the second of two calls at once sees the first one's work).
 *
 * @param {core.App} app
 * @param {string} kimpayId
 * @param {string} activityId
 * @param {{ id: string, name: string }} actor
 * @returns {{ status: number, body: object }}
 */
function restore(app, kimpayId, activityId, actor) {
    var activity = require(__hooks + "/lib/activity.js");
    var result = { status: 404, body: { message: "Not found" } };

    app.runInTransaction(function (txApp) {
        var line = findIn(txApp, "activities", activityId);
        if (!line || line.getString("kimpay") !== kimpayId) return;
        var copy = JSON.parse(line.getString("copy") || "null");
        if (!copy) return;

        if (!line.getBool("restorable") || findIn(txApp, "expenses", copy.id)) {
            result = { status: 409, body: { reason: "already_restored", message: "Already restored" } };
            return;
        }

        // A share of someone gone (or merged into someone else) cannot be
        // given back: the balances would be wrong.
        var isMember = function (id) {
            var participant = findIn(txApp, "participants", id);
            return !!participant && participant.getString("kimpay") === kimpayId;
        };
        var missing = [];
        [copy.payer].concat(copy.involved).forEach(function (id) {
            if (missing.indexOf(id) === -1 && !isMember(id)) missing.push(id);
        });
        if (missing.length > 0) {
            result = {
                status: 409,
                body: {
                    reason: "member_missing",
                    names: missing.map(function (id) { return copy.names[id] || ""; }).filter(function (name) { return name; }),
                    message: "Some members are no longer in the group",
                },
            };
            return;
        }

        var record = new Record(txApp.findCollectionByNameOrId("expenses"));
        TEXTS.concat(NUMBERS, FLAGS, ["involved", "split"]).forEach(function (field) {
            record.set(field, copy[field]);
        });
        record.set("kimpay", kimpayId);
        if (!isMember(copy.created_by)) record.set("created_by", "");
        record.set("exchange_rate", currentRate(txApp, kimpayId, copy, line.getString("created")));

        // Repeated: it goes on, without the copies of the days it was gone.
        var today = new Date().toISOString().slice(0, 10);
        var next = String(copy.repeat_next || "").slice(0, 10);
        if (copy.repeat_day > 0 && next && next <= today) {
            var repeat = require(__hooks + "/lib/repeat.js");
            var later = repeat.nextDate(next, copy.repeat_day, today, repeat.frequency(copy.repeat_every));
            record.set("repeat_next", later + " 00:00:00.000Z");
        }
        txApp.save(record);

        line.set("restorable", false);
        txApp.save(line);

        var action = copy.is_reimbursement ? "reimbursement_restored" : "expense_restored";
        activity.log(txApp, kimpayId, action, actor, record.id, activity.expenseData(txApp, record));
        result = { status: 200, body: { id: record.id } };
    });
    return result;
}

module.exports = {
    copyOf: copyOf,
    restore: restore,
};
