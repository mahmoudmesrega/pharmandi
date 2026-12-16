#!/usr/bin/env python3
import os
# Final verified chip: depth 2, seal at the END of the word, gold + blue, AR + EN.
MODE = os.environ.get('BADGE_MODE','chip')  # 'chip' = word+seal, 'seal' = seal alone

SPRITE = """<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
<linearGradient id="vsG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FBE08A"/><stop offset=".42" stop-color="#E8BC46"/><stop offset=".75" stop-color="#D2A227"/><stop offset="1" stop-color="#B98A15"/></linearGradient>
<linearGradient id="vsB" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9FC0FA"/><stop offset=".42" stop-color="#3E76E0"/><stop offset=".75" stop-color="#2C63D9"/><stop offset="1" stop-color="#1B45A0"/></linearGradient>
</defs></svg>"""

CHIP_CSS = r"""
.vchip{display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border-radius:9px;line-height:1;
  white-space:nowrap;flex:none;font-family:'Manrope',system-ui,sans-serif;font-weight:700;
  font-size:12.5px;letter-spacing:-.015em;color:#7E6229;border:1px solid #CFA63C;
  background:linear-gradient(180deg,#FFFEF9 0%,#FCF5DF 42%,#F6E8C1 100%);
  box-shadow:inset 0 1.5px 0 #fff, inset 0 1px 1px rgba(255,255,255,.6),
             inset 0 -1.5px 2px rgba(168,130,38,.30),
             0 2px 3px rgba(150,115,25,.34), 0 1px 1px rgba(150,115,25,.30),
             0 0 0 3px rgba(226,199,122,.14)}
.vchip .vsl{display:inline-block;vertical-align:middle;flex:none;overflow:visible}
.vchip.ar{font-family:'PlexAr',sans-serif;font-weight:700;letter-spacing:0}
.vchip.blue{color:#33518C;border-color:#8FAAE0;
  background:linear-gradient(180deg,#FBFDFF 0%,#EEF4FE 42%,#DEE9FA 100%);
  box-shadow:inset 0 1.5px 0 #fff, inset 0 1px 1px rgba(255,255,255,.6),
             inset 0 -1.5px 2px rgba(40,75,140,.22),
             0 2px 3px rgba(30,60,120,.28), 0 1px 1px rgba(30,60,120,.24),
             0 0 0 3px rgba(150,185,235,.14)}
.vchip.lg{font-size:14px;padding:4px 10px;gap:5px;border-radius:10px}
h1 .vchip{vertical-align:middle;margin-inline-start:10px;font-size:15px;padding:4px 10px;border-radius:11px}
.sonly{display:inline-block;line-height:0;vertical-align:middle;flex:none;margin-inline-start:2px;
  transform:translateY(-.5px)}
.sonly svg{display:block}
h1 .sonly{margin-inline-start:9px;transform:translateY(-2px)}
h1 .sonly svg{width:24px;height:24px}
.cocard h3 .sonly svg{width:18px;height:18px}
.vchip .vsl{transform:translateY(-.75px)}
"""


def seal(m, size):
    g = 'vsG' if m == 'y' else 'vsB'
    rim = '#8E6A0C' if m == 'y' else '#14367A'
    check = '#3B2C08' if m == 'y' else '#ffffff'
    sh = 'rgba(130,95,10,.45)' if m == 'y' else 'rgba(20,50,110,.45)'
    return (f'<svg class="vsl" width="{size}" height="{size}" viewBox="0 0 100 100" aria-hidden="true" '
            f'style="filter:drop-shadow(0 1.4px 1.6px {sh})">'
            f'<circle cx="50" cy="50" r="49" fill="url(#{g})"/>'
            f'<circle cx="50" cy="50" r="48" fill="none" stroke="{rim}" stroke-opacity=".55" stroke-width="2"/>'
            f'<path d="M16 34 A 36 36 0 0 1 84 34" fill="none" stroke="#fff" stroke-opacity=".75" '
            f'stroke-width="5.5" stroke-linecap="round"/>'
            f'<path d="M29 51 L43 65 L72 33" fill="none" stroke="{check}" stroke-width="11" '
            f'stroke-linecap="round" stroke-linejoin="round"/></svg>')


def seal_only(m='y', size=16, lang='en', extra=''):
    lab = '\u0645\u0648\u062b\u0651\u0642' if lang == 'ar' else 'Verified'
    cls = 'sonly' + (' ' + extra if extra else '')
    return f'<span class="{cls}" role="img" aria-label="{lab}" title="{lab}">{seal(m, size)}</span>'


def chip(m='y', lang='en', size=16, extra='', mode=None):
    """Word first, seal last (so the seal sits at the end of the word in both directions)."""
    if (MODE if mode is None else mode) == 'seal':
        return seal_only(m, size, lang, extra)
    word = 'موثّق' if lang == 'ar' else 'Verified'
    cls = 'vchip' + (' ar' if lang == 'ar' else '') + (' blue' if m == 'b' else '') + (' ' + extra if extra else '')
    return f'<span class="{cls}"><span>{word}</span>{seal(m, size)}</span>'


def both(m='y', size=16, extra=''):
    """Both languages in one markup block for pages that switch with body.ar / body.en."""
    return (f'<span class="t-ar">{chip(m, "ar", size, extra)}</span>'
            f'<span class="t-en">{chip(m, "en", size, extra)}</span>')
