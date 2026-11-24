import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = sys.argv[1]
sys.argv = [sys.argv[0], ROOT]
G = {'__file__': os.path.join(HERE, 'gen2.py')}
exec(open(os.path.join(HERE, 'gen2.py')).read(), G)
g = lambda *ks: [G[k] for k in ks]
DARK, LIGHT, FONT, MONO, ic, I, mark, micro, page, side_row, iconbtn, btn, task_row, composer = g('DARK','LIGHT','FONT','MONO','ic','I','mark','micro','page','side_row','iconbtn','btn','task_row','composer')
sidebar, header, chip, tabs, panel, shell, h1, card, toggle, select, field, badge, settings_nav = g('sidebar','header','chip','tabs','panel','shell','h1','card','toggle','select','field','badge','settings_nav')
P = os.path.join(ROOT, 'project')
I.update(
    linear='<path d="M3.2 11.6 8.4 16.8M3 8.7l8.3 8.3M4.1 5.9l10 10M6.2 4l9.8 9.8M9 3.1a7 7 0 0 1 7.9 7.9"/>',
    github='<path d="M7.5 16.5c-3 1-3-1.5-4.5-2M12.5 18v-2.8a2.4 2.4 0 0 0-.7-1.9c2.3-.3 4.7-1.1 4.7-5a3.9 3.9 0 0 0-1-2.7 3.6 3.6 0 0 0-.1-2.7s-.9-.3-2.8 1a9.6 9.6 0 0 0-5 0C5.7 2.6 4.8 2.9 4.8 2.9a3.6 3.6 0 0 0-.1 2.7 3.9 3.9 0 0 0-1 2.7c0 3.9 2.4 4.7 4.7 5a2.4 2.4 0 0 0-.7 1.9V18"/>',
    pin='<path d="M12 3.5 16.5 8l-3 1.5-2.5 2.5.5 3.5-1.5 1.5-3-3-3.5 3.5M7 11 4 8l1.5-1.5L9 7l2.5-2.5z"/>',
    sparkle='<path d="M10 3v4M10 13v4M3 10h4M13 10h4"/>',
    brain='<path d="M7.5 4a2.5 2.5 0 0 0-2.4 3.2A2.8 2.8 0 0 0 4 12a2.8 2.8 0 0 0 3.5 3.9A2.5 2.5 0 0 0 10 17V4.5A2.5 2.5 0 0 0 7.5 4zM12.5 4a2.5 2.5 0 0 1 2.4 3.2A2.8 2.8 0 0 1 16 12a2.8 2.8 0 0 1-3.5 3.9A2.5 2.5 0 0 1 10 17"/>',
    back='<path d="m12.5 5-5 5 5 5"/>',
    grid='<rect x="3.5" y="3.5" width="5" height="5" rx="1.2"/><rect x="11.5" y="3.5" width="5" height="5" rx="1.2"/><rect x="3.5" y="11.5" width="5" height="5" rx="1.2"/><rect x="11.5" y="11.5" width="5" height="5" rx="1.2"/>',
)

CUR = ' aria-current="page"'
def DOT(t): return '<span style="width:8px;height:8px;border-radius:999px;background:' + t["atext"] + '"></span>'
def TABBADGE(t, b): return '<span aria-hidden="true" style="position:absolute;top:6px;right:calc(50% - 16px);min-width:14px;height:14px;padding:0 3px;box-sizing:border-box;border-radius:999px;background:' + t["needs"] + ';color:' + ("#1A1B1E" if t is DARK else "#FFF") + ';font-size:9px;font-weight:700;display:flex;align-items:center;justify-content:center">' + str(b) + '</span>'
def pill(t, text, icon=None, kind=None, extra=''):
    lead = mark(t, kind) if kind else (ic(I[icon], 12) if icon else '')
    return f'<span style="display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 7px;border-radius:999px;border:1px solid {t["line"]};font-size:12px;color:{t["sec"]};white-space:nowrap{extra}">{lead}{text}</span>'

def linear_chip(t, key, status):
    return pill(t, f'{key} · {status}', 'linear')

POP_SHADOW = lambda t: f'0 16px 48px rgba(0,0,0,{0.44 if t is DARK else 0.16}), 0 2px 6px rgba(0,0,0,0.2)'

# =============== Board v2: scalable project filter + Linear chips ===============
def board2(t):
    def bcard(proj, kind, title, detail, meta, extra='', unread=False):
        u = f'<span aria-label="unread" style="width:6px;height:6px;border-radius:999px;background:{t["atext"]}"></span>' if unread else ''
        ex = f'<span style="display:flex;gap:6px;flex-wrap:wrap">{extra}</span>' if extra else ''
        return f'''<a href="Task.dc.html" style="display:flex;flex-direction:column;gap:6px;padding:12px;border-radius:8px;border:1px solid {t['line']};background:{t['raised']};text-decoration:none;color:{t['text']}">
  <span style="display:flex;align-items:center;gap:6px;font-size:12px;color:{t['muted']}">{ic(I['folder'],12)}{proj}<span style="flex:1"></span>{u}</span>
  <span style="display:flex;gap:8px;align-items:flex-start"><span style="padding-top:3px">{mark(t,kind)}</span><span style="font-size:13px;font-weight:500;line-height:20px">{title}</span></span>
  <span style="font-size:13px;color:{t['sec']};line-height:20px">{detail}</span>{ex}
  <span style="font-size:12px;color:{t['muted']}">{meta}</span>
</a>'''
    def col(title, kind, n, cards):
        cnt = f' {n}' if n else ''
        lead = mark(t, kind, 6) if kind == 'needs' else mark(t, kind)
        return f'<section aria-label="{title}" style="flex:1 1 240px;min-width:0;display:flex;flex-direction:column;gap:8px">{micro(t, lead + title + cnt, ";padding:0 4px 4px")}{"".join(cards)}</section>'
    def fbtn(label, cur=False, trail=''):
        return f'<button type="button" aria-pressed="{"true" if cur else "false"}" style="height:28px;padding:0 10px;border-radius:999px;border:1px solid {"transparent" if cur else t["line"]};background:{t["sel"] if cur else "transparent"};color:{t["text"] if cur else t["sec"]};font:inherit;font-size:13px;display:flex;align-items:center;gap:6px">{label}{trail}</button>'
    menu_rows = [('pin','Warpcore','3 open',True,True),('pin','Synapse','2 open',True,True),('folder','Unicron','1 open',False,False),('folder','Legion','Quiet',False,False),('folder','Workspace','Quiet',False,False),('folder','Home Assistant','Quiet',False,False)]
    mr = ''.join(f'<div role="menuitemcheckbox" aria-checked="{"true" if on else "false"}" style="display:flex;align-items:center;gap:10px;height:32px;padding:0 10px;border-radius:6px;font-size:13px;color:{t["text"]}"><span style="width:16px;height:16px;border-radius:4px;border:1px solid {t["fill"] if on else t["lines"]};background:{t["fill"] if on else "transparent"};color:#fff;display:flex;align-items:center;justify-content:center">{ic(I["check"],12) if on else ""}</span><span style="flex:1">{n}</span><span style="font-size:12px;color:{t["muted"]}">{s}</span><span style="color:{t["atext"] if pinned else t["muted"]}" title="{"Pinned" if pinned else "Pin"}">{ic(I["pin"],14)}</span></div>' for i_,n,s,on,pinned in menu_rows)
    menu = f'''<div role="menu" aria-label="Projects on the Board" style="position:absolute;top:36px;left:0;z-index:2;width:300px;background:{t['pop']};border:1px solid {t['line']};border-radius:8px;box-shadow:{t['shadow']};padding:6px">
  <div style="display:flex;align-items:center;gap:8px;height:32px;padding:0 10px;margin-bottom:4px;border-radius:6px;border:1px solid {t['lines']};color:{t['muted']};font-size:13px">{ic(I['search'],14)}Find a project</div>
  {micro(t,'Pinned, then most active',';padding:6px 10px 4px')}
  {mr}
  <div style="border-top:1px solid {t['line']};margin-top:4px;padding:8px 10px 2px;font-size:12px;color:{t['muted']}">Pinned projects always show as chips. The rest of the row fills with the most active.</div>
</div>'''
    filt = f'''<div style="position:relative;display:flex;gap:6px;flex-wrap:wrap;align-items:center">
  {fbtn('All projects', True)}{fbtn('Warpcore', trail=badge(t,1))}{fbtn('Synapse', trail=badge(t,1))}{fbtn('Unicron')}
  <span style="position:relative">{fbtn('3 more', trail=ic(I['chevd'],12))}{menu}</span>
</div>'''
    center = header(t, ['Board'], right=btn(t, 'New task', True, True)) + f'''
<div style="padding:20px 24px;display:flex;flex-direction:column;gap:18px;flex:1 1 auto">
  <div style="display:flex;gap:6px;align-items:flex-start">{filt}<span style="flex:1"></span><span style="font-size:12px;color:{t['muted']};padding-top:6px">Newest first</span></div>
  <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start;padding-top:0">
    {col('Needs you','needs',2,[bcard('Warpcore','needs','Project page by attention','Ready to check: 6 files, tests pass.','Claude Code · server · 12 min', linear_chip(t,'SEA-212','In review'), True), bcard('Synapse','needs','Windows sign-in helper','Asks: keep the old token file for a week?','Codex · this Mac · 40 min', linear_chip(t,'SEA-198','Needs input'))])}
    {col('Working','work',3,[bcard('Warpcore','work','Back up before each deploy','Step 2 of 4: adding the backup call.','Claude Code · server · now', linear_chip(t,'SEA-214','Working')), bcard('Warpcore','work','Name task rows by project','Step 1 of 3: reading the Board.','Codex · this Mac · 2 min'), bcard('Synapse','idle','Settings writers keep the file','Paused while the desktop games.','Claude Code · desktop GPU · 1 h')])}
    {col('Done today','done',None,[bcard('Unicron','done','Radius scale tokens','Changes applied. 3 files.','Claude Code · server · 3 h', linear_chip(t,'SEA-207','Done')), bcard('Warpcore','fail','Deploy dry run','Stopped: the gateway didn’t answer in 60 s.','Claude Code · server · 5 h')])}
  </div>
</div>'''
    return shell(t, sidebar(t, 'board'), center)

# =============== Threads: three variations ===============
def thread_row(t, kind, title, detail, when, cur=False, kids=None, is_task=True):
    k = ''
    if kids:
        k = '<div style="margin:4px 0 0 22px;padding-left:10px;border-left:1px solid ' + t['line'] + ';display:flex;flex-direction:column;gap:2px">' + ''.join(f'<span style="display:flex;align-items:center;gap:8px;font-size:12px;color:{t["sec"]};height:24px">{mark(t,kk)}{tt}</span>' for kk,tt in kids) + '</div>'
    lead = mark(t, kind) if kind else f'<span style="color:{t["muted"]}">{ic(I["chat"],14)}</span>'
    return f'''<a href="#" style="display:block;padding:10px 12px;border-radius:8px;background:{t['sel'] if cur else 'transparent'};text-decoration:none;color:{t['text']}">
  <span style="display:flex;gap:10px;align-items:flex-start"><span style="padding-top:3px;flex:0 0 auto">{lead}</span><span style="flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px"><span style="display:flex;gap:8px;align-items:baseline"><span style="flex:1 1 auto;font-size:13px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{title}</span><span style="font-size:12px;color:{t['muted']}">{when}</span></span><span style="font-size:13px;color:{t['sec']};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{detail}</span></span></span>{k}
</a>'''

def mini_chat(t):
    return f'''<div style="flex:1 1 auto;width:100%;max-width:720px;margin:0 auto;box-sizing:border-box;padding:24px;display:flex;flex-direction:column;gap:18px">
  <div style="align-self:flex-end;max-width:480px;background:{t['asoft']};border-radius:16px;padding:10px 14px;font-size:15px;line-height:24px">Make the project page show what’s waiting first.</div>
  <div style="font-size:15px;line-height:24px">On it. I’ll group tasks by attention and check the Board uses the same order.</div>
  <div style="border:1px solid {t['line']};border-radius:12px;padding:10px 12px;display:flex;flex-direction:column;gap:6px">
    <span style="display:flex;align-items:center;gap:8px;font-size:13px">{mark(t,'needs')}<span style="flex:1;font-weight:500">Work in this thread</span><span style="font-size:12px;color:{t['muted']}">Step 4 of 4</span></span>
    <span style="font-size:13px;color:{t['sec']}">Ready to check: 6 files, tests pass.</span>
    <button type="button" aria-expanded="false" style="align-self:flex-start;height:24px;padding:0 8px 0 4px;border-radius:6px;border:0;background:{t['hover']};color:{t['sec']};font:inherit;font-size:12px;display:flex;align-items:center;gap:4px">{ic(I['chev'],12)}2 helpers ran: a test writer and a reviewer</button>
  </div>
</div>'''

def mini_composer(t):
    return f'<div style="width:100%;max-width:720px;margin:0 auto;box-sizing:border-box;padding:0 24px 20px"><div style="height:56px;border:1px solid {t["lines"]};border-radius:16px;background:{t["raised"]};display:flex;align-items:center;padding:0 10px 0 16px;gap:8px;color:{t["muted"]};font-size:15px"><span style="flex:1">Reply in this thread</span><span style="width:32px;height:32px;border-radius:999px;background:{t["fill"]};color:#fff;display:flex;align-items:center;justify-content:center">{ic(I["up"])}</span></div></div>'

def proj_sidebar_flat(t, cur='Warpcore'):
    rows = [side_row(t,'home','Home'), side_row(t,'search','Search',trail=f'<span style="font-size:12px;color:{t["muted"]}">⌘K</span>'), side_row(t,'board','Board',trail=badge(t,2)), micro(t,'Projects',';padding:16px 10px 6px')]
    for n,s in [('Warpcore','needs'),('Synapse','work'),('Unicron',None),('Legion',None),('Workspace',None)]:
        rows.append(side_row(t,'folder',n,n==cur,trail=mark(t,s) if s else ''))
    rows.append(side_row(t,None,'All projects',trail=ic(I['chev'],12)))
    rows += [micro(t,'Conversations',';padding:16px 10px 6px'), side_row(t,None,'Tile grout colors'), side_row(t,None,'GPU for local models')]
    return f'<nav aria-label="Main" style="flex:0 0 240px;box-sizing:border-box;background:{t["under"]};padding:12px 10px;display:flex;flex-direction:column;gap:2px">{"".join(rows)}</nav>'

def threads_a(t):
    # Threads in the content area: project home lists threads, like Claude Projects
    tl = f'''<section aria-label="Threads" style="flex:0 0 340px;box-sizing:border-box;border-right:1px solid {t['line']};display:flex;flex-direction:column">
  <div style="padding:16px 16px 10px;display:flex;flex-direction:column;gap:12px">
    <div style="display:flex;align-items:center;gap:8px"><h1 style="margin:0;flex:1;font-size:20px;line-height:28px;font-weight:600">Warpcore</h1>{btn(t,'New thread',True,True)}</div>
    <a href="#" style="display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:8px;border:1px solid {t['line']};text-decoration:none;color:{t['text']};font-size:13px"><span style="color:{t['sec']}">{ic(I['chat'],16)}</span><span style="flex:1;display:flex;flex-direction:column"><span style="font-weight:500">Project chat</span><span style="font-size:12px;color:{t['muted']}">Plans the work and starts threads</span></span>{ic(I['chev'],14)}</a>
    <div style="display:flex;gap:4px">{tabs(t,['Open','Done','All'],'Open',12,26)}</div>
  </div>
  <div style="padding:0 8px 12px;display:flex;flex-direction:column;gap:2px;overflow:hidden">
    {micro(t, mark(t,'needs',6)+'Needs you 1', ';padding:4px 12px 4px')}
    {thread_row(t,'needs','Project page by attention','Ready to check: 6 files, tests pass.','12 min',True,[('done','Test writer'),('done','Reviewer')])}
    {micro(t,'Working 2',';padding:10px 12px 4px')}
    {thread_row(t,'work','Back up before each deploy','Step 2 of 4: adding the backup call.','now')}
    {thread_row(t,'work','Name task rows by project','Step 1 of 3: reading the Board.','2 min')}
    {micro(t,'Talk only',';padding:10px 12px 4px')}
    {thread_row(t,None,'Should notes be per device?','You: maybe one folder per project','Tue')}
  </div>
</section>'''
    center = header(t, ['Projects','Warpcore','Project page by attention'], right=iconbtn(t,'panel','Show project panel (⌘.)', dot=False, pressed='false'), chip=chip(t,'needs','Needs you')) + f'<div style="flex:1 1 auto;display:flex;flex-wrap:wrap;min-height:0">{tl}<div style="flex:999 1 420px;min-width:0;display:flex;flex-direction:column">{mini_chat(t)}{mini_composer(t)}</div></div>'
    return shell(t, proj_sidebar_flat(t), center)

def threads_b(t):
    # Sidebar expands: threads nest under their project; helpers nest under threads
    def sub(label, kind=None, cur=False, kids=None):
        k = ''
        if kids:
            k = ''.join(side_row(t, None, f'<span style="display:flex;align-items:center;gap:8px">{mark(t,kk)}{tt}</span>', False, '', indent=48).replace('font-size:13px','font-size:12px').replace('height:32px','height:26px') for kk,tt in kids)
        return side_row(t, None, label, cur, mark(t,kind) if kind else '', indent=26) + k
    rows = [side_row(t,'home','Home'), side_row(t,'search','Search',trail=f'<span style="font-size:12px;color:{t["muted"]}">⌘K</span>'), side_row(t,'board','Board',trail=badge(t,2)), micro(t,'Projects',';padding:16px 10px 6px'),
            side_row(t,'folder','Warpcore',trail=ic(I['chevd'],14)),
            sub('Project chat'), sub('Project page by attention','needs',True,[('done','Test writer'),('done','Reviewer')]), sub('Back up before each deploy','work'), sub('Name task rows by project','work'),
            side_row(t,None,f'<span style="color:{t["muted"]}">4 done · Show</span>',indent=26),
            side_row(t,'folder','Synapse',trail=mark(t,'work')), side_row(t,'folder','Unicron'), side_row(t,'folder','Legion'), side_row(t,None,'All projects',trail=ic(I['chev'],12))]
    side = f'<nav aria-label="Main" style="flex:0 0 272px;box-sizing:border-box;background:{t["under"]};padding:12px 10px;display:flex;flex-direction:column;gap:2px">{"".join(rows)}</nav>'
    center = header(t, ['Projects','Warpcore','Project page by attention'], right=iconbtn(t,'panel','Show project panel (⌘.)', pressed='false'), chip=chip(t,'needs','Needs you')) + mini_chat(t) + mini_composer(t)
    return shell(t, side, center)

def threads_c(t):
    # Project as a pivot: switcher at top; sidebar shows one project
    # Shared rule: the switcher matches its menu rows. 44 px rows: swatch avatar, name, support line; the trigger ends in unfold_more.
    UNF = '<span class="ms" aria-hidden="true" style="font-size:18px;width:18px;height:18px;color:' + t['muted'] + '">unfold_more</span>'
    def sw_row(n, sub, tag, extra, trail):
        return (f'<{tag} {extra} style="width:100%;box-sizing:border-box;height:44px;padding:0 10px 0 8px;border-radius:8px;display:flex;align-items:center;gap:10px;font:inherit;color:{t["text"]};text-align:left;'
                + ('border:1px solid ' + t['line'] + ';background:' + t['raised'] + ';' if tag == 'button' else ('background:' + (t['hover'] if n == 'Warpcore' else 'transparent') + ';'))
                + f'"><span aria-hidden="true" style="flex:0 0 28px;width:28px;height:28px;border-radius:7px;background:{t["asoft"] if n == "Warpcore" else t["sel"]};color:{t["atext"] if n == "Warpcore" else t["sec"]};font-size:11px;font-weight:600;display:flex;align-items:center;justify-content:center">{n[:2]}</span>'
                f'<span style="flex:1 1 auto;min-width:0;display:flex;flex-direction:column"><span style="font-size:13px;font-weight:{600 if tag == "button" else 500};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{n}</span><span style="font-size:12px;color:{t["muted"]};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{sub}</span></span>{trail}</{tag}>')
    projs = [('Warpcore','4 threads · 1 needs you','needs'),('Synapse','1 working','work'),('Unicron','Quiet',None),('Legion','Quiet',None)]
    sw = f"""<div style="position:relative">
  {sw_row('Warpcore','4 threads · 1 needs you','button','type="button" aria-haspopup="menu" aria-expanded="true" aria-label="Switch project (⌘P)"',UNF)}
  <div role="menu" style="position:absolute;top:50px;left:0;right:0;z-index:2;background:{t['pop']};border:1px solid {t['line']};border-radius:12px;box-shadow:{t['shadow']};padding:6px">
    {''.join(sw_row(n, sub, 'div', 'role="menuitem"', '<span style="flex:0 0 18px;width:18px;display:flex;justify-content:center">' + (mark(t,s) if s else '') + '</span>') for n, sub, s in projs)}
    <div style="border-top:1px solid {t['line']};margin-top:4px;padding-top:4px"><div role="menuitem" style="display:flex;align-items:center;gap:10px;height:32px;padding:0 10px;font-size:13px;color:{t['sec']}">{ic(I['grid'],14)}All projects</div><div role="menuitem" style="display:flex;align-items:center;gap:10px;height:32px;padding:0 10px;font-size:13px;color:{t['sec']}">{ic(I['plus'],14)}New project</div></div>
  </div>
</div>"""
    rows = [sw, '<div style="height:272px"></div>', side_row(t,'home','Home'), side_row(t,'board','Board',trail=badge(t,2)),
            micro(t,'Warpcore',';padding:16px 10px 6px'),
            side_row(t,'chat','Project chat'), side_row(t,'file','Files'), side_row(t,'brain','Knowledge',trail=pill(t,'2 to review')), side_row(t,'pr','Pull requests'),
            micro(t,'Threads',';padding:16px 10px 6px'),
            side_row(t,None,'Project page by attention',True,mark(t,'needs')), side_row(t,None,'Back up before each deploy',trail=mark(t,'work')), side_row(t,None,'Name task rows by project',trail=mark(t,'work')), side_row(t,None,f'<span style="color:{t["muted"]}">Show 4 done</span>')]
    side = f'<nav aria-label="Main" style="flex:0 0 264px;box-sizing:border-box;background:{t["under"]};padding:12px 10px;display:flex;flex-direction:column;gap:2px">{"".join(rows)}</nav>'
    center = header(t, ['Warpcore','Project page by attention'], right=iconbtn(t,'panel','Show panel (⌘.)', pressed='false'), chip=chip(t,'needs','Needs you')) + mini_chat(t) + mini_composer(t)
    return shell(t, side, center)

# =============== New task v2: honest Runs with ===============
def newtask2(t):
    alias = ''.join(f'<button type="button" aria-pressed="{"true" if cur else "false"}" style="flex:1 1 130px;display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:10px 12px;border-radius:8px;border:1px solid {t["atext"] if cur else t["lines"]};background:{t["asoft"] if cur else "transparent"};color:{t["text"]};font:inherit;text-align:left"><span style="font-size:13px;font-weight:500">{a}</span><span style="font-size:12px;color:{t["muted"]}">{b}</span></button>' for a,b,cur in [('Coding','Local first, free',True),('General','Free models',False),('Strongest','Paid, best',False)])
    where = ''.join(f'<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-top:1px solid {t["line"]};opacity:{1 if ok else 0.55}"><span style="width:16px;height:16px;border-radius:999px;border:1.5px solid {t["atext"] if cur else t["lines"]};display:flex;align-items:center;justify-content:center">{DOT(t) if cur else ""}</span><span style="flex:1;display:flex;flex-direction:column"><span style="font-size:13px">{a}</span><span style="font-size:12px;color:{t["muted"]}">{b}</span></span></div>' for a,b,cur,ok in [('Home server','In a sandbox. Works while your Mac sleeps.',True,True),('This Mac','Your files and tools. Comes with the coordinator (T5).',False,True),('Desktop GPU','Not for tasks from the phone or Linear: they run on the server.',False,False)])
    dialog = f'''<div role="dialog" aria-modal="true" aria-labelledby="nt2" style="width:580px;max-width:calc(100% - 32px);box-sizing:border-box;background:{t['pop']};border:1px solid {t['line']};border-radius:12px;box-shadow:{POP_SHADOW(t)};display:flex;flex-direction:column">
  <div style="display:flex;align-items:center;padding:16px 16px 8px 20px"><h2 id="nt2" style="margin:0;flex:1;font-size:15px;font-weight:600">New task</h2>{iconbtn(t,'x','Close')}</div>
  <div style="padding:4px 20px 16px;display:flex;flex-direction:column;gap:16px">
    <label style="display:flex;flex-direction:column;gap:6px;font-size:13px;color:{t['sec']}">What should it do?<span style="min-height:64px;box-sizing:border-box;padding:8px 10px;border-radius:8px;border:1px solid {t['lines']};background:{t['raised']};color:{t['text']};font-size:14px;line-height:20px">Make the project page’s waiting count link to the Board, filtered to this project.</span></label>
    <div style="display:flex;gap:12px;flex-wrap:wrap">{select(t,'Project','Warpcore','calc(50% - 6px)')}{select(t,'Repo and branch','snds/warpcore · main','calc(50% - 6px)')}</div>
    <div style="display:flex;flex-direction:column;gap:8px">
      <div style="display:flex;align-items:baseline;justify-content:space-between"><span style="font-size:13px;color:{t['sec']}">Runs with</span><a href="SettingsRunsWith.dc.html" style="font-size:12px;text-decoration:none">Warpcore’s default · Edit</a></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">{alias}</div>
    </div>
    <div style="display:flex;flex-direction:column"><span style="font-size:13px;color:{t['sec']};padding-bottom:6px">Where</span>{where}</div>
    <div style="display:flex;gap:12px;align-items:center;border-top:1px solid {t['line']};padding-top:12px;flex-wrap:wrap"><span style="flex:1 1 200px;font-size:13px;color:{t['sec']}">Cap <b style="color:{t['text']};font-weight:500">$2.00</b> · 3 sources · Ask before merge</span><a href="#" style="font-size:13px;text-decoration:none">More options</a></div>
  </div>
  <div style="display:flex;justify-content:flex-end;gap:8px;padding:12px 16px;border-top:1px solid {t['line']}">{btn(t,'Cancel')}{btn(t,'Plan first')}{btn(t,'Start task',True)}</div>
</div>'''
    return f'''<div style="min-height:900px;position:relative;display:flex;align-items:center;justify-content:center;background:{t['surface']};color:{t['text']};font-family:{FONT};-webkit-font-smoothing:antialiased">
  <div aria-hidden="true" style="position:absolute;inset:0;background:rgba(0,0,0,{0.5 if t is DARK else 0.24})"></div>
  <div style="position:relative;width:100%;display:flex;justify-content:center;padding:40px 0">{dialog}</div>
</div>'''

def settings_runs(t):
    def preset(name, desc, alias, where, cap, default_for, cur=False):
        return f'''<div style="display:flex;gap:12px;align-items:flex-start;padding:14px 16px;border-top:1px solid {t['line']}">
  <span style="flex:1 1 auto;display:flex;flex-direction:column;gap:6px"><span style="font-size:14px;font-weight:500;display:flex;gap:8px;align-items:center">{name}{pill(t,'Default for '+default_for) if default_for else ''}</span><span style="font-size:13px;color:{t['sec']}">{desc}</span><span style="display:flex;gap:6px;flex-wrap:wrap">{pill(t,alias,'cpu')}{pill(t,where,'server')}{pill(t,cap,'coin')}</span></span>{btn(t,'Edit',small=True)}
</div>'''
    center = header(t, ['Settings','Runs with']) + f'''
<div style="flex:1 1 auto;display:flex;flex-wrap:wrap">
  {settings_nav(t,'Models').replace('>Models<','>Models<',1)}
  <div style="flex:999 1 480px;min-width:0;max-width:760px;box-sizing:border-box;padding:28px 32px;display:flex;flex-direction:column;gap:24px">
    {h1(t,'Runs with','Saved choices for how a task runs: which models, where, and how much it may spend. Each project picks a default; you can change it per task.')}
    {card(t, f'<div style="display:flex;align-items:center;padding:12px 16px"><h2 style="margin:0;flex:1;font-size:15px;font-weight:600">Your setups</h2>{btn(t,"New setup",small=True)}</div>' + preset('Coding','For changes to a repo. Local model first, paid only if it fails.','Alias: coding','Home server','Cap $2.00','Warpcore, Synapse, Unicron') + preset('Careful','Hard or risky changes. Best model, asks before every merge.','Alias: strongest','Home server','Cap $5.00','') + preset('Quick look','Reading and answering, no changes.','Alias: general','Home server','Cap $0.50','Legion'))}
  </div>
</div>'''
    return shell(t, sidebar(t, 'settings'), center)

# =============== Knowledge lives in the project ===============
def knowledge(t):
    old_bg = 'rgba(242,119,122,0.12)' if t is DARK else 'rgba(196,43,47,0.08)'
    new_bg = 'rgba(76,195,138,0.12)' if t is DARK else 'rgba(28,124,77,0.08)'
    notes = [('Next step','Ship the project page, then Home.','Today'),('Decisions','3 decisions · 1 proposed change','12 min'),('Open questions','How does your own notes system plug in?','Tue'),('Deploy','How Warpcore goes live','Sat')]
    nl = ''.join(f'<a href="#" style="display:flex;gap:10px;padding:8px 10px;border-radius:6px;background:{t["sel"] if n=="Decisions" else "transparent"};text-decoration:none;color:{t["text"]}"><span style="color:{t["sec"]};padding-top:2px">{ic(I["note"],14)}</span><span style="flex:1;min-width:0;display:flex;flex-direction:column"><span style="font-size:13px;font-weight:500">{n}</span><span style="font-size:12px;color:{t["muted"]};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">{d}</span></span><span style="font-size:12px;color:{t["muted"]}">{w}</span></a>' for n,d,w in notes)
    body = f'''<div style="padding:12px 10px;display:flex;flex-direction:column;gap:10px">
  <div style="padding:0 10px;font-size:12px;line-height:18px;color:{t['muted']}">What chats and tasks in Warpcore read before they answer. Stored on the server, in Warpcore’s own folder.</div>
  <div style="margin:0 4px;border:1px solid {t['lines']};border-radius:12px;background:{t['surface']};padding:12px;display:flex;flex-direction:column;gap:8px">
    <span style="display:flex;align-items:center;gap:8px;font-size:13px">{mark(t,'needs')}<span style="flex:1">Proposed in the project chat</span><span style="font-size:12px;color:{t['muted']}">11:40</span></span>
    <div style="font-size:13px;line-height:20px;border-radius:6px;overflow:hidden"><div style="background:{old_bg};padding:3px 8px;text-decoration:line-through;color:{t['sec']}">Deploys run straight from main.</div><div style="background:{new_bg};padding:3px 8px">Deploys back up first, then run from main.</div></div>
    <div style="display:flex;gap:6px">{btn(t,'Accept',True,True)}{btn(t,'Dismiss',small=True)}</div>
  </div>
  {micro(t,'Notes',';padding:6px 10px 0')}
  {nl}
  <div style="padding:4px 10px">{btn(t,'New note',small=True)}</div>
</div>'''
    center = header(t, ['Projects','Warpcore'], right=iconbtn(t,'panel','Hide project panel (⌘.)', extra=t['sel'], pressed='true')) + mini_chat(t) + mini_composer(t)
    right = panel(t, ['Overview','Tasks','Files','Knowledge','PRs'], 'Knowledge', body, label='Project panel')
    return shell(t, sidebar(t, '', 'Warpcore', 'Project chat'), center, right)

# =============== Connections (Linear, GitHub, Synapse) ===============
def connections(t):
    def conn(icon, name, status, kind, detail, action):
        return f'<div style="display:flex;align-items:center;gap:12px;padding:14px 16px;border-top:1px solid {t["line"]}"><span style="width:32px;height:32px;border-radius:8px;background:{t["hover"]};color:{t["text"]};display:flex;align-items:center;justify-content:center">{ic(I[icon])}</span><span style="flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px"><span style="font-size:14px;font-weight:500;display:flex;align-items:center;gap:8px">{name}<span style="display:flex;align-items:center;gap:6px;font-size:12px;font-weight:400;color:{t["sec"]}">{mark(t,kind)}{status}</span></span><span style="font-size:13px;color:{t["muted"]}">{detail}</span></span>{btn(t,action,small=True)}</div>'
    maprows = ''.join(f'<div style="display:flex;align-items:center;gap:12px;padding:10px 16px;border-top:1px solid {t["line"]};font-size:13px"><span style="flex:0 0 120px;display:flex;align-items:center;gap:8px">{ic(I["folder"],14)}{a}</span><span style="color:{t["muted"]}">→</span><span style="flex:1;display:flex;align-items:center;gap:8px">{ic(I["linear"],14)}{b}</span>{toggle(t,on,"Mirror "+a)}</div>' for a,b,on in [('Warpcore','SEA · Warpcore',True),('Synapse','SEA · Synapse',True),('Unicron','Not linked',False)])
    states = ''.join(f'<div style="display:flex;align-items:center;gap:10px;font-size:13px;padding:4px 0"><span style="flex:0 0 120px;display:flex;align-items:center;gap:8px">{mark(t,k)}{a}</span><span style="color:{t["muted"]}">→</span><span>{b}</span></div>' for k,a,b in [('idle','Planned','Todo'),('work','Working','Working'),('needs','Needs you','Needs Input'),('needs','Ready to check','Review'),('done','Done','Done')])
    center = header(t, ['Settings','Connections']) + f'''
<div style="flex:1 1 auto;display:flex;flex-wrap:wrap">
  {settings_nav(t,'')}
  <div style="flex:999 1 480px;min-width:0;max-width:780px;box-sizing:border-box;padding:28px 32px;display:flex;flex-direction:column;gap:24px">
    {h1(t,'Connections','Other places your work shows up. Warpcore stays where you run work; Linear stays where you plan it.')}
    {card(t, conn('linear','Linear','Connected as an agent app','done','Posts each task to its issue. Statuses follow Warpcore by themselves.','Manage') + conn('github','GitHub','Connected','done','Pull requests for snds/*. Merges only when you say so.','Manage') + conn('cpu','Synapse on Voyager-2','Off while the Mac sleeps','idle','Gives tasks your workspace context.','Details'))}
    <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start">
      {card(t, f'<div style="padding:12px 16px"><h2 style="margin:0;font-size:15px;font-weight:600">Projects to Linear</h2><p style="margin:4px 0 0;font-size:13px;color:{t["muted"]}">Which Linear team and project each Warpcore project posts to.</p></div>' + maprows, 'flex:1 1 380px;min-width:0')}
      {card(t, f'<h2 style="margin:0 0 8px;font-size:15px;font-weight:600">How states map</h2>{states}<p style="margin:10px 0 0;font-size:12px;color:{t["muted"]}">Within a minute. You never edit a status by hand.</p>', 'flex:1 1 260px;min-width:0;padding:12px 16px')}
    </div>
    {card(t, f'<div style="padding:14px 16px;display:flex;gap:12px;align-items:flex-start"><span style="color:{t["sec"]};padding-top:2px">{ic(I["linear"])}</span><span style="flex:1;display:flex;flex-direction:column;gap:4px"><span style="font-size:14px;font-weight:500">Start work from Linear</span><span style="font-size:13px;line-height:20px;color:{t["sec"]}">Assign an issue to Warpcore in Linear, and a task appears on the Board, planned and waiting for your Start. Monitor issues are filed only after you approve each one.</span></span>{toggle(t,True,"Start work from Linear")}</div>')}
  </div>
</div>'''
    return shell(t, sidebar(t, 'settings'), center)

# =============== Phone: floating tab bar variations ===============
def floating_bar(t, items, current, trailing_icon='search', trailing_label='Search', accessory=''):
    btns = ''.join(f'<button type="button" aria-label="{l}"{CUR if l==current else ""} style="flex:1 1 0;min-width:0;height:48px;box-sizing:border-box;border-radius:999px;border:0;background:{t["sel"] if l==current else "transparent"};color:{t["text"] if l==current else t["sec"]};font:inherit;font-size:10px;font-weight:{600 if l==current else 500};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;position:relative">{ic(I[icn],20)}{l}{TABBADGE(t,b) if b else ""}</button>' for icn,l,b in items)
    glass = 'rgba(35,36,40,0.82)' if t is DARK else 'rgba(255,255,255,0.86)'
    acc = f'<div style="margin:0 0 8px;height:48px;border-radius:999px;background:{glass};border:1px solid {t["line"]};box-shadow:{t["shadow"]};display:flex;align-items:center;gap:10px;padding:0 8px 0 16px;font-size:13px">{accessory}</div>' if accessory else ''
    return f'''<div style="position:absolute;left:12px;right:12px;bottom:24px;display:flex;flex-direction:column">
  {acc}
  <div style="display:flex;gap:8px;align-items:center">
    <nav aria-label="Tabs" style="flex:1 1 auto;height:62px;box-sizing:border-box;padding:6px;border-radius:999px;background:{glass};border:1px solid {t['line']};box-shadow:{t['shadow']};display:flex;align-items:center;gap:2px;backdrop-filter:blur(16px)">{btns}</nav>
    <button type="button" aria-label="{trailing_label}" style="width:62px;height:62px;box-sizing:border-box;flex:0 0 auto;border-radius:999px;border:1px solid {t['line']};background:{glass};box-shadow:{t['shadow']};color:{t['text']};display:flex;align-items:center;justify-content:center">{ic(I[trailing_icon],22)}</button>
  </div>
</div>'''

def phone_frame(t, inner, title=''):
    return f'<div style="width:390px;height:844px;position:relative;overflow:hidden;background:{t["surface"]};color:{t["text"]};font-family:{FONT};-webkit-font-smoothing:antialiased">{inner}</div>'

def phone_a(t):
    # Global floating tab bar + live accessory for running work
    body = f'''<div style="padding:56px 16px 200px;display:flex;flex-direction:column;gap:20px">
  <div style="display:flex;align-items:center;justify-content:space-between"><h1 style="margin:0;font-size:28px;line-height:34px;font-weight:700">Home</h1><span aria-hidden="true" style="width:32px;height:32px;border-radius:999px;background:{t['sel']};font-size:13px;font-weight:600;display:flex;align-items:center;justify-content:center">S</span></div>
  <div style="display:flex;flex-direction:column;gap:8px">{micro(t, mark(t,'needs',6)+'Needs you 2')}
    {''.join(f'<a href="#" style="display:flex;gap:10px;padding:12px;border-radius:12px;border:1px solid {t["line"]};background:{t["raised"]};text-decoration:none;color:{t["text"]}"><span style="padding-top:3px">{mark(t,"needs")}</span><span style="flex:1;display:flex;flex-direction:column;gap:2px"><span style="font-size:12px;color:{t["muted"]}">{p}</span><span style="font-size:15px;font-weight:500">{a}</span><span style="font-size:13px;color:{t["sec"]}">{b}</span></span></a>' for p,a,b in [('Warpcore','Project page by attention','Ready to check: 6 files, tests pass.'),('Synapse','Windows sign-in helper','Asks: keep the old token file for a week?')])}
  </div>
  <div style="display:flex;flex-direction:column;gap:2px">{micro(t,'Recent',';padding-bottom:6px')}
    {''.join(f'<a href="#" style="display:flex;align-items:center;gap:12px;height:52px;text-decoration:none;color:{t["text"]};font-size:15px;border-bottom:1px solid {t["line"]}"><span style="color:{t["sec"]}">{ic(I[i])}</span><span style="flex:1;display:flex;flex-direction:column"><span>{n}</span><span style="font-size:12px;color:{t["muted"]}">{s}</span></span></a>' for i,n,s in [('chat','Warpcore project chat','12 min'),('chat','Tile grout colors','2 h'),('folder','Synapse','1 h')])}
  </div>
</div>'''
    acc = f'{mark(t,"work")}<span style="flex:1;display:flex;flex-direction:column;line-height:16px"><span style="font-weight:500">3 tasks running</span><span style="font-size:12px;color:{t["muted"]}">Back up before each deploy · step 2 of 4</span></span><button type="button" aria-label="Open running tasks" style="width:36px;height:36px;border-radius:999px;border:0;background:{t["hover"]};color:{t["sec"]};display:flex;align-items:center;justify-content:center">{ic(I["chev"],16)}</button>'
    bar = floating_bar(t, [('home','Home',0),('board','Board',2),('folder','Projects',0),('chat','Chats',0)], 'Home', 'new', 'New chat', acc)
    return phone_frame(t, body + bar)

def phone_b(t):
    # Inside a project: the bar becomes the project's context tabs; back is a leading circle
    glass = 'rgba(35,36,40,0.82)' if t is DARK else 'rgba(255,255,255,0.86)'
    body = f'''<div style="padding:52px 16px 0;display:flex;align-items:center;gap:10px"><button type="button" aria-label="Back to projects" style="width:40px;height:40px;border-radius:999px;border:1px solid {t['line']};background:{t['raised']};color:{t['text']};display:flex;align-items:center;justify-content:center">{ic(I['back'],18)}</button><div style="flex:1;display:flex;flex-direction:column"><span style="font-size:17px;font-weight:600">Warpcore</span><span style="font-size:12px;color:{t['muted']}">1 needs you · 2 running</span></div></div>
<div style="padding:16px 8px 200px;display:flex;flex-direction:column;gap:4px">
  {micro(t, mark(t,'needs',6)+'Needs you 1', ';padding:0 10px')}
  {task_row(t,'needs','Project page by attention','Ready to check: 6 files, tests pass.','Claude Code · server · 12 min',True).replace('font-size:13px;font-weight:500','font-size:15px;font-weight:500')}
  {micro(t,'Working 2',';padding:12px 10px 0')}
  {task_row(t,'work','Back up before each deploy','Step 2 of 4: adding the backup call.','Claude Code · server · now').replace('font-size:13px;font-weight:500','font-size:15px;font-weight:500')}
  {task_row(t,'work','Name task rows by project','Step 1 of 3: reading the Board.','Codex · this Mac · 2 min').replace('font-size:13px;font-weight:500','font-size:15px;font-weight:500')}
  {micro(t,'Talk only',';padding:12px 10px 0')}
  {task_row(t,'idle','Should notes be per device?','You: maybe one folder per project','Tue')}
</div>'''
    bar = floating_bar(t, [('chat','Chat',0),('task','Threads',1),('file','Files',0),('brain','Knowledge',0)], 'Threads', 'new', 'New thread')
    return phone_frame(t, body + bar)

def phone_c(t):
    # In a thread: the bar minimizes to one circle; the composer is the bottom accessory
    glass = 'rgba(35,36,40,0.82)' if t is DARK else 'rgba(255,255,255,0.86)'
    body = f'''<div style="padding:52px 16px 0;display:flex;align-items:center;gap:10px;border-bottom:1px solid {t['line']};padding-bottom:12px"><button type="button" aria-label="Back to Warpcore" style="width:40px;height:40px;border-radius:999px;border:1px solid {t['line']};background:{t['raised']};color:{t['text']};display:flex;align-items:center;justify-content:center">{ic(I['back'],18)}</button><div style="flex:1;min-width:0;display:flex;flex-direction:column"><span style="font-size:15px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Project page by attention</span><span style="font-size:12px;color:{t['muted']};display:flex;align-items:center;gap:6px">{mark(t,'needs')}Needs you · Warpcore</span></div><button type="button" aria-label="Changes and plan" style="width:40px;height:40px;border-radius:999px;border:1px solid {t['line']};background:{t['raised']};color:{t['text']};display:flex;align-items:center;justify-content:center">{ic(I['panel'],18)}</button></div>
<div style="padding:16px;display:flex;flex-direction:column;gap:14px;font-size:16px;line-height:25px">
  <p style="margin:0">Done. Waiting tasks now come first, up to 4 per group. Tests pass.</p>
  <div style="border:1px solid {t['lines']};border-radius:12px;background:{t['raised']};padding:12px;display:flex;flex-direction:column;gap:10px"><span style="display:flex;align-items:center;gap:8px;font-size:14px">{mark(t,'needs')}<span style="flex:1">6 files changed</span><span style="font-family:{MONO};font-size:12px"><span style="color:{t['done']}">+184</span> <span style="color:{t['fail']}">−37</span></span></span><div style="display:flex;gap:8px"><button type="button" style="flex:1;height:44px;border-radius:10px;border:0;background:{t['fill']};color:#fff;font:inherit;font-size:15px;font-weight:500">Approve</button><button type="button" style="flex:1;height:44px;border-radius:10px;border:1px solid {t['lines']};background:transparent;color:{t['text']};font:inherit;font-size:15px">See changes</button></div></div>
</div>'''
    bottom = f'''<div style="position:absolute;left:12px;right:12px;bottom:24px;display:flex;gap:8px;align-items:flex-end">
  <button type="button" aria-label="Tabs: Home, Board, Projects, Chats" style="width:52px;height:52px;box-sizing:border-box;flex:0 0 auto;border-radius:999px;border:1px solid {t['line']};background:{glass};box-shadow:{t['shadow']};color:{t['text']};display:flex;align-items:center;justify-content:center;position:relative">{ic(I['grid'],20)}<span aria-hidden="true" style="position:absolute;top:8px;right:8px;width:8px;height:8px;border-radius:999px;background:{t['needs']}"></span></button>
  <div style="flex:1;min-height:52px;box-sizing:border-box;border-radius:26px;border:1px solid {t['line']};background:{glass};box-shadow:{t['shadow']};display:flex;align-items:center;gap:6px;padding:6px 6px 6px 16px"><span style="flex:1;font-size:16px;color:{t['muted']}">Reply, or ask for a change</span><span style="width:40px;height:40px;border-radius:999px;background:{t['fill']};color:#fff;display:flex;align-items:center;justify-content:center">{ic(I['up'],18)}</span></div>
</div>'''
    return phone_frame(t, body + bottom)

files = {
    'Board.dc.html': ('Board', DARK, board2(DARK), 1440, 900, DARK['under']),
    'NewTask.dc.html': ('New task', DARK, newtask2(DARK), 1440, 900, DARK['surface']),
    'Notes.dc.html': ('Knowledge, in the project panel', DARK, knowledge(DARK), 1440, 900, DARK['under']),
    'SettingsRunsWith.dc.html': ('Settings: runs with', DARK, settings_runs(DARK), 1440, 900, DARK['under']),
    'Connections.dc.html': ('Settings: connections', DARK, connections(DARK), 1440, 900, DARK['under']),
    'ThreadsA.dc.html': ('Threads in the content area', DARK, threads_a(DARK), 1440, 900, DARK['under']),
    'ThreadsB.dc.html': ('Threads in the sidebar', DARK, threads_b(DARK), 1440, 900, DARK['under']),
    'ThreadsC.dc.html': ('Project as a pivot', DARK, threads_c(DARK), 1440, 900, DARK['under']),
    'PhoneHome.dc.html': ('Phone: floating tab bar', DARK, phone_a(DARK), 390, 844, DARK['surface']),
    'PhoneProject.dc.html': ('Phone: project tabs', DARK, phone_b(DARK), 390, 844, DARK['surface']),
    'PhoneThread.dc.html': ('Phone: in a thread', DARK, phone_c(DARK), 390, 844, DARK['surface']),
    'PhoneHomeLight.dc.html': ('Phone: floating tab bar, light', LIGHT, phone_a(LIGHT), 390, 844, LIGHT['surface']),
}
for n, (title, t, body, w, h, bg) in files.items():
    open(os.path.join(P, n), 'w').write(page(title, t, body, w, h, bg))
print('ok3', len(files))
