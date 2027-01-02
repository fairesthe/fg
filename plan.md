# Fishcoin garden plans
- gardens are public and tied to wallet on site database
- plant timings/cost are in assets/plants/plants.yaml

## future ideas:
- automation with sprinklers and farmer wilfreds
- super harvester (fishing unlock only)
- fishing statues
- more plant types (*red*, *rare*, *legendary*, in addition to mythic)
- overhaul fishing loot table
- phone and touchscreen support, including zoom
- discovered plants and achievements in a seperate book (fishing for carrots)
- pre-built structures that can spawn around the map
- different biomes - a chance per wallet
- day/night cycle tied to real time
- weather and seasonal interactions
- watering can
- little guy who waters the plants
- cat that digs up stuff
- aquarium for caught fish 
- different fish in different bodies of water (altitude/depth/pond)
- easter egg: fishing in the coin hole
- sound effects
- music (somehow situational - maybe different sliders for weather and day/night cycle (interactive))
- snail
- more decor blocks: fences,
- stats playtime, spent time playing & away, crops mined, etc.

## Terminology:

World --> Garden/Island
Hotbar --> Toolbar
Blocks --> Tiles
Shop --> Coin hole

## server-side plan
- read `assets/plants/plants.yaml` on the server as source of truth
- never trust client clock (`Date.now()`), rewards, or `is_mythic` rng
- rest endpoints: `GET /garden/:wallet`, `POST /shop/buy`, `POST /plant`, `POST /harvest`, `POST /tile`
- optimistic ui on client with server reconciliation
- batch drag-harvest and drag-plant calls into arrays
- wallet signature / session auth so players can only edit their own garden