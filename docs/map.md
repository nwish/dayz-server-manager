# Map

The **Map** page shows the world of the current mission in metres, with the places the mission's own
spawn files name. It needs the `config` permission, see [Users and roles](users-and-roles.md).

The manager does not ship map pictures. With the tiles of an uploaded map package (below) the page
draws them under the markers; without any it shows a grid only, which is enough to read positions.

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
instance. They get there from a **map package** you upload: a `.tar.gz` of the tiles of one map.

On the Map page, **Upload map package** takes the package and replaces the tiles kept for the map it
is of, which need not be the map of the current mission: upload the packages of the maps you use, and
a map is drawn over its tiles when its mission is current. A package that is not valid changes
nothing. The upload is recorded as an event. The browser asks the manager for tiles and never
contacts another address, so the manager's content security policy stays as it is. Tiles are not part
of backups: the package is the copy. A map takes about 30 to 60 MB at the usual zoom of 6, so a
reverse proxy in front of the manager must let that much through (nginx: `client_max_body_size`).

### The package

A `.tar.gz` that starts with `meta.json` and then holds the tiles:

```
meta.json            {"map":"enoch","type":"image/webp","maxZoom":6}
<z>/<x>/<y>.webp     the picture of each tile
```

`map` is the id of the map (`chernarusplus`, `enoch`, `sakhal` or `nasdara`), `type` the picture type
of every tile (`image/webp`, `image/png`, `image/jpeg` or `image/avif`) and `maxZoom` the deepest
level, 0 to 8. A tile's file may have any extension of one to five letters or digits. The manager
refuses a package whose first entry is not `meta.json`, that names another map or type, that has a
tile outside the grid of levels 0 to `maxZoom`, twice, or larger than 2 MB, that holds no tile, that
has links or paths that leave the folder, or that is larger than 512 MB. Tiles the package lacks stay
missing on the map, which is right for the empty sea of an island map.

### The tile layout

The tiles are the usual web map tiles, with the world as one square picture:

- 256 × 256 pixel tiles, one folder level for each zoom level: at level `z` the world is `2^z` tiles
  wide and high.
- Column `x` counts from the west, row `y` from the **north** (the top of the picture), for every
  map alike.
- A world position (`x`, `z`) in metres, from the south-west corner, lies at pixel
  (`x · 256 / size`, `256 − z · 256 / size`) of level 0, where `size` is the map's edge length;
  each level doubles that. The tiles cover the world exactly, with no border.
