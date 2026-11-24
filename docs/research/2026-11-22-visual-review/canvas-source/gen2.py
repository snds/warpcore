import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = sys.argv[1]
sys.argv = [sys.argv[0], ROOT]
G = {}
exec(open(os.path.join(HERE, 'gen.py')).read(), G)
DARK, LIGHT, FONT, MONO = G['DARK'], G['LIGHT'], G['FONT'], G['MONO']
ic, I, mark, micro, page, side_row, iconbtn, btn, task_row, composer = (G[k] for k in
    ['ic', 'I', 'mark', 'micro', 'page', 'side_row', 'iconbtn', 'btn', 'task_row', 'composer'])
P = os.path.join(ROOT, 'project')
I.update(
    gamepad='<rect x="2.5" y="6" width="15" height="9" rx="4.5"/><path d="M6.5 9v3M5 10.5h3M13 10h.01M14.5 11.5h.01"/>',
    bell='<path d="M5 13.5V9a5 5 0 0 1 10 0v4.5l1.5 1.5h-13z"/><path d="M8.5 17h3"/>',
    wifi='<path d="M3 8a10 10 0 0 1 14 0M5.5 10.5a6.5 6.5 0 0 1 9 0M8 13a3 3 0 0 1 4 0M10 15.5h.01"/>',
    shield='<path d="M10 2.5 16 5v5c0 3.5-2.5 6-6 7.5C6.5 16 4 13.5 4 10V5z"/>',
    coin='<circle cx="10" cy="10" r="6.5"/><path d="M10 6.5v7M12 8H9a1.5 1.5 0 0 0 0 3h2a1.5 1.5 0 0 1 0 3H8"/>',
    cpu='<rect x="5" y="5" width="10" height="10" rx="2"/><path d="M8 2.5v2.5M12 2.5v2.5M8 15v2.5M12 15v2.5M2.5 8H5M2.5 12H5M15 8h2.5M15 12h2.5"/>',
    sun='<circle cx="10" cy="10" r="3.5"/><path d="M10 2v2M10 16v2M2 10h2M16 10h2M4.3 4.3l1.4 1.4M14.3 14.3l1.4 1.4M4.3 15.7l1.4-1.4M14.3 5.7l1.4-1.4"/>',
    refresh='<path d="M16 10a6 6 0 1 1-1.8-4.3M16 3.5v3.5h-3.5"/>',
    info='<circle cx="10" cy="10" r="7"/><path d="M10 9v4.5M10 6.5h.01"/>',
    note='<path d="M5 3.5h10v13H5z"/><path d="M7.5 7h5M7.5 10h5M7.5 13h3"/>',
    comment='<path d="M4 4.5h12v8.5H9l-3.5 3v-3H4z"/>',
    filter='<path d="M3.5 5h13M6 10h8M8.5 15h3"/>',
    branch='<circle cx="6" cy="5" r="1.8"/><circle cx="6" cy="15" r="1.8"/><circle cx="14" cy="7" r="1.8"/><path d="M6 7v6M14 9a4 4 0 0 1-4 4H6"/>',
    check='<path d="m4.5 10.5 3.5 3.5 7.5-8"/>',
)

def T(t, k): return t[k]

def badge(t, n):
    return f'<span style="min-width:18px;height:18px;padding:0 5px;box-sizing:border-box;border-radius:999px;background:{t["needs"]};color:{"#1A1B1E" if t is DARK else "#FFFFFF"};font-size:11px;font-weight:600;display:flex;align-items:center;justify-content:center" aria-label="{n} need you">{n}</span>'

def sidebar(t, current='', open_project=None, current_sub=None):
    def sub(label, kind=None):
        trail = mark(t, kind) if kind else ''
        return side_row(t, None, label, current_sub == label, trail, indent=26)
    rows = [side_row(t, 'home', 'Home', current == 'home', href='Home.dc.html'),
            side_row(t, 'search', 'Search', current == 'search', trail=f'<span style="font-size:12px;color:{t["muted"]}">⌘K</span>', href='Search.dc.html'),
            side_row(t, 'board', 'Board', current == 'board', trail=badge(t, 2), href='Board.dc.html'),
            micro(t, 'Projects', ';padding:16px 10px 6px')]
    wc = open_project == 'Warpcore'
    rows.append(side_row(t, 'folder', 'Warpcore', trail=ic(I['chevd'], 14) if wc else mark(t, 'needs'), href='Project.dc.html'))
    if wc:
        rows += [sub('Project chat'), sub('Project page by attention', 'needs'), sub('Back up before each deploy', 'work'), sub('Name task rows by project', 'work')]
    rows += [side_row(t, 'folder', 'Synapse', trail=mark(t, 'needs')), side_row(t, 'folder', 'Unicron'), side_row(t, 'folder', 'Legion'),
             micro(t, 'Conversations', ';padding:16px 10px 6px'),
             side_row(t, None, 'Tile grout colors', current == 'conv', href='Conversation.dc.html'), side_row(t, None, 'GPU for local models'), side_row(t, None, 'Weekend plan')]
    return f'''<nav aria-label="Main" style="flex:0 0 264px;box-sizing:border-box;background:{t['under']};padding:12px 10px;display:flex;flex-direction:column;gap:2px;min-height:100%">
  <div style="display:flex;align-items:center;justify-content:space-between;height:36px;padding:0 6px 0 10px;margin-bottom:6px">
    <span style="display:flex;align-items:center;gap:8px;font-size:14px;font-weight:600;color:{t['text']}"><span aria-hidden="true" style="width:20px;height:20px;border-radius:6px;background:{t['fill']};color:#fff;font-size:11px;font-weight:600;display:flex;align-items:center;justify-content:center">W</span>Warpcore</span>
    <button type="button" aria-label="New chat" style="width:28px;height:28px;border-radius:6px;border:0;background:transparent;color:{t['sec']};display:flex;align-items:center;justify-content:center">{ic(I['new'])}</button>
  </div>
  {''.join(rows)}
  <div style="flex:1 1 auto"></div>
  <a href="Settings.dc.html" style="display:flex;align-items:center;gap:10px;margin:0 -10px -12px;padding:10px 12px 12px 20px;border-top:1px solid {t['line']};text-decoration:none;{'background:'+t['sel']+';' if current=='settings' else ''}">
    <span aria-hidden="true" style="width:24px;height:24px;border-radius:999px;background:{t['sel']};color:{t['text']};font-size:11px;font-weight:600;display:flex;align-items:center;justify-content:center">S</span>
    <span style="flex:1 1 auto;font-size:13px;color:{t['sec']}">Sean</span>
    <span style="font-size:12px;color:{t['muted']}">$1.20 of $10 today</span>
    <span style="color:{t['sec']}">{ic(I['gear'])}</span>
  </a>
</nav>'''

def header(t, crumbs, right='', chip=''):
    parts = []
    for i, c in enumerate(crumbs):
        if i: parts.append('<span aria-hidden="true">/</span>')
        last = i == len(crumbs) - 1
        parts.append(f'<span style="color:{t["text"]};font-weight:500">{c}</span>' if last else f'<a href="#" style="color:{t["muted"]};text-decoration:none">{c}</a>')
    return f'''<header style="height:48px;flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:0 12px 0 20px;border-bottom:1px solid {t['line']}">
  <nav aria-label="Breadcrumb" style="flex:1 1 auto;min-width:0;display:flex;align-items:center;gap:6px;font-size:13px;color:{t['muted']};white-space:nowrap;overflow:hidden">{''.join(parts)}{chip}</nav>
  {right}
</header>'''

def chip(t, kind, text):
    return f'<span style="display:flex;align-items:center;gap:6px;margin-left:10px;height:24px;padding:0 8px;border-radius:999px;border:1px solid {t["line"]};font-size:12px;color:{t["sec"]}">{mark(t, kind)}{text}</span>'

def tabs(t, items, current, size=13, h=28):
    return ''.join(f'<button type="button" role="tab" aria-selected="{"true" if l==current else "false"}" style="height:{h}px;padding:0 9px;border-radius:6px;border:0;background:{t["sel"] if l==current else "transparent"};color:{t["text"] if l==current else t["sec"]};font:inherit;font-size:{size}px;font-weight:{500 if l==current else 400};white-space:nowrap">{l}</button>' for l in items)

def panel(t, tab_items, current, body, width='360px', maxw='420px', label='Panel'):
    return f'''<aside aria-label="{label}" style="flex:1 1 {width};max-width:{maxw};min-width:0;box-sizing:border-box;background:{t['raised']};border-left:1px solid {t['line']};display:flex;flex-direction:column">
  <div style="height:48px;flex:0 0 auto;display:flex;align-items:center;gap:2px;padding:0 8px 0 10px;border-bottom:1px solid {t['line']}">
    <div role="tablist" aria-label="{label}" style="flex:1 1 auto;min-width:0;display:flex;gap:2px;overflow:hidden">{tabs(t, tab_items, current)}</div>
    {iconbtn(t,'x','Close panel (⌘.)')}
  </div>
  {body}
</aside>'''

def shell(t, side, center, right='', min_h=900):
    return f'''<div style="min-height:{min_h}px;display:flex;flex-wrap:wrap;align-items:stretch;background:{t['under']};color:{t['text']};font-family:{FONT};-webkit-font-smoothing:antialiased">
{side}
<main style="flex:999 1 480px;min-width:0;background:{t['surface']};display:flex;flex-direction:column">{center}</main>
{right}
</div>'''

def h1(t, text, sub=''):
    s = f'<p style="margin:0;font-size:14px;line-height:20px;color:{t["sec"]}">{sub}</p>' if sub else ''
    return f'<div style="display:flex;flex-direction:column;gap:4px"><h1 style="margin:0;font-size:20px;line-height:28px;font-weight:600">{text}</h1>{s}</div>'

def card(t, inner, extra=''):
    return f'<div style="border:1px solid {t["line"]};border-radius:12px;background:{t["raised"]};{extra}">{inner}</div>'

def toggle(t, on, label):
    bg = t['fill'] if on else t['lines']
    x = 16 if on else 2
    return f'<button type="button" role="switch" aria-checked="{"true" if on else "false"}" aria-label="{label}" style="position:relative;width:34px;height:20px;border-radius:999px;border:0;background:{bg};flex:0 0 auto"><span aria-hidden="true" style="position:absolute;top:2px;left:{x}px;width:16px;height:16px;border-radius:999px;background:#fff"></span></button>'

def select(t, label, value, w='100%'):
    return f'<label style="display:flex;flex-direction:column;gap:6px;font-size:13px;color:{t["sec"]};width:{w}">{label}<span style="height:32px;box-sizing:border-box;padding:0 10px;border-radius:6px;border:1px solid {t["lines"]};background:{t["raised"]};color:{t["text"]};font-size:14px;display:flex;align-items:center;justify-content:space-between">{value}{ic(I["chevd"],14)}</span></label>'

def field(t, label, value, mono=False, ph=False):
    ff = MONO if mono else 'inherit'
    col = t['muted'] if ph else t['text']
    return f'<label style="display:flex;flex-direction:column;gap:6px;font-size:13px;color:{t["sec"]}">{label}<span style="height:32px;box-sizing:border-box;padding:0 10px;border-radius:6px;border:1px solid {t["lines"]};background:{t["raised"]};color:{col};font-family:{ff};font-size:{13 if mono else 14}px;display:flex;align-items:center">{value}</span></label>'

# ================= 7 Board =================
def board(t):
    def bcard(proj, kind, title, detail, meta, unread=False, extra=''):
        u = f'<span aria-label="unread" style="width:6px;height:6px;border-radius:999px;background:{t["atext"]}"></span>' if unread else ''
        return f'''<a href="Task.dc.html" style="display:flex;flex-direction:column;gap:6px;padding:12px;border-radius:8px;border:1px solid {t['line']};background:{t['raised']};text-decoration:none;color:{t['text']}">
  <span style="display:flex;align-items:center;gap:6px;font-size:12px;color:{t['muted']}">{ic(I['folder'],12)}{proj}<span style="flex:1"></span>{u}</span>
  <span style="display:flex;gap:8px;align-items:flex-start"><span style="padding-top:3px">{mark(t,kind)}</span><span style="font-size:13px;font-weight:500;line-height:20px">{title}</span></span>
  <span style="font-size:13px;color:{t['sec']};line-height:20px">{detail}</span>
  <span style="font-size:12px;color:{t['muted']};display:flex;align-items:center;gap:6px">{extra}{meta}</span>
</a>'''
    def col(title, kind, n, cards):
        cnt = f' {n}' if n else ''
        return f'''<section aria-label="{title}" style="flex:1 1 240px;min-width:0;display:flex;flex-direction:column;gap:8px">
  {micro(t, (mark(t,kind,6) if kind=='needs' else mark(t,kind)) + title + cnt, ';padding:0 4px 4px')}
  {''.join(cards)}
</section>'''
    filt = ''.join(f'<button type="button" aria-pressed="{"true" if i==0 else "false"}" style="height:28px;padding:0 10px;border-radius:999px;border:1px solid {t["line"] if i else "transparent"};background:{t["sel"] if i==0 else "transparent"};color:{t["text"] if i==0 else t["sec"]};font:inherit;font-size:13px">{l}</button>' for i,l in enumerate(['All projects','Warpcore','Synapse','Unicron']))
    game = f'<span style="color:{t["sec"]}" title="Paused while the desktop games">{ic(I["gamepad"],12)}</span>'
    center = header(t, ['Board'], right=btn(t, 'New task', True, True)) + f'''
<div style="padding:20px 24px;display:flex;flex-direction:column;gap:18px;flex:1 1 auto">
  <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">{filt}<span style="flex:1"></span><span style="font-size:12px;color:{t['muted']}">Newest first</span></div>
  <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start">
    {col('Needs you','needs',2,[bcard('Warpcore','needs','Project page by attention','Ready to check: 6 files, tests pass.','Claude Code · home server · 12 min',True), bcard('Synapse','needs','Windows sign-in helper','Asks: keep the old token file for a week?','Codex · this Mac · 40 min')])}
    {col('Working','work',3,[bcard('Warpcore','work','Back up before each deploy','Step 2 of 4: adding the backup call.','Claude Code · home server · now'), bcard('Warpcore','work','Name task rows by project','Step 1 of 3: reading the Board.','Codex · this Mac · 2 min'), bcard('Synapse','idle','Settings writers keep the file','Paused while the desktop games. It goes on when the game ends.','Claude Code · desktop GPU · 1 h', extra=game)])}
    {col('Done today','done',None,[bcard('Unicron','done','Radius scale tokens','Changes applied. 3 files.','Claude Code · home server · 3 h'), bcard('Warpcore','fail','Deploy dry run','Stopped: the gateway didn’t answer in 60 s.','Claude Code · home server · 5 h')])}
  </div>
</div>'''
    return shell(t, sidebar(t, 'board'), center)

# ================= 8 Task detail with Changes =================
def task(t):
    steps = [('done','Read the Board and the project page'),('done','Group tasks by attention'),('done','Show waiting first, at most 4 per group'),('needs','Your review')]
    plan = ''.join(f'<li style="display:flex;align-items:center;gap:10px;font-size:13px;line-height:20px;color:{t["text"] if k!="done" else t["sec"]}">{mark(t,k)}{s}</li>' for k,s in steps)
    center = header(t, ['Projects','Warpcore','Project page by attention'], right=iconbtn(t,'more','More for this task') + iconbtn(t,'panel','Hide changes (⌘.)', extra=t['sel'], pressed='true'), chip=chip(t,'needs','Needs you')) + f'''
<div style="flex:1 1 auto;width:100%;max-width:760px;margin:0 auto;box-sizing:border-box;padding:24px;display:flex;flex-direction:column;gap:20px">
  <div style="display:flex;flex-direction:column;gap:8px">
    <h1 style="margin:0;font-size:20px;line-height:28px;font-weight:600">Project page by attention</h1>
    <div style="display:flex;gap:14px;flex-wrap:wrap;font-size:12px;color:{t['muted']}"><span style="display:flex;align-items:center;gap:6px">{ic(I['cpu'],12)}Claude Code · home server</span><span style="display:flex;align-items:center;gap:6px">{ic(I['branch'],12)}snds/warpcore · main</span><span style="display:flex;align-items:center;gap:6px">{ic(I['coin'],12)}$0.42 of $2</span><span>12 min</span></div>
  </div>
  <section aria-labelledby="plan" style="display:flex;flex-direction:column;gap:10px">{micro(t,'Plan')}<ol style="list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px">{plan}</ol></section>
  <button type="button" aria-expanded="false" style="align-self:flex-start;height:28px;padding:0 10px 0 6px;border-radius:6px;border:0;background:{t['hover']};color:{t['sec']};font:inherit;font-size:13px;display:flex;align-items:center;gap:6px">{ic(I['chev'],14)}Show 23 steps</button>
  <div style="font-size:15px;line-height:24px;display:flex;flex-direction:column;gap:10px">
    <p style="margin:0">Done. The project page now groups tasks into waiting, working and done, waiting first. Each group shows up to 4 and a “Show all” link. Tests pass, and I added two for the grouping.</p>
    <p style="margin:0;color:{t['sec']}">One thing to check: a project with no tasks shows a short line instead of three empty groups.</p>
  </div>
  <div style="border:1px solid {t['lines']};border-radius:12px;background:{t['raised']};padding:14px;display:flex;flex-direction:column;gap:12px">
    <div style="display:flex;align-items:center;gap:8px;font-size:14px">{mark(t,'needs')}<span style="flex:1">6 files changed</span><span style="font-family:{MONO};font-size:12px"><span style="color:{t['done']}">+184</span> <span style="color:{t['fail']}">−37</span></span></div>
    <p style="margin:0;font-size:13px;color:{t['sec']}">Approving applies the changes.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap">{btn(t,'Approve',True,True)}{btn(t,'Open pull request',small=True)}{btn(t,'Reject',small=True)}</div>
  </div>
</div>
<form style="width:100%;max-width:760px;margin:0 auto;box-sizing:border-box;padding:0 24px 20px"><div style="border:1px solid {t['lines']};border-radius:16px;background:{t['raised']};padding:10px 10px 10px 16px;display:flex;align-items:center;gap:8px"><label for="tk" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Reply to the task</label><input id="tk" placeholder="Reply, or ask for a change" style="flex:1 1 auto;min-width:0;border:0;outline:0;background:transparent;color:{t['text']};font:inherit;font-size:15px"><button type="button" aria-label="Send" style="width:32px;height:32px;border-radius:999px;border:0;background:{t['fill']};color:#fff;display:flex;align-items:center;justify-content:center">{ic(I['up'])}</button></div></form>'''
    files = [('apps/web/src/projects/project-panel.tsx','+112','−0',True),('apps/web/src/projects/group-tasks.ts','+41','−0',False),('apps/web/src/tasks/task-row.tsx','+9','−22',False),('apps/web/src/shell/navigation.tsx','+14','−11',False),('apps/web/src/projects/group-tasks.test.ts','+8','−0',False),('apps/web/src/tasks/tasks-place.tsx','+0','−4',False)]
    fl = ''.join(f'<a href="#" style="display:flex;align-items:center;gap:8px;height:30px;padding:0 10px;border-radius:6px;background:{t["sel"] if cur else "transparent"};text-decoration:none;color:{t["text"]};font-size:12px"><span style="flex:1 1 auto;min-width:0;font-family:{MONO};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;direction:rtl;text-align:left">{f}</span><span style="font-family:{MONO};color:{t["done"]}">{a}</span><span style="font-family:{MONO};color:{t["fail"]}">{d}</span></a>' for f,a,d,cur in files)
    add_bg = 'rgba(76,195,138,0.12)' if t is DARK else 'rgba(28,124,77,0.08)'
    def dl(n, code, kind=''):
        bg = add_bg if kind == '+' else 'transparent'
        sign = f'<span style="color:{t["done"]}">+</span>' if kind=='+' else ' '
        return f'<div style="display:flex;background:{bg}"><span style="width:36px;flex:0 0 auto;text-align:right;padding-right:8px;color:{t["muted"]}">{n}</span><span style="width:14px;flex:0 0 auto">{sign}</span><span style="white-space:pre;overflow:hidden">{code.replace("&","&amp;").replace("<","&lt;").replace(">","&gt;")}</span></div>'
    diff = ''.join([dl(18,'export function ProjectPanel({ project }) {'), dl(19,'  const groups = groupTasks(project.tasks);','+'), dl(20,'  const waiting = groups.waiting.slice(0, 4);','+'), dl(21,'  return (','+'), dl(22,'    <Panel tabs={PROJECT_TABS}>','+'), dl(23,'      <TaskGroup label="Needs you"','+')])
    comment = f'''<div style="margin:6px 8px 6px 58px;border:1px solid {t['lines']};border-radius:8px;background:{t['pop']};padding:10px;display:flex;flex-direction:column;gap:8px;font-family:{FONT}">
  <span style="font-size:12px;color:{t['muted']}">Comment on line 20</span>
  <span style="font-size:13px;line-height:20px;color:{t['text']}">Make 4 a setting on the project, not a constant.</span>
  <div style="display:flex;gap:6px">{btn(t,'Send to the task',True,True)}{btn(t,'Cancel',small=True)}</div>
</div>'''
    body = f'''<div style="padding:8px;border-bottom:1px solid {t['line']};display:flex;flex-direction:column;gap:2px">{fl}</div>
<div style="padding:10px 0;font-family:{MONO};font-size:12px;line-height:20px;color:{t['text']};overflow:hidden">
  <div style="padding:0 12px 8px;font-size:12px;color:{t['muted']}">project-panel.tsx</div>
  {diff}{comment}{dl(24,'        tasks={waiting} more={groups.waiting.length - 4} />','+')}
</div>'''
    right = panel(t, ['Changes','Files','Plan'], 'Changes', body, width='460px', maxw='560px', label='Task panel')
    return shell(t, sidebar(t, '', 'Warpcore', 'Project page by attention'), center, right)

# ================= 9 New task (dialog) =================
def newtask(t):
    rw = ''.join(f'<button type="button" aria-pressed="{"true" if i==0 else "false"}" style="flex:1 1 140px;display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:10px 12px;border-radius:8px;border:1px solid {t["atext"] if i==0 else t["lines"]};background:{t["asoft"] if i==0 else "transparent"};color:{t["text"]};font:inherit;text-align:left"><span style="font-size:13px;font-weight:500">{a}</span><span style="font-size:12px;color:{t["muted"]}">{b}</span></button>' for i,(a,b) in enumerate([('Home server','Claude Code · coding'),('This Mac','Codex · your files'),('Desktop GPU','Claude Code · local, free')]))
    src = ''.join(f'<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-top:1px solid {t["line"]}"><span style="flex:1 1 auto;display:flex;flex-direction:column"><span style="font-size:13px">{a}</span><span style="font-size:12px;color:{t["muted"]}">{b}</span></span>{toggle(t,on,a)}</div>' for a,b,on in [('npm registry','Read only','true'=='true'),('GitHub: snds','Read only · git fetch',True),('Company registry','Read only',False)])
    dialog = f'''<div role="dialog" aria-modal="true" aria-labelledby="nt" style="width:560px;max-width:calc(100% - 32px);box-sizing:border-box;background:{t['pop']};border:1px solid {t['line']};border-radius:12px;box-shadow:0 16px 48px rgba(0,0,0,{0.44 if t is DARK else 0.16}), 0 2px 6px rgba(0,0,0,0.2);display:flex;flex-direction:column">
  <div style="display:flex;align-items:center;padding:16px 16px 8px 20px"><h2 id="nt" style="margin:0;flex:1;font-size:15px;font-weight:600">New task</h2>{iconbtn(t,'x','Close')}</div>
  <div style="padding:4px 20px 16px;display:flex;flex-direction:column;gap:16px">
    <label style="display:flex;flex-direction:column;gap:6px;font-size:13px;color:{t['sec']}">What should it do?<span style="min-height:72px;box-sizing:border-box;padding:8px 10px;border-radius:8px;border:1px solid {t['atext']};box-shadow:0 0 0 3px {t['asoft']};background:{t['raised']};color:{t['text']};font-size:14px;line-height:20px">Make the project page’s waiting count link to the Board, filtered to this project.</span></label>
    <div style="display:flex;gap:12px;flex-wrap:wrap">{select(t,'Project','Warpcore','calc(50% - 6px)')}{select(t,'Repo and branch','snds/warpcore · main','calc(50% - 6px)')}</div>
    <div style="display:flex;flex-direction:column;gap:8px"><span style="font-size:13px;color:{t['sec']}">Runs with</span><div style="display:flex;gap:8px;flex-wrap:wrap">{rw}</div></div>
    <div style="display:flex;flex-direction:column"><div style="display:flex;align-items:baseline;justify-content:space-between;padding-bottom:6px"><span style="font-size:13px;color:{t['sec']}">Download sources</span><span style="font-size:12px;color:{t['muted']}">Reads only. Nothing is uploaded.</span></div>{src}</div>
    <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;padding-top:4px;border-top:1px solid {t['line']}"><span style="flex:1 1 200px;display:flex;align-items:center;gap:10px;font-size:13px;padding-top:12px">{toggle(t,True,'Ask before merge')}Ask before merge</span><span style="font-size:13px;color:{t['sec']};padding-top:12px">Cap $2.00 for this task</span></div>
  </div>
  <div style="display:flex;justify-content:flex-end;gap:8px;padding:12px 16px;border-top:1px solid {t['line']}">{btn(t,'Cancel')}{btn(t,'Start task',True)}</div>
</div>'''
    return f'''<div style="min-height:900px;position:relative;display:flex;align-items:center;justify-content:center;background:{t['surface']};color:{t['text']};font-family:{FONT};-webkit-font-smoothing:antialiased">
  <div aria-hidden="true" style="position:absolute;inset:0;background:{t['under']};opacity:0.6"></div>
  <div aria-hidden="true" style="position:absolute;inset:0;background:rgba(0,0,0,{0.5 if t is DARK else 0.24})"></div>
  <div style="position:relative;width:100%;display:flex;justify-content:center;padding:40px 0">{dialog}</div>
</div>'''

# ================= 10 Doc open, with comments =================
def doc(t):
    center = header(t, ['Projects','Warpcore','Files','deploy.md'], right=f'<span style="display:flex;align-items:center;gap:6px;font-size:12px;color:{t["muted"]};margin-right:6px"><span style="width:20px;height:20px;border-radius:999px;background:{t["fill"]};color:#fff;font-size:10px;font-weight:600;display:flex;align-items:center;justify-content:center">C</span>Claude is editing</span>' + iconbtn(t,'more','More for this file') + iconbtn(t,'panel','Hide comments (⌘.)', extra=t['sel'], pressed='true'), chip=chip(t,'done','Saved')) + f'''
<article style="flex:1 1 auto;width:100%;max-width:720px;margin:0 auto;box-sizing:border-box;padding:40px 24px;display:flex;flex-direction:column;gap:14px;font-size:15px;line-height:26px">
  <h1 style="margin:0 0 4px;font-size:24px;line-height:32px;font-weight:600">Deploy notes</h1>
  <p style="margin:0;color:{t['sec']}">How Warpcore goes live on the home server, and what to check after.</p>
  <h2 style="margin:12px 0 0;font-size:17px;line-height:24px;font-weight:600">Before a deploy</h2>
  <ol style="margin:0;padding-left:22px"><li><span style="background:{t['asoft']};border-bottom:2px solid {t['atext']}">Back up the database and the brain volume.</span></li><li>Check CI is green on <code style="font-family:{MONO};font-size:13px;background:{t['hover']};border-radius:4px;padding:1px 5px">main</code>.</li><li>Pull on the server, then rebuild.</li></ol>
  <pre style="margin:0;font-family:{MONO};font-size:13px;line-height:20px;background:{t['hover']};border-radius:8px;padding:12px 14px;color:{t['text']};white-space:pre-wrap">git pull
docker compose -f deploy/compose.yaml up -d --build</pre>
  <h2 style="margin:12px 0 0;font-size:17px;line-height:24px;font-weight:600">After</h2>
  <p style="margin:0">Open the app on a phone and a desktop. Start a small task on the coding alias. <span style="background:{'rgba(240,180,41,0.16)' if t is DARK else 'rgba(154,103,0,0.10)'}">LiteLLM takes about a minute to start</span>, so wait before the first task.</p>
</article>'''
    def cm(who, init, when, text, mine=False, replies=''):
        return f'''<div style="padding:12px;border-radius:8px;border:1px solid {t['line']};display:flex;flex-direction:column;gap:8px">
  <div style="display:flex;align-items:center;gap:8px"><span aria-hidden="true" style="width:20px;height:20px;border-radius:999px;background:{t['fill'] if not mine else t['sel']};color:{'#fff' if not mine else t['text']};font-size:10px;font-weight:600;display:flex;align-items:center;justify-content:center">{init}</span><span style="font-size:13px;font-weight:500">{who}</span><span style="font-size:12px;color:{t['muted']}">{when}</span></div>
  <p style="margin:0;font-size:13px;line-height:20px;color:{t['text']}">{text}</p>{replies}
</div>'''
    body = f'''<div style="padding:12px;display:flex;flex-direction:column;gap:10px">
  {micro(t,'Open 2',';padding:0 4px')}
  <div style="font-size:12px;color:{t['muted']};padding:0 4px">On “Back up the database and the brain volume.”</div>
  {cm('Sean','S','11:42','Add how long a backup takes, so I know when to worry.',True, f'<div style="margin-left:28px;padding-top:8px;border-top:1px solid {t["line"]};font-size:13px;line-height:20px;color:{t["sec"]}"><b style="color:{t["text"]};font-weight:500">Claude</b> About 40 s today. I’ll add it with a note that it grows with the brain volume.</div>')}
  <div style="font-size:12px;color:{t['muted']};padding:4px 4px 0">On “LiteLLM takes about a minute…”</div>
  {cm('Claude','C','11:50','Proposed: replace “wait” with the health check command, so nobody guesses.')}
  <div style="display:flex;gap:6px;padding-left:4px">{btn(t,'Accept',True,True)}{btn(t,'Dismiss',small=True)}</div>
</div>'''
    right = panel(t, ['Comments','Outline','History'], 'Comments', body, label='File panel')
    return shell(t, sidebar(t, '', 'Warpcore'), center, right)

# ================= 11 Notes =================
def notes(t):
    tree = [('Warpcore',0,False,True),('Next step',1,False,False),('Decisions',1,True,False),('Open questions',1,False,False),('Deploy',1,False,False),('Synapse',0,False,True),('Unicron',0,False,True)]
    tr = ''.join(f'<a href="#" style="display:flex;align-items:center;gap:8px;height:30px;padding:0 10px 0 {10+ind*16}px;border-radius:6px;background:{t["sel"] if cur else "transparent"};text-decoration:none;color:{t["text"] if cur else t["sec"]};font-size:13px;font-weight:{500 if cur else 400}">{ic(I["folder"] if fold else I["note"],14)}{n}</a>' for n,ind,cur,fold in tree)
    old_bg = 'rgba(242,119,122,0.12)' if t is DARK else 'rgba(196,43,47,0.08)'
    new_bg = 'rgba(76,195,138,0.12)' if t is DARK else 'rgba(28,124,77,0.08)'
    center = header(t, ['Notes','Warpcore','Decisions'], right=iconbtn(t,'more','More for this note')) + f'''
<div style="flex:1 1 auto;display:flex;flex-wrap:wrap">
  <nav aria-label="Notes" style="flex:0 0 220px;box-sizing:border-box;padding:12px 8px;border-right:1px solid {t['line']};display:flex;flex-direction:column;gap:2px">{tr}</nav>
  <article style="flex:999 1 420px;min-width:0;max-width:720px;box-sizing:border-box;padding:32px 32px;display:flex;flex-direction:column;gap:14px">
    <div style="border:1px solid {t['lines']};border-radius:12px;background:{t['raised']};padding:14px;display:flex;flex-direction:column;gap:10px">
      <div style="display:flex;align-items:center;gap:8px;font-size:13px">{mark(t,'needs')}<span style="flex:1">Proposed from the project chat, 11:40</span></div>
      <div style="font-size:14px;line-height:22px;border-radius:6px;overflow:hidden"><div style="background:{old_bg};padding:4px 10px;text-decoration:line-through;color:{t['sec']}">Deploys run straight from main.</div><div style="background:{new_bg};padding:4px 10px">Deploys back up the database and brain volume first, then run from main.</div></div>
      <div style="display:flex;gap:8px">{btn(t,'Accept',True,True)}{btn(t,'Edit',small=True)}{btn(t,'Dismiss',small=True)}</div>
    </div>
    <h1 style="margin:8px 0 0;font-size:24px;line-height:32px;font-weight:600">Decisions</h1>
    <ul style="margin:0;padding-left:20px;font-size:15px;line-height:26px;display:flex;flex-direction:column;gap:6px">
      <li>Projects are the root. <span style="font-size:12px;color:{t['muted']}">21 Nov</span></li>
      <li>Notes start as Synapse’s blank workspace. <span style="font-size:12px;color:{t['muted']}">21 Nov</span></li>
      <li>Summaries and titles ask for no thinking. <span style="font-size:12px;color:{t['muted']}">22 Nov</span></li>
    </ul>
    <p style="margin:8px 0 0;font-size:13px;color:{t['muted']}">Cited in 4 replies. Last read by a chat 12 min ago.</p>
  </article>
</div>'''
    return shell(t, sidebar(t, '', None), center)

# ================= 12 Search =================
def search(t):
    def grp(title, rows):
        r = ''.join(f'<a href="#" style="display:flex;align-items:center;gap:10px;height:36px;padding:0 10px;border-radius:6px;background:{t["sel"] if i==0 and title=="Projects" else "transparent"};text-decoration:none;color:{t["text"]};font-size:14px"><span style="color:{t["sec"]}">{ic(I[icn])}</span><span style="flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{a}</span><span style="font-size:12px;color:{t["muted"]}">{b}</span></a>' for i,(icn,a,b) in enumerate(rows))
        return f'<div style="display:flex;flex-direction:column;gap:2px">{micro(t,title,";padding:8px 10px 4px")}{r}</div>'
    pal = f'''<div role="dialog" aria-label="Search" style="width:640px;max-width:calc(100% - 32px);background:{t['pop']};border:1px solid {t['line']};border-radius:12px;box-shadow:0 16px 48px rgba(0,0,0,{0.44 if t is DARK else 0.16}), 0 2px 6px rgba(0,0,0,0.2);overflow:hidden">
  <div style="display:flex;align-items:center;gap:10px;height:52px;padding:0 16px;border-bottom:1px solid {t['line']}"><span style="color:{t['sec']}">{ic(I['search'],18)}</span><label for="q" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Search</label><input id="q" value="deploy" style="flex:1;border:0;outline:0;background:transparent;color:{t['text']};font:inherit;font-size:16px"><kbd style="font-family:{FONT};font-size:12px;padding:2px 6px;border-radius:4px;border:1px solid {t['lines']};color:{t['muted']}">esc</kbd></div>
  <div style="padding:6px;display:flex;flex-direction:column">
    {grp('Projects',[('folder','Warpcore','Project')])}
    {grp('Tasks',[('task','Back up before each deploy','Warpcore · working'),('task','Deploy dry run','Warpcore · failed')])}
    {grp('Notes and files',[('note','Deploy notes','Warpcore / Files'),('note','Decisions: “Deploys back up first”','Warpcore / Notes')])}
    {grp('Conversations',[('chat','Deploy notes','11:40')])}
    {grp('Actions',[('plus','New task in Warpcore','⌘⇧N'),('sun','Switch to light','')])}
  </div>
  <div style="display:flex;gap:16px;padding:8px 16px;border-top:1px solid {t['line']};font-size:12px;color:{t['muted']}"><span>↑↓ to move</span><span>↵ to open</span><span>⌘↵ open beside</span></div>
</div>'''
    return f'''<div style="min-height:900px;position:relative;background:{t['surface']};color:{t['text']};font-family:{FONT};-webkit-font-smoothing:antialiased">
  <div aria-hidden="true" style="position:absolute;inset:0;background:rgba(0,0,0,{0.5 if t is DARK else 0.24})"></div>
  <div style="position:relative;display:flex;justify-content:center;padding-top:120px">{pal}</div>
</div>'''

# ================= 13 Settings: Models =================
def settings_nav(t, cur):
    items = [('sun','Appearance'),('cpu','Models'),('shield','Download sources'),('coin','Spend and caps'),('bell','Notifications'),('refresh','Server updates'),('info','About')]
    return f'<nav aria-label="Settings" style="flex:0 0 220px;box-sizing:border-box;padding:16px 8px;border-right:1px solid {t["line"]};display:flex;flex-direction:column;gap:2px">' + ''.join(side_row(t, i, l, l == cur) for i, l in items) + '</nav>'

def settings(t):
    def prov(name, status, detail, on=True, kind='done'):
        return f'<div style="display:flex;align-items:center;gap:12px;padding:12px 16px;border-top:1px solid {t["line"]}"><span style="flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px"><span style="font-size:14px;font-weight:500;display:flex;align-items:center;gap:8px">{name}<span style="display:flex;align-items:center;gap:6px;font-size:12px;font-weight:400;color:{t["sec"]}">{mark(t,kind)}{status}</span></span><span style="font-size:13px;color:{t["muted"]}">{detail}</span></span>{btn(t,"Manage",small=True)}</div>'
    aliases = ''.join(f'<div style="display:flex;align-items:center;gap:12px;padding:10px 16px;border-top:1px solid {t["line"]};font-size:13px"><span style="width:110px;font-weight:500">{a}</span><span style="flex:1 1 auto;color:{t["sec"]};font-family:{MONO};font-size:12px">{b}</span><span style="color:{t["muted"]};font-size:12px">{c}</span></div>' for a,b,c in [('general','qwen3.8-27b → gemini-3.8-flash','Free first'),('coding','qwen3-coder:30b → qwen3-coder','Local first'),('strongest','claude-opus','Paid')])
    center = header(t, ['Settings','Models']) + f'''
<div style="flex:1 1 auto;display:flex;flex-wrap:wrap">
  {settings_nav(t,'Models')}
  <div style="flex:999 1 480px;min-width:0;max-width:760px;box-sizing:border-box;padding:28px 32px;display:flex;flex-direction:column;gap:24px">
    {h1(t,'Models','Where answers come from. Tasks never use a provider that may train on prompts.')}
    <section aria-labelledby="pv">{card(t, f'<div style="display:flex;align-items:center;padding:12px 16px"><h2 id="pv" style="margin:0;flex:1;font-size:15px;font-weight:600">Providers</h2>{btn(t,"Add endpoint",small=True)}</div>' + prov('Desktop GPU (Ollama)','Connected','qwen3-coder:30b, qwen3.8-27b · local, free') + prov('OpenRouter','Connected','Paid fallback · daily cap $10') + prov('Google AI Studio','Rate-limited','Free · gemini-3.8-flash', kind='needs') + prov('Groq (mine)','Not connected','Add a key to use it', kind='idle'))}</section>
    <section aria-labelledby="al">{card(t, f'<div style="padding:12px 16px"><h2 id="al" style="margin:0;font-size:15px;font-weight:600">Aliases</h2><p style="margin:4px 0 0;font-size:13px;color:{t["muted"]}">Chats and tasks pick an alias. Each tries its models in order.</p></div>' + aliases)}</section>
  </div>
</div>'''
    return shell(t, sidebar(t, 'settings'), center)

# ================= 14 Spend =================
def spend(t):
    bars = [3,5,2,8,4,6,12,7,5,9,4,3,6,10]
    mx = max(bars)
    bh = ''.join(f'<span title="${b/10:.2f}" style="flex:1 1 0;height:{int(100*b/mx)}%;background:{t["fill"] if i==len(bars)-1 else t["lines"]};border-radius:3px 3px 0 0"></span>' for i,b in enumerate(bars))
    def row(name, amt, pct, kind='done'):
        return f'<div style="display:flex;align-items:center;gap:12px;padding:10px 16px;border-top:1px solid {t["line"]};font-size:13px"><span style="flex:0 0 140px;display:flex;align-items:center;gap:8px">{ic(I["folder"],14)}{name}</span><span style="flex:1 1 auto;height:6px;border-radius:999px;background:{t["hover"]};overflow:hidden"><span style="display:block;width:{pct}%;height:100%;background:{t["sec"]};border-radius:999px"></span></span><span style="width:56px;text-align:right">{amt}</span></div>'
    center = header(t, ['Settings','Spend and caps']) + f'''
<div style="flex:1 1 auto;display:flex;flex-wrap:wrap">
  {settings_nav(t,'Spend and caps')}
  <div style="flex:999 1 480px;min-width:0;max-width:760px;box-sizing:border-box;padding:28px 32px;display:flex;flex-direction:column;gap:24px">
    {h1(t,'Spend and caps','Local models are free. Caps stop paid models, not your work.')}
    <div style="display:flex;gap:12px;flex-wrap:wrap">
      {card(t, f'<span style="font-size:13px;color:{t["sec"]}">Today</span><span style="font-size:24px;line-height:32px;font-weight:600">$1.20</span><span style="font-size:12px;color:{t["muted"]}">of $10 daily cap</span><span style="height:6px;border-radius:999px;background:{t["hover"]};overflow:hidden;margin-top:4px"><span style="display:block;width:12%;height:100%;background:{t["fill"]}"></span></span>', 'flex:1 1 200px;padding:16px;display:flex;flex-direction:column;gap:2px')}
      {card(t, f'<span style="font-size:13px;color:{t["sec"]}">This month</span><span style="font-size:24px;line-height:32px;font-weight:600">$18.40</span><span style="font-size:12px;color:{t["muted"]}">71% of calls ran locally, for $0</span>', 'flex:1 1 200px;padding:16px;display:flex;flex-direction:column;gap:2px')}
    </div>
    {card(t, f'<div style="padding:12px 16px 0;display:flex;align-items:baseline;justify-content:space-between"><h2 style="margin:0;font-size:15px;font-weight:600">Last 14 days</h2><span style="font-size:12px;color:{t["muted"]}">Peak $1.20</span></div><div style="height:96px;display:flex;align-items:flex-end;gap:6px;padding:12px 16px 16px" role="img" aria-label="Daily spend for the last 14 days, highest today at $1.20">{bh}</div>')}
    {card(t, f'<div style="padding:12px 16px"><h2 style="margin:0;font-size:15px;font-weight:600">By project, this month</h2></div>' + row('Warpcore','$11.20',61) + row('Synapse','$5.10',28) + row('Unicron','$2.10',11))}
    {card(t, f'<div style="padding:12px 16px"><h2 style="margin:0;font-size:15px;font-weight:600">Caps</h2><p style="margin:4px 0 0;font-size:13px;color:{t["muted"]}">From $0 to $10, in whole cents.</p></div>' + ''.join(f'<div style="display:flex;align-items:center;gap:12px;padding:10px 16px;border-top:1px solid {t["line"]};font-size:13px"><span style="flex:1 1 auto;display:flex;flex-direction:column"><span>{a}</span><span style="font-size:12px;color:{t["muted"]}">{b}</span></span><span style="width:90px;height:32px;box-sizing:border-box;padding:0 10px;border-radius:6px;border:1px solid {t["lines"]};display:flex;align-items:center">{c}</span></div>' for a,b,c in [('Daily cap','Stops at the cap.','$10.00'),('Per task','A task asks before going over.','$2.00')]))}
  </div>
</div>'''
    return shell(t, sidebar(t, 'settings'), center)

# ================= 15 Conversation (light, plain chat) =================
def conversation(t):
    center = header(t, ['Conversations','Tile grout colors'], right=f'<button type="button" style="height:28px;padding:0 10px;border-radius:6px;border:1px solid {t["lines"]};background:transparent;color:{t["text"]};font:inherit;font-size:13px;display:flex;align-items:center;gap:6px">{ic(I["folder"],14)}Move to a project</button>' + iconbtn(t,'more','More for this chat')) + f'''
<div style="flex:1 1 auto;width:100%;max-width:760px;margin:0 auto;box-sizing:border-box;padding:28px 24px 16px;display:flex;flex-direction:column;gap:22px">
  <div style="align-self:flex-end;max-width:520px;background:{t['asoft']};border-radius:16px;padding:10px 14px;font-size:15px;line-height:24px">Grout for white hex tiles in a small bathroom: light grey or white?</div>
  <div style="font-size:15px;line-height:24px;display:flex;flex-direction:column;gap:12px">
    <p style="margin:0">Light grey, for a small bathroom that gets daily use. White grout looks crisp on day one but shows every mark within months.</p>
    <ul style="margin:0;padding-left:20px;display:flex;flex-direction:column;gap:6px"><li><b style="font-weight:600">Light grey</b> hides wear and still reads as clean. It outlines each hex softly.</li><li><b style="font-weight:600">White</b> makes the floor one calm surface. Seal it, and plan to re-seal yearly.</li><li><b style="font-weight:600">Epoxy grout</b> in either color resists stains, but it’s harder to work with.</li></ul>
  </div>
  <div style="display:flex;gap:4px;color:{t['muted']}">{iconbtn(t,'refresh','Try again')}{iconbtn(t,'link','Copy link')}<span style="font-size:12px;align-self:center;margin-left:6px">general · free · 2.1 s</span></div>
</div>
{composer(t)}'''
    return shell(t, sidebar(t, 'conv'), center)

# ================= 16 Panel tabs =================
def panel_tabs():
    t = DARK
    def frame(cur, body):
        return f'<div style="flex:0 0 380px;height:820px;display:flex;border:1px solid {t["line"]};border-radius:12px;overflow:hidden">{panel(t,["Overview","Tasks","Files","Pull requests","Linked"],cur,body,width="380px",maxw="380px",label="Project panel")}</div>'
    tasks_b = f'''<div style="padding:10px;display:flex;flex-direction:column;gap:4px">
  <div style="display:flex;gap:6px;padding:0 4px 8px">{''.join(f'<button type="button" aria-pressed="{"true" if i==0 else "false"}" style="height:26px;padding:0 9px;border-radius:999px;border:1px solid {t["line"] if i else "transparent"};background:{t["sel"] if i==0 else "transparent"};color:{t["text"] if i==0 else t["sec"]};font:inherit;font-size:12px">{l}</button>' for i,l in enumerate(['Open','Done','All']))}</div>
  {micro(t, mark(t,'needs',6)+'Needs you 1', ';padding:0 10px')}
  {task_row(t,'needs','Project page by attention','Ready to check: 6 files, tests pass.','Claude Code · home server · 12 min',True)}
  {micro(t,'Working 2',';padding:10px 10px 0')}
  {task_row(t,'work','Back up before each deploy','Step 2 of 4: adding the backup call.','Claude Code · home server · now')}
  {task_row(t,'work','Name task rows by project','Step 1 of 3: reading the Board.','Codex · this Mac · 2 min')}
  {micro(t,'Failed',';padding:10px 10px 0')}
  {task_row(t,'fail','Deploy dry run','The gateway didn’t answer in 60 s.','Claude Code · home server · 5 h')}
  <div style="padding:8px 4px">{btn(t,'New task',small=True)}</div>
</div>'''
    files = [('folder','notes',''),('note','deploy.md','Edited 11:50'),('note','plan.md','Yesterday'),('file','project-page.png','From a task · 12 min'),('file','spend-report.csv','From a chat · Tue')]
    files_b = f'''<div style="padding:10px;display:flex;flex-direction:column;gap:2px">
  <div style="display:flex;gap:6px;padding:0 4px 8px"><span style="flex:1 1 auto;height:30px;box-sizing:border-box;padding:0 10px;border-radius:6px;border:1px solid {t['lines']};display:flex;align-items:center;gap:8px;color:{t['muted']};font-size:13px">{ic(I['search'],14)}Filter files</span>{iconbtn(t,'plus','New file')}</div>
  {''.join(f'<a href="Doc.dc.html" style="display:flex;align-items:center;gap:10px;height:36px;padding:0 10px;border-radius:6px;text-decoration:none;color:{t["text"]};font-size:13px"><span style="color:{t["sec"]}">{ic(I[i],16)}</span><span style="flex:1">{n}</span><span style="font-size:12px;color:{t["muted"]}">{w}</span></a>' for i,n,w in files)}
  {micro(t,'Outputs',';padding:14px 10px 4px')}
  <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;padding:0 4px">{''.join(f'<a href="#" style="display:flex;flex-direction:column;gap:6px;text-decoration:none;color:{t["text"]};font-size:12px"><span style="height:80px;border-radius:8px;border:1px solid {t["line"]};background:{t["hover"]}"></span>{n}</a>' for n in ['Project page mock','Spend chart'])}</div>
</div>'''
    prs = [('needs','Project page by attention','#31 · checks pass · +184 −37','Review'),('work','Back up before each deploy','#30 · checks running',''),('done','Lite brain on the server','#26 · merged Sat','')]
    prs_b = f'''<div style="padding:10px;display:flex;flex-direction:column;gap:4px">
  {micro(t,'snds/warpcore',';padding:0 10px 6px')}
  {''.join(f'<a href="#" style="display:flex;gap:10px;padding:10px;border-radius:8px;text-decoration:none;color:{t["text"]}"><span style="padding-top:3px">{mark(t,k)}</span><span style="flex:1 1 auto;display:flex;flex-direction:column;gap:2px"><span style="font-size:13px;font-weight:500">{a}</span><span style="font-size:12px;color:{t["muted"]}">{b}</span></span>{btn(t,c,small=True) if c else ""}</a>' for k,a,b,c in prs)}
  <p style="margin:8px 10px 0;font-size:12px;color:{t['muted']}">Merges only happen when you say so.</p>
</div>'''
    linked = [('Unicron','Its design system. Changes land there first.','Uses'),('Synapse','The engine Warpcore talks to.','Uses'),('Workspace','Where the project’s notes live.','Notes')]
    linked_b = f'''<div style="padding:10px;display:flex;flex-direction:column;gap:4px">
  {''.join(f'<a href="#" style="display:flex;gap:10px;padding:10px;border-radius:8px;text-decoration:none;color:{t["text"]}"><span style="color:{t["sec"]};padding-top:1px">{ic(I["folder"])}</span><span style="flex:1 1 auto;display:flex;flex-direction:column;gap:2px"><span style="font-size:13px;font-weight:500">{a}</span><span style="font-size:12px;color:{t["muted"]}">{b}</span></span><span style="height:22px;padding:0 8px;border-radius:999px;border:1px solid {t["line"]};font-size:12px;color:{t["sec"]};display:flex;align-items:center">{c}</span></a>' for a,b,c in linked)}
  <div style="padding:8px 4px">{btn(t,'Link a project',small=True)}</div>
  <p style="margin:4px 10px 0;font-size:12px;color:{t['muted']}">A linked project’s notes can be read by this project’s chats.</p>
</div>'''
    return f'''<div style="width:1680px;min-height:900px;box-sizing:border-box;padding:40px;background:{t['under']};color:{t['text']};font-family:{FONT};-webkit-font-smoothing:antialiased;display:flex;gap:28px">
{frame('Tasks',tasks_b)}{frame('Files',files_b)}{frame('Pull requests',prs_b)}{frame('Linked',linked_b)}
</div>'''

# ================= 17 Notices =================
def notices():
    t = DARK
    def toast(kind, text, action=''):
        a = f'<button type="button" style="height:26px;padding:0 8px;border-radius:6px;border:0;background:transparent;color:{t["atext"]};font:inherit;font-size:13px;font-weight:500">{action}</button>' if action else ''
        return f'<div role="status" style="width:360px;display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:8px;background:{t["pop"]};border:1px solid {t["line"]};box-shadow:{t["shadow"]};font-size:13px">{mark(t,kind)}<span style="flex:1">{text}</span>{a}</div>'
    def banner(icon, title, text, actions, kind=None):
        m = mark(t, kind) if kind else f'<span style="color:{t["sec"]}">{ic(I[icon])}</span>'
        return f'<div role="status" style="display:flex;align-items:center;gap:12px;padding:10px 14px;border-radius:8px;border:1px solid {t["line"]};background:{t["raised"]};font-size:13px;flex-wrap:wrap">{m}<span style="flex:1 1 260px;display:flex;flex-direction:column;gap:2px"><span style="font-weight:500">{title}</span><span style="color:{t["sec"]}">{text}</span></span>{actions}</div>'
    def empty(icon, title, text, action):
        return f'<div style="flex:1 1 300px;border:1px dashed {t["lines"]};border-radius:12px;padding:28px;display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center"><span style="color:{t["muted"]}">{ic(I[icon],24)}</span><span style="font-size:14px;font-weight:500">{title}</span><span style="font-size:13px;color:{t["sec"]};max-width:260px">{text}</span>{action}</div>'
    return f'''<div style="min-height:900px;background:{t['surface']};color:{t['text']};font-family:{FONT};-webkit-font-smoothing:antialiased">
<div style="max-width:1200px;margin:0 auto;padding:40px 32px;box-sizing:border-box;display:flex;flex-direction:column;gap:28px">
  {h1(t,'Notices and empty states','Quiet by default. A notice is a mark and a sentence; only “needs you” earns color.')}
  <section style="display:flex;flex-direction:column;gap:10px">{micro(t,'Banners, at the top of the centre')}
    {banner('gamepad','Paused while the desktop games','1 task waits. It goes on when the game ends.', btn(t,'Move it to the server',small=True))}
    {banner('','Monitor held a task','“Back up before each deploy” tried to delete a volume. Triage opens Claude Desktop, with the prompt filled in.', btn(t,'Triage',True,True)+btn(t,'Go on',small=True), kind='needs')}
    {banner('refresh','A new version is ready','Reload to get it. What you typed here is kept.', btn(t,'Reload',small=True))}
    {banner('wifi','Offline','Showing what’s saved on this device. Sends go when you’re back.', '')}
  </section>
  <section style="display:flex;flex-direction:column;gap:10px">{micro(t,'When agents can’t settle a collision: one ask in Needs you')}
    <p style="margin:0;font-size:13px;line-height:20px;color:{t['sec']};max-width:760px">Agents settle most collisions themselves with claims and leases: one waits or picks up other work, and the session log records it. There is no collision page. You’re asked only for a long block, edits that need a merge decision, a priority call, or a missing approval. Each arrives as one ask, with clear choices.</p>
    <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start">
      <div role="group" aria-labelledby="ask1" style="flex:1 1 520px;max-width:640px;box-sizing:border-box;border:1px solid {t['line']};border-radius:12px;background:{t['raised']};padding:16px;display:flex;flex-direction:column;gap:12px">
        <div style="display:flex;align-items:center;gap:8px;font-size:12px;color:{t['muted']}">{mark(t,'needs')}<span>Needs you · Warpcore · merge decision</span></div>
        <div style="display:flex;flex-direction:column;gap:4px"><span id="ask1" style="font-size:15px;font-weight:600">Two threads changed the same part of task-row.tsx</span><span style="font-size:13px;line-height:20px;color:{t['sec']}">“Project page by attention” groups rows by state. “Name task rows by project” adds the project name to each row. Both edited the row’s title line, and the edits don’t combine on their own.</span></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">{btn(t,'Keep both, merge them',True)}{btn(t,'Keep grouping only')}{btn(t,'Keep project names only')}{btn(t,'Compare')}</div>
        <span style="font-size:12px;color:{t['muted']}">Both threads are paused on this file until you choose. Their other work goes on.</span>
      </div>
      <div style="width:360px;display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:16px;background:{t['pop']};box-shadow:{t['shadow']}">
        <div style="display:flex;gap:10px"><span aria-hidden="true" style="width:28px;height:28px;border-radius:7px;background:{t['fill']};color:#fff;font-size:12px;font-weight:600;display:flex;align-items:center;justify-content:center;flex:0 0 auto">W</span><span style="flex:1;display:flex;flex-direction:column;gap:2px;font-size:13px"><span style="font-weight:600">Warpcore needs approval</span><span style="color:{t['sec']}">“Back up before each deploy” wants to push to main. Warpcore won’t push to main without your OK.</span></span></div>
        <div style="display:flex;gap:8px;padding-left:38px">{btn(t,'Approve',True)}{btn(t,'Not now')}</div>
        <span style="font-size:12px;color:{t['muted']};padding-left:38px">Phone approval, for a missing approval</span>
      </div>
    </div>
  </section>
  <section style="display:flex;flex-direction:column;gap:10px">{micro(t,'Toasts, bottom right, gone after 5 s')}
    <div style="display:flex;gap:12px;flex-wrap:wrap">{toast('done','Changes applied to snds/warpcore.','Open')}{toast('fail','That didn’t go through. Check your connection and try again.','Try again')}{toast('idle','Draft discarded.','Undo')}</div>
  </section>
  <section style="display:flex;flex-direction:column;gap:10px">{micro(t,'Empty states')}
    <div style="display:flex;gap:12px;flex-wrap:wrap">{empty('task','No tasks yet','Ask in the project chat, or start one here.',btn(t,'New task',small=True))}{empty('board','Nothing needs you','Waiting tasks and questions show up here first.','')}{empty('search','No matches for “grout”','Try fewer words, or search all projects.',btn(t,'Search everywhere',small=True))}</div>
  </section>
  <section style="display:flex;flex-direction:column;gap:10px">{micro(t,'Notifications, only for needs you and done')}
    <div style="width:360px;display:flex;gap:10px;padding:12px;border-radius:12px;background:{t['pop']};box-shadow:{t['shadow']}"><span aria-hidden="true" style="width:28px;height:28px;border-radius:7px;background:{t['fill']};color:#fff;font-size:12px;font-weight:600;display:flex;align-items:center;justify-content:center;flex:0 0 auto">W</span><span style="display:flex;flex-direction:column;gap:2px;font-size:13px"><span style="font-weight:600">Warpcore needs you</span><span style="color:{t['sec']}">Project page by attention is ready to check.</span></span></div>
  </section>
</div>
</div>'''

# ================= 18/19 Phone home + drawer =================
def phone_home(t):
    return f'''<div style="width:390px;height:844px;position:relative;overflow:hidden;background:{t['surface']};color:{t['text']};font-family:{FONT};-webkit-font-smoothing:antialiased;display:flex;flex-direction:column">
  <header style="height:52px;margin-top:44px;display:flex;align-items:center;gap:4px;padding:0 8px">
    <button type="button" aria-label="Open menu, 2 need you" style="position:relative;width:44px;height:44px;border-radius:8px;border:0;background:transparent;color:{t['sec']};display:flex;align-items:center;justify-content:center">{ic('<path d="M3.5 6h13M3.5 10h13M3.5 14h13"/>',18)}<span aria-hidden="true" style="position:absolute;top:9px;right:9px;width:7px;height:7px;border-radius:999px;background:{t['needs']};box-shadow:0 0 0 2px {t['surface']}"></span></button>
    <span style="flex:1"></span>
    <button type="button" aria-label="Search" style="width:44px;height:44px;border-radius:8px;border:0;background:transparent;color:{t['sec']};display:flex;align-items:center;justify-content:center">{ic(I['search'],18)}</button>
  </header>
  <div style="padding:12px 16px;display:flex;flex-direction:column;gap:20px;flex:1 1 auto">
    <div style="display:flex;flex-direction:column;gap:4px"><h1 style="margin:0;font-size:24px;line-height:32px;font-weight:600">Good evening, Sean</h1><p style="margin:0;font-size:14px;color:{t['sec']}">2 things need you.</p></div>
    <div style="display:flex;flex-direction:column;gap:8px">{micro(t, mark(t,'needs',6)+'Needs you 2')}
      {''.join(f'<a href="#" style="display:flex;gap:10px;padding:12px;border-radius:12px;border:1px solid {t["line"]};background:{t["raised"]};text-decoration:none;color:{t["text"]}"><span style="padding-top:3px">{mark(t,"needs")}</span><span style="flex:1;display:flex;flex-direction:column;gap:2px"><span style="font-size:12px;color:{t["muted"]}">{p}</span><span style="font-size:14px;font-weight:500">{a}</span><span style="font-size:13px;color:{t["sec"]}">{b}</span></span></a>' for p,a,b in [('Warpcore','Project page by attention','Ready to check: 6 files, tests pass.'),('Synapse','Windows sign-in helper','Asks: keep the old token file for a week?')])}
    </div>
    <div style="display:flex;flex-direction:column;gap:2px">{micro(t,'Projects',';padding-bottom:6px')}
      {''.join(f'<a href="#" style="display:flex;align-items:center;gap:12px;height:48px;padding:0 4px;text-decoration:none;color:{t["text"]};font-size:15px;border-bottom:1px solid {t["line"]}"><span style="color:{t["sec"]}">{ic(I["folder"])}</span><span style="flex:1">{n}</span>{s}</a>' for n,s in [('Warpcore',mark(t,'needs')),('Synapse',mark(t,'work')),('Unicron',''),('Legion','')])}
    </div>
  </div>
  <form style="padding:8px 12px 28px"><div style="border:1px solid {t['lines']};border-radius:16px;background:{t['raised']};padding:8px 8px 8px 14px;display:flex;align-items:center;gap:8px"><label for="ph" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Start something</label><input id="ph" placeholder="Start a conversation" style="flex:1;min-width:0;border:0;outline:0;background:transparent;color:{t['text']};font:inherit;font-size:16px"><button type="button" aria-label="Send" style="width:36px;height:36px;border-radius:999px;border:0;background:{t['fill']};color:#fff;display:flex;align-items:center;justify-content:center">{ic(I['up'])}</button></div></form>
</div>'''

def phone_drawer(t):
    side = sidebar(t, '', 'Warpcore', 'Project chat').replace('flex:0 0 264px', 'flex:0 0 312px').replace('height:32px', 'height:44px')
    return f'''<div style="width:390px;height:844px;position:relative;overflow:hidden;background:{t['surface']};color:{t['text']};font-family:{FONT};-webkit-font-smoothing:antialiased">
  <div aria-hidden="true" style="position:absolute;inset:0;background:rgba(0,0,0,{0.5 if t is DARK else 0.24})"></div>
  <div style="position:absolute;top:0;bottom:0;left:0;width:312px;display:flex;padding-top:44px;background:{t['under']};box-shadow:{t['shadow']};overflow:hidden">{side}</div>
</div>'''

files = {
    'Board.dc.html': ('Board', DARK, board(DARK), 1440, 900, DARK['under']),
    'Task.dc.html': ('A task, with its changes', DARK, task(DARK), 1440, 900, DARK['under']),
    'NewTask.dc.html': ('New task', DARK, newtask(DARK), 1440, 900, DARK['surface']),
    'Doc.dc.html': ('A file, with comments', LIGHT, doc(LIGHT), 1440, 900, LIGHT['under']),
    'Notes.dc.html': ('Notes', DARK, notes(DARK), 1440, 900, DARK['under']),
    'Search.dc.html': ('Search', DARK, search(DARK), 1440, 900, DARK['surface']),
    'Settings.dc.html': ('Settings: models', DARK, settings(DARK), 1440, 900, DARK['under']),
    'Spend.dc.html': ('Spend and caps', LIGHT, spend(LIGHT), 1440, 1000, LIGHT['under']),
    'Conversation.dc.html': ('A conversation', LIGHT, conversation(LIGHT), 1440, 900, LIGHT['under']),
    'PanelTabs.dc.html': ('The project panel’s tabs', DARK, panel_tabs(), 1680, 900, DARK['under']),
    'Notices.dc.html': ('Notices and empty states', DARK, notices(), 1440, 1000, DARK['surface']),
    'PhoneHome.dc.html': ('Home on a phone', DARK, phone_home(DARK), 390, 844, DARK['surface']),
    'PhoneMenu.dc.html': ('The menu on a phone', DARK, phone_drawer(DARK), 390, 844, DARK['surface']),
}
for n, (title, t, body, w, h, bg) in files.items():
    open(os.path.join(P, n), 'w').write(page(title, t, body, w, h, bg))
print('ok2', len(files))
