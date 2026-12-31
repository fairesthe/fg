import { ctx, half_tile_h, half_tile_w, height_levels, sprite_pad_x, sprite_pad_y, state, step_px, water_level } from "./config.js"
import { get_base_level, get_visible_bounds, is_solid, pick_tile, tile_to_screen } from "./world.js"

let mirrored_rod_canvas = null
let last_flipped = null
let last_tip_x = 0

const CAST_LINE_LEN = 92
const IDLE_LINE_LEN = 14
let cur_line_len = IDLE_LINE_LEN

const BLOCK_WAKE_COLORS = {
  grass: ["#5e9143", "#4c7a36", "#73a852"],
  dirt: ["#6e4631", "#573524", "#82563d"],
  sand: ["#d9c27a", "#c7ad63", "#e3d192"],
  stone: ["#7c7c7c", "#666666", "#949494"],
  ore: ["#7c7c7c", "#f5d442", "#949494"],
  wood: ["#9c6e3b", "#7a5228", "#b88750"],
  golden_wood: ["#d9a738", "#f5d442", "#b88620"],
  rock: ["#8a8a8a", "#6e6e6e", "#a0a0a0"],
}

function get_mirrored_rod() {
  if (!state.rod_img) return null
  if (mirrored_rod_canvas) return mirrored_rod_canvas
  const off = document.createElement("canvas")
  off.width = state.rod_img.width
  off.height = state.rod_img.height
  const octx = off.getContext("2d")
  octx.imageSmoothingEnabled = false
  octx.translate(off.width, 0)
  octx.scale(-1, 1)
  octx.drawImage(state.rod_img, 0, 0)
  mirrored_rod_canvas = off
  return off
}

function point_in_diamond(px, py, cx, top_y) {
  const cy = top_y + half_tile_h
  return Math.abs(px - cx) / half_tile_w + Math.abs(py - cy) / half_tile_h <= 1
}

function is_screen_point_water(mx, my) {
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
      if (point_in_diamond(mx, my, cx, top_y)) return true
    }
  }
  return false
}

function spawn_water_splash(x, y, count = 16, gentle = false) {
  const colors = ["#ffffff", "#cfeaff", "#7fc4f5", "#4fa0e0"]
  for (let i = 0; i < count; i++) {
    const angle = -Math.PI * 0.15 - Math.random() * Math.PI * 0.7
    const speed = gentle ? 10 + Math.random() * 20 : 22 + Math.random() * 44
    state.fishing_cast.splashes.push({
      x: x + (Math.random() - 0.5) * 6,
      y: y + (Math.random() - 0.5) * 3,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: gentle ? 1 : Math.random() < 0.35 ? 2 : 1,
      color: colors[Math.floor(Math.random() * colors.length)],
      life: 0,
      max_life: gentle ? 0.25 + Math.random() * 0.2 : 0.45 + Math.random() * 0.35,
    })
  }
}

function spawn_land_wake(x, y, block_type) {
  const colors = BLOCK_WAKE_COLORS[block_type] || BLOCK_WAKE_COLORS.dirt
  for (let i = 0; i < 2; i++) {
    const angle = -Math.PI * 0.15 - Math.random() * Math.PI * 0.7
    const speed = 8 + Math.random() * 18
    state.fishing_cast.splashes.push({
      x: x + (Math.random() - 0.5) * 4,
      y: y + (Math.random() - 0.5) * 2,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: 1,
      color: colors[Math.floor(Math.random() * colors.length)],
      life: 0,
      max_life: 0.28 + Math.random() * 0.2,
    })
  }
}

export function toggle_fishing_cast(mx, my) {
  const cast = state.fishing_cast
  if (cast.active && !cast.reeling_in) {
    // start smoothly reeling the line back in instead of snapping
    cast.reeling_in = true
    cast.dropping = false
    cast.in_water = false
    return
  }
  if (cast.reeling_in) return
  // cast drops downward slowly from the tip before splashing into the target surface
  const drop_dist = CAST_LINE_LEN * 0.85
  const target_x = mx
  const target_y = my + drop_dist
  cast.active = true
  cast.reeling_in = false
  cast.dropping = true
  cast.world_x = target_x + state.cam_x
  cast.world_y = target_y + state.cam_y
  cast.drop_world_y = my + 4 + state.cam_y
  cast.drop_vy = 10
  cast.line_len = CAST_LINE_LEN
  cast.bob_phase = 0
  cast.in_water = false
}

function draw_pixel_rope_line(x0, y0, x1, y1) {
  let x = Math.round(x0)
  let y = Math.round(y0)
  const tx = Math.round(x1)
  const ty = Math.round(y1)
  const dx = Math.abs(tx - x)
  const dy = Math.abs(ty - y)
  const sx = x < tx ? 1 : -1
  const sy = y < ty ? 1 : -1
  let err = dx - dy
  while (true) {
    ctx.fillRect(x, y, 1, 1)
    if (x === tx && y === ty) break
    const e2 = err * 2
    if (e2 > -dy) {
      err -= dy
      x += sx
    }
    if (e2 < dx) {
      err += dx
      y += sy
    }
  }
}

function update_and_draw_splashes(dt) {
  const splashes = state.fishing_cast.splashes
  if (splashes.length === 0) return false
  for (let i = splashes.length - 1; i >= 0; i--) {
    const p = splashes[i]
    p.life += dt
    if (p.life >= p.max_life) {
      splashes.splice(i, 1)
      continue
    }
    p.x += p.vx * dt
    p.y += p.vy * dt
    p.vy += 180 * dt
    const alpha = Math.max(0, 1 - p.life / p.max_life)
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.fillStyle = p.color
    ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size)
    ctx.restore()
  }
  return splashes.length > 0
}

export function update_and_draw_fishing(dt) {
  const cast = state.fishing_cast
  const has_splashes = update_and_draw_splashes(dt)
  const rod_visible =
    state.selected_slot === "fish" &&
    state.mouse_pos &&
    !state.toolbar_hover &&
    !state.guide_hover &&
    !state.bag_hover &&
    !state.guide_open &&
    !state.hole_open &&
    !state.editing_sign_key

  if (state.selected_slot !== "fish") {
    cast.active = false
    cast.reeling_in = false
    cast.in_water = false
    cast.dropping = false
    cur_line_len = IDLE_LINE_LEN
    state.fishing_nodes.length = 0
    last_flipped = null
    return has_splashes
  }

  if (!rod_visible || !state.rod_img) {
    if (!cast.active) {
      state.fishing_nodes.length = 0
      last_flipped = null
    }
    return has_splashes || cast.active
  }

  // mirror rod based on which side of the map the camera is on
  // anchor the rod tip right at the mouse pointer so aiming casts feels natural
  const flipped = state.cam_x < 0
  const rod_img = flipped ? get_mirrored_rod() : state.rod_img
  const tip_offset_x = flipped ? rod_img.width - 29 : 28

  const rod_x = Math.round(state.mouse_pos.x - tip_offset_x)
  const rod_y = Math.round(state.mouse_pos.y - 1)
  const tip_x = rod_x + tip_offset_x
  const tip_y = rod_y + 1

  const nodes = state.fishing_nodes
  const seg_count = 14
  const step_dt = Math.min(0.05, Math.max(0.001, dt))

  let bob_x = cast.world_x - state.cam_x
  let bob_y = cast.world_y - state.cam_y

  if (cast.active) {
    if (cast.reeling_in) {
      // smoothly retract line back toward the rod tip
      cur_line_len = Math.max(IDLE_LINE_LEN, cur_line_len - 135 * step_dt)
      const dx = bob_x - tip_x
      const dy = bob_y - tip_y
      const dist = Math.hypot(dx, dy) || 0.0001
      if (cur_line_len <= IDLE_LINE_LEN + 0.5 || dist <= IDLE_LINE_LEN + 2) {
        cast.active = false
        cast.reeling_in = false
        cur_line_len = IDLE_LINE_LEN
      } else {
        const pull = Math.min(dist, cur_line_len)
        bob_x = tip_x + (dx / dist) * pull
        bob_y = tip_y + (dy / dist) * pull
        cast.world_x = bob_x + state.cam_x
        cast.world_y = bob_y + state.cam_y
      }
    } else if (cast.dropping) {
      // gentle drop while spooling line out
      cast.drop_vy += 135 * step_dt
      cast.drop_world_y += cast.drop_vy * step_dt
      cur_line_len = Math.min(cast.line_len, Math.max(IDLE_LINE_LEN, cast.drop_world_y - state.cam_y - tip_y + 10))
      if (cast.drop_world_y >= cast.world_y) {
        cast.drop_world_y = cast.world_y
        cast.dropping = false
        cur_line_len = cast.line_len
        bob_x = cast.world_x - state.cam_x
        bob_y = cast.world_y - state.cam_y
        cast.in_water = is_screen_point_water(bob_x, bob_y)
        if (cast.in_water) {
          spawn_water_splash(bob_x, bob_y)
        } else {
          const under = pick_tile(bob_x, bob_y)
          if (under) spawn_land_wake(bob_x, bob_y, under.block_type)
          cast.reeling_in = true
        }
      } else {
        bob_y = cast.drop_world_y - state.cam_y
      }
    } else {
      cur_line_len = cast.line_len
      // only drag the bobber once the rod pulls the line completely taut
      const dx = bob_x - tip_x
      const dy = bob_y - tip_y
      const dist = Math.hypot(dx, dy)
      if (dist > cur_line_len) {
        const nx = tip_x + (dx / dist) * cur_line_len
        const ny = tip_y + (dy / dist) * cur_line_len
        const move_dist = Math.hypot(nx - bob_x, ny - bob_y)
        cast.world_x = nx + state.cam_x
        cast.world_y = ny + state.cam_y
        bob_x = nx
        bob_y = ny
        const now_water = is_screen_point_water(bob_x, bob_y)
        if (now_water && !cast.in_water) {
          spawn_water_splash(bob_x, bob_y)
        } else if (now_water && move_dist > 0.8) {
          spawn_water_splash(bob_x, bob_y, 2, true)
        } else if (!now_water) {
          const under = pick_tile(bob_x, bob_y)
          if (under) spawn_land_wake(bob_x, bob_y, under.block_type)
          cast.reeling_in = true
        }
        cast.in_water = now_water
      }
      if (cast.in_water) {
        cast.bob_phase += step_dt * 3.2
        bob_y += Math.sin(cast.bob_phase) * 1.4
      }
    }
  } else {
    cur_line_len = IDLE_LINE_LEN
  }

  // keep line wound up short when not cast, smooth spooling during cast/reel
  const seg_len = cur_line_len / (seg_count - 1)
  const bobber_idx = cast.active ? seg_count - 1 : seg_count - 2
  const hook_idx = seg_count - 1

  if (nodes.length !== seg_count) {
    nodes.length = 0
    for (let i = 0; i < seg_count; i++) {
      nodes.push({ x: tip_x, y: tip_y + i * seg_len, ox: tip_x, oy: tip_y + i * seg_len })
    }
  } else if (last_flipped !== null && flipped !== last_flipped && !cast.active) {
    // shift existing nodes cleanly so flipping sides doesnt slam the rope
    const shift_x = tip_x - last_tip_x
    for (const n of nodes) {
      n.x += shift_x
      n.ox += shift_x
    }
  }
  last_flipped = flipped
  last_tip_x = tip_x

  // pin node 0 to the rod tip
  nodes[0].x = tip_x
  nodes[0].y = tip_y
  nodes[0].ox = tip_x
  nodes[0].oy = tip_y

  const grav = (cast.active ? 520 : 320) * step_dt * step_dt
  const damp = 0.92

  for (let i = 1; i < seg_count; i++) {
    const n = nodes[i]
    const vx = (n.x - n.ox) * damp
    const vy = (n.y - n.oy) * damp
    n.ox = n.x
    n.oy = n.y
    n.x += vx
    n.y += vy + grav
  }

  // relax distance constraints so the line bends smoothly without flat corners
  for (let iter = 0; iter < 12; iter++) {
    nodes[0].x = tip_x
    nodes[0].y = tip_y
    if (cast.active) {
      nodes[seg_count - 1].x = bob_x
      nodes[seg_count - 1].y = bob_y
    }
    for (let i = 0; i < seg_count - 1; i++) {
      const a = nodes[i]
      const b = nodes[i + 1]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const dist = Math.hypot(dx, dy) || 0.0001
      const diff = (dist - seg_len) / dist
      if (i === 0) {
        b.x -= dx * diff
        b.y -= dy * diff
      } else if (cast.active && i === seg_count - 2) {
        a.x += dx * diff
        a.y += dy * diff
      } else {
        a.x += dx * diff * 0.5
        a.y += dy * diff * 0.5
        b.x -= dx * diff * 0.5
        b.y -= dy * diff * 0.5
      }
    }
  }

  // draw line behind bobber and hook
  ctx.fillStyle = "#e8e8e8"
  for (let i = 0; i < seg_count - 1; i++) {
    draw_pixel_rope_line(nodes[i].x, nodes[i].y, nodes[i + 1].x, nodes[i + 1].y)
  }

  if (state.bobber_img) {
    const b = nodes[bobber_idx]
    ctx.drawImage(
      state.bobber_img,
      Math.round(b.x - state.bobber_img.width / 2),
      Math.round(b.y - state.bobber_img.height / 2)
    )
  }
  // hide hook when bobber is sitting in water
  if (state.hook_img && !(cast.active && cast.in_water && !cast.dropping)) {
    const h = nodes[hook_idx]
    ctx.drawImage(
      state.hook_img,
      Math.round(h.x - state.hook_img.width / 2),
      Math.round(h.y - 1)
    )
  }

  ctx.drawImage(rod_img, rod_x, rod_y)
  return true
}
