import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = sys.argv[1]
sys.argv = [sys.argv[0], ROOT]
G3 = {'__file__': os.path.join(HERE, 'gen3.py')}
exec(open(os.path.join(HERE, 'gen3.py')).read(), G3)
G2 = G3['G']
G1 = G2['G']
P = os.path.join(ROOT, 'project')
DARK, LIGHT, FONT, MONO = G1['DARK'], G1['LIGHT'], G1['FONT'], G1['MONO']
ic, I, mark, micro, page, side_row, iconbtn, btn, task_row = (G1[k] for k in ['ic','I','mark','micro','page','side_row','iconbtn','btn','task_row'])
header, chip, tabs, panel, shell, h1, card, toggle, badge = (G2[k] for k in ['header','chip','tabs','panel','shell','h1','card','toggle','badge'])
pill, thread_row, mini_chat, mini_composer = (G3[k] for k in ['pill','thread_row','mini_chat','mini_composer'])
I.update(lpanel='<rect x="2.5" y="3.5" width="15" height="13" rx="2.5"/><path d="M7.5 3.5v13M12 8l-2 2 2 2"/>', sync='<path d="M4 10a6 6 0 0 1 10-4.5M16 10a6 6 0 0 1-10 4.5"/>', lock='<rect x="4.5" y="9" width="11" height="8" rx="2"/><path d="M7 9V6.5a3 3 0 0 1 6 0V9"/>',
         hand='<path d="M7 10V4.5a1.2 1.2 0 0 1 2.4 0V9M9.4 9V3.5a1.2 1.2 0 0 1 2.4 0V9M11.8 9V4.5a1.2 1.2 0 0 1 2.4 0V11c0 3.5-2 6-5 6s-4.5-1.5-5.5-4l-1-2.5a1.2 1.2 0 0 1 2.2-1L7 11"/>',
         eye='<path d="M2.5 10s2.7-5 7.5-5 7.5 5 7.5 5-2.7 5-7.5 5-7.5-5-7.5-5z"/><circle cx="10" cy="10" r="2.2"/>',
         bolt='<path d="M11 2.5 4.5 11H10l-1 6.5L15.5 9H10z"/>')

# ---------- one sidebar everywhere: projects only, threads live on the project page ----------
def flat_sidebar(t, *args, **kw):
    a0 = args[0] if args else ''
    current = {'home': 'home', 'board': 'board', 'search': 'search', 'settings': 'settings', 'conv': 'conv'}.get(a0, '')
    proj = None
    if a0 in ('project', 'project-light'): proj = 'Warpcore'
    if len(args) > 1 and args[1]: proj = args[1]
    rows = [side_row(t, 'search', 'Search', current == 'search', trail=f'<span style="font-size:12px;color:{t["muted"]}">⌘K</span>', href='Search.dc.html'),
            side_row(t, 'home', 'Home', current == 'home', href='Home.dc.html'),
            side_row(t, 'board', 'Board', current == 'board', trail=badge(t, 2), href='Board.dc.html'),
            micro(t, 'Projects', ';padding:16px 10px 6px')]
    for n, s in [('Warpcore', 'needs'), ('Synapse', 'work'), ('Unicron', None), ('Legion', None), ('Workspace', None)]:
        rows.append(side_row(t, 'folder', n, n == proj, trail=mark(t, s) if s else '', href='Project.dc.html' if n == 'Warpcore' else '#'))
    rows.append(side_row(t, None, f'<span style="color:{t["muted"]}">All projects</span>', trail=ic(I['chev'], 12)))
    rows += [micro(t, 'Conversations', ';padding:16px 10px 6px'),
             side_row(t, None, 'Tile grout colors', current == 'conv', href='Conversation.dc.html'), side_row(t, None, 'GPU for local models'), side_row(t, None, 'Weekend plan')]
    return f'''<nav aria-label="Main" style="flex:0 0 240px;box-sizing:border-box;background:{t['under']};padding:12px 10px;display:flex;flex-direction:column;gap:2px;min-height:100%">
  <div style="display:flex;align-items:center;height:48px;margin:-12px 0 0;padding:0 2px 0 8px">
    <span aria-hidden="true" style="display:flex;gap:8px"><span style="width:12px;height:12px;border-radius:999px;background:#FF5F57"></span><span style="width:12px;height:12px;border-radius:999px;background:#FEBC2E"></span><span style="width:12px;height:12px;border-radius:999px;background:#28C840"></span></span>
    <span style="flex:1"></span>
    <button type="button" aria-label="Hide sidebar" style="width:28px;height:28px;border-radius:6px;border:0;background:transparent;color:{t['sec']};display:flex;align-items:center;justify-content:center">{ic(I['lpanel'])}</button>
  </div>
  <div style="display:flex;align-items:center;justify-content:space-between;height:36px;padding:0 6px 0 10px;margin-bottom:6px">
    <span style="display:flex;align-items:center;gap:8px;font-size:14px;font-weight:600;color:{t['text']}"><span aria-hidden="true" style="width:20px;height:20px;border-radius:6px;background:{t['fill']};color:#fff;font-size:11px;font-weight:600;display:flex;align-items:center;justify-content:center">W</span>Warpcore</span>
    <button type="button" aria-label="New chat" style="width:28px;height:28px;border-radius:6px;border:0;background:transparent;color:{t['sec']};display:flex;align-items:center;justify-content:center">{ic(I['new'])}</button>
  </div>
  <div class="side-scroll" style="display:flex;flex-direction:column;gap:2px">{''.join(rows)}</div>
  <div style="display:flex;align-items:center;gap:8px;padding:6px 10px;font-size:12px;color:{t['muted']}">{ic(I['sync'],14)}Synced just now</div>
  <a href="Settings.dc.html" style="display:flex;align-items:center;gap:10px;margin:0 -10px -12px;padding:10px 12px 12px 20px;border-top:1px solid {t['line']};text-decoration:none;{'background:'+t['sel']+';' if current=='settings' else ''}">
    <span aria-hidden="true" style="width:24px;height:24px;border-radius:999px;background:{t['sel']};color:{t['text']};font-size:11px;font-weight:600;display:flex;align-items:center;justify-content:center">S</span>
    <span style="flex:1 1 auto;font-size:13px;color:{t['sec']}">Sean</span>
    <span style="font-size:12px;color:{t['muted']}">$1.20 today</span>
    <span style="color:{t['sec']}">{ic(I['gear'])}</span>
  </a>
</nav>'''
for ns in (G1, G2, G3): ns['sidebar'] = flat_sidebar

NAV = {'cur': None}
def settings_nav(t, cur):
    cur = NAV['cur'] or cur
    items = [('sun','Appearance'),('cpu','Models'),('bolt','Runs with'),('hand','Permissions'),('shield','Download sources'),('link','Connections'),('coin','Spend and caps'),('bell','Notifications'),('refresh','Server updates'),('info','About')]
    return f'<nav aria-label="Settings" style="flex:0 0 220px;box-sizing:border-box;padding:16px 8px;border-right:1px solid {t["line"]};display:flex;flex-direction:column;gap:2px">' + ''.join(side_row(t, i, l, l == cur) for i, l in items) + '</nav>'
for ns in (G2, G3): ns['settings_nav'] = settings_nav

# ---------- the project page, option A ----------
def threads_col(t, selected):
    def tr(kind, title, detail, when, kids=None):
        return thread_row(t, kind, title, detail, when, title == selected, kids)
    pc_cur = selected == 'Project chat'
    return f'''<section aria-label="Threads" style="flex:0 0 300px;box-sizing:border-box;border-right:1px solid {t['line']};display:flex;flex-direction:column">
  <div style="padding:14px 12px 8px;display:flex;flex-direction:column;gap:10px">
    <a href="#" style="display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:8px;border:1px solid {t['line'] if not pc_cur else 'transparent'};background:{t['sel'] if pc_cur else 'transparent'};text-decoration:none;color:{t['text']};font-size:13px"><span style="color:{t['sec']}">{ic(I['chat'],16)}</span><span style="flex:1;display:flex;flex-direction:column"><span style="font-weight:500">Project chat</span><span style="font-size:12px;color:{t['muted']}">Plans the work and starts threads</span></span></a>
    <div style="display:flex;align-items:center;gap:4px"><div role="tablist" aria-label="Threads" style="display:flex;gap:2px;flex:1">{tabs(t,['Open','Done','All'],'Open',12,26)}</div>{btn(t,'New thread',small=True)}</div>
  </div>
  <div style="padding:0 6px 12px;display:flex;flex-direction:column;gap:2px">
    {micro(t, mark(t,'needs',6)+'Needs you 1', ';padding:4px 12px 4px')}
    {tr('needs','Project page by attention','Ready to check: 6 files, tests pass.','12 min',[('done','Test writer'),('done','Reviewer')])}
    {micro(t,'Working 2',';padding:10px 12px 4px')}
    {tr('work','Back up before each deploy','Step 2 of 4: adding the backup call.','now')}
    {tr('work','Name task rows by project','Step 1 of 3: reading the Board.','2 min')}
    {micro(t,'Talk only',';padding:10px 12px 4px')}
    {tr(None,'Should notes be per device?','You: maybe one folder per project','Tue')}
  </div>
</section>'''

def overview_body(t):
    old_bg = 'rgba(242,119,122,0.12)' if t is DARK else 'rgba(196,43,47,0.08)'
    new_bg = 'rgba(76,195,138,0.12)' if t is DARK else 'rgba(28,124,77,0.08)'
    return f'''<div style="padding:16px 20px;display:flex;flex-direction:column;gap:16px">
  <div style="display:flex;flex-direction:column;gap:4px"><h2 style="margin:0;font-size:15px;line-height:20px;font-weight:600">Warpcore</h2><p style="margin:0;font-size:13px;line-height:20px;color:{t['sec']}">One place for chat, docs and agents, on every device.</p><span style="display:flex;gap:6px;flex-wrap:wrap;padding-top:4px">{pill(t,'snds/warpcore','github')}{pill(t,'Runs with Coding','bolt')}{pill(t,'Auto','hand')}</span></div>
  <div style="display:flex;flex-direction:column;gap:4px">{micro(t,'Next step')}<span style="font-size:13px;line-height:20px">Ship the project page, then Home.</span></div>
  <div style="display:flex;flex-direction:column;gap:4px">{micro(t,'Open question')}<span style="font-size:13px;line-height:20px">How does your own notes system plug in? Decide by 5 Dec.</span></div>
  <div style="border:1px solid {t['lines']};border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px">
    <span style="display:flex;align-items:center;gap:8px;font-size:13px">{mark(t,'needs')}<span style="flex:1">Proposed change to Knowledge</span></span>
    <div style="font-size:13px;line-height:20px;border-radius:6px;overflow:hidden"><div style="background:{old_bg};padding:3px 8px;text-decoration:line-through;color:{t['sec']}">Deploys run straight from main.</div><div style="background:{new_bg};padding:3px 8px">Deploys back up first, then run from main.</div></div>
    <div style="display:flex;gap:6px">{btn(t,'Accept',True,True)}{btn(t,'Dismiss',small=True)}</div>
  </div>
  <div style="display:flex;flex-direction:column;gap:8px">{micro(t,'Recent outputs')}
    <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">{''.join(f'<a href="#" style="display:flex;flex-direction:column;gap:6px;text-decoration:none;color:{t["text"]};font-size:12px"><span style="height:64px;border-radius:8px;border:1px solid {t["line"]};background:{t["hover"]}"></span>{n}</a>' for n in ['Project page mock','deploy.md'])}</div>
  </div>
  <div style="display:flex;justify-content:space-between;font-size:12px;color:{t['muted']};border-top:1px solid {t['line']};padding-top:12px"><span>This month $11.20</span><a href="#" style="text-decoration:none">Spend</a></div>
</div>'''

def project_a(t, panel_open, selected):
    crumbs = ['Projects', 'Warpcore'] + ([selected] if selected != 'Project chat' else [])
    sel_chip = chip(t, 'needs', 'Needs you') if selected != 'Project chat' else ''
    head = header(t, crumbs, right=iconbtn(t,'more','More for this project') + iconbtn(t,'panel','Hide project panel (⌘.)' if panel_open else 'Show project panel (⌘.), 1 to review', extra=t['sel'] if panel_open else '', dot=not panel_open, pressed='true' if panel_open else 'false'), chip=sel_chip)
    convo = (G1['chat'](t) + G1['composer'](t)) if selected == 'Project chat' else (mini_chat(t) + mini_composer(t))
    center = head + f'<div style="flex:1 1 auto;display:flex;min-height:0">{threads_col(t, selected)}<div style="flex:1 1 auto;min-width:0;display:flex;flex-direction:column">{convo}</div></div>'
    right = panel(t, ['Overview','Files','Knowledge','PRs','Linked'], 'Overview', overview_body(t), width='340px', maxw='380px', label='Project panel') if panel_open else ''
    return shell(t, flat_sidebar(t, 'project'), center, right)

# ---------- Permissions ----------
def permissions(t):
    modes = [('eye','Plan only','Reads and plans. Changes nothing until you say Start.','Before it changes anything'),
             ('hand','Ask each step','Asks before each command or file change, inline in the thread. Answer with 1, 2, 3.','Every command and file change'),
             ('bolt','Auto','Works freely inside its sandbox. Asks only for the things on the list below. You review before anything lands.','Whatever you leave switched on below'),
             ('sparkle','Hands-off','Like Auto, and lands its own changes when checks pass. For setups and models you trust.','Nothing. It still stops at its spending cap, and can only reach your download sources')]
    mc = ''.join(f'''<div style="min-width:0;display:flex;flex-direction:column;gap:8px;padding:14px;border-radius:12px;border:1px solid {t['atext'] if n=='Auto' else t['line']};background:{t['asoft'] if n=='Auto' else t['raised']}">
  <span style="display:flex;align-items:center;gap:8px;font-size:14px;font-weight:600"><span style="color:{t['atext'] if n=='Auto' else t['sec']}">{ic(I[i])}</span>{n}{pill(t,'Default') if n=='Auto' else ''}</span>
  <span style="font-size:13px;line-height:20px;color:{t['sec']}">{d}</span>
  <span style="font-size:12px;color:{t['muted']}">Asks for: {a}</span>
</div>''' for i,n,d,a in modes)
    layers = [('folder','Project','Warpcore','Auto'),('bolt','Setup','Coding','Auto'),('cpu','Agent','Claude Code','Any mode'),('cpu','Model','qwen3-coder, local','Up to Auto'),('task','When you start it','Your pick for this task','Auto')]
    lr = ''.join(f'<div style="display:flex;align-items:center;gap:12px;padding:10px 16px;border-top:1px solid {t["line"]};font-size:13px"><span style="color:{t["sec"]}">{ic(I[i],16)}</span><span style="flex:1 1 auto;display:flex;flex-direction:column"><span style="font-weight:500">{a}</span><span style="font-size:12px;color:{t["muted"]}">{b}</span></span><span style="font-size:13px;color:{t["text"]}">{c}</span></div>' for i,a,b,c in layers)
    def cell(v):
        if v == 'y': return f'<td style="padding:10px 12px;text-align:center">{mark(t,"done")}</td>'
        if v == 'n': return f'<td style="padding:10px 12px;text-align:center;color:{t["muted"]}">–</td>'
        return f'<td style="padding:10px 12px;text-align:center;font-size:12px;color:{t["sec"]}">{v}</td>'
    agents = [('Claude Code','y','y','y','y','Asks through its permission prompts'),('Codex','y','y','y','y','Uses its approval policy'),('OpenHands','y','Not yet','y','n','Ask each step falls back to Plan only'),('Nanocoder','y','n','y','n','Auto only inside the sandbox')]
    ar = ''.join(f'<tr style="border-top:1px solid {t["line"]}"><th scope="row" style="text-align:left;padding:10px 12px 10px 16px;font-weight:500">{a}</th>{cell(p)}{cell(q)}{cell(r)}{cell(s)}<td style="padding:10px 16px 10px 12px;font-size:12px;color:{t["muted"]}">{n}</td></tr>' for a,p,q,r,s,n in agents)
    always = [('Push, merge or open a pull request', True),('Install a new package or tool', True),('Delete files it didn’t make', True),('Add a download source for this task', True),('Run a command longer than 10 minutes', False)]
    def al_row(i, item):
        x, on = item
        right = toggle(t, on, x)
        return '<li style="display:flex;align-items:center;gap:10px;padding:8px 0;border-top:1px solid ' + t['line'] + ';font-size:13px"><span style="flex:1">' + x + '</span>' + right + '</li>'
    al = ''.join(al_row(i, x) for i, x in enumerate(always))
    center = header(t, ['Settings','Permissions']) + f'''
<div style="flex:1 1 auto;display:flex;flex-wrap:wrap">
  {settings_nav(t,'Permissions')}
  <div style="flex:999 1 520px;min-width:0;max-width:960px;box-sizing:border-box;padding:28px 32px;display:flex;flex-direction:column;gap:24px">
    {h1(t,'Permissions','How much a task may do before it asks you. One set of modes for every agent. Where rules differ, the strictest wins.')}
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px">{mc}</div>
    <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start">
      {card(t, f'<div style="padding:12px 16px"><h2 style="margin:0;font-size:15px;font-weight:600">Which mode a task gets</h2><p style="margin:4px 0 0;font-size:13px;color:{t["muted"]}">Each of these can set a limit. A task runs in the strictest one. For example, a task in Warpcore on the Coding setup:</p></div>' + lr + f'<div style="display:flex;align-items:center;gap:8px;padding:10px 16px;border-top:1px solid {t["line"]};font-size:13px;font-weight:500">{mark(t,"done")}This task runs in Auto.</div>', 'flex:1 1 380px;min-width:0')}
      {card(t, f'<div style="padding:12px 16px"><h2 style="margin:0;font-size:15px;font-weight:600">In Auto, ask me before it</h2><p style="margin:4px 0 0;font-size:13px;color:{t["muted"]}">Turn one off to let it go ahead on its own.</p></div><ul style="list-style:none;margin:0;padding:0 16px 8px">{al}</ul>', 'flex:1 1 300px;min-width:0')}
    </div>
    {card(t, f'<div style="padding:12px 16px"><h2 style="margin:0;font-size:15px;font-weight:600">What each agent can enforce</h2><p style="margin:4px 0 0;font-size:13px;color:{t["muted"]}">If an agent can’t enforce a mode, Warpcore picks the next stricter one it can, and says so on the task.</p></div><div style="overflow-x:auto"><table style="border-collapse:collapse;width:100%;min-width:620px;font-size:13px"><thead><tr style="color:{t["muted"]};font-size:11px;letter-spacing:0.04em;text-transform:uppercase"><th scope="col" style="text-align:left;padding:0 12px 8px 16px;font-weight:600">Agent</th><th scope="col" style="padding:0 12px 8px;font-weight:600">Plan</th><th scope="col" style="padding:0 12px 8px;font-weight:600">Ask</th><th scope="col" style="padding:0 12px 8px;font-weight:600">Auto</th><th scope="col" style="padding:0 12px 8px;font-weight:600">Hands-off</th><th scope="col" style="text-align:left;padding:0 16px 8px 12px;font-weight:600">How</th></tr></thead><tbody>{ar}</tbody></table></div>')}
  </div>
</div>'''
    return shell(t, flat_sidebar(t, 'settings'), center)

# ---------- phone: search as the trailing button ----------
_fb = G3['floating_bar']
def floating_bar_search(t, items, current, trailing_icon='search', trailing_label='Search', accessory=''):
    return _fb(t, items, current, 'search', 'Search', accessory)
G3['floating_bar'] = floating_bar_search
def new_btn(t, label):
    return f'<button type="button" aria-label="{label}" style="width:40px;height:40px;border-radius:999px;border:1px solid {t["line"]};background:{t["raised"]};color:{t["text"]};display:flex;align-items:center;justify-content:center">{ic(I["new"],18)}</button>'
def phone_a2(t):
    html = G3['phone_a'](t)
    avatar = f'<span aria-hidden="true" style="width:32px;height:32px;border-radius:999px;background:{t["sel"]};font-size:13px;font-weight:600;display:flex;align-items:center;justify-content:center">S</span>'
    return html.replace(avatar, f'<span style="display:flex;gap:8px;align-items:center">{new_btn(t,"New chat")}{avatar}</span>', 1)
def phone_b2(t):
    html = G3['phone_b'](t)
    marker = '<span style="font-size:12px;color:' + t['muted'] + '">1 needs you · 2 running</span></div>'
    return html.replace(marker, marker + new_btn(t, 'New thread'), 1)

def runs_with_modes(html, t):
    for cap, mode, icon in [('Cap $2.00','Auto','bolt'),('Cap $5.00','Ask each step','hand'),('Cap $0.50','Plan only','eye')]:
        p = pill(t, cap, 'coin')
        assert p in html, cap
        html = html.replace(p, p + pill(t, mode, icon), 1)
    return html

def navd(cur, fn, t):
    NAV['cur'] = cur
    try: return fn(t)
    finally: NAV['cur'] = None

def foundations_rules():
    t = DARK
    rules = [('Selection','A neutral 8% fill, the text colour, weight 500. Never the accent. Filter chips work the same way.'),
             ('Accent','Only for the main action, links, switches, the unread dot, today, and a 2 px edge on a selected item.'),
             ('Sidebar','240 px wide. A 28 px ghost icon button in its header. Search is the first row. A sync line sits above the footer.'),
             ('Menus','Frosted glass in every app: the popover colour at 72% with a background blur, plus the popover shadow. Edge shadows stay for other raised surfaces.'),
             ('Desktop title row','48 px tall.'),
             ('Phone','A 28 px large title on the left, New and the avatar on the right. Tab bar labels at 10 px, inactive ones in secondary text. The search button is 62 px.'),
             ('Type','Geist for every interface, in every app. Mono only for code. Fontface may show other fonts inside font specimens only.'),
             ('Segmented controls','The selected segment is the 8% fill. No track and no white pill on a track.'),
             ('Icons','Material Symbols Rounded, outlined, in every app: weight 400, optical size 20, fill off. Brand marks like Linear and GitHub keep their own logos.'),
             ('Mac window buttons','The sidebar’s first row is 48 px: window buttons on the left, Hide sidebar (left_panel_close, 28 px) on the right. Then a 36 px row with the app mark, name and New. The main header starts with the breadcrumb and never has window buttons.'),
             ('App shell','Fixed to the window height, nothing below it. The sidebar’s top rows and foot stay put while its nav list scrolls between them. The main column and the right panel each scroll on their own. On a phone width the page scrolls as one.'),
             ('Scrollbars','Follow the theme: each window sets its colour scheme to light or dark, so a dark screen never shows a white bar. Thin, 8 px, on a clear track. The thumb is a round pill in line-strong (text at 14%), and text at 32% on hover.'),
             ('Counts and notification dots','A count takes the colour of its worst item, in four levels. Minor: outlined, 1 px line-strong, secondary text. Important: notify blue with white text, #2870BD dark (Radix Blue 8) and #0D74CE light (Radix Blue 11). Concerning: amber #FFC53D with #4F3422 text. Urgent: red with white text, #DC3E42 dark and #CE2C31 light. Unread dots use notify blue. Status marks keep their own colours, and the working spinner keeps the lighter blue.'),
             ('Sidebar trailing slot','Every sidebar row ends in a fixed 18 px slot. A count badge or an 8 px dot sits centred in it, so badges and dots line up in one column. An empty slot still keeps its 18 px. Shortcut hints like ⌘K are text, not slot content.'),
             ('Count levels in Warpcore','Minor: new files or knowledge since you last looked. Important: threads that need you (Board, a project’s threads). Concerning: a project past 80% of its spend cap, or a run retrying. Urgent: a failed run, a project at its spend cap, or a server that is offline.'),
             ('Settings location label','In the title row: “Settings | Page” at 15 px. “Settings” in secondary text at 500, then a 1 px vertical rule, 16 px tall, in the lines colour, with 12 px each side, then the page name in text colour at 600. Not a link and no hover: there is no settings overview page.')]
    items = ''.join(f'<div style="display:flex;flex-direction:column;gap:4px;padding:12px 0;border-top:1px solid {t["line"]}"><span style="font-size:13px;font-weight:600">{a}</span><span style="font-size:13px;line-height:20px;color:{t["sec"]}">{b}</span></div>' for a,b in rules)
    return f'<section aria-label="Shared rules" style="background:{t["surface"]};border:1px solid {t["line"]};border-radius:12px;padding:24px"><h2 style="margin:0 0 4px;font-size:15px;font-weight:600">Shared rules for every app</h2><p style="margin:0 0 8px;font-size:13px;color:{t["muted"]}">The same visuals and interactions in Warpcore, Vale, Lockdown, Synapse and Fontface.</p><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));column-gap:24px">{items}</div></section>'

def foundations2():
    html = G1['foundations']()
    marker = '</div>\n</div>'
    i = html.rfind(marker)
    return html[:i] + '  ' + foundations_rules() + '\n' + html[i:]

files = {
    'Foundations.dc.html': ('Foundations', DARK, foundations2(), 1440, 1900, DARK['under']),
    'Project.dc.html': ('Project page, dark', DARK, project_a(DARK, True, 'Project chat'), 1440, 900, DARK['under']),
    'ProjectLight.dc.html': ('Project page, light', LIGHT, project_a(LIGHT, False, 'Project page by attention'), 1440, 900, LIGHT['under']),
    'Home.dc.html': ('Home', DARK, G1['home'](DARK), 1440, 900, DARK['under']),
    'Board.dc.html': ('Board', DARK, G3['board2'](DARK), 1440, 900, DARK['under']),
    'Task.dc.html': ('A thread, with its changes', DARK, G2['task'](DARK), 1440, 900, DARK['under']),
    'Doc.dc.html': ('A file, with comments', LIGHT, G2['doc'](LIGHT), 1440, 900, LIGHT['under']),
    'Notes.dc.html': ('Knowledge, in the project panel', DARK, G3['knowledge'](DARK), 1440, 900, DARK['under']),
    'Settings.dc.html': ('Settings: models', DARK, G2['settings'](DARK), 1440, 900, DARK['under']),
    'Spend.dc.html': ('Spend and caps', LIGHT, G2['spend'](LIGHT), 1440, 1000, LIGHT['under']),
    'Conversation.dc.html': ('A conversation', LIGHT, G2['conversation'](LIGHT), 1440, 900, LIGHT['under']),
    'SettingsRunsWith.dc.html': ('Settings: runs with', DARK, runs_with_modes(navd('Runs with', G3['settings_runs'], DARK), DARK), 1440, 900, DARK['under']),
    'Connections.dc.html': ('Settings: connections', DARK, navd('Connections', G3['connections'], DARK), 1440, 900, DARK['under']),
    'Permissions.dc.html': ('Settings: permissions', DARK, permissions(DARK), 1440, 1100, DARK['under']),
    'PhoneHome.dc.html': ('Phone: floating tab bar', DARK, phone_a2(DARK), 390, 844, DARK['surface']),
    'PhoneHomeLight.dc.html': ('Phone: floating tab bar, light', LIGHT, phone_a2(LIGHT), 390, 844, LIGHT['surface']),
    'PhoneProject.dc.html': ('Phone: project tabs', DARK, phone_b2(DARK), 390, 844, DARK['surface']),
}
for n, (title, t, body, w, h, bg) in files.items():
    open(os.path.join(P, n), 'w').write(page(title, t, body, w, h, bg))
print('ok4', len(files))

# Frosted-glass menus (Sean, 2026-11-23): every role="menu" gets the translucent popover and a blur.
import re
GLASS = {'#232428': 'rgba(35,36,40,0.72)', '#FFFFFF': 'rgba(255,255,255,0.72)'}
def glassify(html):
    def fix(m):
        tag = m.group(0)
        for solid, rgba in GLASS.items():
            if 'background:' + solid in tag:
                tag = tag.replace('background:' + solid, 'background:' + rgba + ';backdrop-filter:blur(24px) saturate(1.5);-webkit-backdrop-filter:blur(24px) saturate(1.5)', 1)
                break
        return tag
    return re.sub(r'<div role="menu"[^>]*>', fix, html)
changed = []
for f in os.listdir(P):
    if not f.endswith('.dc.html'): continue
    path = os.path.join(P, f); html = open(path).read(); new = glassify(html)
    if new != html: open(path, 'w').write(new); changed.append(f)
print('glass', changed)

# Material Symbols Rounded, outlined (Sean, 2026-11-23): every line icon becomes a symbol. Brand marks (Linear, GitHub) stay as drawn.
SYMBOL = {'home':'home','search':'search','board':'view_kanban','folder':'folder','chat':'chat_bubble','task':'task_alt','chev':'chevron_right','chevd':'expand_more',
 'panel':'right_panel_open','plus':'add','at':'alternate_email','up':'arrow_upward','gear':'settings','server':'dns','file':'description','pr':'merge','link':'link',
 'x':'close','more':'more_horiz','new':'edit_square','gamepad':'sports_esports','bell':'notifications','wifi':'cloud_off','shield':'shield','coin':'paid','cpu':'memory',
 'sun':'light_mode','refresh':'refresh','info':'info','note':'sticky_note_2','comment':'comment','filter':'filter_list','branch':'account_tree','check':'check',
 'pin':'keep','sparkle':'auto_awesome','brain':'menu_book','sync':'sync','lpanel':'left_panel_close','back':'arrow_back','grid':'apps','lock':'lock','hand':'back_hand','eye':'visibility','bolt':'bolt'}
BY_PATH = {v: SYMBOL[k] for k, v in I.items() if k in SYMBOL}
BY_PATH['<path d="M3.5 6h13M3.5 10h13M3.5 14h13"/>'] = 'menu'
FONT_LINK = '<link href="https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@20..48,300..500,0,0&amp;display=block" rel="stylesheet">'
FONT_CSS = ".ms{font-family:'Material Symbols Rounded';font-weight:normal;font-style:normal;line-height:1;letter-spacing:normal;text-transform:none;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;overflow:hidden;font-variation-settings:'FILL' 0,'wght' 400,'GRAD' 0,'opsz' 20;-webkit-font-smoothing:antialiased;flex:0 0 auto}"
icon_re = re.compile(r'<svg width="(\d+)" height="\1" viewBox="0 0 20 20" fill="none" stroke="currentColor"[^>]*>(.*?)</svg>', re.S)
def symbolize(html):
    def rep(m):
        size, inner = int(m.group(1)), m.group(2)
        name = BY_PATH.get(inner)
        if not name: return m.group(0)
        px = round(size * 1.2)
        return f'<span class="ms" aria-hidden="true" style="font-size:{px}px;width:{px}px;height:{px}px">{name}</span>'
    out = icon_re.sub(rep, html)
    if 'class="ms"' in out and FONT_LINK not in out:
        out = out.replace('<style>\n', FONT_LINK + '\n<style>\n' + FONT_CSS + '\n', 1)
    return out
sym = []
for f in os.listdir(P):
    if not f.endswith('.dc.html'): continue
    path = os.path.join(P, f); html = open(path).read(); new = symbolize(html)
    if new != html: open(path, 'w').write(new); sym.append(f)
print('symbols', len(sym))
