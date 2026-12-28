import { CopyRows, type Db } from "@jargon/build";

const columns = {
  lexeme: ["id", "source_id", "source_ref", "language", "kind"],
  lexeme_frequency: ["source_id", "lexeme_id", "scheme", "value", "written_form_id"],
  written_form: ["id", "source_id", "lexeme_id", "position", "text", "script"],
  written_form_tag: ["source_id", "written_form_id", "tag"],
  reading: ["id", "source_id", "lexeme_id", "position", "language", "system", "text"],
  reading_tag: ["source_id", "reading_id", "tag"],
  reading_form: ["source_id", "lexeme_id", "reading_id", "written_form_id"],
  sense: ["id", "source_id", "lexeme_id", "position", "source_data"],
  sense_tag: ["source_id", "sense_id", "kind", "tag"],
  sense_form: ["source_id", "lexeme_id", "sense_id", "written_form_id"],
  sense_reading: ["source_id", "lexeme_id", "sense_id", "reading_id"],
  gloss: ["source_id", "sense_id", "position", "language", "type", "text"],
  tag: ["source_id", "code", "description"],
} as const;

interface Spelling {
  text: string;
  tags: string[];
  common?: boolean;
}

export interface LexicalEntry {
  id: string;
  kanji: Spelling[];
  kana: (Spelling & { appliesToKanji: string[] })[];
}

export function japaneseScript(text: string): string {
  const han = /[\p{Script=Han}々〆〇ヶ]/u.test(text);
  const hira = /\p{Script=Hiragana}/u.test(text);
  const kata = /\p{Script=Katakana}/u.test(text);
  const latin = /\p{Script=Latin}/u.test(text);
  if (han || ((hira || kata) && latin)) return "Jpan";
  if (hira && kata) return "Hrkt";
  if (hira) return "Hira";
  if (kata) return "Kana";
  if (latin) return "Latn";
  return "Zyyy";
}

export function restrictedIds(texts: string[], choices: Map<string, number>, entry: string): number[] {
  return [...new Set(texts.map((text) => {
    const id = choices.get(text);
    if (id === undefined) throw new Error(`${entry}: restriction refers to missing form or reading ${JSON.stringify(text)}`);
    return id;
  }))];
}

export class LexiconRows {
  readonly rows = new CopyRows();
  #ids = { lexeme: 0, form: 0, reading: 0, sense: 0 };

  async flush(db: Db): Promise<void> {
    await this.rows.flush(db);
  }

  add(table: keyof typeof columns, ...values: unknown[]): void {
    this.rows.add(table, columns[table], ...values);
  }

  entry(
    source: string, input: LexicalEntry, kind: "word" | "name",
    onForm?: (id: number, text: string) => void,
  ) {
    const ids = this.#ids;
    const id = ++ids.lexeme;
    this.add("lexeme", id, source, input.id, "ja", kind);
    const forms = new Map<string, number>();
    const kanji = new Map<string, number>();
    const kana = new Map<string, number>();
    const entry = `${source} ${input.id}`;

    const form = (text: string) => {
      const known = forms.get(text);
      if (known !== undefined) return known;
      const formId = ++ids.form;
      this.add("written_form", formId, source, id, forms.size, text, japaneseScript(text));
      forms.set(text, formId);
      onForm?.(formId, text);
      return formId;
    };
    for (const spelling of input.kanji) {
      const formId = form(spelling.text);
      kanji.set(spelling.text, formId);
      if (kind === "word") {
        for (const tag of new Set(spelling.tags)) this.add("written_form_tag", source, formId, tag);
      }
    }
    input.kana.forEach((reading, position) => {
      const readingId = ++ids.reading;
      this.add("reading", readingId, source, id, position, "ja", "kana", reading.text);
      kana.set(reading.text, readingId);
      if (kind === "word") {
        for (const tag of new Set(reading.tags)) this.add("reading_tag", source, readingId, tag);
      }
      // A reading always applies to its own spelling. An empty restriction list adds no kanji forms.
      const targets = reading.appliesToKanji.includes("*")
        ? kanji.values() : restrictedIds(reading.appliesToKanji, kanji, entry);
      for (const formId of new Set([form(reading.text), ...targets])) {
        this.add("reading_form", source, id, readingId, formId);
      }
    });

    return { id, kanji, kana, forms };
  }

  sense(source: string, lexeme: number, position: number, data: Record<string, unknown>): number {
    const id = ++this.#ids.sense;
    this.add("sense", id, source, lexeme, position, Object.keys(data).length ? JSON.stringify(data) : null);
    return id;
  }

  gloss(source: string, sense: number, position: number, lang: string, type: string | null, text: string): void {
    this.add("gloss", source, sense, position, lang === "eng" ? "en" : lang, type, text);
  }
}
