# Studio

Line drawings for a pen plotter, made by stacking generators and modifiers. For studio.bobsabayesian.io; not deployed yet.

A project is a page, a set of pens and a stack of layers. A **generator** draws lines, a **modifier** changes the layer below it (or everything below it), an imported SVG is **artwork**, and a **folder** keeps modifiers to what is inside it. Nothing is baked in: every setting stays editable, and hiding a modifier gives back exactly what was under it.

## Tools

| Generators | Modifiers |
|---|---|
| Spirograph, Orbital Weave, Moiré Curtain, Flow Field, Truchet Tiles, Circle Packing | Linear, Radial, Mirror, Line Modifier, Fill, Lens, Polar Wrap, Shatter |

## Run it

```bash
npm install
npm run dev       # projects are kept in ./.dev-store
npm test
npm run build
```

`SHEET=/tmp/sheet.svg npx vitest run --config scripts/sheet.config.ts sheet` draws every tool on one contact sheet.

## Files

- **SVG:** true size in mm, one Inkscape layer for each pen, labelled like `Pen 1: Black (0.3 mm)`, which plotter-utils reads. The project is inside the file, so importing it can open it again. Lines are *not* put in an efficient order; do that afterwards. The counts under the drawing describe the file as exported.
- **PNG:** 300 dpi, or less for very large pages.
- **Import:** paths, basic shapes, `use`, nested transforms and holes. Text and pictures are left out, and the app says so.

## How it is put together

| Folder | |
|---|---|
| `src/tools` | One object per tool: its settings and a pure, seeded `run`. The settings build the panel, the defaults and the checks. |
| `src/doc` | The project format, the layer tree and undo |
| `src/engine` | Draws the stack in a web worker, remembering each layer's result; the newest change wins |
| `src/geo` | Geometry. Files copied from the other plotter apps name their source at the top. |
| `src/import`, `src/export` | SVG in and out |
| `src/project`, `worker` | Saving: the browser's draft, workspaces and the Cloudflare Worker |
| `src/ui` | The editor |

To add a tool, write it in `src/tools/generators` or `modifiers`, add it to `src/tools/registry.ts`, and add a test. `test/tools.test.ts` stores a fingerprint of what each tool draws. If one changes, saved projects would change too, so raise the tool's `version` and keep the old behaviour for older layers.

## Saving

Work is always kept in the browser. Saving to a workspace also stores it in R2 (`project-files`, under `studio/projects/`), and from then on it saves by itself. A workspace is a code rather than an account: anyone who has the code can open and change what is in it. If the same project was saved from somewhere else in the meantime, Studio does not overwrite it, and offers both versions.

## Deploying

`npm run build && npx wrangler deploy` publishes to studio.bobsabayesian.io. The pen library also needs Cloudflare Access on `/api/pens` and `/api/pens/*`, and this site in pen-store's `ALLOWED_ORIGINS`. Without them the built-in pens still work.
