// The county lists every name in capitals ("MCDONALD, KAYLA JO"). For display
// we turn that into title case ("McDonald, Kayla Jo"). This is a best guess:
// capitals don't say whether a name is "McDonald" or "Mcdonald", "De La Cruz"
// or "de la Cruz", so some names will come out differently from how the person
// writes them. The stored data is never changed, only what's shown.

// Suffixes written a fixed way rather than as ordinary words.
const SUFFIXES = { JR: 'Jr', SR: 'Sr', II: 'II', III: 'III', IV: 'IV' }

export function displayName(name) {
  if (!name) return name
  // Word by word: a word in capitals gets title case; a word that already has
  // lowercase letters was typed that way on purpose ("Jr", "Farias-Rodriguez")
  // and is left as it is.
  return name.replace(/[^\s,]+/g, word => word !== word.toUpperCase() ? word : word
    .toLowerCase()
    // Every run of letters starts with a capital: covers hyphens
    // (Foley-Solis) and apostrophes (O'Neil), accented letters included.
    .replace(/\p{L}+/gu, w => SUFFIXES[w.toUpperCase()] ?? w[0].toUpperCase() + w.slice(1))
    // Mc names: McDonald, McClain. (Mac is left alone: Mack, Macy.)
    .replace(/\bMc(\p{Ll})/gu, (_, c) => 'Mc' + c.toUpperCase()))
}
