import {
  clover_luck_config,
  fertilize_config,
  clover_stage_2_ms,
  clover_stage_3_ms,
  clover_stage_4_ms,
  half_tile_h,
  half_tile_w,
  height_levels,
  min_y,
  mythic_config,
  noise_scale,
  plant_defs,
  sprite_pad_x,
  sprite_pad_y,
  sprite_size,
  stage_split,
  state,
  step_px,
  stone_depth,
  tile_w,
  view_h,
  view_w,
  water_boost_config,
  water_level,
  world_radius,
} from "./config.js"
import { fbm, hash_2d } from "./noise.js"

// world --------------------
export function tile_to_screen(col, row) {
  const stagger_x = Math.abs(row % 2) === 1 ? half_tile_w : 0
  return {
    x: Math.round(col * tile_w + stagger_x),
    y: Math.round(row * half_tile_h),
  }
}

export function get_visible_bounds() {
  const mid_level = Math.floor(height_levels / 2)
  let max_y = height_levels
  for (const y of state.col_max_y.values()) {
    if (y > max_y) max_y = y
  }
  // pad top for low water tiles pushed down and bottom for high hills and player towers pushed up
  const pad_top = Math.ceil((mid_level * step_px) / half_tile_h) + 6
  const pad_bottom = Math.ceil(((max_y - mid_level) * step_px) / half_tile_h) + 6
  return {
    start_row: Math.floor(state.cam_y / half_tile_h) - pad_top,
    end_row: Math.ceil((state.cam_y + view_h) / half_tile_h) + pad_bottom,
    start_col: Math.floor(state.cam_x / tile_w) - 1,
    end_col: Math.ceil((state.cam_x + view_w) / tile_w) + 1,
  }
}

export function get_base_level(col, row) {
  const key = `${col},${row}`
  const cached = state.level_cache.get(key)
  if (cached !== undefined) return cached

  const pos = tile_to_screen(col, row)
  const raw = fbm(pos.x * noise_scale, pos.y * noise_scale, state.noise_seed)
  // push values toward extremes with slightly less water overall
  let height = Math.max(0, Math.min(1, (raw - 0.5) * 2.2 + 0.66))

  // smooth square-ish island falloff into ocean water around world edges
  const dx = Math.abs(pos.x - view_w / 2) / world_radius
  const dy = Math.abs(pos.y - view_h / 2) / world_radius
  const square_dist = Math.max(dx, dy)
  const round_dist = Math.hypot(dx, dy)
  const dist = square_dist * 0.85 + round_dist * 0.15
  if (dist > 0.72) {
    const t = Math.min(1, (dist - 0.72) / 0.28)
    const falloff = t * t * (3 - 2 * t)
    height *= 1 - falloff
  }

  const level = Math.round(height * (height_levels - 1))
  state.level_cache.set(key, level)
  return level
}

export function get_col_max_y(col, row) {
  const raw_base = get_base_level(col, row)
  let base = Math.max(raw_base, water_level)
  if (has_natural_rock(col, row)) base = Math.max(base, raw_base + 1)
  const placed_max = state.col_max_y.get(`${col},${row}`)
  return placed_max !== undefined ? Math.max(base, placed_max) : base
}

function is_near_water(col, row) {
  const is_odd = Math.abs(row % 2) === 1
  const dx = is_odd ? 0 : -1
  const checks = [
    [col + dx, row - 1],
    [col + dx + 1, row - 1],
    [col + dx, row + 1],
    [col + dx + 1, row + 1],
    [col, row - 2],
    [col, row + 2],
    [col - 1, row],
    [col + 1, row],
  ]
  for (const [nc, nr] of checks) {
    if (get_base_level(nc, nr) < water_level) return true
  }
  return false
}

export function get_natural_prop(col, row) {
  const key = `${col},${row}`
  const cached = state.rock_cache.get(key)
  if (cached !== undefined) return cached

  const base = get_base_level(col, row)
  let result = null
  if (base >= water_level) {
    if (hash_2d(col, row, state.noise_seed + 713.9) > 0.999) result = "rock"
  }
  state.rock_cache.set(key, result)
  return result
}

export function has_natural_rock(col, row) {
  return get_natural_prop(col, row) !== null
}

export function get_voxel_type(col, row, y) {
  const key = `${col},${row},${y}`
  const placed = state.placed_voxels.get(key)
  if (placed) return placed

  const base = get_base_level(col, row)
  if (y === base + 1) {
    const prop = get_natural_prop(col, row)
    if (prop) return prop
  }
  if (base < water_level && y === base) return "sand"
  if (y === base && !state.tilled_voxels.has(key)) {
    if (base <= water_level + 1 && is_near_water(col, row)) return "sand"
    return "grass"
  }
  if (base - y >= stone_depth) {
    // scatter rare fishcoin ore veins inside natural stone
    return hash_2d(col + y * 13, row - y * 7, state.noise_seed + 421.3) > 0.94 ? "ore" : "stone"
  }
  return "dirt"
}

export function get_grass_decor(col, row) {
  const key = `${col},${row}`
  const cached = state.decor_cache.get(key)
  if (cached !== undefined) return cached

  const pos = tile_to_screen(col, row)
  // separate higher frequency noise so tufts cluster naturally in patches
  const density = fbm(pos.x * 0.018, pos.y * 0.018, state.noise_seed + 421.7)
  let result = -1
  if (density >= 0.56) {
    const r = hash_2d(col, row, state.noise_seed + 91.3)
    if (r >= 0.35) result = r < 0.68 ? 0 : 1
  }
  state.decor_cache.set(key, result)
  return result
}

export function is_water_col(col, row) {
  return get_base_level(col, row) <= water_level
}

const solid_cache = new Map()
const opaque_cache = new Map()

function voxel_num_key(col, row, y) {
  return ((col + 2048) * 4096 + (row + 2048)) * 32 + (y + 8)
}

export function clear_voxel_cache() {
  solid_cache.clear()
  opaque_cache.clear()
}

export function is_solid(col, row, y) {
  if (y < min_y) return false
  const nk = voxel_num_key(col, row, y)
  const cached = solid_cache.get(nk)
  if (cached !== undefined) return cached
  let res = false
  if (state.placed_voxels.size > 0 && state.placed_voxels.has(`${col},${row},${y}`)) {
    res = true
  } else {
    const base = get_base_level(col, row)
    if (y === base + 1 && has_natural_rock(col, row)) {
      res = !state.removed_voxels.has(`${col},${row},${y}`)
    } else if (y <= base) {
      res = state.removed_voxels.size === 0 || !state.removed_voxels.has(`${col},${row},${y}`)
    }
  }
  solid_cache.set(nk, res)
  return res
}

export function get_clover_luck_bonus() {
  let clover_count = 0
  for (const p of state.plants.values()) {
    // use last_stage so we only count full grown clovers without recursing
    if (p.type === "clover" && p.last_stage >= 3) clover_count++
  }
  const effective = clover_count >= clover_luck_config.min_clovers ? clover_count - clover_luck_config.min_clovers + 1 : 0
  return {
    clover_count,
    luck_bonus: effective > 0 ? Math.sqrt(effective) * clover_luck_config.sqrt_scale : 0,
  }
}

export function get_plant_buffs(col, row, y) {
  const is_odd = Math.abs(row % 2) === 1
  const dx = is_odd ? 0 : -1
  const neighbors = [
    [col + dx, row - 1],
    [col + dx + 1, row - 1],
    [col + dx, row + 1],
    [col + dx + 1, row + 1],
  ]
  const near_water_height = y === undefined || Math.abs((y - 1) - water_level) <= 1
  const pos = tile_to_screen(col, row)
  let has_water = false
  if (near_water_height) {
    for (let dr = -4; dr <= 4 && !has_water; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const nc = col + dc
        const nr = row + dr
        const npos = tile_to_screen(nc, nr)
        const wx = npos.x - pos.x
        const wy = (npos.y - pos.y) * 2
        if (wx * wx + wy * wy > 42 * 42) continue
        if (get_base_level(nc, nr) < water_level && !is_solid(nc, nr, water_level)) {
          has_water = true
          break
        }
      }
    }
  }
  if (!has_water) {
    for (const [key, type] of state.placed_voxels) {
      if (type !== "water") continue
      const [nc, nr, ny] = key.split(",").map(Number)
      if (y !== undefined && Math.abs((y - 1) - ny) > 1) continue
      const npos = tile_to_screen(nc, nr)
      const wx = npos.x - pos.x
      const wy = (npos.y - pos.y) * 2
      if (wx * wx + wy * wy <= 42 * 42) {
        has_water = true
        break
      }
    }
  }
  const { clover_count, luck_bonus } = get_clover_luck_bonus()
  let mythic_count = 0
  for (const p of state.plants.values()) {
    if (p.is_mythic && p.last_stage >= 3) mythic_count++
  }
  const luck_speed = Math.min(luck_bonus, clover_luck_config.speed_cap)
  const mythic_speed = Math.min(mythic_count * mythic_config.boost_amt, mythic_config.speed_cap)
  const speed_mult = (has_water ? water_boost_config.mult : 1) * (1 + luck_speed) * (1 + mythic_speed)
  return {
    has_water,
    has_luck: luck_speed >= 0.05,
    has_mythic: mythic_count > 0 && mythic_speed >= 0.05,
    luck_frac: clover_luck_config.speed_cap > 0 ? Math.min(1, luck_speed / clover_luck_config.speed_cap) : 1,
    mythic_frac: mythic_config.speed_cap > 0 ? Math.min(1, mythic_speed / mythic_config.speed_cap) : 1,
    clover_count,
    mythic_count,
    luck_bonus,
    speed_mult,
  }
}

export function get_clover_info(key) {
  const plant = state.plants.get(key)
  const def = plant ? plant_defs[plant.type] : plant_defs.clover
  const [col, row, y] = key.split(",").map(Number)
  const buffs = get_plant_buffs(col, row, y)
  const base_total_ms = def ? def.grow_seconds * 1000 : clover_stage_4_ms
  const s1_end = base_total_ms * stage_split.s0
  const s2_end = s1_end + base_total_ms * stage_split.s1
  if (!plant) return { stage: 0, progress: 0, remaining_ms: s1_end / buffs.speed_mult, buffs }

  const now = Date.now()
  const has_fertilize = Boolean(plant.fertilized_until && now < plant.fertilized_until)
  if (has_fertilize) {
    const stacks = Math.min(fertilize_config.max_stacks, Math.max(1, plant.fertilize_stacks || 1))
    const frac = stacks / fertilize_config.max_stacks
    buffs.has_fertilize = true
    buffs.fertilize_frac = frac
    buffs.speed_mult *= 1 + frac * fertilize_config.speed_cap
  } else if (plant.fertilize_stacks) {
    plant.fertilize_stacks = 0
  }
  if (plant.growth_ms === undefined) {
    plant.growth_ms = Math.max(0, now - plant.planted_at)
    plant.last_growth_at = now
  } else if (now > plant.last_growth_at) {
    const dt_ms = now - plant.last_growth_at
    if (plant.growth_ms < base_total_ms) {
      plant.growth_ms += dt_ms * buffs.speed_mult
    }
    plant.last_growth_at = now
  }

  const g = plant.growth_ms
  if (g < s1_end) {
    return {
      stage: 0,
      progress: Math.max(0, Math.min(1, g / s1_end)),
      remaining_ms: Math.max(0, (s1_end - g) / buffs.speed_mult),
      buffs,
    }
  }
  if (g < s2_end) {
    const span = s2_end - s1_end
    return {
      stage: 1,
      progress: Math.max(0, Math.min(1, (g - s1_end) / span)),
      remaining_ms: Math.max(0, (s2_end - g) / buffs.speed_mult),
      buffs,
    }
  }
  if (g < base_total_ms) {
    const span = base_total_ms - s2_end
    return {
      stage: 2,
      progress: Math.max(0, Math.min(1, (g - s2_end) / span)),
      remaining_ms: Math.max(0, (base_total_ms - g) / buffs.speed_mult),
      buffs,
    }
  }
  if (!plant.grown_at) plant.grown_at = now
  return { stage: 3, progress: 1, remaining_ms: 0, grown_ago_ms: Math.max(0, now - plant.grown_at), buffs }
}

export function is_plant_type(block_type) {
  return Boolean(block_type && (block_type === "clover" || plant_defs[block_type]))
}

export function get_plant_stage_img(key, stage) {
  const plant = state.plants.get(key)
  const imgs = plant && state.plant_imgs[plant.type] ? state.plant_imgs[plant.type].stages : null
  return (imgs && imgs[stage]) || state.clover_imgs[stage] || null
}

export function is_opaque(col, row, y) {
  if (y < min_y) return false
  const nk = voxel_num_key(col, row, y)
  const cached = opaque_cache.get(nk)
  if (cached !== undefined) return cached
  let res = false
  if (is_solid(col, row, y)) {
    const placed = state.placed_voxels.size > 0 ? state.placed_voxels.get(`${col},${row},${y}`) : null
    if (placed === "sign" || placed === "rock" || placed === "hole" || placed === "lilypad" || is_plant_type(placed)) {
      res = false
    } else if (!placed && y === get_base_level(col, row) + 1 && has_natural_rock(col, row)) {
      res = false
    } else {
      res = true
    }
  }
  opaque_cache.set(nk, res)
  return res
}

export function is_voxel_exposed(col, row, y) {
  const is_odd = Math.abs(row % 2) === 1
  const dx = is_odd ? 0 : -1
  return (
    !is_opaque(col, row, y + 1) ||
    !is_opaque(col + dx, row + 1, y) ||
    !is_opaque(col + dx + 1, row + 1, y)
  )
}

export function get_top_solid_y(col, row, max_y) {
  const top = get_col_max_y(col, row)
  const start = max_y !== undefined ? Math.min(top, max_y) : top
  for (let y = start; y >= min_y; y--) {
    if (is_solid(col, row, y)) return y
  }
  return min_y - 1
}

// picking --------------------
function point_in_diamond(px, py, cx, top_y) {
  const cy = top_y + half_tile_h
  const nx = Math.abs(px - cx) / half_tile_w
  const ny = Math.abs(py - cy) / half_tile_h
  return nx + ny <= 1
}

function get_hit_face(px, py, cx, top_y, draw_y, top_exposed) {
  if (top_exposed && point_in_diamond(px, py, cx, top_y)) return "top"
  const bottom_y = draw_y + sprite_size
  if (py > top_y + half_tile_h && py <= bottom_y && Math.abs(px - cx) <= half_tile_w) {
    const side_bottom = top_y + half_tile_h + step_px
    const ny = (py - side_bottom) / half_tile_h
    if (py <= side_bottom || Math.abs(px - cx) / half_tile_w + ny <= 1) {
      return px < cx ? "left" : "right"
    }
  }
  return null
}

const sprite_alpha_cache = new WeakMap()

function is_sprite_pixel_solid(img, px, py) {
  if (!img || px < 0 || py < 0 || px >= img.width || py >= img.height) return false
  let data = sprite_alpha_cache.get(img)
  if (!data) {
    const off = document.createElement("canvas")
    off.width = img.width
    off.height = img.height
    const octx = off.getContext("2d")
    octx.drawImage(img, 0, 0)
    data = octx.getImageData(0, 0, img.width, img.height).data
    sprite_alpha_cache.set(img, data)
  }
  return data[(py * img.width + px) * 4 + 3] > 20
}

export function pick_plant(mx, my) {
  if (state.plants.size === 0) return null
  const mid_level = Math.floor(height_levels / 2)
  let best = null
  for (const key of state.plants.keys()) {
    const [col, row, y] = key.split(",").map(Number)
    const img_c = get_plant_stage_img(key, get_clover_info(key).stage)
    if (!img_c) continue
    const pos = tile_to_screen(col, row)
    const lift = (y - 1 - mid_level) * step_px
    const cx = pos.x + half_tile_w - state.cam_x
    const soil_top_y = pos.y - sprite_pad_y - lift - state.cam_y + 3
    const dx = Math.round(cx - img_c.width / 2)
    const dy = Math.round(soil_top_y + half_tile_h - img_c.height + 3)
    const px = Math.floor(mx - dx)
    const py = Math.floor(my - dy)
    if (px < 0 || py < 0 || px >= img_c.width || py >= img_c.height) continue
    if (!is_sprite_pixel_solid(img_c, px, py)) continue

    // pick the frontmost plant matching render order (row, col, y)
    if (
      !best ||
      row > best.row ||
      (row === best.row && col > best.col) ||
      (row === best.row && col === best.col && y > best.y)
    ) {
      best = { key, col, row, y }
    }
  }
  return best ? best.key : null
}

export function pick_water_tile(mx, my) {
  const bounds = get_visible_bounds()
  const mid_level = Math.floor(height_levels / 2)
  const water_dip = Math.round(step_px * 0.45)
  for (let row = bounds.end_row; row >= bounds.start_row; row--) {
    for (let col = bounds.end_col; col >= bounds.start_col; col--) {
      const base = get_base_level(col, row)
      if (base >= water_level) continue
      if (is_solid(col, row, water_level)) continue
      const pos = tile_to_screen(col, row)
      const lift = (water_level - mid_level) * step_px
      const draw_x = Math.round(pos.x - sprite_pad_x - state.cam_x)
      const draw_y = Math.round(pos.y - sprite_pad_y - lift - state.cam_y + water_dip)
      const cx = draw_x + sprite_pad_x + half_tile_w
      const top_y = draw_y + 3
      if (point_in_diamond(mx, my, cx, top_y)) {
        return { col, row, y: water_level }
      }
    }
  }
  return null
}

export function pick_tile(mx, my) {
  const bounds = get_visible_bounds()
  const mid_level = Math.floor(height_levels / 2)
  // check front to back and top to bottom, raycasting straight through water
  for (let row = bounds.end_row; row >= bounds.start_row; row--) {
    for (let col = bounds.end_col; col >= bounds.start_col; col--) {
      const base = get_base_level(col, row)
      const top_y_limit = get_col_max_y(col, row)
      const pos = tile_to_screen(col, row)
      const draw_x = Math.round(pos.x - sprite_pad_x - state.cam_x)
      const cx = draw_x + sprite_pad_x + half_tile_w

      for (let y = top_y_limit; y >= min_y; y--) {
        if (!is_solid(col, row, y)) continue
        if (!is_voxel_exposed(col, row, y)) continue

        const lift = (y - mid_level) * step_px
        const draw_y = Math.round(pos.y - sprite_pad_y - lift - state.cam_y)
        const top_y = draw_y + 3
        const top_exposed = !is_solid(col, row, y + 1)

        const face = get_hit_face(mx, my, cx, top_y, draw_y, top_exposed)
        if (face) {
          const block_type = get_voxel_type(col, row, y)
          if (is_plant_type(block_type) && state.selected_slot !== "dig") {
            const info = get_clover_info(`${col},${row},${y}`)
            // pass straight through growing plants so tiles behind them stay easy to target
            if (state.selected_slot !== "till" || info.stage < 3) continue
          }
          return {
            col,
            row,
            y,
            face,
            block_type,
            is_water: false,
            is_grass: block_type === "grass",
          }
        }
      }
    }
  }
  return null
}
