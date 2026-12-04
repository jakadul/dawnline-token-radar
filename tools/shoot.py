"""Take the dashboard's three screenshots from a built output directory (main.ts has run).

Usage: python3 tools/shoot.py <output-dir> <screenshots-dir>
Each view is 1440 x 1440 CSS pixels, saved as JPEG at the highest quality that stays within 350 KB.
Console errors fail the run, so a screenshot never shows a page whose script broke.
"""
import os, sys
from playwright.sync_api import sync_playwright

out, dest = sys.argv[1], sys.argv[2]
page_url = 'file://' + os.path.abspath(os.path.join(out, 'dashboard', 'index.html'))
VIEWS = [
    ('1-board.jpg', '#board?open=axis'),
    ('2-detail.jpg', '#p/axis'),
    ('3-filtered.jpg', '#board?lane=early&verdict=FARM&sort=hour'),
]
os.makedirs(dest, exist_ok=True)
errors = []
with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={'width': 1440, 'height': 1440}, device_scale_factor=1)
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errors.append(str(e)))
    for name, hash_ in VIEWS:
        page.goto(page_url + hash_)
        page.wait_for_timeout(400)
        for q in range(92, 40, -4):
            data = page.screenshot(type='jpeg', quality=q, clip={'x': 0, 'y': 0, 'width': 1440, 'height': 1440})
            if len(data) <= 350_000:
                break
        open(os.path.join(dest, name), 'wb').write(data)
        print(name, hash_, f'{len(data) // 1024} KB at quality {q}')
    browser.close()
if errors:
    sys.exit('page errors: ' + ' | '.join(errors[:5]))
