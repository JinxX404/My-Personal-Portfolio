import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPreview, renderHeadTags } from './linkPreview.mjs';
import { projectTitle } from './styleD.mjs';
const read=(f)=>readFileSync(new URL('../../'+f,import.meta.url),'utf8');
test('#148 title_ar, privacy footer, contact aria, rAF gating',()=>{
 assert.equal(projectTitle({title:'Blog',title_ar:'مدونة'},'ar'),'مدونة');
 assert.match(read('src/components/Layout.jsx'),/d-foot[\s\S]{0,120}nav\.privacy/);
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
