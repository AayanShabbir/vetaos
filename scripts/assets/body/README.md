# Body for the hologram

`build_body.py` makes `web/public/assets/body/` from the MakeHuman base mesh. The result is the same on every run.

```bash
git clone --depth 1 https://github.com/makehumancommunity/makehuman.git
python3 scripts/assets/body/build_body.py makehuman/makehuman/data   # needs numpy and scipy
```

1. `makehuman.py` reads the base mesh, the morph targets and the rig weights. It stops when a file does not say CC0.
2. `cage.py` shapes an athletic adult, swaps the head for a plain one, and swaps the rings on chest and navel for plain quads.
3. `pose.py` brings the arms down, sets the feet closer, and subdivides the quads twice.
4. `muscles.py` is the map: fibre lines for 56 muscle heads in 24 regions.
5. `sculpt.py` turns the map into region weights, relief, fibre coordinates and soft shade.
6. `build_body.py` packs three levels, checks them, and writes `body.json` beside them.

No program code of MakeHuman is used or copied; it has another licence (AGPL). Only its CC0 data is read.

## File format

Only the left half is stored; the page mirrors it. `body-low.bin`, `body-mid.bin` and `body-high.bin` build on each
other: each holds the vertices the level before it lacks, then its own triangles (`uint16`). `body-low.bin` also holds
even dots on the skin, which draw unknown muscles and find the muscle under a click.

One vertex is 24 bytes, little endian: position `int16 x3` and fibre coordinate `int16`, normal `int16 x2` (octahedral),
kind, light, depth, cavity `uint8`, four region numbers `uint8`, four weights `uint8` that add up to 255.
Region 24 is `none`: head, hands and feet. `kind` says which corner of its quad a vertex is, so the shader can draw quad
lines without triangle edges.
