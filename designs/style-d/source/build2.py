import json, re, html, os, shutil
exec(open('build.py').read().split("os.makedirs(OUT+'/ar'")[0])
OUT='site2'
SHORT={
 'f2827b86':('Arabic legal marketplace that connects clients with lawyers. It has an AI legal assistant.','منصة قانونية عربية تربط العملاء بالمحامين، وفيها مساعد قانوني بالذكاء الاصطناعي.'),
 '2a6ea3f4':('Job application tracker with CV-to-role matching and a browser extension.','لوحة لإدارة طلبات التوظيف مع مطابقة السيرة الذاتية وإضافة للمتصفح.'),
 '34e9d75c':('Bilingual website for a security company in Dammam, with packages and quote requests.','موقع ثنائي اللغة لشركة حلول أمنية في الدمام، مع باقات وطلب عروض الأسعار.'),
 'b2ff9f67':('Bilingual website for a printing company in Riyadh, with a product catalog and order form.','موقع ثنائي اللغة لشركة طباعة في الرياض، مع كتالوج منتجات ونموذج طلب.'),
 '1e0bbd91':('Learning management system with a separate portal for each user role.','نظام لإدارة التعلّم فيه بوابة منفصلة لكل نوع مستخدم.'),
 '71d67c99':('Workspace for freelance developers with AI search across notes and projects.','مساحة عمل للمطورين المستقلين مع بحث بالذكاء الاصطناعي في الملاحظات والمشاريع.'),
}
SHORT.update({
 '2d61ed77':('Bilingual website for a nursery and kindergarten group in Saudi Arabia.','موقع ثنائي اللغة لمجموعة حضانات ورياض أطفال في السعودية.'),
 '4009f7f9':('Arabic website for a smart home company in Jeddah, with a package wizard.','موقع عربي لشركة منازل ذكية في جدة، مع أداة لاختيار الباقة.'),
 'b15d7e3b':('Personal blog with an admin dashboard for articles and analytics.','مدونة شخصية مع لوحة إدارة للمقالات والإحصائيات.'),
 '6fa1ad60':('Online exam system that generates exams and grades them automatically.','نظام اختبارات إلكترونية يولّد الاختبارات ويصحّحها تلقائيًا.'),
 'eb422442':('Social reading platform with reviews, reading lists and recommendations.','منصة قراءة اجتماعية فيها مراجعات وقوائم قراءة وترشيحات.'),
})
TYPES2={'client':('Client work','عمل لعميل'),'product':('Personal','مشروع شخصي'),'academic':('Training','تدريب')}
SELECTED=['f2827b86','2a6ea3f4','34e9d75c','b2ff9f67','1e0bbd91','71d67c99']
CV='#cv-placeholder'

def short(i,lang):
    if i in SHORT: return esc(SHORT[i][0]) if lang=='en' else ar(SHORT[i][1])
    p=P[i]; return esc(p['description'].split('. ')[0].rstrip('.')+'.') if lang=='en' else ar(p['description_ar'] or '')

def head2(lang,title,path,d):
    pre='../' if d else ''
    other=('ar/'+path) if lang=='en' else ('../'+path)
    lbl=dict(en=['Projects','Services','Experience','About','Contact'],ar=['المشاريع','الخدمات','الخبرة','نبذة','تواصل'])[lang]
    hrefs=['projects.html','index.html#services','index.html#experience','about.html','contact.html']
    on={'projects.html':0,'case-mostashar.html':0,'about.html':3,'contact.html':4}.get(path,-1)
    links=''.join(f'<a href="{h}"{" class=on" if i==on else ""}>{l}</a>' for i,(h,l) in enumerate(zip(hrefs,lbl)))
    return f'''<!doctype html><html lang="{lang}" dir="{'rtl' if d else 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>{title}</title>
<script>(function(){{var d=document.documentElement;d.classList.add('js');var q=new URLSearchParams(location.search).get('theme');var t=q||localStorage.getItem('mock-theme')||'dark';if(t==='dark')d.classList.add('dark');if(q)try{{localStorage.setItem('mock-theme',q)}}catch(e){{}}}})()</script>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter+Tight:wght@500;600;700&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&family=Alexandria:wght@500;600;700&family=IBM+Plex+Sans+Arabic:wght@400;500;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="{pre}styles.css"><link rel="stylesheet" href="{pre}v2.css"></head><body>
<div class="mock-banner">{T(lang,'Mockup v2, draft, not the live site','نموذج مقترح v2 · مسودة · ليس الموقع الحالي')} · <a href="/v1/" style="text-decoration:underline">v1</a></div>
<header class="nav"><div class="wrap"><a class="brand" href="index.html"><b>{T(lang,'Moataz Mohammed','معتز محمد')}</b></a>
<nav class="links">{links}</nav>
<div class="tools"><a class="icon-btn lang" data-lang="{'ar' if lang=='en' else 'en'}" href="{other}">{'العربية' if lang=='en' else 'English'}</a><button class="icon-btn" data-theme-toggle aria-label="Toggle theme">&#9790;</button><a class="btn ghost cta-top" href="{CV}">{T(lang,'CV','السيرة الذاتية')} <span aria-hidden="true">↓</span></a><button class="icon-btn menu-btn" data-menu aria-label="Menu">&#9776;</button></div></div>
<div class="drawer"><nav>{links}<a href="{CV}">{T(lang,'Download CV','تحميل السيرة الذاتية')}</a></nav></div></header><main>'''

def foot2(lang,d):
    pre='../' if d else ''
    return f'''</main><footer><div class="wrap"><div><b style="color:var(--ink)">{T(lang,'Moataz Mohammed','معتز محمد')}</b> · <bdi>Full-Stack .NET Developer</bdi></div>
<nav><a href="mailto:you@example.com" dir="ltr">[email]</a><a href="#linkedin-placeholder">LinkedIn</a><a href="https://github.com/JinxX404">GitHub</a><a href="{CV}">{T(lang,'CV','السيرة الذاتية')}</a></nav></div></footer>
<div class="lightbox"><img alt=""></div><script src="{pre}app.js"></script><script>document.addEventListener("click",function(e){{var f=e.target.closest(".filters button");if(!f)return;var k=f.dataset.f;document.querySelectorAll(".pgrid2 .pc").forEach(function(c){{c.classList.toggle("hide",k!=="all"&&c.dataset.type!==k)}})}})</script></body></html>'''

def pcard(lang,i,d):
    p=P[i]; pre='../' if d else ''
    href='case-mostashar.html' if i=='f2827b86' else 'projects.html'
    ty=TYPES2[PT[i]][1 if d else 0]
    return f'''<a class="pc rv" data-type="{PT[i]}" href="{href}"><div class="pc-img"><img src="{pre}img/{i}-hero.jpg" alt="{esc(name(p))}" loading="lazy"></div>
<div class="pc-body"><div class="pc-meta"><span>{ty}</span><span>{year(p)}</span></div><h3><bdi>{esc(name(p))}</bdi></h3><p>{short(i,lang)}</p>
<div class="tags">{''.join(f'<span>{esc(t)}</span>' for t in key(i)[:4])}</div></div></a>'''

def filters(lang,ids,d):
    cnt={k:sum(1 for i in ids if PT[i]==k) for k in TYPES2}
    return f'<div class="filters" role="tablist"><button class="on" data-f="all">{T(lang,"All","الكل")}<em>{len(ids)}</em></button>'+''.join(f'<button data-f="{k}">{v[1 if d else 0]}<em>{cnt[k]}</em></button>' for k,v in TYPES2.items() if cnt[k])+'</div>'

EXP=[('March 2026 to now','من مارس 2026 حتى الآن','Freelance full-stack developer','مطوّر Full-Stack مستقل',
      'I work on freelance projects through Mostaql. I built and deployed websites for four companies: Takamul Security, Lamsa Printing, Rainbow Kidz and Power Saving Systems. Most of them use Next.js with headless WordPress. I also look after their hosting and SSL.',
      'أعمل على مشاريع حرة عبر Mostaql. بنيتُ ونشرتُ مواقع لأربع شركات: Takamul Security وLamsa Printing وRainbow Kidz وPower Saving Systems. أغلبها مبني بـ Next.js مع WordPress لإدارة المحتوى. وأتولى أيضًا الاستضافة وشهادات SSL.')]
EDU=[('October 2025 to August 2026','من أكتوبر 2025 إلى أغسطس 2026','Professional Web Development Track','Information Technology Institute (ITI)','A 9-month intensive program in full-stack web development with .NET.','برنامج مكثف لمدة 9 أشهر في تطوير الويب Full-Stack باستخدام .NET.'),
     ('June to December 2025','من يونيو إلى ديسمبر 2025','Full Stack .NET Web Developer Training','Digital Egypt Pioneers Initiative (DEPI)','.NET training where I worked on team projects using Git.','تدريب على .NET عملتُ فيه على مشاريع جماعية باستخدام Git.'),
     ('October 2021 to June 2025','من أكتوبر 2021 إلى يونيو 2025',"Bachelor's Degree in Information Technology",'Egyptian E-Learning University','GPA 3.74 out of 4.00. I graduated with Excellent with Honors and ranked 4th in my class.','المعدل 3.74 من 4.00. تخرّجتُ بتقدير امتياز مع مرتبة الشرف، وكنتُ الرابع على دفعتي.')]
SERV=[(('Web applications with .NET','تطبيقات ويب بـ .NET'),('I build back ends and APIs with ASP.NET Core, Entity Framework Core and SQL Server.','أبني الواجهات الخلفية وواجهات API بـ ASP.NET Core وEntity Framework Core وSQL Server.')),
 (('Front ends with React and Next.js','واجهات بـ React وNext.js'),('I build the user interface in React or Next.js and connect it to the API.','أبني واجهة المستخدم بـ React أو Next.js وأربطها بالـ API.')),
 (('Bilingual websites','مواقع ثنائية اللغة'),('I build Arabic and English websites with right-to-left support. Three of my client sites are bilingual.','أبني مواقع بالعربية والإنجليزية تدعم الكتابة من اليمين إلى اليسار. ثلاثة من مواقع عملائي ثنائية اللغة.')),
 (('Deployment and hosting','النشر والاستضافة'),('I deploy the sites I build and manage their hosting, domains and SSL.','أنشر المواقع التي أبنيها وأدير استضافتها ونطاقاتها وشهادات SSL.'))]
def serv_html(lang):
    return ''.join(f'<div class="sv rv"><h3>{T(lang,*a)}</h3><p>{T(lang,*b)}</p></div>' for a,b in SERV)
SKILLS=[(('Back end','الواجهة الخلفية'),['C#','ASP.NET Core','Web APIs','Entity Framework Core','LINQ','SignalR']),
        (('Front end','الواجهة الأمامية'),['React','Next.js','TypeScript','JavaScript','HTML / CSS','Tailwind CSS','Bootstrap']),
        (('Databases','قواعد البيانات'),['SQL Server','PostgreSQL','Redis','SQLite']),
        (('Tools and practices','الأدوات والممارسات'),['Git / GitHub','Docker','WordPress','Vercel / Netlify','REST API design','OOP / SOLID'])]

def rows(lang,items,kind):
    out=''
    for it in items:
        if kind=='exp': a,b,te,ta,de,da=it; title=T(lang,te,ta); org=''
        else: a,b,te,org_,de,da=it; title=f'<bdi>{esc(te)}</bdi>'; org=f'<div class="tr-org"><bdi>{esc(org_)}</bdi></div>'
        out+=f'<div class="tr rv"><div class="tr-when">{T(lang,a,b)}</div><div><div class="tr-title">{title}</div>{org}<p>{T(lang,de,da)}</p></div></div>'
    return out

def skills_html(lang,d):
    return ''.join(f'<div class="sk rv"><h3>{T(lang,*g)}</h3><ul>{"".join(f"<li><bdi>{esc(x)}</bdi></li>" for x in xs)}</ul></div>' for g,xs in SKILLS)

def intro(lang,d,full=True):
    pre='../' if d else ''
    return f'''<section class="intro"><div class="wrap intro-grid">
<img class="avatar rv" src="{pre}img/avatar.jpg" alt="{T(lang,'Moataz Mohammed','معتز محمد')}">
<div class="rv" data-d="60"><h1>{T(lang,'Moataz Mohammed','معتز محمد')}</h1><div class="role"><bdi>Full-Stack .NET Developer</bdi></div>
<div class="facts-line">{T(lang,'Assiut, Egypt','أسيوط، مصر')} <span>·</span> {T(lang,'3 years of experience','3 سنوات خبرة')}</div>
{"" if not full else "<p>"+T(lang,"I work mainly with C#, ASP.NET Core, Entity Framework Core and SQL Server, and build front ends with React and Next.js. In 2026 I completed the 9-month Professional Web Development Track at ITI, after the Full Stack .NET training at DEPI in 2025. I have a Bachelor's in Information Technology from Egyptian E-Learning University.",
 "أعمل أساسًا بـ C# وASP.NET Core وEntity Framework Core وSQL Server، وأبني الواجهات بـ React وNext.js. أكملتُ في 2026 مسار Professional Web Development Track لمدة 9 أشهر في ITI، بعد تدريب Full Stack .NET في DEPI عام 2025. وحاصل على بكالوريوس Information Technology من Egyptian E-Learning University.")+"</p>"}
<div class="ctas"><a class="btn pri" href="{CV}">{T(lang,'Download CV','تحميل السيرة الذاتية')} <span aria-hidden="true">↓</span></a><a class="btn ghost" href="#contact">{T(lang,'Contact','تواصل')}</a><a class="btn ghost" href="https://github.com/JinxX404">GitHub</a></div></div></div></section>'''

def home2(lang):
    d=lang=='ar'; t=lambda e,a:T(lang,e,a)
    h=head2(lang,t('Moataz Mohammed, Full-Stack .NET Developer','معتز محمد، Full-Stack .NET Developer'),'index.html',d)
    body=intro(lang,d)+f'''
<section id="projects" class="tight"><div class="wrap"><div class="sh rv"><h2>{t('Projects','المشاريع')}</h2><a class="link-u" href="projects.html">{t('All projects (11)','كل المشاريع (11)')} <span class="arr">→</span></a></div>
{filters(lang,SELECTED,d)}<div class="pgrid2">{''.join(pcard(lang,i,d) for i in SELECTED)}</div></div></section>
<section id="services" class="tight"><div class="wrap"><div class="sh rv"><h2>{t('Services','الخدمات')}</h2></div><div class="sv-grid">{serv_html(lang)}</div></div></section>
<section id="experience" class="tight"><div class="wrap two"><div><div class="sh rv"><h2>{t('Experience','الخبرة')}</h2></div>{rows(lang,EXP,'exp')}</div>
<div id="education"><div class="sh rv"><h2>{t('Education','التعليم')}</h2></div>{rows(lang,EDU,'edu')}</div></div></section>
<section id="skills" class="tight"><div class="wrap"><div class="sh rv"><h2>{t('Skills','المهارات')}</h2></div><div class="sk-grid">{skills_html(lang,d)}</div></div></section>
<section id="contact" class="tight"><div class="wrap"><div class="sh rv"><h2>{t('Contact','تواصل')}</h2></div>
<div class="contact2 rv"><p>{t('Email is the easiest way to reach me.','البريد الإلكتروني هو أسهل طريقة للتواصل معي.')}</p>
<ul class="clinks"><li><span>{t('Email','البريد')}</span><a href="mailto:you@example.com" dir="ltr">[email placeholder]</a></li><li><span>LinkedIn</span><a href="#linkedin-placeholder" dir="ltr">[LinkedIn placeholder]</a></li><li><span>GitHub</span><a href="https://github.com/JinxX404" dir="ltr">github.com/JinxX404</a></li><li><span>{t('CV','السيرة الذاتية')}</span><a href="{CV}">{t('Download PDF','تحميل PDF')} ↓</a></li></ul>
<p class="mute small">{t('You can also send me a message from the','يمكنك أيضًا مراسلتي من')} <a class="link-u" href="contact.html">{t('contact page','صفحة التواصل')}</a>.</p></div></div></section>'''
    return h+body+foot2(lang,d)

def projects2(lang):
    d=lang=='ar'; t=lambda e,a:T(lang,e,a)
    h=head2(lang,t('Projects | Moataz Mohammed','المشاريع | معتز محمد'),'projects.html',d)
    body=f'''<section class="phead2"><div class="wrap"><h1 class="rv">{t('Projects','المشاريع')}</h1><p class="rv">{t('Client websites and my own projects, plus the projects I built during my studies and training.','مواقع لعملاء ومشاريعي الخاصة، إلى جانب المشاريع التي بنيتُها أثناء الدراسة والتدريب.')}</p></div></section>
<section class="tight" style="padding-top:0"><div class="wrap">{filters(lang,ORDER,d)}<div class="pgrid2">{''.join(pcard(lang,i,d) for i in ORDER)}</div></div></section>'''
    return h+body+foot2(lang,d)

def about2(lang):
    d=lang=='ar'; t=lambda e,a:T(lang,e,a)
    bio=t("I'm a full-stack .NET developer from Assiut, Egypt. I studied Information Technology at Egyptian E-Learning University and graduated in 2025 with a GPA of 3.74. After that I did the Full Stack .NET training at DEPI and the 9-month Professional Web Development Track at ITI, which I finished in August 2026.",
      "أنا مطوّر Full-Stack .NET من أسيوط، مصر. درستُ Information Technology في Egyptian E-Learning University وتخرّجتُ عام 2025 بمعدل 3.74. بعدها حضرتُ تدريب Full Stack .NET في DEPI، ثم مسار Professional Web Development Track في ITI لمدة 9 أشهر، وأنهيتُه في أغسطس 2026.")
    bio2=t("Most of my work is on the back end with ASP.NET Core and SQL Server. I also build front ends with React and Next.js. Since March 2026 I have worked on freelance projects through Mostaql, mostly websites for companies in Saudi Arabia.",
      "أغلب عملي في الواجهة الخلفية بـ ASP.NET Core وSQL Server، وأبني الواجهات أيضًا بـ React وNext.js. منذ مارس 2026 أعمل على مشاريع حرة عبر Mostaql، أغلبها مواقع لشركات في السعودية.")
    h=head2(lang,t('About | Moataz Mohammed','نبذة | معتز محمد'),'about.html',d)
    body=intro(lang,d,False)+f'''<section class="tight"><div class="wrap"><div class="sh"><h2>{t('About','نبذة')}</h2></div><p style="max-width:760px">{bio}</p><p style="max-width:760px;margin-top:16px">{bio2}</p></div></section>
<section class="tight"><div class="wrap two"><div><div class="sh"><h2>{t('Experience','الخبرة')}</h2></div>{rows(lang,EXP,'exp')}</div><div><div class="sh"><h2>{t('Education','التعليم')}</h2></div>{rows(lang,EDU,'edu')}</div></div></section>
<section class="tight"><div class="wrap"><div class="sh"><h2>{t('Services','الخدمات')}</h2></div><div class="sv-grid">{serv_html(lang)}</div></div></section>
<section class="tight"><div class="wrap"><div class="sh"><h2>{t('Skills','المهارات')}</h2></div><div class="sk-grid">{skills_html(lang,d)}</div></div></section>'''
    return h+body+foot2(lang,d)

def contact2(lang):
    d=lang=='ar'; t=lambda e,a:T(lang,e,a)
    h=head2(lang,t('Contact | Moataz Mohammed','تواصل | معتز محمد'),'contact.html',d)
    body=f'''<section class="phead2"><div class="wrap"><h1 class="rv">{t('Contact','تواصل')}</h1><p class="rv">{t('You can email me or use the form below.','يمكنك مراسلتي عبر البريد أو من النموذج بالأسفل.')}</p></div></section>
<section class="tight" style="padding-top:0"><div class="wrap contact"><ul class="clinks rv"><li><span>{t('Email','البريد')}</span><a href="mailto:you@example.com" dir="ltr">[email placeholder]</a></li><li><span>LinkedIn</span><a href="#linkedin-placeholder" dir="ltr">[LinkedIn placeholder]</a></li><li><span>GitHub</span><a href="https://github.com/JinxX404" dir="ltr">github.com/JinxX404</a></li><li><span>{t('CV','السيرة الذاتية')}</span><a href="{CV}">{t('Download PDF','تحميل PDF')} ↓</a></li><li><span>{t('Location','الموقع')}</span><span>{t('Assiut, Egypt','أسيوط، مصر')}</span></li></ul>
<form class="f rv" novalidate><label>{t('Name','الاسم')}<input></label><label>{t('Email','البريد الإلكتروني')}<input type="email" dir="ltr"></label>
<label class="full">{t('Subject','الموضوع')}<input></label><label class="full">{t('Message','الرسالة')}<textarea></textarea></label>
<button class="btn pri full" type="submit">{t('Send','إرسال')}</button><div class="toast">{t('Mockup only. This form is not connected.','نموذج للعرض فقط، والنموذج غير متصل.')}</div></form></div></section>'''
    return h+body+foot2(lang,d)

def case2(lang):
    t=lambda e,a: T(lang,e,a); d=lang=='ar'; pre='../' if d else ''
    h=head2(lang,t('Mostashar | Case study','Mostashar | دراسة حالة'),'case-mostashar.html',d)
    F=[('AI legal assistant','مساعد قانوني بالذكاء الاصطناعي','Answers legal questions using a knowledge base of Egyptian law. It shows a note that its answers are guidance and not formal legal advice.','يجيب عن الأسئلة القانونية من قاعدة معرفة بالقوانين المصرية، ويوضّح أن إجاباته إرشاد وليست استشارة قانونية رسمية.'),
       ('Document analysis','تحليل المستندات','Uses AI to review legal documents and case details.','يراجع المستندات القانونية وتفاصيل القضية بمساعدة الذكاء الاصطناعي.'),
       ('Lawyer matching','مطابقة المحامين','Suggests lawyers for a case and explains each suggestion. Clients can also browse lawyers by specialization and reviews.','يرشّح محامين للقضية ويشرح سبب كل ترشيح. ويمكن للعميل أيضًا تصفّح المحامين حسب التخصص والتقييمات.'),
       ('Verified sign-up','تسجيل موثّق','Lawyers confirm their identity and bar membership before they appear on the platform.','يوثّق المحامي هويته وعضويته في النقابة قبل أن يظهر على المنصة.'),
       ('Contracts and milestones','العقود ومراحل التسليم','A contract starts only after both sides agree. The work is split into milestones, and a milestone is accepted automatically when its review period ends.','لا يبدأ العقد إلا بعد موافقة الطرفين. يُقسَّم العمل إلى مراحل، وتُقبل المرحلة تلقائيًا عند انتهاء مدة المراجعة.'),
       ('Escrow payments','الدفع عبر حساب ضمان','Payments stay in escrow until the client approves the work. Disagreements go through a dispute process.','يبقى المبلغ في حساب ضمان حتى يعتمد العميل العمل. وتُحل الخلافات من خلال مسار للنزاعات.'),
       ('Real-time chat','محادثة فورية','Clients and lawyers chat in real time and get notifications by email and SMS.','يتحدث العميل والمحامي مباشرة، وتصل الإشعارات عبر البريد والرسائل النصية.'),
       ('Admin area','لوحة الإدارة','Admins verify lawyers and manage wallets. Lawyers can publish legal articles.','يوثّق المشرفون المحامين ويديرون المحافظ. ويمكن للمحامين نشر مقالات قانونية.')]
    feats=''.join(f'<div class="rv"><b>{t(a,b)}</b><span>{t(c,e)}</span></div>' for a,b,c,e in F)
    RS=[('Team project','مشروع جماعي','Built by a team of five as our graduation project at ITI Assiut.','بنيناه فريقًا من خمسة أشخاص كمشروع تخرّج في ITI فرع أسيوط.'),
        ('AI search','البحث بالذكاء الاصطناعي','The legal assistant searches Egyptian law with Qdrant.','يبحث المساعد القانوني في القوانين المصرية باستخدام Qdrant.'),
        ('Payments','المدفوعات','Escrow payments run on Stripe. Hangfire handles the scheduled payouts.','تعمل المدفوعات عبر Stripe، ويتولى Hangfire التحويلات المجدولة.'),
        ('Interface','الواجهة','The interface is fully in Arabic, right to left, with light and dark themes.','الواجهة عربية بالكامل من اليمين إلى اليسار، بوضعين فاتح وداكن.')]
    res=''.join(f'<div class="rv"><b>{t(a,b)}</b><span>{t(c,e)}</span></div>' for a,b,c,e in RS)
    stack=[('API','ASP.NET Core 8 Web API · Clean Architecture'),(t('Data','البيانات'),'SQL Server · Entity Framework Core · ASP.NET Identity · JWT'),('AI','Qdrant vector search over a legal knowledge base'),(t('Payments','المدفوعات'),'Stripe'),(t('Real time and jobs','الوقت الفعلي والمهام'),'SignalR · Hangfire · MailKit · Twilio'),(t('Front end','الواجهة'),'React · TypeScript · Vite · Tailwind CSS'),(t('Testing','الاختبارات'),'Unit, integration and end-to-end tests · Serilog · Swagger')]
    gal=''.join(f'<figure class="rv-img{" wide" if k==0 else ""}{" tall" if k in (7,8) else ""}"><img src="{pre}img/mostashar-{k+1}.jpg" alt="Mostashar screen {k+1}" loading="lazy"></figure>' for k in range(9))
    toc=[('overview',t('Overview','نظرة عامة')),('problem',t('Problem','المشكلة')),('solution',t('Solution','الحل')),('results',t('Results','النتائج')),('gallery',t('Gallery','معرض الصور'))]
    body=f'''<div class="wrap"><div class="case-head"><a class="back" href="projects.html"><span class="arr" style="transform:scaleX(-1)">→</span> {t('All projects','كل المشاريع')}</a>
<h1 class="rv"><bdi>Mostashar</bdi></h1><div class="tagline rv" data-d="80">{t('An Arabic legal marketplace that connects clients with verified lawyers.','منصة قانونية عربية تربط العملاء بمحامين موثّقين.')}</div>
<dl class="summary rv" data-d="140"><div><dt>{t('Role','الدور')}</dt><dd>{t('Full-stack developer in a team of five','مطوّر Full-Stack ضمن فريق من خمسة')}</dd></div><div><dt>{t('Timeline','المدة')}</dt><dd>{t('July to August 2026','من يوليو إلى أغسطس 2026')}</dd></div><div><dt>{t('Context','السياق')}</dt><dd>{t('Graduation project at ITI Assiut','مشروع تخرّج في ITI فرع أسيوط')}</dd></div><div><dt>{t('Links','روابط')}</dt><dd><a class="link-u" href="https://github.com/JinxX404/SmartCourt" dir="ltr">GitHub repository</a></dd></div></dl>
<div class="case-hero rv-img"><img src="{pre}img/f2827b86-hero.jpg" alt="Mostashar"></div></div>
<div class="case-body"><nav class="toc">{''.join(f'<a href="#{a}">{b}</a>' for a,b in toc)}</nav><div style="min-width:0">
<div class="chapter" id="overview"><span class="eyebrow">01</span><h2>{t('Overview','نظرة عامة')}</h2>
<p class="lead rv">{t('Mostashar is an Arabic legal platform. Clients use it to understand their legal situation, find a licensed lawyer and pay for the work in one place. Lawyers use it to find clients and manage their contracts and messages.','Mostashar منصة قانونية عربية. يستخدمها العميل ليفهم موقفه القانوني ويجد محاميًا مرخّصًا ويدفع مقابل العمل في مكان واحد. ويستخدمها المحامي ليجد عملاء ويدير عقوده ورسائله.')}</p>
<p class="rv">{t('I built it with a team of five as our graduation project at ITI Assiut. The interface is fully in Arabic, right to left, with light and dark themes.','بنيتُها مع فريق من خمسة أشخاص كمشروع تخرّج في ITI فرع أسيوط. الواجهة عربية بالكامل من اليمين إلى اليسار، بوضعين فاتح وداكن.')}</p></div>
<div class="chapter" id="problem"><span class="eyebrow">02</span><h2>{t('Problem','المشكلة')} <span class="draft">{t('Draft','مسودة')}</span></h2>
<p class="lead rv">{t("People who need a lawyer often don't know where they stand legally or who to hire. Paying a lawyer online is also a risk for both sides.",'كثير ممن يحتاجون إلى محامٍ لا يعرفون موقفهم القانوني ولا من يختارون. كما أن الدفع لمحامٍ عبر الإنترنت فيه مخاطرة على الطرفين.')}</p></div>
<div class="chapter" id="solution"><span class="eyebrow">03</span><h2>{t('Solution','الحل')}</h2><p class="rv">{t('The platform handles each step of a case in one place.','تتعامل المنصة مع كل خطوة في القضية داخل مكان واحد.')}</p>
<div class="feat">{feats}</div><h3 style="margin:40px 0 8px;font-size:22px">{t('Architecture','البنية التقنية')}</h3><dl class="stack rv">{''.join(f'<dt>{a}</dt><dd>{esc(b)}</dd>' for a,b in stack)}</dl></div>
<div class="chapter" id="results"><span class="eyebrow">04</span><h2>{t('Results','النتائج')}</h2><div class="results">{res}</div>
<p class="rv" style="margin-top:24px"><span class="draft">{t('Add real numbers here','أضف أرقامًا حقيقية هنا')}</span> <span class="mute" style="font-size:15px">{t('For example the number of tests or screens. The CMS has none yet.','مثل عدد الاختبارات أو الشاشات. لا توجد أرقام في لوحة المحتوى بعد.')}</span></p></div>
<div class="chapter" id="gallery"><span class="eyebrow">05</span><h2>{t('Gallery','معرض الصور')}</h2><div class="gallery">{gal}</div></div>
</div></div>
<div class="pn"><a href="projects.html"><small>{t('Previous','السابق')}</small><b><bdi>Freelance Brain</bdi></b></a><a href="projects.html"><small>{t('Next','التالي')}</small><b><bdi>Power Saving Systems</bdi></b></a></div></div>'''
    return h+body+foot2(lang,d)

if os.path.exists(OUT): shutil.rmtree(OUT)
os.makedirs(OUT+'/ar')
for f in ['styles.css','app.js','robots.txt','_headers']: shutil.copy('site/'+f,OUT+'/'+f)
shutil.copytree('site/img',OUT+'/img')
shutil.copy('v2.css',OUT+'/v2.css')
for lang in ['en','ar']:
    base=OUT if lang=='en' else OUT+'/ar'
    for fn,f in [('index.html',home2),('projects.html',projects2),('case-mostashar.html',case2),('about.html',about2),('contact.html',contact2)]:
        open(f'{base}/{fn}','w').write(f(lang))
# v1 copy
shutil.copytree('site',OUT+'/v1',ignore=shutil.ignore_patterns('_headers','robots.txt'))
print('built v2')
