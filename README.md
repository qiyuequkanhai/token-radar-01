# Token Launch Radar

[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/qiyuequkanhai/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/qiyuequkanhai/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar for the make.fun **token-radar-01** bounty: it reads a sealed DefiLlama
snapshot of 758 protocols, finds the ones that still record no token, ranks them by a
probability-weighted implied launch value, and writes a static dashboard where every protocol has a
detail view and a concrete farm plan — capital band, weekly time, horizon and exit discipline
included.

## How it decides

Nothing is a hand-kept list of names. Candidates are derived from the snapshot record itself:

- **Core lane** — protocols recording no token, excluding wrapped/bridged products, canonical
  bridges, exchange reserve wallets and versioned redeployments.
- **Adjacent lane** — liquid staking / restaking wrappers, kept at a discount and labelled: the
  staked asset trades, the protocol's own token may not exist yet.
- **Set aside** — protocols whose token already trades, counted but never ranked.
- The 40-protocol watchlist is covered in full, and early protocols below its $50M floor are ranked
  alongside it.

Implied value is computed, not asserted:

```
implied = TVL × peer mcap/TVL multiple × 1.5 FDV uplift × launch propensity
        × momentum × maturity × chain reach
```

The peer multiple is the median market-cap-to-TVL ratio of token-live protocols in the same
category, measured from the snapshot and shrunk toward the global median. Momentum is 7-day TVL
change relative to the candidate median, winsorised. Maturity is a hump over time tracked with no
token. A separate 0–100 early score surfaces small fast growers that size alone would bury.

## Run it

Requires Node.js 22.18 or later. No dependencies, no network.

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
# then open out/dashboard/index.html in a browser
```

In the grader, `node main.ts` reads `/input/snapshot.json` and writes `/output/board.json`,
`/output/data.js`, `/output/dashboard/`, `/output/screenshots/` and `/output/dossier.json`.

## Layout

- `main.ts` — entry program: snapshot in, board + dashboard + dossier out
- `lib/model.ts` — classification, peer-multiple calibration, scoring, board validation
- `lib/farm.ts` — category-shaped farm playbooks with cost, time and exit rules
- `dashboard/` — static page (search, category/chain/tier filters, five sorts, detail view)
- `screenshots/` — board, detail and filtered views of the dashboard
- `vendor/makefun-board.ts` — the kit's dossier library, byte for byte

Implied values are model output, not a promise that any token will launch. Farm only capital you
can leave parked, and verify contract addresses from official channels.

MIT licensed — see `LICENSE`.
