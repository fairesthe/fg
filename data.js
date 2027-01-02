import { plant_defs, fishing_loot, fishing_timing, fishing_streak, reward_range, mythic_config, clover_luck_config, water_boost_config, fertilize_config, stage_split, state } from "./config.js"

// assets --------------------
export function load_image(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

export function tint_sprite_gold(img, tint_browns = false) {
  const off = document.createElement("canvas")
  off.width = img.width
  off.height = img.height
  const octx = off.getContext("2d")
  octx.imageSmoothingEnabled = false
  octx.drawImage(img, 0, 0)
  const image_data = octx.getImageData(0, 0, img.width, img.height)
  const d = image_data.data

  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue
    const r = d[i]
    const g = d[i + 1]
    const b = d[i + 2]
    // leave very dark outlines untouched
    const lum = (r * 0.3 + g * 0.59 + b * 0.11) / 255
    if (lum < 0.2) continue
    if (g > r * 1.08 && g > b * 1.08) {
      // shift greens into bright warm gold
      d[i] = Math.min(255, Math.round(g * 1.32))
      d[i + 1] = Math.min(255, Math.round(g * 1.06))
      d[i + 2] = Math.min(255, Math.round(b * 0.55))
    } else if (tint_browns && r > g && g > b && r > 70) {
      // only tint browns/tans on the seed so the tree trunk and dirt mound stay untouched
      d[i] = Math.min(255, Math.round(r * 1.35))
      d[i + 1] = Math.min(255, Math.round(r * 1.04))
      d[i + 2] = Math.min(255, Math.round(b * 0.55))
    }
  }

  octx.putImageData(image_data, 0, 0)
  return off
}

const hue_sprite_cache = new WeakMap()

export function get_hue_shifted_sprite(img, hue_deg) {
  if (!img) return null
  let by_hue = hue_sprite_cache.get(img)
  if (!by_hue) {
    by_hue = new Map()
    hue_sprite_cache.set(img, by_hue)
  }
  const h = hue_deg === -1 ? -1 : ((Math.round(hue_deg) % 360) + 360) % 360
  const cached = by_hue.get(h)
  if (cached) return cached

  const off = document.createElement("canvas")
  off.width = img.width
  off.height = img.height
  const octx = off.getContext("2d")
  octx.imageSmoothingEnabled = false
  if (h === 70 || h === 55 || h === -1) {
    // direct channel remap preserves exact pixel shading from the base red tulip
    octx.drawImage(img, 0, 0)
    const idata = octx.getImageData(0, 0, off.width, off.height)
    const d = idata.data
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue
      const r = d[i]
      const g = d[i + 1]
      const b = d[i + 2]
      if (h === -1) {
        const v = Math.min(255, Math.round(r * 1.12 + 28))
        d[i] = v
        d[i + 1] = v
        d[i + 2] = v
      } else {
        d[i] = Math.min(255, Math.round(r * 1.15 + 10))
        d[i + 1] = Math.min(255, Math.round(r * 0.98 + 8))
        d[i + 2] = Math.min(255, Math.round(b * 0.45 + g * 0.15))
      }
    }
    octx.putImageData(idata, 0, 0)
  } else {
    octx.filter = `hue-rotate(${h}deg) brightness(1.18) saturate(1.2)`
    octx.drawImage(img, 0, 0)
    octx.filter = "none"
  }
  by_hue.set(h, off)
  return off
}

// yaml --------------------
export function parse_plants_yaml(text) {
  let section = null
  let current_id = null

  for (const raw_line of text.split(/\r?\n/)) {
    if (!raw_line.trim() || raw_line.trim().startsWith("#")) continue
    const indent = raw_line.search(/\S/)
    const trimmed = raw_line.trim()
    const colon = trimmed.indexOf(":")
    if (colon === -1) continue
    const k = trimmed.slice(0, colon).trim()
    const v = trimmed.slice(colon + 1).split("#")[0].trim()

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
    } else if (section === "mythic" && indent === 2) {
      const num = Number(v)
      if (k === "chance" && !Number.isNaN(num)) mythic_config.chance = num
      else if (k === "reward_mult" && !Number.isNaN(num)) mythic_config.reward_mult = num
      else if (k === "boost_amt" && !Number.isNaN(num)) mythic_config.boost_amt = num
    } else if (section === "clover_luck" && indent === 2) {
      const num = Number(v)
      if (k === "min_clovers" && !Number.isNaN(num)) clover_luck_config.min_clovers = num
      else if (k === "sqrt_scale" && !Number.isNaN(num)) clover_luck_config.sqrt_scale = num
      else if (k === "free_count" && !Number.isNaN(num)) clover_luck_config.free_count = num
      else if (k === "step_pc" && !Number.isNaN(num)) clover_luck_config.step_pc = num
    } else if (section === "grow_boosts" && indent === 2) {
      const num = Number(v)
      if (k === "water" && !Number.isNaN(num)) water_boost_config.mult = num
      else if (k === "luck" && !Number.isNaN(num)) clover_luck_config.speed_cap = num
      else if (k === "mythic" && !Number.isNaN(num)) mythic_config.speed_cap = num
      else if (k === "fertilize" && !Number.isNaN(num)) fertilize_config.speed_cap = num
    } else if (section === "fertilize" && indent === 2) {
      const num = Number(v)
      if (!Number.isNaN(num) && k in fertilize_config) fertilize_config[k] = num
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

export function parse_loot_yaml(text) {
  fishing_loot.length = 0
  let section = null
  let current = null
  for (const raw_line of text.replace(/\r/g, "").split("\n")) {
    const trimmed = raw_line.trim()
    if (!trimmed || trimmed.startsWith("#")) continue
    const indent = raw_line.search(/\S/)
    const colon = trimmed.indexOf(":")
    if (colon === -1) continue
    const k = trimmed.slice(0, colon).trim()
    const v = trimmed.slice(colon + 1).split("#")[0].trim()
    if (indent === 0) {
      section = k
      current = null
    } else if (section === "timing" && indent === 2) {
      const num = Number(v)
      if (!Number.isNaN(num) && k in fishing_timing) fishing_timing[k] = num
    } else if (section === "streak" && indent === 2) {
      const num = Number(v)
      if (!Number.isNaN(num) && k in fishing_streak) fishing_streak[k] = num
    } else if (section === "loot" && indent === 2) {
      current = { id_key: k, weight: 1, min: 1, max: 1, rare: false }
      fishing_loot.push(current)
    } else if (section === "loot" && indent === 4 && current) {
      if (v === "true") current[k] = true
      else if (v === "false") current[k] = false
      else if (v !== "" && !Number.isNaN(Number(v))) current[k] = Number(v)
      else current[k] = v
    }
  }
}

export function parse_hole_man_yaml(text) {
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

export function set_hole_line(category, fallback) {
  const pool = state.hole_dialogue[category]
  const list = pool && pool.length > 0 ? pool : [fallback]
  state.hole_current_line = list[Math.floor(Math.random() * list.length)]
  state.hole_typed_chars = 0
}

// local save --------------------
const SAVE_KEY = "fishcoingarden_save_v1"

export function save_garden() {
  try {
    const payload = {
      noise_seed: state.noise_seed,
      cam_x: state.cam_x,
      cam_y: state.cam_y,
      coins: { ...state.coins },
      inventory: { ...state.inventory },
      has_rod: state.has_rod,
      has_golden_rod: state.has_golden_rod,
      has_super_till: state.has_super_till,
      discovered_plants: Array.from(state.discovered_plants),
      placed_voxels: Array.from(state.placed_voxels.entries()),
      removed_voxels: Array.from(state.removed_voxels),
      tilled_voxels: Array.from(state.tilled_voxels),
      plants: Array.from(state.plants.entries()),
      sign_texts: Array.from(state.sign_texts.entries()),
      spawn_sign_key: state.spawn_sign_key,
      spawn_hole_key: state.spawn_hole_key,
      col_max_y: Array.from(state.col_max_y.entries()),
    }
    localStorage.setItem(SAVE_KEY, JSON.stringify(payload))
  } catch (err) {
    console.warn("save failed", err)
  }
}

export function load_garden() {
  try {
    const raw = localStorage.getItem(SAVE_KEY)
    if (!raw) return false
    const data = JSON.parse(raw)
    if (!data || typeof data.noise_seed !== "number") return false
    state.noise_seed = data.noise_seed
    state.cam_x = Number(data.cam_x) || 0
    state.cam_y = Number(data.cam_y) || 0
    if (data.coins) Object.assign(state.coins, data.coins)
    if (data.inventory) Object.assign(state.inventory, data.inventory)
    state.has_rod = Boolean(data.has_rod)
    state.has_golden_rod = Boolean(data.has_golden_rod)
    state.has_super_till = Boolean(data.has_super_till)
    state.discovered_plants = new Set(data.discovered_plants || [])
    state.placed_voxels = new Map(data.placed_voxels || [])
    state.removed_voxels = new Set(data.removed_voxels || [])
    state.tilled_voxels = new Set(data.tilled_voxels || [])
    state.plants = new Map(data.plants || [])
    state.sign_texts = new Map(data.sign_texts || [])
    state.col_max_y = new Map(data.col_max_y || [])
    state.spawn_sign_key = data.spawn_sign_key || null
    state.spawn_hole_key = data.spawn_hole_key || null
    state.level_cache.clear()
    state.decor_cache.clear()
    state.rock_cache.clear()
    state.world_dirty = true
    return true
  } catch (err) {
    console.warn("load failed", err)
    return false
  }
}

export function clear_garden_save() {
  try {
    localStorage.removeItem(SAVE_KEY)
  } catch (err) {
    console.warn("clear save failed", err)
  }
}
