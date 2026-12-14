import test from 'node:test'; import assert from 'node:assert/strict';
import { aggregateEvents, classifySource } from './analyticsAggregate.mjs';
import { scrollPercent } from './collector.js';
const row=(o)=>({event_type:'page_view',path:'/',session_id:'s1',visitor_id:'v1',created_at:'2026-12-13T10:00:00Z',...o});
test('#147 engaged mirrors GA, source locks to first view',()=>{
 const clickOnly=aggregateEvents([row({}),row({event_type:'click',created_at:'2026-12-13T10:00:05Z'})],{days:0});
 assert.equal(clickOnly.bounceRate,100);
 const later=aggregateEvents([row({}),row({referrer:'https://www.google.com/search',created_at:'2026-12-13T10:20:00Z'})],{days:0});
 assert.equal(later.trafficChannels[0].channel,'Direct/unknown');
 assert.equal(scrollPercent(0,900,800),0);
 assert.equal(aggregateEvents([],{days:0}).bounceRate,null);
});
test('#147 channel gaps',()=>{
 assert.deepEqual(classifySource('',{utm_source:'youtube'}),{channel:'Social',source:'YouTube'});
 assert.deepEqual(classifySource('',{utm_source:'lnkd.in'}),{channel:'Social',source:'LinkedIn'});
 assert.deepEqual(classifySource('',{utm_source:'newsletter',utm_medium:'email'}),{channel:'Email',source:'newsletter'});
 assert.deepEqual(classifySource('https://www.startpage.com/sp/search',{}),{channel:'Search',source:'Startpage'});
 assert.deepEqual(classifySource('',{utm_source:'grok.com'}),{channel:'AI assistant',source:'Grok'});
});
