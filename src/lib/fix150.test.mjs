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
test('#150 signIn MFA error check is reachable (fail closed, #129)',()=>{
 const auth=read('src/context/AuthContext.jsx');
 assert.match(auth,/error: mfaError \} = await mfaStatus/);
 assert.doesNotMatch(auth,/return \{ success: true, user: data\.user, mfaRequired: true, factorId: factor\.id \};\s+const/);
 assert.match(read('src/context/PortfolioSettingsContext.jsx'),/no row was updated/);
 assert.match(read('src/context/SkillsContext.jsx'),/result\.data\?\.id/);
});
