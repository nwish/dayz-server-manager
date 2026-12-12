# DZMBridge

DZMBridge is an opt-in server mod for DayZ Server Manager. The manager writes
`$profile:DZMBridge/config.json` before the server starts:

```json
{"enabled":true,"intervalSeconds":1}
```

When enabled, the server mod rewrites `$profile:DZMBridge/live.json` at the
configured interval (clamped to 1–10 seconds). Each rewrite is one line of JSON:

```json
{"version":1,"seq":1,"players":[{"id":"76561198000000000","x":12.3,"z":-4.5,"speed":0.0,"health":100.0,"blood":5000.0,"shock":0.0}]}
```

Entries contain connected players with an identity and `PlayerBase`. `id` is the
plain Steam64 ID, `x` and `z` are metres east and north, `speed` is km/h, and
health, blood, and shock are rounded to one decimal place. Players without an
identity or `PlayerBase` are skipped. If the config is missing, unreadable, or
disabled, the mod does nothing.

## Build

Run `npm run build:mod` from the repository root. The image build and CI run the
same command. It writes the generated mod folder to `mod/bundle/`, which is
git-ignored.

The Enforce Script in this directory was **not run in a game**. The generated
bundle is untested on a server.
