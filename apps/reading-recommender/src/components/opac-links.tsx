import { ndlDigitalLabel } from "@/utils/book-labels";

import type { SourceBook } from "@/types/api";
import type { JSX } from "react";

export function OpacLinks(input: {
  readonly book: Pick<SourceBook, "sophiaOpacUrl" | "utokyoOpacUrl" | "ndlDigitalAccess" | "ndlDigitalUrl">;
  readonly stopPropagation?: boolean;
}): JSX.Element | null {
  const { ndlDigitalAccess: access, ndlDigitalUrl: url } = input.book;
  const ndlLink =
    url && (access === "internet" || access === "soshin" || access === "kannai")
      ? { label: `デジコレ（${ndlDigitalLabel(input.book)}）`, url, className: "button-link--ndl" }
      : null;
  const links = [
    { label: "東大OPAC", url: input.book.utokyoOpacUrl.trim(), className: "button-link--utokyo" },
    { label: "上智OPAC", url: input.book.sophiaOpacUrl.trim(), className: "button-link--sophia" },
    ndlLink
  ].filter((link): link is NonNullable<typeof link> => link !== null && link.url.length > 0);

  if (links.length === 0) {
    return null;
  }

  return (
    <div className="opac-links" aria-label="OPACリンク">
      {links.map((link) => (
        <a
          key={link.label}
          className={`button-link ${link.className}`}
          href={link.url}
          target="_blank"
          rel="noreferrer"
          onClick={input.stopPropagation ? (event) => event.stopPropagation() : undefined}
        >
          {link.label}
        </a>
      ))}
    </div>
  );
}
