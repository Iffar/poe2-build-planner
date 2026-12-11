# PoE2 Build Planner

A Path of Exile 2 (1.0) build planner: passive tree, ascendancies, weapon-swap
passives, shareable build links, Path of Building import and in-game `.build`
export.

**Live:** https://iffar.github.io/poe2-build-planner/

Based on [natwarth/poe2-skilltree](https://github.com/natwarth/poe2-skilltree)
(MIT, see `LICENSE`). Tree data and art come from GGG's official
[poe2-skilltree-export](https://github.com/grindinggear/poe2-skilltree-export).
Skill gems, gem icons, supports and uniques come from
[Path of Building (PoE2)](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2)'s
generated data (MIT code; game data and art (c) Grinding Gear Games).
Which gem cutting table each gem is cut at comes from
[RePoE's PoE2 export](https://github.com/repoe-fork/poe2).

## Develop

```sh
npm install
npm run dev      # fetches tree data, then starts Vite on :5173
npm run build    # production build into dist/
```

`scripts/prepare-data.sh` pulls the tree export at `CUR_TAG` (default `1.0.0`)
and `PREV_TAG` (default `0.5.5`, used for the "what changed" overlay) into
`public/`.
It then runs `scripts/prepare-gems.mjs`, which reads PoB's data at the pinned
commit `POB_REF` and writes `gems.json`, `uniques.json` and a gem icon sheet.
Gem cutting tables come from RePoE's `skill_gems.json` at the pinned commit
`REPOE_REF`.
It needs Node 22.15 or newer (for zstd).

New patches are picked up automatically: `.github/workflows/upstream-data.yml`
runs `scripts/check-upstream.mjs` every 15 minutes. When GGG tags a new export,
or PoB's gem/unique files change, it builds the site with the new data, runs
`scripts/validate-data.mjs`, and opens a pull request from `auto/upstream-data`
that bumps `CUR_TAG` / `POB_REF`. If the build and the data check pass, the PR is
merged and deployed straight away. If not, it stays open with a comment that
lists what failed and where in the code to look. Run
`node scripts/check-upstream.mjs` to check upstream by hand, and
`node scripts/validate-data.mjs` to check the data in `public/`.

## Share links

The current build is kept in the URL hash (`#b=…`), so the address bar is
always a shareable link; the link button in the top bar copies it. Format is
documented in `src/lib/shareLink.ts`.

Not affiliated with or endorsed by Grinding Gear Games.
