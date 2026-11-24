import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = sys.argv[1]
sys.argv = [sys.argv[0], ROOT]
G4 = {'__file__': os.path.join(HERE, 'gen4.py')}
exec(open(os.path.join(HERE, 'gen4.py')).read(), G4)
g = lambda *ks: [G4[k] for k in ks]
DARK, LIGHT, FONT, MONO, ic, I, mark, micro, page, side_row, iconbtn, btn, header, shell, h1, card, toggle, pill, flat_sidebar, settings_nav0, symbolize, glassify, NAV, P = g(
 'DARK','LIGHT','FONT','MONO','ic','I','mark','micro','page','side_row','iconbtn','btn','header','shell','h1','card','toggle','pill','flat_sidebar','settings_nav','symbolize','glassify','NAV','P')
I.update(robot='<path d="M6 7h8v8H6z"/><path d="M10 4v3"/>', key='<circle cx="7" cy="10" r="3"/><path d="M10 10h7v3"/>', home2='<path d="M4 9 10 4l6 5v7H4z"/><path d="M8 16v-4h4v4"/>')
G4['SYMBOL'].update(robot='smart_toy', key='key', home2='cottage')
G4['BY_PATH'].update({I['robot']: 'smart_toy', I['key']: 'key', I['home2']: 'cottage'})

def settings_nav(t, cur):
    items = [('sun','Appearance'),('robot','Agents'),('cpu','Models and providers'),('bolt','Runs with'),('hand','Permissions'),('home2','Local only'),
             ('shield','Download sources'),('link','Connections'),('coin','Spend and caps'),('bell','Notifications'),('refresh','Server updates'),('info','About')]
    return f'<nav aria-label="Settings" style="flex:0 0 220px;box-sizing:border-box;padding:16px 8px;border-right:1px solid {t["line"]};display:flex;flex-direction:column;gap:2px">' + ''.join(side_row(t, i, l, l == cur) for i, l in items) + '</nav>'

G3, G2 = G4['G3'], G4['G2']
def settings_nav_cur(t, cur):
    cur = NAV['cur'] or cur
    return settings_nav(t, cur)
for ns in (G4, G3, G2): ns['settings_nav'] = settings_nav_cur
navd = G4['navd']

def badge_state(t, kind, text):
    return f'<span style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:{t["sec"]}">{mark(t, kind)}{text}</span>'

def settings_page(t, cur, sub, body, maxw='820px'):
    title = cur
    center = header(t, ['Settings', cur]) + f'''
<div style="flex:1 1 auto;display:flex;flex-wrap:wrap">
  {settings_nav(t, cur)}
  <div style="flex:999 1 520px;min-width:0;max-width:{maxw};box-sizing:border-box;padding:28px 32px;display:flex;flex-direction:column;gap:24px">
    {h1(t, title, sub)}
    {body}
  </div>
</div>'''
    return shell(t, flat_sidebar(t, 'settings'), center)

# ---------- Models and providers ----------
def providers(t):
    def model_row(name, ctx, caps, uses, on=True):
        cp = ''.join(pill(t, c) for c in caps)
        return f'''<div style="display:flex;align-items:center;gap:12px;padding:8px 16px 8px 48px;border-top:1px solid {t['line']};font-size:13px">
  <span style="flex:1 1 220px;min-width:0;display:flex;flex-direction:column;gap:2px"><span style="font-family:{MONO};font-size:13px">{name}</span><span style="font-size:12px;color:{t['muted']}">{ctx} context · used by {uses}</span></span>
  <span style="display:flex;gap:4px;flex-wrap:wrap">{cp}</span>{toggle(t, on, 'Use ' + name)}
</div>'''
    def prov(icon, name, where, state_kind, state, models, open_=True):
        rows = ''.join(model_row(*m) for m in models) if open_ else ''
        chev = ic(I['chevd'] if open_ else I['chev'], 14)
        return f'''<div style="border-top:1px solid {t['line']}">
  <div style="display:flex;align-items:center;gap:12px;padding:12px 16px">
    <span style="color:{t['sec']}">{chev}</span>
    <span style="width:28px;height:28px;border-radius:8px;background:{t['hover']};display:flex;align-items:center;justify-content:center;color:{t['text']}">{ic(I[icon],16)}</span>
    <span style="flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px"><span style="font-size:14px;font-weight:500">{name}</span><span style="font-size:12px;color:{t['muted']}">{where}</span></span>
    {badge_state(t, state_kind, state)}{iconbtn(t,'more','More for ' + name)}
  </div>{rows}
</div>'''
    local = prov('home2','Ollama on the desktop GPU','100.92.14.8:11434 · found 4 models','done','Running',
                 [('qwen3-coder:30b','64k',['Tools'],'coding'),('qwen3.8-27b','32k',['Tools','Reasoning'],'general'),('gemma4-vision','32k',['Vision'],'nothing yet',False)])
    lms = prov('home2','LM Studio on this Mac','localhost:1234 · off while the Mac sleeps','idle','Not running',[],False)
    orr = prov('cpu','OpenRouter','Paid · key stored on the server','done','Verified',
               [('qwen/qwen3-coder','256k',['Tools'],'coding (fallback)'),('anthropic/claude-opus','1M',['Tools','Vision','Reasoning'],'strongest')])
    gai = prov('cpu','Google AI Studio','Free tier · may train on prompts','needs','Rate-limited',[],False)
    groq = prov('cpu','Groq (mine)','No key yet','idle','No key',[],False)
    body = f'''
<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
  <span style="flex:1 1 260px;height:32px;box-sizing:border-box;padding:0 10px;border-radius:6px;border:1px solid {t['lines']};display:flex;align-items:center;gap:8px;color:{t['muted']};font-size:13px">{ic(I['search'],14)}Search providers and models</span>
  {btn(t,'Check all',small=False)}{btn(t,'Add a provider',True)}
</div>
{card(t, f'<div style="padding:12px 16px 4px">{micro(t,"On your computers")}</div>' + local + lms)}
{card(t, f'<div style="padding:12px 16px 4px">{micro(t,"Cloud")}</div>' + orr + gai + groq)}
<p style="margin:0;font-size:12px;color:{t['muted']}">Keys stay on the server, never in the browser. Warpcore checks each provider when you open this page.</p>'''
    return settings_page(t, 'Models and providers', 'Where answers come from. Turn a model on to let chats and tasks use it.', body)

# ---------- Add a provider ----------
def add_provider(t):
    def opt(icon, name, note, cur=False):
        return f'<button type="button" aria-pressed="{"true" if cur else "false"}" style="display:flex;align-items:center;gap:10px;width:100%;padding:8px 10px;border-radius:6px;border:0;background:{t["sel"] if cur else "transparent"};color:{t["text"]};font:inherit;text-align:left"><span style="color:{t["sec"]}">{ic(I[icon],16)}</span><span style="flex:1;display:flex;flex-direction:column"><span style="font-size:13px;font-weight:{500 if cur else 400}">{name}</span><span style="font-size:12px;color:{t["muted"]}">{note}</span></span></button>'
    left = f'''<div style="flex:0 0 240px;border-right:1px solid {t['line']};padding:12px 8px;display:flex;flex-direction:column;gap:2px">
  {micro(t,'On your computers',';padding:4px 10px')}
  {opt('home2','Ollama','localhost:11434, no key',True)}{opt('home2','LM Studio','localhost:1234, no key')}{opt('server','Any OpenAI-compatible server','Your own address')}
  {micro(t,'Recommended',';padding:12px 10px 4px')}
  {opt('cpu','OpenRouter','Many models, one key')}{opt('cpu','Anthropic','Claude models')}{opt('cpu','Groq','Fast open models')}
  <div style="padding:8px 10px;font-size:12px;color:{t['atext']}">More providers</div>
</div>'''
    models = [('qwen3-coder:30b','64k',True),('qwen3.8-27b','32k',True),('gemma4-vision','32k',False),('nomic-embed-text','8k',False)]
    mr = ''.join(f'<label style="display:flex;align-items:center;gap:10px;padding:8px 0;border-top:1px solid {t["line"]};font-size:13px"><span style="width:16px;height:16px;border-radius:4px;border:1px solid {t["fill"] if on else t["lines"]};background:{t["fill"] if on else "transparent"};color:#fff;display:flex;align-items:center;justify-content:center">{ic(I["check"],12) if on else ""}</span><span style="flex:1;font-family:{MONO}">{n}</span><span style="font-size:12px;color:{t["muted"]}">{c} context</span></label>' for n,c,on in models)
    right = f'''<div style="flex:1 1 auto;min-width:0;padding:16px 20px;display:flex;flex-direction:column;gap:14px">
  <div style="display:flex;gap:12px;flex-wrap:wrap"><label style="flex:1 1 200px;display:flex;flex-direction:column;gap:6px;font-size:13px;color:{t['sec']}">Name<span style="height:32px;box-sizing:border-box;padding:0 10px;border-radius:6px;border:1px solid {t['lines']};display:flex;align-items:center;color:{t['text']};font-size:14px">Ollama on the desktop GPU</span></label></div>
  <label style="display:flex;flex-direction:column;gap:6px;font-size:13px;color:{t['sec']}">Address<span style="height:32px;box-sizing:border-box;padding:0 10px;border-radius:6px;border:1px solid {t['lines']};display:flex;align-items:center;color:{t['text']};font-family:{MONO};font-size:13px">http://100.92.14.8:11434/v1</span></label>
  <div style="display:flex;gap:8px;align-items:flex-end"><label style="flex:1;display:flex;flex-direction:column;gap:6px;font-size:13px;color:{t['sec']}">Key (optional for local servers)<span style="height:32px;box-sizing:border-box;padding:0 10px;border-radius:6px;border:1px solid {t['lines']};display:flex;align-items:center;color:{t['muted']};font-size:14px">None</span></label>{btn(t,'Test')}</div>
  <div style="display:flex;align-items:center;gap:8px;font-size:13px">{mark(t,'done')}Reached it in 40 ms. Found 4 models.</div>
  <div style="display:flex;flex-direction:column"><div style="display:flex;justify-content:space-between;padding-bottom:6px;font-size:13px;color:{t['sec']}"><span>Pick the models to use</span><span style="color:{t['muted']}">Or type a model ID</span></div>{mr}</div>
</div>'''
    dialog = f'''<div role="dialog" aria-modal="true" aria-labelledby="ap" style="width:760px;max-width:calc(100% - 32px);background:{t['pop']};border:1px solid {t['line']};border-radius:12px;box-shadow:0 16px 48px rgba(0,0,0,{0.44 if t is DARK else 0.16}), 0 2px 6px rgba(0,0,0,0.2);display:flex;flex-direction:column">
  <div style="display:flex;align-items:center;padding:14px 16px 12px 20px;border-bottom:1px solid {t['line']}"><h2 id="ap" style="margin:0;flex:1;font-size:15px;font-weight:600">Add a provider</h2>{iconbtn(t,'x','Close')}</div>
  <div style="display:flex;min-height:420px">{left}{right}</div>
  <div style="display:flex;justify-content:flex-end;gap:8px;padding:12px 16px;border-top:1px solid {t['line']}">{btn(t,'Cancel')}{btn(t,'Add with 2 models',True)}</div>
</div>'''
    return f'''<div style="min-height:900px;position:relative;display:flex;align-items:center;justify-content:center;background:{t['surface']};color:{t['text']};font-family:{FONT};-webkit-font-smoothing:antialiased">
  <div aria-hidden="true" style="position:absolute;inset:0;background:rgba(0,0,0,{0.5 if t is DARK else 0.24})"></div>
  <div style="position:relative;width:100%;display:flex;justify-content:center;padding:40px 0">{dialog}</div>
</div>'''

# ---------- Agents ----------
def agents(t):
    def agent(name, how, signed, mode, model, default=False):
        return card(t, f'''<div style="display:flex;align-items:center;gap:12px;padding:14px 16px">
  <span style="width:32px;height:32px;border-radius:8px;background:{t['hover']};display:flex;align-items:center;justify-content:center">{ic(I['robot'],18)}</span>
  <span style="flex:1;display:flex;flex-direction:column;gap:2px"><span style="font-size:14px;font-weight:500;display:flex;gap:8px;align-items:center">{name}{pill(t,'Default') if default else ''}</span><span style="font-size:12px;color:{t['muted']}">{how}</span></span>
  {badge_state(t, 'done' if signed else 'idle', 'Signed in' if signed else 'Not signed in')}
</div>
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:0;border-top:1px solid {t['line']}">
  <div style="padding:10px 16px;display:flex;flex-direction:column;gap:2px"><span style="font-size:12px;color:{t['muted']}">Model</span><span style="font-size:13px">{model}</span></div>
  <div style="padding:10px 16px;display:flex;flex-direction:column;gap:2px"><span style="font-size:12px;color:{t['muted']}">Permission mode</span><span style="font-size:13px">{mode}</span></div>
  <div style="padding:10px 16px;display:flex;flex-direction:column;gap:2px"><span style="font-size:12px;color:{t['muted']}">Approved rules</span><span style="font-size:13px">3 · <a href="#" style="text-decoration:none">Review</a></span></div>
</div>''')
    body = f'''
{agent('Claude Code','Managed by Warpcore · 2.1.319 in each task sandbox',True,'Auto','From the setup (coding)',True)}
{agent('Codex','Your own installation on this Mac',True,'Ask each step','From the setup (coding)')}
{agent('OpenCode','Managed by Warpcore · not used yet',False,'Auto','From the setup')}
{card(t, f'<div style="padding:14px 16px;display:flex;flex-direction:column;gap:12px"><h2 style="margin:0;font-size:15px;font-weight:600">Instructions every agent reads</h2><p style="margin:0;font-size:13px;line-height:20px;color:{t["sec"]}">Each project’s <code style="font-family:{MONO};font-size:12px;background:{t["hover"]};padding:1px 5px;border-radius:4px">AGENTS.md</code> is read first. These apply when a project has none.</p><div style="min-height:72px;border:1px solid {t["lines"]};border-radius:8px;padding:8px 10px;font-size:13px;line-height:20px;color:{t["text"]}">Plain language. Run the checks before you say it’s done.</div></div>')}'''
    return settings_page(t, 'Agents', 'The coding agents tasks can run. Pick a default; each project or setup can choose another.', body)

# ---------- Local only (self-host) ----------
def local_only(t):
    stops = [('OpenRouter','Paid fallback for coding and strongest'),('Google AI Studio','Free general model'),('Claude Code on Anthropic','Tasks set to the strongest alias')]
    keeps = [('Ollama on the desktop GPU','coding and general, on your GPU'),('Synapse on Voyager-2','Workspace context, over Tailscale'),('Download sources','Reads only, through the gate')]
    li = lambda rows, kind: ''.join(f'<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-top:1px solid {t["line"]};font-size:13px">{mark(t,kind)}<span style="flex:1;display:flex;flex-direction:column"><span>{a}</span><span style="font-size:12px;color:{t["muted"]}">{b}</span></span></div>' for a,b in rows)
    body = f'''
{card(t, f'<div style="padding:16px;display:flex;align-items:flex-start;gap:14px"><span style="flex:1;display:flex;flex-direction:column;gap:6px"><span style="font-size:15px;font-weight:600">Keep everything on your computers</span><span style="font-size:13px;line-height:20px;color:{t["sec"]}">The server’s gateway refuses every cloud model while this is on, so nothing you type leaves your machines and Tailscale. It’s enforced, not a warning.</span></span>{toggle(t, False, "Keep everything on your computers")}</div>')}
<div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start">
  {card(t, f'<div style="padding:12px 16px 4px">{micro(t,"Stops working while on")}</div><div style="padding:0 16px 8px">{li(stops,"fail")}</div>', 'flex:1 1 300px;min-width:0')}
  {card(t, f'<div style="padding:12px 16px 4px">{micro(t,"Keeps working")}</div><div style="padding:0 16px 8px">{li(keeps,"done")}</div>', 'flex:1 1 300px;min-width:0')}
</div>
{card(t, f'<div style="padding:14px 16px;display:flex;flex-direction:column;gap:6px"><span style="font-size:14px;font-weight:500">When a task needs a cloud model</span><span style="font-size:13px;line-height:20px;color:{t["sec"]}">It waits and asks you, instead of falling back. You can allow one task without turning this off.</span></div>')}'''
    return settings_page(t, 'Local only', 'Run Warpcore with only the models and services on your own computers.', body)

files = {
  'Settings.dc.html': ('Settings: models and providers', DARK, providers(DARK), 1440, 1000, DARK['under']),
  'Spend.dc.html': ('Spend and caps', LIGHT, G2['spend'](LIGHT), 1440, 1000, LIGHT['under']),
  'SettingsRunsWith.dc.html': ('Settings: runs with', DARK, G4['runs_with_modes'](navd('Runs with', G3['settings_runs'], DARK), DARK), 1440, 900, DARK['under']),
  'Connections.dc.html': ('Settings: connections', DARK, navd('Connections', G3['connections'], DARK), 1440, 900, DARK['under']),
  'Permissions.dc.html': ('Settings: permissions', DARK, G4['permissions'](DARK), 1440, 1100, DARK['under']),
  'AddProvider.dc.html': ('Add a provider', DARK, add_provider(DARK), 1440, 900, DARK['surface']),
  'SettingsAgents.dc.html': ('Settings: agents', DARK, agents(DARK), 1440, 900, DARK['under']),
  'SettingsLocalOnly.dc.html': ('Settings: local only', LIGHT, local_only(LIGHT), 1440, 900, LIGHT['under']),
}
for n, (title, t, body, w, h, bg) in files.items():
    html = symbolize(glassify(page(title, t, body, w, h, bg)))
    open(os.path.join(P, n), 'w').write(html)
print('ok5', list(files))
