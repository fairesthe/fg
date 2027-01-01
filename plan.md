# Fishcoin garden plans
- gardens are public and tied to wallet on site database
- plant timings/cost are in assets/plants/plants.yaml

## future ideas:
- automation with sprinklers and farmer wilfreds
- pre-built structures that can spawn around the map
- different biomes - a chance per wallet
- day/night cycle tied to real time
- inventory bag
- a boat that comes in with special seed
- weather and seasonal interactions
- fishing in the water
  - bait in the shop
  - many fish to catch
  - special seed to catch - only grows on water (water lilies)
- water accelerates plant growth
- watering can
- little guy who waters the plants
- moving box can pick up and move water tiles
- cat
- aquarium for caught fish that digs up stuff
- wood tiles only drop from digging up fully grown `tree`s (2-4 per tree)
- golden wood tiles from digging up fully grown `golden_tree`s
- sound effects
- music (somehow situational - maybe different sliders for weather and day/night cycle (interactive))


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