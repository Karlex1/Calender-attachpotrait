const admin = require("firebase-admin");
const { onRequest } = require("firebase-functions/v2/https");
const { isValidEvent } = require("./events");

admin.initializeApp();

exports.getCalendarEvents = onRequest({ region: "us-central1" }, async (req, res) => {
  res.set("Cache-Control", "private, no-store");

  if (req.method !== "GET") {
    res.set("Allow", "GET").status(405).json({ error: "method_not_allowed" });
    return;
  }

  const authorization = req.get("authorization") || "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }

  let user;
  try {
    user = await admin.auth().verifyIdToken(match[1]);
  } catch (error) {
    console.warn("Firebase ID token verification failed.", error.code || error.message);
    res.status(401).json({ error: "unauthorized" });
    return;
  }

  try {
    const snapshot = await admin.firestore()
      .collection("users")
      .doc(user.uid)
      .collection("events")
      .get();

    const events = snapshot.docs
      .map((document) => ({ ...document.data(), id: document.id }))
      .filter(isValidEvent)
      .map(({ id, title, date, time, color }) => ({ id, title, date, time, color }))
      .sort((left, right) => `${left.date}T${left.time}`.localeCompare(`${right.date}T${right.time}`));

    res.status(200).json({ events });
  } catch (error) {
    console.error("Could not load calendar events for the authenticated user.", error);
    res.status(500).json({ error: "calendar_unavailable" });
  }
});
