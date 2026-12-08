"""Take the dashboard's three screenshots from a built output directory (main.ts has run).

Usage: python3 tools/shoot.py <output-dir> <screenshots-dir>
The board is 1440 x 1440 CSS pixels, its blind tests open. The detail view is a 1200 x 1507 CSS window at 0.9558x
(1147 x 1440 pixels): its two columns show the arithmetic, the whole plan, the odds curve, where the row sits, the net
tables, the what-ifs and the blind-priced peers. The filtered view is a narrow screen, 667 x 837 CSS pixels at 1.2x
(800 x 1004 pixels, the page's one-column layout), so its text stays readable when the image is shown small. Each is
saved as JPEG at the highest quality within its byte budget: 470 + 330 + 240 KB keep dossier.json, which carries them
in base64 beside 64 KB of source, under the gate's 1.5 MiB (main.ts refuses a bigger one).
Console errors fail the run, so a screenshot never shows a page whose script broke.
"""
import os, sys
from playwright.sync_api import sync_playwright

out, dest = sys.argv[1], sys.argv[2]
page_url = 'file://' + os.path.abspath(os.path.join(out, 'dashboard', 'index.html'))
# (file, address, CSS selector to scroll to the top of the frame or None for the page top, (width, height, scale), bytes)
WIDE, DETAIL, NARROW = (1440, 1440, 1), (1200, 1507, 0.9558), (667, 837, 1.2)
VIEWS = [
    ('1-board.jpg', '#board?tests=1', None, WIDE, 470_000),
    ('2-detail.jpg', '#p/hertzflow', '.head', DETAIL, 330_000),
    ('3-filtered.jpg', '#board?lane=early&verdict=FARM&sort=hour&open=monolith-market', '.panel:has(>.board)', NARROW, 240_000),
]
os.makedirs(dest, exist_ok=True)
errors = []
with sync_playwright() as p:
    browser = p.chromium.launch()
    for name, hash_, anchor, (w, h, scale), budget in VIEWS:
        page = browser.new_page(viewport={'width': w, 'height': h}, device_scale_factor=scale)
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(page_url + hash_)
        page.wait_for_timeout(400)
        y = page.evaluate('s => s ? document.querySelector(s).getBoundingClientRect().top + scrollY - 12 : 0', anchor)
        for q in range(95, 40, -3):
            data = page.screenshot(type='jpeg', quality=q, full_page=True, clip={'x': 0, 'y': y, 'width': w, 'height': h})
            if len(data) <= budget:
                break
        open(os.path.join(dest, name), 'wb').write(data)
        print(name, hash_, f'{len(data) // 1024} KB at quality {q}')
        page.close()
    browser.close()
if errors:
    sys.exit('page errors: ' + ' | '.join(errors[:5]))
