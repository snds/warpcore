import os, json, sys
ROOT = sys.argv[1]
P = os.path.join(ROOT, 'project')

DARK = dict(under='#0F1012', surface='#16171A', raised='#1C1D20', pop='#232428',
            text='#ECEDEF', sec='#B3B5BA', muted='#8A8C92',
            line='rgba(236,237,239,0.08)', lines='rgba(236,237,239,0.14)',
            hover='rgba(236,237,239,0.05)', sel='rgba(236,237,239,0.08)',
            fill='#5B54E8', atext='#A3A8FF', asoft='rgba(91,84,232,0.18)',
            needs='#F0B429', work='#6CA8F5', done='#4CC38A', fail='#F2777A',
            shadow='0 8px 24px rgba(0,0,0,0.36), 0 2px 6px rgba(0,0,0,0.2)')
LIGHT = dict(under='#F6F6F7', surface='#FFFFFF', raised='#FFFFFF', pop='#FFFFFF',
             text='#1A1B1E', sec='#4F5157', muted='#6A6C72',
             line='rgba(26,27,30,0.08)', lines='rgba(26,27,30,0.14)',
             hover='rgba(26,27,30,0.05)', sel='rgba(26,27,30,0.08)',
             fill='#4F46E5', atext='#4B44D6', asoft='rgba(79,70,229,0.10)',
             needs='#9A6700', work='#1F64C8', done='#1C7C4D', fail='#C42B2F',
             shadow='0 8px 24px rgba(0,0,0,0.12), 0 2px 6px rgba(0,0,0,0.08)')

FONT = "Geist, ui-sans-serif, system-ui, sans-serif"
MONO = "'Geist Mono', ui-monospace, monospace"

def ic(path, size=16, extra=''):
    return f'<svg width="{size}" height="{size}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"{extra}>{path}</svg>'

I = dict(
    home='<path d="M3.5 9 10 3.5 16.5 9v7.5h-4.5v-4h-4v4H3.5z"/>',
    search='<circle cx="9" cy="9" r="5"/><path d="m13 13 3.5 3.5"/>',
    board='<rect x="3" y="3.5" width="5.5" height="13" rx="1.5"/><rect x="11.5" y="3.5" width="5.5" height="8" rx="1.5"/>',
    folder='<path d="M2.5 6a1.5 1.5 0 0 1 1.5-1.5h3.5l1.5 2h7a1.5 1.5 0 0 1 1.5 1.5v6.5a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 14.5z"/>',
    chat='<path d="M3.5 5a1.5 1.5 0 0 1 1.5-1.5h10A1.5 1.5 0 0 1 16.5 5v7a1.5 1.5 0 0 1-1.5 1.5H8l-3.5 3v-3H5A1.5 1.5 0 0 1 3.5 12z"/>',
    task='<rect x="3.5" y="3.5" width="13" height="13" rx="3"/><path d="m7 10 2 2 4-4"/>',
    chev='<path d="m7.5 5 5 5-5 5"/>', chevd='<path d="m5 7.5 5 5 5-5"/>',
    panel='<rect x="2.5" y="3.5" width="15" height="13" rx="2.5"/><path d="M12.5 3.5v13"/>',
    plus='<path d="M10 4v12M4 10h12"/>', at='<circle cx="10" cy="10" r="3"/><path d="M13 10v1.5a2 2 0 0 0 4 0V10a7 7 0 1 0-3 5.7"/>',
    up='<path d="M10 16V4M5 9l5-5 5 5"/>', gear='<circle cx="10" cy="10" r="2.5"/><path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4"/>',
    server='<rect x="3" y="3.5" width="14" height="5" rx="1.5"/><rect x="3" y="11.5" width="14" height="5" rx="1.5"/><path d="M6 6h.01M6 14h.01"/>',
    file='<path d="M5.5 2.5h6l3 3v12h-9z"/><path d="M11.5 2.5v3h3"/>',
    pr='<circle cx="6" cy="5" r="1.8"/><circle cx="6" cy="15" r="1.8"/><circle cx="14" cy="15" r="1.8"/><path d="M6 7v6M14 13V8.5a2 2 0 0 0-2-2H9.5"/>',
    link='<path d="M8.5 11.5a3.5 3.5 0 0 0 5 0l2-2a3.5 3.5 0 0 0-5-5l-.8.8M11.5 8.5a3.5 3.5 0 0 0-5 0l-2 2a3.5 3.5 0 0 0 5 5l.8-.8"/>',
    x='<path d="m5.5 5.5 9 9M14.5 5.5l-9 9"/>', more='<path d="M5 10h.01M10 10h.01M15 10h.01"/>',
    new='<path d="M12.5 3.5h-8a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-8"/><path d="m9 11 7-7"/>',
)

def mark(t, kind, size=8):
    c = {'needs': t['needs'], 'work': t['work'], 'done': t['done'], 'fail': t['fail'], 'idle': t['muted']}[kind]
    if kind == 'needs':
        return f'<span aria-hidden="true" style="width:{size}px;height:{size}px;border-radius:999px;background:{c};flex:0 0 auto"></span>'
    if kind == 'work':
        return f'<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style="flex:0 0 auto"><circle cx="6" cy="6" r="4.5" fill="none" stroke="{c}" stroke-opacity="0.3" stroke-width="1.6"/><path d="M6 1.5a4.5 4.5 0 0 1 4.5 4.5" fill="none" stroke="{c}" stroke-width="1.6" stroke-linecap="round"/></svg>'
    if kind == 'done':
        return f'<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style="flex:0 0 auto"><circle cx="6" cy="6" r="5.5" fill="{c}"/><path d="m3.6 6.1 1.6 1.6 3.2-3.3" fill="none" stroke="#fff" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
    if kind == 'fail':
        return f'<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style="flex:0 0 auto"><circle cx="6" cy="6" r="5.5" fill="{c}"/><path d="m4.2 4.2 3.6 3.6M7.8 4.2 4.2 7.8" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/></svg>'
    return f'<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style="flex:0 0 auto"><circle cx="6" cy="6" r="4.5" fill="none" stroke="{c}" stroke-width="1.4"/></svg>'

def micro(t, text, extra=''):
    return f'<h3 style="margin:0;font-size:11px;line-height:16px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:{t["muted"]};display:flex;align-items:center;gap:6px{extra}">{text}</h3>'

def page(title, t, body, w, h, bg):
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&amp;family=Geist+Mono:wght@400;500&amp;display=swap" rel="stylesheet">
<style>
body{{margin:0;background:{bg}}}
a{{color:{t['atext']}}}a:hover{{color:{t['text']}}}
</style>
</helmet>
{body}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":{w},"height":{h}}}}}'>
class Component extends DCLogic {{
renderVals() {{ return {{}}; }}
}}
</script>
</body>
</html>
'''

# ---------- shared pieces ----------
def side_row(t, icon, label, current=False, trail='', indent=0, href='#'):
    bg = t['sel'] if current else 'transparent'
    col = t['text'] if current else t['sec']
    wt = '500' if current else '400'
    cur = ' aria-current="page"' if current else ''
    ico = ic(I[icon]) if icon else ''
    # Shared rule: a fixed 18 px trailing slot; a count or a dot sits centred in it, so they form one column. Shortcut hints stay as text.
    if '⌘' not in trail:
        trail = f'<span style="flex:0 0 18px;width:18px;display:flex;align-items:center;justify-content:center">{trail}</span>'
    return f'<a href="{href}"{cur} style="display:flex;align-items:center;gap:10px;height:32px;padding:0 10px 0 {10+indent}px;border-radius:6px;background:{bg};color:{col};text-decoration:none;font-size:13px;font-weight:{wt}">{ico}<span style="flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{label}</span>{trail}</a>'

def sidebar(t, where):
    def badge(n):
        return f'<span style="min-width:18px;height:18px;padding:0 5px;box-sizing:border-box;border-radius:999px;background:{t["needs"]};color:{"#1A1B1E" if t is DARK else "#FFFFFF"};font-size:11px;font-weight:600;display:flex;align-items:center;justify-content:center" aria-label="{n} need you">{n}</span>'
    def sub(label, kind=None, current=False, icon='chat'):
        trail = mark(t, kind) if kind else ''
        return side_row(t, None, label, current, trail, indent=26)
    wc_open = where in ('project', 'project-light')
    rows = [
        side_row(t, 'home', 'Home', where == 'home', href='Home.dc.html'),
        side_row(t, 'search', 'Search', trail=f'<span style="font-size:12px;color:{t["muted"]}">⌘K</span>'),
        side_row(t, 'board', 'Board', trail=badge(2)),
    ]
    projects = [
        micro(t, 'Projects', ';padding:16px 10px 6px'),
        side_row(t, 'folder', 'Warpcore', current=False, trail=ic(I['chevd'], 14) if wc_open else mark(t, 'needs'), href='Project.dc.html'),
    ]
    if wc_open:
        projects += [
            sub('Project chat', current=True),
            sub('Project page by attention', 'needs'),
            sub('Back up before each deploy', 'work'),
            sub('Name task rows by project', 'work'),
        ]
    projects += [
        side_row(t, 'folder', 'Synapse', trail=mark(t, 'work')),
        side_row(t, 'folder', 'Unicron'),
        side_row(t, 'folder', 'Legion'),
    ]
    convs = [
        micro(t, 'Conversations', ';padding:16px 10px 6px'),
        side_row(t, None, 'Tile grout colors', indent=0),
        side_row(t, None, 'GPU for local models'),
        side_row(t, None, 'Weekend plan'),
    ]
    return f'''<nav aria-label="Main" style="flex:0 0 264px;box-sizing:border-box;background:{t['under']};padding:12px 10px;display:flex;flex-direction:column;gap:2px;min-height:100%">
  <div style="display:flex;align-items:center;justify-content:space-between;height:36px;padding:0 6px 0 10px;margin-bottom:6px">
    <span style="display:flex;align-items:center;gap:8px;font-size:14px;font-weight:600;color:{t['text']}"><span aria-hidden="true" style="width:20px;height:20px;border-radius:6px;background:{t['fill']};color:#fff;font-size:11px;font-weight:600;display:flex;align-items:center;justify-content:center">W</span>Warpcore</span>
    <button type="button" aria-label="New chat" style="width:28px;height:28px;border-radius:6px;border:0;background:transparent;color:{t['sec']};display:flex;align-items:center;justify-content:center">{ic(I['new'])}</button>
  </div>
  {''.join(rows)}
  {''.join(projects)}
  {''.join(convs)}
  <div style="flex:1 1 auto"></div>
  <div style="display:flex;align-items:center;gap:10px;margin:0 -10px -12px;padding:10px 12px 12px 20px;border-top:1px solid {t['line']}">
    <span aria-hidden="true" style="width:24px;height:24px;border-radius:999px;background:{t['sel']};color:{t['text']};font-size:11px;font-weight:600;display:flex;align-items:center;justify-content:center">S</span>
    <span style="flex:1 1 auto;font-size:13px;color:{t['sec']}">Sean</span>
    <span style="font-size:12px;color:{t['muted']}">$1.20 of $10 today</span>
    <button type="button" aria-label="Settings" style="width:28px;height:28px;border-radius:6px;border:0;background:transparent;color:{t['sec']};display:flex;align-items:center;justify-content:center">{ic(I['gear'])}</button>
  </div>
</nav>'''

def iconbtn(t, icon, label, extra='', dot=False, pressed=None):
    d = f'<span aria-hidden="true" style="position:absolute;top:5px;right:5px;width:7px;height:7px;border-radius:999px;background:{t["needs"]};box-shadow:0 0 0 2px {t["surface"]}"></span>' if dot else ''
    pr = f' aria-pressed="{pressed}"' if pressed is not None else ''
    return f'<button type="button" aria-label="{label}"{pr} style="position:relative;width:32px;height:32px;border-radius:6px;border:0;background:{extra or "transparent"};color:{t["sec"]};display:flex;align-items:center;justify-content:center">{ic(I[icon])}{d}</button>'

def topbar(t, panel_open):
    return f'''<header style="height:48px;display:flex;align-items:center;gap:8px;padding:0 12px 0 20px;border-bottom:1px solid {t['line']}">
  <nav aria-label="Breadcrumb" style="flex:1 1 auto;min-width:0;display:flex;align-items:center;gap:6px;font-size:13px;color:{t['muted']}">
    <a href="Home.dc.html" style="color:{t['muted']};text-decoration:none">Projects</a><span aria-hidden="true">/</span><span style="color:{t['text']};font-weight:500">Warpcore</span>
    <span style="display:flex;align-items:center;gap:6px;margin-left:10px;height:24px;padding:0 8px;border-radius:999px;border:1px solid {t['line']};font-size:12px;color:{t['sec']}">{mark(t,'done')}Home server ready</span>
  </nav>
  {iconbtn(t,'more','More for this project')}
  {iconbtn(t,'panel','Hide project panel (⌘.)' if panel_open else 'Show project panel (⌘.), 1 needs you', extra=t['sel'] if panel_open else '', dot=not panel_open, pressed='true' if panel_open else 'false')}
</header>'''

def composer(t):
    return f'''<form style="margin:0 auto;width:100%;max-width:760px;box-sizing:border-box;padding:0 24px 20px">
  <div style="border:1px solid {t['lines']};border-radius:16px;background:{t['raised']};padding:12px 12px 10px 16px;display:flex;flex-direction:column;gap:10px">
    <label for="msg-{id(t)}" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Message Warpcore</label>
    <textarea id="msg-{id(t)}" rows="2" placeholder="Ask, or say what to get done" style="resize:none;border:0;outline:0;background:transparent;color:{t['text']};font:inherit;font-size:15px;line-height:24px;padding:0"></textarea>
    <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap">
      {iconbtn(t,'plus','Attach a file')}
      {iconbtn(t,'at','Mention a note or file')}
      <span style="flex:1 1 auto"></span>
      <button type="button" style="height:28px;padding:0 10px;border-radius:999px;border:1px solid {t['line']};background:transparent;color:{t['sec']};font:inherit;font-size:12px;display:flex;align-items:center;gap:6px">{ic(I['server'],14)}Coding · home server{ic(I['chevd'],12)}</button>
      <button type="button" aria-label="Send" style="width:32px;height:32px;border-radius:999px;border:0;background:{t['fill']};color:#fff;display:flex;align-items:center;justify-content:center">{ic(I['up'])}</button>
    </div>
  </div>
</form>'''

def btn(t, label, primary=False, small=False):
    h = 28 if small else 32
    if primary:
        return f'<button type="button" style="height:{h}px;padding:0 12px;border-radius:6px;border:0;background:{t["fill"]};color:#fff;font:inherit;font-size:13px;font-weight:500">{label}</button>'
    return f'<button type="button" style="height:{h}px;padding:0 12px;border-radius:6px;border:1px solid {t["lines"]};background:transparent;color:{t["text"]};font:inherit;font-size:13px;font-weight:500">{label}</button>'

def chat(t):
    return f'''<div style="flex:1 1 auto;overflow:hidden;width:100%;max-width:760px;margin:0 auto;box-sizing:border-box;padding:28px 24px 16px;display:flex;flex-direction:column;gap:22px">
  <div style="border:1px solid {t['line']};border-radius:12px;padding:12px 14px;display:flex;align-items:center;gap:12px">
    {ic(I['link'])}
    <span style="flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px"><span style="font-size:14px;color:{t['text']}">Brought in from “Deploy notes”</span><span style="font-size:12px;color:{t['muted']}">6 messages about backing up before deploys · 11:40</span></span>
    <a href="#" style="font-size:13px;text-decoration:none">Open</a>
  </div>
  <div style="font-size:15px;line-height:24px;color:{t['text']};display:flex;flex-direction:column;gap:10px">
    <p style="margin:0">Got it. Deploys should back up first. I’ve proposed that for the deploy notes and started a task to add the backup step to the update helper.</p>
    <div style="display:flex;gap:6px;flex-wrap:wrap"><a href="#" style="height:24px;padding:0 8px;border-radius:6px;background:{t['sel']};color:{t['sec']};text-decoration:none;font-size:12px;display:flex;align-items:center;gap:6px">{ic(I['file'],12)}deploy.md · lines 3–5</a></div>
  </div>
  <a href="#" style="display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:8px;background:{t['hover']};text-decoration:none;color:{t['text']};font-size:13px">{mark(t,'work')}<span style="flex:1 1 auto">Back up before each deploy</span><span style="color:{t['muted']}">Step 2 of 4</span>{ic(I['chev'],14)}</a>
  <div style="align-self:flex-end;max-width:520px;background:{t['asoft']};border-radius:16px;padding:10px 14px;font-size:15px;line-height:24px;color:{t['text']}">Also make the project page show what’s waiting first.</div>
  <div style="font-size:15px;line-height:24px;color:{t['text']}">On it. One thing first:</div>
  <div style="border:1px solid {t['lines']};border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:12px;background:{t['raised']}">
    <div style="display:flex;align-items:center;gap:8px;font-size:14px;color:{t['text']}">{mark(t,'needs')}<span>Run the database migration on your Mac’s copy?</span></div>
    <code style="font-family:{MONO};font-size:13px;line-height:20px;color:{t['sec']};background:{t['hover']};border-radius:6px;padding:8px 10px">pnpm db:migrate --to 0023</code>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">{btn(t,'Allow once <span style="opacity:.7;margin-left:4px">1</span>',True,True)}{btn(t,'Always <span style="opacity:.6;margin-left:4px">2</span>',small=True)}{btn(t,'Deny <span style="opacity:.6;margin-left:4px">3</span>',small=True)}</div>
  </div>
</div>'''

def task_row(t, kind, title, detail, meta, unread=False):
    u = f'<span aria-label="unread" style="width:6px;height:6px;border-radius:999px;background:{t["atext"]};margin-top:7px;flex:0 0 auto"></span>' if unread else ''
    return f'''<a href="#" style="display:flex;gap:10px;padding:10px;border-radius:8px;text-decoration:none;color:{t['text']}">
  <span style="padding-top:3px">{mark(t,kind)}</span>
  <span style="flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px">
    <span style="font-size:13px;font-weight:500">{title}</span>
    <span style="font-size:13px;color:{t['sec']}">{detail}</span>
    <span style="font-size:12px;color:{t['muted']}">{meta}</span>
  </span>{u}
</a>'''

def right_panel(t):
    tabs = [('Overview', True), ('Tasks', False), ('Files', False), ('Pull requests', False), ('Linked', False)]
    tabhtml = ''.join(
        f'<button type="button" role="tab" aria-selected="{"true" if cur else "false"}" style="height:28px;padding:0 9px;border-radius:6px;border:0;background:{t["sel"] if cur else "transparent"};color:{t["text"] if cur else t["sec"]};font:inherit;font-size:13px;font-weight:{500 if cur else 400};white-space:nowrap">{l}</button>'
        for l, cur in tabs)
    return f'''<aside aria-label="Project panel" style="flex:1 1 360px;max-width:400px;min-width:0;box-sizing:border-box;background:{t['raised']};border-left:1px solid {t['line']};display:flex;flex-direction:column;position:relative">
  <span aria-hidden="true" style="position:absolute;left:-3px;top:0;bottom:0;width:6px;cursor:col-resize"></span>
  <div style="height:48px;display:flex;align-items:center;gap:2px;padding:0 8px 0 10px;border-bottom:1px solid {t['line']}">
    <div role="tablist" aria-label="Project" style="flex:1 1 auto;min-width:0;display:flex;gap:2px;overflow:hidden">{tabhtml}</div>
    {iconbtn(t,'x','Close panel (⌘.)')}
  </div>
  <div style="padding:14px 10px;display:flex;flex-direction:column;gap:6px">
    {micro(t, f'{mark(t,"needs",6)}Needs you 1', ';padding:0 10px')}
    {task_row(t,'needs','Project page by attention','Ready to check: 6 files, tests pass.','Claude Code · home server · 12 min', True)}
    {micro(t, 'Working', ';padding:10px 10px 0')}
    {task_row(t,'work','Back up before each deploy','Step 2 of 4: adding the backup call.','Claude Code · home server · now')}
    {task_row(t,'work','Name task rows by project','Step 1 of 3: reading the Board.','Codex · this Mac · 2 min')}
    <button type="button" aria-expanded="false" style="margin:2px 0 0;height:32px;padding:0 10px;border-radius:6px;border:0;background:transparent;color:{t['sec']};font:inherit;font-size:13px;display:flex;align-items:center;gap:8px;text-align:left">{ic(I['chev'],14)}Show done tasks</button>
  </div>
  <div style="margin:0 20px;border-top:1px solid {t['line']}"></div>
  <div style="padding:16px 20px;display:flex;flex-direction:column;gap:14px">
    <div style="display:flex;align-items:center;justify-content:space-between"><h2 style="margin:0;font-size:15px;line-height:20px;font-weight:600;color:{t['text']}">What the project knows</h2><a href="#" style="font-size:13px;text-decoration:none">All notes</a></div>
    <div style="display:flex;flex-direction:column;gap:4px">{micro(t,'Next step')}<span style="font-size:13px;line-height:20px;color:{t['text']}">Ship the project page, then Home.</span></div>
    <div style="display:flex;flex-direction:column;gap:4px">{micro(t,'Open question')}<span style="font-size:13px;line-height:20px;color:{t['text']}">How does your own notes system plug in? Decide by 5 Dec.</span></div>
    <div style="display:flex;flex-direction:column;gap:4px">{micro(t,'Recent decisions')}<ul style="margin:0;padding-left:16px;font-size:13px;line-height:20px;color:{t['sec']}"><li>Projects are the root.</li><li>Notes start as Synapse’s blank workspace.</li><li>Summaries ask for no thinking.</li></ul></div>
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 12px;border-radius:8px;background:{t['hover']}"><span style="flex:1 1 140px;font-size:13px;color:{t['text']}">2 proposed note updates</span>{btn(t,'Review',small=True)}{btn(t,'Accept both',True,True)}</div>
  </div>
</aside>'''

def project_page(t, panel_open):
    main = f'''<main style="flex:999 1 480px;min-width:0;background:{t['surface']};display:flex;flex-direction:column">
  {topbar(t, panel_open)}
  {chat(t)}
  {composer(t)}
</main>'''
    rp = right_panel(t) if panel_open else ''
    return f'''<div style="min-height:900px;display:flex;flex-wrap:wrap;align-items:stretch;background:{t['under']};color:{t['text']};font-family:{FONT};-webkit-font-smoothing:antialiased">
{sidebar(t, 'project' if t is DARK else 'project-light')}
{main}
{rp}
</div>'''

# ---------- Home ----------
def home(t):
    def need_card(proj, kind, title, detail, action):
        return f'''<a href="#" style="flex:1 1 280px;min-width:0;display:flex;flex-direction:column;gap:8px;padding:14px;border-radius:12px;border:1px solid {t['line']};background:{t['raised']};text-decoration:none;color:{t['text']}">
  <span style="display:flex;align-items:center;gap:8px;font-size:12px;color:{t['muted']}">{mark(t,kind)}{proj}</span>
  <span style="font-size:14px;font-weight:500">{title}</span>
  <span style="font-size:13px;color:{t['sec']}">{detail}</span>
  <span style="font-size:13px;color:{t['atext']}">{action}</span>
</a>'''
    def proj_row(name, desc, status, when):
        return f'''<a href="Project.dc.html" style="display:flex;align-items:center;gap:12px;padding:10px 12px;border-radius:8px;text-decoration:none;color:{t['text']}">
  <span style="color:{t['sec']}">{ic(I['folder'])}</span>
  <span style="flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px"><span style="font-size:14px;font-weight:500">{name}</span><span style="font-size:13px;color:{t['sec']};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{desc}</span></span>
  <span style="display:flex;align-items:center;gap:6px;font-size:12px;color:{t['sec']};white-space:nowrap">{status}</span>
  <span style="font-size:12px;color:{t['muted']};width:52px;text-align:right">{when}</span>
</a>'''
    main = f'''<main style="flex:999 1 560px;min-width:0;background:{t['surface']};display:flex;flex-direction:column">
  <div style="width:100%;max-width:820px;margin:0 auto;box-sizing:border-box;padding:56px 24px 32px;display:flex;flex-direction:column;gap:32px">
    <div style="display:flex;flex-direction:column;gap:6px">
      <h1 style="margin:0;font-size:24px;line-height:32px;font-weight:600">Good evening, Sean</h1>
      <p style="margin:0;font-size:14px;color:{t['sec']}">2 things need you. 3 tasks are running.</p>
    </div>
    <form style="margin:0">
      <div style="border:1px solid {t['lines']};border-radius:16px;background:{t['raised']};padding:12px 12px 10px 16px;display:flex;flex-direction:column;gap:10px">
        <label for="home-msg" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Start something</label>
        <textarea id="home-msg" rows="2" placeholder="Start a conversation, or pick a project with @" style="resize:none;border:0;outline:0;background:transparent;color:{t['text']};font:inherit;font-size:15px;line-height:24px;padding:0"></textarea>
        <div style="display:flex;align-items:center;gap:4px">{iconbtn(t,'plus','Attach a file')}{iconbtn(t,'at','Mention a project, note or file')}<span style="flex:1 1 auto"></span><button type="button" aria-label="Send" style="width:32px;height:32px;border-radius:999px;border:0;background:{t['fill']};color:#fff;display:flex;align-items:center;justify-content:center">{ic(I['up'])}</button></div>
      </div>
    </form>
    <section aria-labelledby="needs" style="display:flex;flex-direction:column;gap:10px">
      <h2 id="needs" style="margin:0;font-size:11px;line-height:16px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:{t['muted']};display:flex;align-items:center;gap:6px">{mark(t,'needs',6)}Needs you 2</h2>
      <div style="display:flex;gap:12px;flex-wrap:wrap">
        {need_card('Warpcore','needs','Project page by attention','Ready to check: 6 files, tests pass.','Review changes')}
        {need_card('Synapse','needs','Windows sign-in helper','Asks: keep the old token file for a week?','Answer')}
      </div>
    </section>
    <section aria-labelledby="projs" style="display:flex;flex-direction:column;gap:4px">
      <div style="display:flex;align-items:center;justify-content:space-between;padding-bottom:6px"><h2 id="projs" style="margin:0;font-size:11px;line-height:16px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:{t['muted']}">Projects</h2>{btn(t,'New project',small=True)}</div>
      {proj_row('Warpcore','One place for chat, docs and agents, on every device.', mark(t,'needs')+'1 waiting · '+mark(t,'work')+'2 running','12 min')}
      {proj_row('Synapse','The engine on the Mac: context, tools and the brain.', mark(t,'work')+'1 running','1 h')}
      {proj_row('Unicron','The design system: tokens and components.', mark(t,'idle')+'Quiet','Yesterday')}
      {proj_row('Legion','A hard sci-fi strategy game.', mark(t,'idle')+'Quiet','Tue')}
    </section>
    <section aria-labelledby="recent" style="display:flex;flex-direction:column;gap:4px">
      <h2 id="recent" style="margin:0 0 6px;font-size:11px;line-height:16px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:{t['muted']}">Recent conversations</h2>
      {''.join(f'<a href="#" style="display:flex;align-items:center;gap:12px;padding:8px 12px;border-radius:8px;text-decoration:none;color:{t["text"]};font-size:14px"><span style="color:{t["sec"]}">{ic(I["chat"])}</span><span style="flex:1 1 auto">{n}</span><span style="font-size:12px;color:{t["muted"]}">{w}</span></a>' for n,w in [('Tile grout colors','2 h'),('GPU for local models','Yesterday'),('Weekend plan','Sat')])}
    </section>
  </div>
</main>'''
    return f'''<div style="min-height:900px;display:flex;flex-wrap:wrap;align-items:stretch;background:{t['under']};color:{t['text']};font-family:{FONT};-webkit-font-smoothing:antialiased">
{sidebar(t,'home')}
{main}
</div>'''

# ---------- Phone ----------
def phone(t):
    return f'''<div style="width:390px;height:844px;position:relative;overflow:hidden;background:{t['surface']};color:{t['text']};font-family:{FONT};-webkit-font-smoothing:antialiased">
  <header style="height:52px;margin-top:44px;display:flex;align-items:center;gap:4px;padding:0 8px;border-bottom:1px solid {t['line']}">
    <button type="button" aria-label="Open menu" style="width:44px;height:44px;border-radius:8px;border:0;background:transparent;color:{t['sec']};display:flex;align-items:center;justify-content:center">{ic('<path d="M3.5 6h13M3.5 10h13M3.5 14h13"/>',18)}</button>
    <span style="flex:1 1 auto;font-size:15px;font-weight:600;text-align:center">Warpcore</span>
    <button type="button" aria-label="Project panel, open" aria-pressed="true" style="position:relative;width:44px;height:44px;border-radius:8px;border:0;background:{t['sel']};color:{t['sec']};display:flex;align-items:center;justify-content:center">{ic(I['panel'],18)}</button>
  </header>
  <div style="padding:16px;display:flex;flex-direction:column;gap:14px;font-size:15px;line-height:24px;opacity:0.5">
    <p style="margin:0">Got it. Deploys should back up first. I’ve started a task to add the backup step.</p>
    <div style="align-self:flex-end;background:{t['asoft']};border-radius:16px;padding:10px 14px">Also show what’s waiting first.</div>
  </div>
  <div aria-hidden="true" style="position:absolute;inset:0;background:rgba(0,0,0,{0.5 if t is DARK else 0.24})"></div>
  <section role="dialog" aria-label="Project panel" style="position:absolute;left:0;right:0;bottom:0;height:600px;background:{t['raised']};border-radius:16px 16px 0 0;box-shadow:{t['shadow']};display:flex;flex-direction:column">
    <div aria-hidden="true" style="width:36px;height:5px;border-radius:999px;background:{t['lines']};margin:8px auto 4px"></div>
    <div role="tablist" aria-label="Project" style="display:flex;gap:4px;padding:6px 12px 10px;overflow:hidden;border-bottom:1px solid {t['line']}">
      {''.join(f'<button type="button" role="tab" aria-selected="{"true" if c else "false"}" style="height:36px;padding:0 12px;border-radius:999px;border:0;background:{t["sel"] if c else "transparent"};color:{t["text"] if c else t["sec"]};font:inherit;font-size:14px;font-weight:{500 if c else 400};white-space:nowrap">{l}</button>' for l,c in [('Overview',True),('Tasks',False),('Files',False),('Pull requests',False)])}
    </div>
    <div style="padding:14px 8px;display:flex;flex-direction:column;gap:4px;overflow:hidden">
      {micro(t, f'{mark(t,"needs",6)}Needs you 1', ';padding:0 10px')}
      {task_row(t,'needs','Project page by attention','Ready to check: 6 files, tests pass.','Claude Code · home server · 12 min', True)}
      {micro(t,'Working',';padding:10px 10px 0')}
      {task_row(t,'work','Back up before each deploy','Step 2 of 4: adding the backup call.','Claude Code · home server · now')}
      {task_row(t,'work','Name task rows by project','Step 1 of 3: reading the Board.','Codex · this Mac · 2 min')}
      <div style="margin:10px 10px 0;padding-top:12px;border-top:1px solid {t['line']};display:flex;flex-direction:column;gap:4px">{micro(t,'Next step')}<span style="font-size:14px">Ship the project page, then Home.</span></div>
    </div>
  </section>
</div>'''

# ---------- Review summary ----------
def summary(t):
    def card(title, items):
        lis = ''.join(f'<li style="margin:0 0 8px">{i}</li>' for i in items)
        return f'<section style="flex:1 1 320px;min-width:0;border:1px solid {t["line"]};border-radius:12px;background:{t["raised"]};padding:20px"><h2 style="margin:0 0 12px;font-size:15px;line-height:20px;font-weight:600">{title}</h2><ul style="margin:0;padding-left:18px;font-size:14px;line-height:22px;color:{t["sec"]}">{lis}</ul></section>'
    apps = [('Claude Desktop','#0b0b0b','#151515','#1a1a19','10%','6–8 · 12 · 14'),('Codex','#000000','#181818','#212121','8%','6–8 · 12 · 16'),('Cursor','#141414','#191919','#141414','8%','4–8'),('Obsidian','#262626','#1e1e1e','#262626','#333','4 · 8 · 12'),('Warpcore today','#18191D','#18191D','#212125','#313238','2 everywhere'),('Warpcore proposed','#0F1012','#16171A','#1C1D20','8%','6 · 8 · 12 · 16')]
    def sw(c): return f'<span title="{c}" style="display:inline-block;width:28px;height:20px;border-radius:4px;background:{c};box-shadow:inset 0 0 0 1px {t["line"]}"></span>'
    rows = ''.join(f'<tr style="border-top:1px solid {t["line"]}"><th scope="row" style="text-align:left;font-weight:{600 if "proposed" in a else 400};padding:10px 12px 10px 0;white-space:nowrap">{a}</th><td style="padding:10px 12px">{sw(u)}</td><td style="padding:10px 12px">{sw(s)}</td><td style="padding:10px 12px">{sw(r)}</td><td style="padding:10px 12px;color:{t["sec"]}">{b}</td><td style="padding:10px 12px;color:{t["sec"]}">{rad}</td></tr>' for a,u,s,r,b,rad in apps)
    return f'''<div style="min-height:1100px;background:{t['surface']};color:{t['text']};font-family:{FONT};-webkit-font-smoothing:antialiased">
<div style="max-width:1200px;margin:0 auto;padding:56px 32px;box-sizing:border-box;display:flex;flex-direction:column;gap:32px">
  <div style="display:flex;flex-direction:column;gap:8px;max-width:760px">
    {micro(t,'Review summary · 22 Nov')}
    <h1 style="margin:0;font-size:28px;line-height:36px;font-weight:600">A calmer Warpcore, organised by project</h1>
    <p style="margin:0;font-size:15px;line-height:24px;color:{t['sec']}">I measured Claude Desktop, Codex, Cursor and Obsidian from the theme files they ship, and read Bionic’s docs. They agree: neutral layered surfaces, hairlines drawn from the text color, one sans, soft corners, and color only where it means something. Warpcore reads as a terminal today. These screens show the fix.</p>
  </div>
  <div style="display:flex;gap:16px;flex-wrap:wrap">
    {card('Layout',['One left sidebar: Home, Search, Board, Projects that expand to their chats and tasks, Conversations.','No top tabs and no icon rail.','The chat in the centre.','One right panel for the project: Overview, Tasks, Files, Pull requests, Linked. Toggle with the header button or ⌘.; resizable; remembered per project.'])}
    {card('Look',['Four close neutral layers, darkest at the window edge.','Borders and hovers are the text color at 5–14%.','Geist for everything you read; mono only for code.','Radii grow with size: 6 px buttons, 12 px cards, 16 px composer.','Shadows only on menus, dialogs and sheets.'])}
    {card('Your rulings, applied',['Small all-caps labels stay, in the sans.','No “//”. One “ / ” only in breadcrumbs.','Numbers only when they help: waiting counts, step 2 of 4, spend.','Five quiet states: needs you, working, done, failed, idle.','Approvals inline, answered with 1, 2, 3.'])}
  </div>
  <section aria-labelledby="measured" style="border:1px solid {t['line']};border-radius:12px;background:{t['raised']};padding:20px;overflow-x:auto">
    <h2 id="measured" style="margin:0 0 4px;font-size:15px;line-height:20px;font-weight:600">Measured in dark mode</h2>
    <p style="margin:0 0 12px;font-size:13px;color:{t['muted']}">From each app’s own theme files on this Mac. Linear and Ollama load their look at runtime, so they aren’t here.</p>
    <table style="border-collapse:collapse;font-size:13px;width:100%;min-width:640px">
      <thead><tr style="color:{t['muted']};font-size:11px;letter-spacing:0.04em;text-transform:uppercase"><th scope="col" style="text-align:left;padding:0 12px 8px 0;font-weight:600">App</th><th scope="col" style="text-align:left;padding:0 12px 8px;font-weight:600">Sidebar</th><th scope="col" style="text-align:left;padding:0 12px 8px;font-weight:600">Chat</th><th scope="col" style="text-align:left;padding:0 12px 8px;font-weight:600">Panel</th><th scope="col" style="text-align:left;padding:0 12px 8px;font-weight:600">Border</th><th scope="col" style="text-align:left;padding:0 12px 8px;font-weight:600">Radii (px)</th></tr></thead>
      <tbody>{rows}</tbody>
    </table>
  </section>
  <section style="display:flex;gap:16px;flex-wrap:wrap">
    <a href="Foundations.dc.html" style="flex:1 1 220px;padding:16px;border-radius:12px;border:1px solid {t['line']};text-decoration:none;color:{t['text']};display:flex;align-items:center;gap:10px;font-size:14px">Foundations<span style="flex:1"></span>{ic(I['chev'],14)}</a>
    <a href="Project.dc.html" style="flex:1 1 220px;padding:16px;border-radius:12px;border:1px solid {t['line']};text-decoration:none;color:{t['text']};display:flex;align-items:center;gap:10px;font-size:14px">Project page, dark<span style="flex:1"></span>{ic(I['chev'],14)}</a>
    <a href="ProjectLight.dc.html" style="flex:1 1 220px;padding:16px;border-radius:12px;border:1px solid {t['line']};text-decoration:none;color:{t['text']};display:flex;align-items:center;gap:10px;font-size:14px">Project page, light<span style="flex:1"></span>{ic(I['chev'],14)}</a>
    <a href="Home.dc.html" style="flex:1 1 220px;padding:16px;border-radius:12px;border:1px solid {t['line']};text-decoration:none;color:{t['text']};display:flex;align-items:center;gap:10px;font-size:14px">Home<span style="flex:1"></span>{ic(I['chev'],14)}</a>
  </section>
  <p style="margin:0;font-size:13px;color:{t['muted']}">Full write-up: docs/research/2026-11-22-visual-review/ in the repo (README and design-system-proposal). Nothing in code changes until you OK it.</p>
</div>
</div>'''

# ---------- Foundations ----------
def foundations():
    def col(t, name):
        def sw(label, c, note):
            return f'<div style="display:flex;align-items:center;gap:10px"><span style="width:36px;height:28px;border-radius:6px;background:{c};box-shadow:inset 0 0 0 1px {t["lines"]};flex:0 0 auto"></span><span style="display:flex;flex-direction:column"><span style="font-size:13px;color:{t["text"]}">{label}</span><span style="font-size:12px;color:{t["muted"]};font-family:{MONO}">{note}</span></span></div>'
        surf = ''.join(sw(l, t[k], n) for l,k,n in [('Under','under',t['under']),('Surface','surface',t['surface']),('Raised','raised',t['raised']),('Popover','pop',t['pop'])])
        txt = ''.join(f'<span style="font-size:14px;color:{t[k]}">{l}</span>' for l,k in [('Text','text'),('Secondary text','sec'),('Muted text, for labels and meta','muted'),('Accent text, for links','atext')])
        states = ''.join(f'<span style="display:flex;align-items:center;gap:8px;font-size:13px;color:{t["text"]}">{mark(t,k)}{l}</span>' for k,l in [('needs','Needs you'),('work','Working'),('done','Done'),('fail','Failed'),('idle','Idle')])
        return f'''<section aria-label="{name}" style="flex:1 1 520px;min-width:0;background:{t['surface']};color:{t['text']};border-radius:12px;border:1px solid {t['line']};padding:24px;display:flex;flex-direction:column;gap:22px">
  <h2 style="margin:0;font-size:15px;font-weight:600">{name}</h2>
  <div style="display:flex;flex-direction:column;gap:10px">{micro(t,'Surfaces')}<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px">{surf}</div></div>
  <div style="display:flex;flex-direction:column;gap:8px">{micro(t,'Text')}{txt}</div>
  <div style="display:flex;flex-direction:column;gap:10px">{micro(t,'Status')}<div style="display:flex;gap:18px;flex-wrap:wrap">{states}<span style="display:flex;align-items:center;gap:8px;font-size:13px;color:{t['text']}"><span style="width:6px;height:6px;border-radius:999px;background:{t['atext']}"></span>Unread</span></div></div>
  <div style="display:flex;flex-direction:column;gap:10px">{micro(t,'Controls')}
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">{btn(t,'Primary',True)}{btn(t,'Secondary')}<button type="button" style="height:32px;padding:0 12px;border-radius:6px;border:0;background:transparent;color:{t['sec']};font:inherit;font-size:13px">Quiet</button><span style="height:24px;padding:0 8px;border-radius:999px;border:1px solid {t['line']};font-size:12px;color:{t['sec']};display:flex;align-items:center;gap:6px">{mark(t,'done')}Chip</span><kbd style="font-family:{FONT};font-size:12px;padding:2px 6px;border-radius:4px;border:1px solid {t['lines']};color:{t['sec']}">⌘.</kbd></div>
    <label style="display:flex;flex-direction:column;gap:6px;font-size:13px;color:{t['sec']}">Project name<input value="Warpcore" style="height:32px;box-sizing:border-box;padding:0 10px;border-radius:6px;border:1px solid {t['lines']};background:{t['raised']};color:{t['text']};font:inherit;font-size:14px"></label>
    <div style="display:flex;flex-direction:column;gap:2px;background:{t['under']};padding:8px;border-radius:8px">
      <a href="#" style="display:flex;align-items:center;gap:10px;height:32px;padding:0 10px;border-radius:6px;color:{t['sec']};text-decoration:none;font-size:13px">{ic(I['folder'])}Row</a>
      <a href="#" style="display:flex;align-items:center;gap:10px;height:32px;padding:0 10px;border-radius:6px;background:{t['hover']};color:{t['text']};text-decoration:none;font-size:13px">{ic(I['folder'])}Row, hover (5%)</a>
      <a href="#" aria-current="page" style="display:flex;align-items:center;gap:10px;height:32px;padding:0 10px;border-radius:6px;background:{t['sel']};color:{t['text']};text-decoration:none;font-size:13px;font-weight:500">{ic(I['folder'])}Row, selected (8%)</a>
    </div>
  </div>
  <div style="display:flex;flex-direction:column;gap:10px">{micro(t,'Menu: frosted glass with the popover shadow')}
    <div role="menu" style="width:220px;background:{t['pop']};border:1px solid {t['line']};border-radius:8px;box-shadow:{t['shadow']};padding:4px">
      {''.join(f'<div role="menuitem" style="height:30px;padding:0 10px;border-radius:6px;display:flex;align-items:center;font-size:13px;color:{t["text"]};background:{t["hover"] if i==0 else "transparent"}">{l}</div>' for i,l in enumerate(['Rename','Move to project','Archive']))}
    </div>
  </div>
</section>'''
    t = DARK
    type_rows = [('Home greeting','24 / 32 · 600','font-size:24px;line-height:32px;font-weight:600','Good evening, Sean'),('Page title','20 / 28 · 600','font-size:20px;line-height:28px;font-weight:600','Warpcore'),('Section title','15 / 20 · 600','font-size:15px;line-height:20px;font-weight:600','What the project knows'),('Chat prose','15 / 24 · 400','font-size:15px;line-height:24px','Deploys should back up first.'),('Controls','14 / 20 · 400','font-size:14px;line-height:20px','Project name'),('Interface','13 / 20 · 400','font-size:13px;line-height:20px','Back up before each deploy'),('Meta','12 / 16 · 400','font-size:12px;line-height:16px;color:'+t['muted'],'Claude Code · home server · now'),('Micro-heading','11 / 16 · 600 caps','font-size:11px;line-height:16px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:'+t['muted'],'Needs you 1'),('Code','Geist Mono 13 / 20','font-family:'+MONO+';font-size:13px;line-height:20px','pnpm db:migrate')]
    trs = ''.join(f'<div style="display:flex;align-items:baseline;gap:20px;padding:10px 0;border-top:1px solid {t["line"]};flex-wrap:wrap"><span style="flex:0 0 150px;font-size:12px;color:{t["muted"]}">{a}<br>{b}</span><span style="flex:1 1 300px;{s}">{x}</span></div>' for a,b,s,x in type_rows)
    radii = ''.join(f'<div style="display:flex;flex-direction:column;align-items:center;gap:8px"><span style="width:64px;height:48px;border-radius:{r};border:1px solid {t["lines"]};background:{t["raised"]}"></span><span style="font-size:12px;color:{t["muted"]};text-align:center">{l}</span></div>' for r,l in [('4px','4 · checkbox'),('6px','6 · button, row'),('8px','8 · menu'),('12px','12 · card, panel'),('16px','16 · composer'),('999px','round · chip')])
    return f'''<div style="min-height:1500px;background:{t['under']};color:{t['text']};font-family:{FONT};-webkit-font-smoothing:antialiased">
<div style="max-width:1280px;margin:0 auto;padding:48px 32px;box-sizing:border-box;display:flex;flex-direction:column;gap:24px">
  <div style="display:flex;flex-direction:column;gap:6px">{micro(t,'Foundations')}<h1 style="margin:0;font-size:28px;line-height:36px;font-weight:600">Tokens and components</h1><p style="margin:0;font-size:15px;color:{t['sec']}">Proposed Warpcore theme on a Unicron 1.2 base. Every text color passes 4.5:1 on every layer.</p></div>
  <div style="display:flex;gap:24px;flex-wrap:wrap;align-items:flex-start">{col(DARK,'Dark')}{col(LIGHT,'Light')}</div>
  <div style="display:flex;gap:24px;flex-wrap:wrap;align-items:flex-start">
    <section aria-label="Type" style="flex:2 1 560px;min-width:0;background:{t['surface']};border:1px solid {t['line']};border-radius:12px;padding:24px"><h2 style="margin:0 0 8px;font-size:15px;font-weight:600">Type: Geist, sentence case</h2>{trs}</section>
    <section aria-label="Radii" style="flex:1 1 360px;min-width:0;background:{t['surface']};border:1px solid {t['line']};border-radius:12px;padding:24px;display:flex;flex-direction:column;gap:16px"><h2 style="margin:0;font-size:15px;font-weight:600">Radii grow with size</h2><div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px">{radii}</div>
      <h2 style="margin:8px 0 0;font-size:15px;font-weight:600">Composer</h2>
      <div style="border:1px solid {t['lines']};border-radius:16px;background:{t['raised']};padding:12px 12px 10px 16px;display:flex;flex-direction:column;gap:10px"><span style="font-size:15px;color:{t['muted']}">Ask, or say what to get done</span><div style="display:flex;align-items:center;gap:4px">{iconbtn(t,'plus','Attach a file')}{iconbtn(t,'at','Mention')}<span style="flex:1"></span><button type="button" aria-label="Send" style="width:32px;height:32px;border-radius:999px;border:0;background:{t['fill']};color:#fff;display:flex;align-items:center;justify-content:center">{ic(I['up'])}</button></div></div>
    </section>
  </div>
</div>
</div>'''

files = {
    'Main.dc.html': page('Review summary', DARK, summary(DARK), 1440, 1100, DARK['surface']),
    'Foundations.dc.html': page('Foundations', DARK, foundations(), 1440, 1500, DARK['under']),
    'Project.dc.html': page('Project page, dark', DARK, project_page(DARK, True), 1440, 900, DARK['under']),
    'ProjectLight.dc.html': page('Project page, light', LIGHT, project_page(LIGHT, False), 1440, 900, LIGHT['under']),
    'Home.dc.html': page('Home', DARK, home(DARK), 1440, 900, DARK['under']),
    'ProjectPhone.dc.html': page('Project page on a phone', DARK, phone(DARK), 390, 844, DARK['surface']),
}
for n, c in files.items():
    open(os.path.join(P, n), 'w').write(c)
print('ok', {n: len(c) for n, c in files.items()})
