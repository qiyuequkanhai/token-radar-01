# token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/qiyuequkanhai/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/qiyuequkanhai/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Launch Radar ranks 198 pre-token protocols by risk-adjusted implied value — every watchlist protocol plus early finds below the $50M floor — with the comp multiple calibrated from the snapshot's own traded protocols, and a concrete farm plan (capital, weekly minutes, exit rule) on every row.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
# writes out/board.json, out/data.js, out/dashboard/, out/screenshots/, out/dossier.json
# then open out/dashboard/index.html in a browser
```

Node 22.18 or later, standard library only. The model lives in `lib/model.ts`
(category comp multiples from traded peers, tanh-damped growth, maturity,
chain breadth, category accrual, size compression); the page is
`dashboard/index.html` + `app.css` + `app.js`, sortable and filterable with a
detail view per protocol.

---

<sub>Entered on [make.fun](https://make.fun/?ref=qvhhz6jz&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
