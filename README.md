# Kociemba Two-Phase Solver v2

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Djebrix/rubiks-solver-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Djebrix/rubiks-solver-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

A Rubik's Cube solver for the [make.fun bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206): one program (`main.ts`, Node 22, stdlib only) that solves a set of 10 scrambled 3x3x3 cubes in a single run, writing `solution.txt` for each instance.

## Method

Kociemba's two-phase algorithm, implemented from scratch:

- **Phase 1** — IDA* search over the (twist, flip, slice) coordinates with BFS pruning tables, reaching the G1 subgroup (only U/D quarter turns and R/L/F/B half turns allowed).
- **Phase 2** — IDA* inside G1 over the (corner permutation, U/D-edge permutation, slice permutation) coordinates, again with BFS pruning tables.
- **Budgeting** — every search is bounded by a node count shared across the whole run, never by the wall clock, so two executions on the same set write byte-identical output. Every cube gets a valid solution first; leftover budget is spent shortening solutions one move at a time, round-robin across cubes.

## Run

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Practice set (this competition's kit): score **~633,000** vs the house baseline's **~585,000**, in ~15 s of the 60 s wall budget.

## License

MIT — see [LICENSE](LICENSE).
