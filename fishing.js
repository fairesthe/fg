import { bump_slot, ctx, fishing_loot, fishing_streak, fishing_timing, half_tile_h, half_tile_w, height_levels, sprite_pad_x, sprite_pad_y, state, step_px, view_h, view_w, water_level } from "./config.js"
import { draw_pixel_text, get_mythic_rainbow } from "./ui.js"
import { get_base_level, get_clover_luck_bonus, get_visible_bounds, is_solid, pick_plant, tile_to_screen } from "./world.js"

const mirrored_rod_cache = new WeakMap()
let last_flipped = null
let last_tip_x = 0
let last_rod_right_x = 0
let on_yank_plant = null

export function set_fishing_yank_handler(fn) {
  on_yank_plant = fn
}

const CAST_LINE_LEN = 92
const IDLE_LINE_LEN = 14
const SEG_COUNT = 14
let cur_line_len = IDLE_LINE_LEN

// sprites --------------------
function get_mirrored_rod(img) {
  if (!img) return null
  const cached = mirrored_rod_cache.get(img)
  if (cached) return cached
  const off = document.createElement("canvas")
  off.width = img.width
  off.height = img.height
  const octx = off.getContext("2d")
  octx.imageSmoothingEnabled = false
  octx.translate(off.width, 0)
  octx.scale(-1, 1)
  octx.drawImage(img, 0, 0)
  mirrored_rod_cache.set(img, off)
  return off
}

function get_loot_icon(entry) {
  if (!entry) return null
  if (entry.type === "fishcoin") return state.fishcoin_img
  if (entry.type === "plantcoin") return state.plantcoin_img
  if (entry.type === "item" && entry.id) {
    if (entry.id === "wood") return state.wood_img
    if (entry.id === "golden_wood") return state.golden_wood_img
    if (entry.id === "move") return state.move_img
    if (entry.id === "sign") return state.sign_img
    if (entry.id === "lilypad") return state.lilypad_img
    if (state.fish_item_imgs[entry.id]) return state.fish_item_imgs[entry.id]
    if (state.plant_imgs[entry.id]) return state.plant_imgs[entry.id].seed
  }
  return null
}

// water helpers --------------------
function point_in_diamond(px, py, cx, top_y) {
  const cy = top_y + half_tile_h
  return Math.abs(px - cx) / half_tile_w + Math.abs(py - cy) / half_tile_h <= 1
}

let hole_mask_data = null
let hole_mask_w = 0
let hole_mask_h = 0

function get_hole_mask() {
  if (hole_mask_data) return hole_mask_data
  if (!state.hole_img) return null
  const off = document.createElement("canvas")
  off.width = state.hole_img.width
  off.height = state.hole_img.height
  const octx = off.getContext("2d")
  octx.drawImage(state.hole_img, 0, 0)
  hole_mask_w = off.width
  hole_mask_h = off.height
  hole_mask_data = octx.getImageData(0, 0, hole_mask_w, hole_mask_h).data
  return hole_mask_data
}

function is_screen_point_hole(mx, my) {
  if (!state.spawn_hole_key) return false
  const mask = get_hole_mask()
  if (!mask) return false
  const [col, row, y] = state.spawn_hole_key.split(",").map(Number)
  const mid_level = Math.floor(height_levels / 2)
  const pos = tile_to_screen(col, row)
  const lift = (y - mid_level) * step_px
  const draw_x = Math.round(pos.x - sprite_pad_x - state.cam_x)
  const draw_y = Math.round(pos.y - sprite_pad_y - lift - state.cam_y)
  const lx = Math.floor(mx - draw_x)
  const ly = Math.floor(my - draw_y)
  if (lx < 0 || ly < 0 || lx >= hole_mask_w || ly >= hole_mask_h) return false
  return mask[(ly * hole_mask_w + lx) * 4 + 3] > 0
}

function is_screen_point_water(mx, my) {
  const bounds = get_visible_bounds()
  const mid_level = Math.floor(height_levels / 2)
  const water_surface_offset = Math.round(step_px * 0.45)
  // check moved/placed water blocks first
  for (const [key, type] of state.placed_voxels) {
    if (type !== "water") continue
    const [col, row, y] = key.split(",").map(Number)
    const pos = tile_to_screen(col, row)
    const lift = (y - mid_level) * step_px
    const draw_x = Math.round(pos.x - sprite_pad_x - state.cam_x)
    const draw_y = Math.round(pos.y - sprite_pad_y - lift - state.cam_y)
    const cx = draw_x + sprite_pad_x + half_tile_w
    const top_y = draw_y + 3 + water_surface_offset
    if (point_in_diamond(mx, my, cx, top_y)) return true
  }
  for (let row = bounds.end_row; row >= bounds.start_row; row--) {
    for (let col = bounds.end_col; col >= bounds.start_col; col--) {
      const base = get_base_level(col, row)
      if (base >= water_level) continue
      if (is_solid(col, row, water_level)) continue
      const pos = tile_to_screen(col, row)
      const lift = (water_level - mid_level) * step_px
      const draw_x = Math.round(pos.x - sprite_pad_x - state.cam_x)
      const draw_y = Math.round(pos.y - sprite_pad_y - lift - state.cam_y)
      const cx = draw_x + sprite_pad_x + half_tile_w
      const top_y = draw_y + 3 + water_surface_offset
      if (point_in_diamond(mx, my, cx, top_y)) return true
    }
  }
  return false
}

function spawn_water_splash(x, y, count = 16, gentle = false) {
  const colors = ["#ffffff", "#cfeaff", "#7fc4f5", "#4fa0e0"]
  for (let i = 0; i < count; i++) {
    const angle = -Math.PI * 0.15 - Math.random() * Math.PI * 0.7
    const speed = gentle ? 10 + Math.random() * 18 : 20 + Math.random() * 36
    state.fishing_cast.splashes.push({
      x: x + state.cam_x + (Math.random() - 0.5) * 6,
      y: y + state.cam_y + (Math.random() - 0.5) * 3,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: gentle ? (Math.random() < 0.4 ? 2 : 1) : Math.random() < 0.45 ? 3 : 2,
      color: colors[Math.floor(Math.random() * colors.length)],
      life: 0,
      max_life: gentle ? 0.5 + Math.random() * 0.35 : 0.75 + Math.random() * 0.45,
    })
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
    p.vy += 95 * dt
    const alpha = Math.max(0, 1 - p.life / p.max_life)
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.fillStyle = p.color
    ctx.fillRect(Math.round(p.x - state.cam_x), Math.round(p.y - state.cam_y), p.size, p.size)
    ctx.restore()
  }
  return splashes.length > 0
}

// loot --------------------
function pick_fishing_loot() {
  if (fishing_loot.length === 0) return { type: "fishcoin", min: 10, max: 25 }
  const golden = state.has_golden_rod
  let total = 0
  for (const entry of fishing_loot) {
    total += entry.weight * (golden && entry.rare ? 2.5 : 1)
  }
  let r = Math.random() * total
  for (const entry of fishing_loot) {
    r -= entry.weight * (golden && entry.rare ? 2.5 : 1)
    if (r <= 0) return entry
  }
  return fishing_loot[0]
}

function push_fishing_drop(sx, sy, type, value, is_item, target_x, target_y) {
  const angle = Math.random() * Math.PI * 2
  const speed = 18 + Math.random() * 22
  state.coin_drops.push({
    type,
    value,
    is_item,
    x: sx,
    y: sy,
    vx: Math.cos(angle) * speed,
    vy: -38 - Math.random() * 22,
    age: 0,
    delay: 0.25 + Math.random() * 0.2,
    target_x,
    target_y,
  })
}

function award_fishing_catch(sx, sy, catch_data) {
  const entry = catch_data ? catch_data.entry : pick_fishing_loot()
  const base_amount = catch_data ? catch_data.amount : entry.min + Math.floor(Math.random() * Math.max(1, entry.max - entry.min + 1))
  const is_coin = entry.type === "fishcoin" || entry.type === "plantcoin"
  const streak_mult = is_coin ? 1 + Math.min(state.fishing_cast.streak || 0, fishing_streak.max_stacks) * fishing_streak.bonus_per_catch : 1
  const amount = Math.round(base_amount * streak_mult)

  if (entry.type === "item" && entry.id === "super_till") {
    state.has_super_till = true
    bump_slot("till")
    return
  }

  if (is_coin) {
    const visual_count = Math.min(4, Math.max(1, Math.round(Math.log10(amount + 1) * 2)))
    const base_val = Math.floor(amount / visual_count)
    const remainder = amount - base_val * visual_count
    const target_y = entry.type === "fishcoin" ? 12 : 33
    for (let i = 0; i < visual_count; i++) {
      const val = i === visual_count - 1 ? base_val + remainder : base_val
      push_fishing_drop(sx, sy, entry.type, val, false, view_w - 12, target_y)
    }
  } else if (entry.type === "item" && entry.id) {
    const target_y = Math.round(view_h / 2)
    for (let i = 0; i < amount; i++) {
      push_fishing_drop(sx, sy, entry.id, 1, true, 16, target_y)
    }
    bump_slot(entry.id)
  }
}

// streak --------------------
function lose_streak(cast, fallback_y) {
  if ((cast.streak || 0) >= 1) {
    cast.lost_streak = {
      label: `${cast.streak}x`,
      x: last_rod_right_x + 4,
      y: (state.mouse_pos ? state.mouse_pos.y : fallback_y) + 2,
      vx: 14,
      vy: -24,
      angle: 0,
      vangle: 1.6,
      life: 0,
      max_life: 1.0,
    }
  }
  cast.streak = 0
  cast.streak_scale = 1
}

function draw_streak(cast, rod_x, rod_img_w, tip_y, step_dt) {
  if ((cast.streak || 0) >= 1) {
    const s = cast.streak_scale || 1
    cast.streak_scale = s > 1.005 ? 1 + (s - 1) * Math.max(0, 1 - step_dt * 8) : 1
    const sx = rod_x + rod_img_w + 4
    const bob = Math.round(Math.sin(performance.now() * 0.009) * 1)
    const sy = tip_y + 2 + bob
    const label = `${cast.streak}x`
    const col =
      cast.streak >= 20
        ? get_mythic_rainbow()
        : cast.streak >= 10
          ? "#ffe066"
          : cast.streak >= 5
            ? "#8ee06b"
            : "#ffffff"
    ctx.save()
    ctx.translate(Math.round(sx), Math.round(sy + 4))
    ctx.scale(cast.streak_scale, cast.streak_scale)
    draw_pixel_text(label, 1, 1, 16, "#000000", "left", "middle")
    draw_pixel_text(label, 0, 0, 16, col, "left", "middle")
    ctx.restore()
  }

  if (!cast.lost_streak) return
  const ls = cast.lost_streak
  ls.life += step_dt
  if (ls.life >= ls.max_life) {
    cast.lost_streak = null
    return
  }
  ls.x += ls.vx * step_dt
  ls.y += ls.vy * step_dt
  ls.vy += 120 * step_dt
  ls.angle += ls.vangle * step_dt
  if (!ls.sprite) {
    const tmp = document.createElement("canvas")
    tmp.width = 48
    tmp.height = 16
    const tctx = tmp.getContext("2d")
    tctx.imageSmoothingEnabled = false
    tctx.font = '16px "BetterPixels", monospace'
    tctx.textBaseline = "middle"
    tctx.textAlign = "center"
    tctx.fillStyle = "#e06b6b"
    tctx.fillText(ls.label, 24, 8)
    ls.sprite = tctx.getImageData(0, 0, 48, 16)
  }
  const cos = Math.cos(ls.angle)
  const sin = Math.sin(ls.angle)
  const data = ls.sprite.data
  const cx = Math.round(ls.x + 8)
  const cy = Math.round(ls.y)
  ctx.save()
  ctx.globalAlpha = Math.max(0, 1 - ls.life / ls.max_life)
  ctx.fillStyle = "#e06b6b"
  for (let py = 0; py < 16; py++) {
    for (let px = 0; px < 48; px++) {
      if (data[(py * 48 + px) * 4 + 3] < 128) continue
      const rx = px - 24
      const ry = py - 8
      ctx.fillRect(Math.round(cx + rx * cos - ry * sin), Math.round(cy + rx * sin + ry * cos), 1, 1)
    }
  }
  ctx.restore()
}

// fish ai --------------------
function reset_fish_wait(cast) {
  const { luck_bonus } = get_clover_luck_bonus()
  const base_min = state.has_golden_rod ? fishing_timing.golden_wait_min : fishing_timing.wait_min
  const base_max = state.has_golden_rod ? fishing_timing.golden_wait_max : fishing_timing.wait_max
  const speed = 1 + Math.min(0.5, luck_bonus * 0.25)
  cast.fish_state = "waiting"
  cast.fish_timer = (base_min + Math.random() * (base_max - base_min)) / speed
  cast.spook_score = 0
}

function spook_fish(cast, bob_x, bob_y) {
  const fx = cast.fish_x - state.cam_x
  const fy = cast.fish_y - state.cam_y
  const dx = fx - bob_x
  const dy = fy - bob_y
  const dist = Math.hypot(dx, dy) || 1
  cast.fish_vx = (dx / dist) * 58
  cast.fish_vy = (dy / dist) * 58
  cast.fish_state = "spooked"
  cast.fish_timer = 0.75
  cast.spook_score = 0
  spawn_water_splash(fx, fy, 5, true)
}

function update_fish_ai(cast, step_dt, bob_x, bob_y) {
  if (cast.last_mx !== null && state.mouse_pos) {
    const mdist = Math.hypot(state.mouse_pos.x - cast.last_mx, state.mouse_pos.y - cast.last_my)
    cast.spook_score = Math.max(0, cast.spook_score - step_dt * 8) + mdist * 1.1
  }
  if (state.mouse_pos) {
    cast.last_mx = state.mouse_pos.x
    cast.last_my = state.mouse_pos.y
  }

  let ox = 0
  let oy = 0
  if (cast.nibble_timer > 0) {
    cast.nibble_timer = Math.max(0, cast.nibble_timer - step_dt)
    oy += Math.sin(cast.nibble_timer * 14) * 2.0
  }

  if (cast.fish_state === "idle") {
    reset_fish_wait(cast)
  } else if (cast.fish_state === "waiting") {
    cast.fish_timer -= step_dt
    if (cast.fish_timer <= 0) {
      const ang = Math.random() * Math.PI * 2
      const dist = 28 + Math.random() * 14
      cast.fish_dir_x = Math.cos(ang)
      cast.fish_dir_y = Math.sin(ang) * 0.6
      cast.fish_x = cast.world_x + cast.fish_dir_x * dist
      cast.fish_y = cast.world_y + cast.fish_dir_y * dist
      cast.fish_state = "approaching"
      cast.fish_age = 0
      cast.nibbles_left = Math.random() < 0.55 ? (Math.random() < 0.4 ? 2 : 1) : 0
      cast.spook_score = 0
    }
  } else if (cast.fish_state === "approaching") {
    cast.fish_age = (cast.fish_age || 0) + step_dt
    if (cast.spook_score > 7) {
      spook_fish(cast, bob_x, bob_y)
    } else {
      const fdx = cast.world_x - cast.fish_x
      const fdy = cast.world_y - cast.fish_y
      const fdist = Math.hypot(fdx, fdy) || 0.0001
      cast.fish_x += (fdx / fdist) * 16 * step_dt
      cast.fish_y += (fdy / fdist) * 16 * step_dt
      if (fdist < 5) {
        if (cast.nibbles_left > 0) {
          cast.nibbles_left--
          cast.nibble_timer = 0.45
          spawn_water_splash(bob_x, bob_y, 5, true)
          if (Math.random() < 0.2) {
            spook_fish(cast, bob_x, bob_y)
          } else {
            cast.fish_state = "retreat"
            cast.fish_timer = 0.75
          }
        } else {
          cast.fish_state = "bite"
          cast.fish_timer = 2.2
          spawn_water_splash(bob_x, bob_y, 12, false)
        }
      }
    }
  } else if (cast.fish_state === "retreat") {
    cast.fish_x += (cast.fish_dir_x || 1) * 16 * step_dt
    cast.fish_y += (cast.fish_dir_y || 0) * 16 * step_dt
    cast.fish_timer -= step_dt
    if (cast.fish_timer <= 0) cast.fish_state = "approaching"
  } else if (cast.fish_state === "bite") {
    const bt = performance.now() * 0.001
    ox += Math.sin(bt * 28) * 2.5
    oy += 4 + Math.cos(bt * 22) * 2.0
    cast.bite_splash_timer = (cast.bite_splash_timer || 0) - step_dt
    if (cast.bite_splash_timer <= 0) {
      spawn_water_splash(bob_x, bob_y, 3, false)
      cast.bite_splash_timer = 0.08
    }
    cast.fish_timer -= step_dt
    if (cast.fish_timer <= 0) spook_fish(cast, bob_x, bob_y)
  } else if (cast.fish_state === "spooked") {
    cast.fish_x += cast.fish_vx * step_dt
    cast.fish_y += cast.fish_vy * step_dt
    cast.fish_timer -= step_dt
    if (cast.fish_timer <= 0) reset_fish_wait(cast)
  }

  return { ox, oy }
}

function draw_bobber_drop_shadow(cast) {
  let sx = 0
  let sy = 0
  let alpha = 0.35
  if (cast.active && cast.dropping) {
    sx = Math.round(cast.world_x - state.cam_x)
    sy = Math.round(cast.world_y - state.cam_y)
  } else if (!cast.active && !cast.reeling_in && state.mouse_pos) {
    sx = Math.round(state.mouse_pos.x)
    sy = Math.round(state.mouse_pos.y + CAST_LINE_LEN * 0.85)
  } else {
    return
  }
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.fillStyle = "#081420"
  const rows = [
    { x: sx - 2, y: sy - 1, w: 4 },
    { x: sx - 3, y: sy, w: 6 },
    { x: sx - 2, y: sy + 1, w: 4 },
  ]
  for (const r of rows) {
    ctx.fillRect(r.x, r.y, r.w, 1)
  }
  ctx.restore()
}

function draw_fish_shadow(cast) {
  if (!cast.active || !cast.in_water || cast.dropping) return
  if (cast.fish_state !== "approaching" && cast.fish_state !== "retreat" && cast.fish_state !== "spooked") return
  const fade_in = Math.min(1, (cast.fish_age || 0) / 0.9)
  const fade = cast.fish_state === "spooked" ? Math.max(0, cast.fish_timer / 0.75) : fade_in
  const t = performance.now() * 0.009
  const fx = Math.round(cast.fish_x - state.cam_x)
  const fy = Math.round(cast.fish_y - state.cam_y)
  ctx.save()
  ctx.globalAlpha = fade * 0.55
  ctx.fillStyle = "#081420"
  const rows = [
    { x: fx - 4 + Math.round(Math.sin(t) * 1.1), y: fy - 1, w: 8 },
    { x: fx - 6 + Math.round(Math.sin(t + 1.4) * 1.2), y: fy, w: 12 },
    { x: fx - 4 + Math.round(Math.sin(t + 2.8) * 1.1), y: fy + 1, w: 8 },
  ]
  for (const r of rows) {
    for (let px = r.x; px < r.x + r.w; px++) {
      if (is_screen_point_water(px, r.y)) {
        ctx.fillRect(px, r.y, 1, 1)
      }
    }
  }
  ctx.restore()
}

// rope --------------------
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

function update_rope(nodes, tip_x, tip_y, bob_x, bob_y, seg_len, cast_active, flipped, step_dt) {
  if (nodes.length !== SEG_COUNT) {
    nodes.length = 0
    for (let i = 0; i < SEG_COUNT; i++) {
      nodes.push({ x: tip_x, y: tip_y + i * seg_len, ox: tip_x, oy: tip_y + i * seg_len })
    }
  } else if (last_flipped !== null && flipped !== last_flipped && !cast_active) {
    const shift_x = tip_x - last_tip_x
    for (const n of nodes) {
      n.x += shift_x
      n.ox += shift_x
    }
  }

  nodes[0].x = tip_x
  nodes[0].y = tip_y
  nodes[0].ox = tip_x
  nodes[0].oy = tip_y

  const grav = (cast_active ? 520 : 320) * step_dt * step_dt
  const damp = Math.pow(0.92, step_dt * 60)
  for (let i = 1; i < SEG_COUNT; i++) {
    const n = nodes[i]
    const vx = (n.x - n.ox) * damp
    const vy = (n.y - n.oy) * damp
    n.ox = n.x
    n.oy = n.y
    n.x += vx
    n.y += vy + grav
  }

  for (let iter = 0; iter < 12; iter++) {
    nodes[0].x = tip_x
    nodes[0].y = tip_y
    if (cast_active) {
      nodes[SEG_COUNT - 1].x = bob_x
      nodes[SEG_COUNT - 1].y = bob_y
    }
    for (let i = 0; i < SEG_COUNT - 1; i++) {
      const a = nodes[i]
      const b = nodes[i + 1]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const dist = Math.hypot(dx, dy) || 0.0001
      const diff = (dist - seg_len) / dist
      if (i === 0) {
        b.x -= dx * diff
        b.y -= dy * diff
      } else if (cast_active && i === SEG_COUNT - 2) {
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
}

// api --------------------
export function toggle_fishing_cast(mx, my) {
  const cast = state.fishing_cast
  if (cast.active && !cast.reeling_in) {
    if (cast.hooked_plant_key) {
      if (on_yank_plant) on_yank_plant(cast.hooked_plant_key)
      if ((state.coins.fishcoin || 0) > 0) {
        state.coins.fishcoin -= 1
        cast.caught_loot = { entry: { type: "fishcoin" }, amount: 1 }
      } else {
        cast.caught_loot = { entry: { type: "fishcoin" }, amount: 0 }
      }
      cast.hooked_plant_key = null
      cast.reeling_in = true
      cast.dropping = false
      cast.in_water = false
      return
    }
    if (cast.fish_state === "bite") {
      const bx = cast.world_x - state.cam_x
      const by = cast.world_y - state.cam_y
      spawn_water_splash(bx, by, 20, false)
      cast.streak = (cast.streak || 0) + 1
      cast.streak_scale = 1.45
      const entry = pick_fishing_loot()
      const amount = entry.min + Math.floor(Math.random() * Math.max(1, entry.max - entry.min + 1))
      cast.caught_loot = { entry, amount }
    } else if (cast.fish_state === "approaching" || cast.fish_state === "retreat") {
      spook_fish(cast, cast.world_x - state.cam_x, cast.world_y - state.cam_y)
      cast.caught_loot = null
    } else {
      lose_streak(cast, cast.world_y - state.cam_y)
      cast.caught_loot = null
    }
    cast.fish_state = "idle"
    cast.reeling_in = true
    cast.dropping = false
    cast.in_water = false
    cast.in_hole = false
    return
  }
  if (cast.reeling_in) return
  const drop_dist = CAST_LINE_LEN * 0.85
  cast.active = true
  cast.reeling_in = false
  cast.dropping = true
  cast.world_x = mx + state.cam_x
  cast.world_y = my + drop_dist + state.cam_y
  cast.drop_world_y = my + 4 + state.cam_y
  cast.drop_vy = 10
  cast.line_len = CAST_LINE_LEN
  cast.bob_phase = 0
  cast.in_water = false
  cast.in_hole = false
  cast.hole_depth = 0
  cast.fish_state = "idle"
  cast.hooked_plant_key = null
  cast.spook_score = 0
  cast.last_mx = mx
  cast.last_my = my
}

export function reset_fishing_physics() {
  state.fishing_cast.spook_score = 0
  for (const n of state.fishing_nodes) {
    n.ox = n.x
    n.oy = n.y
  }
}

export function update_and_draw_fishing(dt) {
  const cast = state.fishing_cast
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
    if ((cast.streak || 0) >= 1) lose_streak(cast, state.mouse_pos ? state.mouse_pos.y : 0)
    cast.active = false
    cast.reeling_in = false
    cast.in_water = false
    cast.in_hole = false
    cast.dropping = false
    cast.hooked_plant_key = null
    cur_line_len = IDLE_LINE_LEN
    state.fishing_nodes.length = 0
    last_flipped = null
    return update_and_draw_splashes(dt)
  }

  if (!rod_visible || !state.rod_img) {
    if (!cast.active) {
      state.fishing_nodes.length = 0
      last_flipped = null
    }
    return update_and_draw_splashes(dt) || cast.active
  }

  const base_rod = state.has_golden_rod && state.golden_rod_img ? state.golden_rod_img : state.rod_img
  const flipped = state.cam_x < 0
  const rod_img = flipped ? get_mirrored_rod(base_rod) : base_rod
  const tip_offset_x = flipped ? rod_img.width - 29 : 28
  const rod_x = Math.round(state.mouse_pos.x - tip_offset_x)
  const rod_y = Math.round(state.mouse_pos.y - 1)
  const tip_x = rod_x + tip_offset_x
  const tip_y = rod_y + 1
  const step_dt = Math.min(0.05, Math.max(0.001, dt))

  let bob_x = cast.world_x - state.cam_x
  let bob_y = cast.world_y - state.cam_y

  if (cast.active) {
    if (cast.reeling_in) {
      cur_line_len = Math.max(IDLE_LINE_LEN, cur_line_len - 135 * step_dt)
      const dx = bob_x - tip_x
      const dy = bob_y - tip_y
      const dist = Math.hypot(dx, dy) || 0.0001
      if (cur_line_len <= IDLE_LINE_LEN + 0.5 || dist <= IDLE_LINE_LEN + 2) {
        if (cast.caught_loot) {
          if (cast.caught_loot.amount > 0) award_fishing_catch(tip_x, tip_y + 12, cast.caught_loot)
          cast.caught_loot = null
        }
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
        const in_hole = !cast.in_water && is_screen_point_hole(bob_x, bob_y)
        if (cast.in_water) spawn_water_splash(bob_x, bob_y, 6, true)
        else if (in_hole) {
          cast.in_water = true
          cast.in_hole = true
        } else {
          const pkey = pick_plant(bob_x, bob_y)
          const plant = pkey ? state.plants.get(pkey) : null
          if (plant && plant.last_stage >= 3 && on_yank_plant) {
            cast.hooked_plant_key = pkey
            lose_streak(cast, bob_y)
          } else {
            lose_streak(cast, bob_y)
            cast.reeling_in = true
          }
        }
      } else {
        bob_y = cast.drop_world_y - state.cam_y
      }
    } else if (cast.in_hole) {
      if (!is_screen_point_hole(bob_x, bob_y)) {
        cast.in_hole = false
        cast.in_water = false
        cast.reeling_in = true
      } else {
        // let the normal fishing rope move freely without locking bobber
        cur_line_len = cast.line_len
        const dx = bob_x - tip_x
        const dy = bob_y - tip_y
        const dist = Math.hypot(dx, dy) || 1
        if (dist > cur_line_len) {
          bob_x = tip_x + (dx / dist) * cur_line_len
          bob_y = tip_y + (dy / dist) * cur_line_len
          cast.world_x = bob_x + state.cam_x
          cast.world_y = bob_y + state.cam_y
        }
      }
    } else if (cast.hooked_plant_key) {
      const dist = Math.hypot(tip_x - bob_x, tip_y - bob_y)
      if (dist > 140 || !state.plants.has(cast.hooked_plant_key)) {
        cast.hooked_plant_key = null
        cast.reeling_in = true
      }
      cur_line_len = Math.min(140, Math.max(IDLE_LINE_LEN, dist))
    } else {
      cur_line_len = cast.line_len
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
        if (now_water && !cast.in_water) spawn_water_splash(bob_x, bob_y)
        else if (now_water && move_dist > 0.8) spawn_water_splash(bob_x, bob_y, 2, true)
        else if (!now_water) {
          lose_streak(cast, bob_y)
          cast.reeling_in = true
        }
        cast.in_water = now_water
      }
      if (cast.in_water) {
        cast.bob_phase += step_dt * 3.2
        bob_y += Math.sin(cast.bob_phase) * 1.4
        const off = update_fish_ai(cast, step_dt, bob_x, bob_y)
        bob_x += off.ox
        bob_y += off.oy
      } else {
        cast.fish_state = "idle"
      }
    }
  } else {
    cur_line_len = IDLE_LINE_LEN
  }

  const nodes = state.fishing_nodes
  const seg_len = cur_line_len / (SEG_COUNT - 1)
  update_rope(nodes, tip_x, tip_y, bob_x, bob_y, seg_len, cast.active, flipped, step_dt)
  last_flipped = flipped
  last_tip_x = tip_x
  last_rod_right_x = rod_x + rod_img.width

  const bobber_idx = cast.active ? SEG_COUNT - 1 : SEG_COUNT - 2
  const hook_idx = SEG_COUNT - 1
  const bobber_in_water = cast.active && cast.in_water && !cast.dropping
  const draw_bobber = () => {
    if (!state.bobber_img) return
    const b = nodes[bobber_idx]
    ctx.drawImage(
      state.bobber_img,
      Math.round(b.x - state.bobber_img.width / 2),
      Math.round(b.y - state.bobber_img.height / 2)
    )
  }

  draw_bobber_drop_shadow(cast)
  draw_fish_shadow(cast)
  if (bobber_in_water && !cast.in_hole && cast.fish_state !== "bite") draw_bobber()

  ctx.fillStyle = "#e8e8e8"
  if (cast.active) {
    const mid = nodes[Math.floor(SEG_COUNT / 2)]
    const p0 = nodes[0]
    const raw_p2 = nodes[SEG_COUNT - 1]
    const bobber_top_offset = bobber_in_water && state.bobber_img ? Math.floor(state.bobber_img.height / 2) : 0
    const p2 = { x: Math.round(raw_p2.x), y: Math.round(raw_p2.y) - bobber_top_offset }
    const ctrl_x = mid.x
    const ctrl_y = mid.y * 1.15 - (p0.y + p2.y) * 0.075
    const steps = 28
    let prev_x = p0.x
    let prev_y = p0.y
    for (let s = 1; s <= steps; s++) {
      const t = s / steps
      const inv = 1 - t
      const cx = inv * inv * p0.x + 2 * inv * t * ctrl_x + t * t * p2.x
      const cy = inv * inv * p0.y + 2 * inv * t * ctrl_y + t * t * p2.y
      draw_pixel_rope_line(prev_x, prev_y, cx, cy)
      prev_x = cx
      prev_y = cy
    }
    if (cast.in_hole) {
      const last_dx = p2.x - ctrl_x
      const last_dy = p2.y - ctrl_y
        if (last_dy < 0) {
          cast.in_hole = false
          cast.in_water = false
          cast.reeling_in = true
        } else {
          const last_len = Math.hypot(last_dx, last_dy) || 1
          const ux = last_dx / last_len
          const uy = last_dy / last_len
          ctx.save()
          const max_steps = 10
          for (let step = 1; step <= max_steps; step++) {
            const px = Math.round(p2.x + ux * step)
            const py = Math.round(p2.y + uy * step)
            if (!is_screen_point_hole(px, py)) break
            ctx.globalAlpha = Math.max(0, 1 - step / max_steps)
            ctx.fillRect(px, py, 1, 1)
          }
          ctx.restore()
        }
      }
    } else {
      for (let i = 0; i < SEG_COUNT - 1; i++) {
        draw_pixel_rope_line(nodes[i].x, nodes[i].y, nodes[i + 1].x, nodes[i + 1].y)
      }
    }

    if (!bobber_in_water && !cast.in_hole) draw_bobber()
    if (state.hook_img && !bobber_in_water && !cast.hooked_plant_key && !cast.in_hole) {
      const h = nodes[hook_idx]
      if (cast.reeling_in && cast.caught_loot) {
        const loot_img = get_loot_icon(cast.caught_loot.entry)
        if (loot_img) ctx.drawImage(loot_img, Math.round(h.x - 6), Math.round(h.y + 2), 12, 12)
      }
      ctx.drawImage(state.hook_img, Math.round(h.x - state.hook_img.width / 2), Math.round(h.y - 1))
    }

    ctx.drawImage(rod_img, rod_x, rod_y)
    draw_streak(cast, rod_x, rod_img.width, tip_y, step_dt)
    update_and_draw_splashes(dt)
    return true
  }
