# fishcoin garden

a little isometric garden game i built

plant stuff for *coin*

check the guide book in game if you need help

## running locally

```bash
python -m http.server 8000
```

then open `http://localhost:8000`

## versioning

the top-left widget reads `readme.md`, `assets/text/version.txt`, and `assets/text/changelog.txt` so players can always see which build they're on.

both `.txt` files are updated automatically by `.git/hooks/commit-msg` on every commit (and staged right into that commit, including the new commit message):

```sh
echo $(($(git rev-list --count HEAD) + 1)) > assets/text/version.txt
msg=$(grep -v '^#' "$1" | sed '/^[[:space:]]*$/d' | head -n 1)
today=$(date +%Y-%m-%d)
{
  printf "head %s %s\n" "$today" "$msg"
  git log --pretty=format:"%h %ad %s" --date=short
} > assets/text/changelog.txt
git add assets/text/version.txt assets/text/changelog.txt
```
