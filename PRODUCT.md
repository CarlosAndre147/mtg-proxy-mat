# Proxy Mat product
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
- Print A4/A3 at actual card size, cutlines, DFC modes; packs share spare positions across decks. Double-faced cards default to printing both faces beside each other on the same row and sheet. One visible checkbox switches to front-only; duplex is absent from the interface and legacy duplex settings restore as both faces. The checkbox only appears when a double-faced card is going to print, and the sheet count on each paper follows it. Packing, sheet totals, cost comparisons and PDF generation share the same positions. Saved explicit front-only preferences are respected.
- Per-deck and combined compositions and paper/cost comparisons. User-entered BRL sheet prices persist in this browser.
- Local browser storage, saved decks and recent sessions; portable links and JSON backups preserve settings and card customizations.
- English cards by default; UI localized in Portuguese and English. Exclude filtered lands before image work; load omitted sections on demand.
- Keep native scans as exact-print URLs, including low-resolution scans. Enhance on demand for enlarged previews and at PDF generation: 2x, at most 1344 px wide (approved on 2026-12-25; it was 3x). A scan that needs no cropping, rotation or enhancement goes into the PDF byte for byte; never lower PDF resolution to save browser memory.
- Share artwork visually only when it preserves edition choice. An illustration ID is not a printing identity and cannot select another scan or silently replace a set/collector number.
- The one exception is the scan comparison, for decks imported from a link or a list: a printing gives way to another only with the same artwork, frame, language and printed text (compared on the image itself, and never across a dated change of rules wording) and a scan at least 1.3 times sharper. The card remembers the original edition and can go back to it. Precons, basic lands, backups, shared links, library decks and editions picked by hand are never changed. A blurry scan with nothing better gets the low-resolution treatment.
- The PDF is generated from a copy of the session taken at the click. The page stays usable, and the job can be cancelled.
- The printing picker groups artwork, then frame/style, then exact editions/reprints. It lives inside the open card, which names the card, and shows Artwork / Style / Edition with the current stage highlighted. A card with a single artwork starts at its styles. Same-art styles have readable labels (including watermarks), and group actions explicitly say View styles or View editions. Every choice remains visual; single-frame artworks open their exact edition thumbnails directly. Back returns to the previous level. Keep the current printing as its group's preview; otherwise prefer a high-resolution scan. Search includes every edition inside the groups. Unknown artwork/frame remains separate; DFC grouping checks both faces.
- Mount printing choices in batches of 30. Fetch near-viewport thumbnails with at most four requests, cancel detached requests and release offscreen image sources. Search still covers the entire catalog; PDF scans remain exact and full size. Request nonfoil printings first, with foil/etched-only fallback when no usable normal exists. Preserve explicitly selected or source editions, including foil-only versions.
- Coalesce browser saves, list library/history metadata before reading selected records, and preserve existing sessions during storage upgrades.
- Autosave writes each card's version catalog once, in its own store, and the session state keeps only a reference plus the chosen printing. An edit rewrites the light state only; unreferenced catalogs are removed in the same transaction. A missing catalog falls back to the chosen printing.
- Several decks import in one go: precons picked across searches, or deck links pasted one per line. They import one after another, each saved as it finishes; a failure keeps going and leaves the failed precons selected or links in the box. Cards and version catalogs fetched in the session are reused across decks.
- Browser storage stays readable by older deploys: no database version change, and each saved card keeps its chosen printing inline beside the reference to its separately stored catalog.
- Card data comes from the site's own server, which keeps a daily copy of Scryfall's bulk files; importing several decks in a row must never wait on a rate limit. Scryfall itself is asked only for what the copy lacks, within its published limits (two requests per second to collection, named and search), and a refusal pauses every request for 30 s.
- English cards whose source names the exact edition (precon set and number, Moxfield or backup printing id) import from batched collection requests with no catalog search, as do English basic lands. Their full version catalogs load later, in batches with progress: when the version picker opens, when a set switch or precon reference needs them, or when the set list in Versions & precon is opened. Backups and shared links fetch the saved printings of every deck in one batched pass.
- Importing a backup or shared link shows progress inside the dialog. Decks that load are added; the ones that fail stay in the dialog to retry, with a plain explanation when Scryfall turned requests away.
- The grid shows only the image, the quantity above one and marks that change how a card prints. Everything else about a card is in the dialog a click opens; left and right walk the cards. Removing a card offers Undo instead of asking first.
- Quantity and PDF-inclusion edits update their tile and counters in place; the grid is rebuilt only when cards appear, disappear or change filter. Portable JSON contains user choices rather than image data or version catalogs.
- Reuse API metadata only for identical exact printing IDs and equal public content. Preserve different scans, resolution flags, editions and localization verification. Release unused catalogs through weak references.
## Operating principles
Preserve work. Clearly separate deck content from PDF layout. Show the consequence of controls. Keep essential actions discoverable and reachable. Distinguish source composition, loaded data and printed copies.
## Existing brand
Proxy Mat; dark neutral workspace, restrained warm gold interaction accent. The requested redesign concerns hierarchy, legibility and usability; a new brand is not requested.
