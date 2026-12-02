s=open('style_d_part.v1.py').read()
def R(old,new,cnt=1):
    global s
    assert s.count(old)>=1,old[:60]; s=s.replace(old,new) if cnt==0 else s.replace(old,new,cnt)
R(""".big span{display:inline-block;animation:up .9s cubic-bezier(.2,.7,.1,1) both}.big span+span{margin-inline-start:.16em;color:var(--acc);animation-delay:.08s}\n""","")
R(""".big span{display:block}.big span+span{margin:0}""","")
R('CSS_D=COMMON_MB+"""','exec(open("d_motion.py").read())\nCSS_D=COMMON_MB+"""')
R('def graph_js():','CSS_D=CSS_D+CSS_MOTION\ndef graph_js():')
R("""    nm='<span>Moataz</span><span>Mohammed</span>' if not d else '<span>معتز</span><span>محمد</span>'""","""    if not d:
        k=0;parts=[]
        for w in ['Moataz','Mohammed']:
            chs=''
            for ch in w:
                chs+=f'<span class="ch" style="--i:{k}">{ch}</span>'; k+=1
            parts.append(f'<span class="w">{chs}</span>')
        nm=''.join(parts)
    else:
        nm='<span class="w"><span class="ch" style="--i:0">معتز</span></span><span class="w"><span class="ch" style="--i:4">محمد</span></span>'
    tk=''.join(f'<span><bdi>{esc(x)}</bdi></span><span><b>/</b></span>' for g,xs in SKILLS for x in xs)""")
R("""<section class="hero"><h1 class="big cond">{nm}</h1><div class="hero-row"><span class="role"><bdi>Full-Stack .NET Developer</bdi></span><span class="mono">{T(lang,'Assiut, Egypt · 3 years of experience','أسيوط، مصر · 3 سنوات خبرة')}</span></div></section>""",
"""<section class="hero"><div class="bigwrap"><h1 class="big cond" aria-label="{T(lang,'Moataz Mohammed','معتز محمد')}"><span aria-hidden="true">{nm}</span></h1></div><div class="hero-row"><span class="role" style="--i:0"><bdi>Full-Stack .NET Developer</bdi></span><span class="mono" style="--i:1">{T(lang,'Assiut, Egypt · 3 years of experience','أسيوط، مصر · 3 سنوات خبرة')}</span><span class="hint mono" style="--i:2" aria-hidden="true"><i></i>{T(lang,'Scroll','مرّر للأسفل')}</span></div></section>
<div class="ticker" aria-hidden="true"><div class="tk-in">{tk}{tk}</div></div>""")
R('''<button data-theme aria-label="Toggle theme">''','''<button data-theme-d data-mag aria-label="Toggle theme">''')
R('''<div class="r"><a href="#work">''','''<div class="r"><a data-mag href="#work">''')
R('''</a><a href="#contact">{T(lang,'Contact','تواصل')}</a><button''','''</a><a data-mag href="#contact">{T(lang,'Contact','تواصل')}</a><button''')
R('''<nav class="toc" aria-label="{T(lang,'Sections','الأقسام')}">{toc}</nav>''','''<nav class="toc" aria-label="{T(lang,'Sections','الأقسام')}"><span class="ind" aria-hidden="true"></span>{toc}</nav>''')
for n,(en,ar_) in enumerate([('Work','الأعمال'),('Services','الخدمات'),('Experience','الخبرة'),('Education','التعليم'),('Skills','المهارات'),('Contact','تواصل')]):
    R(f'''<h2 class="cond">{{T(lang,'{en}','{ar_}')}}</h2>''',f'''<h2 class="cond"><span class="num">{n+1:02d}</span>{{T(lang,'{en}','{ar_}')}}</h2>''')
R('''<div class="lk"><a href="https://github.com/JinxX404">GitHub</a><a href="#linkedin-placeholder">LinkedIn</a><a href="{CV}">''','''<div class="lk"><a data-mag href="https://github.com/JinxX404">GitHub</a><a data-mag href="#linkedin-placeholder">LinkedIn</a><a data-mag href="{CV}">''')
R('''<a class="mail cond" href="mailto''','''<a class="mail cond" data-mag href="mailto''')
R('''<button data-s="-1"''','''<button data-mag data-s="-1"''');R('''<button data-s="1"''','''<button data-mag data-s="1"''')
R("""</main></div><img class="follow" alt="" aria-hidden="true">'''""","""</main></div><img class="follow" alt="" aria-hidden="true"><div class="prog" aria-hidden="true"></div><div class="cur" aria-hidden="true"></div>'''""")
R("""    body=f'''<header class="top">""","""    body=f'''<script>if(!matchMedia('(prefers-reduced-motion:reduce)').matches)document.documentElement.classList.add('anim')</script><header class="top">""")
a=s.index("    js='''var f=document.querySelector('.follow')"); b=s.index("'''+graph_js()",a)
s=s[:a]+"    js=JS_MOTION+graph_js().split(\"var s=document.querySelector('.strip')\")[0]"+s[b+len("'''+graph_js()"):]
open('style_d_part.py','w').write(s); print('patched')
