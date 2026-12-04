# JPC → MusicBrainz Importer

A standalone userscript that adds **Import into MusicBrainz** and **Search in MB** forms to music product pages on [jpc.de](https://www.jpc.de/).

**Status: early test version (v0.1.3).** The parser uses JPC's rendered page text/tracklisting; layouts may differ by product category. Check every field in MusicBrainz before submitting a release.

## Install

1. Install Tampermonkey or Violentmonkey.
2. **[Install the userscript](https://raw.githubusercontent.com/chrober/jpc-musicbrainz-importer/main/jpc-musicbrainz-importer.user.js)**. The userscript manager should offer to install it.
3. Open a JPC music product page, such as [Strange Kind Of Women – Made In Germany I: Live (CD)](https://www.jpc.de/jpcng/poprock/detail/-/art/strange-kind-of-women-made-in-germany-i-live/hnum/12922508).
4. Use **Import into MusicBrainz** under the product heading (or in a small floating panel when no visible heading is available). The release editor opens prefilled; **review before submitting**.

The userscript has `@downloadURL` and `@updateURL` pointing to the `main` branch of this repository.

## Parsed fields

- Artist, title, barcode, date, format and track names from JPC JSON-LD (`Product.subjectOf` / `MusicAlbum`), with page-text fallback
- Date, label and barcode from the product details
- Media format and track list from the rendered `Disk X von Y (format)` sections
- Source relationship: *purchase for mail-order* at JPC

The importer intentionally does **not** invent catalog numbers, country, recording durations, or release types when JPC does not provide them.

## Limitations

- Some JPC layouts do not include an expanded tracklist until you click **Tracklisting**. Expand and retry.
- DOM layout variations, classical music, bundles and multi-format editions need manual testing.
- An early prototype: includes an excerpt of real JSON-LD for JPC item 12922508 and synthetic tests; full browser DOM fixtures remain to be added.
- The script depends on the MusicBrainz `mbimport.js` helper from `murdos/musicbrainz-userscripts`, pinned to a specific upstream commit.

## Development

Requires Node.js 22+; no npm dependencies.

```sh
npm run check
```

Tests use Node's built-in `node:test` runner.

## Source attribution

The userscript relies on the MusicBrainz import helper from [murdos/musicbrainz-userscripts](https://github.com/murdos/musicbrainz-userscripts). JPC names and data belong to their respective owners.
