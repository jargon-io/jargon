import type { EntryForm, EntryReading } from "./types.ts";

/**
 * Each form with the reading its row needs (`EntryForm.reading`): a kana form's is the one it spells, which carries its
 * tags, and any other form's the first that reads it.
 */
export function readForms(forms: EntryForm[], readings: EntryReading[]): EntryForm[] {
  return forms.map((form) => {
    const reading = readings.find((r) => r.text === form.text) ?? readings.find((r) => r.forms.includes(form.text));
    return reading ? { ...form, reading: { text: reading.text, tags: reading.tags } } : form;
  });
}
