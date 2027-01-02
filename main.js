import {
  bump_coin,
  bump_slot,
  promote_slot_to_toolbar,
  canvas,
  copy_perf_btn,
  save_btn,
  reset_save_btn,
  half_tile_h,
  toolbar_slots,
  max_y,
  min_y,
  pixel_size_input,
  pixel_size_label,
  plant_defs,
  reward_range,
  mythic_config,
  clover_luck_config,
  fertilize_config,
  sign_input,
  sign_modal,
  sign_save_btn,
  stage_split,
  state,
  tile_w,
  view_h,
  view_w,
  water_level,
  world_radius,
} from "./config.js"
import { spawn_break_particles, spawn_coin_drops, spawn_item_drops, spawn_rainbow_particles } from "./particles.js"
import { clear_garden_save, load_garden, load_image, parse_hole_man_yaml, parse_loot_yaml, parse_plants_yaml, save_garden, set_hole_line, tint_sprite_gold } from "./data.js"
import {
  get_bag_button_rect,
  get_bag_layout,
  get_guide_arrow_rects,
  get_guide_button_rect,
  get_guide_spread_count,
  get_hole_close_rect,
  get_hole_help_rect,
  get_shop_arrow_rects,
  get_shop_arrow_slots,
  get_shop_page_count,
  get_toolbar_layout,
  get_visible_toolbar_slots,
  get_shop_layout,
  pick_coin_counter,
  set_bitmap_font,
} from "./ui.js"
import { reset_fishing_physics, set_fishing_yank_handler, toggle_fishing_cast } from "./fishing.js"
import { render, request_render } from "./render.js"
import { clear_voxel_cache, get_base_level, get_clover_info, get_clover_luck_bonus, has_natural_rock, is_plant_type, is_solid, pick_plant, pick_tile, pick_water_tile, tile_to_screen } from "./world.js"

function get_ring_neighbors(col, row) {
  const is_odd = Math.abs(row % 2) === 1
  const dx = is_odd ? 0 : -1
  return [
    [col + dx, row - 1],
    [col + dx + 1, row - 1],
    [col + dx, row + 1],
    [col + dx + 1, row + 1],
    [col, row - 2],
    [col, row + 2],
    [col - 1, row],
    [col + 1, row],
  ]
}

function is_open_for_sign(col, row, base, require_flat = false) {
  for (const [nc, nr] of get_ring_neighbors(col, row)) {
    const nb = get_base_level(nc, nr)
    if (require_flat ? nb !== base : nb > base) return false
  }
  return true
}

function clear_area_around(col, row, base, flatten_up = false) {
  for (const [nc, nr] of get_ring_neighbors(col, row)) {
    const nb = get_base_level(nc, nr)
    const top = nb + (has_natural_rock(nc, nr) ? 1 : 0)
    for (let y = base + 1; y <= top; y++) {
      state.removed_voxels.add(`${nc},${nr},${y}`)
    }
    if (flatten_up && nb < base) {
      for (let y = nb + 1; y <= base; y++) {
        state.placed_voxels.set(`${nc},${nr},${y}`, y === base ? "grass" : "dirt")
      }
      state.col_max_y.set(`${nc},${nr}`, base)
    }
  }
}

function is_clear_of_key(col, row, other_key, min_px = 48) {
  if (!other_key) return true
  const [oc, or] = other_key.split(",").map(Number)
  const a = tile_to_screen(col, row)
  const b = tile_to_screen(oc, or)
  return Math.hypot(a.x - b.x, a.y - b.y) >= min_px
}

function find_spawn_spot(center_col, center_row, avoid_key = null, require_flat = false) {
  let fallback = null
  for (let r = 0; r <= 12; r++) {
    for (let dr = -r; dr <= r; dr++) {
      for (let dc = -r; dc <= r; dc++) {
        const col = center_col + dc
        const row = center_row + dr
        if (!is_clear_of_key(col, row, avoid_key, 48)) continue
        const base = get_base_level(col, row)
        if (base < water_level) continue
        if (!fallback) fallback = { col, row, y: base + 1, base }
        if (!has_natural_rock(col, row) && is_open_for_sign(col, row, base, require_flat)) {
          return { col, row, y: base + 1, base }
        }
      }
    }
  }
  if (fallback) {
    // dig out rock on the tile itself and any taller surrounding blocks
    if (has_natural_rock(fallback.col, fallback.row)) {
      state.removed_voxels.add(`${fallback.col},${fallback.row},${fallback.base + 1}`)
    }
    clear_area_around(fallback.col, fallback.row, fallback.base, require_flat)
  }
  return fallback
}

function spawn_world_sign() {
  const center_col = Math.floor((view_w / 2) / tile_w)
  const center_row = Math.round((view_h / 2) / half_tile_h)
  const best = find_spawn_spot(center_col, center_row, null)
  if (!best) return
  const key = `${best.col},${best.row},${best.y}`
  state.spawn_sign_key = key
  state.placed_voxels.set(key, "sign")
  state.col_max_y.set(`${best.col},${best.row}`, best.y)
}

function spawn_world_hole() {
  const center_col = Math.floor((view_w / 2) / tile_w) + 1
  const center_row = Math.round((view_h / 2) / half_tile_h) + 1
  const best = find_spawn_spot(center_col, center_row, state.spawn_sign_key, true)
  if (!best) return
  const key = `${best.col},${best.row},${best.y}`
  state.spawn_hole_key = key
  state.placed_voxels.set(key, "hole")
  state.col_max_y.set(`${best.col},${best.row}`, best.y)
}

// map --------------------
function build_map() {
  state.noise_seed = Math.random() * 10000
  state.level_cache.clear()
  state.decor_cache.clear()
  state.rock_cache.clear()
  state.removed_voxels.clear()
  state.placed_voxels.clear()
  state.plants.clear()
  state.col_max_y.clear()
  state.tilled_voxels.clear()
  state.sign_texts.clear()
  state.editing_sign_key = null
  state.hovered_sign_key = null
  state.hovered_hole_key = null
  state.hovered_plant_key = null
  state.discovered_plants.clear()
  state.shop_page = 0
  state.hovered_shop_arrow = null
  state.spawn_sign_key = null
  state.spawn_hole_key = null
  state.hovering_spawn_sign = false
  state.inventory.clover = 1
  for (const id of Object.keys(plant_defs)) {
    if (id !== "clover") state.inventory[id] = 0
  }
  state.inventory.grasstop = 0
  state.inventory.dirt = 0
  state.inventory.sand = 0
  state.inventory.stone = 0
  state.inventory.ore = 0
  state.inventory.wood = 0
  state.inventory.golden_wood = 0
  state.inventory.rock = 0
  state.inventory.sign = 0
  state.inventory.move = 0
  state.moving_plant = null
  state.has_rod = false
  state.has_golden_rod = false
  state.coins.fishcoin = 0
  state.coins.plantcoin = 0
  state.coin_drops = []
  state.coin_scales.fishcoin = 1
  state.coin_scales.plantcoin = 1
  state.particles = []
  state.world_dirty = true
  spawn_world_sign()
  spawn_world_hole()
}

function update_pixel_size() {
  const scale = Number(pixel_size_input.value)
  canvas.style.width = `${view_w * scale}px`
  canvas.style.height = `${view_h * scale}px`
  document.documentElement.style.setProperty("--pixel-scale", String(scale))
  pixel_size_label.textContent = `${scale}x`
}

function pick_bag_button(mx, my) {
  const r = get_bag_button_rect()
  return mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h
}

function pick_guide_button(mx, my) {
  const r = get_guide_button_rect()
  return mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h
}

function pick_toolbar_slot(mx, my) {
  const layout = get_toolbar_layout()
  if (
    mx < layout.x ||
    mx > layout.x + layout.total_w ||
    my < layout.y ||
    my > layout.y + layout.total_h
  ) {
    return null
  }
  for (let i = 0; i < layout.visible.length; i++) {
    const sx = layout.x
    const sy = layout.y + i * layout.step
    if (mx >= sx && mx <= sx + layout.slot_size && my >= sy && my <= sy + layout.slot_size) {
      return layout.visible[i].id
    }
  }
  return null
}

function pick_shop_item(mx, my) {
  if (!state.hole_open || state.hole_shop_alpha < 0.2) return null
  const layout = get_shop_layout()
  for (const item of layout.items) {
    if (mx >= item.x && mx <= item.x + item.w && my >= item.y && my <= item.y + item.h) {
      return item
    }
  }
  return null
}

// init --------------------
async function start() {
  const [
    loaded_tile,
    loaded_dirt,
    loaded_sand,
    loaded_stone,
    loaded_rock,
    loaded_sign,
    loaded_hole,
    loaded_water,
    loaded_dig,
    loaded_till,
    loaded_super_till,
    loaded_camera,
    loaded_grasstop,
    loaded_sprout,
    loaded_clover_1,
    loaded_clover_2,
    loaded_clover_3,
    loaded_clover_4,
    loaded_fishcoin,
    loaded_plantcoin,
    loaded_guidebook,
    loaded_bag,
    loaded_nope,
    loaded_book_ui,
    loaded_pagearrow,
    loaded_decor_1,
    loaded_decor_2,
    loaded_welcome,
    loaded_guide,
    loaded_hole_man,
    loaded_plants_yaml,
    loaded_font_img,
    loaded_font_meta,
  ] = await Promise.all([
    load_image("assets/tiles/tile_grass.png"),
    load_image("assets/tiles/tile_dirt.png"),
    load_image("assets/tiles/tile_sand.png"),
    load_image("assets/tiles/tile_stone.png"),
    load_image("assets/tiles/tile_rock.png"),
    load_image("assets/tiles/tile_sign.png"),
    load_image("assets/tiles/tile_hole.png"),
    load_image("assets/tiles/tile_water.png"),
    load_image("assets/items/dig.png"),
    load_image("assets/items/till.png"),
    load_image("assets/items/super_till.png").catch(() => null),
    load_image("assets/items/camera.png"),
    load_image("assets/tiles/grasstop.png"),
    load_image("assets/plants/clover/fishcoin_clover_seed.png"),
    load_image("assets/plants/clover/fishcoin_clover_0.png"),
    load_image("assets/plants/clover/fishcoin_clover_1.png"),
    load_image("assets/plants/clover/fishcoin_clover_2.png"),
    load_image("assets/plants/clover/fishcoin_clover_3.png"),
    load_image("assets/items/fishcoin-16x.png"),
    load_image("assets/items/plantcoin.png"),
    load_image("assets/ui/guidebook.png"),
    load_image("assets/ui/bag.png"),
    load_image("assets/ui/nope.png"),
    load_image("assets/ui/book-ui.png"),
    load_image("assets/ui/pagearrow.png"),
    load_image("assets/decor/decor_grass1.png"),
    load_image("assets/decor/decor_grass2.png"),
    fetch("assets/text/welcome.txt").then((r) => r.text()).catch(() => ""),
    fetch("assets/text/guide.txt").then((r) => r.text()).catch(() => ""),
    fetch("assets/text/hole_man.yaml").then((r) => r.text()).catch(() => ""),
    fetch("assets/plants/plants.yaml").then((r) => r.text()).catch(() => ""),
    load_image("assets/fonts/betterpixels_16.png").catch(() => null),
    fetch("assets/fonts/betterpixels_16.json").then((r) => r.json()).catch(() => null),
    document.fonts.load('16px "BetterPixels"').catch(() => null),
  ])
  if (loaded_font_img && loaded_font_meta) set_bitmap_font(loaded_font_img, loaded_font_meta)
  if (loaded_plants_yaml) parse_plants_yaml(loaded_plants_yaml)

  // auto-load seed and 4 stage sprites for every plant defined in plants.yaml
  const plant_ids = Object.keys(plant_defs)
  await Promise.all(
    plant_ids.map(async (id) => {
      if (id === "golden_tree") return
      const [seed, s0, s1, s2, s3] = await Promise.all([
        load_image(`assets/plants/${id}/fishcoin_${id}_seed.png`),
        load_image(`assets/plants/${id}/fishcoin_${id}_0.png`),
        load_image(`assets/plants/${id}/fishcoin_${id}_1.png`),
        load_image(`assets/plants/${id}/fishcoin_${id}_2.png`),
        load_image(`assets/plants/${id}/fishcoin_${id}_3.png`),
      ])
      state.plant_imgs[id] = { seed, stages: [s0, s1, s2, s3] }
    })
  )
  // derive golden_tree directly by tinting tree sprites so art stays in sync
  if (plant_defs.golden_tree && state.plant_imgs.tree) {
    const t = state.plant_imgs.tree
    state.plant_imgs.golden_tree = {
      seed: tint_sprite_gold(t.seed, true),
      stages: [t.stages[0], tint_sprite_gold(t.stages[1]), tint_sprite_gold(t.stages[2]), tint_sprite_gold(t.stages[3])],
    }
  }
  for (const id of plant_ids) {
    if (!(id in state.inventory)) state.inventory[id] = 0
    if (!toolbar_slots.some((s) => s.id === id)) {
      toolbar_slots.push({
        id,
        key: null,
        is_block: true,
        name: plant_defs[id].seed_name || plant_defs[id].name || `${id} seed`,
      })
    }
  }

  state.tile_img = loaded_tile
  state.dirt_img = loaded_dirt
  state.sand_img = loaded_sand
  state.stone_img = loaded_stone
  const [loaded_wood, loaded_golden_wood] = await Promise.all([
    load_image("assets/tiles/tile_wood.png"),
    load_image("assets/tiles/tile_golden_wood.png"),
  ])
  state.wood_img = loaded_wood
  state.golden_wood_img = loaded_golden_wood
  state.ore_img = await load_image("assets/tiles/fishcoin_ore_tile.png").catch(() => null)
  state.rock_img = loaded_rock
  state.sign_img = loaded_sign
  state.hole_img = loaded_hole
  state.water_img = loaded_water
  state.dig_img = loaded_dig
  state.till_img = loaded_till
  state.super_till_img = loaded_super_till
  state.camera_img = loaded_camera
  const [loaded_loot_yaml] = await Promise.all([
    fetch("assets/fishing/loot.yaml").then((r) => r.text()).catch(() => ""),
  ])
  if (loaded_loot_yaml) parse_loot_yaml(loaded_loot_yaml)
  state.move_img = await load_image("assets/items/move.png").catch(() => null)
  const [loaded_fish, loaded_rod, loaded_bobber, loaded_hook] = await Promise.all([
    load_image("assets/items/fish.png"),
    load_image("assets/fishing/rod.png"),
    load_image("assets/fishing/bobber.png"),
    load_image("assets/fishing/hook.png"),
  ])
  state.fish_img = loaded_fish
  state.golden_fish_img = tint_sprite_gold(loaded_fish, true)
  state.rod_img = loaded_rod
  state.golden_rod_img = tint_sprite_gold(loaded_rod, true)
  state.bobber_img = loaded_bobber
  state.hook_img = loaded_hook
  state.grasstop_img = loaded_grasstop
  state.sprout_img = state.plant_imgs.clover ? state.plant_imgs.clover.seed : loaded_sprout
  state.clover_imgs = state.plant_imgs.clover
    ? state.plant_imgs.clover.stages
    : [loaded_clover_1, loaded_clover_2, loaded_clover_3, loaded_clover_4]
  state.tulip_flower_img = await load_image("assets/plants/tulip/fishcoin_tulip_flower.png").catch(() => null)
  state.fishcoin_img = loaded_fishcoin
  state.plantcoin_img = loaded_plantcoin
  state.guidebook_img = loaded_guidebook
  state.bag_img = loaded_bag
  state.nope_img = loaded_nope
  state.book_ui_img = loaded_book_ui
  state.pagearrow_img = loaded_pagearrow
  const [tt_luck, tt_mythic, tt_water, tt_fertilize, tt_arrow, tt_boost] = await Promise.all([
    load_image("assets/ui/plant_tooltip/buff_luck.png"),
    load_image("assets/ui/plant_tooltip/buff_mythic.png"),
    load_image("assets/ui/plant_tooltip/buff_water.png"),
    load_image("assets/ui/plant_tooltip/buff_fertilize.png"),
    load_image("assets/ui/plant_tooltip/icon_arrow.png"),
    load_image("assets/ui/plant_tooltip/icon_boost.png"),
  ])
  state.tooltip_imgs = { luck: tt_luck, mythic: tt_mythic, water: tt_water, fertilize: tt_fertilize, arrow: tt_arrow, boost: tt_boost }
  state.lilypad_img = await load_image("assets/tiles/tile_lilypad.png").catch(() => null)
  const fish_item_ids = ["codfish", "bassfish", "catfish", "clownfish"]
  await Promise.all(
    fish_item_ids.map(async (fid) => {
      state.fish_item_imgs[fid] = await load_image(`assets/items/${fid}.png`).catch(() => null)
    })
  )
  state.decor_grass_imgs = [loaded_decor_1, loaded_decor_2]
  state.welcome_text = loaded_welcome
  state.guide_text = loaded_guide
  state.hole_dialogue = loaded_hole_man
    ? parse_hole_man_yaml(loaded_hole_man)
    : { greetings: ["get your seed here"], cant_afford: ["not enough plantcoin"], bought: ["enjoy!"] }
  if (!load_garden()) {
    build_map()
    save_garden()
  }
  update_pixel_size()
  render()

  let save_timer = null
  const schedule_save = () => {
    if (save_timer !== null) clearTimeout(save_timer)
    save_timer = setTimeout(() => {
      save_timer = null
      save_garden()
    }, 300)
  }
  let resetting_save = false
  window.addEventListener("beforeunload", () => {
    if (!resetting_save) save_garden()
  })
  setInterval(() => {
    if (!resetting_save) save_garden()
  }, 5000)

  if (save_btn) {
    save_btn.addEventListener("click", () => {
      save_garden()
      save_btn.textContent = "saved!"
      setTimeout(() => {
        save_btn.textContent = "save"
      }, 900)
    })
  }
  if (reset_save_btn) {
    reset_save_btn.addEventListener("click", () => {
      resetting_save = true
      clear_garden_save()
      location.reload()
    })
  }

  pixel_size_input.addEventListener("input", update_pixel_size)

  copy_perf_btn.addEventListener("click", async () => {
    const p = state.last_profile
    if (!p) return
    const sorted = Object.entries(p.timings)
      .sort((a, b) => b[1] - a[1])
      .map(([name, ms]) => `  ${name}: ${ms.toFixed(3)}ms`)
      .join("\n")
    const report = [
      `fishcoin garden performance report`,
      `timestamp: ${new Date().toISOString()}`,
      `fps: ${p.fps}`,
      `total render: ${p.total_ms.toFixed(3)}ms`,
      `timings:`,
      sorted,
      `camera: (${p.cam.x}, ${p.cam.y})`,
      `pixel scale: ${pixel_size_input.value}x`,
      `seed: ${p.seed.toFixed(2)}`,
      `cached columns: ${p.cached_cols}`,
      `removed voxels: ${p.removed_voxels}`,
      `placed voxels: ${p.placed_voxels}`,
      `tilled voxels: ${p.tilled_voxels}`,
      `active particles: ${p.particles}`,
    ].join("\n")

    try {
      await navigator.clipboard.writeText(report)
      copy_perf_btn.textContent = "copied!"
      setTimeout(() => {
        copy_perf_btn.textContent = "copy report"
      }, 1200)
    } catch (err) {
      console.error("clipboard copy failed", err)
    }
  })

  const close_sign_modal = (cancelled = false) => {
    if (cancelled && state.editing_sign_key && !state.sign_texts.has(state.editing_sign_key)) {
      state.sign_texts.set(state.editing_sign_key, "...")
    }
    state.editing_sign_key = null
    sign_modal.classList.add("hidden")
    sign_input.value = ""
    request_render()
  }

  const open_sign_modal = (key) => {
    state.editing_sign_key = key
    state.hover_tile = null
    state.hovered_sign_key = null
    sign_input.value = state.sign_texts.get(key) || ""
    sign_modal.classList.remove("hidden")
    sign_input.focus()
    request_render()
  }

  const save_sign_text = () => {
    if (!state.editing_sign_key) return
    const text = sign_input.value.trim()
    state.sign_texts.set(state.editing_sign_key, text || "...")
    close_sign_modal(false)
  }

  sign_save_btn.addEventListener("click", save_sign_text)
  sign_input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault()
      close_sign_modal(true)
    }
  })

  // --------------------
  // wasd and arrow key camera panning
  const pan_keys = new Set()
  let pan_raf = 0
  let pan_last_time = 0
  const pan_speed = 180

  const is_pan_key = (key) => {
    const k = key.toLowerCase()
    return (
      k === "w" ||
      k === "a" ||
      k === "s" ||
      k === "d" ||
      key === "ArrowUp" ||
      key === "ArrowDown" ||
      key === "ArrowLeft" ||
      key === "ArrowRight"
    )
  }

  const is_gui_open = () => state.editing_sign_key || state.hole_open || state.guide_open || state.bag_open

  const step_camera_pan = (now) => {
    if (pan_keys.size === 0 || is_gui_open()) {
      pan_keys.clear()
      pan_raf = 0
      return
    }
    const dt = pan_last_time ? Math.min(0.05, (now - pan_last_time) / 1000) : 0
    pan_last_time = now
    let dx = 0
    let dy = 0
    if (pan_keys.has("a") || pan_keys.has("ArrowLeft")) dx -= 1
    if (pan_keys.has("d") || pan_keys.has("ArrowRight")) dx += 1
    if (pan_keys.has("w") || pan_keys.has("ArrowUp")) dy -= 1
    if (pan_keys.has("s") || pan_keys.has("ArrowDown")) dy += 1
    const pan_speed_mult = 2
    if (dx !== 0 || dy !== 0) {
      const len = Math.hypot(dx, dy)
      state.cam_x += (dx / len) * pan_speed * pan_speed_mult * dt
      state.cam_y += (dy / len) * pan_speed * pan_speed_mult * dt
      refresh_hover()
      request_render()
    }
    pan_raf = requestAnimationFrame(step_camera_pan)
  }

  window.addEventListener("keyup", (e) => {
    const k = e.key.startsWith("Arrow") ? e.key : e.key.toLowerCase()
    pan_keys.delete(k)
  })

  window.addEventListener("blur", () => {
    pan_keys.clear()
    reset_fishing_physics()
  })

  window.addEventListener("keydown", (e) => {
    if (state.editing_sign_key) return
    if (is_pan_key(e.key)) {
      if (is_gui_open()) return
      if (e.key.startsWith("Arrow")) e.preventDefault()
      const k = e.key.startsWith("Arrow") ? e.key : e.key.toLowerCase()
      pan_keys.add(k)
      if (!pan_raf) {
        pan_last_time = performance.now()
        pan_raf = requestAnimationFrame(step_camera_pan)
      }
      return
    }
    if (e.key === "Escape" && state.moving_plant) {
      restore_moving_plant()
      request_render()
      return
    }
    if (e.key === "Escape" && state.bag_open) {
      state.bag_open = false
      state.hovered_bag_id = null
      request_render()
      return
    }
    if (e.key === "Escape" && state.hole_open) {
      state.hole_open = false
      request_render()
      return
    }
    if (e.key === "Escape" && state.guide_open) {
      state.guide_open = false
      request_render()
      return
    }
    if (e.key === "Escape" && state.selected_slot) {
      state.selected_slot = null
      state.hover_tile = null
      update_cursor()
      request_render()
      return
    }
    const digit_idx = e.key === "0" ? 9 : e.key >= "1" && e.key <= "9" ? Number(e.key) - 1 : -1
    if (digit_idx < 0) return
    const visible = get_visible_toolbar_slots()
    const slot = visible[digit_idx]
    if (!slot) return
    state.selected_slot = state.selected_slot === slot.id ? null : slot.id
    if (state.selected_slot !== "move" && state.moving_plant) restore_moving_plant()
    if (!state.selected_slot) state.hover_tile = null
    request_render()
  })

  // drag anywhere to pan camera, click to use active toolbar slot
  // dig: left click breaks
  // till: left click tills
  // camera: left click takes screenshot
  // block slot: left click places, hold briefly to break
  let is_down = false
  let moved = false
  let hold_broke = false
  let hold_timer = null
  let shop_hold_timer = null
  let shop_repeat_timer = null

  const clear_shop_hold = () => {
    if (shop_hold_timer !== null) {
      clearTimeout(shop_hold_timer)
      shop_hold_timer = null
    }
    if (shop_repeat_timer !== null) {
      clearInterval(shop_repeat_timer)
      shop_repeat_timer = null
    }
  }

  const buy_shop_item = (item) => {
    if (!item || !state.hole_open) return false
    if ((state.coins.plantcoin || 0) < item.def.cost_pc) {
      set_hole_line("cant_afford", "not enough plantcoin")
      request_render()
      return false
    }
    state.coins.plantcoin -= item.def.cost_pc
    bump_coin("plantcoin", 1.4, -item.def.cost_pc)
    const inv_key = item.id
    if (inv_key === "fish") {
      state.has_rod = true
    } else if (inv_key === "golden_rod") {
      state.has_golden_rod = true
    } else {
      const prev = state.inventory[inv_key] || 0
      state.inventory[inv_key] = prev + 1
      if (prev <= 0) promote_slot_to_toolbar(inv_key)
    }
    bump_slot(inv_key === "golden_rod" ? "fish" : inv_key)
    set_hole_line("bought", "enjoy your seed!")
    request_render()
    return inv_key !== "fish" && inv_key !== "golden_rod"
  }
  let down_on_toolbar = false
  let bag_picked_toolbar = false
  let grid_hidden_after_pan = false
  let down_x = 0
  let down_y = 0
  let last_x = 0
  let last_y = 0
  let release_x = 0
  let release_y = 0
  const drag_threshold = 4
  const grid_reveal_distance = 32
  const hold_break_ms = 200

  const clear_hold_timer = () => {
    if (hold_timer) {
      clearTimeout(hold_timer)
      hold_timer = null
    }
  }

  const get_mouse_canvas_pos = (e) => {
    const rect = canvas.getBoundingClientRect()
    const scale = Number(pixel_size_input.value)
    return {
      x: (e.clientX - rect.left) / scale,
      y: (e.clientY - rect.top) / scale,
    }
  }

  const update_cursor = () => {
    if (state.hovered_slot_id || state.guide_hover || state.bag_hover || state.hovered_guide_arrow || state.hovered_shop_id || state.hovered_hole_close || state.hovered_help_btn) {
      canvas.style.cursor = "pointer"
      return
    }
    if (state.guide_open || state.hole_open) {
      canvas.style.cursor = "default"
      return
    }
    if (is_down) {
      canvas.style.cursor = "grabbing"
      return
    }
    if (
      state.moving_plant &&
      !state.is_panning &&
      !state.toolbar_hover &&
      !state.guide_hover &&
      !state.bag_hover &&
      !state.guide_open &&
      !state.hole_open &&
      !state.editing_sign_key
    ) {
      canvas.style.cursor = "none"
      return
    }
    if (
      state.selected_slot === "fish" &&
      !state.toolbar_hover &&
      !state.guide_hover &&
      !state.bag_hover &&
      !state.guide_open &&
      !state.hole_open &&
      !state.editing_sign_key
    ) {
      canvas.style.cursor = "none"
      return
    }
    if (state.selected_slot === "till" && (drag_harvesting || is_plant_harvestable(state.hovered_plant_key))) {
      canvas.style.cursor = get_scaled_outlined_cursor(state.till_img, 4, 20)
      return
    }
    if (is_plant_type(state.selected_slot) && (state.inventory[state.selected_slot] || 0) > 0) {
      const seed_img = state.plant_imgs[state.selected_slot] ? state.plant_imgs[state.selected_slot].seed : null
      if (seed_img && (drag_planting || (state.hover_tile && state.mouse_pos))) {
        const hit = drag_planting ? null : pick_tile(state.mouse_pos.x, state.mouse_pos.y)
        const on_dirt =
          drag_planting ||
          (hit && !hit.is_water && hit.block_type === "dirt" && hit.face === "top" && !is_solid(hit.col, hit.row, hit.y + 1))
        if (on_dirt) {
          canvas.style.cursor = get_scaled_outlined_cursor(seed_img, seed_img.width / 2, seed_img.height / 2)
          return
        }
      }
    }
    canvas.style.cursor = "grab"
  }

  let drag_harvesting = false
  let drag_planting = false
  const cursor_cache = new WeakMap()

  const get_scaled_outlined_cursor = (icon, hx, hy) => {
    const scale = Number(pixel_size_input.value)
    if (!icon) return "pointer"
    let by_scale = cursor_cache.get(icon)
    if (!by_scale) {
      by_scale = new Map()
      cursor_cache.set(icon, by_scale)
    }
    const cached = by_scale.get(scale)
    if (cached) return cached
    const cw = icon.width + 2
    const ch = icon.height + 2
    const base = document.createElement("canvas")
    base.width = cw
    base.height = ch
    const bctx = base.getContext("2d")
    bctx.imageSmoothingEnabled = false
    const mask = document.createElement("canvas")
    mask.width = icon.width
    mask.height = icon.height
    const mctx = mask.getContext("2d")
    mctx.drawImage(icon, 0, 0)
    mctx.globalCompositeOperation = "source-atop"
    mctx.fillStyle = "#000000"
    mctx.fillRect(0, 0, icon.width, icon.height)
    bctx.drawImage(mask, 0, 1)
    bctx.drawImage(mask, 2, 1)
    bctx.drawImage(mask, 1, 0)
    bctx.drawImage(mask, 1, 2)
    bctx.drawImage(icon, 1, 1)

    const w = cw * scale
    const h = ch * scale
    const off = document.createElement("canvas")
    off.width = w
    off.height = h
    const octx = off.getContext("2d")
    octx.imageSmoothingEnabled = false
    octx.drawImage(base, 0, 0, w, h)
    const val = `url("${off.toDataURL()}") ${Math.round((hx + 1) * scale)} ${Math.round((hy + 1) * scale)}, pointer`
    by_scale.set(scale, val)
    return val
  }

  const is_plant_harvestable = (key) => {
    if (!key || !state.plants.has(key)) return false
    return get_clover_info(key).stage >= 3
  }

  const refresh_hover = () => {
    if (!state.mouse_pos) return
    const next_hit = pick_tile(state.mouse_pos.x, state.mouse_pos.y)
    state.hover_tile = next_hit ? { col: next_hit.col, row: next_hit.row, y: next_hit.y, face: next_hit.face, is_water: next_hit.is_water } : null
    const key = next_hit ? `${next_hit.col},${next_hit.row},${next_hit.y}` : null
    state.hovered_sign_key = next_hit && next_hit.block_type === "sign" ? key : null
    state.hovered_hole_key = next_hit && next_hit.block_type === "hole" ? key : null
    state.hovered_plant_key = pick_plant(state.mouse_pos.x, state.mouse_pos.y)
    state.hovering_spawn_sign = Boolean(key && key === state.spawn_sign_key)
    update_cursor()
  }

  const get_clover_luck = () => get_clover_luck_bonus().luck_bonus

  const restore_moving_plant = () => {
    const mp = state.moving_plant
    if (!mp) return
    if (mp.kind === "water") {
      if (mp.was_placed) {
        state.placed_voxels.set(mp.key, "water")
      }
    } else {
      state.placed_voxels.set(mp.key, mp.plant.type)
      state.plants.set(mp.key, mp.plant)
      mp.plant.last_growth_at = Date.now()
    }
    state.moving_plant = null
    clear_voxel_cache()
    state.world_dirty = true
  }

  const use_move_box = (pos, hit) => {
    if (!state.moving_plant) {
      if ((state.inventory.move || 0) <= 0) return
      const pkey = pick_plant(pos.x, pos.y) || (hit && is_plant_type(hit.block_type) ? `${hit.col},${hit.row},${hit.y}` : null)
      if (pkey) {
        const plant = state.plants.get(pkey)
        if (!plant) return
        state.moving_plant = { kind: "plant", key: pkey, plant }
        state.placed_voxels.delete(pkey)
        state.plants.delete(pkey)
        if (state.hovered_plant_key === pkey) state.hovered_plant_key = null
        clear_voxel_cache()
        state.world_dirty = true
        refresh_hover()
        request_render()
        return
      }
      if (hit && hit.block_type === "water") {
        const wkey = `${hit.col},${hit.row},${hit.y}`
        state.placed_voxels.delete(wkey)
        state.moving_plant = { kind: "water", key: wkey, was_placed: true }
        clear_voxel_cache()
        state.world_dirty = true
        refresh_hover()
        request_render()
        return
      }
      const whit = pick_water_tile(pos.x, pos.y)
      if (!whit) return
      const wkey = `${whit.col},${whit.row},${whit.y}`
      // main water source stays infinite when scooped
      state.moving_plant = { kind: "water", key: wkey, was_placed: false }
      refresh_hover()
      request_render()
      return
    }
    if (state.moving_plant.kind === "water") {
      if (pick_water_tile(pos.x, pos.y)) {
        restore_moving_plant()
        refresh_hover()
        request_render()
        return
      }
      if (!hit || hit.is_water || hit.face !== "top") return
      const ty = hit.y + 1
      if (ty > max_y) return
      if (is_solid(hit.col, hit.row, ty)) return
      const tkey = `${hit.col},${hit.row},${ty}`
      if (tkey === state.moving_plant.key) {
        restore_moving_plant()
        refresh_hover()
        request_render()
        return
      }
      state.placed_voxels.set(tkey, "water")
      const col_key = `${hit.col},${hit.row}`
      const prev_max = state.col_max_y.get(col_key)
      if (prev_max === undefined || ty > prev_max) state.col_max_y.set(col_key, ty)
      state.moving_plant = null
      state.inventory.move = Math.max(0, (state.inventory.move || 0) - 1)
      bump_slot("move")
      if (state.selected_slot === "move") {
        state.selected_slot = null
        state.hover_tile = null
      }
      clear_voxel_cache()
      state.world_dirty = true
      refresh_hover()
      request_render()
      return
    }
    // place carried plant onto any empty dirt top and consume 1 moving box
    if (!hit || hit.is_water || hit.block_type !== "dirt" || hit.face !== "top") return
    const ty = hit.y + 1
    if (ty > max_y) return
    if (is_solid(hit.col, hit.row, ty)) return
    const tkey = `${hit.col},${hit.row},${ty}`
    if (tkey === state.moving_plant.key) {
      // putting it back on the same tile cancels cleanly without spending a box
      restore_moving_plant()
      refresh_hover()
      request_render()
      return
    }
    const plant = state.moving_plant.plant
    plant.last_growth_at = Date.now()
    state.placed_voxels.set(tkey, plant.type)
    state.plants.set(tkey, plant)
    const col_key = `${hit.col},${hit.row}`
    const prev_max = state.col_max_y.get(col_key)
    if (prev_max === undefined || ty > prev_max) state.col_max_y.set(col_key, ty)
    state.moving_plant = null
    state.inventory.move = Math.max(0, (state.inventory.move || 0) - 1)
    bump_slot("move")
    if (state.selected_slot === "move") {
      state.selected_slot = null
      state.hover_tile = null
    }
    clear_voxel_cache()
    state.world_dirty = true
    refresh_hover()
    request_render()
  }

  const place_block_at = (hit) => {
    const block_type = state.selected_slot
    if (!block_type || block_type === "till" || block_type === "dig" || block_type === "camera" || block_type === "fish" || block_type === "move") return
    if (state.inventory[block_type] <= 0) return

    // using a caught fish on a growing plant stacks up to 6 fertilize boosts (2 min each)
    if (state.fish_item_imgs[block_type]) {
      const pkey = state.mouse_pos ? pick_plant(state.mouse_pos.x, state.mouse_pos.y) : null
      const plant = pkey ? state.plants.get(pkey) : null
      if (!plant || (plant.last_stage || 0) >= 3) return
      const now = Date.now()
      const active = plant.fertilized_until && now < plant.fertilized_until
      const cur_stacks = active ? plant.fertilize_stacks || 1 : 0
      if (cur_stacks >= fertilize_config.max_stacks) return
      plant.fertilize_stacks = cur_stacks + 1
      plant.fertilized_until = (active ? plant.fertilized_until : now) + fertilize_config.duration_seconds * 1000
      const [pc, pr, py] = pkey.split(",").map(Number)
      spawn_rainbow_particles(pc, pr, py - 1, 8, true)
      state.inventory[block_type]--
      bump_slot(block_type)
      if (state.inventory[block_type] <= 0 && state.selected_slot === block_type) {
        state.selected_slot = null
        state.hover_tile = null
      }
      state.world_dirty = true
      request_render()
      return
    }

    // place lily pad directly onto open water surface
    if (block_type === "lilypad") {
      if (!state.mouse_pos) return
      const w_hit = pick_water_tile(state.mouse_pos.x, state.mouse_pos.y)
      if (!w_hit) return
      const col = w_hit.col
      const row = w_hit.row
      const lkey = `${col},${row},${water_level}`
      state.placed_voxels.set(lkey, "lilypad")
      const col_key = `${col},${row}`
      const prev_max = state.col_max_y.get(col_key)
      if (prev_max === undefined || water_level > prev_max) state.col_max_y.set(col_key, water_level)
      state.inventory.lilypad--
      bump_slot("lilypad")
      if (state.inventory.lilypad <= 0 && state.selected_slot === "lilypad") {
        state.selected_slot = null
        state.hover_tile = null
      }
      clear_voxel_cache()
      state.world_dirty = true
      refresh_hover()
      request_render()
      return
    }

    // planting any seed from plants.yaml on top of soil
    if (is_plant_type(block_type)) {
      if (hit.is_water || hit.block_type !== "dirt" || hit.face !== "top") return
      const ty = hit.y + 1
      if (ty > max_y) return
      if (is_solid(hit.col, hit.row, ty)) return
      const tkey = `${hit.col},${hit.row},${ty}`
      if (state.plants.has(tkey)) return
      // keep removed_voxels intact so harvesting doesnt restore dug terrain
      state.placed_voxels.set(tkey, block_type)
      clear_voxel_cache()
      const luck = get_clover_luck()
      const is_mythic = Math.random() < mythic_config.chance * (1 + luck)
      const now = Date.now()
      const tulip_hues = [0, 25, 70, 215, 275, 310, 335, -1]
      const flower_hue = block_type === "tulip" ? tulip_hues[Math.floor(Math.random() * tulip_hues.length)] : 0
      state.plants.set(tkey, {
        type: block_type,
        planted_at: now,
        growth_ms: 0,
        last_growth_at: now,
        grown_at: null,
        is_mythic,
        flower_hue,
      })
      const col_key = `${hit.col},${hit.row}`
      const prev_max = state.col_max_y.get(col_key)
      if (prev_max === undefined || ty > prev_max) {
        state.col_max_y.set(col_key, ty)
      }
      state.inventory[block_type]--
      state.world_dirty = true
      bump_slot(block_type)
      if (state.inventory[block_type] <= 0 && state.selected_slot === block_type) {
        state.selected_slot = "till"
        state.hover_tile = null
      }
      refresh_hover()
      request_render()
      return
    }

    // never allow modifying the coin hole block itself
    if (state.spawn_hole_key && `${hit.col},${hit.row},${hit.y}` === state.spawn_hole_key) return

    // placing grasstop onto dirt turns it into grass
    if (block_type === "grasstop") {
      if (hit.is_water || hit.block_type !== "dirt") return
      const key = `${hit.col},${hit.row},${hit.y}`
      spawn_break_particles(hit.col, hit.row, hit.y, "grass")
      if (state.tilled_voxels.has(key)) {
        state.tilled_voxels.delete(key)
      }
      // mark as placed so grass decor stays cleared
      state.placed_voxels.set(key, "grass")
      state.inventory.grasstop--
      state.world_dirty = true
      bump_slot("grasstop")
      if (state.inventory.grasstop <= 0 && state.selected_slot === "grasstop") {
        state.selected_slot = null
        state.hover_tile = null
      }
      state.last_tick_time = performance.now()
      refresh_hover()
      request_render()
      return
    }

    const is_odd = Math.abs(hit.row % 2) === 1
    const dx = is_odd ? 0 : -1
    let tc = hit.col
    let tr = hit.row
    let ty = hit.y
    const whit =
      state.mouse_pos && (hit.is_water || hit.y < water_level)
        ? pick_water_tile(state.mouse_pos.x, state.mouse_pos.y)
        : null
    if (whit) {
      tc = whit.col
      tr = whit.row
      ty = water_level
    } else if (hit.face === "top") {
      ty = hit.y + 1
    } else if (hit.face === "left") {
      tc = hit.col + dx
      tr = hit.row + 1
    } else if (hit.face === "right") {
      tc = hit.col + dx + 1
      tr = hit.row + 1
    }
    if (ty > max_y) return

    if (is_solid(tc, tr, ty)) return

    const tkey = `${tc},${tr},${ty}`
    state.removed_voxels.delete(tkey)
    state.placed_voxels.set(tkey, block_type)
    const col_key = `${tc},${tr}`
    const prev_max = state.col_max_y.get(col_key)
    if (prev_max === undefined || ty > prev_max) {
      state.col_max_y.set(col_key, ty)
    }
    state.inventory[block_type]--
    state.world_dirty = true
    bump_slot(block_type)
    if (block_type === "sign") {
      open_sign_modal(tkey)
    }
    if (state.inventory[block_type] <= 0 && state.selected_slot === block_type) {
      state.selected_slot = is_plant_type(block_type) ? "till" : null
      state.hover_tile = null
    }
    refresh_hover()
    request_render()
  }

  const harvest_plant_at = (col, row, y, is_till) => {
    const key = `${col},${row},${y}`
    const plant = state.plants.get(key)
    if (!plant) return false
    const info = get_clover_info(key)
    if (info.stage < 3) return false

    const def = plant_defs[plant.type] || { reward_fc: 10, reward_pc: 10, grow_seconds: 60, multi_harvest: false }
    state.discovered_plants.add(plant.type)
    const luck = get_clover_luck()
    const roll = (base, spread) => Math.max(1, Math.round(base * (1 + Math.min(1, Math.random() + luck * 0.15) * spread)))
    const mult = plant.is_mythic ? mythic_config.reward_mult : 1
    const fc = roll(def.reward_fc, reward_range.fishcoin) * mult
    const pc = roll(def.reward_pc, reward_range.plantcoin) * mult
    spawn_break_particles(col, row, y, "clover")
    if (plant.is_mythic) spawn_rainbow_particles(col, row, y - 1, 22, false)
    spawn_coin_drops(col, row, y, fc, pc)

    if (def.multi_harvest && is_till) {
      // reset multi-harvest plant back to stage 2
      const regrow_offset = def.grow_seconds * 1000 * (stage_split.s0 + stage_split.s1)
      const now = Date.now()
      plant.planted_at = now - regrow_offset
      plant.growth_ms = regrow_offset
      plant.last_growth_at = now
      plant.grown_at = null
      plant.last_stage = 2
      plant.stage_changed_at = now
    } else {
      state.placed_voxels.delete(key)
      state.plants.delete(key)
      clear_voxel_cache()
      if (key === state.hovered_plant_key) state.hovered_plant_key = null
      if (plant.type === "tree" || plant.type === "golden_tree") {
        const wood_key = plant.type === "golden_tree" ? "golden_wood" : "wood"
        const drop = 2 + Math.floor(Math.random() * 3)
        spawn_item_drops(col, row, y, wood_key, drop)
      } else if (def.multi_harvest) {
        state.inventory[plant.type] = (state.inventory[plant.type] || 0) + 1
        bump_slot(plant.type)
      }
    }

    state.world_dirty = true
    clear_voxel_cache()
    state.last_tick_time = performance.now()
    refresh_hover()
    request_render()
    return true
  }

  set_fishing_yank_handler((pkey) => {
    const plant = state.plants.get(pkey)
    if (!plant) return
    const [pc, pr, py] = pkey.split(",").map(Number)
    harvest_plant_at(pc, pr, py, false)
  })

  const dig_block_at = (hit) => {
    if (hit.is_water || hit.block_type === "water" || hit.y <= min_y) return
    if (state.spawn_hole_key && `${hit.col},${hit.row},${hit.y}` === state.spawn_hole_key) return
    if (is_plant_type(hit.block_type) && harvest_plant_at(hit.col, hit.row, hit.y, false)) {
      return
    }
    const key = `${hit.col},${hit.row},${hit.y}`
    spawn_break_particles(hit.col, hit.row, hit.y, hit.block_type)
    const dug_plant = state.plants.get(key)
    if (dug_plant && dug_plant.is_mythic) spawn_rainbow_particles(hit.col, hit.row, hit.y - 1, 14, false)
    if (state.placed_voxels.has(key)) {
      state.placed_voxels.delete(key)
    }
    if (key === state.spawn_sign_key) {
      state.spawn_sign_key = null
      state.hovering_spawn_sign = false
    }
    state.sign_texts.delete(key)
    if (key === state.hovered_sign_key) state.hovered_sign_key = null
    const natural_top = get_base_level(hit.col, hit.row) + (has_natural_rock(hit.col, hit.row) ? 1 : 0)
    if (hit.y <= natural_top) {
      state.removed_voxels.add(key)
    }
    state.tilled_voxels.delete(key)
    state.plants.delete(key)
    if (key === state.hovered_plant_key) state.hovered_plant_key = null
    const above_key = `${hit.col},${hit.row},${hit.y + 1}`
    const above_plant = state.plants.get(above_key)
    if (above_plant) {
      dig_block_at({ col: hit.col, row: hit.row, y: hit.y + 1, block_type: above_plant.type, is_water: false })
    }
    state.world_dirty = true
    if (hit.block_type === "grass") {
      state.inventory.dirt++
      state.inventory.grasstop++
      bump_slot("dirt")
      bump_slot("grasstop")
    } else if (hit.block_type === "ore") {
      // natural ore bursts into fishcoin and drops stone so you cant farm it forever
      const fc = 25 + Math.floor(Math.random() * 51)
      spawn_coin_drops(hit.col, hit.row, hit.y, fc, 0)
      state.inventory.stone++
      bump_slot("stone")
    } else if (is_plant_type(hit.block_type)) {
      state.inventory[hit.block_type] = (state.inventory[hit.block_type] || 0) + 1
      bump_slot(hit.block_type)
    } else {
      state.inventory[hit.block_type]++
      bump_slot(hit.block_type)
    }
    state.last_tick_time = performance.now()
    refresh_hover()
    request_render()
  }

  const take_screenshot = () => {
    render(true)
    canvas.toBlob(async (blob) => {
      if (blob && navigator.clipboard && window.ClipboardItem) {
        try {
          await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })])
        } catch (err) {
          console.error("clipboard copy failed", err)
        }
      }
    }, "image/png")
    state.flash_alpha = 0.85
    state.last_tick_time = performance.now()
    request_render()
  }

  const till_block_at = (hit) => {
    if (state.hovered_plant_key) {
      const [pc, pr, py] = state.hovered_plant_key.split(",").map(Number)
      if (harvest_plant_at(pc, pr, py, true)) return
    }
    if (hit.is_water || hit.block_type !== "grass") return
    if (state.spawn_hole_key && `${hit.col},${hit.row},${hit.y}` === state.spawn_hole_key) return
    const key = `${hit.col},${hit.row},${hit.y}`
    spawn_break_particles(hit.col, hit.row, hit.y, "grass")
    if (state.placed_voxels.get(key) === "grass") {
      state.placed_voxels.set(key, "dirt")
    } else {
      state.tilled_voxels.add(key)
    }
    state.inventory.grasstop++
    state.world_dirty = true
    bump_slot("grasstop")
    state.last_tick_time = performance.now()
    request_render()
  }

  canvas.addEventListener("contextmenu", (e) => {
    e.preventDefault()
  })

  canvas.addEventListener("mousedown", (e) => {
    if (state.editing_sign_key) {
      close_sign_modal(true)
      return
    }
    if (state.hole_open) {
      const pos = get_mouse_canvas_pos(e)
      const shop_arrows = get_shop_arrow_rects()
      if (
        shop_arrows.left &&
        pos.x >= shop_arrows.left.x &&
        pos.x <= shop_arrows.left.x + shop_arrows.left.w &&
        pos.y >= shop_arrows.left.y &&
        pos.y <= shop_arrows.left.y + shop_arrows.left.h
      ) {
        state.shop_page = Math.max(0, state.shop_page - 1)
        down_on_toolbar = true
        request_render()
        return
      }
      if (
        shop_arrows.right &&
        pos.x >= shop_arrows.right.x &&
        pos.x <= shop_arrows.right.x + shop_arrows.right.w &&
        pos.y >= shop_arrows.right.y &&
        pos.y <= shop_arrows.right.y + shop_arrows.right.h
      ) {
        state.shop_page = Math.min(get_shop_page_count() - 1, state.shop_page + 1)
        down_on_toolbar = true
        request_render()
        return
      }
      // ignore clicks where an inactive page arrow sits so it doesnt close the shop
      const arrow_slots = get_shop_arrow_slots()
      const in_rect = (r) => r && pos.x >= r.x && pos.x <= r.x + r.w && pos.y >= r.y && pos.y <= r.y + r.h
      if (in_rect(arrow_slots.left) || in_rect(arrow_slots.right)) {
        down_on_toolbar = true
        return
      }
      const help = get_hole_help_rect()
      if (help && pos.x >= help.x && pos.x <= help.x + help.w && pos.y >= help.y && pos.y <= help.y + help.h) {
        const clover_cost = plant_defs.clover ? plant_defs.clover.cost_pc : 5
        const prev_pc = state.coins.plantcoin || 0
        state.coins.plantcoin = Math.max(prev_pc, clover_cost)
        bump_coin("plantcoin", 1.4, Math.max(0, state.coins.plantcoin - prev_pc))
        set_hole_line("help", "i feel bad, here you go")
        state.hovered_help_btn = false
        down_on_toolbar = true
        request_render()
        return
      }
      const item = pick_shop_item(pos.x, pos.y)
      if (item) {
        clear_shop_hold()
        const bought = buy_shop_item(item)
        if (bought) {
          // terraria-style hold to rapid-buy after a short pause
          shop_hold_timer = setTimeout(() => {
            shop_hold_timer = null
            shop_repeat_timer = setInterval(() => {
              const live = get_shop_layout().items.find((i) => i.id === item.id) || item
              if (!buy_shop_item(live)) clear_shop_hold()
            }, 80)
          }, 450)
        }
        down_on_toolbar = true
        return
      }
      state.hole_open = false
      state.hovered_shop_id = null
      down_on_toolbar = true
      request_render()
      return
    }
    const pos = get_mouse_canvas_pos(e)
    if (pick_bag_button(pos.x, pos.y) && !state.guide_open) {
      down_on_toolbar = true
      state.bag_open = !state.bag_open
      state.hovered_bag_id = null
      bag_picked_toolbar = false
      if (state.bag_open) {
        state.hover_tile = null
        state.hovering_spawn_sign = false
      }
      request_render()
      return
    }

    if (state.bag_open) {
      const slot_id = pick_toolbar_slot(pos.x, pos.y)
      if (slot_id) {
        state.selected_slot = state.selected_slot === slot_id ? null : slot_id
        bag_picked_toolbar = true
        down_on_toolbar = true
        request_render()
        return
      }
      const layout = get_bag_layout()
      const hit_item = layout.items.find(
        (it) => pos.x >= it.x && pos.x <= it.x + it.w && pos.y >= it.y && pos.y <= it.y + it.h
      )
      if (hit_item) {
        const visible = get_visible_toolbar_slots()
        const selected_entry = state.selected_slot ? visible.find((s) => s.id === state.selected_slot) : null
        let target_id = null
        if (bag_picked_toolbar && selected_entry) {
          target_id = selected_entry.id
        } else if (selected_entry && selected_entry.is_block) {
          target_id = selected_entry.id
        } else {
          // skip tools on quick-replace so we never accidentally swap a tool into the bag
          const last_non_tool = [...visible].reverse().find((s) => s.is_block)
          target_id = last_non_tool ? last_non_tool.id : visible[visible.length - 1]?.id || null
        }
        if (target_id) {
          const idx_a = toolbar_slots.findIndex((s) => s.id === hit_item.id)
          const idx_b = toolbar_slots.findIndex((s) => s.id === target_id)
          if (idx_a !== -1 && idx_b !== -1 && idx_a !== idx_b) {
            const tmp = toolbar_slots[idx_a]
            toolbar_slots[idx_a] = toolbar_slots[idx_b]
            toolbar_slots[idx_b] = tmp
          }
        }
        state.selected_slot = hit_item.id
        // quick-close when user went straight into the bag without picking a toolbar slot first
        if (!bag_picked_toolbar) {
          state.bag_open = false
          state.hovered_bag_id = null
        }
        down_on_toolbar = true
        request_render()
        return
      }
      state.bag_open = false
      state.hovered_bag_id = null
      down_on_toolbar = true
      request_render()
      return
    }

    if (pick_guide_button(pos.x, pos.y)) {
      down_on_toolbar = true
      state.guide_open = !state.guide_open
      if (state.guide_open) {
        state.hover_tile = null
        state.hovering_spawn_sign = false
      }
      request_render()
      return
    }

    if (state.guide_open) {
      const arrows = get_guide_arrow_rects()
      if (
        arrows.left &&
        pos.x >= arrows.left.x &&
        pos.x <= arrows.left.x + arrows.left.w &&
        pos.y >= arrows.left.y &&
        pos.y <= arrows.left.y + arrows.left.h
      ) {
        state.guide_page = Math.max(0, state.guide_page - 1)
        down_on_toolbar = true
        request_render()
        return
      }
      if (
        arrows.right &&
        pos.x >= arrows.right.x &&
        pos.x <= arrows.right.x + arrows.right.w &&
        pos.y >= arrows.right.y &&
        pos.y <= arrows.right.y + arrows.right.h
      ) {
        state.guide_page = Math.min(get_guide_spread_count() - 1, state.guide_page + 1)
        down_on_toolbar = true
        request_render()
        return
      }

      // click outside the open book closes it
      if (state.book_ui_img) {
        const bx = Math.round((view_w - state.book_ui_img.width) / 2)
        const by = Math.round((view_h - state.book_ui_img.height) / 2)
        const extra_h = state.pagearrow_img ? state.pagearrow_img.height + 8 : 0
        const inside =
          pos.x >= bx &&
          pos.x <= bx + state.book_ui_img.width &&
          pos.y >= by &&
          pos.y <= by + state.book_ui_img.height + extra_h
        if (!inside) {
          state.guide_open = false
          down_on_toolbar = true
          request_render()
        }
      }
      return
    }

    const slot_id = pick_toolbar_slot(pos.x, pos.y)
    if (slot_id) {
      down_on_toolbar = true
      state.selected_slot = state.selected_slot === slot_id ? null : slot_id
      if (state.selected_slot !== "move" && state.moving_plant) restore_moving_plant()
      if (!state.selected_slot) state.hover_tile = null
      request_render()
      return
    }

    if (e.button === 0 && state.selected_slot === "till") {
      const pkey = pick_plant(pos.x, pos.y)
      if (is_plant_harvestable(pkey)) {
        const [pc, pr, py] = pkey.split(",").map(Number)
        drag_harvesting = true
        down_on_toolbar = false
        is_down = false
        moved = false
        hold_broke = false
        clear_hold_timer()
        harvest_plant_at(pc, pr, py, true)
        update_cursor()
        return
      }
    }

    if (e.button === 0 && is_plant_type(state.selected_slot) && (state.inventory[state.selected_slot] || 0) > 0) {
      const hit = pick_tile(pos.x, pos.y)
      if (hit && !hit.is_water && hit.block_type === "dirt" && hit.face === "top" && !is_solid(hit.col, hit.row, hit.y + 1)) {
        drag_planting = true
        down_on_toolbar = false
        is_down = false
        moved = false
        hold_broke = false
        clear_hold_timer()
        place_block_at(hit)
        if ((state.inventory[state.selected_slot] || 0) <= 0 || !is_plant_type(state.selected_slot)) {
          drag_planting = false
        }
        return
      }
    }

    down_on_toolbar = false
    is_down = true
    moved = false
    hold_broke = false
    down_x = e.clientX
    down_y = e.clientY
    last_x = e.clientX
    last_y = e.clientY
    clear_hold_timer()
    update_cursor()

    const slot = toolbar_slots.find((s) => s.id === state.selected_slot)
    if (e.button === 0 && slot && slot.is_block && slot.id !== "move" && !is_plant_type(slot.id)) {
      hold_timer = setTimeout(() => {
        hold_timer = null
        if (!is_down || moved) return
        const hit = pick_tile(pos.x, pos.y)
        if (hit) {
          hold_broke = true
          dig_block_at(hit)
        }
      }, hold_break_ms)
    }
  })

  canvas.addEventListener("mouseleave", () => {
    clear_hold_timer()
    if (!state.hover_tile && !state.mouse_pos && !state.toolbar_hover && !state.hovering_spawn_sign && !state.hovered_sign_key && !state.hovered_hole_key && !state.hovered_coin_id && !state.guide_hover && !state.bag_hover) return
    state.hover_tile = null
    if (state.selected_slot !== "fish") state.mouse_pos = null
    state.toolbar_hover = false
    state.hovered_slot_id = null
    state.hovered_coin_id = null
    state.hovered_sign_key = null
    state.hovered_hole_key = null
    state.guide_hover = false
    state.bag_hover = false
    state.hovering_spawn_sign = false
    request_render()
  })

  window.addEventListener("mousemove", (e) => {
    if (state.editing_sign_key) return
    if (is_down) {
      if (!moved && Math.hypot(e.clientX - down_x, e.clientY - down_y) > drag_threshold) {
        moved = true
        clear_hold_timer()
        canvas.classList.add("dragging")
        state.hover_tile = null
      }
      if (moved) {
        state.is_panning = true
        state.mouse_pos = get_mouse_canvas_pos(e)
        update_cursor()
        const scale = Number(pixel_size_input.value)
        state.cam_x = Math.max(-world_radius, Math.min(world_radius, state.cam_x - (e.clientX - last_x) / scale))
        state.cam_y = Math.max(-world_radius, Math.min(world_radius, state.cam_y - (e.clientY - last_y) / scale))
        last_x = e.clientX
        last_y = e.clientY
        request_render()
        return
      }
    }

    if (state.selected_slot === "till" && state.has_super_till && !state.hole_open && !state.guide_open && !state.bag_open) {
      const hit = pick_tile(pos.x, pos.y)
      if (hit && !hit.is_water && (hit.block_type === "grass" || (hit.block_type === "dirt" && !state.tilled_voxels.has(`${hit.col},${hit.row},${hit.y}`)))) {
        drag_harvesting = true
        down_on_toolbar = false
        is_down = false
        moved = false
        hold_broke = false
        clear_hold_timer()
        till_block_at(hit)
        return
      }
    }

    if (drag_harvesting) {
      state.mouse_pos = get_mouse_canvas_pos(e)
      const pkey = pick_plant(state.mouse_pos.x, state.mouse_pos.y)
      if (is_plant_harvestable(pkey)) {
        const [pc, pr, py] = pkey.split(",").map(Number)
        harvest_plant_at(pc, pr, py, true)
      } else if (state.selected_slot === "till" && state.has_super_till) {
        const hit = pick_tile(state.mouse_pos.x, state.mouse_pos.y)
        if (hit && !hit.is_water && (hit.block_type === "grass" || (hit.block_type === "dirt" && !state.tilled_voxels.has(`${hit.col},${hit.row},${hit.y}`)))) {
          till_block_at(hit)
        }
      }
      refresh_hover()
      request_render()
      return
    }

    if (drag_planting) {
      state.mouse_pos = get_mouse_canvas_pos(e)
      if (is_plant_type(state.selected_slot) && (state.inventory[state.selected_slot] || 0) > 0) {
        const hit = pick_tile(state.mouse_pos.x, state.mouse_pos.y)
        if (hit && !hit.is_water && hit.block_type === "dirt" && hit.face === "top" && !is_solid(hit.col, hit.row, hit.y + 1)) {
          place_block_at(hit)
        }
      }
      if (!is_plant_type(state.selected_slot) || (state.inventory[state.selected_slot] || 0) <= 0) {
        drag_planting = false
      }
      refresh_hover()
      request_render()
      return
    }

    if (grid_hidden_after_pan) {
      if (Math.hypot(e.clientX - release_x, e.clientY - release_y) < grid_reveal_distance) {
        return
      }
      grid_hidden_after_pan = false
    }

    state.mouse_pos = get_mouse_canvas_pos(e)
    state.guide_hover = pick_guide_button(state.mouse_pos.x, state.mouse_pos.y)
    state.hovered_shop_id = null
    if (state.hole_open) {
      const r = get_hole_close_rect()
      const hit_close =
        r &&
        state.mouse_pos.x >= r.x &&
        state.mouse_pos.x <= r.x + r.w &&
        state.mouse_pos.y >= r.y &&
        state.mouse_pos.y <= r.y + r.h
      state.hovered_hole_close = Boolean(hit_close)
      const help = get_hole_help_rect()
      state.hovered_help_btn = Boolean(
        !hit_close &&
        help &&
        state.mouse_pos.x >= help.x &&
        state.mouse_pos.x <= help.x + help.w &&
        state.mouse_pos.y >= help.y &&
        state.mouse_pos.y <= help.y + help.h
      )
      const shop_arrows = get_shop_arrow_rects()
      state.hovered_shop_arrow = null
      if (
        !hit_close &&
        shop_arrows.left &&
        state.mouse_pos.x >= shop_arrows.left.x &&
        state.mouse_pos.x <= shop_arrows.left.x + shop_arrows.left.w &&
        state.mouse_pos.y >= shop_arrows.left.y &&
        state.mouse_pos.y <= shop_arrows.left.y + shop_arrows.left.h
      ) {
        state.hovered_shop_arrow = "left"
      } else if (
        !hit_close &&
        shop_arrows.right &&
        state.mouse_pos.x >= shop_arrows.right.x &&
        state.mouse_pos.x <= shop_arrows.right.x + shop_arrows.right.w &&
        state.mouse_pos.y >= shop_arrows.right.y &&
        state.mouse_pos.y <= shop_arrows.right.y + shop_arrows.right.h
      ) {
        state.hovered_shop_arrow = "right"
      }
      const item =
        hit_close || state.hovered_help_btn || state.hovered_shop_arrow
          ? null
          : pick_shop_item(state.mouse_pos.x, state.mouse_pos.y)
      state.hovered_shop_id = item ? item.id : null
      update_cursor()
      request_render()
      return
    }
    state.hovered_hole_close = false
    state.hovered_help_btn = false
    state.hovered_bag_id = null
    if (state.bag_open) {
      const layout = get_bag_layout()
      const hit_item = layout.items.find(
        (it) =>
          state.mouse_pos.x >= it.x &&
          state.mouse_pos.x <= it.x + it.w &&
          state.mouse_pos.y >= it.y &&
          state.mouse_pos.y <= it.y + it.h
      )
      state.hovered_bag_id = hit_item ? hit_item.id : null
      update_cursor()
      request_render()
      return
    }
    state.bag_hover = state.guide_open ? false : pick_bag_button(state.mouse_pos.x, state.mouse_pos.y)
    state.hovered_guide_arrow = null
    if (state.guide_open) {
      const arrows = get_guide_arrow_rects()
      if (
        arrows.left &&
        state.mouse_pos.x >= arrows.left.x &&
        state.mouse_pos.x <= arrows.left.x + arrows.left.w &&
        state.mouse_pos.y >= arrows.left.y &&
        state.mouse_pos.y <= arrows.left.y + arrows.left.h
      ) {
        state.hovered_guide_arrow = "left"
      } else if (
        arrows.right &&
        state.mouse_pos.x >= arrows.right.x &&
        state.mouse_pos.x <= arrows.right.x + arrows.right.w &&
        state.mouse_pos.y >= arrows.right.y &&
        state.mouse_pos.y <= arrows.right.y + arrows.right.h
      ) {
        state.hovered_guide_arrow = "right"
      }
    }
    state.hovered_coin_id = state.guide_open ? null : pick_coin_counter(state.mouse_pos.x, state.mouse_pos.y)
    if (state.guide_open || state.hole_open || state.guide_hover || state.bag_hover || state.hovered_coin_id) {
      if (state.hover_tile) state.hover_tile = null
      state.hovering_spawn_sign = false
      state.hovered_slot_id = null
      state.toolbar_hover = false
      update_cursor()
      request_render()
      return
    }
    const hovered_slot = pick_toolbar_slot(state.mouse_pos.x, state.mouse_pos.y)
    state.toolbar_hover = Boolean(hovered_slot)
    state.hovered_slot_id = hovered_slot
    if (hovered_slot) {
      if (state.hover_tile) state.hover_tile = null
      state.hovering_spawn_sign = false
      update_cursor()
      request_render()
      return
    }
    const hit = pick_tile(state.mouse_pos.x, state.mouse_pos.y)
    state.hover_tile = hit ? { col: hit.col, row: hit.row, y: hit.y, face: hit.face, is_water: hit.is_water } : null
    const hit_key = hit ? `${hit.col},${hit.row},${hit.y}` : null
    state.hovered_sign_key = hit && hit.block_type === "sign" ? hit_key : null
    state.hovered_hole_key = hit && hit.block_type === "hole" ? hit_key : null
    state.hovered_plant_key = pick_plant(state.mouse_pos.x, state.mouse_pos.y)
    state.hovering_spawn_sign = Boolean(hit_key && hit_key === state.spawn_sign_key)
    update_cursor()
    request_render()
  })

  window.addEventListener("mouseup", (e) => {
    clear_shop_hold()
    if (state.editing_sign_key) return
    clear_hold_timer()
    if (drag_harvesting) {
      drag_harvesting = false
      update_cursor()
      return
    }
    if (drag_planting) {
      drag_planting = false
      update_cursor()
      return
    }
    if (down_on_toolbar) {
      down_on_toolbar = false
      return
    }
    if (!is_down) return
    is_down = false

    if (moved) {
      state.is_panning = false
      state.mouse_pos = get_mouse_canvas_pos(e)
      canvas.classList.remove("dragging")
      grid_hidden_after_pan = true
      release_x = e.clientX
      release_y = e.clientY
      state.hover_tile = null
      update_cursor()
      request_render()
      return
    }

    update_cursor()

    if (hold_broke) {
      hold_broke = false
      return
    }

    if (state.selected_slot === "camera") {
      if (e.button === 0) take_screenshot()
      return
    }
    if (state.selected_slot === "move") {
      if (e.button === 0) {
        const mpos = get_mouse_canvas_pos(e)
        state.mouse_pos = mpos
        use_move_box(mpos, pick_tile(mpos.x, mpos.y))
      }
      return
    }
    if (state.selected_slot === "fish") {
      if (e.button === 0) {
        const fpos = get_mouse_canvas_pos(e)
        state.mouse_pos = fpos
        toggle_fishing_cast(fpos.x, fpos.y)
        request_render()
      }
      return
    }

    const pos = get_mouse_canvas_pos(e)
    state.mouse_pos = pos
    const hit = pick_tile(pos.x, pos.y)
    if (grid_hidden_after_pan) {
      grid_hidden_after_pan = false
      state.hover_tile = hit ? { col: hit.col, row: hit.row, y: hit.y, face: hit.face, is_water: hit.is_water } : null
      request_render()
    }
    if (!hit || e.button !== 0) return

    if (hit.block_type === "hole") {
      state.hole_open = true
      state.hole_shop_alpha = 0
      state.shop_page = 0
      state.hovered_shop_arrow = null
      set_hole_line("greetings", "get your seed here")
      state.hover_tile = null
      state.hovered_hole_key = null
      request_render()
      return
    }

    if (!state.selected_slot) return

    if (state.selected_slot === "dig") {
      const pkey = pick_plant(pos.x, pos.y)
      if (pkey) {
        const plant = state.plants.get(pkey)
        if (plant) {
          const [pc, pr, py] = pkey.split(",").map(Number)
          dig_block_at({ col: pc, row: pr, y: py, block_type: plant.type, is_water: false })
          return
        }
      }
      dig_block_at(hit)
    } else if (state.selected_slot === "till") {
      till_block_at(hit)
    } else {
      place_block_at(hit)
    }
  })
}

// --------------------
// version label
async function load_version() {
  const el = document.getElementById("version_label")
  const list_el = document.getElementById("changelog_list")
  const [readme_r, ver_r, log_r] = await Promise.allSettled([
    fetch("./readme.md", { cache: "no-store" }),
    fetch("./assets/text/version.txt", { cache: "no-store" }),
    fetch("./assets/text/changelog.txt", { cache: "no-store" }),
  ])
  let base_ver = ""
  if (readme_r.status === "fulfilled" && readme_r.value.ok) {
    const text = await readme_r.value.text()
    const match = text.match(/^version:\s*(.+)$/im)
    if (match) base_ver = match[1].trim()
  }
  const commit_num =
    ver_r.status === "fulfilled" && ver_r.value.ok
      ? parseInt((await ver_r.value.text()).trim(), 10)
      : NaN
  if (el) {
    if (base_ver && !Number.isNaN(commit_num)) el.textContent = `${base_ver} (alpha ${commit_num})`
    else if (base_ver) el.textContent = base_ver
    else if (!Number.isNaN(commit_num)) el.textContent = `alpha ${commit_num}`
  }
  if (list_el && log_r.status === "fulfilled" && log_r.value.ok) {
    const lines = (await log_r.value.text()).split(/\r?\n/).filter((l) => l.trim().length > 0)
    const total = !Number.isNaN(commit_num) ? commit_num : lines.length
    list_el.innerHTML = ""
    lines.slice(0, 5).forEach((line, i) => {
      const msg = line.replace(/^\S+\s+\S+\s+/, "")
      const row = document.createElement("div")
      row.className = "changelog_item"
      row.textContent = `alpha ${total - i} ${msg}`
      list_el.appendChild(row)
    })
  }
}

// --------------------
// controls minimize toggle
const controls_panel = document.querySelector(".controls")
const controls_toggle = document.getElementById("controls_toggle")
if (controls_panel && controls_toggle) {
  controls_toggle.addEventListener("click", () => {
    const is_min = controls_panel.classList.toggle("minimized")
    controls_toggle.textContent = is_min ? "+" : "-"
  })
}

load_version()
start()
