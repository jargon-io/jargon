// A sentence's picture: the photo its caption describes, served from where its source keeps it, or
// from the media bucket once it holds a copy. With no script the picture is a link to the full image. The picture controller
// opens it large in its `<dialog>` instead, with its caption under it: whatever the page passes, the sentence with its
// readings, colours, translation and outline on the sentence page. The dialog is its own element, found by its ID, so a
// page sets the link where the picture shows and the dialog where its caption can't mix with the page's own sentence.
// The footer credits the picture; the picture carries no credit.
import type { SentencePicture } from "@/api.ts";
import { Dialog, DialogClose } from "@/components/ui/dialog.tsx";
import { cn } from "@/lib/utils.ts";
import type { ReactNode } from "react";

/** A picture at its own width and height, scaled to its box, with the sentence that describes it as its text. */
export function Picture({ picture, alt, lang, className }: { picture: SentencePicture; alt: string; lang?: string; className?: string }) {
  return (
    <img
      src={picture.url}
      alt={alt}
      lang={lang}
      width={picture.width}
      height={picture.height}
      decoding="async"
      className={cn("h-auto w-full rounded-md bg-muted", className)}
    />
  );
}

/** The ID of a picture's dialog on its page. */
export const pictureDialogId = (picture: SentencePicture) => `picture-${picture.mediaId}`;

/** A picture that opens large: a link to its file, which the controller opens the picture's dialog in place of following. */
export function PictureLink({ picture, alt, lang }: { picture: SentencePicture; alt: string; lang?: string }) {
  return (
    <a
      href={picture.url}
      data-controller="picture"
      data-action="click->picture#open"
      data-dialog={pictureDialogId(picture)}
      className="block rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <Picture picture={picture} alt={alt} lang={lang} />
    </a>
  );
}

/**
 * A picture's dialog, closed as the server sends it: the picture large and `caption` under it, with nothing else but
 * the button that closes it, an icon named "Close". Escape and a click outside close it too.
 */
export function PictureDialog({ picture, alt, lang, caption }: { picture: SentencePicture; alt: string; lang?: string; caption?: ReactNode }) {
  return (
    // The dialog's own content box is a column only while it's open: a closed `<dialog>` stays hidden.
    <Dialog id={pictureDialogId(picture)} data-controller="picture" data-action="click->picture#closeOnBackdrop" aria-label={alt} className="flex-col gap-6 pt-12 open:flex sm:max-w-4xl">
      <DialogClose />
      <Picture picture={picture} alt={alt} lang={lang} className="max-h-[70vh] w-auto self-center object-contain" />
      {caption}
    </Dialog>
  );
}
