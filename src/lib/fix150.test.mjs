import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verifiedTotpFactors } from './mfa.mjs';
const read=(f)=>readFileSync(new URL('../../'+f,import.meta.url),'utf8');
test('#150 backup factors listed, category id kept, local sign-out',()=>{
 assert.equal(verifiedTotpFactors({totp:[{id:'1',status:'verified'},{id:'2',status:'verified'},{id:'3',status:'unverified'}]}).length,2);
 assert.match(read('src/context/SkillsContext.jsx'),/createdId = result\.data\?\.id/);
 assert.match(read('src/context/AuthContext.jsx'),/scope: scope === 'global'/);
 assert.doesNotMatch(read('src/services/storageService.js'),/31536000/);
 assert.match(read('supabase/migrations/021_contact_force_fields.sql'),/new\.status := 'new'/);
});
