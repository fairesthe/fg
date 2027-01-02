// config --------------------
export const canvas = document.getElementById("game")
export const ctx = canvas.getContext("2d")
ctx.imageSmoothingEnabled = false

export const view_w = canvas.width
export const view_h = canvas.height

export const tile_w = 28
export const tile_h = 14
export const sprite_size = 32

export const half_tile_w = tile_w / 2
export const half_tile_h = tile_h / 2
export const sprite_pad_x = (sprite_size - tile_w) / 2
export const sprite_pad_y = sprite_size - tile_h - 1
export const noise_scale = 0.004
export const height_levels = 8
export const min_y = -4
export const max_y = 20
export const water_level = 1
export const stone_depth = 3
export const step_px = 13
export const world_radius = 968

export const pixel_size_input = document.getElementById("pixel_size")
export const pixel_size_label = document.getElementById("pixel_size_label")
export const copy_perf_btn = document.getElementById("copy_perf_btn")
export const save_btn = document.getElementById("save_btn")
export const reset_save_btn = document.getElementById("reset_save_btn")
export const sign_modal = document.getElementById("sign_modal")
export const sign_input = document.getElementById("sign_input")
export const sign_save_btn = document.getElementById("sign_save_btn")

export const grid_canvas = document.createElement("canvas")
grid_canvas.width = view_w
grid_canvas.height = view_h
export const grid_ctx = grid_canvas.getContext("2d")
grid_ctx.imageSmoothingEnabled = false

export const world_canvas = document.createElement("canvas")
world_canvas.width = view_w
world_canvas.height = view_h
export const world_ctx = world_canvas.getContext("2d")
world_ctx.imageSmoothingEnabled = false

// shared mutable state --------------------
export const state = {
  cam_x: 0,
  cam_y: 0,
  is_panning: false,
  tile_img: null,
  dirt_img: null,
  sand_img: null,
  stone_img: null,
  ore_img: null,
  wood_img: null,
  golden_wood_img: null,
  lilypad_img: null,
  fish_item_imgs: {},
  rock_img: null,
  sign_img: null,
  hole_img: null,
  water_img: null,
  dig_img: null,
  till_img: null,
  camera_img: null,
  move_img: null,
  moving_plant: null,
  fish_img: null,
  golden_fish_img: null,
  rod_img: null,
  golden_rod_img: null,
  bobber_img: null,
  hook_img: null,
  fishing_nodes: [],
  fishing_cast: {
    active: false,
    x: 0,
    y: 0,
    in_water: false,
    bob_phase: 0,
    splashes: [],
    fish_state: "idle",
    fish_timer: 0,
    fish_x: 0,
    fish_y: 0,
    fish_vx: 0,
    fish_vy: 0,
    spook_score: 0,
    last_mx: null,
    last_my: null,
  },
  grasstop_img: null,
  sprout_img: null,
  tulip_flower_img: null,
  clover_imgs: [],
  plant_imgs: {},
  fishcoin_img: null,
  plantcoin_img: null,
  guidebook_img: null,
  bag_img: null,
  nope_img: null,
  book_ui_img: null,
  pagearrow_img: null,
  tooltip_imgs: { luck: null, mythic: null, water: null, fertilize: null, arrow: null, boost: null },
  decor_grass_imgs: [],
  flash_alpha: 0,
  toolbar_hover: false,
  toolbar_alpha: 0.5,
  hovered_slot_id: null,
  hovered_coin_id: null,
  guide_open: false,
  guide_hover: false,
  bag_open: false,
  bag_hover: false,
  hovered_bag_id: null,
  hovered_guide_arrow: null,
  guide_page: 0,
  guide_text: "",
  spawn_sign_key: null,
  spawn_hole_key: null,
  hovered_hole_key: null,
  hole_open: false,
  has_rod: false,
  has_golden_rod: false,
  has_super_till: false,
  super_till_img: null,
  hole_dim_alpha: 0,
  hole_shop_alpha: 0,
  hovered_shop_id: null,
  hovered_shop_arrow: null,
  shop_page: 0,
  discovered_plants: new Set(),
  hovered_hole_close: false,
  hovered_help_btn: false,
  hole_dialogue: {
    greetings: [],
    cant_afford: [],
    bought: [],
    help: [],
  },
  hole_current_line: "",
  hole_typed_chars: 0,
  sign_texts: new Map(),
  editing_sign_key: null,
  hovered_sign_key: null,
  welcome_text: "",
  hovering_spawn_sign: false,
  slot_scales: {},
  selected_slot: null,
  noise_seed: Math.random() * 10000,
  level_cache: new Map(),
  decor_cache: new Map(),
  rock_cache: new Map(),
  removed_voxels: new Set(),
  placed_voxels: new Map(),
  plants: new Map(),
  col_max_y: new Map(),
  tilled_voxels: new Set(),
  inventory: { clover: 1, grasstop: 0, dirt: 0, sand: 0, stone: 0, ore: 0, wood: 0, golden_wood: 0, lilypad: 0, bassfish: 0, catfish: 0, clownfish: 0, codfish: 0, rock: 0, sign: 0, move: 0 },
  coins: { fishcoin: 0, plantcoin: 0 },
  coin_drops: [],
  coin_gains: {},
  coin_scales: { fishcoin: 1, plantcoin: 1 },
  hovered_plant_key: null,
  hover_tile: null,
  mouse_pos: null,
  particles: [],
  last_tick_time: performance.now(),
  render_pending: false,
  frame_count: 0,
  last_fps_time: performance.now(),
  last_render_ms: 0,
  last_fps: 0,
  last_profile: null,
  world_dirty: true,
  last_world_sig: "",
}

export const stage_split = {
  s0: 0.20,
  s1: 0.55,
  s2: 0.25,
}
export const reward_range = {
  fishcoin: 0.25,
  plantcoin: 0.10,
}
export const mythic_config = {
  chance: 0.001,
  reward_mult: 10,
  boost_amt: 0.1,
  speed_cap: 1.0,
}
export const clover_luck_config = {
  min_clovers: 10,
  sqrt_scale: 0.05,
  speed_cap: 0.5,
  free_count: 20,
  step_pc: 0.25,
}
export const water_boost_config = {
  mult: 1.5,
}
export const fertilize_config = {
  max_stacks: 6,
  duration_seconds: 120,
  speed_cap: 3.0,
}
export const plant_defs = {}
export const fishing_loot = []
export const fishing_timing = {
  wait_min: 4.5,
  wait_max: 11.0,
  golden_wait_min: 2.5,
  golden_wait_max: 6.5,
}
export const fishing_streak = {
  bonus_per_catch: 0.1,
  max_stacks: 10,
}
export const clover_stage_2_ms = 12000
export const clover_stage_3_ms = 45000
export const clover_stage_4_ms = 60000

export function bump_slot(slot_id, scale = 1.35) {
  state.slot_scales[slot_id] = scale
}

export function promote_slot_to_toolbar(slot_id) {
  const idx = toolbar_slots.findIndex((s) => s.id === slot_id)
  if (idx === -1) return
  const visible = toolbar_slots.filter((s) => {
    if (s.id === "fish") return state.has_rod
    return !s.is_block || (state.inventory[s.id] || 0) > 0
  })
  // only move it if it would otherwise be hidden past slot 10
  if (visible.slice(0, 10).some((s) => s.id === slot_id)) return
  const slot10_id = visible[9] ? visible[9].id : null
  if (!slot10_id) return
  const [entry] = toolbar_slots.splice(idx, 1)
  const target_idx = toolbar_slots.findIndex((s) => s.id === slot10_id)
  if (target_idx !== -1) toolbar_slots.splice(target_idx, 0, entry)
  else toolbar_slots.push(entry)
}

export function bump_coin(coin_id, scale = 1.4, gain = 0) {
  state.coin_scales[coin_id] = scale
  if (gain !== 0) {
    const prev = state.coin_gains[coin_id]
    if (prev && prev.life < prev.max_life && Math.sign(prev.amount) === Math.sign(gain)) {
      prev.amount += gain
      prev.life = 0
      prev.scale = 1.4
    } else {
      state.coin_gains[coin_id] = { amount: gain, life: 0, max_life: 2.2, scale: 1.4 }
    }
  }
}

export const toolbar_slots = [
  { id: "till", key: "1", is_block: false, name: "harvester" },
  { id: "dig", key: "2", is_block: false, name: "digger" },
  { id: "camera", key: "3", is_block: false, name: "camera" },
  { id: "fish", key: null, is_block: false, name: "fisher" },
  { id: "clover", key: null, is_block: true, name: "fishcoin clover seed" },
  { id: "grasstop", key: null, is_block: true, name: "grass top" },
  { id: "dirt", key: null, is_block: true, name: "soil" },
  { id: "sand", key: null, is_block: true, name: "sand" },
  { id: "stone", key: null, is_block: true, name: "stone" },
  { id: "ore", key: null, is_block: true, name: "fishcoin ore" },
  { id: "wood", key: null, is_block: true, name: "wood" },
  { id: "golden_wood", key: null, is_block: true, name: "golden wood" },
  { id: "rock", key: null, is_block: true, name: "rock" },
  { id: "sign", key: null, is_block: true, name: "sign" },
  { id: "move", key: null, is_block: true, name: "moving box" },
  { id: "lilypad", key: null, is_block: true, name: "lily pad" },
  { id: "codfish", key: null, is_block: true, name: "codfish" },
  { id: "bassfish", key: null, is_block: true, name: "bassfish" },
  { id: "catfish", key: null, is_block: true, name: "catfish" },
  { id: "clownfish", key: null, is_block: true, name: "clownfish" },
]
