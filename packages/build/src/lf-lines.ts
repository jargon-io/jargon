import { StringDecoder } from "node:string_decoder";

// The exports and snapshot use LF. Sentence text can contain other line separators.
export async function* lfLines(input: AsyncIterable<Buffer>): AsyncGenerator<string> {
  const decoder = new StringDecoder("utf8");
  let remainder = "";
  for await (const chunk of input) {
    const lines = (remainder + decoder.write(chunk)).split("\n");
    remainder = lines.pop()!;
    yield* lines;
  }
  const last = remainder + decoder.end();
  if (last) yield last;
}
