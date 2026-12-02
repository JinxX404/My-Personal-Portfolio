FONTS['d']='family=Archivo:wdth,wght@62..125,400..900&family=Alexandria:wght@400;500;700;800&family=JetBrains+Mono:wght@400;500'
NAV_D=[('work',('Work','الأعمال')),('services',('Services','الخدمات')),('experience',('Experience','الخبرة')),('education',('Education','التعليم')),('skills',('Skills','المهارات')),('contact',('Contact','تواصل'))]
exec(open("d_motion.py").read())
CSS_D=COMMON_MB+"""
:root{--bg:#EDEBE5;--ink:#141414;--mute:#5F5D58;--line:#CFCCC4;--acc:#E4471B;--card:#F6F5F1;--node:#141414}
html.dark{--bg:#0F0F0E;--ink:#ECEAE3;--mute:#9A978F;--line:#2A2926;--acc:#FF6A3D;--card:#171716;--node:#ECEAE3}
html{color-scheme:light;scroll-behavior:smooth}html.dark{color-scheme:dark}
body{background:var(--bg);color:var(--ink);font:400 16px/1.6 Archivo,system-ui,sans-serif;font-variation-settings:"wdth" 100}
html[lang=ar] body{font-family:Alexandria,Archivo,sans-serif;font-size:15.5px}
.mono{font:500 12px 'JetBrains Mono',monospace;letter-spacing:.05em;text-transform:uppercase;color:var(--mute)}
html[lang=ar] .mono{font-family:Alexandria;letter-spacing:0;text-transform:none;font-size:13px}
.cond{font-weight:850;font-variation-settings:"wdth" 62;text-transform:uppercase;letter-spacing:-.01em}
html[lang=ar] .cond{font-family:Alexandria;font-weight:800;text-transform:none;letter-spacing:0}
.top{display:flex;justify-content:space-between;align-items:center;gap:16px;padding:18px 32px}
.top a,.top button{font:500 13px 'JetBrains Mono',monospace;text-transform:uppercase;letter-spacing:.04em;text-decoration:none;color:inherit;background:none;border:0;cursor:pointer}
html[lang=ar] .top a,html[lang=ar] .top button{font-family:Alexandria;text-transform:none;letter-spacing:0;font-size:14px}
.top .r{display:flex;gap:20px}.top a:hover,.top button:hover{color:var(--acc)}
.hero{min-height:calc(100svh - 92px);display:flex;flex-direction:column;justify-content:flex-end;padding:0 32px 36px;border-bottom:2px solid var(--ink)}
.big{font-size:clamp(56px,11.4vw,250px);line-height:.86;overflow:hidden;padding-bottom:.02em}
html[lang=ar] .big{font-size:clamp(64px,13vw,240px);line-height:1.2}
@keyframes up{from{transform:translateY(105%)}to{transform:none}}
.hero-row{display:flex;justify-content:space-between;align-items:baseline;gap:20px;flex-wrap:wrap;margin-top:28px;font-size:18px}
.hero-row .role{font-weight:600}
.layout{display:grid;grid-template-columns:minmax(0,4fr) minmax(0,8fr);gap:64px;padding:0 32px;max-width:1440px;margin:0 auto}
.side{position:sticky;top:0;height:100vh;padding:56px 0 32px;display:flex;flex-direction:column}
.side p{color:var(--mute);max-width:360px}
.toc{margin-top:36px;display:grid;gap:2px}
.toc a{display:flex;align-items:center;gap:12px;text-decoration:none;color:var(--mute);padding:5px 0;font-weight:600;font-size:15px}
.toc a i{font:500 11px 'JetBrains Mono',monospace;font-style:normal;width:22px}
.toc a:after{content:"";height:2px;width:0;background:var(--acc);transition:width .25s}
.toc a.on,.toc a:hover{color:var(--ink)}.toc a.on:after{width:36px}
.side .lk{margin-top:auto;display:flex;flex-wrap:wrap;gap:8px 18px;font-size:14px}.side .lk a{text-decoration:none;color:var(--mute)}.side .lk a:hover{color:var(--acc)}
.main{padding:56px 0 40px;min-width:0}
.sec{padding-bottom:96px;scroll-margin-top:16px}
.sh{display:flex;justify-content:space-between;align-items:baseline;gap:16px;border-bottom:2px solid var(--ink);padding-bottom:10px;margin-bottom:6px}
.sh h2{font-size:clamp(34px,3.6vw,52px);line-height:1}
.sh a{font:500 13px 'JetBrains Mono',monospace;text-decoration:none}.sh a:hover{color:var(--acc)}
.pl a{display:grid;grid-template-columns:44px minmax(0,1fr) minmax(0,220px);align-items:center;gap:20px;padding:18px 0;border-bottom:1px solid var(--line);text-decoration:none}
.pl .n{font:500 13px 'JetBrains Mono',monospace;color:var(--mute)}
.pl h3{font-size:clamp(30px,4vw,60px);line-height:1;font-family:Archivo;font-weight:850;font-variation-settings:"wdth" 70;text-transform:uppercase;transition:color .2s,transform .3s}
.pl a:hover h3{color:var(--acc);transform:translateX(8px)}html[dir=rtl] .pl a:hover h3{transform:translateX(-8px)}
.pl .m{font-size:14px;color:var(--mute);text-align:end}.pl .m b{display:block;font:500 12px 'JetBrains Mono',monospace;color:var(--ink);margin-bottom:4px}
html[lang=ar] .pl .m b{font-family:Alexandria}
.follow{position:fixed;top:0;left:0;width:340px;aspect-ratio:16/10;object-fit:cover;pointer-events:none;opacity:0;transition:opacity .2s;z-index:9;border:2px solid var(--ink)}
.more{margin-top:40px}.more-h{display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;gap:12px}
.more-h .ctl{display:flex;gap:8px}.more-h button{width:36px;height:36px;border-radius:50%;border:1px solid var(--line);background:none;color:var(--ink);cursor:pointer}
.strip{display:flex;gap:18px;overflow-x:auto;scroll-snap-type:x mandatory;padding-bottom:12px;scrollbar-width:thin;align-items:flex-start}
.strip a{flex:0 0 auto;width:300px;scroll-snap-align:start;text-decoration:none}
.strip a:nth-child(even){width:250px;margin-top:28px}
.strip img{width:100%;aspect-ratio:16/10;object-fit:cover;border:1px solid var(--line);border-radius:10px}
.strip a:nth-child(even) img{aspect-ratio:4/5}
.strip h3{font-size:17px;font-weight:700;margin-top:10px;display:flex;justify-content:space-between;gap:10px}
.strip p{font-size:14px;color:var(--mute)}.strip .sel{display:none}
.srv{display:grid;grid-template-columns:1fr 1fr;border-inline-start:1px solid var(--line)}
.srv>div{padding:22px 24px 26px;border-bottom:1px solid var(--line);border-inline-end:1px solid var(--line)}
.srv .k{font-size:44px;line-height:1;color:var(--acc)}.srv h3{font-size:18px;font-weight:700;margin:10px 0 4px}.srv p{color:var(--mute);font-size:15px}
.erow{display:grid;grid-template-columns:170px minmax(0,1fr);gap:24px;padding:18px 0;border-bottom:1px solid var(--line)}
.erow h3{font-size:18px;font-weight:700;line-height:1.3}.erow .org{color:var(--acc);font-size:15px}.erow p{color:var(--mute);font-size:15px;margin-top:4px}
.map{position:relative;aspect-ratio:16/9;border:1px solid var(--line);border-radius:14px;background:var(--card);overflow:hidden;margin-top:18px}
.map canvas{width:100%;height:100%;display:block;touch-action:none;cursor:grab}
.cap{margin-top:8px}
.skl{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px;margin-top:22px}.skl ul{margin-top:8px;display:grid;gap:3px;font-size:15px}
.ct p{font-size:18px;max-width:520px;margin-top:14px}.ct .mail{display:inline-block;margin-top:10px;font-size:clamp(40px,6vw,96px);line-height:1;text-decoration:none}.ct .mail:hover{color:var(--acc)}
.ct .lk{display:flex;flex-wrap:wrap;gap:22px;margin-top:22px;font:500 14px 'JetBrains Mono',monospace}
.mbar{display:none}
@media (max-width:900px){
 .top{padding:14px 18px}.hero{min-height:auto;padding:12vh 18px 28px}
 .big{font-size:20.5vw;line-height:.88}html[lang=ar] .big{font-size:26vw;line-height:1.15}
 .hero-row{font-size:16px}
 .mbar{display:flex;position:sticky;top:0;z-index:8;background:var(--bg);border-bottom:1px solid var(--line);overflow-x:auto;gap:18px;padding:12px 18px;scrollbar-width:none}
 .mbar a{flex:none;text-decoration:none;font-weight:600;font-size:14px;color:var(--mute)}.mbar a.on{color:var(--ink);box-shadow:inset 0 -2px var(--acc)}
 .layout{grid-template-columns:1fr;gap:0;padding:0 18px}.side{position:static;height:auto;padding:32px 0 0}.toc{display:none}.side .lk{margin-top:20px}
 .main{padding-top:40px}.sec{padding-bottom:64px;scroll-margin-top:56px}
 .pl{display:none}.more{margin-top:18px}.more-h{display:none}.strip .sel{display:block}.strip a{width:78vw}.strip a:nth-child(even){width:66vw;margin-top:0}
 .follow{display:none}.srv{grid-template-columns:1fr}.erow{grid-template-columns:1fr;gap:4px}.skl{grid-template-columns:1fr 1fr}.map{aspect-ratio:1/1}}
"""
CSS_D=CSS_D+CSS_MOTION
def graph_js():
    src=open('build3.py').read()
    a=src.index("    js='''var G=%s,E=%s;"); b=src.index("''' % (json.dumps(GRAPH),json.dumps(EDGES))",a)
    j=src[a+len("    js='''"):b]
    return j % (json.dumps(GRAPH),json.dumps(EDGES))
def style_d(lang):
    d=lang=='ar'; pre='../../' if d else '../'
    href=lambda i: pre+('case-mostashar.html' if i=='f2827b86' else 'projects.html')
    toc=''.join(f'<a href="#{k}"><i>{n+1:02d}</i>{L(lang,v)}</a>' for n,(k,v) in enumerate(NAV_D))
    mbar=''.join(f'<a href="#{k}">{L(lang,v)}</a>' for k,v in NAV_D)
    if not d:
        k=0;parts=[]
        for w in ['Moataz','Mohammed']:
            chs=''
            for ch in w:
                chs+=f'<span class="ch" style="--i:{k}">{ch}</span>'; k+=1
            parts.append(f'<span class="w">{chs}</span>')
        nm=''.join(parts)
    else:
        nm='<span class="w"><span class="ch" style="--i:0">معتز</span></span><span class="w"><span class="ch" style="--i:4">محمد</span></span>'
    tk=''.join(f'<span><bdi>{esc(x)}</bdi></span><span><b>/</b></span>' for g,xs in SKILLS for x in xs)
    pl=''.join(f'<a href="{href(i)}" data-img="{pre}img/{i}-hero.jpg"><span class="n">{k+1:02d}</span><h3><bdi>{esc(name(P[i]))}</bdi></h3><div class="m"><b>{TYPES2[PT[i]][1 if d else 0]} · {year(P[i])}</b>{short(i,lang)}</div></a>' for k,i in enumerate(SELECTED))
    rest=[i for i in ORDER if i not in SELECTED]
    card=lambda i,c='': f'<a class="{c}" href="{href(i)}"><img src="{pre}img/{i}-hero.jpg" alt="" loading="lazy"><h3><bdi>{esc(name(P[i]))}</bdi><span class="mono">{year(P[i])}</span></h3><p>{short(i,lang)}</p></a>'
    strip=''.join(card(i,'sel') for i in SELECTED)+''.join(card(i) for i in rest)
    srv=''.join(f'<div><div class="k cond">{k+1:02d}</div><h3>{T(lang,*a)}</h3><p>{T(lang,*b)}</p></div>' for k,(a,b) in enumerate(SERV))
    def erows(items,kind):
        out=''
        for it in items:
            if kind=='exp': a,b,te,ta,de,da=it; t=T(lang,te,ta); o=''
            else: a,b,te,org,de,da=it; t=f'<bdi>{esc(te)}</bdi>'; o=f'<div class="org"><bdi>{esc(org)}</bdi></div>'
            out+=f'<div class="erow"><div class="mono">{T(lang,a,b)}</div><div><h3>{t}</h3>{o}<p>{T(lang,de,da)}</p></div></div>'
        return out
    skl=''.join(f'<div><span class="mono">{T(lang,*g)}</span><ul>{"".join(f"<li><bdi>{esc(x)}</bdi></li>" for x in xs)}</ul></div>' for g,xs in SKILLS)
    arrows=('→','←') if d else ('←','→')
    body=f'''<script>if(!matchMedia('(prefers-reduced-motion:reduce)').matches)document.documentElement.classList.add('anim')</script><header class="top"><a href="#">{T(lang,'Moataz Mohammed','معتز محمد')}</a><div class="r"><a data-mag href="#work">{T(lang,'Work','الأعمال')}</a><a data-mag href="#contact">{T(lang,'Contact','تواصل')}</a><button data-theme-d data-mag aria-label="Toggle theme">{T(lang,'Theme','الوضع')}</button></div></header>
<section class="hero"><div class="bigwrap"><h1 class="big cond" aria-label="{T(lang,'Moataz Mohammed','معتز محمد')}"><span aria-hidden="true">{nm}</span></h1></div><div class="hero-row"><span class="role" style="--i:0"><bdi>Full-Stack .NET Developer</bdi></span><span class="mono" style="--i:1">{T(lang,'Assiut, Egypt · 3 years of experience','أسيوط، مصر · 3 سنوات خبرة')}</span><span class="hint mono" style="--i:2" aria-hidden="true"><i></i>{T(lang,'Scroll','مرّر للأسفل')}</span></div></section>
<div class="ticker" aria-hidden="true"><div class="tk-in">{tk}{tk}</div></div>
<nav class="mbar" aria-label="{T(lang,'Sections','الأقسام')}">{mbar}</nav>
<div class="layout"><aside class="side"><p>{T(lang,*INTRO)}</p><nav class="toc" aria-label="{T(lang,'Sections','الأقسام')}"><span class="ind" aria-hidden="true"></span>{toc}</nav>{links_row(lang)}</aside>
<main class="main">
<section class="sec" id="work"><div class="sh"><h2 class="cond"><span class="num">01</span>{T(lang,'Work','الأعمال')}</h2><a href="{pre}projects.html">{T(lang,'All 11','الكل (11)')}</a></div><div class="pl">{pl}</div>
<div class="more"><div class="more-h"><span class="mono">{T(lang,'More projects','مشاريع أخرى')}</span><div class="ctl"><button data-mag data-s="-1" aria-label="{T(lang,'Previous','السابق')}">{arrows[0]}</button><button data-mag data-s="1" aria-label="{T(lang,'Next','التالي')}">{arrows[1]}</button></div></div><div class="strip" tabindex="0">{strip}</div></div></section>
<section class="sec" id="services"><div class="sh"><h2 class="cond"><span class="num">02</span>{T(lang,'Services','الخدمات')}</h2></div><div class="srv">{srv}</div></section>
<section class="sec" id="experience"><div class="sh"><h2 class="cond"><span class="num">03</span>{T(lang,'Experience','الخبرة')}</h2></div>{erows(EXP,'exp')}</section>
<section class="sec" id="education"><div class="sh"><h2 class="cond"><span class="num">04</span>{T(lang,'Education','التعليم')}</h2></div>{erows(EDU,'edu')}</section>
<section class="sec" id="skills"><div class="sh"><h2 class="cond"><span class="num">05</span>{T(lang,'Skills','المهارات')}</h2></div>
<figure class="map"><canvas id="g" role="img" aria-label="{T(lang,'Diagram of the tools I use and how they connect: React and Next.js call ASP.NET Core, which uses Entity Framework Core with SQL Server and PostgreSQL.','رسم للأدوات التي أستخدمها وكيف ترتبط: React وNext.js يتصلان بـ ASP.NET Core، الذي يستخدم Entity Framework Core مع SQL Server وPostgreSQL.')}"></canvas></figure><div class="cap mono">{T(lang,'How my stack fits together. You can drag the boxes.','كيف ترتبط الأدوات التي أعمل بها. يمكنك سحب العناصر.')}</div>
<div class="skl">{skl}</div></section>
<section class="sec ct" id="contact"><div class="sh"><h2 class="cond"><span class="num">06</span>{T(lang,'Contact','تواصل')}</h2></div><p>{T(lang,'Email is the easiest way to reach me.','البريد الإلكتروني هو أسهل طريقة للتواصل معي.')}</p><a class="mail cond" data-mag href="mailto:you@example.com" dir="ltr">[email]</a>
<div class="lk"><a data-mag href="https://github.com/JinxX404">GitHub</a><a data-mag href="#linkedin-placeholder">LinkedIn</a><a data-mag href="{CV}">{T(lang,'CV (PDF)','السيرة الذاتية PDF')}</a></div></section>
</main></div><img class="follow" alt="" aria-hidden="true"><div class="prog" aria-hidden="true"></div><div class="cur" aria-hidden="true"></div>'''
    js=JS_MOTION+graph_js().split("var s=document.querySelector('.strip')")[0]
    return page('d',lang,T(lang,'Moataz Mohammed, Full-Stack .NET Developer','معتز محمد، Full-Stack .NET Developer'),CSS_D,body,js)
