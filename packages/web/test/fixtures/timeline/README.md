# Made-up Timeline files

Written by hand on 2026-12-27 to the field names in the sources that `docs/specs/timeline-import.md` lists. All travel is made up.

- `android.json`: an Android export. It follows `leg` in `test/page.ts`, from 2019-07-04. Its places far to the south-east (near 37.6, -109.6) must never appear. It has one unreadable entry.
- `iphone.json`: added 2026-12-28. The same travel as `android.json`, written as an iPhone export: a bare array, visits and trips first and paths last, path entries in UTC with minutes from their start, places as `geo:` text, numbers as strings, and the same one unreadable entry. It has no raw signals or profile. Change both files together.
