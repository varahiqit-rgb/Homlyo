// ============================================================
// displayLabel - sentence case for labels that come from the API
// (`*_display` fields built from Django `choices`, e.g. "Inspection
// Scheduled", "Property Ownership Document").
//
// Display only: the raw values (status keys, enums) are never changed, and
// the backend labels stay as they are (no migration just for capitals).
// See COPY_STANDARD.md.
// ============================================================

// Names that keep their capitals (COPY_STANDARD.md §1).
const KEEP_PHRASES = [
  "HOMLYO",
  "Property Marketplace",
  "Property Verification",
  "Property Protection",
  "Property Finder",
  "Aadhaar",
  "India",
  "Indian",
];

const isAcronym = (word) => /^[A-Z0-9&]{2,}s?$/.test(word.replace(/[^A-Za-z0-9&]/g, ""));

function lowerWord(word) {
  if (isAcronym(word)) return word;
  // Hyphenated words: "Semi-Furnished" -> "semi-furnished"; "North-East" -> "north-east".
  return word
    .split("-")
    .map((part) => (isAcronym(part) ? part : part.toLowerCase()))
    .join("-");
}

/**
 * "Inspection Scheduled" -> "Inspection scheduled",
 * "Property Protection Plan" -> "Property Protection plan",
 * "UPI Payment Failed" -> "UPI payment failed".
 * Non-strings and empty values are returned unchanged.
 */
export function displayLabel(text) {
  if (typeof text !== "string" || !text.trim()) return text;
  const kept = [];
  let s = text;
  KEEP_PHRASES.forEach((phrase) => {
    s = s.replace(new RegExp(`\\b${phrase}\\b`, "g"), () => {
      kept.push(phrase);
      return `\uE000${kept.length - 1}\uE000`;
    });
  });
  let first = true;
  s = s.replace(/[^\s/(),]+/g, (word) => {
    if (word.startsWith("\uE000")) {
      first = false;
      return word;
    }
    if (first) {
      first = false;
      return isAcronym(word) ? word : word.charAt(0).toUpperCase() + lowerWord(word.slice(1));
    }
    return lowerWord(word);
  });
  return s.replace(/\uE000(\d+)\uE000/g, (_, i) => kept[Number(i)]);
}

export default displayLabel;
