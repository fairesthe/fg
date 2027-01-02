import {
  bump_coin,
  bump_slot,
  promote_slot_to_toolbar,
  ctx,
  half_tile_h,
  half_tile_w,
  height_levels,
  min_y,
  sprite_pad_y,
  state,
  step_px,
  tile_w,
  view_h,
  view_w,
} from "./config.js"
import { get_top_solid_y, tile_to_screen } from "./world.js"

const grass_particle_colors = ["#5e9143", "#4c7a36", "#73a852", "#6e4631", "#573524"]
const dirt_particle_colors = ["#6e4631", "#573524", "#82563d", "#45291c"]
const sand_particle_colors = ["#d9c27a", "#c7ad63", "#e3d192", "#b39952"]
const stone_particle_colors = ["#7c7c7c", "#666666", "#949494", "#4f4f4f"]
const rock_particle_colors = ["#8a8a8a", "#6e6e6e", "#a0a0a0", "#555555"]
const sign_particle_colors = ["#9c6e3b", "#7a5228", "#b88750", "#593b1c"]
const rainbow_particle_colors = ["#ff5c5c", "#ffa94d", "#ffe066", "#69db7c", "#4dabf7", "#da77f2"]
const palette_cache = new WeakMap()

function sample_tile_palette(img, fallback) {
  if (!img) return fallback
  const cached = palette_cache.get(img)
  if (cached) return cached

  const sample_canvas = document.createElement("canvas")
  sample_canvas.width = img.width
  sample_canvas.height = img.height
  const sample_ctx = sample_canvas.getContext("2d")
  sample_ctx.drawImage(img, 0, 0)
  const data = sample_ctx.getImageData(0, 0, img.width, img.height).data

  const top_colors = []
  const side_colors = []

  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const idx = (y * img.width + x) * 4
      if (data[idx + 3] < 200) continue
      const color = `rgb(${data[idx]}, ${data[idx + 1]}, ${data[idx + 2]})`
      if (y >= 16) {
        side_colors.push(color)
      } else if (y >= 3) {
        top_colors.push(color)
      }
    }
  }

  const palette = {
    top: top_colors.length > 0 ? top_colors : fallback,
    side: side_colors.length > 0 ? side_colors : fallback,
  }
  palette_cache.set(img, palette)
  return palette
}

function pick_particle_color(palette) {
  // bias toward the block side colors over the top face
  const list = Math.random() < 0.78 ? palette.side : palette.top
  return list[Math.floor(Math.random() * list.length)]
}

// particles --------------------
export function spawn_break_particles(col, row, level, block_type) {
  const pos = tile_to_screen(col, row)
  const mid_level = Math.floor(height_levels / 2)
  const ground_z = (level - mid_level) * step_px
  const cx = pos.x + half_tile_w
  const cy = pos.y - sprite_pad_y + 3 + half_tile_h
  let img = state.tile_img
  let fallback = grass_particle_colors
  if (block_type === "dirt") {
    img = state.dirt_img
    fallback = dirt_particle_colors
  } else if (block_type === "sand") {
    img = state.sand_img
    fallback = sand_particle_colors
  } else if (block_type === "stone") {
    img = state.stone_img
    fallback = stone_particle_colors
  } else if (block_type === "rock") {
    img = state.rock_img
    fallback = rock_particle_colors
  } else if (block_type === "sign") {
    img = state.sign_img
    fallback = sign_particle_colors
  } else if (block_type === "clover") {
    img = state.clover_imgs[0]
    fallback = grass_particle_colors
  }
  const palette = sample_tile_palette(img, fallback)

  for (let i = 0; i < 12; i++) {
    const angle = Math.random() * Math.PI * 2
    const speed = 12 + Math.random() * 28
    state.particles.push({
      x: cx + (Math.random() - 0.5) * 14,
      y: cy + (Math.random() - 0.5) * 8,
      z: ground_z + 2 + Math.random() * 6,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed * 0.55,
      vz: 45 + Math.random() * 50,
      ground_z,
      size: Math.random() < 0.3 ? 3 : 2,
      color: pick_particle_color(palette),
      life: 0,
      max_life: 0.6 + Math.random() * 0.45,
    })
  }
}

export function spawn_rainbow_particles(col, row, level, count = 14, gentle = false) {
  const pos = tile_to_screen(col, row)
  const mid_level = Math.floor(height_levels / 2)
  const ground_z = (level - mid_level) * step_px
  const cx = pos.x + half_tile_w
  const cy = pos.y - sprite_pad_y + 3 + half_tile_h

  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2
    const speed = gentle ? 4 + Math.random() * 10 : 16 + Math.random() * 34
    const color = rainbow_particle_colors[Math.floor(Math.random() * rainbow_particle_colors.length)]
    state.particles.push({
      x: cx + (Math.random() - 0.5) * 14,
      y: cy + (Math.random() - 0.5) * 8,
      z: ground_z + 4 + Math.random() * 8,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed * 0.5,
      vz: gentle ? 30 + Math.random() * 25 : 55 + Math.random() * 55,
      ground_z,
      size: Math.random() < 0.35 ? 2 : 1,
      color,
      life: 0,
      max_life: gentle ? 0.5 + Math.random() * 0.35 : 0.7 + Math.random() * 0.5,
    })
  }
}

export function update_particles(dt) {
  if (state.particles.length === 0) return
  const gravity = 240
  const mid_level = Math.floor(height_levels / 2)

  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i]
    p.life += dt
    if (p.life >= p.max_life) {
      state.particles.splice(i, 1)
      continue
    }

    p.x += p.vx * dt
    p.y += p.vy * dt
    p.vz -= gravity * dt
    p.z += p.vz * dt

    // update ground height beneath particle using highest solid voxel at or below it
    const col = Math.floor(p.x / tile_w)
    const row = Math.round(p.y / half_tile_h)
    const max_y = Math.floor((p.z + 4) / step_px) + mid_level
    const solid_y = get_top_solid_y(col, row, max_y)
    if (solid_y >= min_y) {
      p.ground_z = (solid_y - mid_level) * step_px
    }

    if (p.z < p.ground_z) {
      p.z = p.ground_z
      p.vz *= -0.35
      p.vx *= 0.55
      p.vy *= 0.55
      if (Math.abs(p.vz) < 10) p.vz = 0
    }
  }
}

function draw_round_pixel_dot(target_ctx, x, y, size, color) {
  target_ctx.fillStyle = color
  if (size >= 5) {
    // chunky 5x5 pixelated circle
    target_ctx.fillRect(x - 1, y - 2, 3, 5)
    target_ctx.fillRect(x - 2, y - 1, 5, 3)
  } else if (size >= 4) {
    // 4x4 rounded square
    target_ctx.fillRect(x - 1, y - 1, 4, 2)
    target_ctx.fillRect(x - 1, y - 2, 2, 4)
    target_ctx.fillRect(x, y - 2, 2, 4)
  } else if (size >= 3) {
    // 3x3 cross or circle without sharp corners
    target_ctx.fillRect(x - 1, y, 3, 1)
    target_ctx.fillRect(x, y - 1, 1, 3)
  } else {
    target_ctx.fillRect(x, y, 2, 2)
  }
}

function get_particle_row(p) {
  return Math.round((p.y + sprite_pad_y - 3 - half_tile_h) / half_tile_h)
}

export function group_particles_by_row() {
  const by_row = new Map()
  for (const p of state.particles) {
    const r = get_particle_row(p)
    let list = by_row.get(r)
    if (!list) {
      list = []
      by_row.set(r, list)
    }
    list.push(p)
  }
  return by_row
}

export function draw_particle(p, target_ctx = ctx) {
  const t = p.life / p.max_life
  const alpha = t > 0.65 ? Math.max(0, 1 - (t - 0.65) / 0.35) : 1
  const sx = Math.round(p.x - state.cam_x)
  const sy = Math.round(p.y - p.z - state.cam_y)
  const shadow_y = Math.round(p.y - p.ground_z - state.cam_y)

  target_ctx.globalAlpha = alpha * 0.35
  target_ctx.fillStyle = "#000"
  const sw = Math.max(1, p.size - 1)
  target_ctx.fillRect(sx - Math.floor(sw / 2), shadow_y, sw, 1)

  target_ctx.globalAlpha = alpha
  const draw_size = t > 0.8 ? Math.max(2, p.size - 2) : p.size
  draw_round_pixel_dot(target_ctx, sx, sy, draw_size, p.color)
}

// coin drops --------------------
export function spawn_coin_drops(col, row, y, fc_amount, pc_amount) {
  const pos = tile_to_screen(col, row)
  const mid_level = Math.floor(height_levels / 2)
  const lift = (y - 1 - mid_level) * step_px
  const sx = pos.x + half_tile_w - state.cam_x
  const sy = pos.y - sprite_pad_y - lift - state.cam_y + 3 + half_tile_h - 6

  const push_coins = (type, amount, target_y) => {
    if (amount <= 0) return
    const visual_count = Math.min(4, Math.max(1, Math.round(Math.log10(amount + 1) * 2)))
    const base_val = Math.floor(amount / visual_count)
    const remainder = amount - base_val * visual_count
    for (let i = 0; i < visual_count; i++) {
      const value = i === visual_count - 1 ? base_val + remainder : base_val
      const angle = Math.random() * Math.PI * 2
      const speed = 18 + Math.random() * 22
      state.coin_drops.push({
        type,
        value,
        x: sx,
        y: sy,
        vx: Math.cos(angle) * speed,
        vy: -32 - Math.random() * 24,
        age: 0,
        delay: 0.28 + Math.random() * 0.22,
        target_x: view_w - 12,
        target_y,
      })
    }
  }

  push_coins("fishcoin", fc_amount, 12)
  push_coins("plantcoin", pc_amount, 33)
}

export function spawn_item_drops(col, row, y, item_type, count) {
  if (count <= 0) return
  const pos = tile_to_screen(col, row)
  const mid_level = Math.floor(height_levels / 2)
  const lift = (y - 1 - mid_level) * step_px
  const sx = pos.x + half_tile_w - state.cam_x
  const sy = pos.y - sprite_pad_y - lift - state.cam_y + 3 + half_tile_h - 6

  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2
    const speed = 18 + Math.random() * 22
    state.coin_drops.push({
      type: item_type,
      value: 1,
      is_item: true,
      x: sx,
      y: sy,
      vx: Math.cos(angle) * speed,
      vy: -32 - Math.random() * 24,
      age: 0,
      delay: 0.28 + Math.random() * 0.22,
      target_x: 16,
      target_y: Math.round(view_h / 2),
    })
  }
}

export function update_coin_drops(dt) {
  if (state.coin_drops.length === 0) return
  for (let i = state.coin_drops.length - 1; i >= 0; i--) {
    const c = state.coin_drops[i]
    c.age += dt
    if (c.age < c.delay) {
      c.x += c.vx * dt
      c.vy += 150 * dt
      c.y += c.vy * dt
    } else {
      const dx = c.target_x - c.x
      const dy = c.target_y - c.y
      const dist = Math.hypot(dx, dy)
      if (dist < 6) {
        if (c.is_item) {
          const prev = state.inventory[c.type] || 0
          state.inventory[c.type] = prev + c.value
          if (prev <= 0) promote_slot_to_toolbar(c.type)
          bump_slot(c.type)
        } else {
          state.coins[c.type] = (state.coins[c.type] || 0) + c.value
          bump_coin(c.type, 1.4, c.value)
        }
        state.coin_drops.splice(i, 1)
        continue
      }
      const speed = Math.min(480, 140 + (c.age - c.delay) * 900)
      c.x += (dx / dist) * speed * dt
      c.y += (dy / dist) * speed * dt
    }
  }
}

const coin_drop_sprite_cache = new WeakMap()

function get_12px_sprite(img) {
  let cached = coin_drop_sprite_cache.get(img)
  if (cached) return cached
  const off = document.createElement("canvas")
  off.width = 12
  off.height = 12
  const octx = off.getContext("2d")
  octx.imageSmoothingEnabled = false
  octx.drawImage(img, 0, 0, 12, 12)
  coin_drop_sprite_cache.set(img, off)
  return off
}

export function draw_coin_drops(target_ctx = ctx) {
  if (state.coin_drops.length === 0) return
  for (const c of state.coin_drops) {
    let img = null
    if (c.type === "fishcoin") img = state.fishcoin_img
    else if (c.type === "plantcoin") img = state.plantcoin_img
    else if (c.type === "wood") img = state.wood_img
    else if (c.type === "golden_wood") img = state.golden_wood_img
    else if (c.type === "move") img = state.move_img
    else if (c.type === "sign") img = state.sign_img
    else if (c.type === "lilypad") img = state.lilypad_img
    else if (state.fish_item_imgs[c.type]) img = state.fish_item_imgs[c.type]
    else if (state.plant_imgs[c.type]) img = state.plant_imgs[c.type].seed
    if (!img) continue
    target_ctx.drawImage(get_12px_sprite(img), Math.round(c.x - 6), Math.round(c.y - 6))
  }
}
