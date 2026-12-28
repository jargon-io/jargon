import type { SentencePicture, SentenceSpeech } from "@jargon/db";
import { Dialog, DialogClose } from "../ui/dialog.tsx";
import { Link } from "../ui/link.tsx";
import { cn } from "../../lib/utils.ts";

type Media = SentencePicture | SentenceSpeech;

function MediaCredit({ media, label }: { media: Media; label: string }) {
  return (
    <p className="mt-1 text-xs wrap-break-word text-muted-foreground">
      <Link href={media.page}>{media.title ?? label}</Link>
      {media.author && (media.title || media.author !== label) && <> · {media.authorUrl ? <Link href={media.authorUrl}>{media.author}</Link> : media.author}</>}
      {" · "}<Link href={media.licenseUrl}>{media.license}</Link>
      {media.changed && <> · {media.changed}</>}
    </p>
  );
}

function Picture({ picture, alt, lang, className }: {
  picture: SentencePicture; alt: string; lang: string; className?: string;
}) {
  return (
    <img src={picture.url} alt={alt} lang={lang} width={picture.width} height={picture.height}
      decoding="async" loading="lazy" className={cn("h-auto w-full rounded-md bg-muted", className)} />
  );
}

export function SentenceImage({ picture, text, language, translation }: {
  picture: SentencePicture; text: string; language: string; translation?: { text: string; language: string };
}) {
  return (
    <div data-controller="picture">
      <figure>
        <a href={picture.url} aria-label={`View picture for “${text}”`} data-picture-target="link"
          data-action="click->picture#open" className="block rounded-md">
          <Picture picture={picture} alt={text} lang={language} />
        </a>
        <figcaption><MediaCredit media={picture} label={picture.author ?? "Picture"} /></figcaption>
      </figure>
      <Dialog data-picture-target="dialog" data-action="click->picture#closeOnBackdrop" aria-label="Sentence picture"
        className="flex-col gap-4 pt-12 open:flex sm:max-w-4xl">
        <DialogClose />
        <Picture picture={picture} alt={text} lang={language} className="max-h-[70vh] w-auto self-center object-contain" />
        <p lang={language} className="text-xl">{text}</p>
        {translation && <p lang={translation.language}>{translation.text}</p>}
      </Dialog>
    </div>
  );
}

export function Recording({ speech, className }: { speech: SentenceSpeech; className?: string }) {
  const speaker = speech.voice ?? speech.author;
  return (
    <div className={className}>
      <audio controls preload="none" className="h-9 w-full max-w-64"
        aria-label={speaker ? `Sentence spoken by ${speaker}` : "Sentence recording"}
        data-controller="audio" data-action="play->audio#pauseOtherPlayers">
        <source src={speech.url} type={speech.mime} />
      </audio>
      <Link href={speech.url} aria-label={speaker ? `Open recording by ${speaker}` : undefined} className="text-xs">Open recording</Link>
      <MediaCredit media={speech} label={speaker ?? "Recording"} />
      {speech.machine && <p className="text-xs text-muted-foreground">Machine voice by {speech.machine}</p>}
    </div>
  );
}
