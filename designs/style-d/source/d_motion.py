CSS_MOTION = r"""
/* ---- motion and polish pass ---- */
body{transition:background-color .45s ease,color .45s ease}
body:before{content:"";position:fixed;inset:0;pointer-events:none;z-index:60;opacity:.07;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 .55 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")}
html.dark body:before{opacity:.10;filter:invert(1)}
::view-transition-old(root),::view-transition-new(root){animation:none;mix-blend-mode:normal}
::selection{background:var(--acc);color:#fff}
.mono,.pl .n,.toc a i{font-variant-numeric:tabular-nums}
h2,h3,.side p{text-wrap:pretty}
.prog{position:fixed;top:0;left:0;right:0;height:2px;background:var(--acc);transform:scaleX(0);transform-origin:0 50%;z-index:70;pointer-events:none}
html[dir=rtl] .prog{transform-origin:100% 50%}
.bigwrap{transform-origin:50% 100%;will-change:transform}
.big .w{display:inline-block;white-space:nowrap;overflow:hidden;vertical-align:top;padding-bottom:.04em}
.big .w+.w{margin-inline-start:.16em;color:var(--acc)}
.big .ch{display:inline-block}
html.anim .big .ch{transform:translateY(112%);animation:up .9s cubic-bezier(.2,.75,.1,1) forwards;animation-delay:calc(var(--i)*38ms + .12s)}
html.anim .hero-row>*{opacity:0;transform:translateY(12px);animation:fade .8s cubic-bezier(.2,.7,.1,1) forwards;animation-delay:calc(.75s + var(--i,0)*90ms)}
@keyframes fade{to{opacity:1;transform:none}}
.hint{display:inline-flex;align-items:center;gap:10px}
.hint i{position:relative;display:block;width:1px;height:30px;background:var(--line);overflow:hidden}
.hint i:after{content:"";position:absolute;left:0;top:-40%;width:1px;height:40%;background:var(--acc);animation:drip 1.8s cubic-bezier(.6,0,.3,1) infinite}
@keyframes drip{to{top:110%}}
.ticker{overflow:hidden;border-bottom:1px solid var(--line);padding:14px 0;white-space:nowrap}
.tk-in{display:flex;width:max-content;animation:tick 48s linear infinite}
html[dir=rtl] .tk-in{animation-name:tickr}
.ticker:hover .tk-in{animation-play-state:paused}
.tk-in span{font-family:Archivo,sans-serif;font-weight:800;font-variation-settings:"wdth" 70;text-transform:uppercase;font-size:22px;line-height:1.2;color:var(--mute);padding:0 18px}
.tk-in b{color:var(--acc);font-weight:400}
@keyframes tick{to{transform:translateX(-50%)}}@keyframes tickr{to{transform:translateX(50%)}}
.toc{position:relative;padding-inline-start:16px}
.toc a:after,.toc a.on:after{display:none}
.toc .ind{position:absolute;inset-inline-start:0;top:0;width:2px;height:0;background:var(--acc);border-radius:2px;transition:transform .5s cubic-bezier(.2,.75,.1,1),height .5s cubic-bezier(.2,.75,.1,1);will-change:transform}
.toc a{transition:color .3s,transform .4s cubic-bezier(.2,.75,.1,1)}.toc a.on{transform:translateX(5px)}html[dir=rtl] .toc a.on{transform:translateX(-5px)}
.toc a.on i{color:var(--acc)}
.sh{border-bottom:0;position:relative}
.sh:after{content:"";position:absolute;inset-inline:0;bottom:0;height:2px;background:var(--ink);transform-origin:0 50%}
html[dir=rtl] .sh:after{transform-origin:100% 50%}
.sh .num{font:500 13px 'JetBrains Mono',monospace;color:var(--acc);vertical-align:top;margin-inline-end:12px;display:inline-block;letter-spacing:0}
html.anim .sh:after{transform:scaleX(0);transition:transform 1.1s cubic-bezier(.2,.75,.1,1)}
html.anim .sh.in:after{transform:none}
html.anim .sh h2{clip-path:inset(0 0 100% 0);transform:translateY(30%);transition:clip-path .9s cubic-bezier(.2,.75,.1,1) .1s,transform .9s cubic-bezier(.2,.75,.1,1) .1s}
html.anim .sh.in h2{clip-path:inset(-10% -10% -10% -10%);transform:none}
html.anim .sh .num{opacity:0;transform:translateY(-8px);transition:opacity .6s .4s,transform .6s .4s}
html.anim .sh.in .num{opacity:1;transform:none}
html.anim .sh>a{opacity:0;transition:opacity .6s .5s}html.anim .sh.in>a{opacity:1}
html.anim .rv{opacity:0;transform:translateY(26px);transition:opacity .8s cubic-bezier(.2,.7,.1,1),transform 1s cubic-bezier(.2,.75,.1,1);transition-delay:calc(var(--d,0)*70ms)}
html.anim .rv.in{opacity:1;transform:none}
html.anim .strip a.rv img,html.anim .map.rv canvas{clip-path:inset(0 0 100% 0);transition:clip-path 1.1s cubic-bezier(.2,.75,.1,1),transform .6s cubic-bezier(.2,.75,.1,1);transition-delay:calc(var(--d,0)*70ms + .1s),0s}
html.anim .strip a.rv.in img,html.anim .map.rv.in canvas{clip-path:inset(0 0 0 0)}
.pl h3{transition:color .25s,transform .5s cubic-bezier(.2,.75,.1,1),letter-spacing .5s cubic-bezier(.2,.75,.1,1)}
.pl a:hover h3{letter-spacing:.012em;transform:translateX(14px)}html[dir=rtl] .pl a:hover h3{transform:translateX(-14px)}
.pl .n,.pl .m{transition:color .25s}.pl a:hover .n{color:var(--acc)}.pl a:hover .m{color:var(--ink)}
.follow{width:360px;border-radius:6px;opacity:0;transition:opacity .3s;will-change:transform}
.follow.on{opacity:1}
.strip{cursor:grab;user-select:none;-webkit-user-select:none}.strip.drag{cursor:grabbing;scroll-snap-type:none}
.strip.drag a{pointer-events:none}.strip img{-webkit-user-drag:none}
.strip a:hover img{transform:scale(1.02)}
.cur{position:fixed;top:0;left:0;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;background:var(--acc);pointer-events:none;z-index:80;opacity:0;transition:width .25s,height .25s,margin .25s,opacity .3s,background-color .25s;will-change:transform}
html.has-cur .cur{opacity:1}
.cur.big{width:44px;height:44px;margin:-22px 0 0 -22px;background:color-mix(in srgb,var(--acc) 22%,transparent)}
[data-mag]{display:inline-block;transition:transform .35s cubic-bezier(.2,.75,.1,1)}
@media (max-width:900px){.hint{display:none}.big{font-size:19.5vw}html[lang=ar] .big{font-size:26vw}.big .w{display:block}.big .w+.w{margin-inline-start:0}.tk-in span{font-size:17px;padding:0 12px}.ticker{padding:11px 0}.mbar a{transition:color .3s,box-shadow .3s}}
"""

JS_MOTION = r"""
(function(){
var H=document.documentElement,rm=matchMedia('(prefers-reduced-motion:reduce)').matches,fine=matchMedia('(hover:hover) and (pointer:fine)').matches,desk=matchMedia('(min-width:901px)').matches,rtl=document.dir==='rtl';
document.querySelectorAll('[data-theme-d]').forEach(function(b){b.addEventListener('click',function(e){
 var go=function(){H.classList.toggle('dark');try{localStorage.setItem('mock-style-d',H.classList.contains('dark')?'dark':'light')}catch(_){}};
 if(rm||!document.startViewTransition){go();return}
 var x=e.clientX||innerWidth/2,y=e.clientY||40,r=Math.hypot(Math.max(x,innerWidth-x),Math.max(y,innerHeight-y));
 var t=document.startViewTransition(go);t.ready.then(function(){H.animate({clipPath:['circle(0px at '+x+'px '+y+'px)','circle('+r+'px at '+x+'px '+y+'px)']},{duration:650,easing:'cubic-bezier(.2,.75,.1,1)',pseudoElement:'::view-transition-new(root)'})})})});
['.side>*','.pl a','.srv>div','.erow','.skl>div','.strip a','.ct>p','.ct>.mail','.ct>.lk','.cap'].forEach(function(sel){var n=0,last=null;document.querySelectorAll(sel).forEach(function(el){if(el.parentNode!==last){n=0;last=el.parentNode}el.classList.add('rv');el.style.setProperty('--d',Math.min(n++,6))})});
document.querySelectorAll('.map').forEach(function(m){m.classList.add('rv')});
var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}})},{rootMargin:'0px 0px -6% 0px',threshold:.01});
document.querySelectorAll('.rv,.sh').forEach(function(el){io.observe(el)});
var toc=document.querySelector('.toc'),ind=toc&&toc.querySelector('.ind'),links=[].slice.call(document.querySelectorAll('.toc a,.mbar a'));
function setActive(id){links.forEach(function(a){var on=a.getAttribute('href')==='#'+id;a.classList.toggle('on',on);if(on&&ind&&a.parentNode===toc){ind.style.height=a.offsetHeight+'px';ind.style.transform='translateY('+a.offsetTop+'px)'}if(on&&a.parentNode.classList.contains('mbar')){var p=a.parentNode;if(p.scrollWidth>p.clientWidth)p.scrollTo({left:a.offsetLeft-p.clientWidth/2+a.offsetWidth/2,behavior:rm?'auto':'smooth'})}})}
var so=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting)setActive(e.target.id)})},{rootMargin:'-40% 0px -55% 0px'});
document.querySelectorAll('.sec').forEach(function(s){so.observe(s)});
var prog=document.querySelector('.prog'),bw=document.querySelector('.bigwrap'),hero=document.querySelector('.hero'),f=document.querySelector('.follow'),cur=document.querySelector('.cur');
var mx=innerWidth/2,my=innerHeight/2,fx=mx,fy=my,cx=mx,cy=my,rot=0,sc=.86,fOn=false,pmx=mx;
addEventListener('pointermove',function(e){if(e.pointerType!=='mouse')return;mx=e.clientX;my=e.clientY},{passive:true});
if(fine&&!rm){H.classList.add('has-cur');document.addEventListener('pointerover',function(e){cur.classList.toggle('big',!!(e.target.closest&&e.target.closest('a,button,canvas,.strip')))})}
if(desk&&fine&&!rm&&f){document.querySelectorAll('.pl a').forEach(function(a){a.addEventListener('mouseenter',function(){if(f.getAttribute('src')!==a.dataset.img)f.src=a.dataset.img;fOn=true;f.classList.add('on')});a.addEventListener('mouseleave',function(){fOn=false;f.classList.remove('on')})})}
function loop(){
 var y=scrollY,max=H.scrollHeight-innerHeight;prog.style.transform='scaleX('+(max>0?Math.min(y/max,1):0).toFixed(4)+')';
 if(!rm&&bw&&hero){var hh=hero.offsetHeight||1,p=Math.min(Math.max(y/hh,0),1);if(p<1){var px=fine?(mx/innerWidth-.5)*-18:0;bw.style.transform='translate3d('+px.toFixed(2)+'px,'+(-p*60).toFixed(1)+'px,0) scale('+(1-p*.08).toFixed(4)+','+(1-p*.32).toFixed(4)+')';bw.style.opacity=(1-p*.6).toFixed(3)}}
 if(!rm&&fine){var ox=rtl?mx-398:mx+28,oy=my-120;if(ox+370>innerWidth)ox=mx-398;if(ox<10)ox=mx+28;var dx=ox-fx;fx+=dx*.14;fy+=(oy-fy)*.14;var vel=mx-pmx;pmx=mx;rot+=((Math.max(-10,Math.min(10,vel*.5)))-rot)*.12;sc+=((fOn?1:.86)-sc)*.15;if(f)f.style.transform='translate3d('+fx.toFixed(1)+'px,'+fy.toFixed(1)+'px,0) rotate('+rot.toFixed(2)+'deg) scale('+sc.toFixed(3)+')';
  cx+=(mx-cx)*.28;cy+=(my-cy)*.28;cur.style.transform='translate3d('+cx.toFixed(1)+'px,'+cy.toFixed(1)+'px,0)'}
 requestAnimationFrame(loop)}
requestAnimationFrame(loop);
if(fine&&!rm){document.querySelectorAll('[data-mag],.side .lk a').forEach(function(el){if(getComputedStyle(el).display==='inline')el.style.display='inline-block';el.style.transition='transform .35s cubic-bezier(.2,.75,.1,1),color .2s';el.addEventListener('pointermove',function(e){var r=el.getBoundingClientRect(),x=e.clientX-r.left-r.width/2,y=e.clientY-r.top-r.height/2;el.style.transform='translate('+(x*.28).toFixed(1)+'px,'+(y*.4).toFixed(1)+'px)'});el.addEventListener('pointerleave',function(){el.style.transform=''})})}
var s=document.querySelector('.strip');if(s){var down=false,lx=0,v=0,moved=0,raf=0;
 s.addEventListener('pointerdown',function(e){if(e.pointerType!=='mouse'||e.button!==0)return;down=true;moved=0;lx=e.clientX;v=0;cancelAnimationFrame(raf);s.setPointerCapture(e.pointerId)});
 s.addEventListener('pointermove',function(e){if(!down)return;var dx=e.clientX-lx;lx=e.clientX;moved+=Math.abs(dx);if(moved>4)s.classList.add('drag');s.scrollLeft-=dx;v=dx});
 function end(){if(!down)return;down=false;if(rm){s.classList.remove('drag');return}(function g(){if(Math.abs(v)<.4){s.classList.remove('drag');return}s.scrollLeft-=v;v*=.94;raf=requestAnimationFrame(g)})()}
 s.addEventListener('pointerup',end);s.addEventListener('pointercancel',end);
 s.addEventListener('click',function(e){if(moved>4){e.preventDefault();e.stopPropagation()}},true);
 document.querySelectorAll('[data-s]').forEach(function(b){b.addEventListener('click',function(){var dir=rtl?-1:1;s.scrollBy({left:dir*+b.dataset.s*340,behavior:rm?'auto':'smooth'})})});}
})();
"""
