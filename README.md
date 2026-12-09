# TCV Space Planner

A 3D space planner for Triconville furniture. Build a project out of spaces, furnish them with real
Triconville 3D products and finishes, import floor plan drawings with AI, and turn any 3D view into a
photorealistic AI render.

Built with React 18, Vite 6, React Three Fiber / three.js and Tailwind CSS 4. A few server routes run inside
Vite itself (dev and preview), so there is no separate backend to start.

## Getting started

Needs Node.js 18.17 or newer (developed on Node 22).

```bash
npm install
cp .env.example .env     # then fill in GEMINI_API_KEY (see Configuration)
npm run dev              # http://localhost:5173
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server with hot reload and the server routes, on port 5173 |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Serves `dist/` with the same server routes, on port 4173 (use this to run the built app) |
| `npm run generate-models` | Regenerates the sample furniture models in `public/models/` |

Signing in uses a Triconville (gopro.indospacegroup.com) account. Product prices and the AI features need a
signed-in user.

## Features

**Projects and spaces**
- A project holds spaces. A space is either a **direct floor space** (one room or area) or a **zone with
  sub-spaces** (for example a floor with its rooms).
- Each space has a size, a unit count (multiplier) and a floor finish. Draw **sub-floors / decks** (raised
  areas with their own finish) and **walls** in any space.
- Clicking a zone's name shows its **full floor plan**: every room laid out together, in 2D or 3D, with walls,
  doors and windows when the zone came from an imported drawing.

**Products**
- **Add products** tab in the right panel: the Triconville 3D catalog with search, category and sub-category
  chips, 3 columns, 36 products per page. Click a card to add it, or drag it onto the floor to place it exactly.
- Products are downloaded through the model proxy, which optimizes and caches them; a loading bar shows
  progress.
- Drag a product to move it (it keeps the point you grabbed; Esc cancels). Rotate, nudge, duplicate and
  delete with the keyboard.
- **Right-click a product** to change its finish, apply it to all of that product in the space,
  or reset it.

**Import floor plan** (Add space → Import floor plan)
1. Choose how to add the plan: **Break into sub-spaces** (a zone with one space per room and outdoor area)
   or **One direct space** (the whole plan as one space with its walls).
2. Upload a PNG, JPG or PDF and click **Analyze with AI**. Gemini reads walls, rooms, doors, windows,
   outdoor areas and printed dimensions (which set the real scale), and suggests a name.

Best results come from clear drawings with room names and at least two printed dimensions.

**3D views**
- **Walls view** (button or H): Cutaway (walls in front drop as you orbit), Up, Down, Off. One setting for
  every space, remembered between sessions.
- **AI Render**: turns the current 3D view (a room or a zone's full floor plan) into a photorealistic image,
  with a choice of model, style and lighting.
- Undo and redo for every change.

## Keyboard shortcuts

Press `?` in the app for the full list.

| Keys | Action |
| --- | --- |
| `Ctrl+Z` / `Ctrl+Shift+Z` (or `Ctrl+Y`) | Undo / redo |
| `A` | Add product |
| `Ctrl+D` | Duplicate the selected product |
| `R`, `<` / `>` | Rotate 90°, rotate 45° left / right |
| Arrow keys | Nudge 5 cm (Shift: 50 cm) |
| `Del` | Delete the selected product, sub-floor or wall |
| `Esc` | Deselect, cancel a drag or leave drawing |
| Right-click | Change the product's finish |
| `M` | Switch 3D / 2D |
| `Shift+Z` | Fit the view to the space |
| `G` | Show or hide the grid |
| `H` | Walls view: Cutaway, Up, Down, Off |
| `W` (or `L`), `Z` | Draw a wall, draw a sub-floor |
| `Enter`, `Backspace` | Apply the drawing, remove the last point |

On a Mac use ⌘ instead of Ctrl.

## Configuration

Server settings live in `.env` (copy `.env.example`). Never commit `.env`: it holds the API key and is ignored
by git.

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Google Gemini key for Import floor plan and AI Render (required for those features) |
| `GEMINI_MODEL` | Overrides the floor plan analysis model |
| `GEMINI_RENDER_MODEL` | Overrides the default AI Render model |
| `GEMINI_REFERER` | Referer header, if your key is restricted to a website |
| `AI_REQUIRE_AUTH=0` | Lets the AI routes run without a signed-in user. Local testing only |
| `GLB_OPTIMIZE=0` | Serves product models without optimizing them |
| `GLB_ALLOWED_HOSTS` | Extra hosts (comma-separated) the model proxy may download from |

All AI defaults are in **`config/ai.js`**: models, token limits, timeouts, image size limits, the render model
list, render styles with their prompts, and lighting options. Change them there; `.env` only overrides the
models.

## Server routes

Mounted by `vite.config.js` for both `npm run dev` and `npm run preview`.

| Route | File | What it does |
| --- | --- | --- |
| `GET /api/glb?url=` | `server/glb-proxy.js` | Downloads a product GLB, optimizes it (smaller textures, Draco) and caches it in `data/glb-cache/` |
| `GET /api/glb/status?url=` | `server/glb-proxy.js` | Download / optimize progress, for the loading bar |
| `POST /api/events` | `server/events.js` | Usage log, one JSON line per event in `data/events.jsonl` |
| `POST /api/analyze` | `server/analyze.js` | Gemini reads a floor plan drawing (signed-in users only) |
| `POST /api/render` | `server/render.js` | Gemini renders a 3D view snapshot (signed-in users only) |
| `GET /api/render/models` | `server/render.js` | Render models, styles and lighting for the AI Render dialog |

`data/` is created by the server and ignored by git.

## Project structure

```
config/ai.js              AI settings (models, limits, render styles)
server/                   Server routes (see above); require-user.js checks the planner sign-in
scripts/                  Sample model generator
public/models/            Sample GLB furniture; public/files/ sample planner file
src/
  App.jsx                 State (projects, selection, undo), handlers and layout
  components/
    SpaceCanvas3D.jsx     3D / 2D view of one space: floor, sub-floors, walls, products, drawing tools, drag
    ZoneOverview.jsx      A zone's full floor plan (2D) and its header; ZonePlan3D.jsx is the 3D version
    InspectorPanel.jsx    Right panel: selected product, space settings, products in the space, product library
    ProductLibrary.jsx    Triconville catalog inside the panel (search, chips, cards, drag to place)
    SwatchPopup.jsx       Right-click finish picker
    WallsView.jsx         Walls view setting, button and cutaway logic
    CreateSpaceModal.jsx  Add space, including Import floor plan (FloorplanImport.jsx)
    AiRenderModal.jsx     AI Render dialog; CaptureBridge.jsx takes the 3D snapshot
    GlbFurnitureMesh.jsx  One placed product (GLB with finishes, or a box while it loads)
  import/                 Floor plan import: AI reading (ai.js), room detection, conversion to spaces
  services/               Product and auth APIs, model loader with progress, usage events
  hooks/useUndoHistory.js Undo / redo over the projects state
  utils/                  Materials and finishes, space geometry, zone walls
```

## Data model

A planner file (Save planner / Load planner in the top bar) is JSON:

- **project**: `{ id, name, client, location, status, spaces[] }`
- **space**: `{ id, name, hasSubSpaces, ... }`. A direct space holds the fields below itself; a zone holds them
  in `subSpaces[]`, and may carry `shell` (imported walls, doors and windows) for its full floor plan.
- **space (leaf)**: `width`, `depth` (m), `multiplier`, `floorMaterial`, `floorPolygon` (optional `[x, z]`
  outline around the center), `items[]`, `subFloors[]`, `walls[]`.
- **item**: `{ instanceId, productId, x, y, z, rotation (radians), swatches }`. Coordinates are meters from the
  space's center.

## Deployment

Run `npm run build`, then `npm run preview` on the server, with `.env` next to `package.json`.

The `server` block in `vite.config.js` (all interfaces, port 5173, allowed host `planner.indospacedesign.com`)
applies to `npm run dev` only. `npm run preview` uses Vite's defaults (localhost, port 4173) unless you add a
matching `preview` block, for example:

```js
preview: { host: '0.0.0.0', port: 5173, strictPort: true, allowedHosts: ['planner.indospacedesign.com'] },
```
