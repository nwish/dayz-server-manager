# Map

The **Map** page shows the world of the current mission in metres, with the places the mission's own
spawn files name. It needs the `config` permission, see [Users and roles](users-and-roles.md).

The manager does not ship map pictures. With map tiles (below) the page draws them under the
markers; without any it shows a grid only, which is enough to read positions.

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

## Map tiles

The pictures are tiles the manager keeps in its data volume, in `maps/<map>/`, so they stay with the
instance and the page works without the place they came from. Tiles get there from a tile source you
provide, or by being copied in.

### From a tile source

Set `MAP_TILES_URL` in `.env` to the address of your own map tiles and recreate the manager
container. It is a template with placeholders the manager fills in:

| Placeholder | Filled in with |
| --- | --- |
| `{z}`, `{x}`, `{y}` | The tile's zoom level, column and row (required) |
| `{map}` | The map's id: `chernarusplus`, `enoch`, `sakhal` or `nasdara` (optional) |

For example `https://tiles.example.com/{map}/{z}/{x}/{y}.webp`. `MAP_TILES_MAX_ZOOM` (default `6`)
is the deepest zoom level the tiles exist for; the page can zoom a little further by enlarging them.

The manager then gets tiles in two ways:

- **As the map is viewed.** A tile that is not kept yet is fetched from the tile source when the
  page asks for it, and kept. The browser never contacts the tile source: it asks the manager, so
  the manager's content security policy stays as it is and the tile source only sees the manager.
- **All at once.** **Download all tiles** on the Map page fetches every tile of the mission's map
  up to `MAP_TILES_MAX_ZOOM`, skipping those already kept. With the default zoom that is 5461
  tiles; a progress bar shows how far it is, and it can be cancelled. It stops by itself when ten
  tiles in a row fail, which means the source is down or the template is wrong. A tile the source
  does not have is counted as missing, and the download can be run again to fill in the rest.
  Starting and ending a download are recorded as events.

Once a map's tiles are kept, the tile source is no longer needed for it: remove `MAP_TILES_URL`
and the page keeps drawing them. The tiles of other maps are fetched only when you open that
mission. Tiles are not part of backups: they are easy to get again. They take about 50 MB for each
map at the default zoom, and the browser keeps them for a day.

### By hand

The folder is plain files, so tiles can also be copied into the data volume:

```
maps/<map>/meta.json          {"type":"image/webp","maxZoom":6,"complete":true}
maps/<map>/<z>/<x>/<y>.tile   the picture file of each tile, whatever its format
```

`type` is the picture's content type, `maxZoom` the deepest level, and `complete` says whether to
offer **Download all tiles** (`false` does, `true` does not).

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
