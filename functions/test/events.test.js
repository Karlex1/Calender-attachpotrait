const test = require("node:test");
const assert = require("node:assert/strict");
const { isValidEvent } = require("../events");

test("accepts events in the Sunday Firestore schema", () => {
  assert.equal(isValidEvent({
    title: "Walk",
    date: "2026-11-30",
    time: "09:15",
    color: "green",
  }), true);
});

test("rejects malformed or out-of-range event fields", () => {
  assert.equal(isValidEvent({
    title: "Appointment",
    date: "2026-11-30",
    time: "25:00",
    color: "green",
  }), false);
  assert.equal(isValidEvent({
    title: "x".repeat(81),
    date: "2026-11-30",
    time: "09:15",
    color: "green",
  }), false);
});
