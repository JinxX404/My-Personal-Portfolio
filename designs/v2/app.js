(function(){
  var d=document.documentElement;
  // theme
  function setTheme(t){d.classList.toggle('dark',t==='dark');try{localStorage.setItem('mock-theme',t)}catch(e){}
    document.querySelectorAll('[data-theme-toggle]').forEach(function(b){b.setAttribute('aria-pressed',t==='dark');b.innerHTML=t==='dark'?'&#9728;':'&#9790;';b.title=t==='dark'?'Light':'Dark'})}
  setTheme(d.classList.contains('dark')?'dark':'light');
  document.addEventListener('click',function(e){
    var b=e.target.closest('[data-theme-toggle]'); if(b){setTheme(d.classList.contains('dark')?'light':'dark')}
    var m=e.target.closest('[data-menu]'); if(m){document.querySelector('.drawer').classList.toggle('on')}
    var l=e.target.closest('[data-lang]'); if(l){try{localStorage.setItem('mock-lang',l.getAttribute('data-lang'))}catch(_){}}
    var g=e.target.closest('.gallery figure'); if(g){var lb=document.querySelector('.lightbox');lb.querySelector('img').src=g.querySelector('img').src;lb.classList.add('on')}
    if(e.target.closest('.lightbox')){document.querySelector('.lightbox').classList.remove('on')}
    var f=e.target.closest('.filters button'); if(f){var k=f.getAttribute('data-f');document.querySelectorAll('.filters button').forEach(function(x){x.classList.toggle('on',x===f)});document.querySelectorAll('.pgrid .card').forEach(function(c){c.classList.toggle('hide',k!=='all'&&c.getAttribute('data-type')!==k)})}
  });
  var mc=document.querySelector('.mcta'),ct=document.getElementById('contact');function onS(){if(!mc)return;var y=scrollY,show=y>600;if(ct){var r=ct.getBoundingClientRect();if(r.top<innerHeight)show=false}mc.classList.toggle('show',show)}addEventListener('scroll',onS,{passive:true});onS();
  // form
  document.querySelectorAll('form.f').forEach(function(f){f.addEventListener('submit',function(e){e.preventDefault();f.querySelector('.toast').style.display='block'})});
  // reveal
  var els=document.querySelectorAll('.rv,.rv-img');
  if(!('IntersectionObserver' in window)||matchMedia('(prefers-reduced-motion: reduce)').matches){els.forEach(function(x){x.classList.add('in')});return}
  var io=new IntersectionObserver(function(es){es.forEach(function(en){if(en.isIntersecting){en.target.classList.add('in');io.unobserve(en.target)}})},{rootMargin:'0px 0px -8% 0px',threshold:.08});
  els.forEach(function(x,i){x.style.transitionDelay=(x.dataset.d||0)+'ms';io.observe(x)});
  // toc
  var toc=document.querySelectorAll('.toc a'); if(toc.length){var io2=new IntersectionObserver(function(es){es.forEach(function(en){if(en.isIntersecting){toc.forEach(function(a){a.classList.toggle('on',a.getAttribute('href')==='#'+en.target.id)})}})},{rootMargin:'-40% 0px -55% 0px'});document.querySelectorAll('.chapter').forEach(function(c){io2.observe(c)})}
})();
