# sleepy-owl-barista

[![make.fun · u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db](https://make.fun/badge/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db.svg)](https://make.fun/bounty/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db)
[![rank](https://make.fun/badge/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db/acfauji/sleepy-owl-barista/rank.svg)](https://make.fun/bounty/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db)
[![reward](https://make.fun/badge/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db/acfauji/sleepy-owl-barista/reward.svg)](https://make.fun/bounty/u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-brewed-to-perfection-a-sleepy-owl-ce6116db)

One picture, drawn entirely by arithmetic: a tiny, sleepy owl barista - one eye
half-shut, feathers a little ruffled, apron on - tilting a milk jug over a
ceramic mug and landing a hilariously crooked heart in the foam.

`main.ts` is a hand-written software rasteriser (ellipses, polygons, capsules)
that paints the scene on a 2x supersampled canvas, averages it down to
1024x1024 and encodes a PNG with nothing but Node's `zlib`. No image library,
no fonts, no external assets.

## Run it

```sh
node main.ts   # writes /output/entry.png (Node 22.18 or later)
```
