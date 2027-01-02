import {
  ctx,
  half_tile_h,
  half_tile_w,
  height_levels,
  plant_defs,
  clover_luck_config,
  sprite_pad_y,
  state,
  step_px,
  toolbar_slots,
  view_h,
  view_w,
} from "./config.js"
import { get_hue_shifted_sprite } from "./data.js"
import { get_clover_info, get_plant_stage_img, tile_to_screen } from "./world.js"
// toolbar --------------------
const icon_outline_canvas = document.createElement("canvas")
icon_outline_canvas.width = 16
icon_outline_canvas.height = 16
const icon_outline_ctx = icon_outline_canvas.getContext("2d")
icon_outline_ctx.imageSmoothingEnabled = false

const toolbar_canvas = document.createElement("canvas")
toolbar_canvas.width = view_w
toolbar_canvas.height = view_h
const toolbar_ctx = toolbar_canvas.getContext("2d")
toolbar_ctx.imageSmoothingEnabled = false

export function get_visible_toolbar_slots() {
  const all = toolbar_slots.filter((slot) => {
    if (slot.id === "fish") return state.has_rod
    return !slot.is_block || (state.inventory[slot.id] || 0) > 0
  })
  if (all.length <= 10) return all
  const top = all.slice(0, 10)
  // keep the currently selected item visible in the last slot if picked from the bag
  if (state.selected_slot && !top.some((s) => s.id === state.selected_slot)) {
    const sel = all.find((s) => s.id === state.selected_slot)
    if (sel) top[9] = sel
  }
  return top
}

export function get_toolbar_layout() {
  const slot_size = 18
  const gap = 3
  const pad = 0
  const visible = get_visible_toolbar_slots()
  const step = slot_size + gap
  const total_w = slot_size
  const total_h = visible.length > 0 ? visible.length * slot_size + (visible.length - 1) * gap : 0
  const x = 3
  const y = 3
  return { x, y, total_w, total_h, slot_size, gap, step, pad, visible }
}

const outlined_icon_cache = new WeakMap()

function get_outlined_icon_sprite(icon, draw_w, draw_h, outline_color) {
  let by_key = outlined_icon_cache.get(icon)
  if (!by_key) {
    by_key = new Map()
    outlined_icon_cache.set(icon, by_key)
  }
  const key = `${draw_w}x${draw_h}|${outline_color}`
  const cached = by_key.get(key)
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

  by_key.set(key, off)
  return off
}

export function draw_icon_with_outline(target_ctx, icon, x, y, draw_w, outline_color, draw_h = draw_w) {
  const sprite = get_outlined_icon_sprite(icon, draw_w, draw_h, outline_color)
  target_ctx.drawImage(sprite, x - 1, y - 1)
}

function get_slot_icon(slot_id) {
  if (slot_id === "dig") return state.dig_img
  if (slot_id === "fish") return state.has_golden_rod ? state.golden_fish_img : state.fish_img
  if (state.plant_imgs[slot_id]) return state.plant_imgs[slot_id].seed
  if (slot_id === "clover") return state.sprout_img
  if (slot_id === "grasstop") return state.grasstop_img
  if (slot_id === "grass") return state.tile_img
  if (slot_id === "dirt") return state.dirt_img
  if (slot_id === "sand") return state.sand_img
  if (slot_id === "stone") return state.stone_img
  if (slot_id === "ore") return state.ore_img
  if (slot_id === "wood") return state.wood_img
  if (slot_id === "golden_wood") return state.golden_wood_img
  if (slot_id === "rock") return state.rock_img
  if (slot_id === "sign") return state.sign_img
  if (slot_id === "move") return state.move_img
  if (slot_id === "lilypad") return state.lilypad_img
  if (state.fish_item_imgs[slot_id]) return state.fish_item_imgs[slot_id]
  if (slot_id === "till") return state.has_super_till && state.super_till_img ? state.super_till_img : state.till_img
  if (slot_id === "camera") return state.camera_img
  return null
}

const text_canvas = document.createElement("canvas")
const text_ctx = text_canvas.getContext("2d", { willReadFrequently: true })
const text_cache = new Map()
let bitmap_font_img = null
let bitmap_font_meta = null

export function set_bitmap_font(img, meta) {
  if (!img || !meta || !meta.glyphs) return
  bitmap_font_img = img
  bitmap_font_meta = meta
  text_cache.clear()
}

function get_pixel_text_sprite(text, size, color) {
  const key = `${text}|${size}|${color}`
  const cached = text_cache.get(key)
  if (cached) return cached

  if (bitmap_font_img && bitmap_font_meta) {
    const glyphs = bitmap_font_meta.glyphs
    const h = bitmap_font_meta.line_h || 13
    let total_w = 0
    for (let i = 0; i < text.length; i++) {
      const g = glyphs[text[i]] || glyphs["?"]
      if (g) total_w += g.adv
    }
    const w = Math.max(1, total_w)
    const sprite = document.createElement("canvas")
    sprite.width = w
    sprite.height = h
    const sctx = sprite.getContext("2d")
    sctx.imageSmoothingEnabled = false
    let cx = 0
    for (let i = 0; i < text.length; i++) {
      const g = glyphs[text[i]] || glyphs["?"]
      if (!g) continue
      if (g.w > 0 && g.h > 0) {
        sctx.drawImage(bitmap_font_img, g.x, 0, g.w, g.h, cx + g.xoff, g.yoff, g.w, g.h)
      }
      cx += g.adv
    }
    sctx.globalCompositeOperation = "source-atop"
    sctx.fillStyle = color
    sctx.fillRect(0, 0, w, h)
    sctx.globalCompositeOperation = "source-over"

    // tight-crop to match old sprite sizing and alignment
    const data = sctx.getImageData(0, 0, w, h).data
    let min_x = w
    let min_y = h
    let max_x = -1
    let max_y = -1
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] > 0) {
          if (x < min_x) min_x = x
          if (y < min_y) min_y = y
          if (x > max_x) max_x = x
          if (y > max_y) max_y = y
        }
      }
    }
    let out = sprite
    if (max_x >= min_x && max_y >= min_y) {
      out = document.createElement("canvas")
      out.width = max_x - min_x + 1
      out.height = max_y - min_y + 1
      const octx = out.getContext("2d")
      octx.imageSmoothingEnabled = false
      octx.drawImage(sprite, min_x, min_y, out.width, out.height, 0, 0, out.width, out.height)
    } else {
      out = document.createElement("canvas")
      out.width = 1
      out.height = 1
    }
    text_cache.set(key, out)
    return out
  }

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

export function draw_pixel_text(text, x, y, size, color, align = "left", baseline = "top", target_ctx = ctx) {
  const sprite = get_pixel_text_sprite(text, size, color)
  let dx = Math.round(x)
  let dy = Math.round(y)
  if (align === "right") dx -= sprite.width
  else if (align === "center") dx -= Math.floor(sprite.width / 2)
  if (baseline === "bottom") dy -= sprite.height
  else if (baseline === "middle") dy -= Math.floor(sprite.height / 2)
  target_ctx.drawImage(sprite, dx, dy)
}

function draw_toolbar_slot(slot, sx, sy, selected) {
  const icon = get_slot_icon(slot.id)
  if (icon) {
    const scale = state.slot_scales[slot.id] || 1
    const icon_size = Math.round(16 * scale)
    draw_icon_with_outline(
      toolbar_ctx,
      icon,
      sx + Math.round((layout_cache_slot_size - icon_size) / 2),
      sy + Math.round((layout_cache_slot_size - icon_size) / 2),
      icon_size,
      slot.id === "till" && state.has_super_till ? get_mythic_rainbow() : selected ? "#ffffff" : "#000000"
    )
  }

  // block count to the right of the icon
  if (slot.is_block) {
    const count = String(state.inventory[slot.id] || 0)
    const tx = sx + layout_cache_slot_size + 2
    const ty = sy + Math.round(layout_cache_slot_size / 2)
    draw_pixel_text(count, tx + 1, ty + 1, 16, "#000000", "left", "middle", toolbar_ctx)
    draw_pixel_text(count, tx, ty, 16, "#ffffff", "left", "middle", toolbar_ctx)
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

export function get_mythic_rainbow() {
  // snap hue to 15deg steps so the outline and text caches stay tiny
  const hue = Math.floor(((performance.now() * 0.18) % 360) / 15) * 15
  return `hsl(${hue}, 100%, 60%)`
}

function draw_tooltip_box(lines, anchor_x, anchor_y, mode = "right") {
  const pad_x = 5
  const pad_y = 4
  const line_h = 10
  const prefix = "MYTHIC "
  const rainbow = get_mythic_rainbow()
  const rows = lines.map((line) => {
    if (!line) return null
    if (line.startsWith(prefix)) {
      const gap = 3
      const a = get_pixel_text_sprite("MYTHIC", 16, rainbow)
      const b = get_pixel_text_sprite(line.slice(prefix.length), 16, "#ffffff")
      return { parts: [a, b], width: a.width + gap + b.width, gap }
    }
    const s = get_pixel_text_sprite(line, 16, "#ffffff")
    return { parts: [s], width: s.width }
  })
  let max_w = 0
  for (const r of rows) {
    if (r && r.width > max_w) max_w = r.width
  }
  const box_w = max_w + pad_x * 2
  const box_h = rows.length * line_h + pad_y * 2 - 2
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

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    if (!r) continue
    let ox = tx + pad_x
    for (let j = 0; j < r.parts.length; j++) {
      const part = r.parts[j]
      ctx.drawImage(part, ox, by + pad_y + i * line_h)
      ox += part.width + (j < r.parts.length - 1 ? r.gap || 0 : 0)
    }
  }
}

export function draw_toolbar() {
  const layout = get_toolbar_layout()
  let selected_entry = null

  // draw unselected items offscreen so outlines fade cleanly together
  toolbar_ctx.clearRect(0, 0, view_w, view_h)
  for (let i = 0; i < layout.visible.length; i++) {
    const slot = layout.visible[i]
    const sx = layout.x
    const sy = layout.y + i * layout.step
    if (state.selected_slot === slot.id) {
      selected_entry = { slot, sx, sy }
      continue
    }
    draw_toolbar_slot(slot, sx, sy, false)
  }

  ctx.globalAlpha = state.toolbar_alpha
  ctx.drawImage(toolbar_canvas, 0, 0)

  // draw selected item at full opacity
  if (selected_entry) {
    toolbar_ctx.clearRect(0, 0, view_w, view_h)
    draw_toolbar_slot(selected_entry.slot, selected_entry.sx, selected_entry.sy, true)
    ctx.globalAlpha = 1
    ctx.drawImage(toolbar_canvas, 0, 0)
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

export function draw_plant_bars() {
  if (state.plants.size === 0) return
  const bar_w = 14
  const bar_h = 3
  for (const [key, plant] of state.plants.entries()) {
    const info = get_clover_info(key)
    if (info.stage >= 3) continue
    // wait a sec after advancing a stage before showing the next progress bar
    if (plant.stage_changed_at && Date.now() - plant.stage_changed_at < 1000) continue
    const img_c = get_plant_stage_img(key, info.stage)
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

export function draw_shop_tooltip() {
  if (!state.hole_open || !state.hovered_shop_id || state.hole_shop_alpha <= 0.01) return
  const layout = get_shop_layout()
  const item = layout.items.find((i) => i.id === state.hovered_shop_id)
  if (!item || !item.def.desc) return
  const lines = wrap_tooltip_lines(item.def.desc, 160, 16)
  draw_tooltip_box(lines, item.x + Math.round(item.w / 2), item.y - 2, "above")
}

function format_plant_time(ms) {
  const s = Math.max(0, ms / 1000)
  if (s >= 604800) return `${(s / 604800).toFixed(1)}w`
  if (s >= 86400) return `${(s / 86400).toFixed(1)}d`
  if (s >= 3600) return `${(s / 3600).toFixed(1)}h`
  if (s >= 60) return `${(s / 60).toFixed(1)}m`
  return `${s.toFixed(1)}s`
}

function draw_plant_tooltip(plant_key, anchor_x, anchor_y) {
  const info = get_clover_info(plant_key)
  const plant = state.plants.get(plant_key)
  const def = plant ? plant_defs[plant.type] : null
  const base_name = def ? def.name : "fishcoin clover"
  const is_mythic = Boolean(plant && plant.is_mythic)
  const buffs = info.buffs || { has_water: false, has_luck: false, speed_mult: 1 }
  const icons = state.tooltip_imgs || {}

  const pad_x = 5
  const pad_y = 4
  const line_h = 11
  const col_gap = 10

  // top row: [MYTHIC ]name + [boost_icon][2.7x]
  const name_parts = []
  if (is_mythic) name_parts.push(get_pixel_text_sprite("MYTHIC", 16, get_mythic_rainbow()))
  name_parts.push(get_pixel_text_sprite(base_name, 16, "#ffffff"))
  const name_w = name_parts.reduce((acc, s, idx) => acc + s.width + (idx > 0 ? 3 : 0), 0)

  const show_boost = info.stage < 3 && buffs.speed_mult >= 1.05
  const boost_sprite = show_boost ? get_pixel_text_sprite(`${buffs.speed_mult.toFixed(1)}x`, 16, "#9a9a9a") : null
  const boost_img = show_boost ? get_trimmed_sprite(icons.boost) : null
  const boost_w = show_boost ? (boost_img ? boost_img.width + 2 : 0) + boost_sprite.width : 0

  // bottom row: time -> stage/3 (underlined target) + buff icons
  let bot_left_w = 0
  let ready_sprite = null
  let time_sprite = null
  let stage_num_sprite = null
  let stage_den_sprite = null
  const arrow_img = get_trimmed_sprite(icons.arrow)
  if (info.stage >= 3) {
    ready_sprite = get_pixel_text_sprite(`grown ${format_plant_time(info.grown_ago_ms || 0)} ago`, 16, "#8ee06b")
    bot_left_w = ready_sprite.width
  } else {
    time_sprite = get_pixel_text_sprite(format_plant_time(info.remaining_ms), 16, "#ffffff")
    stage_num_sprite = get_pixel_text_sprite(String(info.stage + 1), 16, "#ffffff")
    stage_den_sprite = get_pixel_text_sprite("/3", 16, "#ffffff")
    bot_left_w =
      time_sprite.width +
      (arrow_img ? 2 + arrow_img.width + 2 : 4) +
      stage_num_sprite.width +
      1 +
      stage_den_sprite.width
  }

  const buff_imgs = []
  if (buffs.has_water && icons.water) buff_imgs.push({ img: get_trimmed_sprite(icons.water), frac: 1 })
  if (buffs.has_fertilize && icons.fertilize) {
    // slow steady flash the entire time to signal a temporary buff, with vertical fill for stacks
    const flash_on = Math.floor(performance.now() / 650) % 2 === 0
    if (flash_on) buff_imgs.push({ img: get_trimmed_sprite(icons.fertilize), frac: buffs.fertilize_frac ?? 1 })
  }
  if (buffs.has_luck && icons.luck) buff_imgs.push({ img: get_trimmed_sprite(icons.luck), frac: buffs.luck_frac ?? 1 })
  if (buffs.has_mythic && icons.mythic) {
    const hue = Math.floor(((performance.now() * 0.18) % 360) / 15) * 15
    buff_imgs.push({ img: get_trimmed_sprite(get_hue_shifted_sprite(icons.mythic, hue)), frac: buffs.mythic_frac ?? 1 })
  }
  const buff_gap = 3
  const buff_w = buff_imgs.reduce((acc, entry, idx) => acc + entry.img.width + (idx > 0 ? buff_gap : 0), 0)

  const top_w = name_w + (boost_w > 0 ? col_gap + boost_w : 0)
  const bot_w = bot_left_w + (buff_w > 0 ? col_gap + buff_w : 0)
  const box_w = Math.max(top_w, bot_w) + pad_x * 2
  const box_h = line_h * 2 + pad_y * 2 - 2

  const tx = Math.max(2, Math.min(view_w - box_w - 2, Math.round(anchor_x - box_w / 2)))
  const by = Math.max(2, Math.min(view_h - box_h - 2, Math.round(anchor_y - box_h)))

  ctx.fillStyle = "rgba(18, 18, 18, 0.88)"
  ctx.fillRect(tx, by, box_w, box_h)

  // draw top row
  let ox = tx + pad_x
  const top_y = by + pad_y
  for (let i = 0; i < name_parts.length; i++) {
    ctx.drawImage(name_parts[i], ox, top_y)
    ox += name_parts[i].width + (i === 0 && is_mythic ? 3 : 0)
  }
  if (show_boost) {
    let rx = tx + box_w - pad_x - boost_w
    if (boost_img) {
      const nudge_x = Math.round(Math.sin(performance.now() * 0.01) * 1.2)
      ctx.drawImage(boost_img, rx + nudge_x, top_y + Math.round((8 - boost_img.height) / 2))
      rx += boost_img.width + 2
    }
    ctx.drawImage(boost_sprite, rx, top_y)
  }

  // draw bottom row
  const bot_y = by + pad_y + line_h
  let lx = tx + pad_x
  if (info.stage >= 3) {
    ctx.drawImage(ready_sprite, lx, bot_y)
  } else {
    ctx.drawImage(time_sprite, lx, bot_y)
    lx += time_sprite.width
    if (arrow_img) {
      lx += 2
      if (Math.floor(performance.now() / 650) % 2 === 0) {
        ctx.drawImage(arrow_img, lx, bot_y + Math.round((8 - arrow_img.height) / 2))
      }
      lx += arrow_img.width + 2
    } else {
      lx += 4
    }
    ctx.drawImage(stage_num_sprite, lx, bot_y)
    ctx.fillStyle = "#ffffff"
    ctx.fillRect(lx, bot_y + 8, stage_num_sprite.width, 1)
    lx += stage_num_sprite.width + 1
    ctx.drawImage(stage_den_sprite, lx, bot_y)
  }

  if (buff_imgs.length > 0) {
    let bx_r = tx + box_w - pad_x - buff_w
    for (let i = 0; i < buff_imgs.length; i++) {
      const { img: im, frac } = buff_imgs[i]
      const by_i = bot_y + Math.round((8 - im.height) / 2)
      if (frac < 1) {
        // draw elapsed top portion at 50% alpha and remaining bottom portion solid
        const rem_h = Math.max(0, Math.round(im.height * frac))
        const cut_h = im.height - rem_h
        if (cut_h > 0) {
          ctx.save()
          ctx.globalAlpha = 0.5
          ctx.drawImage(im, 0, 0, im.width, cut_h, bx_r, by_i, im.width, cut_h)
          ctx.restore()
        }
        if (rem_h > 0) {
          ctx.drawImage(im, 0, cut_h, im.width, rem_h, bx_r, by_i + cut_h, im.width, rem_h)
        }
      } else {
        ctx.drawImage(im, bx_r, by_i)
      }
      bx_r += im.width + buff_gap
    }
  }
}

export function draw_tooltips() {
  const layout = get_toolbar_layout()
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
  } else if (state.bag_hover && !state.guide_open && !state.bag_open && state.mouse_pos) {
    draw_tooltip_box(["bag"], state.mouse_pos.x, state.mouse_pos.y, "right")
  } else if (state.hovered_coin_id && state.mouse_pos) {
    draw_tooltip_box([state.hovered_coin_id], state.mouse_pos.x, state.mouse_pos.y, "left")
  } else if (state.hovered_plant_key && !state.guide_open) {
    const info = get_clover_info(state.hovered_plant_key)
    const img_c = get_plant_stage_img(state.hovered_plant_key, info.stage)
    const [col, row, y] = state.hovered_plant_key.split(",").map(Number)
    const pos = tile_to_screen(col, row)
    const cx = Math.round(pos.x + half_tile_w - state.cam_x)
    const top_y = img_c ? get_plant_top_y(col, row, y, img_c) : 0
    const anchor_y = info.stage >= 3 ? top_y - 4 : top_y - 9
    draw_plant_tooltip(state.hovered_plant_key, cx, anchor_y)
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

export function get_bag_layout() {
  const visible_ids = new Set(get_visible_toolbar_slots().map((s) => s.id))
  const owned = toolbar_slots.filter((s) => {
    if (visible_ids.has(s.id)) return false
    if (s.id === "fish") return state.has_rod
    return !s.is_block || (state.inventory[s.id] || 0) > 0
  })
  const cols = 6
  const cell_w = 48
  const cell_h = 44
  const gap_x = 8
  const gap_y = 8
  const rows = Math.max(1, Math.ceil(owned.length / cols))
  const count_in_row = Math.min(cols, Math.max(1, owned.length))
  const total_w = count_in_row * cell_w + (count_in_row - 1) * gap_x
  const total_h = rows * cell_h + (rows - 1) * gap_y
  const start_x = Math.round((view_w - total_w) / 2)
  const start_y = Math.max(46, Math.round((view_h - total_h) / 2))
  const items = owned.map((slot, i) => ({
    slot,
    id: slot.id,
    count: state.inventory[slot.id] || 0,
    x: start_x + (i % cols) * (cell_w + gap_x),
    y: start_y + Math.floor(i / cols) * (cell_h + gap_y),
    w: cell_w,
    h: cell_h,
  }))
  return { items, start_x, start_y, total_w, total_h }
}

export function draw_bag_ui() {
  if (!state.bag_open) return
  ctx.fillStyle = "rgba(0, 0, 0, 0.78)"
  ctx.fillRect(0, 0, view_w, view_h)

  draw_pixel_text("BAG", Math.round(view_w / 2), 18, 16, "#ffffff", "center", "top")

  const layout = get_bag_layout()
  if (layout.items.length === 0) {
    draw_pixel_text("empty", Math.round(view_w / 2), Math.round(view_h / 2), 16, "#888888", "center", "middle")
    return
  }

  for (const item of layout.items) {
    const icon = get_slot_icon(item.id)
    const hovered = state.hovered_bag_id === item.id
    if (icon) {
      const max_s = 24
      const scale = Math.min(1, max_s / Math.max(icon.width, icon.height))
      const dw = Math.round(icon.width * scale)
      const dh = Math.round(icon.height * scale)
      const ix = Math.round(item.x + (item.w - dw) / 2)
      const iy = item.y + 4 + Math.round((max_s - dh) / 2)
      draw_icon_with_outline(ctx, icon, ix, iy, dw, hovered ? "#ffffff" : "#000000", dh)
    }
    if (item.slot.is_block) {
      const count_str = String(item.count)
      const tx = item.x + Math.round(item.w / 2)
      const ty = item.y + 32
      draw_pixel_text(count_str, tx + 1, ty + 1, 16, "#000000", "center", "top")
      draw_pixel_text(count_str, tx, ty, 16, hovered ? "#ffe066" : "#dddddd", "center", "top")
    }
  }

  if (state.hovered_bag_id) {
    const item = layout.items.find((it) => it.id === state.hovered_bag_id)
    if (item) {
      draw_tooltip_box([item.slot.name], item.x + Math.round(item.w / 2), item.y - 2, "above")
    }
  }
}

export function draw_bag_button() {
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

export function draw_guide_button() {
  if (!state.guidebook_img) return
  const r = get_guide_button_rect()
  const outline = state.guide_hover || state.guide_open ? "#ffffff" : "#000000"
  draw_icon_with_outline(ctx, state.guidebook_img, r.x, r.y, r.w, outline)
}

const guide_lines_per_page = 12

const guide_asset_cache = new Map()

function get_guide_img(ref) {
  const plant_entry = state.plant_imgs[ref]
  if (plant_entry) return plant_entry.stages[3]
  let img = guide_asset_cache.get(ref)
  if (!img) {
    img = new Image()
    img.src = ref
    guide_asset_cache.set(ref, img)
  }
  return img.complete && img.naturalWidth > 0 ? img : null
}

function get_guide_pages() {
  if (!state.guide_text) return []
  const pages = []
  let current = []

  const flush = () => {
    while (current.length > 0 && current[current.length - 1] === "") current.pop()
    pages.push(current)
    current = []
  }

  for (const raw_line of state.guide_text.replace(/\r/g, "").split("\n")) {
    const trimmed = raw_line.trim()
    if (trimmed.toLowerCase() === "[pgbrk]") {
      flush()
      continue
    }
    const wrapped = /^\[img:[^\]]+\]/i.test(trimmed) ? [trimmed] : wrap_tooltip_lines(raw_line, 108, 16)
    for (const line of wrapped) {
      if (current.length === 0 && line === "") continue
      if (current.length >= guide_lines_per_page) flush()
      current.push(line)
    }
  }
  if (current.length > 0 || pages.length === 0) flush()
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

const shop_items_per_page = 4
const silhouette_cache = new WeakMap()

function get_silhouette_sprite(img, draw_w, draw_h) {
  if (!img) return null
  const key = `${draw_w}x${draw_h}`
  let by_size = silhouette_cache.get(img)
  if (!by_size) {
    by_size = new Map()
    silhouette_cache.set(img, by_size)
  }
  const cached = by_size.get(key)
  if (cached) return cached

  const off = document.createElement("canvas")
  off.width = draw_w + 2
  off.height = draw_h + 2
  const octx = off.getContext("2d")
  octx.imageSmoothingEnabled = false

  const fill_shape = (color) => {
    const tmp = document.createElement("canvas")
    tmp.width = draw_w
    tmp.height = draw_h
    const tctx = tmp.getContext("2d")
    tctx.imageSmoothingEnabled = false
    tctx.drawImage(img, 0, 0, draw_w, draw_h)
    tctx.globalCompositeOperation = "source-atop"
    tctx.fillStyle = color
    tctx.fillRect(0, 0, draw_w, draw_h)
    return tmp
  }

  const outline_col = fill_shape("#5a5a5a")
  const dark = fill_shape("#141414")
  octx.drawImage(outline_col, 0, 1)
  octx.drawImage(outline_col, 2, 1)
  octx.drawImage(outline_col, 1, 0)
  octx.drawImage(outline_col, 1, 2)
  octx.drawImage(dark, 1, 1)

  by_size.set(key, off)
  return off
}

function get_move_box_cost() {
  let max_cost = 0
  for (const id of state.discovered_plants) {
    const def = plant_defs[id]
    if (def && def.cost_pc > max_cost) max_cost = def.cost_pc
  }
  return Math.max(25, Math.round(max_cost * 0.15))
}

function get_all_shop_entries() {
  const entries = []
  entries.push({
    id: "move",
    def: { id: "move", name: "moving box", cost_pc: get_move_box_cost() },
    is_plant: false,
  })
  if (!state.has_rod) {
    entries.push({
      id: "fish",
      def: { id: "fish", name: "fisher", cost_pc: 100 },
      is_plant: false,
    })
  } else if (!state.has_golden_rod) {
    entries.push({
      id: "golden_rod",
      def: { id: "golden_rod", name: "golden fisher", cost_pc: 50000 },
      is_plant: false,
    })
  }
  for (const id of Object.keys(plant_defs)) {
    const base = plant_defs[id]
    let cost_pc = base.cost_pc
    if (id === "clover" && clover_luck_config.step_pc > 0) {
      let owned = state.inventory.clover || 0
      for (const p of state.plants.values()) {
        if (p.type === "clover") owned++
      }
      const extra = Math.max(0, owned - (clover_luck_config.free_count || 0))
      cost_pc = Math.round(base.cost_pc + extra * clover_luck_config.step_pc)
    }
    entries.push({
      id,
      def: cost_pc === base.cost_pc ? base : { ...base, cost_pc },
      is_plant: true,
    })
  }
  return entries
}

export function get_shop_page_count() {
  return Math.max(1, Math.ceil(get_all_shop_entries().length / shop_items_per_page))
}

export function get_shop_layout() {
  const all = get_all_shop_entries()
  const page_count = Math.max(1, Math.ceil(all.length / shop_items_per_page))
  const page = Math.max(0, Math.min(state.shop_page || 0, page_count - 1))
  const page_entries = all.slice(page * shop_items_per_page, (page + 1) * shop_items_per_page)
  const cols = page_entries.length
  const cell_w = 78
  const cell_h = 72
  const gap_x = 10
  const total_w = cols * cell_w + Math.max(0, cols - 1) * gap_x
  const total_h = cell_h
  const start_x = Math.round((view_w - total_w) / 2)
  const start_y = 92
  const items = page_entries.map((entry, i) => ({
    id: entry.id,
    def: entry.def,
    is_plant: entry.is_plant,
    x: start_x + i * (cell_w + gap_x),
    y: start_y,
    w: cell_w,
    h: cell_h,
  }))
  return { items, start_x, start_y, total_w, total_h, page, page_count }
}

export function get_shop_arrow_slots() {
  if (!state.pagearrow_img) return { left: null, right: null }
  const layout = get_shop_layout()
  if (layout.page_count <= 1) return { left: null, right: null }
  const w = state.pagearrow_img.width
  const h = state.pagearrow_img.height
  const y = layout.start_y + layout.total_h + 14
  const mid_x = Math.round(view_w / 2)
  return {
    left: { x: mid_x - 36 - w, y, w, h },
    right: { x: mid_x + 36, y, w, h },
  }
}

export function get_shop_arrow_rects() {
  const layout = get_shop_layout()
  const slots = get_shop_arrow_slots()
  return {
    left: layout.page > 0 ? slots.left : null,
    right: layout.page < layout.page_count - 1 ? slots.right : null,
  }
}

export function is_softlocked() {
  if (state.plants.size > 0) return false
  if ((state.inventory.clover || 0) > 0) return false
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

export function draw_hole_shop() {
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

    if (item.is_plant) {
      const imgs = state.plant_imgs[item.id]
      const seed_icon = imgs ? imgs.seed : null
      const plant_raw = imgs ? imgs.stages[3] : null
      const plant_icon = get_trimmed_sprite(plant_raw)
      const discovered = state.discovered_plants.has(item.id)
      const outline = hovered && can_afford ? "#ffffff" : "#000000"
      ctx.globalAlpha = state.hole_shop_alpha * (can_afford ? 1 : 0.4)

      if (seed_icon && plant_icon) {
        const sw = seed_icon.width
        const sh = seed_icon.height
        const ph = 20
        const pw = Math.round(plant_icon.width * (ph / plant_icon.height))
        const pair_gap = 4
        const pair_w = sw + pair_gap + pw
        const sx = Math.round(item.x + (item.w - pair_w) / 2)
        const sy_plant = item.y + 6
        const sy_seed = sy_plant + Math.round((ph - sh) / 2)
        draw_icon_with_outline(ctx, seed_icon, sx, sy_seed, sw, outline, sh)
        const px = sx + sw + pair_gap
        if (discovered) {
          draw_icon_with_outline(ctx, plant_icon, px, sy_plant, pw, outline, ph)
        } else {
          const sil = get_silhouette_sprite(plant_icon, pw, ph)
          if (sil) {
            ctx.drawImage(sil, px - 1, sy_plant - 1)
            const qx = px + Math.round(pw / 2)
            const qy = sy_plant + Math.round(ph / 2)
            draw_pixel_text("?", qx + 1, qy + 1, 16, "#000000", "center", "middle")
            draw_pixel_text("?", qx, qy, 16, "#cccccc", "center", "middle")
          }
        }
      } else if (seed_icon) {
        const ix = Math.round(item.x + (item.w - seed_icon.width) / 2)
        const iy = item.y + 4 + Math.round((24 - seed_icon.height) / 2)
        draw_icon_with_outline(ctx, seed_icon, ix, iy, seed_icon.width, outline, seed_icon.height)
      }
    } else if (item.id === "sign" && state.sign_img) {
      const icon_size = 24
      const ix = Math.round(item.x + (item.w - icon_size) / 2)
      const outline = hovered && can_afford ? "#ffffff" : "#000000"
      ctx.globalAlpha = state.hole_shop_alpha * (can_afford ? 1 : 0.4)
      draw_icon_with_outline(ctx, state.sign_img, ix, item.y + 4, icon_size, outline)
    } else if (item.id === "golden_rod" && state.golden_fish_img) {
      const iw = state.golden_fish_img.width
      const ih = state.golden_fish_img.height
      const ix = Math.round(item.x + (item.w - iw) / 2)
      const iy = item.y + 4 + Math.round((24 - ih) / 2)
      const outline = hovered && can_afford ? "#ffffff" : "#000000"
      ctx.globalAlpha = state.hole_shop_alpha * (can_afford ? 1 : 0.4)
      draw_icon_with_outline(ctx, state.golden_fish_img, ix, iy, iw, outline, ih)
    } else if (item.id === "fish" && state.fish_img) {
      const iw = state.fish_img.width
      const ih = state.fish_img.height
      const ix = Math.round(item.x + (item.w - iw) / 2)
      const iy = item.y + 4 + Math.round((24 - ih) / 2)
      const outline = hovered && can_afford ? "#ffffff" : "#000000"
      ctx.globalAlpha = state.hole_shop_alpha * (can_afford ? 1 : 0.4)
      draw_icon_with_outline(ctx, state.fish_img, ix, iy, iw, outline, ih)
    } else if (item.id === "move" && state.move_img) {
      const iw = state.move_img.width
      const ih = state.move_img.height
      const ix = Math.round(item.x + (item.w - iw) / 2)
      const iy = item.y + 4 + Math.round((24 - ih) / 2)
      const outline = hovered && can_afford ? "#ffffff" : "#000000"
      ctx.globalAlpha = state.hole_shop_alpha * (can_afford ? 1 : 0.4)
      draw_icon_with_outline(ctx, state.move_img, ix, iy, iw, outline, ih)
    }

    ctx.globalAlpha = state.hole_shop_alpha
    const name_short = item.is_plant ? item.id.replace("_", " ") : item.def.name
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
    const inv_key = item.id
    const carrying = state.inventory[inv_key] || 0
    draw_pixel_text(`you have ${carrying}`, item.x + Math.round(item.w / 2), item.y + 56, 16, "#aaaaaa", "center", "top")
  }
  if (layout.page_count > 1) {
    ctx.globalAlpha = state.hole_shop_alpha
    const py = layout.start_y + layout.total_h + 14
    const arrow_h = state.pagearrow_img ? state.pagearrow_img.height : 12
    draw_pixel_text(
      `${layout.page + 1}/${layout.page_count}`,
      Math.round(view_w / 2),
      py + Math.round(arrow_h / 2),
      16,
      "#aaaaaa",
      "center",
      "middle"
    )
    if (state.pagearrow_img) {
      const arrows = get_shop_arrow_rects()
      if (arrows.left) {
        const outline = state.hovered_shop_arrow === "left" ? "#ffffff" : "#000000"
        draw_icon_with_outline(ctx, get_mirrored_pagearrow(), arrows.left.x, arrows.left.y, arrows.left.w, outline, arrows.left.h)
      }
      if (arrows.right) {
        const outline = state.hovered_shop_arrow === "right" ? "#ffffff" : "#000000"
        draw_icon_with_outline(ctx, state.pagearrow_img, arrows.right.x, arrows.right.y, arrows.right.w, outline, arrows.right.h)
      }
    }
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

const trimmed_sprite_cache = new WeakMap()

function get_trimmed_sprite(img) {
  if (!img) return null
  const cached = trimmed_sprite_cache.get(img)
  if (cached) return cached
  const off = document.createElement("canvas")
  off.width = img.width
  off.height = img.height
  const octx = off.getContext("2d")
  octx.drawImage(img, 0, 0)
  const data = octx.getImageData(0, 0, img.width, img.height).data
  let min_x = img.width
  let min_y = img.height
  let max_x = -1
  let max_y = -1
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (data[(y * img.width + x) * 4 + 3] > 0) {
        if (x < min_x) min_x = x
        if (y < min_y) min_y = y
        if (x > max_x) max_x = x
        if (y > max_y) max_y = y
      }
    }
  }
  if (max_x < min_x) return img
  const tw = max_x - min_x + 1
  const th = max_y - min_y + 1
  const out = document.createElement("canvas")
  out.width = tw
  out.height = th
  const out_ctx = out.getContext("2d")
  out_ctx.imageSmoothingEnabled = false
  out_ctx.drawImage(img, min_x, min_y, tw, th, 0, 0, tw, th)
  trimmed_sprite_cache.set(img, out)
  return out
}

function draw_guide_page_lines(lines, x, start_y, line_h) {
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    if (!raw) continue
    const y = start_y + i * line_h
    const match = raw.match(/^\[img:([^\]]+)\]\s*(.*)$/i)
    if (match) {
      const ref = match[1].trim()
      const rest = match[2]
      const raw_img = get_guide_img(ref)
      const img = get_trimmed_sprite(raw_img)
      let ox = x
      if (img) {
        const ih = Math.min(10, img.height)
        const iw = Math.round(img.width * (ih / img.height))
        ctx.drawImage(img, ox, y + Math.round((8 - ih) / 2), iw, ih)
        ox += iw + 3
      }
      if (rest) {
        const sprite = get_pixel_text_sprite(rest, 16, "#3a2a1e")
        ctx.drawImage(sprite, ox, y)
      }
      continue
    }
    const sprite = get_pixel_text_sprite(raw, 16, "#3a2a1e")
    ctx.drawImage(sprite, x, y)
  }
}

export function draw_guide_book() {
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

  draw_guide_page_lines(left_page, bx + 20, start_y, line_h)

  draw_guide_page_lines(right_page, bx + 150, start_y, line_h)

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

export function draw_coin_counters() {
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

    const gain = state.coin_gains[entry.id]
    if (gain && gain.life < gain.max_life) {
      const count_sprite = get_pixel_text_sprite(text, 16, "#ffffff")
      const gx = tx - count_sprite.width - 4
      const alpha = Math.max(0, 1 - gain.life / gain.max_life)
      const is_neg = gain.amount < 0
      const gtext = `${is_neg ? "-" : "+"}${Math.abs(gain.amount)}`
      const gcolor = is_neg ? "#e06b6b" : "#8ee06b"
      const gscale = gain.scale || 1
      ctx.save()
      ctx.globalAlpha = alpha
      if (gscale > 1.01) {
        const spr = get_pixel_text_sprite(gtext, 16, gcolor)
        const sh = get_pixel_text_sprite(gtext, 16, "#000000")
        const dw = Math.round(spr.width * gscale)
        const dh = Math.round(spr.height * gscale)
        const dx = gx - dw
        const dy = Math.round(ty - dh / 2)
        ctx.drawImage(sh, dx + 1, dy + 1, dw, dh)
        ctx.drawImage(spr, dx, dy, dw, dh)
      } else {
        draw_pixel_text(gtext, gx + 1, ty + 1, 16, "#000000", "right", "middle")
        draw_pixel_text(gtext, gx, ty, 16, gcolor, "right", "middle")
      }
      ctx.restore()
    }
  }
}

