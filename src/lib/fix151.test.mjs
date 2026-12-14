import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canonicalUrl } from './pageMeta.js';
import { shouldServeNotFound } from './styleD.mjs';
import { buildAnalyticsCsv } from './analyticsCsv.mjs';
test('#151 uppercase uuid canonical, dotted junk 404',()=>{
 const id='B15D7E3B-A77B-4E2B-9A1B-1234567890AB';
 assert.equal(canonicalUrl(`/projects/${id}`),`https://moatazz.site/projects/${id.toLowerCase()}`);
 for(const bad of ['/foo.json','/cv.txt','/.env','/foo.php','/ar/foo.json']) assert.equal(shouldServeNotFound(bad),true,bad);
 for(const ok of ['/robots.txt','/sitemap.xml','/favicon.svg','/assets/app.js']) assert.equal(shouldServeNotFound(ok),false,ok);
 assert.match(readFileSync(new URL('../../public/_redirects',import.meta.url),'utf8'),/^\/\/\* \/:splat 301/m);
});
test('#151 csv includes omitted panels',()=>{
 const csv=buildAnalyticsCsv({hourlyViews:[{label:'01:00',count:2}],scrollDepth:[{threshold:50,count:1,pct:50}],utmMediums:[{label:'email',count:1}],totalEvents:9});
 for(const s of ['Hourly views','Scroll depth','UTM mediums','Total events']) assert.match(csv,new RegExp(s));
});
