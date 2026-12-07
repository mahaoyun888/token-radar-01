# token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/mahaoyun888/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/mahaoyun888/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A deterministic token launch radar over a sealed DefiLlama snapshot (frozen 2026-11-14, 758 protocols). It ranks all 40 watchlist protocols plus 137 pre-token early candidates — 177 board rows — valuing each with a comparable-based model (the median mcap/TVL of its own category's tokenized protocols, falling back to the global median), an IQR implied-value range, a written rationale per row, and a six-step farm plan per protocol. The board renders as a static dashboard (board, detail and filtered views in `screenshots/`). Node 22, standard library only, no network: two runs over the same snapshot produce byte-identical output.

## Run it

```sh
node main.ts --input /input/snapshot.json --output /output
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
