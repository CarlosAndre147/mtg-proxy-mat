# Proxy Table product
<!-- impeccable:product-schema 1 -->
## Platform
web
## Users
Three friends preparing Magic proxy decks together, with personal saved decks and shared links.
## Purpose
Import decks, preserve exact printings and customizations, review and combine decks into an efficient, correctly sized printable PDF.
## Confirmed workflows and constraints
- Single workspace, not a wizard. Existing plain HTML/CSS/JavaScript app and jsPDF, local validation before publishing on Vercel.
- Multi-deck selection and ordering; retain quantities, commanders, exact prints and distinct basic-land art.
- Per-deck lands (all/no basics/no lands), tokens, sideboard and maybeboard; per-card print exclusion without deleting a deck entry.
- Collections searchable by code/name; currently used sets prioritized; confirmed precon references distinguished from candidates.
- Sideboard in a public list is not necessarily original precon content; only show optional controls when relevant.
- Print A4/A3 at actual card size, cutlines, DFC modes; packs share spare positions across decks.
- Per-deck and combined compositions and paper/cost comparisons. User-entered BRL sheet prices persist in this browser.
- Local browser storage, saved decks and recent sessions; portable links and JSON backups preserve settings and card customizations.
- English cards by default; UI localized in Portuguese and English. Exclude filtered lands before image work; load omitted sections on demand.
- Keep native scans as exact-print URLs, including low-resolution scans. Enhance on demand for enlarged previews and at PDF generation; never lower PDF resolution to save browser memory.
- Share artwork visually only when it preserves edition choice. An illustration ID is not a printing identity and cannot select another scan or silently replace a set/collector number.
- The printing picker groups artwork, then frame/style, then exact editions/reprints. Every choice remains visual; single-frame artworks open their exact edition thumbnails directly. Back returns to the previous level. Keep the current printing as its group's preview; otherwise prefer a high-resolution scan. Search includes every edition inside the groups. Unknown artwork/frame remains separate; DFC grouping checks both faces.
- Mount printing choices in batches of 30. Fetch near-viewport thumbnails with at most four requests, cancel detached requests and release offscreen image sources. Search still covers the entire catalog; PDF scans remain exact and full size. Request nonfoil printings first, with foil/etched-only fallback when no usable normal exists. Preserve explicitly selected or source editions, including foil-only versions.
- Coalesce browser saves, list library/history metadata before reading selected records, and preserve existing sessions during storage upgrades. Portable JSON contains user choices rather than image data or version catalogs.
- Reuse API metadata only for identical exact printing IDs and equal public content. Preserve different scans, resolution flags, editions and localization verification. Release unused catalogs through weak references.
## Operating principles
Preserve work. Clearly separate deck content from PDF layout. Show the consequence of controls. Keep essential actions discoverable and reachable. Distinguish source composition, loaded data and printed copies.
## Existing brand
Proxy Table; dark neutral workspace, restrained warm gold interaction accent. The requested redesign concerns hierarchy, legibility and usability; a new brand is not requested.
