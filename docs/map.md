# Map

The **Map** page shows the world of the current mission in metres, with the places the mission's own
spawn files name. It needs the `config` permission, see [Users and roles](users-and-roles.md).

The manager does not ship map pictures. With a tile source (below) the page draws them under the
markers; without one it shows a grid only, which is enough to read positions.

## What it shows

- **Spawn points** of `cfgplayerspawnpoints.xml`: the positions of every group of the `fresh`,
  `hop` and `travel` sections, each section in its own colour. Hover a point for its group.
- **Events** of `cfgeventspawns.xml`: every position, coloured by event, with a filter for one
  event.
- **Contaminated zones** of `cfgeffectarea.json`, as circles of their radius.
- **A grid** every 1000 m, numbered in kilometres from the south-west corner. The position of the
  cursor is shown above the map: `x` grows east and `z` north, in metres, as in the game's files.

A file that is missing or cannot be read is named above the map and leaves its layer empty; the
others still show. The page only reads: nothing on it changes a file.

The map is known by the end of the mission folder's name: `chernarusplus` (15360 m), `enoch`
(Livonia, 12800 m), `sakhal` (15360 m) and `nasdara` (16384 m). For any other mission the page says
so.

## Tile source

Set `MAP_TILES_URL` in `.env` to the address of your own map tiles and recreate the manager
container. It is a template with placeholders the manager fills in:

| Placeholder | Filled in with |
| --- | --- |
| `{z}`, `{x}`, `{y}` | The tile's zoom level, column and row (required) |
| `{map}` | The map's id: `chernarusplus`, `enoch`, `sakhal` or `nasdara` (optional) |

For example `https://tiles.example.com/{map}/{z}/{x}/{y}.webp`. `MAP_TILES_MAX_ZOOM` (default `6`)
is the deepest zoom level the tiles exist for; the page can zoom a little further by enlarging them.

The browser never contacts the tile source: it asks the manager, which fetches each tile from the
template's address and passes it on, so the manager's content security policy stays as it is and
the tile source only sees the manager. A template pointing at your own network works as well.
Tiles are cached by the browser for a day.

### The tile layout

The tiles are the usual web map tiles, with the world as one square picture:

- 256 × 256 pixel tiles in any picture format a browser shows, one folder level for each zoom
  level: at level `z` the world is `2^z` tiles wide and high.
- Column `x` counts from the west, row `y` from the **north** (the top of the picture).
- A world position (`x`, `z`) in metres, from the south-west corner, lies at pixel
  (`x · 256 / size`, `256 − z · 256 / size`) of level 0, where `size` is the map's edge length;
  each level doubles that. The tiles cover the world exactly, with no border.

The manager refuses a template that lacks `{z}`, `{x}` or `{y}`, is not an `http://` or `https://`
address, or has a `MAP_TILES_MAX_ZOOM` outside 0 to 12, and does not start.

A tile source that does not answer, or answers with something other than a picture, shows as
missing tiles; the details are in the answer of `GET /api/map/tiles/…`, see the
[Reference](reference.md).
