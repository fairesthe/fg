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
export const water_level = 1
export const stone_depth = 3
export const step_px = 13
export const world_radius = 968

export const pixel_size_input = document.getElementById("pixel_size")
export const pixel_size_label = document.getElementById("pixel_size_label")
export const copy_perf_btn = document.getElementById("copy_perf_btn")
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
  tile_img: null,
  dirt_img: null,
  sand_img: null,
  stone_img: null,
  rock_img: null,
  sign_img: null,
  hole_img: null,
  water_img: null,
  dig_img: null,
  till_img: null,
  camera_img: null,
  grasstop_img: null,
  sprout_img: null,
  clover_imgs: [],
  plant_imgs: {},
  fishcoin_img: null,
  plantcoin_img: null,
  guidebook_img: null,
  bag_img: null,
  nope_img: null,
  book_ui_img: null,
  pagearrow_img: null,
  decor_grass_imgs: [],
  flash_alpha: 0,
  hotbar_hover: false,
  hotbar_alpha: 0.5,
  hovered_slot_id: null,
  hovered_coin_id: null,
  guide_open: false,
  guide_hover: false,
  bag_hover: false,
  hovered_guide_arrow: null,
  guide_page: 0,
  guide_text: "",
  spawn_sign_key: null,
  spawn_hole_key: null,
  hovered_hole_key: null,
  hole_open: false,
  hole_dim_alpha: 0,
  hole_shop_alpha: 0,
  hovered_shop_id: null,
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
  inventory: { sprout: 1, grasstop: 0, dirt: 0, sand: 0, stone: 0, rock: 0, sign: 0 },
  coins: { fishcoin: 0, plantcoin: 0 },
  coin_drops: [],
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
export const plant_defs = {}
export const clover_stage_2_ms = 12000
export const clover_stage_3_ms = 45000
export const clover_stage_4_ms = 60000

export function bump_slot(slot_id, scale = 1.35) {
  state.slot_scales[slot_id] = scale
}

export function bump_coin(coin_id, scale = 1.4) {
  state.coin_scales[coin_id] = scale
}

export const hotbar_slots = [
  { id: "till", key: "1", is_block: false, name: "till" },
  { id: "dig", key: "2", is_block: false, name: "dig" },
  { id: "camera", key: "3", is_block: false, name: "camera" },
  { id: "sprout", key: "4", is_block: true, name: "fishcoin clover seed" },
  { id: "grasstop", key: "5", is_block: true, name: "grass top" },
  { id: "dirt", key: "6", is_block: true, name: "soil" },
  { id: "sand", key: "7", is_block: true, name: "sand" },
  { id: "stone", key: "8", is_block: true, name: "stone" },
  { id: "rock", key: "9", is_block: true, name: "rock" },
  { id: "sign", key: "0", is_block: true, name: "sign" },
]
