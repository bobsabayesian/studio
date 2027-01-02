# Studio

Line drawings for a pen plotter, made by stacking generators and modifiers. Live at studio.bobsabayesian.io.

A project is a page, a set of pens and a stack of layers. A **generator** draws lines, a **modifier** changes the layer below it (or everything below it), a **drawing** holds shapes made by hand, an imported SVG is **artwork**, and a **folder** keeps modifiers to what is inside it. Nothing is baked in: every setting stays editable, and hiding a modifier gives back exactly what was under it.

## Tools

| Generators | |
|---|---|
| Curves | Spirograph, Orbital Weave, Flow Field, Light Ray Trace, Contour Bloom, Ribbon Fold, Gravity Well, Organic Fronds, Fractal Atlas |
| Patterns | Moiré Curtain, Truchet Tiles, Circle Packing, Pattern Maker, Cellular Mosaic, Pebble Garden, Pixel Drift, Cellular Automata, Ribbon Grid |
| Tiles | Tile Pattern, Aperiodic Tiles (Penrose, Ammann-Beenker, Spectre), Rosette Tiles |
| Layouts | Text Sequence, Data, Technical Layout, Signal Flow, Control Panel, Double Take |

| Modifiers | |
|---|---|
| Repeat | Linear, Radial, Spiral, Mirror, Kaleidoscope, Duplicator, Follow Path, Pack into Shape, Seamless Tile |
| Lines | Line Modifier, Fill, Recolor, Line Filter, Distress, Image Overlay |
| Combine | Blend, Stitch, Soft Merge |
| Warp | Warp, Lens, Polar Wrap, Vortex, Ripples |
| Cut | Shatter, Knife, Split, Decoder Wheel |

**Drawing by hand.** The toolbar beside the page has Select, Points, Pen, Pencil, Line, Arc, Rectangle, Oval, Polygon, Star, Text, Dimension, Cut and Trim. What they draw goes into the chosen Drawing layer, or a new one, and stays editable: curves keep their handles, and a rounded corner keeps its radius when it moves. A Drawing layer can be changed by modifiers and used as a guide like any other. Points snap to shapes, the page and an optional grid; hold Alt to place freely. Press `?` for every shortcut.

**Dimension** shows the true length on paper, and follows the points it was snapped to. **Cut** opens a line where you click; **Trim** takes away the stretch up to the lines that cross it. *Join ends* and *Smooth* are in the panel.

**Turn into drawing** makes an editable copy of what any layer draws, and hides the original. A drawing holds up to 3,000 shapes and 15,000 points. Knife can do the same with its cut: *Edit the cut as a drawing*.

**Tiles by hand.** In Tile Pattern, drag between the marks on the tile to design it. In Truchet Tiles, *Turn tiles* lets you click a tile to turn it, and it stays that way whatever the seed.

**Using another layer.** Some tools take a layer lower in the stack as a guide: a path to follow, a shape to pack, cut round or flow round. Hide the guide to use it without plotting it. A modifier that uses a guide leaves the guide itself unchanged.

**Points.** Tools such as Knife and Warp have handles on the drawing. *Add points* turns clicks into points, and Delete removes the one last touched. With Fill set to *Areas between any lines*, points choose which areas are filled.

**Tables.** Data takes rows pasted from a spreadsheet, or a CSV, TSV or text file. Commas, semicolons and tabs all work, and so do decimal commas.

**Lettering.** Words are drawn with single strokes, in the Hershey fonts.

**Photos.** Image Overlay takes a JPEG, PNG or WebP. Only its grey tones are kept, at most 640 px on the longer side. Or choose *Draw over it* when importing: the photo then lies under the drawing in colour, at most 1,800 px on the longer side. It is saved with your work, in the browser and in a workspace, and is never in an exported SVG or PNG, nor in the project inside the SVG.

## Run it

```bash
npm install
npm run dev       # projects are kept in ./.dev-store
npm test
npm run build
```

`SHEET=/tmp/sheet.svg npx vitest run --config scripts/sheet.config.ts sheet` draws every tool on one contact sheet. Add `NEW=1` for the milestone 2 generators in many settings.

## Files

- **SVG:** true size in mm, one Inkscape layer for each pen, labelled like `Pen 1: Black (0.3 mm)`, which plotter-utils reads. The project is inside the file, so importing it can open it again. Lines are *not* put in an efficient order; do that afterwards. The counts under the drawing describe the file as exported.
- **One tile:** with a Seamless Tile layer, the export menu also gives a single tile at its own size.
- **PNG:** 300 dpi, or less for very large pages.
- **Import:** paths, basic shapes, `use`, nested transforms and holes. Text and pictures are left out, and the app says so.

## How it is put together

| Folder | |
|---|---|
| `src/tools` | One object per tool: its settings and a pure, seeded `run`. The settings build the panel, the defaults and the checks. |
| `src/doc` | The project format, the layer tree and undo |
| `src/engine` | Draws the stack in a web worker, remembering each layer's result; the newest change wins |
| `src/draw` | Shapes drawn by hand: turning them into lines, editing, snapping and hit tests |
| `src/geo` | Geometry. Files copied from the other plotter apps name their source at the top. |
| `src/import`, `src/export` | SVG in and out |
| `src/project`, `worker` | Saving: the browser's draft, workspaces and the Cloudflare Worker |
| `src/ui` | The editor. `drawing.ts` holds what the drawing tools do, and `keys.ts` every shortcut. |

To add a tool, write it in `src/tools/generators` or `modifiers` (with a `thumb` if its usual settings make a poor catalogue picture), add it to `src/tools/registry.ts`, and add a test. `test/tools.test.ts` stores a fingerprint of what each tool draws. If one changes, saved projects would change too, so raise the tool's `version` and keep the old behaviour for older layers.

## Saving

Work is always kept in the browser. Saving to a workspace also stores it in R2 (`project-files`, under `studio/projects/`), and from then on it saves by itself. A workspace is a code rather than an account: anyone who has the code can open and change what is in it. If the same project was saved from somewhere else in the meantime, Studio does not overwrite it, and offers both versions.

## Deploying

`npm run build && npx wrangler deploy` publishes to studio.bobsabayesian.io. The pen library also needs Cloudflare Access on `/api/pens` and `/api/pens/*`, and this site in pen-store's `ALLOWED_ORIGINS`. Without them the built-in pens still work.
