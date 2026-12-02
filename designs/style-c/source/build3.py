import os, json, re, html, shutil
src=open('build2.py').read().split("if os.path.exists(OUT)")[0]
exec(src)
OUT='site2'
FONTS={
 'a':'family=Geist:wght@400;500;600&family=Geist+Mono:wght@400;500&family=IBM+Plex+Sans+Arabic:wght@400;500;600',
 'b':'family=Archivo:wdth,wght@62..125,400..900&family=Alexandria:wght@400;600;800&family=JetBrains+Mono:wght@400;500',
 'c':'family=Bricolage+Grotesque:opsz,wght@12..96,400..700&family=JetBrains+Mono:wght@400;500&family=Readex+Pro:wght@400;500;600',
}
INTRO=("I build web applications with ASP.NET Core, Entity Framework Core and SQL Server, and front ends with React and Next.js. I finished the 9-month Professional Web Development Track at ITI in 2026. I live in Assiut, Egypt.",
       "أبني تطبيقات ويب بـ ASP.NET Core وEntity Framework Core وSQL Server، والواجهات بـ React وNext.js. أنهيتُ مسار Professional Web Development Track في ITI لمدة 9 أشهر عام 2026. أعيش في أسيوط، مصر.")
NAV=[('projects',('Projects','المشاريع')),('services',('Services','الخدمات')),('experience',('Experience','الخبرة')),('skills',('Skills','المهارات')),('contact',('Contact','تواصل'))]
def L(lang,pair): return T(lang,*pair)

def page(style,lang,title,css,body,js=''):
    d=lang=='ar'; pre='../../' if d else '../'
    other=f'{"../../" if d else "../ar/"}style-{style}/'
    deft={'a':'light','b':'light','c':'dark','d':'dark'}[style]
    return f'''<!doctype html><html lang="{lang}" dir="{'rtl' if d else 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>{title}</title>
<script>(function(){{var d=document.documentElement,q=new URLSearchParams(location.search).get('theme'),k='mock-style-{style}',t=q||localStorage.getItem(k)||'{deft}';if(t==='dark')d.classList.add('dark');if(q)try{{localStorage.setItem(k,q)}}catch(e){{}}}})()</script>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?{FONTS[style]}&display=swap" rel="stylesheet">
<style>{css}</style></head><body>
<div class="mockbar">{T(lang,f'Style option {style.upper()}, draft mockup, not the live site','الخيار '+style.upper()+'، نموذج مبدئي، ليس الموقع الحالي')} · <a href="{pre}styles/">{T(lang,'All options','كل الخيارات')}</a> · <a href="{other}">{'العربية' if not d else 'English'}</a></div>
{body}
<script>document.querySelectorAll('[data-theme]').forEach(function(b){{b.addEventListener('click',function(){{var d=document.documentElement;d.classList.toggle('dark');try{{localStorage.setItem('mock-style-{style}',d.classList.contains('dark')?'dark':'light')}}catch(e){{}}}})}});{js}</script>
</body></html>'''

def links_row(lang,cls='lk'):
    return f'''<ul class="{cls}"><li><a href="https://github.com/JinxX404">GitHub</a></li><li><a href="#linkedin-placeholder">LinkedIn</a></li><li><a href="mailto:you@example.com">{T(lang,'Email','البريد')}</a></li><li><a href="{CV}">{T(lang,'CV (PDF)','السيرة الذاتية PDF')}</a></li></ul>'''

def exp_items(lang):
    out=[]
    for a,b,te,ta,de,da in EXP: out.append((T(lang,a,b),T(lang,te,ta),'',T(lang,de,da)))
    for a,b,te,org,de,da in EDU: out.append((T(lang,a,b),f'<bdi>{esc(te)}</bdi>',f'<bdi>{esc(org)}</bdi>',T(lang,de,da)))
    return out

COMMON_MB='''.mockbar{font:500 12px/1.4 ui-monospace,monospace;padding:7px 16px;text-align:center;background:#111;color:#eee}.mockbar a{color:#fff;text-decoration:underline}
*{box-sizing:border-box;margin:0;padding:0}img{display:block;max-width:100%}a{color:inherit}ul{list-style:none}
:focus-visible{outline:2px solid var(--acc);outline-offset:3px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
@media (prefers-reduced-motion:reduce){*,*:before,*:after{animation:none!important;transition:none!important;scroll-behavior:auto!important}}'''

# ---------------- STYLE A: Swiss split ----------------
CSS_A=COMMON_MB+'''
:root{--bg:#F4F3EF;--ink:#16161A;--mute:#6A6A70;--line:#DAD8D1;--acc:#2F55D4;--card:#ECEAE4}
html.dark{--bg:#111214;--ink:#ECECEE;--mute:#9A9AA3;--line:#26272B;--acc:#8EA6FF;--card:#18191C}
html{scroll-behavior:smooth;color-scheme:light}html.dark{color-scheme:dark}
body{background:var(--bg);color:var(--ink);font:400 16px/1.65 Geist,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
html[lang=ar] body{font-family:'IBM Plex Sans Arabic',Geist,sans-serif}
.mono{font-family:'Geist Mono',ui-monospace,monospace;font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:var(--mute)}
html[lang=ar] .mono{font-family:'IBM Plex Sans Arabic';letter-spacing:0;text-transform:none;font-size:13px}
.shell{max-width:1240px;margin:0 auto;padding:0 40px;display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:72px}
.side{position:sticky;top:0;height:100vh;padding:72px 0 40px;display:flex;flex-direction:column}
.side h1{font-size:44px;line-height:1.05;font-weight:600;letter-spacing:-.025em}
html[lang=ar] .side h1{letter-spacing:0;line-height:1.25}
.side .role{margin-top:10px;font-size:19px;font-weight:500}
.side .intro{margin-top:20px;color:var(--mute);max-width:420px}
.toc{margin-top:44px;display:grid;gap:4px}
.toc a{display:flex;align-items:center;gap:14px;text-decoration:none;color:var(--mute);padding:4px 0;font-size:14px;font-weight:500}
.toc a:before{content:"";width:28px;height:1px;background:currentColor;transition:width .25s}
.toc a.on,.toc a:hover{color:var(--ink)}.toc a.on:before,.toc a:hover:before{width:60px}
.side-foot{margin-top:auto;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px}
.lk{display:flex;flex-wrap:wrap;gap:18px;font-size:14px}.lk a{text-decoration:none;color:var(--mute)}.lk a:hover{color:var(--acc)}
.tb{display:flex;gap:8px}.tb button,.tb a{font:500 13px inherit;font-family:inherit;border:1px solid var(--line);background:none;color:var(--ink);border-radius:99px;padding:6px 12px;cursor:pointer;text-decoration:none}
.main{padding:72px 0 96px;min-width:0}
.sec{padding-bottom:88px;scroll-margin-top:24px}
.sec>.mono{display:block;margin-bottom:22px}
.prow{display:grid;grid-template-columns:150px minmax(0,1fr);gap:24px;padding:18px;margin:0 -18px;border-radius:12px;text-decoration:none;transition:background .2s}
.prow:hover{background:var(--card)}
.prow img{border-radius:8px;border:1px solid var(--line);aspect-ratio:16/10;object-fit:cover;width:100%}
.prow h3{font-size:18px;font-weight:600;letter-spacing:-.01em;display:flex;gap:10px;align-items:baseline;flex-wrap:wrap}
.prow h3 .mono{font-size:11px}
.prow p{color:var(--mute);font-size:15px;margin-top:4px}
.tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}.tags span{font:500 12px 'Geist Mono',monospace;color:var(--acc);background:color-mix(in srgb,var(--acc) 10%,transparent);padding:2px 8px;border-radius:99px}
.prow:hover h3 span.t{color:var(--acc)}
.all{display:inline-block;margin-top:18px;font-weight:500;color:var(--ink);text-decoration:none;border-bottom:1px solid var(--line)}.all:hover{border-color:var(--acc);color:var(--acc)}
.srv{display:grid;grid-template-columns:1fr 1fr;gap:28px 36px}.srv h3{font-size:16px;font-weight:600}.srv p{color:var(--mute);font-size:15px;margin-top:4px}
.erow{display:grid;grid-template-columns:150px minmax(0,1fr);gap:24px;padding:16px 0;border-top:1px solid var(--line)}
.erow h3{font-size:16px;font-weight:600}.erow .org{color:var(--acc);font-size:15px}.erow p{color:var(--mute);font-size:15px;margin-top:4px}
.sk{display:grid;grid-template-columns:repeat(2,1fr);gap:24px}.sk h3{font-size:14px;color:var(--mute);font-weight:500;margin-bottom:8px}.sk p{font-size:15px}
.ct p{font-size:18px;max-width:520px}.ct .lk{margin-top:18px;font-size:16px}.ct .lk a{color:var(--ink);border-bottom:1px solid var(--line)}
@media (max-width:900px){.shell{grid-template-columns:1fr;gap:0;padding:0 22px}.side{position:static;height:auto;padding:48px 0 8px}.toc{display:none}.side-foot{margin-top:28px}.main{padding-top:40px}
.prow{grid-template-columns:96px minmax(0,1fr);gap:16px;padding:14px 0;margin:0}.srv,.sk{grid-template-columns:1fr}.erow{grid-template-columns:1fr;gap:4px}.side h1{font-size:36px}}'''
def style_a(lang):
    d=lang=='ar'; pre='../../' if d else '../'
    toc=''.join(f'<a href="#{k}">{L(lang,v)}</a>' for k,v in NAV)
    rows=''.join(f'''<a class="prow" href="{pre}{'case-mostashar.html' if i=='f2827b86' else 'projects.html'}"><img src="{pre}img/{i}-hero.jpg" alt="" loading="lazy"><div><h3><span class="t"><bdi>{esc(name(P[i]))}</bdi></span><span class="mono">{TYPES2[PT[i]][1 if d else 0]} · {year(P[i])}</span></h3><p>{short(i,lang)}</p><div class="tags">{''.join(f'<span>{esc(t)}</span>' for t in key(i)[:4])}</div></div></a>''' for i in SELECTED)
    srv=''.join(f'<div><h3>{T(lang,*a)}</h3><p>{T(lang,*b)}</p></div>' for a,b in SERV)
    ex=''.join(f'<div class="erow"><div class="mono">{w}</div><div><h3>{t}</h3>{f"<div class=org>{o}</div>" if o else ""}<p>{p}</p></div></div>' for w,t,o,p in exp_items(lang))
    sk=''.join(f'<div><h3>{T(lang,*g)}</h3><p>{" · ".join(f"<bdi>{esc(x)}</bdi>" for x in xs)}</p></div>' for g,xs in SKILLS)
    body=f'''<div class="shell"><aside class="side"><h1>{T(lang,'Moataz Mohammed','معتز محمد')}</h1><div class="role"><bdi>Full-Stack .NET Developer</bdi></div><p class="intro">{T(lang,*INTRO)}</p>
<nav class="toc" aria-label="{T(lang,'Sections','الأقسام')}">{toc}</nav>
<div class="side-foot">{links_row(lang)}<div class="tb"><button data-theme aria-label="Toggle theme">◐</button></div></div></aside>
<main class="main">
<section class="sec" id="projects"><span class="mono">{T(lang,'Projects','المشاريع')}</span>{rows}<a class="all" href="{pre}projects.html">{T(lang,'All 11 projects','كل المشاريع (11)')}</a></section>
<section class="sec" id="services"><span class="mono">{T(lang,'Services','الخدمات')}</span><div class="srv">{srv}</div></section>
<section class="sec" id="experience"><span class="mono">{T(lang,'Experience and education','الخبرة والتعليم')}</span>{ex}</section>
<section class="sec" id="skills"><span class="mono">{T(lang,'Skills','المهارات')}</span><div class="sk">{sk}</div></section>
<section class="sec ct" id="contact"><span class="mono">{T(lang,'Contact','تواصل')}</span><p>{T(lang,'Email is the easiest way to reach me.','البريد الإلكتروني هو أسهل طريقة للتواصل معي.')}</p>{links_row(lang)}</section>
</main></div>'''
    js='''var ls=[].slice.call(document.querySelectorAll('.toc a'));var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){ls.forEach(function(a){a.classList.toggle('on',a.getAttribute('href')==='#'+e.target.id)})}})},{rootMargin:'-40% 0px -55% 0px'});document.querySelectorAll('.sec').forEach(function(s){io.observe(s)});'''
    return page('a',lang,T(lang,'Moataz Mohammed, Full-Stack .NET Developer','معتز محمد، Full-Stack .NET Developer'),CSS_A,body,js)

# ---------------- STYLE B: Bold type ----------------
CSS_B=COMMON_MB+'''
:root{--bg:#ECEAE3;--ink:#121212;--mute:#5E5C57;--line:#121212;--acc:#E8471C}
html.dark{--bg:#0F0F0E;--ink:#ECEAE3;--mute:#9A978F;--line:#ECEAE3;--acc:#FF6A3D}
html{color-scheme:light}html.dark{color-scheme:dark}
body{background:var(--bg);color:var(--ink);font:400 17px/1.55 Archivo,system-ui,sans-serif;font-variation-settings:"wdth" 100}
html[lang=ar] body{font-family:Alexandria,Archivo,sans-serif}
.wrap{padding:0 32px}
.top{display:flex;justify-content:space-between;align-items:center;padding:18px 32px;font:500 13px 'JetBrains Mono',monospace;text-transform:uppercase;letter-spacing:.04em;gap:16px;flex-wrap:wrap}
html[lang=ar] .top{font-family:Alexandria;text-transform:none;letter-spacing:0}
.top nav{display:flex;gap:22px;flex-wrap:wrap}.top a{text-decoration:none}.top a:hover{color:var(--acc)}
.top button{font:inherit;background:none;border:0;color:inherit;cursor:pointer}
.hero{padding:10vh 32px 0;border-bottom:2px solid var(--line)}
.big{font-weight:850;font-variation-settings:"wdth" 62;text-transform:uppercase;font-size:clamp(56px,11.4vw,250px);line-height:.86;letter-spacing:-.02em;overflow:hidden}
html[lang=ar] .big{font-family:Alexandria;font-weight:800;text-transform:none;font-size:clamp(64px,13vw,240px);line-height:1.2;letter-spacing:0}
.big span{display:inline-block;animation:up .9s cubic-bezier(.2,.7,.1,1) both}.big span+span{margin-inline-start:.16em}.big span+span{animation-delay:.08s}
@keyframes up{from{transform:translateY(105%)}to{transform:none}}
.big .o{color:var(--acc)}
.hero-meta{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:24px;padding:12vh 0 32px;font-size:15px}
.hero-meta b{display:block;font:500 12px 'JetBrains Mono',monospace;text-transform:uppercase;letter-spacing:.05em;color:var(--mute);margin-bottom:6px}
html[lang=ar] .hero-meta b{font-family:Alexandria;letter-spacing:0;text-transform:none;font-size:13px}
.hero-meta p{max-width:360px}
.sh{display:flex;justify-content:space-between;align-items:baseline;padding:56px 32px 16px;border-bottom:2px solid var(--line);gap:16px}
.sh h2{font-weight:800;font-variation-settings:"wdth" 70;text-transform:uppercase;font-size:clamp(32px,4vw,56px);line-height:1}
html[lang=ar] .sh h2{font-family:Alexandria;text-transform:none}
.sh a{font:500 14px 'JetBrains Mono',monospace;text-decoration:none}.sh a:hover{color:var(--acc)}
.pl a{display:grid;grid-template-columns:70px minmax(0,1fr) auto;align-items:center;gap:24px;padding:20px 32px;border-bottom:1px solid color-mix(in srgb,var(--line) 30%,transparent);text-decoration:none;position:relative}
.pl .n{font:500 14px 'JetBrains Mono',monospace;color:var(--mute)}
.pl h3{font-weight:800;font-variation-settings:"wdth" 75;font-size:clamp(30px,5vw,76px);line-height:1;text-transform:uppercase;letter-spacing:-.01em;transition:color .2s,transform .3s}
html[lang=ar] .pl h3{font-family:Archivo}
.pl a:hover h3{color:var(--acc);transform:translateX(8px)}html[dir=rtl] .pl a:hover h3{transform:translateX(-8px)}
.pl .m{text-align:end;font-size:14px;color:var(--mute);max-width:300px}
.pl .m small{display:block;font:500 12px 'JetBrains Mono',monospace;color:var(--ink);margin-bottom:4px}
.pl .thumb{display:none}
.follow{position:fixed;top:0;left:0;width:340px;aspect-ratio:16/10;pointer-events:none;opacity:0;transition:opacity .2s;z-index:5;border:2px solid var(--ink);object-fit:cover}
.grid4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border-bottom:2px solid var(--line)}
.grid4>div{padding:28px 32px 36px;border-inline-end:1px solid color-mix(in srgb,var(--line) 30%,transparent)}
.grid4 .k{font-weight:850;font-variation-settings:"wdth" 62;font-size:64px;line-height:1;color:var(--acc)}
.grid4 h3{font-size:19px;font-weight:700;margin:14px 0 6px}.grid4 p{color:var(--mute);font-size:15px}
.ex{display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}.ex>div{padding:26px 32px 32px;border-inline-end:1px solid color-mix(in srgb,var(--line) 30%,transparent);border-bottom:2px solid var(--line)}
.ex .w{font:500 12px 'JetBrains Mono',monospace;color:var(--mute)}html[lang=ar] .ex .w{font-family:Alexandria}
.ex h3{font-size:19px;font-weight:700;margin-top:10px;line-height:1.25}.ex .org{color:var(--acc);font-size:15px;margin-top:4px}.ex p{font-size:15px;color:var(--mute);margin-top:8px}
.skills{padding:28px 32px 40px;border-bottom:2px solid var(--line);font-weight:700;font-variation-settings:"wdth" 80;font-size:clamp(22px,2.6vw,38px);line-height:1.35}
.skills em{font-style:normal;color:var(--acc);margin:0 .3em}
.skills small{display:block;font:500 12px 'JetBrains Mono',monospace;color:var(--mute);margin:18px 0 4px;text-transform:uppercase}
html[lang=ar] .skills small{font-family:Alexandria;text-transform:none}
.contact{padding:48px 32px 64px}.contact p{max-width:520px}
.contact .mail{display:block;margin-top:14px;font-weight:850;font-variation-settings:"wdth" 62;font-size:clamp(44px,8vw,128px);line-height:1;text-decoration:none;text-transform:uppercase}
.contact .mail:hover{color:var(--acc)}
.contact .lk{display:flex;gap:24px;flex-wrap:wrap;margin-top:28px;font:500 14px 'JetBrains Mono',monospace}
@media (max-width:900px){.top nav{display:none}.big{font-size:20.5vw;line-height:.88}.hero-meta>div:last-child{grid-column:1/-1}html[lang=ar] .big{font-size:26vw;line-height:1.15}.big span{display:block}.big span+span{margin:0}.hero{padding-top:6vh!important}.hero-meta{padding-top:5vh!important}.wrap,.hero,.top{padding-left:18px;padding-right:18px}.hero-meta{grid-template-columns:1fr 1fr}.grid4,.ex{grid-template-columns:1fr}.grid4>div,.ex>div{border-inline-end:0;border-bottom:1px solid color-mix(in srgb,var(--line) 30%,transparent);padding:22px 18px}
.sh{padding:44px 18px 12px}.pl a{grid-template-columns:1fr;gap:6px;padding:18px}.pl .n{display:none}.pl .m{text-align:start}.pl .thumb{display:block;aspect-ratio:16/9;object-fit:cover;border:2px solid var(--ink);margin-bottom:8px}.follow{display:none}.skills,.contact{padding-left:18px;padding-right:18px}}'''
def style_b(lang):
    d=lang=='ar'; pre='../../' if d else '../'
    nav=''.join(f'<a href="#{k}">{L(lang,v)}</a>' for k,v in NAV)
    name_html='<span>Moataz</span><span class="o">Mohammed</span>' if not d else '<span>معتز</span><span class="o">محمد</span>'
    rows=''.join(f'''<a href="{pre}{'case-mostashar.html' if i=='f2827b86' else 'projects.html'}" data-img="{pre}img/{i}-hero.jpg"><span class="n">{k+1:02d}</span><div><img class="thumb" src="{pre}img/{i}-hero.jpg" alt="" loading="lazy"><h3><bdi>{esc(name(P[i]))}</bdi></h3></div><div class="m"><small>{TYPES2[PT[i]][1 if d else 0]} · {year(P[i])}</small>{short(i,lang)}</div></a>''' for k,i in enumerate(SELECTED))
    srv=''.join(f'<div><div class="k">{k+1:02d}</div><h3>{T(lang,*a)}</h3><p>{T(lang,*b)}</p></div>' for k,(a,b) in enumerate(SERV))
    ex=''.join(f'<div><div class="w">{w}</div><h3>{t}</h3>{f"<div class=org>{o}</div>" if o else ""}<p>{p}</p></div>' for w,t,o,p in exp_items(lang))
    sk=''.join(f'<small>{T(lang,*g)}</small>'+'<em>/</em>'.join(f'<bdi>{esc(x)}</bdi>' for x in xs) for g,xs in SKILLS)
    body=f'''<header class="top"><a href="#">{T(lang,'Moataz Mohammed','معتز محمد')}</a><nav>{nav}</nav><button data-theme aria-label="Toggle theme">{T(lang,'Theme','الوضع')}</button></header>
<section class="hero"><h1 class="big">{name_html}</h1>
<div class="hero-meta"><div><b>{T(lang,'Role','الدور')}</b><bdi>Full-Stack .NET Developer</bdi></div><div><b>{T(lang,'Based in','المكان')}</b>{T(lang,'Assiut, Egypt','أسيوط، مصر')}</div><div><b>{T(lang,'Experience','الخبرة')}</b>{T(lang,'3 years','3 سنوات')}</div><div><b>{T(lang,'About','نبذة')}</b><p>{T(lang,*INTRO)}</p></div></div></section>
<div class="sh" id="projects"><h2>{T(lang,'Projects','المشاريع')}</h2><a href="{pre}projects.html">{T(lang,'All 11','الكل (11)')}</a></div>
<div class="pl">{rows}</div>
<div class="sh" id="services"><h2>{T(lang,'Services','الخدمات')}</h2></div><div class="grid4">{srv}</div>
<div class="sh" id="experience"><h2>{T(lang,'Experience and education','الخبرة والتعليم')}</h2></div><div class="ex">{ex}</div>
<div class="sh" id="skills"><h2>{T(lang,'Skills','المهارات')}</h2></div><div class="skills">{sk}</div>
<section class="contact" id="contact"><p>{T(lang,'Email is the easiest way to reach me.','البريد الإلكتروني هو أسهل طريقة للتواصل معي.')}</p><a class="mail" href="mailto:you@example.com" dir="ltr">[email]</a>
<div class="lk"><a href="https://github.com/JinxX404">GitHub</a><a href="#linkedin-placeholder">LinkedIn</a><a href="{CV}">{T(lang,'CV (PDF)','السيرة الذاتية PDF')}</a></div></section>
<img class="follow" alt="" aria-hidden="true">'''
    js='''var f=document.querySelector('.follow');if(matchMedia('(hover:hover) and (min-width:901px)').matches&&!matchMedia('(prefers-reduced-motion:reduce)').matches){document.querySelectorAll('.pl a').forEach(function(a){a.addEventListener('mouseenter',function(){f.src=a.dataset.img;f.style.opacity=1});a.addEventListener('mouseleave',function(){f.style.opacity=0})});addEventListener('mousemove',function(e){f.style.transform='translate('+(e.clientX+24)+'px,'+(e.clientY-110)+'px)'})}'''
    return page('b',lang,T(lang,'Moataz Mohammed, Full-Stack .NET Developer','معتز محمد، Full-Stack .NET Developer'),CSS_B,body,js)

# ---------------- STYLE C: Interactive system map + filmstrip ----------------
CSS_C=COMMON_MB+'''
:root{--bg:#F2F1EC;--ink:#15171A;--mute:#666A70;--line:#D9D7D0;--acc:#0F8A5F;--card:#FFFFFF;--node:#15171A}
html.dark{--bg:#0C0E11;--ink:#E8EAED;--mute:#8C929B;--line:#22262C;--acc:#5BD6A2;--card:#14171B;--node:#E8EAED}
html{color-scheme:light}html.dark{color-scheme:dark}
body{background:var(--bg);color:var(--ink);font:400 16px/1.6 'Bricolage Grotesque',system-ui,sans-serif}
html[lang=ar] body{font-family:'Readex Pro','Bricolage Grotesque',sans-serif}
.mono{font:500 12px 'JetBrains Mono',monospace;letter-spacing:.04em;text-transform:uppercase;color:var(--mute)}
html[lang=ar] .mono{font-family:'Readex Pro';letter-spacing:0;text-transform:none;font-size:13px}
.wrap{max-width:1320px;margin:0 auto;padding:0 36px}
.top{display:flex;justify-content:space-between;align-items:center;padding:20px 0;gap:16px;flex-wrap:wrap}
.top b{font-weight:600}.top nav{display:flex;gap:22px;font-size:15px;flex-wrap:wrap}.top a{text-decoration:none;color:var(--mute)}.top a:hover{color:var(--ink)}
.top button{font:inherit;font-size:14px;border:1px solid var(--line);background:none;color:var(--ink);border-radius:99px;padding:5px 12px;cursor:pointer}
.hero{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:40px;align-items:center;min-height:min(78vh,720px);padding:24px 0 40px}
.hero h1{font-size:clamp(44px,5.4vw,80px);line-height:1;letter-spacing:-.035em;font-weight:600;font-variation-settings:"opsz" 96}
html[lang=ar] .hero h1{letter-spacing:0;line-height:1.2}
.hero .role{margin-top:14px;font-size:20px;color:var(--acc);font-weight:500}
.hero p{margin-top:18px;color:var(--mute);max-width:460px;font-size:17px}
.hero .lk{display:flex;gap:10px;flex-wrap:wrap;margin-top:26px}.hero .lk a{border:1px solid var(--line);border-radius:99px;padding:7px 14px;text-decoration:none;font-size:14px}.hero .lk a:hover{border-color:var(--acc);color:var(--acc)}
.hero .lk li:first-child a{background:var(--ink);color:var(--bg);border-color:var(--ink)}
.map{position:relative;aspect-ratio:7/5;border:1px solid var(--line);border-radius:20px;background:var(--card);overflow:hidden}
.map canvas{width:100%;height:100%;display:block;touch-action:none;cursor:grab}
.map .cap{position:absolute;inset-inline-start:16px;bottom:12px}
.sec{padding:72px 0 0}.sec-h{display:flex;justify-content:space-between;align-items:baseline;gap:16px;margin-bottom:22px}
.sec-h h2{font-size:32px;font-weight:600;letter-spacing:-.02em}html[lang=ar] .sec-h h2{letter-spacing:0}
.sec-h .ctl{display:flex;gap:8px}.sec-h button{width:38px;height:38px;border-radius:50%;border:1px solid var(--line);background:none;color:var(--ink);cursor:pointer;font-size:16px}
.strip{display:flex;gap:20px;overflow-x:auto;scroll-snap-type:x mandatory;padding:4px 36px 18px;margin:0 -36px;scrollbar-width:thin;align-items:flex-start;cursor:grab}
.strip a{flex:0 0 auto;scroll-snap-align:start;text-decoration:none;width:min(420px,78vw)}
.strip a:nth-child(3n+2){width:min(340px,70vw);margin-top:44px}.strip a:nth-child(3n){width:min(480px,82vw)}
.strip img{border-radius:14px;border:1px solid var(--line);width:100%;aspect-ratio:16/10;object-fit:cover;transition:transform .4s}
.strip a:nth-child(3n+2) img{aspect-ratio:4/5}
.strip a:hover img{transform:scale(1.015)}
.strip h3{font-size:20px;font-weight:600;margin-top:12px;display:flex;justify-content:space-between;gap:12px}
.strip p{color:var(--mute);font-size:15px;margin-top:2px}
.strip .tags{margin-top:8px;font:500 12px 'JetBrains Mono',monospace;color:var(--acc)}
.cols{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px}
.cols>div{padding:22px;border-radius:16px;background:var(--card);border:1px solid var(--line)}
.cols h3{font-size:17px;font-weight:600;margin:10px 0 6px}.cols p{color:var(--mute);font-size:15px}
.tl{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0;border-top:1px solid var(--line)}
.tl>div{padding:20px 20px 0 0;position:relative}html[dir=rtl] .tl>div{padding:20px 0 0 20px}
.tl>div:before{content:"";position:absolute;top:-5px;inset-inline-start:0;width:9px;height:9px;border-radius:50%;background:var(--acc)}
.tl h3{font-size:17px;font-weight:600;margin-top:8px;line-height:1.3}.tl .org{color:var(--acc);font-size:15px}.tl p{font-size:15px;color:var(--mute);margin-top:6px}
.skg{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px}.skg ul{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}.skg li{border:1px solid var(--line);border-radius:8px;padding:3px 9px;font-size:14px}
.contact{margin:88px 0 0;padding:48px 0 64px;border-top:1px solid var(--line);display:grid;grid-template-columns:1fr 1fr;gap:32px;align-items:end}
.contact h2{font-size:clamp(36px,4.5vw,64px);line-height:1.05;letter-spacing:-.03em;font-weight:600}html[lang=ar] .contact h2{letter-spacing:0}
.contact .lk{display:grid;gap:0}.contact .lk li{border-bottom:1px solid var(--line)}.contact .lk a{display:flex;justify-content:space-between;padding:12px 0;text-decoration:none}.contact .lk a:hover{color:var(--acc)}
.contact .lk a:after{content:"\\2197";color:var(--mute)}html[dir=rtl] .contact .lk a:after{content:"\\2196"}
@media (max-width:900px){.wrap{padding:0 18px}.hero{grid-template-columns:1fr;min-height:0;gap:28px}.strip{padding:4px 18px 16px;margin:0 -18px}.strip a:nth-child(3n+2){margin-top:0}
.cols,.tl,.skg{grid-template-columns:1fr}.tl>div{padding:18px 0 18px;border-bottom:1px solid var(--line)}.tl>div:before{display:none}.contact{grid-template-columns:1fr}.top nav{display:none}.map{aspect-ratio:1/1.05}.map .cap{position:static;padding:0 14px 12px}.sec-h .ctl{display:none}}'''
GRAPH=[('React','fe'),('Next.js','fe'),('TypeScript','fe'),('ASP.NET Core','be'),('EF Core','be'),('SignalR','be'),('SQL Server','db'),('PostgreSQL','db'),('Redis','db'),('Docker','ops'),('Git','ops'),('Stripe','ops')]
EDGES=[(0,3),(1,3),(2,0),(2,1),(3,4),(4,6),(4,7),(5,0),(3,5),(5,8),(9,3),(10,4),(11,3)]
def style_c(lang):
    d=lang=='ar'; pre='../../' if d else '../'
    nav=''.join(f'<a href="#{k}">{L(lang,v)}</a>' for k,v in NAV)
    cards=''.join(f'''<a href="{pre}{'case-mostashar.html' if i=='f2827b86' else 'projects.html'}"><img src="{pre}img/{i}-hero.jpg" alt="" loading="lazy"><h3><bdi>{esc(name(P[i]))}</bdi><span class="mono">{year(P[i])}</span></h3><p>{short(i,lang)}</p><div class="tags" dir="ltr">{' · '.join(esc(t) for t in key(i)[:3])}</div></a>''' for i in ORDER[:8])
    srv=''.join(f'<div><span class="mono">{k+1:02d}</span><h3>{T(lang,*a)}</h3><p>{T(lang,*b)}</p></div>' for k,(a,b) in enumerate(SERV))
    tl=''.join(f'<div><span class="mono">{w}</span><h3>{t}</h3>{f"<div class=org>{o}</div>" if o else ""}<p>{p}</p></div>' for w,t,o,p in exp_items(lang))
    skg=''.join(f'<div><span class="mono">{T(lang,*g)}</span><ul>{"".join(f"<li><bdi>{esc(x)}</bdi></li>" for x in xs)}</ul></div>' for g,xs in SKILLS)
    body=f'''<div class="wrap"><header class="top"><b>{T(lang,'Moataz Mohammed','معتز محمد')}</b><nav>{nav}</nav><button data-theme aria-label="Toggle theme">◐</button></header>
<section class="hero"><div><h1>{T(lang,'Moataz Mohammed','معتز محمد')}</h1><div class="role"><bdi>Full-Stack .NET Developer</bdi></div><p>{T(lang,*INTRO)}</p>{links_row(lang)}</div>
<figure class="map"><canvas id="g" aria-label="{T(lang,'Diagram of the tools I use and how they connect: React and Next.js call ASP.NET Core, which uses Entity Framework Core with SQL Server and PostgreSQL.','رسم للأدوات التي أستخدمها وكيف ترتبط: React وNext.js يتصلان بـ ASP.NET Core، الذي يستخدم Entity Framework Core مع SQL Server وPostgreSQL.')}" role="img"></canvas><figcaption class="cap mono">{T(lang,'My stack. Drag the nodes.','الأدوات التي أعمل بها. اسحب العناصر.')}</figcaption></figure></section>
<section class="sec" id="projects"><div class="sec-h"><h2>{T(lang,'Projects','المشاريع')}</h2><div class="ctl"><button data-s="-1" aria-label="{T(lang,'Previous','السابق')}">{'→' if d else '←'}</button><button data-s="1" aria-label="{T(lang,'Next','التالي')}">{'←' if d else '→'}</button></div></div><div class="strip" tabindex="0">{cards}</div>
<a class="mono" href="{pre}projects.html" style="text-decoration:underline">{T(lang,'All 11 projects','كل المشاريع (11)')}</a></section>
<section class="sec" id="services"><div class="sec-h"><h2>{T(lang,'Services','الخدمات')}</h2></div><div class="cols">{srv}</div></section>
<section class="sec" id="experience"><div class="sec-h"><h2>{T(lang,'Experience and education','الخبرة والتعليم')}</h2></div><div class="tl">{tl}</div></section>
<section class="sec" id="skills"><div class="sec-h"><h2>{T(lang,'Skills','المهارات')}</h2></div><div class="skg">{skg}</div></section>
<section class="contact" id="contact"><div><span class="mono">{T(lang,'Contact','تواصل')}</span><h2>{T(lang,'Email is the easiest way to reach me.','البريد الإلكتروني هو أسهل طريقة للتواصل معي.')}</h2></div>{links_row(lang)}</section></div>'''
    js='''var G=%s,E=%s;
(function(){var c=document.getElementById('g'),x=c.getContext('2d'),W,H,dpr=Math.min(devicePixelRatio||1,2),N=[],drag=null,mouse={x:-1e3,y:-1e3},red=matchMedia('(prefers-reduced-motion:reduce)').matches;
var col={fe:.18,be:.5,db:.82,ops:.5};
function size(){var r=c.getBoundingClientRect();W=r.width;H=r.height;c.width=W*dpr;c.height=H*dpr;x.setTransform(dpr,0,0,dpr,0,0)}
size();addEventListener('resize',size);
var rtl=document.dir==='rtl';
var cnt={};G.forEach(function(g,i){var k=cnt[g[1]]=(cnt[g[1]]||0)+1,ops=g[1]==='ops',cx=ops?[.22,.5,.78][k-1]:col[g[1]],cy=ops?.88:[.16,.4,.64][k-1];if(rtl)cx=1-cx;N.push({l:g[0],x:W*cx,y:H*cy,vx:0,vy:0,hx:W*cx,hy:H*cy})});
function css(v){return getComputedStyle(document.documentElement).getPropertyValue(v).trim()}
function pos(e){var r=c.getBoundingClientRect();return{x:e.clientX-r.left,y:e.clientY-r.top}}
c.addEventListener('pointerdown',function(e){var p=pos(e);N.forEach(function(n){if(Math.hypot(n.x-p.x,n.y-p.y)<46)drag=n});if(drag)c.setPointerCapture(e.pointerId)});
c.addEventListener('pointermove',function(e){var p=pos(e);mouse=p;if(drag){drag.x=p.x;drag.y=p.y;drag.hx=p.x;drag.hy=p.y}});
c.addEventListener('pointerup',function(){drag=null});c.addEventListener('pointerleave',function(){mouse={x:-1e3,y:-1e3}});
function draw(){var ink=css('--node'),acc=css('--acc'),line=css('--line'),bg=css('--card');x.clearRect(0,0,W,H);
x.strokeStyle=line;x.lineWidth=1;for(var gx=0;gx<W;gx+=28)for(var gy=0;gy<H;gy+=28){x.fillStyle=line;x.fillRect(gx,gy,1.2,1.2)}
E.forEach(function(e){var a=N[e[0]],b=N[e[1]];var near=Math.hypot((a.x+b.x)/2-mouse.x,(a.y+b.y)/2-mouse.y)<120;x.strokeStyle=near?acc:line;x.lineWidth=near?2:1.4;x.beginPath();x.moveTo(a.x,a.y);var mx=(a.x+b.x)/2;x.bezierCurveTo(mx,a.y,mx,b.y,b.x,b.y);x.stroke()});
var fs=W<520?11:13;x.font='500 '+fs+'px JetBrains Mono, monospace';x.textAlign='center';x.textBaseline='middle';
N.forEach(function(n){var w=x.measureText(n.l).width+(W<520?14:22),h=W<520?24:28,hot=Math.hypot(n.x-mouse.x,n.y-mouse.y)<50||n===drag;x.fillStyle=hot?acc:bg;x.strokeStyle=hot?acc:ink;x.lineWidth=1.2;
var r=8,X=n.x-w/2,Y=n.y-h/2;x.beginPath();x.moveTo(X+r,Y);x.arcTo(X+w,Y,X+w,Y+h,r);x.arcTo(X+w,Y+h,X,Y+h,r);x.arcTo(X,Y+h,X,Y,r);x.arcTo(X,Y,X+w,Y,r);x.fill();x.stroke();x.fillStyle=hot?bg:ink;x.fillText(n.l,n.x,n.y+1)})}
var t=0;function step(){t+=.012;N.forEach(function(n,i){if(n===drag)return;var tx=n.hx+Math.sin(t+i)*4,ty=n.hy+Math.cos(t*1.3+i)*4;var dx=n.x-mouse.x,dy=n.y-mouse.y,dd=Math.hypot(dx,dy);if(dd<90&&dd>0){n.vx+=dx/dd*1.2;n.vy+=dy/dd*1.2}
n.vx+=(tx-n.x)*.04;n.vy+=(ty-n.y)*.04;n.vx*=.82;n.vy*=.82;n.x+=n.vx;n.y+=n.vy});draw();requestAnimationFrame(step)}
if(red){draw();c.addEventListener('pointermove',draw)}else{document.fonts&&document.fonts.ready.then(function(){});step()}
new MutationObserver(draw).observe(document.documentElement,{attributes:true});})();
var s=document.querySelector('.strip');document.querySelectorAll('[data-s]').forEach(function(b){b.addEventListener('click',function(){var dir=document.dir==='rtl'?-1:1;s.scrollBy({left:dir*+b.dataset.s*440,behavior:'smooth'})})});
var down=false,sx,sl;s.addEventListener('pointerdown',function(e){if(e.pointerType!=='mouse')return;down=true;sx=e.clientX;sl=s.scrollLeft});addEventListener('pointerup',function(){down=false});s.addEventListener('pointermove',function(e){if(down){s.scrollLeft=sl-(e.clientX-sx)}});
''' % (json.dumps(GRAPH),json.dumps(EDGES))
    return page('c',lang,T(lang,'Moataz Mohammed, Full-Stack .NET Developer','معتز محمد، Full-Stack .NET Developer'),CSS_C,body,js)

exec(open('style_d_part.py').read())
# ---------------- index ----------------
OPTS=[('d','Combination of A, B and C','My name in big type on the first screen, then a sticky side column with the work scrolling beside it, a numbered project list, a strip of more projects and a draggable stack map in Skills.','All three options below'),('a','Split index',
       'A fixed column on the side holds my name, intro, section links and contact links. The work scrolls next to it as plain rows with a small screenshot each.',
       'Brittany Chiang, Paco Coursey, Emil Kowalski, Elliott Mangham'),
      ('b','Big type',
       'My name fills the first screen in a heavy condensed typeface. Projects are a numbered list of large titles, and a screenshot follows the cursor on hover.',
       'AW (wodniack.dev), Adcker, Grégory Lallé, Ross Mason'),
      ('c','Stack map and filmstrip',
       'Next to the intro is a small diagram of my stack that you can drag. Projects sit in a horizontal strip of mixed-size cards.',
       'Hiroto Sato, Bruno Simon, Guillaume Colombel, Jesper Landberg')]
def index(lang):
    d=lang=='ar'
    items=''.join(f'''<li><a href="{'../ar/' if d else '../'}style-{k}/"><b>{k.upper()}</b><span><strong>{t}</strong><br>{desc}<br><small>Patterns from: {ref}</small></span></a></li>''' for k,t,desc,ref in OPTS)
    return f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Style options</title>
<style>body{{font:16px/1.6 system-ui,sans-serif;max-width:760px;margin:0 auto;padding:56px 22px;background:#f4f3ef;color:#16161a}}h1{{font-size:32px}}ul{{list-style:none;padding:0;margin-top:24px}}li a{{display:flex;gap:18px;padding:18px 0;border-top:1px solid #ddd;text-decoration:none;color:inherit}}li b{{font-size:40px;line-height:1;width:44px}}small{{color:#666}}.ar{{margin-top:28px}}</style></head><body>
<h1>Style options</h1><p>Four home page directions for the redesign. Each one uses the same real content. Draft mockups, not the live site.</p><ul>{items}</ul>
<p class="ar">Arabic versions: <a href="../ar/style-a/">A</a> · <a href="../ar/style-b/">B</a> · <a href="../ar/style-c/">C</a> · <a href="../ar/style-d/">D</a>. Current v2: <a href="../">home</a>.</p></body></html>'''

for st,fn in [('a',style_a),('b',style_b),('c',style_c),('d',style_d)]:
    for lang in ['en','ar']:
        base=f'{OUT}/style-{st}' if lang=='en' else f'{OUT}/ar/style-{st}'
        os.makedirs(base,exist_ok=True); open(base+'/index.html','w').write(fn(lang))
os.makedirs(OUT+'/styles',exist_ok=True); open(OUT+'/styles/index.html','w').write(index('en'))
print('styles built')
