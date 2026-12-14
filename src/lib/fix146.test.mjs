import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const read=(f)=>readFileSync(new URL('../../'+f,import.meta.url),'utf8');
test('#146 fresh DB: function defined before 009 triggers, 017 captures columns/triggers',()=>{
 const m009=read('supabase/migrations/009_services_faq.sql');
 assert.ok(m009.indexOf('create or replace function public.update_updated_at_column') < m009.indexOf('create trigger update_services'));
 const m017=read('supabase/migrations/020_fresh_db_capture.sql');
 for(const s of ['project_type text','start_date date','end_date date','update_updated_at_column','portfolio_settings','skill_categories']) assert.match(m017,new RegExp(s));
 assert.ok(readdirSync(new URL('../../supabase/migrations/',import.meta.url)).includes('020_fresh_db_capture.sql'));
});
test('#146 env files ignored except example; README creates admin',()=>{
 const gi=read('.gitignore'); assert.match(gi,/^\.env\.\*$/m); assert.match(gi,/^!\.env\.example$/m);
 const r=read('README.md'); assert.match(r,/insert into public\.admin_users/); assert.match(r,/020_fresh_db_capture/);
 for(const v of ['TURNSTILE_SECRET_KEY','GA_API_SECRET','SEARCH_CONSOLE_SITE_URL']) assert.match(read('.env.example'),new RegExp(v));
});
