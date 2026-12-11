// Search syntax shared by the gem, support and unique finders.
//
//   fire projectile      both words (space means "and")
//   fire & projectile    same thing, written out
//   fire || cold         either word
//   !totem               without the word
//   "ice nova"           an exact phrase
//
// "&" binds tighter than "||", so `fire & spell || cold` is
// (fire and spell) or cold. Matching is case-insensitive and looks for the
// word at the start of any word in the text ("ice" finds "Ice Nova" and
// "slice" doesn't match "ice").

interface Term {
  text: string;
  not: boolean;
  re: RegExp; // matches at the start of a word, so "ice" skips "slice"
}
const term = (text: string, not: boolean): Term => ({
  text,
  not,
  re: new RegExp("(^|[^a-z0-9])" + text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
});
/** OR of ANDs of terms. An empty query matches everything. */
export type Query = Term[][];

export function parseQuery(input: string): Query {
  const groups: Query = [];
  for (const part of input.split("||")) {
    const terms: Term[] = [];
    // tokens: !"a phrase", "a phrase", !word, word, separated by space or &
    const re = /(!?)\s*"([^"]*)"?|([^\s&"]+)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(part))) {
      if (m[2] !== undefined) {
        const text = m[2].trim().toLowerCase();
        if (text) terms.push(term(text, m[1] === "!"));
      } else {
        let w = m[3];
        let not = false;
        while (w.startsWith("!")) {
          not = !not;
          w = w.slice(1);
        }
        if (w) terms.push(term(w.toLowerCase(), not));
      }
    }
    if (terms.length) groups.push(terms);
  }
  return groups;
}

/** `haystack` should already be lower-case (join the fields you search). */
export function matchQuery(q: Query, haystack: string): boolean {
  if (q.length === 0) return true;
  return q.some((and) => and.every((t) => t.re.test(haystack) !== t.not));
}

export const QUERY_HELP = "Space or & means and, || means or, ! means not, quotes keep a phrase together.";
