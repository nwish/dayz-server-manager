# Players

Everything on the Players page goes through BattlEye RCon or the game's own files. Moderators and
above may use all of it. The manager keeps no IP addresses, here or anywhere else.

## Online

The list comes from RCon's `players` command every 15 seconds and is kept current in between by
BattlEye's messages about joins and leaves. A player counts as online once BattlEye has named the
GUID, verified or not. Kick, ban and a message to one player first check that the slot still holds
that player, since slots are reused.

### Live data

With **Live data** on (Config → Live data), the table also shows each player's position (world
metres, east / north), speed, health and blood, as the bridge mod inside the game reports them
about every second. Until the mod reports, or when it stops, the cells show a dash and a note says
why. **Details** on a row opens a window with the rest of what the mod reports, kept current while
it is open: water, energy and stamina as bars, body heat, open wounds, broken legs, unconsciousness,
toxicity, illnesses (cholera, influenza, common cold, salmonella, pneumonia, poisoning, fever, an
infected wound and a few more) and whether the player stands in a contaminated area. It also shows
the nearest named place of the map (also a **Location** column in the table: the name within half a
kilometre, "near" it up to two and a half), the item in the hands with its condition (for a weapon: rounds, whether one is chambered, and what
is mounted on it), the damaged body zones, the direction the player faces, altitude, stance and
pace, the air temperature, whether the player is wet or under a roof, and how long the player has
stood still. The **Idle** column of the table shows that last one from a minute on, which tells an
AFK player at a glance. A mod in the game older than the
manager reports none of these, and the window says so. Only Admins and Owners see it: it shows where everybody is, and a Moderator may be a player
too. See [Live data](server.md#live-data).

## Chat

What players wrote in game, read from the admin log of each run (`profiles/*.ADM`); one of the two
exceptions to the rule that the manager does not analyse game logs, see
[Game logs](architecture.md#game-logs). The admin log must be on (**Write the admin log**, see
[Logging](server.md#logging)).

- **Runs**: one per admin log the game keeps, the current one first. The chat of the current run
  is loaded again every 5 seconds while the page is visible; reading goes on from where the last
  read ended. The newest 5000 messages are listed.
- **Messages**: time, sender and text, never the player's ID. Times are the game's local time,
  dated from the first line of the log. The game writes direct chat as `Chat("Name"(id=…)): text`.
- **Modules** add their own lines while their mod is in the mod list, with a channel and a tag
  naming the mod. Expansion writes `[Chat - Global]("Name"(id=…)): text` for each of its channels
  (Direct, Global, Team, Transport, Admin and others), but only with **Write chat to the admin
  log** on (`"Chat": 1` in its `LogsSettings.json`, the [Expansion module's](mod-modules.md#expansion-chat) Chat card). A message the game and Expansion both wrote,
  in the same second as Direct, is listed once.
- **Download** gives the whole chat of a run as text, a line per message
  (`HH:MM:SS [Channel] Name: text`) and a line in front of each day, for reading with other tools.
- **Message to everyone in game** sends through the same sender as the Online section.

## Known players

Every player seen joining or leaving, by BattlEye GUID, with the current name and up to 10 earlier
ones, and when they were last seen; the newest 5000 players are kept in `players.json`. A known player can be banned
while offline. Each player also has the number of sessions and the time connected, counted from
join to leave (time in the lobby included). A session that is still going counts up to now, and
one that goes on while the manager restarts carries over. The columns sort the list, the greatest
first, over all known players, not only those shown. Time during which the manager was off and
the player left does not count.

## Bans

Bans have one source: BattlEye's list in `battleye/bans.txt`. While RCon is connected, bans go
through BattlEye; while the server is stopped, the file is read and written directly.

- A ban takes a BattlEye GUID or a Steam64 ID, which is converted to the GUID. A player who is
  online is banned in their slot, which kicks them.
- Unban is refused when the list has changed in between.
- IP bans are listed and can be removed, but not created.

## Whitelist and priority queue

Both are the game's own files in the server folder, edited in place.

- **`whitelist.txt`**: entries are player IDs, the URL-safe Base64 of the SHA-256 of the Steam64 ID
  (the 44-character ID of the admin log). A Steam64 ID entered in the UI is converted and kept at
  the start of the entry's comment, so the list can show it. Other lines, such as the stock header,
  stay. The switch **Only whitelisted players can join** is the `enableWhitelist` entry of
  `serverDZ.cfg`, in whatever case it is spelled under Game settings, and takes effect with the
  next start. It changes only that entry of `content.yaml`, and is refused while a hand edit has
  left `instance.yaml` or `content.yaml` invalid.
- **`priority.txt`**: Steam64 IDs of players who skip the login queue, separated by `;`.

## In-game messages

Every text sent into the game goes through one sender: messages from this page, the welcome and
recurring messages (Config → Messages) and the [restart warnings](server.md#planned-restarts). It
replaces placeholders and cuts the text to one line of 200 characters.

- **Welcome**: sent to each player who joins, to that player alone. Empty sends nothing.
- **Recurring**: to everyone, each every so many minutes counted from the server start. Skipped
  while nobody is online and while a planned restart is closer than its last warning.

| Placeholder | Replaced with | Where |
| --- | --- | --- |
| `{players}`, `{maxPlayers}` | Players online, max players | Everywhere |
| `{serverName}` | Server name | Everywhere |
| `{nextRestart}` | Time of the next planned restart, `HH:MM`, `-` without a plan | Everywhere |
| `{minutes}` | Minutes until the restart | Restart warning |
| `{reason}` | Reasons, such as "scheduled restart" or "game update" | Restart warning |
| `{name}` | The player's name | Welcome |
