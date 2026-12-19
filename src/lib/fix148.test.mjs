import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPreview, renderHeadTags } from './linkPreview.mjs';
import { projectTitle } from './styleD.mjs';
const read=(f)=>readFileSync(new URL('../../'+f,import.meta.url),'utf8');
test('#148 title_ar, no privacy footer, contact aria, rAF gating',()=>{
 assert.equal(projectTitle({title:'Blog',title_ar:'مدونة'},'ar'),'مدونة');
 assert.doesNotMatch(read('src/components/Layout.jsx'),/d-foot|nav\.privacy/);
 assert.match(read('src/components/style-d/ContactPanel.jsx'),/aria-describedby/);
 assert.match(read('src/components/style-d/useStyleMotion.js'),/needsLoop/);
});
test('#148 meta description clipped, twitter alt + article tags',()=>{
 const id='11111111-1111-4111-8111-111111111111';
 const prev=buildPreview({pathname:`/projects/${id}`,settings:{profile:{full_name:'Moataz'}},project:{id,title:'P',description:'word '.repeat(80),publishing_status:'published',visibility:'public',created_at:'2026-01-01T00:00:00Z'}});
 assert.ok(prev.description.length<=160, prev.description.length);
 const head=renderHeadTags(prev);
 assert.match(head,/twitter:image:alt/); assert.match(head,/article:published_time/); assert.match(head,/article:author/);
});
test('AUD-009 / AUD-052 / AUD-054 case study title localization and Layout parity',()=>{
 const detail=read('src/pages/case-study-detail/index.jsx');
 assert.doesNotMatch(detail,/rawTitle=\{caseStudy\?\.titleEnglish\}/);
 assert.doesNotMatch(detail,/titleEnglish:/);
 const layout=read('src/components/Layout.jsx');
 assert.match(layout,/clipMetaDescription\(/);
 assert.match(layout,/matchesRoutePrefix\(location\.pathname, prefix\)/);
 assert.match(layout,/name="twitter:image:alt" content=\{imageAlt\}/);
 assert.match(layout,/property="article:published_time"/);
 assert.match(layout,/property="article:author"/);
 assert.match(layout,/gaViewQueueRef\.current\.note\(\{ path: route, title: siteTitle \}\)/);
 assert.match(layout,/page_title: queuedTitle \|\|/);
});
