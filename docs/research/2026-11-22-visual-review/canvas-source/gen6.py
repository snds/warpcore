import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = sys.argv[1]
sys.argv = [sys.argv[0], ROOT]
G5 = {'__file__': os.path.join(HERE, 'gen5.py')}
exec(open(os.path.join(HERE, 'gen5.py')).read(), G5)
g = lambda *ks: [G5[k] for k in ks]
DARK, LIGHT, FONT, MONO, ic, I, mark, micro, page, iconbtn, btn, card, toggle, pill, symbolize, glassify, settings_page, P = g(
 'DARK','LIGHT','FONT','MONO','ic','I','mark','micro','page','iconbtn','btn','card','toggle','pill','symbolize','glassify','settings_page','P')

def select(t, value, w='240px', muted=False):
    return f'<span style="width:{w};max-width:100%;height:32px;box-sizing:border-box;padding:0 10px;border-radius:6px;border:1px solid {t["lines"]};display:flex;align-items:center;justify-content:space-between;font-size:13px;color:{t["muted"] if muted else t["text"]}">{value}{ic(I["chevd"],14)}</span>'

def row(t, title, desc, control):
    return f'<div style="display:flex;align-items:center;gap:16px;padding:14px 0;border-top:1px solid {t["line"]};flex-wrap:wrap"><span style="flex:1 1 300px;display:flex;flex-direction:column;gap:2px"><span style="font-size:14px;font-weight:500">{title}</span><span style="font-size:13px;line-height:20px;color:{t["sec"]}">{desc}</span></span>{control}</div>'

def agents2(t):
    tabs = ''.join(f'<button type="button" role="tab" aria-selected="{"true" if i==0 else "false"}" style="height:32px;padding:0 12px;border-radius:6px;border:0;background:{t["sel"] if i==0 else "transparent"};color:{t["text"] if i==0 else t["sec"]};font:inherit;font-size:13px;font-weight:{500 if i==0 else 400};display:flex;align-items:center;gap:8px">{ic(I[ico],16)}{n}{(" " + d) if d else ""}</button>' for i,(ico,n,d) in enumerate([('robot','Claude Code',''),('robot','Codex',''),('robot','Cursor',''),('robot','OpenCode',''),('chat','Chat','')]))
    models = [('Default','Uses the recommended model, currently Opus 5.5',True),('Opus 5.5','For everyday complex work',True),('Fable 5.2','The most capable, for the hardest and longest tasks',True),('Sonnet 5.5','Efficient for routine tasks',True),('Haiku 5.5','Fastest, for quick answers',False)]
    mr = ''.join(f'<div style="display:flex;align-items:center;gap:12px;padding:8px 0 8px 22px;border-top:1px solid {t["line"]}"><span style="flex:1;display:flex;flex-direction:column;gap:2px"><span style="font-size:13px;font-weight:500">{n}</span><span style="font-size:12px;color:{t["muted"]}">{d}</span></span>{toggle(t,on,"Offer " + n)}</div>' for n,d,on in models)
    head = f'''<div style="display:flex;align-items:center;gap:12px;padding:4px 0 20px">
  <span style="width:36px;height:36px;border-radius:8px;background:{t['hover']};display:flex;align-items:center;justify-content:center">{ic(I['robot'],20)}</span>
  <span style="flex:1;display:flex;flex-direction:column;gap:2px"><span style="font-size:15px;font-weight:600;display:flex;gap:8px;align-items:center">Claude Code{pill(t,'Default agent')}</span><span style="font-size:12px;color:{t['muted']}">Managed by Warpcore · 2.1.319 in each task’s sandbox · runs Claude models only</span></span>
  <span style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:{t['sec']}">{mark(t,'done')}Signed in</span>{btn(t,'Configure',small=True)}
</div>'''
    body = f'''
<div style="display:flex;align-items:center;gap:8px;flex-wrap:nowrap;min-width:0">
  <div role="tablist" aria-label="Agents" style="display:flex;gap:4px;flex-wrap:nowrap;overflow:hidden;min-width:0">{tabs}</div>
    <span style="position:relative;flex:0 0 auto"><button type="button" aria-haspopup="menu" aria-expanded="true" aria-label="2 more agents" style="height:32px;padding:0 10px;border-radius:6px;border:1px solid {t['line']};background:transparent;color:{t['sec']};font:inherit;font-size:13px;display:flex;align-items:center;gap:4px">+2{ic(I['chevd'],14)}</button>
      <div role="menu" style="position:absolute;top:38px;left:0;z-index:2;width:220px;background:{t['pop']};border:1px solid {t['line']};border-radius:8px;box-shadow:{t['shadow']};padding:4px">
        <div role="menuitem" style="display:flex;align-items:center;gap:10px;height:32px;padding:0 10px;border-radius:6px;background:{t['hover']};font-size:13px">{ic(I['robot'],16)}OpenHands</div>
        <div role="menuitem" style="display:flex;align-items:center;gap:10px;height:32px;padding:0 10px;border-radius:6px;font-size:13px">{ic(I['robot'],16)}Nanocoder</div>
      </div></span>
  <span style="flex:1 1 auto"></span>
  <button type="button" style="flex:0 0 auto;height:32px;padding:0 12px;border-radius:6px;border:1px solid {t['lines']};background:transparent;color:{t['text']};font:inherit;font-size:13px;font-weight:500;display:flex;align-items:center;gap:6px">{ic(I['plus'],16)}Add an agent</button>
</div>
{card(t, f"""<div style="padding:20px 24px 8px">{head}
{row(t,'Default model','New threads on this agent start with it. A setup or project can choose another.', select(t,'Agent default'))}
{row(t,'Default effort','How hard it thinks before acting. Higher is slower and costs more.', select(t,'Medium'))}
<div style="padding:14px 0 6px;border-top:1px solid {t['line']};display:flex;flex-direction:column;gap:8px"><span style="font-size:14px;font-weight:500">Models it can use</span><span style="height:32px;box-sizing:border-box;padding:0 10px;border-radius:6px;border:1px solid {t['lines']};display:flex;align-items:center;gap:8px;color:{t['muted']};font-size:13px">{ic(I['search'],14)}Search Claude models</span><span style="display:flex;align-items:center;gap:6px;font-size:13px;font-weight:500;padding-top:4px">{ic(I['chevd'],14)}Anthropic <span style="color:{t['muted']};font-weight:400">4 of 5 on</span></span></div>
{mr}
{row(t,'Permission mode','Plan only, Ask each step, Auto or Hands-off. The strictest of project, setup and agent wins. <a href="Permissions.dc.html" style="text-decoration:none">How modes work</a>', select(t,'Auto'))}
{row(t,'Show its thinking','Show the reasoning in the thread as it works. Uses more tokens.', toggle(t,False,'Show its thinking'))}
{row(t,'What it learns','Let it propose notes to the project’s Knowledge. You accept each one.', select(t,'Propose notes'))}
{row(t,'Environment variables','Values passed to it in every task, like HTTPS_PROXY. Secrets go in Download sources instead.', btn(t,'Add variable',small=True))}
{row(t,'Approved rules','Actions it may take without asking, saved when you chose Always.', btn(t,'Review 3 rules',small=True))}
</div>""")}'''
    return settings_page(t, 'Agents', 'The agents that run tasks. Each one has its own models and settings; providers are set up separately.', body)

def add_provider2(t):
    def tile(icon, name, note, cur=False):
        return f'<button type="button" aria-pressed="{"true" if cur else "false"}" style="display:flex;align-items:center;gap:10px;padding:10px;border-radius:8px;border:1px solid {t["atext"] if cur else t["line"]};background:{t["asoft"] if cur else "transparent"};color:{t["text"]};font:inherit;text-align:left;min-width:0"><span style="color:{t["sec"]}">{ic(I[icon],18)}</span><span style="display:flex;flex-direction:column;min-width:0"><span style="font-size:13px;font-weight:500">{name}</span><span style="font-size:12px;color:{t["muted"]};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{note}</span></span></button>'
    grid = lambda items: '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px">' + ''.join(tile(*x) for x in items) + '</div>'
    local = [('home2','Ollama','No key · localhost:11434',True),('home2','LM Studio','No key · localhost:1234'),('server','Any OpenAI-compatible server','Your own address')]
    cloud = [('cpu','Anthropic','Claude models'),('cpu','OpenAI','GPT models'),('cpu','Google AI Studio','Gemini models'),('cpu','OpenRouter','Hundreds of models, one key'),
             ('cpu','Groq','Fast open models'),('cpu','Mistral','Mistral and Codestral'),('cpu','DeepSeek','DeepSeek models'),('cpu','xAI','Grok models'),
             ('cpu','Together','Open models'),('cpu','Fireworks','Open models')]
    dialog = f'''<div role="dialog" aria-modal="true" aria-labelledby="ap2" style="width:820px;max-width:calc(100% - 32px);background:{t['pop']};border:1px solid {t['line']};border-radius:12px;box-shadow:0 16px 48px rgba(0,0,0,{0.44 if t is DARK else 0.16}), 0 2px 6px rgba(0,0,0,0.2);display:flex;flex-direction:column">
  <div style="display:flex;align-items:center;padding:14px 16px 12px 20px;border-bottom:1px solid {t['line']}"><h2 id="ap2" style="margin:0;flex:1;font-size:15px;font-weight:600">Add a provider</h2>{iconbtn(t,'x','Close')}</div>
  <div style="padding:16px 20px;display:flex;flex-direction:column;gap:16px">
    <span style="height:32px;box-sizing:border-box;padding:0 10px;border-radius:6px;border:1px solid {t['lines']};display:flex;align-items:center;gap:8px;color:{t['muted']};font-size:13px">{ic(I['search'],14)}Search all providers</span>
    <div style="display:flex;flex-direction:column;gap:8px">{micro(t,'On your computers')}{grid(local)}</div>
    <div style="display:flex;flex-direction:column;gap:8px">{micro(t,'Popular')}{grid(cloud)}</div>
    <p style="margin:0;font-size:12px;color:{t['muted']}">Search finds the rest, and anything that speaks the OpenAI format works through “Any OpenAI-compatible server”.</p>
  </div>
  <div style="display:flex;justify-content:flex-end;gap:8px;padding:12px 16px;border-top:1px solid {t['line']}">{btn(t,'Cancel')}{btn(t,'Next',True)}</div>
</div>'''
    return f'''<div style="min-height:900px;position:relative;display:flex;align-items:center;justify-content:center;background:{t['surface']};color:{t['text']};font-family:{FONT};-webkit-font-smoothing:antialiased">
  <div aria-hidden="true" style="position:absolute;inset:0;background:rgba(0,0,0,{0.5 if t is DARK else 0.24})"></div>
  <div style="position:relative;width:100%;display:flex;justify-content:center;padding:40px 0">{dialog}</div>
</div>'''

def tab_strip(t, visible, active, overflow, open_menu=False, highlight=None):
    def tab(n, cur):
        ico = 'chat' if n == 'Chat' else 'robot'
        return f'<button type="button" role="tab" aria-selected="{"true" if cur else "false"}" style="flex:0 0 auto;height:32px;padding:0 12px;border-radius:6px;border:0;background:{t["sel"] if cur else "transparent"};color:{t["text"] if cur else t["sec"]};font:inherit;font-size:13px;font-weight:{500 if cur else 400};display:flex;align-items:center;gap:8px">{ic(I[ico],16)}{n}</button>'
    items = ''.join(f'<div role="menuitem" style="display:flex;align-items:center;gap:10px;height:32px;padding:0 10px;border-radius:6px;background:{t["hover"] if n == highlight else "transparent"};font-size:13px">{ic(I["chat" if n == "Chat" else "robot"],16)}{n}</div>' for n in overflow)
    menu = f'<div role="menu" style="position:absolute;top:38px;left:0;z-index:2;width:220px;background:{t["pop"]};border:1px solid {t["line"]};border-radius:8px;box-shadow:{t["shadow"]};padding:4px">{items}</div>' if open_menu else ''
    return f'''<div style="display:flex;align-items:center;gap:8px;flex-wrap:nowrap;min-width:0">
  <div role="tablist" aria-label="Agents" style="display:flex;gap:4px;flex-wrap:nowrap;overflow:hidden;min-width:0">{''.join(tab(n, n == active) for n in visible)}</div>
  <span style="position:relative;flex:0 0 auto"><button type="button" aria-haspopup="menu" aria-expanded="{"true" if open_menu else "false"}" aria-label="{len(overflow)} more agents" style="height:32px;padding:0 10px;border-radius:6px;border:1px solid {t['line']};background:transparent;color:{t['sec']};font:inherit;font-size:13px;display:flex;align-items:center;gap:4px">+{len(overflow)}{ic(I['chevd'],14)}</button>{menu}</span>
  <span style="flex:1 1 auto"></span>
  <button type="button" style="flex:0 0 auto;height:32px;padding:0 12px;border-radius:6px;border:1px solid {t['lines']};background:transparent;color:{t['text']};font:inherit;font-size:13px;font-weight:500;display:flex;align-items:center;gap:6px">{ic(I['plus'],16)}Add an agent</button>
</div>'''

def overflow_pattern(t):
    steps = [
      ('1 · At rest', 'As many tabs as fit, in your order. The rest sit behind +N, which shows the unread dot when a hidden one has something new.', tab_strip(t, ['Claude Code','Codex','Cursor','OpenCode','Chat'], 'Claude Code', ['OpenHands','Nanocoder'])),
      ('2 · Open the +N menu', 'Hidden tabs list in your order. Pick one.', tab_strip(t, ['Claude Code','Codex','Cursor','OpenCode','Chat'], 'Claude Code', ['OpenHands','Nanocoder'], True, 'OpenHands')),
      ('3 · After picking', 'The picked tab takes the last visible slot and is active. The tab it pushed out (Chat) moves into the menu, at its own place in your order.', tab_strip(t, ['Claude Code','Codex','Cursor','OpenCode','OpenHands'], 'OpenHands', ['Chat','Nanocoder'])),
      ('4 · Picking a visible tab again', 'The borrowed slot stays until you pick another hidden tab or leave the page. Then the row goes back to your order.', tab_strip(t, ['Claude Code','Codex','Cursor','OpenCode','OpenHands'], 'Codex', ['Chat','Nanocoder']))]
    rows = ''.join(f'<div style="display:flex;gap:24px;align-items:flex-start;padding:20px 0;border-top:1px solid {t["line"]};flex-wrap:wrap"><div style="flex:0 0 260px;display:flex;flex-direction:column;gap:4px"><span style="font-size:14px;font-weight:600">{a}</span><span style="font-size:13px;line-height:20px;color:{t["sec"]}">{b}</span></div><div style="flex:1 1 520px;min-width:0;padding-bottom:{90 if "Open" in a else 0}px">{c}</div></div>' for a,b,c in steps)
    return f'''<div style="min-height:900px;background:{t['surface']};color:{t['text']};font-family:{FONT};-webkit-font-smoothing:antialiased">
<div style="max-width:1200px;margin:0 auto;padding:40px 32px;box-sizing:border-box;display:flex;flex-direction:column;gap:8px">
  {micro(t,'Pattern for Unicron')}
  <h1 style="margin:0;font-size:20px;line-height:28px;font-weight:600">Tabs and chips that overflow into +N</h1>
  <p style="margin:0 0 12px;font-size:14px;color:{t['sec']}">One row, never wrapped. The same pattern as Vale’s Mail chips, for agent tabs here and the Board’s project chips. A shared Unicron component.</p>
  {rows}
</div>
</div>'''

files = {
  'TabOverflow.dc.html': ('Tabs that overflow into +N', DARK, overflow_pattern(DARK), 1440, 900, DARK['surface']),
  'SettingsAgents.dc.html': ('Settings: agents', DARK, agents2(DARK), 1440, 1300, DARK['under']),
  'AddProviderPick.dc.html': ('Add a provider: pick one', DARK, add_provider2(DARK), 1440, 900, DARK['surface']),
}
for n, (title, t, body, w, h, bg) in files.items():
    open(os.path.join(P, n), 'w').write(symbolize(glassify(page(title, t, body, w, h, bg))))
print('ok6', list(files))

# App shell fits its frame (shared rule): fixed to the window, the nav list and the main column scroll on their own.
SHELL_CSS = ".app-shell{height:100vh;overflow:hidden}.app-shell>main,.app-shell>aside{max-height:100vh;overflow:auto}.app-shell>nav{max-height:100vh;overflow:hidden;min-height:0!important}.side-scroll{flex:1 1 auto;min-height:0;overflow:auto}@media (max-width:760px){.app-shell{height:auto;overflow:visible}.app-shell>main,.app-shell>aside,.app-shell>nav{max-height:none;overflow:visible}}"
import re as _re
fixed = []
for f in os.listdir(P):
    if not f.endswith('.dc.html'): continue
    path = os.path.join(P, f); html = open(path).read(); new = html
    new = _re.sub(r'<div style="min-height:(\d+)px;display:flex;flex-wrap:wrap;align-items:stretch', r'<div class="app-shell" style="min-height:\1px;display:flex;flex-wrap:wrap;align-items:stretch', new)
    if 'class="app-shell"' in new and SHELL_CSS not in new:
        new = new.replace('<style>\n', '<style>\n' + SHELL_CSS + '\n', 1)
    if new != html: open(path, 'w').write(new); fixed.append(f)
print('shell', len(fixed))

# Scrollbars follow the board's theme (shared rule): color-scheme per board, thin bars in the line color.
def _sb_css(light):
    thumb = 'rgba(15,16,18,.14)' if light else 'rgba(237,237,239,.14)'
    hover = 'rgba(15,16,18,.32)' if light else 'rgba(237,237,239,.32)'
    return ('/*sb*/:root{color-scheme:%s}*{scrollbar-width:thin;scrollbar-color:%s transparent}'
            '::-webkit-scrollbar{width:8px;height:8px}::-webkit-scrollbar-track{background:transparent}'
            '::-webkit-scrollbar-thumb{background:%s;border-radius:999px;border:2px solid transparent;background-clip:content-box}'
            '::-webkit-scrollbar-thumb:hover{background:%s;background-clip:content-box}::-webkit-scrollbar-corner{background:transparent}'
            % ('light' if light else 'dark', thumb, thumb, hover))
themed = []
for f in os.listdir(P):
    if not f.endswith('.dc.html'): continue
    path = os.path.join(P, f); html = open(path).read()
    if '/*sb*/' in html: continue
    m = _re.search(r'body\{margin:0;background:#([0-9A-Fa-f]{6})', html)
    light = bool(m) and m.group(1).upper() in ('F6F6F7', 'FFFFFF')
    new = html.replace('<style>\n', '<style>\n' + _sb_css(light) + '\n', 1)
    if new != html: open(path, 'w').write(new); themed.append((f, 'light' if light else 'dark'))
print('scrollbars', len(themed), sorted(themed))

# Counts and notification dots are blue, never yellow (Sean, 2026-11-23). Status marks keep their colours.
BLUE = {'F0B429': '2870BD', '9A6700': '0D74CE'}  # Radix Blue 8 (dark) / Blue 11 (light), white text on both
def _blue(m): return m.group(1) + BLUE[m.group(2).upper()] + _re.sub(r';color:#[0-9A-Fa-f]+', ';color:#FFFFFF', m.group(3))
badged = []
for f in os.listdir(P):
    if not f.endswith('.dc.html'): continue
    path = os.path.join(P, f); html = open(path).read(); new = html
    # count badges: a filled pill holding a number
    new = _re.sub(r'(border-radius:999px;background:#)(F0B429|9A6700)(;color:#(?:1A1B1E|FFFFFF|FFF);font-size:(?:9|10|11)px;font-weight:(?:600|700))', _blue, new)
    # notification dots pinned to an icon's corner
    new = _re.sub(r'(position:absolute;top:\d+px;right:\d+px;width:\d+px;height:\d+px;border-radius:999px;background:#)(F0B429|9A6700)(\b)', _blue, new)
    if new != html: open(path, 'w').write(new); badged.append(f)
print('badges', len(badged))

# Floating bars (Sean, 2026-11-23): items are full pills, concentric with the bar, with matching hover and pressed fills.
TABS_CSS = '/*tabs*/nav[aria-label="Tabs"]>button{border-radius:999px;cursor:pointer}nav[aria-label="Tabs"]>button:not([aria-current]):hover{background:%s!important}nav[aria-label="Tabs"]>button:active{background:%s!important}'
tabbed = []
for f in os.listdir(P):
    if not f.endswith('.dc.html'): continue
    path = os.path.join(P, f); html = open(path).read()
    if 'aria-label="Tabs"' not in html or '/*tabs*/' in html: continue
    m = _re.search(r'body\{margin:0;background:#([0-9A-Fa-f]{6})', html)
    tt = LIGHT if (m and m.group(1).upper() in ('F6F6F7', 'FFFFFF')) else DARK
    new = html.replace('<style>\n', '<style>\n' + TABS_CSS % (tt['hover'], tt['sel']) + '\n', 1)
    open(path, 'w').write(new); tabbed.append(f)
print('tabs', sorted(tabbed))

# Settings breadcrumb (Sean, 2026-11-23): header-size, 15 px. "Settings" as a plain location marker (not a link) in secondary 500, muted chevron_right, current page in text 600.
crumbed = []
for f in os.listdir(P):
    if not f.endswith('.dc.html'): continue
    path = os.path.join(P, f); html = open(path).read()
    if 'aria-label="Settings"' not in html: continue
    m = _re.search(r'body\{margin:0;background:#([0-9A-Fa-f]{6})', html)
    tt = LIGHT if (m and m.group(1).upper() in ('F6F6F7', 'FFFFFF')) else DARK
    def _crumb(mm):
        return (f'<nav aria-label="Location" style="flex:1 1 auto;min-width:0;display:flex;align-items:center;gap:12px;font-size:15px;line-height:20px;white-space:nowrap;overflow:hidden">'
                f'<span style="color:{tt["sec"]};font-weight:500">Settings</span>'
                f'<span aria-hidden="true" style="flex:0 0 auto;width:1px;height:16px;background:{tt["lines"]}"></span>'
                f'<span aria-current="page" style="color:{tt["text"]};font-weight:600;overflow:hidden;text-overflow:ellipsis">{mm.group(1)}</span></nav>')
    new = _re.sub(r'<nav aria-label="Breadcrumb"[^>]*><a [^>]*>Settings</a><span aria-hidden="true">/</span><span [^>]*>([^<]+)</span></nav>', _crumb, html)
    if new != html: open(path, 'w').write(new); crumbed.append(f)
print('crumbs', sorted(crumbed))

# Nouns get clear metaphors (shared icon rule): a saved setup ("Runs with ...", "Setup") is tune, not bolt; smart_toy stays for Agents. Bolt stays for the Auto mode.
botted = []
for f in os.listdir(P):
    if not f.endswith('.dc.html'): continue
    path = os.path.join(P, f); html = open(path).read()
    new = _re.sub(r'>bolt</span>((?:\s*<[^>]+>)*\s*(?:Runs with|Setup<))', r'>tune</span>\1', html)
    if new != html: open(path, 'w').write(new); botted.append(f)
print('runswith', sorted(botted))

# Control heights (shared DS rule): buttons are 28 small, 32 medium, 44 large; fields 32. Snap stray button sizes.
SNAP = {24: 28, 26: 28, 36: 44, 40: 44}
def _snap_btn(m):
    tag = m.group(0)
    def fix(mm):
        prop, v = mm.group(1), int(mm.group(2))
        return f'{prop}:{SNAP.get(v, v)}px'
    return _re.sub(r'(?<![-\w])(height|width)\s*:\s*(\d+)px', lambda mm: fix(mm) if (mm.group(1) == 'height' or 'height:' + mm.group(2) + 'px' in tag) else mm.group(0), tag)
snapped = []
for f in os.listdir(P):
    if not f.endswith('.dc.html'): continue
    path = os.path.join(P, f); html = open(path).read()
    new = _re.sub(r'<button\b[^>]*>', lambda m: _snap_btn(m) if 'role="tab"' not in m.group(0) else m.group(0), html)
    if new != html: open(path, 'w').write(new); snapped.append(f)
print('snapped', sorted(snapped))
