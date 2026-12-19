import test from 'node:test'; import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { htmlStatus } from './styleD.mjs';
const read=(f)=>readFileSync(new URL('../../'+f,import.meta.url),'utf8').replace(/\r\n/g,'\n');
test('#149 encoded/legacy project soft-404s',()=>{
 const id='00000000-0000-0000-0000-000000000000';
 assert.equal(htmlStatus({pathname:`/case-study-detail/${id}`,projectExists:false}),404);
 assert.equal(htmlStatus({pathname:'/case-study-detail/not-a-uuid'}),404);
 assert.match(read('netlify/edge-functions/not-found-status.mjs'),/decodeURIComponent/);
});
test('#149 contact/Turnstile/405/content-type hardening present',()=>{
 const c=read('netlify/functions/contact-submit.mjs');
 assert.match(c,/toWellFormed/); assert.match(c,/success !== true/); assert.match(c,/Allow: 'POST'/); assert.match(c,/415/);
 assert.equal(existsSync(new URL('../../public/_redirects',import.meta.url)),false);
 assert.match(read('netlify.toml'),/from = "\/ar\/sitemap\.xml"\n\s*to = "\/sitemap\.xml"\n\s*status = 301/);
});
import { cleanContactField } from '../../netlify/functions/contact-submit.mjs';
test('#149 contact cap never splits a surrogate pair',()=>{
 const capped=cleanContactField('a'.repeat(4999)+'\u{1F600}'+'b'.repeat(10),5000);
 assert.equal(capped.isWellFormed(),true);
});
