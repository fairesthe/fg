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

both `.txt` files are updated automatically by `.git/hooks/post-commit` on every commit (amends the commit once with `SKIP_CHANGELOG_HOOK=1` so the new commit message is included and nothing is left staged):

```sh
#!/bin/sh
if [ "$SKIP_CHANGELOG_HOOK" = "1" ]; then
  exit 0
fi
git rev-list --count HEAD > assets/text/version.txt
git log --pretty=format:"%h %ad %s" --date=short > assets/text/changelog.txt
git add assets/text/version.txt assets/text/changelog.txt
SKIP_CHANGELOG_HOOK=1 git commit --amend --no-edit --no-verify
```
