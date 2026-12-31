# fishcoin garden

an isometric pixel-art garden built with vanilla js and html5 canvas

## running locally

this project uses es modules, so opening `index.html` directly over `file://` will hit cors errors in the browser

serve the folder with python instead:

```bash
python -m http.server 8000
```

then open `http://localhost:8000`

## controls

- drag to pan the camera
- click to use the active toolbar slot
- number keys switch toolbar slots

## project structure

- `index.html` - page shell, canvas, and ui controls
- `config.js` - constants, dom refs, offscreen canvases, and shared `state`
- `noise.js` - terrain noise helpers
- `world.js` - garden generation and tile helpers
- `data.js` - asset loading and yaml parsing
- `particles.js` - particle and coin drop logic
- `ui.js` - toolbar, tooltips, guide book, and coin hole shop
- `render.js` - isometric drawing and animation loop
- `main.js` - input handling, interactions, and startup
- `assets/` - sprites, fonts, yaml/text data, and source `.pdn` files
- `plan.md` - roadmap ideas and project terminology
