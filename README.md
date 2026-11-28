# diff-speed

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/famjamaludin3-glitch/diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/famjamaludin3-glitch/diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for make.fun's makefun-diff 1.0.0: `solve.js` answers every case exactly as makefun-diff does, as one JSON string, and `main.ts` (the house baseline's driver, kept as it ships it) reads every case from `/input/cases.json`, answers each with `run`, and writes `/output/answers.json`. The speed comes from running makefun-diff's own Myers search — the same diagonals in the same order, the same deletion-wins tie-break, the same snakes, the same first path to reach both ends — over flat integer arrays: every distinct line is interned once to a small integer, the search keeps one `Int32Array` per `d` holding each diagonal's furthest point, and the script is recovered by walking those arrays backwards. No object is built per step, no line is compared as a string inside the search, and nothing is cached between cases. Practice set: 4/4 cases identical to the reference, about 1.8x the baseline's wall time.

## Run it

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=781caceh&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
