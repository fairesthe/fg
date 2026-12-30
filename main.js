// config --------------------
const canvas = document.getElementById("game")
const ctx = canvas.getContext("2d")
ctx.imageSmoothingEnabled = false

const view_w = canvas.width
const view_h = canvas.height

const tile_w = 28
const tile_h = 14
const sprite_size = 32

const half_tile_w = tile_w / 2
const half_tile_h = tile_h / 2
const sprite_pad_x = (sprite_size - tile_w) / 2
const sprite_pad_y = sprite_size - tile_h - 1
const skip_chance = 0.25

const pixel_size_input = document.getElementById("pixel_size")
const pixel_size_label = document.getElementById("pixel_size_label")
const show_grid_input = document.getElementById("show_grid")
const controls_el = document.querySelector(".controls")

const start_row = -1
const end_row = Math.ceil(view_h / half_tile_h) + 3
const start_col = -1
const end_col = Math.ceil(view_w / tile_w) + 1

let tile_img = null
let active_tiles = []

// assets --------------------
function load_image(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

// rendering --------------------
function tile_to_screen(col, row) {
  const stagger_x = Math.abs(row % 2) === 1 ? half_tile_w : 0
  return {
    x: Math.round(col * tile_w + stagger_x),
    y: Math.round(row * half_tile_h),
  }
}

function draw_tile(img, col, row) {
  const pos = tile_to_screen(col, row)
  ctx.drawImage(img, pos.x - sprite_pad_x, pos.y - sprite_pad_y)
}

function draw_iso_pixel(x, y, drawn) {
  const key = `${x},${y}`
  if (drawn.has(key)) return
  drawn.add(key)
  ctx.fillRect(x, y, 1, 1)
}

function draw_grid_diamond(col, row, drawn) {
  const pos = tile_to_screen(col, row)
  const cx = pos.x + half_tile_w
  const top_y = pos.y

  // 2px peak at the top and clean 2px steps down each side
  draw_iso_pixel(cx - 1, top_y, drawn)
  draw_iso_pixel(cx, top_y, drawn)

  for (let i = 1; i < half_tile_h; i++) {
    const x_left = cx - 1 - i * 2
    const x_right = cx + 1 + (i - 1) * 2
    const y = top_y + i

    draw_iso_pixel(x_left, y, drawn)
    draw_iso_pixel(x_left + 1, y, drawn)
    draw_iso_pixel(x_right, y, drawn)
    draw_iso_pixel(x_right + 1, y, drawn)
  }
}

function build_map() {
  active_tiles = []
  for (let row = start_row; row <= end_row; row++) {
    for (let col = start_col; col <= end_col; col++) {
      if (Math.random() < skip_chance) continue
      active_tiles.push({ col, row })
    }
  }
}

function render() {
  if (!tile_img) return
  ctx.clearRect(0, 0, view_w, view_h)

  for (const tile of active_tiles) {
    draw_tile(tile_img, tile.col, tile.row)
  }

  if (!show_grid_input.checked) return

  // draw crisp pixel grid on top without overlapping alpha
  ctx.fillStyle = "rgba(255, 255, 255, 0.4)"
  const drawn = new Set()
  for (let row = start_row; row <= end_row; row++) {
    for (let col = start_col; col <= end_col; col++) {
      draw_grid_diamond(col, row, drawn)
    }
  }
}

function update_pixel_size() {
  const scale = Number(pixel_size_input.value)
  canvas.style.width = `${view_w * scale}px`
  canvas.style.height = `${view_h * scale}px`
  pixel_size_label.textContent = `${scale}x`
}

// init --------------------
async function start() {
  tile_img = await load_image("assets/base.png")
  build_map()
  update_pixel_size()
  render()

  pixel_size_input.addEventListener("input", update_pixel_size)
  show_grid_input.addEventListener("change", render)

  // show controls only when mouse is near the top left corner
  document.addEventListener("mousemove", (e) => {
    const near_corner = e.clientX < 320 && e.clientY < 80
    controls_el.classList.toggle("visible", near_corner)
  })
  document.addEventListener("mouseleave", () => {
    controls_el.classList.remove("visible")
  })
}

start()
