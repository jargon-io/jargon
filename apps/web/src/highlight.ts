/** What a run of code is, for its colour. Text with no kind keeps the page's. */
export type CodeKind = "heading" | "input" | "key" | "literal" | "punctuation" | "string" | "tag";

export interface CodeRun {
  text: string;
  kind?: CodeKind;
}

type Rules = [CodeKind | undefined, RegExp][];

const json: Rules = [
  ["key", /"(?:[^"\\\n]|\\.)*"(?=\s*:)/],
  ["string", /"(?:[^"\\\n]|\\.)*"/],
  ["literal", /-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b|\b(?:true|false|null)\b/],
  ["punctuation", /[{}[\],:]/],
];

// A prompt is prose, so only what stands apart from it takes a colour: who speaks, what is filled in, quoted code and
// markup, and the JSON it shows. A number in a sentence stays text, and so
// does a quote mark against a letter or a digit, such as an inch mark.
const prompt: Rules = [
  ["heading", /^(?:System|User|Assistant|Tool):[ \t]*$|^#{1,6} .*$/],
  ["input", /\{\{[^{}\n]*\}\}/],
  ["string", /`[^`\n]+`/],
  ["key", /(?<![A-Za-z0-9\\])"(?:[^"\\\n]|\\.)*"(?![A-Za-z0-9])(?=\s*:)/],
  ["string", /(?<![A-Za-z0-9\\])"(?:[^"\\\n]|\\.)*"(?![A-Za-z0-9])/],
  ["tag", /<\/?[A-Za-z][^<>\n]*>/],
];

const compile = (rules: Rules) => new RegExp(rules.map(([, pattern]) => `(${pattern.source})`).join("|"), "gm");
const languages = { json: { rules: json, pattern: compile(json) }, prompt: { rules: prompt, pattern: compile(prompt) } };

/** Splits code into runs by what each is. The runs join back to the text as it was given. */
export function highlight(text: string, language: keyof typeof languages): CodeRun[] {
  const { rules, pattern } = languages[language];
  const runs: CodeRun[] = [];
  let end = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > end) runs.push({ text: text.slice(end, match.index) });
    const kind = rules[match.slice(1).findIndex((group) => group !== undefined)]?.[0];
    runs.push({ text: match[0], ...(kind && { kind }) });
    end = match.index + match[0].length;
  }
  if (end < text.length) runs.push({ text: text.slice(end) });
  return runs;
}
