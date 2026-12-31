// The City writes street names in capitals with short forms: "PIKE ST", "POST AL".

/** City names whose words are not in the order or form people say. */
const SPECIAL: Record<string, string> = {
  "ALASKAN ER WAY": "Alaskan Way",
  "ALASKAN WR WAY": "Alaskan Way",
  "PIKE LOWER ST": "Lower Pike St",
  "PIKE PL": "Pike Place",
};
const WORDS: Record<string, string> = { AL: "Alley" };

export function streetName(city: string): string {
  return (
    SPECIAL[city] ??
    city
      .split(" ")
      .map(
        (word) => WORDS[word] ?? word.charAt(0) + word.slice(1).toLowerCase(),
      )
      .join(" ")
  );
}
