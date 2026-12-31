# fishcoin garden

## running locally

this project uses es modules, so opening `index.html` directly over `file://` will hit cors errors in the browser

serve the folder with python instead:

```bash
python -m http.server 8000
```

then open `http://localhost:8000`
