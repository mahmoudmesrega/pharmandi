#!/bin/bash
# Fetches each brand's logo from its own official website into public/logos/.
# Usage: fetch-logos.sh <id> <site>   (called via xargs)
id="$1"; site="$2"
out="/downloads/pharma-site/public/logos"
mkdir -p "$out"
[ -f "$out/$id.svg" ] || [ -f "$out/$id.png" ] || [ -f "$out/$id.jpg" ] || [ -f "$out/$id.webp" ] && { echo "$id SKIP"; exit 0; }
ua="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"
html=$(curl -sL --max-time 15 -A "$ua" "$site" 2>/dev/null | head -c 400000)
[ -z "$html" ] && { echo "$id FAIL fetch"; exit 0; }
# candidate logo urls: img tags whose src/alt/class mentions logo, og:image fallback
cand=$(printf '%s' "$html" | grep -oiE '<img[^>]+>' | grep -i 'logo' | grep -oE 'src="[^"]+"' | head -3 | sed 's/src="//;s/"$//')
[ -z "$cand" ] && cand=$(printf '%s' "$html" | grep -oiE 'property="og:image" content="[^"]+"' | head -1 | grep -oE 'content="[^"]+"' | sed 's/content="//;s/"$//')
ok=0
for u in $cand; do
  case "$u" in
    //*) u="https:$u";;
    /*) u="${site%/}$u";;
    http*) :;;
    *) u="${site%/}/$u";;
  esac
  ext="${u##*.}"; ext="${ext%%\?*}"; ext=$(echo "$ext" | tr 'A-Z' 'a-z')
  case "$ext" in svg|png|jpg|jpeg|webp) :;; *) ext=png;; esac
  [ "$ext" = "jpeg" ] && ext=jpg
  f="$out/$id.$ext"
  if curl -sL --max-time 12 -A "$ua" "$u" -o "$f" 2>/dev/null; then
    sz=$(stat -c%s "$f" 2>/dev/null || echo 0)
    if [ "$sz" -gt 400 ]; then
      head -c 200 "$f" | grep -qiE '<svg|<!DOCTYPE|PNG|JFIF|RIFF|GIF' && { echo "$id OK $u"; ok=1; break; }
    fi
    rm -f "$f"
  fi
done
[ "$ok" = 0 ] && echo "$id FAIL nologo"
