import {
  clover_stage_2_ms,
  clover_stage_3_ms,
  clover_stage_4_ms,
  half_tile_h,
  half_tile_w,
  height_levels,
  min_y,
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
  // pad top for low water tiles pushed down and bottom for high hills pushed up
  const pad_top = Math.ceil((mid_level * step_px) / half_tile_h) + 6
  const pad_bottom = Math.ceil(((height_levels - mid_level) * step_px) / half_tile_h) + 6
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
  if (base - y >= stone_depth) return "stone"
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

export function is_solid(col, row, y) {
  if (y < min_y) return false
  if (state.placed_voxels.size > 0 && state.placed_voxels.has(`${col},${row},${y}`)) return true
  const base = get_base_level(col, row)
  if (y === base + 1 && has_natural_rock(col, row)) {
    return !state.removed_voxels.has(`${col},${row},${y}`)
  }
  if (y > base) return false
  if (state.removed_voxels.size === 0) return true
  return !state.removed_voxels.has(`${col},${row},${y}`)
}

export function get_clover_info(key) {
  const plant = state.plants.get(key)
  const def = plant ? plant_defs[plant.type] : plant_defs.clover
  const total_ms = def ? def.grow_seconds * 1000 : clover_stage_4_ms
  const s1_end = total_ms * stage_split.s0
  const s2_end = s1_end + total_ms * stage_split.s1
  if (!plant) return { stage: 0, progress: 0, remaining_ms: s1_end }
  const elapsed = Date.now() - plant.planted_at
  if (elapsed < s1_end) {
    return {
      stage: 0,
      progress: Math.max(0, Math.min(1, elapsed / s1_end)),
      remaining_ms: Math.max(0, s1_end - elapsed),
    }
  }
  if (elapsed < s2_end) {
    const span = s2_end - s1_end
    return {
      stage: 1,
      progress: Math.max(0, Math.min(1, (elapsed - s1_end) / span)),
      remaining_ms: Math.max(0, s2_end - elapsed),
    }
  }
  if (elapsed < total_ms) {
    const span = total_ms - s2_end
    return {
      stage: 2,
      progress: Math.max(0, Math.min(1, (elapsed - s2_end) / span)),
      remaining_ms: Math.max(0, total_ms - elapsed),
    }
  }
  return { stage: 3, progress: 1, remaining_ms: 0 }
}

export function is_opaque(col, row, y) {
  if (!is_solid(col, row, y)) return false
  const placed = state.placed_voxels.size > 0 ? state.placed_voxels.get(`${col},${row},${y}`) : null
  if (placed === "sign" || placed === "rock" || placed === "clover" || placed === "hole") return false
  if (!placed && y === get_base_level(col, row) + 1 && has_natural_rock(col, row)) return false
  return true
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

export function pick_plant(mx, my) {
  if (state.plants.size === 0) return null
  const mid_level = Math.floor(height_levels / 2)
  for (const key of state.plants.keys()) {
    const [col, row, y] = key.split(",").map(Number)
    const img_c = state.clover_imgs[get_clover_info(key).stage]
    if (!img_c) continue
    const pos = tile_to_screen(col, row)
    const lift = (y - 1 - mid_level) * step_px
    const cx = pos.x + half_tile_w - state.cam_x
    const soil_top_y = pos.y - sprite_pad_y - lift - state.cam_y + 3
    const dx = Math.round(cx - img_c.width / 2)
    const dy = Math.round(soil_top_y + half_tile_h - img_c.height + 3)
    if (mx >= dx && mx <= dx + img_c.width && my >= dy && my <= dy + img_c.height) {
      return key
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
          if (block_type === "clover" && state.selected_slot === "till") {
            const info = get_clover_info(`${col},${row},${y}`)
            // let tilling pass through unready plants to tiles behind them
            if (info.stage < 3) continue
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
