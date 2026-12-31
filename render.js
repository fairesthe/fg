import {
  ctx,
  grid_canvas,
  grid_ctx,
  half_tile_h,
  half_tile_w,
  height_levels,
  hotbar_slots,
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
  update_coin_drops,
  update_particles,
} from "./particles.js"
import {
  get_base_level,
  get_clover_info,
  get_col_max_y,
  get_grass_decor,
  get_visible_bounds,
  get_voxel_type,
  is_opaque,
  is_solid,
  is_voxel_exposed,
  tile_to_screen,
} from "./world.js"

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

function draw_tile(target_ctx, img, col, row, y, is_water = false, is_grass = false, skip_lighting = false) {
  const pos = tile_to_screen(col, row)
  const mid_level = Math.floor(height_levels / 2)
  const lift = (y - mid_level) * step_px
  const water_dip = is_water ? Math.round(step_px * 0.45) : 0
  const draw_x = Math.round(pos.x - sprite_pad_x - state.cam_x)
  const draw_y = Math.round(pos.y - sprite_pad_y - lift - state.cam_y + water_dip)
  // skip offscreen padded tiles completely
  if (draw_x + sprite_size < 0 || draw_x > view_w || draw_y + sprite_size < 0 || draw_y > view_h) {
    return
  }

  target_ctx.drawImage(img, draw_x, draw_y)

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

// hotbar --------------------
const icon_outline_canvas = document.createElement("canvas")
icon_outline_canvas.width = 16
icon_outline_canvas.height = 16
const icon_outline_ctx = icon_outline_canvas.getContext("2d")
icon_outline_ctx.imageSmoothingEnabled = false

const hotbar_canvas = document.createElement("canvas")
hotbar_canvas.width = view_w
hotbar_canvas.height = view_h
const hotbar_ctx = hotbar_canvas.getContext("2d")
hotbar_ctx.imageSmoothingEnabled = false

export function get_visible_hotbar_slots() {
  return hotbar_slots.filter((slot) => !slot.is_block || (state.inventory[slot.id] || 0) > 0)
}

export function get_hotbar_layout() {
  const slot_size = 18
  const gap = 3
  const pad = 0
  const visible = get_visible_hotbar_slots()
  const step = slot_size + gap
  const total_w = slot_size
  const total_h = visible.length > 0 ? visible.length * slot_size + (visible.length - 1) * gap : 0
  const x = 3
  const y = 3
  return { x, y, total_w, total_h, slot_size, gap, step, pad, visible }
}

const outlined_icon_cache = new Map()

function get_outlined_icon_sprite(icon, draw_w, draw_h, outline_color) {
  const key = `${icon.src || "canvas"}|${draw_w}x${draw_h}|${outline_color}`
  const cached = outlined_icon_cache.get(key)
  if (cached) return cached

  const off = document.createElement("canvas")
  off.width = draw_w + 2
  off.height = draw_h + 2
  const octx = off.getContext("2d")
  octx.imageSmoothingEnabled = false

  if (icon_outline_canvas.width !== draw_w || icon_outline_canvas.height !== draw_h) {
    icon_outline_canvas.width = draw_w
    icon_outline_canvas.height = draw_h
    icon_outline_ctx.imageSmoothingEnabled = false
  }
  icon_outline_ctx.globalCompositeOperation = "source-over"
  icon_outline_ctx.clearRect(0, 0, draw_w, draw_h)
  icon_outline_ctx.drawImage(icon, 0, 0, draw_w, draw_h)
  icon_outline_ctx.globalCompositeOperation = "source-atop"
  icon_outline_ctx.fillStyle = outline_color
  icon_outline_ctx.fillRect(0, 0, draw_w, draw_h)

  // bake 4-way crisp 1px pixel outline around the silhouette once
  octx.drawImage(icon_outline_canvas, 0, 1, draw_w, draw_h)
  octx.drawImage(icon_outline_canvas, 2, 1, draw_w, draw_h)
  octx.drawImage(icon_outline_canvas, 1, 0, draw_w, draw_h)
  octx.drawImage(icon_outline_canvas, 1, 2, draw_w, draw_h)
  octx.drawImage(icon, 1, 1, draw_w, draw_h)

  outlined_icon_cache.set(key, off)
  return off
}

function draw_icon_with_outline(target_ctx, icon, x, y, draw_w, outline_color, draw_h = draw_w) {
  const sprite = get_outlined_icon_sprite(icon, draw_w, draw_h, outline_color)
  target_ctx.drawImage(sprite, x - 1, y - 1)
}

function get_slot_icon(slot_id) {
  if (slot_id === "dig") return state.dig_img
  if (slot_id === "sprout") return state.sprout_img
  if (slot_id === "grasstop") return state.grasstop_img
  if (slot_id === "grass") return state.tile_img
  if (slot_id === "dirt") return state.dirt_img
  if (slot_id === "sand") return state.sand_img
  if (slot_id === "stone") return state.stone_img
  if (slot_id === "rock") return state.rock_img
  if (slot_id === "sign") return state.sign_img
  if (slot_id === "till") return state.till_img
  if (slot_id === "camera") return state.camera_img
  return null
}

const text_canvas = document.createElement("canvas")
const text_ctx = text_canvas.getContext("2d", { willReadFrequently: true })
const text_cache = new Map()

function get_pixel_text_sprite(text, size, color) {
  const key = `${text}|${size}|${color}`
  const cached = text_cache.get(key)
  if (cached) return cached

  const font = `${size}px "BetterPixels", monospace`
  text_ctx.font = font
  const metrics = text_ctx.measureText(text)
  const w = Math.max(1, Math.ceil(metrics.width) + 2)
  const h = size + 4

  text_canvas.width = w
  text_canvas.height = h
  text_ctx.clearRect(0, 0, w, h)
  text_ctx.font = font
  text_ctx.textBaseline = "top"
  text_ctx.textAlign = "left"
  text_ctx.fillStyle = color
  text_ctx.fillText(text, 1, 2)

  // threshold alpha to kill canvas antialiasing for razor sharp bitmap text
  const img_data = text_ctx.getImageData(0, 0, w, h)
  const data = img_data.data
  let min_x = w
  let min_y = h
  let max_x = -1
  let max_y = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4
      if (data[idx + 3] >= 180) {
        data[idx + 3] = 255
        if (x < min_x) min_x = x
        if (y < min_y) min_y = y
        if (x > max_x) max_x = x
        if (y > max_y) max_y = y
      } else {
        data[idx + 3] = 0
      }
    }
  }
  text_ctx.putImageData(img_data, 0, 0)

  const sprite = document.createElement("canvas")
  if (max_x >= min_x && max_y >= min_y) {
    sprite.width = max_x - min_x + 1
    sprite.height = max_y - min_y + 1
    sprite.getContext("2d").drawImage(
      text_canvas,
      min_x,
      min_y,
      sprite.width,
      sprite.height,
      0,
      0,
      sprite.width,
      sprite.height
    )
  } else {
    sprite.width = 1
    sprite.height = 1
  }

  text_cache.set(key, sprite)
  return sprite
}

function draw_pixel_text(text, x, y, size, color, align = "left", baseline = "top", target_ctx = ctx) {
  const sprite = get_pixel_text_sprite(text, size, color)
  let dx = Math.round(x)
  let dy = Math.round(y)
  if (align === "right") dx -= sprite.width
  else if (align === "center") dx -= Math.floor(sprite.width / 2)
  if (baseline === "bottom") dy -= sprite.height
  else if (baseline === "middle") dy -= Math.floor(sprite.height / 2)
  target_ctx.drawImage(sprite, dx, dy)
}

function draw_hotbar_slot(slot, sx, sy, selected) {
  const icon = get_slot_icon(slot.id)
  if (icon) {
    const scale = state.slot_scales[slot.id] || 1
    const icon_size = Math.round(16 * scale)
    draw_icon_with_outline(
      hotbar_ctx,
      icon,
      sx + Math.round((layout_cache_slot_size - icon_size) / 2),
      sy + Math.round((layout_cache_slot_size - icon_size) / 2),
      icon_size,
      selected ? "#ffffff" : "#000000"
    )
  }

  // block count to the right of the icon
  if (slot.is_block) {
    const count = String(state.inventory[slot.id] || 0)
    const tx = sx + layout_cache_slot_size + 2
    const ty = sy + Math.round(layout_cache_slot_size / 2)
    draw_pixel_text(count, tx + 1, ty + 1, 16, "#000000", "left", "middle", hotbar_ctx)
    draw_pixel_text(count, tx, ty, 16, "#ffffff", "left", "middle", hotbar_ctx)
  }
}

const layout_cache_slot_size = 18

function wrap_tooltip_lines(text, max_width, size) {
  const out = []
  const paragraphs = text.replace(/\r/g, "").split("\n")
  for (const para of paragraphs) {
    if (!para.trim()) {
      out.push("")
      continue
    }
    const words = para.split(" ")
    let line = ""
    for (const word of words) {
      const test = line ? `${line} ${word}` : word
      const sprite = get_pixel_text_sprite(test, size, "#ffffff")
      if (sprite.width > max_width && line) {
        out.push(line)
        line = word
      } else {
        line = test
      }
    }
    if (line) out.push(line)
  }
  return out
}

function draw_tooltip_box(lines, anchor_x, anchor_y, mode = "right") {
  const pad_x = 5
  const pad_y = 4
  const line_h = 10
  const sprites = lines.map((line) => (line ? get_pixel_text_sprite(line, 16, "#ffffff") : null))
  let max_w = 0
  for (const s of sprites) {
    if (s && s.width > max_w) max_w = s.width
  }
  const box_w = max_w + pad_x * 2
  const box_h = sprites.length * line_h + pad_y * 2 - 2
  let raw_x = anchor_x + 8
  let raw_y = anchor_y - box_h / 2
  if (mode === "above" || mode === true) {
    raw_x = anchor_x - box_w / 2
    raw_y = anchor_y - box_h
  } else if (mode === "left") {
    raw_x = anchor_x - box_w - 14
    raw_y = anchor_y - box_h / 2
  }
  const tx = Math.max(2, Math.min(view_w - box_w - 2, Math.round(raw_x)))
  const by = Math.max(2, Math.min(view_h - box_h - 2, Math.round(raw_y)))

  ctx.fillStyle = "rgba(18, 18, 18, 0.88)"
  ctx.fillRect(tx, by, box_w, box_h)

  for (let i = 0; i < sprites.length; i++) {
    const s = sprites[i]
    if (!s) continue
    ctx.drawImage(s, tx + pad_x, by + pad_y + i * line_h)
  }
}

function draw_hotbar() {
  const layout = get_hotbar_layout()
  let selected_entry = null

  // draw unselected items offscreen so outlines fade cleanly together
  hotbar_ctx.clearRect(0, 0, view_w, view_h)
  for (let i = 0; i < layout.visible.length; i++) {
    const slot = layout.visible[i]
    const sx = layout.x
    const sy = layout.y + i * layout.step
    if (state.selected_slot === slot.id) {
      selected_entry = { slot, sx, sy }
      continue
    }
    draw_hotbar_slot(slot, sx, sy, false)
  }

  ctx.globalAlpha = state.hotbar_alpha
  ctx.drawImage(hotbar_canvas, 0, 0)

  // draw selected item at full opacity
  if (selected_entry) {
    hotbar_ctx.clearRect(0, 0, view_w, view_h)
    draw_hotbar_slot(selected_entry.slot, selected_entry.sx, selected_entry.sy, true)
    ctx.globalAlpha = 1
    ctx.drawImage(hotbar_canvas, 0, 0)
  }

  ctx.globalAlpha = 1
}

const sprite_top_cache = new WeakMap()

function get_sprite_top_offset(img) {
  if (!img) return 0
  const cached = sprite_top_cache.get(img)
  if (cached !== undefined) return cached

  const off = document.createElement("canvas")
  off.width = img.width
  off.height = img.height
  const octx = off.getContext("2d")
  octx.drawImage(img, 0, 0)
  const data = octx.getImageData(0, 0, img.width, img.height).data

  let top = img.height - 1
  for (let y = 0; y < img.height; y++) {
    let found = false
    for (let x = 0; x < img.width; x++) {
      if (data[(y * img.width + x) * 4 + 3] > 0) {
        top = y
        found = true
        break
      }
    }
    if (found) break
  }

  sprite_top_cache.set(img, top)
  return top
}

function get_plant_top_y(col, row, y, img) {
  const pos = tile_to_screen(col, row)
  const mid_level = Math.floor(height_levels / 2)
  const lift = (y - 1 - mid_level) * step_px
  const soil_top_y = pos.y - sprite_pad_y - lift - state.cam_y + 3
  const dy = Math.round(soil_top_y + half_tile_h - img.height + 3)
  return dy + get_sprite_top_offset(img)
}

function draw_plant_bars() {
  if (state.plants.size === 0) return
  const bar_w = 14
  const bar_h = 3
  for (const [key, plant] of state.plants.entries()) {
    const info = get_clover_info(key)
    if (info.stage >= 3) continue
    // wait a sec after advancing a stage before showing the next progress bar
    if (plant.stage_changed_at && Date.now() - plant.stage_changed_at < 1000) continue
    const img_c = state.clover_imgs[info.stage]
    if (!img_c) continue
    const [col, row, y] = key.split(",").map(Number)
    const pos = tile_to_screen(col, row)
    const cx = Math.round(pos.x + half_tile_w - state.cam_x)
    const top_y = get_plant_top_y(col, row, y, img_c)
    const bx = Math.round(cx - bar_w / 2)
    const by = Math.round(top_y - bar_h - 3)

    ctx.fillStyle = "rgba(0, 0, 0, 0.7)"
    ctx.fillRect(bx, by, bar_w, bar_h)
    ctx.fillStyle = "#8ee06b"
    const fill_w = Math.max(1, Math.round((bar_w - 2) * info.progress))
    ctx.fillRect(bx + 1, by + 1, fill_w, 1)
  }
}

function draw_tooltips() {
  const layout = get_hotbar_layout()
  if (state.hovered_slot_id && state.mouse_pos) {
    const slot = layout.visible.find((s) => s.id === state.hovered_slot_id)
    if (slot) {
      draw_tooltip_box([slot.name], state.mouse_pos.x, state.mouse_pos.y)
    }
  } else if (state.hovered_guide_arrow && state.guide_open && state.mouse_pos) {
    const label = state.hovered_guide_arrow === "right" ? "next page" : "previous page"
    draw_tooltip_box([label], state.mouse_pos.x, state.mouse_pos.y, state.hovered_guide_arrow === "right" ? "left" : "right")
  } else if (state.guide_hover && !state.guide_open && state.mouse_pos) {
    draw_tooltip_box(["guide book"], state.mouse_pos.x, state.mouse_pos.y, "left")
  } else if (state.bag_hover && !state.guide_open && state.mouse_pos) {
    draw_tooltip_box(["bag"], state.mouse_pos.x, state.mouse_pos.y, "right")
  } else if (state.hovered_coin_id && state.mouse_pos) {
    draw_tooltip_box([state.hovered_coin_id], state.mouse_pos.x, state.mouse_pos.y, "left")
  } else if (state.hovered_plant_key && !state.guide_open) {
    const info = get_clover_info(state.hovered_plant_key)
    const img_c = state.clover_imgs[info.stage]
    const [col, row, y] = state.hovered_plant_key.split(",").map(Number)
    const pos = tile_to_screen(col, row)
    const cx = Math.round(pos.x + half_tile_w - state.cam_x)
    const top_y = img_c ? get_plant_top_y(col, row, y, img_c) : 0
    const anchor_y = info.stage >= 3 ? top_y - 4 : top_y - 9
    const time_line = info.stage >= 3 ? "ready!" : `${(info.remaining_ms / 1000).toFixed(1)}s until stage ${info.stage + 1}`
    draw_tooltip_box([`fishcoin clover (${info.stage}/3)`, time_line], cx, anchor_y, "above")
  } else if (state.hovered_hole_key && !state.guide_open) {
    const [col, row, y] = state.hovered_hole_key.split(",").map(Number)
    const pos = tile_to_screen(col, row)
    const mid_level = Math.floor(height_levels / 2)
    const lift = (y - mid_level) * step_px
    const cx = Math.round(pos.x + half_tile_w - state.cam_x)
    const top_y = Math.round(pos.y - sprite_pad_y - lift - state.cam_y)
    draw_tooltip_box(["coin hole"], cx, top_y - 2, "above")
  } else if (state.hovered_sign_key) {
    const text =
      state.hovered_sign_key === state.spawn_sign_key
        ? state.welcome_text
        : state.sign_texts.get(state.hovered_sign_key)
    if (text) {
      const [col, row, y] = state.hovered_sign_key.split(",").map(Number)
      const pos = tile_to_screen(col, row)
      const mid_level = Math.floor(height_levels / 2)
      const lift = (y - mid_level) * step_px
      const sign_cx = Math.round(pos.x + half_tile_w - state.cam_x)
      const sign_top_y = Math.round(pos.y - sprite_pad_y - lift - state.cam_y)
      const lines = wrap_tooltip_lines(text, 220, 16)
      draw_tooltip_box(lines, sign_cx, sign_top_y - 2, "above")
    }
  }
}

export function get_bag_button_rect() {
  const w = 20
  const h = 20
  return {
    x: 4,
    y: view_h - h - 4,
    w,
    h,
  }
}

function draw_bag_button() {
  if (!state.bag_img) return
  const r = get_bag_button_rect()
  const outline = state.bag_hover ? "#ffffff" : "#000000"
  draw_icon_with_outline(ctx, state.bag_img, r.x, r.y, r.w, outline)
}

export function get_guide_button_rect() {
  const w = 20
  const h = 20
  return {
    x: view_w - w - 4,
    y: view_h - h - 4,
    w,
    h,
  }
}

function draw_guide_button() {
  if (!state.guidebook_img) return
  const r = get_guide_button_rect()
  const outline = state.guide_hover || state.guide_open ? "#ffffff" : "#000000"
  draw_icon_with_outline(ctx, state.guidebook_img, r.x, r.y, r.w, outline)
}

const guide_lines_per_page = 12

function get_guide_pages() {
  if (!state.guide_text) return []
  const lines = wrap_tooltip_lines(state.guide_text, 108, 16)
  const pages = []
  for (let i = 0; i < lines.length; i += guide_lines_per_page) {
    pages.push(lines.slice(i, i + guide_lines_per_page))
  }
  return pages
}

export function get_guide_spread_count() {
  return Math.max(1, Math.ceil(get_guide_pages().length / 2))
}

let mirrored_pagearrow_canvas = null

function get_mirrored_pagearrow() {
  if (mirrored_pagearrow_canvas || !state.pagearrow_img) return mirrored_pagearrow_canvas
  const off = document.createElement("canvas")
  off.width = state.pagearrow_img.width
  off.height = state.pagearrow_img.height
  const octx = off.getContext("2d")
  octx.imageSmoothingEnabled = false
  octx.translate(off.width, 0)
  octx.scale(-1, 1)
  octx.drawImage(state.pagearrow_img, 0, 0)
  mirrored_pagearrow_canvas = off
  return off
}

export function get_guide_arrow_rects() {
  if (!state.book_ui_img || !state.pagearrow_img) return { left: null, right: null }
  const bx = Math.round((view_w - state.book_ui_img.width) / 2)
  const by = Math.round((view_h - state.book_ui_img.height) / 2)
  const w = state.pagearrow_img.width
  const h = state.pagearrow_img.height
  const y = by + state.book_ui_img.height + 4
  const spreads = get_guide_spread_count()
  return {
    left: state.guide_page > 0 ? { x: bx, y, w, h } : null,
    right: state.guide_page < spreads - 1 ? { x: bx + state.book_ui_img.width - w, y, w, h } : null,
  }
}

export function get_shop_layout() {
  const ids = Object.keys(plant_defs)
  const cols = 4
  const cell_w = 72
  const cell_h = 68
  const gap_x = 10
  const gap_y = 10
  const rows = Math.max(1, Math.ceil(ids.length / cols))
  const total_w = cols * cell_w + (cols - 1) * gap_x
  const total_h = rows * cell_h + (rows - 1) * gap_y
  const start_x = Math.round((view_w - total_w) / 2)
  const start_y = 58
  const items = ids.map((id, i) => {
    const col = i % cols
    const row = Math.floor(i / cols)
    return {
      id,
      def: plant_defs[id],
      x: start_x + col * (cell_w + gap_x),
      y: start_y + row * (cell_h + gap_y),
      w: cell_w,
      h: cell_h,
    }
  })
  return { items, start_x, start_y, total_w, total_h }
}

export function is_softlocked() {
  if (state.plants.size > 0) return false
  if ((state.inventory.sprout || 0) > 0) return false
  const clover_cost = plant_defs.clover ? plant_defs.clover.cost_pc : 5
  return (state.coins.plantcoin || 0) < clover_cost
}

export function get_hole_help_rect() {
  if (!is_softlocked()) return null
  const w = 72
  const h = 18
  return {
    x: Math.round((view_w - w) / 2),
    y: view_h - h - 18,
    w,
    h,
  }
}

export function get_hole_close_rect() {
  const w = state.nope_img ? state.nope_img.width : 16
  const h = state.nope_img ? state.nope_img.height : 16
  return { x: 6, y: 6, w, h }
}

function draw_hole_shop() {
  if (state.hole_shop_alpha <= 0.01) return
  if (state.nope_img) {
    const r = get_hole_close_rect()
    ctx.save()
    ctx.globalAlpha = state.hole_shop_alpha
    draw_icon_with_outline(ctx, state.nope_img, r.x, r.y, r.w, state.hovered_hole_close ? "#ffffff" : "#000000", r.h)
    ctx.restore()
  }
  const layout = get_shop_layout()
  ctx.save()
  for (const item of layout.items) {
    const can_afford = (state.coins.plantcoin || 0) >= item.def.cost_pc
    const hovered = state.hovered_shop_id === item.id

    const imgs = state.plant_imgs[item.id]
    const icon = imgs ? imgs.seed : null
    if (icon) {
      const icon_size = 24
      const ix = Math.round(item.x + (item.w - icon_size) / 2)
      const iy = item.y + 4
      const outline = hovered && can_afford ? "#ffffff" : "#000000"
      ctx.globalAlpha = state.hole_shop_alpha * (can_afford ? 1 : 0.4)
      draw_icon_with_outline(ctx, icon, ix, iy, icon_size, outline)
    }

    ctx.globalAlpha = state.hole_shop_alpha
    const name_short = item.id.replace("_", " ")
    draw_pixel_text(name_short, item.x + Math.round(item.w / 2), item.y + 32, 16, "#ffffff", "center", "top")
    const price_color = can_afford ? "#a9e889" : "#e06b6b"
    const price_text = String(item.def.cost_pc)
    const price_sprite = get_pixel_text_sprite(price_text, 16, price_color)
    const pc_size = 10
    const pc_gap = 2
    const price_total_w = price_sprite.width + (state.plantcoin_img ? pc_gap + pc_size : 0)
    const px = Math.round(item.x + (item.w - price_total_w) / 2)
    const py = item.y + 44
    if (state.plantcoin_img) {
      ctx.drawImage(state.plantcoin_img, px, py - 1, pc_size, pc_size)
      ctx.drawImage(price_sprite, px + pc_size + pc_gap, py)
    } else {
      ctx.drawImage(price_sprite, px, py)
    }
    const inv_key = item.id === "clover" ? "sprout" : item.id
    const carrying = state.inventory[inv_key] || 0
    draw_pixel_text(`you have ${carrying}`, item.x + Math.round(item.w / 2), item.y + 56, 16, "#aaaaaa", "center", "top")
  }
  const help = get_hole_help_rect()
  if (help) {
    ctx.globalAlpha = state.hole_shop_alpha
    ctx.fillStyle = state.hovered_help_btn ? "rgba(80, 80, 80, 0.95)" : "rgba(32, 32, 32, 0.9)"
    ctx.fillRect(help.x, help.y, help.w, help.h)
    if (state.hovered_help_btn) {
      ctx.strokeStyle = "#ffffff"
      ctx.lineWidth = 1
      ctx.strokeRect(help.x + 0.5, help.y + 0.5, help.w - 1, help.h - 1)
    }
    draw_pixel_text("HELP ME", help.x + Math.round(help.w / 2), help.y + Math.round(help.h / 2), 16, "#ffffff", "center", "middle")
  }
  ctx.restore()
}

function draw_guide_book() {
  if (!state.guide_open || !state.book_ui_img) return
  ctx.fillStyle = "rgba(0, 0, 0, 0.45)"
  ctx.fillRect(0, 0, view_w, view_h)

  const bx = Math.round((view_w - state.book_ui_img.width) / 2)
  const by = Math.round((view_h - state.book_ui_img.height) / 2)
  ctx.drawImage(state.book_ui_img, bx, by)

  const pages = get_guide_pages()
  const left_page = pages[state.guide_page * 2] || []
  const right_page = pages[state.guide_page * 2 + 1] || []
  const line_h = 11
  const start_y = by + 15

  for (let i = 0; i < left_page.length; i++) {
    if (!left_page[i]) continue
    const sprite = get_pixel_text_sprite(left_page[i], 16, "#3a2a1e")
    ctx.drawImage(sprite, bx + 20, start_y + i * line_h)
  }

  for (let i = 0; i < right_page.length; i++) {
    if (!right_page[i]) continue
    const sprite = get_pixel_text_sprite(right_page[i], 16, "#3a2a1e")
    ctx.drawImage(sprite, bx + 150, start_y + i * line_h)
  }

  if (!state.pagearrow_img) return
  const arrows = get_guide_arrow_rects()
  if (arrows.right) {
    const outline = state.hovered_guide_arrow === "right" ? "#ffffff" : "#000000"
    draw_icon_with_outline(ctx, state.pagearrow_img, arrows.right.x, arrows.right.y, arrows.right.w, outline, arrows.right.h)
  }
  if (arrows.left) {
    const left_img = get_mirrored_pagearrow()
    const outline = state.hovered_guide_arrow === "left" ? "#ffffff" : "#000000"
    draw_icon_with_outline(ctx, left_img, arrows.left.x, arrows.left.y, arrows.left.w, outline, arrows.left.h)
  }
}

export function pick_coin_counter(mx, my) {
  const ids = ["fishcoin", "plantcoin"]
  const icon_size = 16
  const step = 21
  const right_x = view_w - 4
  const start_y = 4

  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]
    const ix = right_x - icon_size
    const iy = start_y + i * step
    const text = String(state.coins[id] || 0)
    const text_sprite = get_pixel_text_sprite(text, 16, "#ffffff")
    const left_x = ix - 4 - text_sprite.width
    if (mx >= left_x && mx <= right_x && my >= iy && my <= iy + icon_size) {
      return id
    }
  }
  return null
}

function draw_coin_counters() {
  const entries = [
    { id: "fishcoin", img: state.fishcoin_img, count: state.coins.fishcoin },
    { id: "plantcoin", img: state.plantcoin_img, count: state.coins.plantcoin },
  ]
  const icon_size = 16
  const step = 21
  const right_x = view_w - 4
  const start_y = 4

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]
    const scale = state.coin_scales[entry.id] || 1
    const draw_size = Math.round(icon_size * scale)
    const ix = right_x - icon_size
    const iy = start_y + i * step
    if (entry.img) {
      draw_icon_with_outline(
        ctx,
        entry.img,
        ix + Math.round((icon_size - draw_size) / 2),
        iy + Math.round((icon_size - draw_size) / 2),
        draw_size,
        "#000000"
      )
    }
    const text = String(entry.count || 0)
    const tx = ix - 4
    const ty = iy + Math.round(icon_size / 2)
    draw_pixel_text(text, tx + 1, ty + 1, 16, "#000000", "right", "middle")
    draw_pixel_text(text, tx, ty, 16, "#ffffff", "right", "middle")
  }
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
    const target_alpha = state.hotbar_hover ? 1 : 0.5
    if (Math.abs(state.hotbar_alpha - target_alpha) > 0.005) {
      state.hotbar_alpha += (target_alpha - state.hotbar_alpha) * Math.min(1, dt * 3.5)
    } else {
      state.hotbar_alpha = target_alpha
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
        state.world_dirty = true
      }
      plant_stage_sig += info.stage
      if (info.stage < 3) has_growing_plant = true
    }
  }
  const world_sig = `${Math.round(state.cam_x)},${Math.round(state.cam_y)},${hover_sign},${hover_hole},${state.hovered_plant_key || ""},${plant_stage_sig}`
  const need_world_redraw =
    state.world_dirty ||
    state.particles.length > 0 ||
    world_sig !== state.last_world_sig

  if (need_world_redraw) {
    state.world_dirty = false
    state.last_world_sig = world_sig
    world_ctx.clearRect(0, 0, view_w, view_h)
    const particles_by_row = state.particles.length > 0 ? group_particles_by_row() : null
    for (let row = bounds.start_row; row <= bounds.end_row; row++) {
      for (let col = bounds.start_col; col <= bounds.end_col; col++) {
        const base_level = get_base_level(col, row)
        const top_limit = get_col_max_y(col, row)

        // draw solid terrain bottom to top, with water dipped slightly to show shoreline sides
        const is_water_base = base_level < water_level
        for (let y = min_y; y <= top_limit; y++) {
          if (is_water_base && y === water_level && !is_solid(col, row, y)) {
            draw_tile(world_ctx, state.water_img || state.tile_img, col, row, y, true)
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
          } else if (block_type === "rock") {
            draw_tile(world_ctx, state.rock_img || state.stone_img || state.tile_img, col, row, y, false, false, true)
            continue
          } else if (block_type === "clover") {
            const ckey = `${col},${row},${y}`
            const info = get_clover_info(ckey)
            const img_c = state.clover_imgs[info.stage]
            if (img_c) {
              const pos = tile_to_screen(col, row)
              const mid_level = Math.floor(height_levels / 2)
              // anchor bottom center of the 16x16 clover onto the top diamond of the soil below
              const lift = (y - 1 - mid_level) * step_px
              const cx = pos.x + half_tile_w - state.cam_x
              const soil_top_y = pos.y - sprite_pad_y - lift - state.cam_y + 3
              const dx = Math.round(cx - img_c.width / 2)
              const dy = Math.round(soil_top_y + half_tile_h - img_c.height + 3)
              if (state.hovered_plant_key === ckey) {
                const outline = info.stage >= 3 ? "#ffffff" : "rgba(255, 255, 255, 0.5)"
                draw_icon_with_outline(world_ctx, img_c, dx, dy, img_c.width, outline, img_c.height)
              } else {
                world_ctx.drawImage(img_c, dx, dy)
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

      if (particles_by_row) {
        const row_particles = particles_by_row.get(row)
        if (row_particles) {
          for (const p of row_particles) draw_particle(p, world_ctx)
          world_ctx.globalAlpha = 1
        }
      }
    }
  }
  ctx.drawImage(world_canvas, 0, 0)
  prof.world += performance.now() - t

  const hovered_plant_ready =
    state.hovered_plant_key && get_clover_info(state.hovered_plant_key).stage >= 3
  const show_tool_grid =
    !skip_gui &&
    !state.guide_open &&
    !state.hole_open &&
    !state.editing_sign_key &&
    state.selected_slot &&
    state.selected_slot !== "camera" &&
    !state.hovered_sign_key &&
    !state.hovered_hole_key &&
    !hovered_plant_ready &&
    state.hover_tile !== null
  if (show_tool_grid) {
    t = performance.now()
    const mid_level = Math.floor(height_levels / 2)
    grid_ctx.globalCompositeOperation = "source-over"
    grid_ctx.clearRect(0, 0, view_w, view_h)

    // draw opaque white sprites so shared edges never double up alpha
    const y = state.hover_tile.y
    const lift = (y - mid_level) * step_px
    for (let row = bounds.start_row; row <= bounds.end_row; row++) {
      for (let col = bounds.start_col; col <= bounds.end_col; col++) {
        if (is_solid(col, row, y) && !is_solid(col, row, y + 1)) {
          draw_grid_diamond(col, row, lift, grid_ctx)
        }
      }
    }

    // radial flashlight fade around cursor when using a tool
    if (state.mouse_pos) {
      grid_ctx.globalCompositeOperation = "destination-in"
      const grad = grid_ctx.createRadialGradient(
        state.mouse_pos.x,
        state.mouse_pos.y,
        16,
        state.mouse_pos.x,
        state.mouse_pos.y,
        80
      )
      grad.addColorStop(0, "rgba(255, 255, 255, 1)")
      grad.addColorStop(1, "rgba(255, 255, 255, 0)")
      grid_ctx.fillStyle = grad
      grid_ctx.fillRect(0, 0, view_w, view_h)
    }

    ctx.globalAlpha = 0.25
    ctx.drawImage(grid_canvas, 0, 0)
    ctx.globalAlpha = 1
    prof.grid += performance.now() - t
  }

  if (!skip_gui) {
    t = performance.now()
    draw_plant_bars()
    draw_coin_drops(ctx)
    draw_hotbar()
    draw_coin_counters()
    draw_bag_button()
    draw_guide_book()
    draw_guide_button()
    if (state.editing_sign_key) {
      ctx.fillStyle = "rgba(0, 0, 0, 0.45)"
      ctx.fillRect(0, 0, view_w, view_h)
    }
    draw_tooltips()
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

    const target_alpha = state.hotbar_hover ? 1 : 0.5
    const fading_hotbar = Math.abs(state.hotbar_alpha - target_alpha) > 0.005
    const bouncing_slot = Object.keys(state.slot_scales).length > 0
    const bouncing_coin = state.coin_scales.fishcoin > 1.005 || state.coin_scales.plantcoin > 1.005
    const fading_hole = Math.abs(state.hole_dim_alpha - (state.hole_open ? 1 : 0)) > 0.005
    const typing_hole =
      state.hole_open &&
      state.hole_dim_alpha >= 0.99 &&
      (state.hole_typed_chars < state.hole_current_line.length || state.hole_shop_alpha < 1)
    if (state.particles.length > 0 || state.coin_drops.length > 0 || state.flash_alpha > 0 || fading_hotbar || bouncing_slot || bouncing_coin || fading_hole || typing_hole || has_growing_plant) {
      request_render()
    }
  }
}
