# Veta's head

`build.py` turns the MakeHuman base mesh and its targets into `web/public/assets/veta/veta.bin`, the only
geometry file the avatar loads. `head.py` holds the recipe: which targets make her face, and what each
blend shape is made of. Change a weight there, run the script, look at `/lab/veta`.

```bash
git clone --depth 1 https://github.com/makehumancommunity/makehuman.git
python3 -m pip install numpy scipy
python3 scripts/assets/veta/build.py makehuman/makehuman/data
```

It takes about a minute, gives the same file for the same input and library versions, and stops when the result
is over 600 kB or when a source file does not say in its own header that it is CC0.
Last built from MakeHuman commit `a8bc2d54ff0ac92e78ff71431b1023eda42bf482`.

## What it does

1. Adds the face targets to the base mesh. Left and right weights differ a little.
2. Makes nine blend shapes: blinkL, blinkR, browUp, browDown, jaw, wide, round, smileL, smileR.
3. Refines head, lashes and teeth once (Catmull-Clark) and builds the collar around her own neck.
4. Bakes open sky and key light for the neutral face, and how coarse the grains are at each point.
5. Draws hair guide lines: swept hair, knot, loose strand.
6. Lays two sets of bits, `full` for a page and `dock` for a panel about 380 px wide. In each set the large cubes
   are placed first on open skin (cheeks, forehead, neck), smaller ones fill the gaps, and eyes, lids and lips get
   fine grains only. `SETS` holds the sizes. The dock set stays under 40,000 bits together with the bits that think.
   Bits of the kinds brow, lash and lowlash are roots: the page grows a strand from each.

## File format

One zlib stream. Inside, little-endian: `VETA`, a `uint32` length, that many bytes of JSON, then the planes that
the JSON lists as `[name, bytes]`, with no gaps. This is version 2; the page refuses any other.

| Plane | Content |
| --- | --- |
| verts, guides | x, then y, then z, 16 bit, difference coded, `lo + value * step`; guides end with one kind byte each |
| quads | four corner columns, 16 bit, difference coded |
| light | open sky, key light, coarseness, 8 bit, difference coded |
| nine shapes | signed 8 bit x, y, z columns times the scale in the header |
| full.tri, dock.tri | triangle of each bit, 16 bit, difference coded; triangle `2q` is corners 0 1 2 of quad `q`, `2q+1` is 0 2 3 |
| full.uv, dock.uv | place in that triangle, two 8 bit columns |
| full.kind, full.size, dock.kind, dock.size | 8 bit each; spacing is `size * sizeStep` |

"Difference coded" means: each value minus the one before, all low bytes first, then all high bytes.
