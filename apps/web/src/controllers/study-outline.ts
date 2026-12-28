import { Controller } from "@hotwired/stimulus";

// The sentence outline's island. With no script the sentence and its outline mark each other by a style
// (`components/jargon/outline.tsx`), and the outline shows every row. Script narrows it to what the reader selects:
// while a selection in the sentence stands, the outline shows only the rows of the nodes over its tokens,
// by the rule `SpanOutline` narrows by (`narrow.ts`), and clearing the selection shows what the server sent: every row,
// or, for a long outline, the part it starts narrowed to (`data-focused`), its tokens marked. A click on a token of the
// sentence moves that part to the token and what's round it (`outlineFocusAt`), and a press on a name in the colour
// key picks every token in that role or band, until a click anywhere else. A selection in the
// sentence is marked token by token, as the marker marks a pointed-at token
// (`selectionStyle`), there and in a sentence set with no outline, such as a word's written form.
import { outlineFocusAt, touches } from "../components/jargon/narrow.ts";

/**
 * The positions of the tokens a range takes: each token it holds a character of, a token it cuts through whole. A
 * token's furigana don't count, so a selection that runs over the next line's readings takes none of its tokens.
 */
export function selectedPositions(range: Range, tokens: Iterable<HTMLElement>): Set<number> {
  const taken = new Set<number>();
  for (const token of tokens) {
    if (!range.intersectsNode(token)) continue;
    const walker = token.ownerDocument.createTreeWalker(token, NodeFilter.SHOW_TEXT);
    for (let text = walker.nextNode() as Text | null; text; text = walker.nextNode() as Text | null) {
      if (text.parentElement?.closest("rt, rp") || !range.intersectsNode(text)) continue;
      const start = text === range.startContainer ? range.startOffset : 0;
      const end = text === range.endContainer ? range.endOffset : text.length;
      if (end > start) {
        taken.add(Number(token.dataset.pos));
        break;
      }
    }
  }
  return taken;
}

// The box the outline scrolls in: a picture's dialog, which scrolls its caption, or else the page.
function scroller(el: HTMLElement): HTMLElement | undefined {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (/auto|scroll/.test(el.ownerDocument.defaultView?.getComputedStyle(p).overflowY ?? "")) return p;
  }
  return undefined;
}

const samePositions = (a: Set<number> | undefined, b: Set<number> | undefined) =>
  a === b || (a !== undefined && b !== undefined && a.size === b.size && [...a].every((p) => b.has(p)));

function enhance(study: HTMLElement): () => void {
  // The sentence the outline is under, as its heading sets it: in an `h1` on a sentence's page, but not on every page.
  // A sentence set with no outline has the headline alone.
  const headline = study.querySelector<HTMLElement>("[data-headline]");
  const list = study.querySelector<HTMLElement>("[data-outline]");
  const head = study.querySelector<HTMLElement>("[data-outline-head]");
  if (!headline) return () => {};
  const tokens = [...headline.querySelectorAll<HTMLElement>("[data-pos]")];
  // Each item and the stretch its row covers.
  const items = [...(list?.querySelectorAll<HTMLElement>("li") ?? [])].flatMap((li) => {
    const [start, end] = (li.querySelector<HTMLElement>("[data-span]")?.dataset.span ?? "").split(" ").map(Number);
    return start === undefined || end === undefined || Number.isNaN(start) || Number.isNaN(end) ? [] : [{ li, start, end }];
  });

  // The part a long outline starts narrowed to, as the server marked it: what stands while nothing is selected.
  const started = study.dataset.focused ? new Set(study.dataset.focused.split(" ").map(Number)) : undefined;
  // The part that stands now: where the outline started, or round the token the reader last clicked.
  let focus = started;
  let shown: Set<number> | undefined = focus;
  // Focus last moved by a pointer, not the keyboard: a click on a row, which mustn't scroll before it lands.
  let byPointer = false;

  // An item stays while its row covers a selected token, as `SpanOutline` narrows it. A selection that keeps every row,
  // such as select-all, narrows nothing, and the outline stays as it is at rest.
  function show(only: Set<number> | undefined) {
    if (samePositions(only, shown)) return;
    const narrows = only !== undefined && items.some(({ start, end }) => !touches(start, end, only));
    if (narrows) list!.dataset.narrowed = "";
    else if (list) delete list.dataset.narrowed;
    for (const { li, start, end } of items) li.hidden = narrows && !touches(start, end, only!);
    shown = only;
  }

  const doc = study.ownerDocument;
  // A press on the narrowed outline clears the selection before its click lands: the outline holds still until the
  // press ends, so the row pressed doesn't move out from under it. The pointer pressing, while one is.
  let pressing: number | undefined;
  const tappedRow = (target: EventTarget | null) => {
    const row = target instanceof Element ? target.closest<HTMLAnchorElement>("a[data-row]") : null;
    return row && list?.contains(row) ? row : undefined;
  };
  let touchRow: HTMLAnchorElement | undefined;
  // One range, whatever the browser selected: a selection elsewhere on the page, or none, shows every row.
  const onSelection = () => {
    const selection = doc.getSelection();
    const range = selection && selection.rangeCount > 0 && !selection.isCollapsed ? selection.getRangeAt(0) : undefined;
    const only = range && range.intersectsNode(headline) ? selectedPositions(range, tokens) : undefined;
    if (pressing !== undefined && shown && !only?.size) return;
    // While the sentence holds the selection, the tokens it takes are marked, and no other mark is drawn.
    if (only?.size) study.dataset.selected = "";
    else delete study.dataset.selected;
    const marked = only?.size ? only : focus;
    for (const token of tokens) token.toggleAttribute("data-picked", marked?.has(Number(token.dataset.pos)) ?? false);
    show(marked);
  };
  // In Chromium a press that focuses an element starts no selection, and a chunk of the sentence is focusable: while a
  // pointer presses on one, it can't take focus, so a drag selects from the character pressed. A click with no drag
  // focuses it after, as the press did before, so a tap still draws its underline and marks its rows. The focus ring is
  // for the keyboard: a click draws none.
  let unfocusable: { chunk: HTMLElement; pointer: number } | undefined;
  const refocusable = () => {
    unfocusable?.chunk.setAttribute("tabindex", "0");
    unfocusable = undefined;
  };
  const chunkAt = (target: EventTarget | null) => {
    const chunk = target instanceof Element ? target.closest<HTMLElement>("[data-u][tabindex]") : null;
    return chunk && headline.contains(chunk) ? chunk : undefined;
  };
  const showAround = (token: HTMLElement | null) => {
    if (!token || !headline.contains(token)) return;
    const round = outlineFocusAt(items, tokens.length, Number(token.dataset.pos));
    if (!round) return;
    focus = new Set(round);
    onSelection();
  };
  const onDown = (event: Event) => {
    byPointer = true;
    const { isPrimary, pointerId, pointerType } = event as PointerEvent;
    if (pressing === undefined && list?.contains(event.target as Node)) pressing = pointerId;
    if (isPrimary) touchRow = pointerType === "touch" ? tappedRow(event.target) : undefined;
    const chunk = chunkAt(event.target);
    if (chunk && isPrimary) {
      refocusable();
      chunk.removeAttribute("tabindex");
      unfocusable = { chunk, pointer: pointerId };
    }
  };
  // After the click, which comes after the press ends. A window that loses focus mid-press may never see it end.
  const onUp = (event: Event) => {
    if (!(event instanceof PointerEvent) || event.pointerId === unfocusable?.pointer) refocusable();
    if (pressing === undefined || (event instanceof PointerEvent && event.pointerId !== pressing)) return;
    pressing = undefined;
    setTimeout(onSelection);
  };
  const onClick = (event: Event) => {
    const chunk = chunkAt(event.target);
    if (doc.getSelection()?.isCollapsed === false) return;
    if (chunk) chunk.focus({ preventScroll: true, focusVisible: false });
    // A click on a token, with nothing selected, moves the outline's part to it.
    const token = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-pos]") : null;
    showAround(token);
  };
  // The first tap marks the row and its text. A second tap on that row follows its link.
  let tapped: HTMLAnchorElement | undefined;
  const onTap = (event: MouseEvent) => {
    const row = tappedRow(event.target);
    // Some browsers dispatch an ordinary MouseEvent for the click that follows a touch.
    const touch = event.detail > 0 && row === touchRow;
    touchRow = undefined;
    if (!touch || !row || tapped === row) {
      tapped = undefined;
      return;
    }
    event.preventDefault();
    tapped = row;
    row.focus({ preventScroll: true, focusVisible: false });
  };
  // A name in the colour key picks every token of its role or band, as the part the outline shows. A click anywhere
  // else, or on the name again, puts back the part that stood before, unless that click moved the part itself.
  let keyed: { button: HTMLElement; part: Set<number>; before: Set<number> | undefined } | undefined;
  const unkey = () => {
    if (!keyed) return;
    keyed.button.setAttribute("aria-pressed", "false");
    if (focus === keyed.part) focus = keyed.before;
    keyed = undefined;
    onSelection();
  };
  const onPick = (event: Event) => {
    if (event.defaultPrevented) return;
    const button = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-key]") : null;
    if (!button || !study.contains(button) || button === keyed?.button) return unkey();
    const [kind, name] = (button.dataset.key ?? "").split(":");
    const part = new Set(tokens.filter((t) => (kind === "band" ? t.dataset.band : t.dataset.role) === name).map((t) => Number(t.dataset.pos)));
    const before = keyed ? keyed.before : focus;
    unkey();
    if (!part.size) return;
    keyed = { button, part, before };
    button.setAttribute("aria-pressed", "true");
    doc.getSelection()?.removeAllRanges();
    focus = part;
    onSelection();
  };
  const onKey = () => (byPointer = false);
  const onFocusIn = (event: Event) => {
    const target = event.target as Element;
    if (byPointer) return;
    if (list?.contains(target)) clearHead(target);
    else if (!keyed && doc.getSelection()?.isCollapsed !== false) showAround(chunkAt(target)?.querySelector<HTMLElement>("[data-pos]") ?? null);
  };
  doc.addEventListener("selectionchange", onSelection);
  study.addEventListener("pointerdown", onDown);
  doc.addEventListener("pointerup", onUp);
  doc.addEventListener("pointercancel", onUp);
  doc.defaultView?.addEventListener("blur", onUp);
  doc.addEventListener("keydown", onKey);
  study.addEventListener("focusin", onFocusIn);
  headline.addEventListener("click", onClick);
  doc.addEventListener("click", onTap, true);
  doc.addEventListener("click", onPick);
  onSelection();

  // Tab scrolls a row to below the sticky key, whose height the rows' scroll margin reads.
  const view = doc.defaultView;
  const box = scroller(study);
  const setHead = () => {
    study.style.setProperty("--outline-head", `${head?.offsetHeight ?? 0}px`);
    const focused = doc.activeElement;
    if (!byPointer && focused && list?.contains(focused)) clearHead(focused);
  };
  const resized = new ResizeObserver(setHead);
  for (const part of [head, box]) if (part) resized.observe(part);
  view?.addEventListener("resize", setHead);
  setHead();
  // A row Tab reaches already on screen isn't scrolled to, and may sit under the header: it's scrolled out from under.
  function clearHead(row: Element) {
    if (!head) return;
    const under = head.getBoundingClientRect().bottom - row.getBoundingClientRect().top;
    if (under > 0) (box ?? view)?.scrollBy(0, -under);
  }

  return () => {
    doc.removeEventListener("selectionchange", onSelection);
    study.removeEventListener("pointerdown", onDown);
    doc.removeEventListener("pointerup", onUp);
    doc.removeEventListener("pointercancel", onUp);
    doc.defaultView?.removeEventListener("blur", onUp);
    doc.removeEventListener("keydown", onKey);
    study.removeEventListener("focusin", onFocusIn);
    headline.removeEventListener("click", onClick);
    doc.removeEventListener("click", onTap, true);
    doc.removeEventListener("click", onPick);
    keyed?.button.setAttribute("aria-pressed", "false");
    refocusable();
    delete study.dataset.selected;
    for (const token of tokens) token.toggleAttribute("data-picked", started?.has(Number(token.dataset.pos)) ?? false);
    resized.disconnect();
    view?.removeEventListener("resize", setHead);
    show(started);
  };
}

export default class extends Controller<HTMLElement> {
  private cleanup?: () => void;

  connect() {
    this.cleanup = enhance(this.element);
  }

  disconnect() {
    this.cleanup?.();
  }
}
