import {
  ctx,
  grid_canvas,
  grid_ctx,
  half_tile_h,
  half_tile_w,
  height_levels,
  toolbar_slots,
  min_y,
  plant_defs,
  sprite_pad_x,
  sprite_pad_y,
  sprite_size,
  state,
  step_px,
  tile_h,
  view_h,
  view_w,
  water_level,
  world_canvas,
  world_ctx,
} from "./config.js"
import {
  draw_coin_drops,
  draw_particle,
  group_particles_by_row,
  spawn_break_particles,
  spawn_rainbow_particles,
  update_coin_drops,
  update_particles,
} from "./particles.js"
import { update_and_draw_fishing } from "./fishing.js"
import { get_hue_shifted_sprite } from "./data.js"
import {
  clear_voxel_cache,
  get_base_level,
  get_clover_info,
  get_col_max_y,
  get_grass_decor,
  get_plant_stage_img,
  get_visible_bounds,
  get_voxel_type,
  is_opaque,
  is_plant_type,
  is_solid,
  is_voxel_exposed,
  pick_water_tile,
  tile_to_screen,
} from "./world.js"
import {
  draw_bag_button,
  draw_bag_ui,
  draw_coin_counters,
  draw_guide_book,
  draw_guide_button,
  draw_hole_shop,
  draw_icon_with_outline,
  draw_pixel_text,
  draw_plant_bars,
  draw_shop_tooltip,
  draw_toolbar,
  draw_tooltips,
  get_mythic_rainbow,
} from "./ui.js"

// pre-rendered edge lighting --------------------
const shadow_edge_cache = new Map()

function get_shadow_edge_sprite(is_left) {
  const key = is_left ? "tl" : "tr"
  const cached = shadow_edge_cache.get(key)
  if (cached) return cached

  const off = document.createElement("canvas")
  off.width = half_tile_w * 2
  off.height = half_tile_h + 7
  const octx = off.getContext("2d")

  const draw_band = (thickness, color) => {
    octx.fillStyle = color
    for (let i = 0; i <= half_tile_h; i++) {
      const x = is_left ? half_tile_w - 1 - i * 2 : half_tile_w + i * 2 - 1
      octx.fillRect(x, i, 2, thickness)
    }
  }

  draw_band(6, "rgba(0, 0, 0, 0.18)")
  draw_band(2, "rgba(0, 0, 0, 0.22)")

  shadow_edge_cache.set(key, off)
  return off
}

function draw_edge_top_left(target_ctx, cx, top_y) {
  target_ctx.drawImage(get_shadow_edge_sprite(true), cx - half_tile_w, top_y)
}

function draw_edge_top_right(target_ctx, cx, top_y) {
  target_ctx.drawImage(get_shadow_edge_sprite(false), cx - half_tile_w, top_y)
}

const rim_cache = new Map()

function get_rim_sprite(has_tl, has_tr) {
  const key = `${has_tl ? 1 : 0}${has_tr ? 1 : 0}`
  const cached = rim_cache.get(key)
  if (cached) return cached

  const fade_steps = [0.85, 0.5, 0.25, 0.1]
  const w = half_tile_w * 2
  const h = half_tile_h + fade_steps.length + 1
  const off = document.createElement("canvas")
  off.width = w
  off.height = h
  const octx = off.getContext("2d")

  // pre-render rim shape once so draw_tile only needs a single drawImage
  for (let row = 0; row < h; row++) {
    for (let dx = -half_tile_w; dx < half_tile_w; dx++) {
      if (row <= half_tile_h) {
        if (Math.abs(dx + 0.5) > row * 2 + 1.5) continue
      } else {
        const below = row - half_tile_h
        if (Math.abs(dx + 0.5) > half_tile_w - below * 2 - 0.5) continue
      }

      let dist = Infinity
      if (has_tl && dx < 0) {
        const edge_row = Math.floor((-dx - 1) / 2)
        if (row >= edge_row) dist = Math.min(dist, row - edge_row)
      }
      if (has_tr && dx >= 0) {
        const edge_row = Math.floor(dx / 2)
        if (row >= edge_row) dist = Math.min(dist, row - edge_row)
      }
      if (dist >= 0 && dist < fade_steps.length) {
        octx.fillStyle = `rgba(255, 255, 255, ${fade_steps[dist]})`
        octx.fillRect(half_tile_w + dx, row, 1, 1)
      }
    }
  }

  rim_cache.set(key, off)
  return off
}

function draw_top_rim(target_ctx, cx, top_y, has_tl, has_tr, rim_alpha) {
  const sprite = get_rim_sprite(has_tl, has_tr)
  target_ctx.globalAlpha = rim_alpha
  target_ctx.drawImage(sprite, cx - half_tile_w, top_y)
  target_ctx.globalAlpha = 1
}

let shadow_diamond_canvas = null
function get_shadow_diamond() {
  if (shadow_diamond_canvas) return shadow_diamond_canvas
  const w = half_tile_w * 2
  const h = half_tile_h * 2
  const off = document.createElement("canvas")
  off.width = w
  off.height = h
  const octx = off.getContext("2d")
  octx.fillStyle = "#000000"
  for (let y = 0; y < h; y++) {
    const t = Math.abs(y + 0.5 - half_tile_h) / half_tile_h
    const span = Math.min(half_tile_w, Math.ceil(half_tile_w * (1 - t)))
    if (span > 0) octx.fillRect(half_tile_w - span, y, span * 2, 1)
  }
  shadow_diamond_canvas = off
  return off
}

const white_tint_cache = new WeakMap()
function get_white_tint(img) {
  let cached = white_tint_cache.get(img)
  if (cached) return cached
  const off = document.createElement("canvas")
  off.width = img.width
  off.height = img.height
  const octx = off.getContext("2d")
  octx.drawImage(img, 0, 0)
  octx.globalCompositeOperation = "source-atop"
  octx.fillStyle = "#ffffff"
  octx.fillRect(0, 0, off.width, off.height)
  octx.globalCompositeOperation = "source-over"
  white_tint_cache.set(img, off)
  return off
}

function draw_tile(target_ctx, img, col, row, y, is_water = false, is_grass = false, skip_lighting = false) {
  const pos = tile_to_screen(col, row)
  const mid_level = Math.floor(height_levels / 2)
  const lift = (y - mid_level) * step_px
  const draw_x = Math.round(pos.x - sprite_pad_x - state.cam_x)
  const draw_y = Math.round(pos.y - sprite_pad_y - lift - state.cam_y)
  // skip offscreen padded tiles completely
  if (draw_x + sprite_size < 0 || draw_x > view_w || draw_y + sprite_size < 0 || draw_y > view_h) {
    return
  }

  target_ctx.drawImage(img, draw_x, draw_y)

  if (
    !is_water &&
    state.selected_slot === "grasstop" &&
    state.hover_tile &&
    state.hover_tile.col === col &&
    state.hover_tile.row === row &&
    state.hover_tile.y === y &&
    state.tile_img &&
    get_voxel_type(col, row, y) === "dirt"
  ) {
    target_ctx.save()
    target_ctx.globalAlpha = 0.45 + Math.sin(performance.now() * 0.006) * 0.06
    target_ctx.drawImage(state.tile_img, draw_x, draw_y)
    target_ctx.restore()
  }

  if (
    !is_water &&
    state.selected_slot === "dig" &&
    !state.hovered_plant_key &&
    state.hover_tile &&
    state.hover_tile.col === col &&
    state.hover_tile.row === row &&
    state.hover_tile.y === y
  ) {
    const pulse = 0.07 + Math.sin(performance.now() * 0.006) * 0.035
    target_ctx.save()
    target_ctx.globalAlpha = pulse
    target_ctx.drawImage(get_white_tint(img), draw_x, draw_y)
    target_ctx.restore()
  }

  // shadow cast from floating blocks directly above (up to 8 high), including onto water
  const shadow_y_off = is_water ? 3 + Math.round(step_px * 0.45) : 3
  if (!skip_lighting) {
    for (let dy = is_water ? 1 : 2; dy <= 8; dy++) {
      if (!is_opaque(col, row, y + dy)) continue
      const shade = Math.max(0.14, 0.36 - (dy - 2) * 0.035)
      target_ctx.save()
      target_ctx.globalAlpha = shade
      target_ctx.drawImage(get_shadow_diamond(), draw_x + sprite_pad_x, draw_y + shadow_y_off)
      target_ctx.restore()
      break
    }
  }

  if (is_water || skip_lighting) return

  // only shade exposed top faces
  const top_exposed = !is_opaque(col, row, y + 1)
  if (!top_exposed) return

  const is_odd = Math.abs(row % 2) === 1
  const dx = is_odd ? 0 : -1
  const tl_higher = is_opaque(col + dx, row - 1, y + 1)
  const tl_same = is_opaque(col + dx, row - 1, y)
  const tr_higher = is_opaque(col + dx + 1, row - 1, y + 1)
  const tr_same = is_opaque(col + dx + 1, row - 1, y)

  if (tl_higher || !tl_same || tr_higher || !tr_same) {
    const cx = draw_x + sprite_pad_x + half_tile_w
    const top_y = draw_y + 3
    const norm = Math.max(0, (y - water_level) / (height_levels - 1 - water_level))
    const rim_alpha = 0.06 + norm * 0.26

    if (tl_higher) draw_edge_top_left(target_ctx, cx, top_y)
    if (tr_higher) draw_edge_top_right(target_ctx, cx, top_y)
    if (!tl_same || !tr_same) {
      draw_top_rim(target_ctx, cx, top_y, !tl_same, !tr_same, rim_alpha)
    }
  }

  if (is_grass && state.decor_grass_imgs.length > 0) {
    const decor_idx = get_grass_decor(col, row)
    if (decor_idx >= 0) {
      const decor_img = state.decor_grass_imgs[decor_idx]
      if (decor_img) {
        target_ctx.drawImage(decor_img, draw_x, draw_y)
      }
    }
  }
}

// grid --------------------
let grid_diamond_sprite = null

function get_grid_diamond_sprite() {
  if (grid_diamond_sprite) return grid_diamond_sprite
  const off = document.createElement("canvas")
  off.width = tile_h * 2 + 2
  off.height = tile_h + 1
  const octx = off.getContext("2d")
  octx.fillStyle = "#ffffff"
  const cx = Math.floor(off.width / 2)

  // upper half (2px peak at top and clean 2px steps down)
  octx.fillRect(cx - 1, 0, 2, 1)
  for (let i = 1; i <= half_tile_h; i++) {
    octx.fillRect(cx - 1 - i * 2, i, 2, 1)
    octx.fillRect(cx + 1 + (i - 1) * 2, i, 2, 1)
  }

  // lower half mirrored
  for (let i = 1; i < half_tile_h; i++) {
    const step = half_tile_h - i
    const y = half_tile_h + i
    octx.fillRect(cx - 1 - step * 2, y, 2, 1)
    octx.fillRect(cx + 1 + (step - 1) * 2, y, 2, 1)
  }
  octx.fillRect(cx - 1, tile_h, 2, 1)

  grid_diamond_sprite = off
  return off
}

function draw_grid_diamond(col, row, lift = 0, target_ctx = ctx) {
  const sprite = get_grid_diamond_sprite()
  const pos = tile_to_screen(col, row)
  const cx = Math.round(pos.x + half_tile_w - state.cam_x)
  const top_y = Math.round(pos.y - sprite_pad_y - lift - state.cam_y + 3)
  target_ctx.drawImage(sprite, cx - Math.floor(sprite.width / 2), top_y)
}

// profiling --------------------
const prof_accum = {
  frames: 0,
  total_ms: 0,
  clear: 0,
  world: 0,
  grid: 0,
  hud: 0,
}

function update_perf_stats(prof, total_ms) {
  state.last_render_ms = total_ms
  state.frame_count++

  prof_accum.frames++
  prof_accum.total_ms += total_ms
  prof_accum.clear += prof.clear
  prof_accum.world += prof.world
  prof_accum.grid += prof.grid
  prof_accum.hud += prof.hud

  const now = performance.now()
  const elapsed = now - state.last_fps_time
  if (elapsed < 1000) return

  const avg_fps = Math.round((state.frame_count * 1000) / elapsed)
  const f = Math.max(1, prof_accum.frames)
  state.last_fps = avg_fps

  state.last_profile = {
    fps: avg_fps,
    total_ms: prof_accum.total_ms / f,
    timings: {
      clear: prof_accum.clear / f,
      world: prof_accum.world / f,
      grid: prof_accum.grid / f,
      hud: prof_accum.hud / f,
    },
    cam: { x: Math.round(state.cam_x), y: Math.round(state.cam_y) },
    seed: state.noise_seed,
    cached_cols: state.level_cache.size,
    removed_voxels: state.removed_voxels.size,
    placed_voxels: state.placed_voxels.size,
    tilled_voxels: state.tilled_voxels.size,
    particles: state.particles.length,
  }

  state.frame_count = 0
  state.last_fps_time = now
  prof_accum.frames = 0
  prof_accum.total_ms = 0
  prof_accum.clear = 0
  prof_accum.world = 0
  prof_accum.grid = 0
  prof_accum.hud = 0
}

// loop --------------------
export function request_render() {
  if (state.render_pending) return
  state.render_pending = true
  requestAnimationFrame(() => {
    state.render_pending = false
    render()
  })
}

export function render(skip_gui = false) {
  if (!state.tile_img) return
  const total_start = performance.now()
  const prof = {
    clear: 0,
    world: 0,
    grid: 0,
    hud: 0,
  }

  const now = performance.now()
  const dt = Math.min((now - state.last_tick_time) / 1000, 0.05)
  state.last_tick_time = now
  if (!skip_gui) {
    const had_particles = state.particles.length > 0
    update_particles(dt)
    update_coin_drops(dt)
    if (had_particles && state.particles.length === 0) {
      state.world_dirty = true
    }
    if (state.flash_alpha > 0) {
      state.flash_alpha = Math.max(0, state.flash_alpha - dt * 1.1)
    }
    const target_hole_alpha = state.hole_open ? 1 : 0
    if (Math.abs(state.hole_dim_alpha - target_hole_alpha) > 0.005) {
      state.hole_dim_alpha += (target_hole_alpha - state.hole_dim_alpha) * Math.min(1, dt * 5.5)
    } else {
      state.hole_dim_alpha = target_hole_alpha
    }
    if (state.hole_open && state.hole_dim_alpha >= 0.99) {
      if (state.hole_typed_chars < state.hole_current_line.length) {
        state.hole_typed_chars = Math.min(state.hole_current_line.length, state.hole_typed_chars + dt * 42)
      }
      if (state.hole_shop_alpha < 1) {
        state.hole_shop_alpha = Math.min(1, state.hole_shop_alpha + dt * 3)
      }
    } else if (!state.hole_open) {
      state.hole_shop_alpha = 0
    }
    const target_alpha = state.toolbar_hover || state.bag_open ? 1 : 0.5
    if (Math.abs(state.toolbar_alpha - target_alpha) > 0.005) {
      state.toolbar_alpha += (target_alpha - state.toolbar_alpha) * Math.min(1, dt * 3.5)
    } else {
      state.toolbar_alpha = target_alpha
    }

    for (const id of Object.keys(state.slot_scales)) {
      const s = state.slot_scales[id]
      if (s > 1.005) {
        state.slot_scales[id] = 1 + (s - 1) * Math.max(0, 1 - dt * 6)
      } else {
        delete state.slot_scales[id]
      }
    }

    for (const id of ["fishcoin", "plantcoin"]) {
      const s = state.coin_scales[id] || 1
      if (s > 1.005) {
        state.coin_scales[id] = 1 + (s - 1) * Math.max(0, 1 - dt * 6)
      } else {
        state.coin_scales[id] = 1
      }
      const g = state.coin_gains[id]
      if (g) {
        g.life += dt
        if (g.scale > 1.005) {
          g.scale = 1 + (g.scale - 1) * Math.max(0, 1 - dt * 8)
        } else {
          g.scale = 1
        }
        if (g.life >= g.max_life) delete state.coin_gains[id]
      }
    }
  }

  let t = performance.now()
  ctx.clearRect(0, 0, view_w, view_h)
  prof.clear += performance.now() - t

  t = performance.now()
  const bounds = get_visible_bounds()
  const hover_sign = state.hovered_sign_key || ""
  const hover_hole = state.hovered_hole_key || ""
  let plant_stage_sig = ""
  let has_growing_plant = false
  if (state.plants.size > 0) {
    for (const [key, plant] of state.plants.entries()) {
      const info = get_clover_info(key)
      if (plant.last_stage === undefined) {
        plant.last_stage = info.stage
      } else if (info.stage > plant.last_stage) {
        plant.last_stage = info.stage
        plant.stage_changed_at = Date.now()
        const [col, row, y] = key.split(",").map(Number)
        spawn_break_particles(col, row, y, "clover")
        if (plant.is_mythic) spawn_rainbow_particles(col, row, y - 1, 14, false)
        state.world_dirty = true
      }
      plant_stage_sig += info.stage
      if (info.stage >= 3) {
        state.discovered_plants.add(plant.type)
      } else {
        has_growing_plant = true
      }
    }
  }
  let has_mythic_plant = false
  for (const p of state.plants.values()) {
    if (p.is_mythic) {
      has_mythic_plant = true
      break
    }
  }
  const mythic_hue = has_mythic_plant ? Math.floor((performance.now() * 0.18) % 360 / 15) * 15 : -1
  const dig_sig =
    state.selected_slot === "dig" && state.hover_tile
      ? `${state.hover_tile.col},${state.hover_tile.row},${state.hover_tile.y},${Math.round((0.07 + Math.sin(performance.now() * 0.006) * 0.035) * 30)}`
      : ""
  // compute ghost block placement target for depth-sorted drawing
  let ghost_target = null
  const ghost_map = {
    dirt: state.dirt_img,
    sand: state.sand_img,
    stone: state.stone_img,
    ore: state.ore_img,
    wood: state.wood_img,
    golden_wood: state.golden_wood_img,
    rock: state.rock_img,
    sign: state.sign_img,
    grasstop: state.tile_img,
  }
  if (
    state.selected_slot &&
    state.hover_tile &&
    !state.hole_open &&
    !state.guide_open &&
    !state.bag_open &&
    !state.editing_sign_key &&
    (state.inventory[state.selected_slot] || 0) > 0 &&
    ghost_map[state.selected_slot]
  ) {
    const hit = state.hover_tile
    const is_odd = Math.abs(hit.row % 2) === 1
    const dx = is_odd ? 0 : -1
    let tc = hit.col
    let tr = hit.row
    let ty = hit.y
    if (state.selected_slot === "grasstop") {
      if (!hit.is_water && get_voxel_type(hit.col, hit.row, hit.y) === "dirt") {
        ghost_target = { col: hit.col, row: hit.row, y: hit.y, img: state.tile_img, overlay: true }
      }
    } else {
      const whit =
        state.mouse_pos && (hit.is_water || hit.y < water_level)
          ? pick_water_tile(state.mouse_pos.x, state.mouse_pos.y)
          : null
      if (whit) {
        tc = whit.col
        tr = whit.row
        ty = water_level
      } else if (hit.face === "top") ty = hit.y + 1
      else if (hit.face === "left") {
        tc = hit.col + dx
        tr = hit.row + 1
      } else if (hit.face === "right") {
        tc = hit.col + dx + 1
        tr = hit.row + 1
      }
      if (!is_solid(tc, tr, ty)) {
        ghost_target = { col: tc, row: tr, y: ty, img: ghost_map[state.selected_slot] }
      }
    }
  }
  const ghost_alpha = ghost_target ? 0.45 + Math.sin(performance.now() * 0.006) * 0.06 : 0
  const ghost_sig = ghost_target
    ? `${ghost_target.col},${ghost_target.row},${ghost_target.y},${state.selected_slot},${Math.round(ghost_alpha * 20)}`
    : ""
  const world_sig = `${Math.round(state.cam_x)},${Math.round(state.cam_y)},${hover_sign},${hover_hole},${state.hovered_plant_key || ""},${plant_stage_sig},${mythic_hue},${dig_sig},${ghost_sig}`
  const need_world_redraw =
    state.world_dirty ||
    world_sig !== state.last_world_sig

  if (need_world_redraw) {
    if (state.world_dirty) clear_voxel_cache()
    state.world_dirty = false
    state.last_world_sig = world_sig
    world_ctx.clearRect(0, 0, view_w, view_h)
    for (let row = bounds.start_row; row <= bounds.end_row; row++) {
      for (let col = bounds.start_col; col <= bounds.end_col; col++) {
        const base_level = get_base_level(col, row)
        let top_limit = get_col_max_y(col, row)
        if (ghost_target && ghost_target.col === col && ghost_target.row === row && ghost_target.y > top_limit) {
          top_limit = ghost_target.y
        }

        // draw solid terrain bottom to top, with water dipped slightly to show shoreline sides
        const is_water_base = base_level < water_level
        for (let y = min_y; y <= top_limit; y++) {
          if (is_water_base && y === water_level && !is_solid(col, row, y)) {
            draw_tile(world_ctx, state.water_img || state.tile_img, col, row, y, true)
            if (ghost_target && ghost_target.col === col && ghost_target.row === row && ghost_target.y === y) {
              world_ctx.save()
              world_ctx.globalAlpha = ghost_alpha
              draw_tile(world_ctx, ghost_target.img, col, row, y, false, false, true)
              world_ctx.restore()
            }
            continue
          }
          if (ghost_target && !ghost_target.overlay && ghost_target.col === col && ghost_target.row === row && ghost_target.y === y) {
            world_ctx.save()
            world_ctx.globalAlpha = ghost_alpha
            draw_tile(world_ctx, ghost_target.img, col, row, y, false, false, true)
            world_ctx.restore()
            continue
          }
          if (!is_solid(col, row, y)) continue
          if (!is_voxel_exposed(col, row, y)) continue
          const block_type = get_voxel_type(col, row, y)
          let img = state.tile_img
          if (block_type === "dirt") {
            img = state.dirt_img || state.tile_img
          } else if (block_type === "sand") {
            img = state.sand_img || state.dirt_img || state.tile_img
          } else if (block_type === "stone") {
            img = state.stone_img || state.dirt_img || state.tile_img
          } else if (block_type === "ore") {
            img = state.ore_img || state.stone_img || state.dirt_img || state.tile_img
          } else if (block_type === "wood") {
            img = state.wood_img || state.dirt_img || state.tile_img
          } else if (block_type === "golden_wood") {
            img = state.golden_wood_img || state.wood_img || state.tile_img
          } else if (block_type === "water") {
            draw_tile(world_ctx, state.water_img || state.tile_img, col, row, y, true)
            continue
          } else if (block_type === "lilypad") {
            draw_tile(world_ctx, state.water_img || state.tile_img, col, row, y, true)
            if (state.lilypad_img) draw_tile(world_ctx, state.lilypad_img, col, row, y, true, false, true)
            continue
          } else if (block_type === "rock") {
            draw_tile(world_ctx, state.rock_img || state.stone_img || state.tile_img, col, row, y, false, false, true)
            continue
          } else if (is_plant_type(block_type)) {
            const ckey = `${col},${row},${y}`
            const info = get_clover_info(ckey)
            const img_c = get_plant_stage_img(ckey, info.stage)
            if (img_c) {
              const pos = tile_to_screen(col, row)
              const mid_level = Math.floor(height_levels / 2)
              // anchor bottom center of the 16x16 clover onto the top diamond of the soil below
              const lift = (y - 1 - mid_level) * step_px
              const cx = pos.x + half_tile_w - state.cam_x
              const soil_top_y = pos.y - sprite_pad_y - lift - state.cam_y + 3
              const dx = Math.round(cx - img_c.width / 2)
              const dy = Math.round(soil_top_y + half_tile_h - img_c.height + 3)
              const plant_data = state.plants.get(ckey)
              if (plant_data && plant_data.is_mythic) {
                draw_icon_with_outline(world_ctx, img_c, dx, dy, img_c.width, get_mythic_rainbow(), img_c.height)
              } else if (state.hovered_plant_key === ckey) {
                const outline = info.stage >= 3 ? "#ffffff" : "rgba(255, 255, 255, 0.5)"
                draw_icon_with_outline(world_ctx, img_c, dx, dy, img_c.width, outline, img_c.height)
              } else {
                world_ctx.drawImage(img_c, dx, dy)
              }
              if (plant_data && plant_data.type === "tulip" && info.stage >= 3 && state.tulip_flower_img) {
                const flower = get_hue_shifted_sprite(state.tulip_flower_img, plant_data.flower_hue || 0)
                if (flower) world_ctx.drawImage(flower, dx, dy)
              }
            }
            continue
          } else if (block_type === "hole") {
            const hkey = `${col},${row},${y}`
            if (state.hovered_hole_key === hkey && state.hole_img) {
              const pos = tile_to_screen(col, row)
              const mid_level = Math.floor(height_levels / 2)
              const lift = (y - mid_level) * step_px
              const draw_x = Math.round(pos.x - sprite_pad_x - state.cam_x)
              const draw_y = Math.round(pos.y - sprite_pad_y - lift - state.cam_y)
              draw_icon_with_outline(world_ctx, state.hole_img, draw_x, draw_y, sprite_size, "#ffffff")
            } else {
              draw_tile(world_ctx, state.hole_img || state.dirt_img || state.tile_img, col, row, y, false, false, true)
            }
            continue
          } else if (block_type === "sign") {
            const is_hovered =
              state.hover_tile &&
              state.hover_tile.col === col &&
              state.hover_tile.row === row &&
              state.hover_tile.y === y
            if (is_hovered && state.sign_img) {
              const pos = tile_to_screen(col, row)
              const mid_level = Math.floor(height_levels / 2)
              const lift = (y - mid_level) * step_px
              const draw_x = Math.round(pos.x - sprite_pad_x - state.cam_x)
              const draw_y = Math.round(pos.y - sprite_pad_y - lift - state.cam_y)
              draw_icon_with_outline(world_ctx, state.sign_img, draw_x, draw_y, sprite_size, "#ffffff")
            } else {
              draw_tile(world_ctx, state.sign_img || state.tile_img, col, row, y, false, false, true)
            }
            continue
          }
          const is_placed = state.placed_voxels.has(`${col},${row},${y}`)
          draw_tile(world_ctx, img, col, row, y, false, block_type === "grass" && !is_placed)
        }
      }

    }
  }
  ctx.drawImage(world_canvas, 0, 0)
  // draw particles on top of the cached world so they dont force full redraws
  // ghost preview when carrying water or a plant in the moving box, or planting a seed
  if (
    state.selected_slot &&
    is_plant_type(state.selected_slot) &&
    state.hover_tile &&
    !state.hover_tile.is_water &&
    state.hover_tile.face === "top" &&
    !state.hole_open &&
    !state.guide_open &&
    !state.bag_open &&
    !state.editing_sign_key &&
    (state.inventory[state.selected_slot] || 0) > 0 &&
    get_voxel_type(state.hover_tile.col, state.hover_tile.row, state.hover_tile.y) === "dirt" &&
    !is_solid(state.hover_tile.col, state.hover_tile.row, state.hover_tile.y + 1)
  ) {
    const imgs = state.plant_imgs[state.selected_slot]
    const pimg = imgs ? imgs.stages[0] : null
    if (pimg) {
      const hit = state.hover_tile
      const pos = tile_to_screen(hit.col, hit.row)
      const mid_level = Math.floor(height_levels / 2)
      const lift = (hit.y - mid_level) * step_px
      const cx = pos.x + half_tile_w - state.cam_x
      const soil_top_y = pos.y - sprite_pad_y - lift - state.cam_y + 3
      const px = Math.round(cx - pimg.width / 2)
      const py = Math.round(soil_top_y - pimg.height + half_tile_h)
      ctx.save()
      ctx.globalAlpha = 0.45 + Math.sin(performance.now() * 0.006) * 0.06
      ctx.drawImage(pimg, px, py)
      ctx.restore()
    }
  }

  // ghost preview when carrying water or a plant in the moving box
  if (
    state.moving_plant &&
    state.hover_tile &&
    !state.hover_tile.is_water &&
    state.hover_tile.face === "top" &&
    !state.hole_open &&
    !state.guide_open &&
    !state.bag_open &&
    !state.editing_sign_key
  ) {
    const hit = state.hover_tile
    const ty = hit.y + 1
    if (!is_solid(hit.col, hit.row, ty)) {
      ctx.save()
      ctx.globalAlpha = 0.45 + Math.sin(performance.now() * 0.006) * 0.06
      if (state.moving_plant.kind === "water" && state.water_img) {
        draw_tile(ctx, state.water_img, hit.col, hit.row, ty, true, false, true)
      } else if (state.moving_plant.kind === "plant") {
        const mp = state.moving_plant.plant
        const stage = mp.last_stage || 0
        const imgs = state.plant_imgs[mp.type]
        const pimg = imgs ? imgs.stages[stage] : null
        if (pimg) {
          const pos = tile_to_screen(hit.col, hit.row)
          const mid_level = Math.floor(height_levels / 2)
          const lift = (ty - 1 - mid_level) * step_px
          const cx = pos.x + half_tile_w - state.cam_x
          const soil_top_y = pos.y - sprite_pad_y - lift - state.cam_y + 3
          const px = Math.round(cx - pimg.width / 2)
          const py = Math.round(soil_top_y - pimg.height + half_tile_h)
          ctx.drawImage(pimg, px, py)
        }
      }
      ctx.restore()
    }
  }

  if (state.particles.length > 0) {
    for (const p of state.particles) draw_particle(p, ctx)
    ctx.globalAlpha = 1
  }
  prof.world += performance.now() - t

  if (!skip_gui) {
    t = performance.now()
    draw_plant_bars()
    draw_coin_drops(ctx)
    draw_coin_counters()
    draw_guide_book()
    draw_guide_button()
    draw_bag_ui()
    draw_toolbar()
    draw_bag_button()
    if (state.editing_sign_key) {
      ctx.fillStyle = "rgba(0, 0, 0, 0.45)"
      ctx.fillRect(0, 0, view_w, view_h)
    }
    draw_tooltips()
    if (state.moving_plant && state.mouse_pos) {
      if (state.move_img) {
        ctx.drawImage(
          state.move_img,
          Math.round(state.mouse_pos.x - state.move_img.width / 2),
          Math.round(state.mouse_pos.y - 2)
        )
      }
      if (state.moving_plant.kind === "water") {
        if (state.water_img) {
          ctx.drawImage(
            state.water_img,
            Math.round(state.mouse_pos.x - state.water_img.width / 2),
            Math.round(state.mouse_pos.y - state.water_img.height + 6)
          )
        }
      } else {
        const mp = state.moving_plant.plant
        const stage = mp.last_stage || 0
        const imgs = state.plant_imgs[mp.type]
        const pimg = imgs ? imgs.stages[stage] : null
        if (pimg) {
          const px = Math.round(state.mouse_pos.x - pimg.width / 2)
          const py = Math.round(state.mouse_pos.y - pimg.height + 6)
          if (mp.is_mythic) {
            draw_icon_with_outline(ctx, pimg, px, py, pimg.width, get_mythic_rainbow(), pimg.height)
          } else {
            ctx.drawImage(pimg, px, py)
          }
          if (mp.type === "tulip" && stage >= 3 && state.tulip_flower_img) {
            const flower = get_hue_shifted_sprite(state.tulip_flower_img, mp.flower_hue || 0)
            if (flower) ctx.drawImage(flower, px, py)
          }
        }
      }
    }
    const fishing_active = update_and_draw_fishing(dt)
    if (state.hole_dim_alpha > 0.005) {
      ctx.fillStyle = `rgba(0, 0, 0, ${state.hole_dim_alpha})`
      ctx.fillRect(0, 0, view_w, view_h)
      if (state.hole_open && state.hole_dim_alpha >= 0.99) {
        draw_pixel_text("THE COIN HOLE...", Math.round(view_w / 2), 14, 16, "#888888", "center", "top")
        if (state.hole_typed_chars > 0) {
          const shown = state.hole_current_line.slice(0, Math.floor(state.hole_typed_chars))
          if (shown) {
            draw_pixel_text(`"${shown}"`, Math.round(view_w / 2), 28, 16, "#ffffff", "center", "top")
          }
        }
        draw_hole_shop()
        draw_shop_tooltip()
        if (state.hole_shop_alpha > 0.01) {
          ctx.save()
          ctx.globalAlpha = state.hole_shop_alpha
          draw_coin_counters()
          ctx.restore()
        }
      }
    }
    prof.hud += performance.now() - t

    if (state.flash_alpha > 0) {
      ctx.fillStyle = `rgba(255, 255, 255, ${state.flash_alpha})`
      ctx.fillRect(0, 0, view_w, view_h)
    }

    update_perf_stats(prof, performance.now() - total_start)

    const target_alpha = state.toolbar_hover || state.bag_open ? 1 : 0.5
    const fading_toolbar = Math.abs(state.toolbar_alpha - target_alpha) > 0.005
    const bouncing_slot = Object.keys(state.slot_scales).length > 0
    const bouncing_coin = state.coin_scales.fishcoin > 1.005 || state.coin_scales.plantcoin > 1.005
    const fading_hole = Math.abs(state.hole_dim_alpha - (state.hole_open ? 1 : 0)) > 0.005
    const typing_hole =
      state.hole_open &&
      state.hole_dim_alpha >= 0.99 &&
      (state.hole_typed_chars < state.hole_current_line.length || state.hole_shop_alpha < 1)
    const has_coin_gain = Object.keys(state.coin_gains).length > 0
    const has_ghost_pulse = Boolean(state.hover_tile && (state.selected_slot || state.moving_plant))
    if (state.particles.length > 0 || state.coin_drops.length > 0 || state.flash_alpha > 0 || fading_toolbar || bouncing_slot || bouncing_coin || fading_hole || typing_hole || has_growing_plant || has_mythic_plant || has_coin_gain || fishing_active || Boolean(state.hovered_plant_key) || has_ghost_pulse) {
      request_render()
    }
  }
}
