import {
  bump_coin,
  bump_slot,
  canvas,
  copy_perf_btn,
  half_tile_h,
  hotbar_slots,
  min_y,
  pixel_size_input,
  pixel_size_label,
  plant_defs,
  reward_range,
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
import { spawn_break_particles, spawn_coin_drops } from "./particles.js"
import {
  get_bag_button_rect,
  get_guide_arrow_rects,
  get_guide_button_rect,
  get_guide_spread_count,
  get_hole_close_rect,
  get_hole_help_rect,
  get_hotbar_layout,
  get_shop_layout,
  pick_coin_counter,
  render,
  request_render,
} from "./render.js"
import { get_base_level, get_clover_info, has_natural_rock, is_solid, pick_plant, pick_tile, tile_to_screen } from "./world.js"

// assets --------------------
function load_image(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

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
  state.spawn_sign_key = null
  state.spawn_hole_key = null
  state.hovering_spawn_sign = false
  state.inventory.sprout = 1
  state.inventory.grasstop = 0
  state.inventory.dirt = 0
  state.inventory.sand = 0
  state.inventory.stone = 0
  state.inventory.rock = 0
  state.inventory.sign = 0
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

function pick_hotbar_slot(mx, my) {
  const layout = get_hotbar_layout()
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

function parse_plants_yaml(text) {
  let section = null
  let current_id = null
  for (const raw_line of text.replace(/\r/g, "").split("\n")) {
    if (!raw_line.trim() || raw_line.trim().startsWith("#")) continue
    const indent = raw_line.search(/\S/)
    const trimmed = raw_line.trim()
    const colon = trimmed.indexOf(":")
    if (colon === -1) continue
    const k = trimmed.slice(0, colon).trim()
    const v = trimmed.slice(colon + 1).trim()

    if (indent === 0) {
      section = k
      current_id = null
    } else if (section === "stage_split" && indent === 2) {
      const num = Number(v)
      if (k === "0_to_1" && !Number.isNaN(num)) stage_split.s0 = num
      else if (k === "1_to_2" && !Number.isNaN(num)) stage_split.s1 = num
      else if (k === "2_to_3" && !Number.isNaN(num)) stage_split.s2 = num
    } else if (section === "reward_range" && indent === 2) {
      const num = Number(v)
      if (k === "fishcoin" && !Number.isNaN(num)) reward_range.fishcoin = num
      else if (k === "plantcoin" && !Number.isNaN(num)) reward_range.plantcoin = num
    } else if (section === "plants" && indent === 2) {
      current_id = k
      plant_defs[current_id] = { id: current_id }
    } else if (section === "plants" && indent === 4 && current_id) {
      if (v === "true") plant_defs[current_id][k] = true
      else if (v === "false") plant_defs[current_id][k] = false
      else if (v !== "" && !Number.isNaN(Number(v))) plant_defs[current_id][k] = Number(v)
      else plant_defs[current_id][k] = v
    }
  }
}

function parse_hole_man_yaml(text) {
  const result = { greetings: [], cant_afford: [], bought: [], help: [] }
  let section = null
  for (const raw_line of text.replace(/\r/g, "").split("\n")) {
    const trimmed = raw_line.trim()
    if (!trimmed || trimmed.startsWith("#")) continue
    if (trimmed.endsWith(":")) {
      const key = trimmed.slice(0, -1).trim()
      if (result[key]) section = key
    } else if (trimmed.startsWith("- ") && section) {
      result[section].push(trimmed.slice(2).trim())
    }
  }
  return result
}

function set_hole_line(category, fallback) {
  const pool = state.hole_dialogue[category]
  const list = pool && pool.length > 0 ? pool : [fallback]
  state.hole_current_line = list[Math.floor(Math.random() * list.length)]
  state.hole_typed_chars = 0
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
    document.fonts.load('16px "BetterPixels"').catch(() => null),
  ])
  if (loaded_plants_yaml) parse_plants_yaml(loaded_plants_yaml)

  // auto-load seed + 4 stage sprites for every plant defined in plants.yaml
  const plant_ids = Object.keys(plant_defs)
  await Promise.all(
    plant_ids.map(async (id) => {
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

  state.tile_img = loaded_tile
  state.dirt_img = loaded_dirt
  state.sand_img = loaded_sand
  state.stone_img = loaded_stone
  state.rock_img = loaded_rock
  state.sign_img = loaded_sign
  state.hole_img = loaded_hole
  state.water_img = loaded_water
  state.dig_img = loaded_dig
  state.till_img = loaded_till
  state.camera_img = loaded_camera
  state.grasstop_img = loaded_grasstop
  state.sprout_img = state.plant_imgs.clover ? state.plant_imgs.clover.seed : loaded_sprout
  state.clover_imgs = state.plant_imgs.clover
    ? state.plant_imgs.clover.stages
    : [loaded_clover_1, loaded_clover_2, loaded_clover_3, loaded_clover_4]
  state.fishcoin_img = loaded_fishcoin
  state.plantcoin_img = loaded_plantcoin
  state.guidebook_img = loaded_guidebook
  state.bag_img = loaded_bag
  state.nope_img = loaded_nope
  state.book_ui_img = loaded_book_ui
  state.pagearrow_img = loaded_pagearrow
  state.decor_grass_imgs = [loaded_decor_1, loaded_decor_2]
  state.welcome_text = loaded_welcome
  state.guide_text = loaded_guide
  state.hole_dialogue = loaded_hole_man
    ? parse_hole_man_yaml(loaded_hole_man)
    : { greetings: ["get your seed here"], cant_afford: ["not enough plantcoin"], bought: ["enjoy!"] }
  build_map()
  update_pixel_size()
  render()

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

  window.addEventListener("keydown", (e) => {
    if (state.editing_sign_key) return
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
    const slot = hotbar_slots.find((s) => s.key === e.key)
    if (!slot) return
    if (slot.is_block && (state.inventory[slot.id] || 0) <= 0) return
    state.selected_slot = state.selected_slot === slot.id ? null : slot.id
    if (!state.selected_slot) state.hover_tile = null
    request_render()
  })

  // drag anywhere to pan camera, click to use active hotbar slot
  // dig: left click breaks
  // till: left click tills
  // camera: left click takes screenshot
  // block slot: left click places, hold briefly to break
  let is_down = false
  let moved = false
  let hold_broke = false
  let hold_timer = null
  let down_on_hotbar = false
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
    canvas.style.cursor = "grab"
  }

  const refresh_hover = () => {
    if (!state.mouse_pos) return
    const next_hit = pick_tile(state.mouse_pos.x, state.mouse_pos.y)
    state.hover_tile = next_hit ? { col: next_hit.col, row: next_hit.row, y: next_hit.y } : null
    const key = next_hit ? `${next_hit.col},${next_hit.row},${next_hit.y}` : null
    state.hovered_sign_key = next_hit && next_hit.block_type === "sign" ? key : null
    state.hovered_hole_key = next_hit && next_hit.block_type === "hole" ? key : null
    state.hovered_plant_key = pick_plant(state.mouse_pos.x, state.mouse_pos.y)
    state.hovering_spawn_sign = Boolean(key && key === state.spawn_sign_key)
    update_cursor()
  }

  const place_block_at = (hit) => {
    const block_type = state.selected_slot
    if (!block_type || block_type === "till" || block_type === "dig" || block_type === "camera") return
    if (state.inventory[block_type] <= 0) return

    // planting fishcoin clover seed on top of soil places fishcoin_clover_1
    if (block_type === "sprout") {
      if (hit.is_water || hit.block_type !== "dirt" || hit.face !== "top") return
      const ty = hit.y + 1
      if (is_solid(hit.col, hit.row, ty)) return
      const tkey = `${hit.col},${hit.row},${ty}`
      state.removed_voxels.delete(tkey)
      state.placed_voxels.set(tkey, "clover")
      state.plants.set(tkey, { type: "clover", planted_at: Date.now() })
      const col_key = `${hit.col},${hit.row}`
      const prev_max = state.col_max_y.get(col_key)
      if (prev_max === undefined || ty > prev_max) {
        state.col_max_y.set(col_key, ty)
      }
      state.inventory.sprout--
      state.world_dirty = true
      bump_slot("sprout")
      if (state.inventory.sprout <= 0 && state.selected_slot === "sprout") {
        state.selected_slot = "till"
        state.hover_tile = null
      }
      refresh_hover()
      request_render()
      return
    }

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
    if (hit.face === "top") {
      ty = hit.y + 1
    } else if (hit.face === "left") {
      tc = hit.col + dx
      tr = hit.row + 1
    } else if (hit.face === "right") {
      tc = hit.col + dx + 1
      tr = hit.row + 1
    }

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
      state.selected_slot = block_type === "clover" || block_type === "sprout" ? "till" : null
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
    const roll = (base, spread) => Math.max(1, Math.round(base * (1 + (Math.random() * 2 - 1) * spread)))
    const fc = roll(def.reward_fc, reward_range.fishcoin)
    const pc = roll(def.reward_pc, reward_range.plantcoin)
    spawn_break_particles(col, row, y, "clover")
    spawn_coin_drops(col, row, y, fc, pc)

    if (def.multi_harvest && is_till) {
      // reset multi-harvest plant back to stage 2
      const regrow_offset = def.grow_seconds * 1000 * (stage_split.s0 + stage_split.s1)
      plant.planted_at = Date.now() - regrow_offset
      plant.last_stage = 2
      plant.stage_changed_at = Date.now()
    } else {
      state.placed_voxels.delete(key)
      state.plants.delete(key)
      if (key === state.hovered_plant_key) state.hovered_plant_key = null
      if (def.multi_harvest) {
        state.inventory.sprout++
        bump_slot("sprout")
      }
    }

    state.world_dirty = true
    state.last_tick_time = performance.now()
    refresh_hover()
    request_render()
    return true
  }

  const dig_block_at = (hit) => {
    if (hit.is_water || hit.y <= min_y) return
    if (hit.block_type === "clover" && harvest_plant_at(hit.col, hit.row, hit.y, false)) {
      return
    }
    const key = `${hit.col},${hit.row},${hit.y}`
    spawn_break_particles(hit.col, hit.row, hit.y, hit.block_type)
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
    state.world_dirty = true
    if (hit.block_type === "grass") {
      state.inventory.dirt++
      state.inventory.grasstop++
      bump_slot("dirt")
      bump_slot("grasstop")
    } else if (hit.block_type === "clover") {
      state.inventory.sprout++
      bump_slot("sprout")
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
      const help = get_hole_help_rect()
      if (help && pos.x >= help.x && pos.x <= help.x + help.w && pos.y >= help.y && pos.y <= help.y + help.h) {
        const clover_cost = plant_defs.clover ? plant_defs.clover.cost_pc : 5
        state.coins.plantcoin = Math.max(state.coins.plantcoin || 0, clover_cost)
        bump_coin("plantcoin")
        set_hole_line("help", "i feel bad, here you go")
        state.hovered_help_btn = false
        down_on_hotbar = true
        request_render()
        return
      }
      const item = pick_shop_item(pos.x, pos.y)
      if (item) {
        if ((state.coins.plantcoin || 0) < item.def.cost_pc) {
          set_hole_line("cant_afford", "not enough plantcoin")
        } else {
          state.coins.plantcoin -= item.def.cost_pc
          bump_coin("plantcoin")
          const inv_key = item.id === "clover" ? "sprout" : item.id
          state.inventory[inv_key] = (state.inventory[inv_key] || 0) + 1
          bump_slot(inv_key)
          set_hole_line("bought", "enjoy your seed!")
        }
        down_on_hotbar = true
        request_render()
        return
      }
      state.hole_open = false
      state.hovered_shop_id = null
      down_on_hotbar = true
      request_render()
      return
    }
    const pos = get_mouse_canvas_pos(e)
    if (pick_guide_button(pos.x, pos.y)) {
      down_on_hotbar = true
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
        down_on_hotbar = true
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
        down_on_hotbar = true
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
          down_on_hotbar = true
          request_render()
        }
      }
      return
    }

    const slot_id = pick_hotbar_slot(pos.x, pos.y)
    if (slot_id) {
      down_on_hotbar = true
      state.selected_slot = state.selected_slot === slot_id ? null : slot_id
      if (!state.selected_slot) state.hover_tile = null
      request_render()
      return
    }

    down_on_hotbar = false
    is_down = true
    moved = false
    hold_broke = false
    down_x = e.clientX
    down_y = e.clientY
    last_x = e.clientX
    last_y = e.clientY
    clear_hold_timer()
    update_cursor()

    const slot = hotbar_slots.find((s) => s.id === state.selected_slot)
    if (e.button === 0 && slot && slot.is_block) {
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
    if (!state.hover_tile && !state.mouse_pos && !state.hotbar_hover && !state.hovering_spawn_sign && !state.hovered_sign_key && !state.hovered_hole_key && !state.hovered_coin_id && !state.guide_hover && !state.bag_hover) return
    state.hover_tile = null
    state.mouse_pos = null
    state.hotbar_hover = false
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
      const item = hit_close || state.hovered_help_btn ? null : pick_shop_item(state.mouse_pos.x, state.mouse_pos.y)
      state.hovered_shop_id = item ? item.id : null
      update_cursor()
      request_render()
      return
    }
    state.hovered_hole_close = false
    state.hovered_help_btn = false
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
      state.hotbar_hover = false
      update_cursor()
      request_render()
      return
    }
    const hovered_slot = pick_hotbar_slot(state.mouse_pos.x, state.mouse_pos.y)
    state.hotbar_hover = Boolean(hovered_slot)
    state.hovered_slot_id = hovered_slot
    if (hovered_slot) {
      if (state.hover_tile) state.hover_tile = null
      state.hovering_spawn_sign = false
      update_cursor()
      request_render()
      return
    }
    const hit = pick_tile(state.mouse_pos.x, state.mouse_pos.y)
    state.hover_tile = hit ? { col: hit.col, row: hit.row, y: hit.y } : null
    const hit_key = hit ? `${hit.col},${hit.row},${hit.y}` : null
    state.hovered_sign_key = hit && hit.block_type === "sign" ? hit_key : null
    state.hovered_hole_key = hit && hit.block_type === "hole" ? hit_key : null
    state.hovered_plant_key = pick_plant(state.mouse_pos.x, state.mouse_pos.y)
    state.hovering_spawn_sign = Boolean(hit_key && hit_key === state.spawn_sign_key)
    update_cursor()
    request_render()
  })

  window.addEventListener("mouseup", (e) => {
    if (state.editing_sign_key) return
    clear_hold_timer()
    if (down_on_hotbar) {
      down_on_hotbar = false
      return
    }
    if (!is_down) return
    is_down = false

    if (moved) {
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

    const pos = get_mouse_canvas_pos(e)
    state.mouse_pos = pos
    const hit = pick_tile(pos.x, pos.y)
    if (grid_hidden_after_pan) {
      grid_hidden_after_pan = false
      state.hover_tile = hit ? { col: hit.col, row: hit.row, y: hit.y } : null
      request_render()
    }
    if (!hit || e.button !== 0) return

    if (hit.block_type === "hole") {
      state.hole_open = true
      state.hole_shop_alpha = 0
      set_hole_line("greetings", "get your seed here")
      state.hover_tile = null
      state.hovered_hole_key = null
      request_render()
      return
    }

    if (!state.selected_slot) return

    if (state.selected_slot === "dig") {
      dig_block_at(hit)
    } else if (state.selected_slot === "till") {
      till_block_at(hit)
    } else {
      place_block_at(hit)
    }
  })
}

start()
