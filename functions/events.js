const validColors = new Set(["green", "lilac", "peach"]);
const validDate = /^\d{4}-\d{2}-\d{2}$/;
const validTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function isValidEvent(data) {
  return data &&
    typeof data.title === "string" &&
    data.title.length > 0 &&
    data.title.length <= 80 &&
    typeof data.date === "string" &&
    validDate.test(data.date) &&
    typeof data.time === "string" &&
    validTime.test(data.time) &&
    validColors.has(data.color);
}

module.exports = { isValidEvent };
