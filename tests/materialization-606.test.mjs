import test from 'node:test';
import assert from 'node:assert/strict';
import {runtime} from './helpers/runtime.mjs';
import {readFile} from 'node:fs/promises';

test('native scroll cancellation leaves finalization pending without another helper or generic delivery',async()=>{
  const env=runtime();env.context.scrollCancelled=true;env.session.results['Token.actor']=env.scrollResult;
  await assert.rejects(()=>env.api.finalizeTemplateResult(env.session,'Token.actor'));
  assert.equal(env.events.filter(event=>event==='modern-scroll').length,1);assert.ok(!env.events.includes('legacy-scroll'));
  assert.equal(env.created.length,0);assert.equal(env.scrollResult.pendingFinal,true);
});
test('a modern scroll error is propagated without a second creation attempt',async()=>{
  const env=runtime();env.context.scrollFailure=true;
  await assert.rejects(()=>env.api.materializeScroll(env.session,'Token.actor',env.scrollResult),/native scroll failure/);
  assert.ok(!env.events.includes('legacy-scroll'));assert.equal(env.created.length,0);
});
test('required enchantment riders cannot be skipped and marked complete',async()=>{
  const env=runtime({riders:{activity:['rider'],effect:[],item:[]}});env.context.noRiderAPI=true;
  await assert.rejects(()=>env.api.materializeMagicItem(env.session,'Token.actor',env.result));
  assert.equal(env.created.length,0);assert.ok(env.events.includes('delete-item'));
});

test('modern scroll helper receives the selected compendium UUID and produces one native consumable',async()=>{
  const env=runtime();const final=await env.api.materializeScroll(env.session,'Token.actor',env.scrollResult);
  assert.equal(env.created.length,1);assert.equal(env.created[0].type,'consumable');
  assert.equal(env.created[0].system.activities.cast.spell.uuid,env.spell.uuid);
  assert.equal(env.context.scrollArgs.uuid,env.spell.uuid);assert.equal(env.context.scrollArgs.options.level,2);assert.equal(env.context.scrollArgs.options.dialog,false);
  assert.equal(final.grantedUuid,env.created[0].uuid);assert.ok(!env.events.includes('legacy-scroll'));
});
test('successful native scroll finalization clears pending only after delivery',async()=>{
  const env=runtime();env.session.results['Token.actor']=env.scrollResult;
  await env.api.finalizeTemplateResult(env.session,'Token.actor');
  assert.equal(env.scrollResult.pendingFinal,false);assert.equal(env.scrollResult.finalizedFromUuid,'Compendium.test.magic.Item.scroll');assert.equal(env.scrollResult.grantedUuid,env.created[0].uuid);
});
test('cancelled scroll can be retried without duplicate delivery',async()=>{
  const env=runtime();env.session.results['Token.actor']=env.scrollResult;env.context.scrollCancelled=true;
  await assert.rejects(()=>env.api.finalizeTemplateResult(env.session,'Token.actor'));
  env.context.scrollCancelled=false;await env.api.finalizeTemplateResult(env.session,'Token.actor');
  await env.api.finalizeTemplateResult(env.session,'Token.actor');assert.equal(env.created.length,1);
});
test('scroll creation uses the older helper only when the modern capability is absent',async()=>{
  const env=runtime();delete env.context.dnd5e.documents.Item5e.createScrollFromCompendiumSpell;
  await env.api.materializeScroll(env.session,'Token.actor',env.scrollResult);
  assert.equal(env.events.filter(event=>event==='legacy-scroll').length,1);assert.ok(!env.events.includes('modern-scroll'));
  assert.equal(env.context.legacyArgs[0],env.spell);assert.equal(env.context.legacyArgs[2].dialog,false);assert.equal(env.created.length,1);
});
test('older-helper cancellation does not fall through to a generic scroll',async()=>{
  const env=runtime();delete env.context.dnd5e.documents.Item5e.createScrollFromCompendiumSpell;env.context.scrollCancelled=true;
  await assert.rejects(()=>env.api.materializeScroll(env.session,'Token.actor',env.scrollResult));assert.equal(env.created.length,0);
});
test('legacy helper queue continues after a rejected creation',async()=>{
  const env=runtime();delete env.context.dnd5e.documents.Item5e.createScrollFromCompendiumSpell;let count=0;
  env.context.dnd5e.documents.Item5e.createScrollFromSpell=async()=>{count++;if(count===1)throw Error('first failure');return structuredClone(env.scrollData);};
  await assert.rejects(()=>env.api.materializeScroll(env.session,'Token.actor',env.scrollResult),/first failure/);
  await env.api.materializeScroll(env.session,'Token.actor',env.scrollResult);assert.equal(count,2);assert.equal(env.created.length,1);
});
test('6.x without native scroll APIs blocks manual template substitution',async()=>{
  const env=runtime();env.context.dnd5e.documents.Item5e={};
  await assert.rejects(()=>env.api.materializeScroll(env.session,'Token.actor',env.scrollResult));assert.equal(env.created.length,0);
});
test('legacy 5.3.3 without helper APIs retains the existing manual path',async()=>{
  const env=runtime({version:'5.3.3'});env.context.dnd5e.documents.Item5e={};
  await env.api.materializeScroll(env.session,'Token.actor',env.scrollResult);assert.equal(env.created.length,1);
});
test('missing spell documents fail before helper or inventory mutation',async()=>{
  const env=runtime();env.docs.delete(env.spell.uuid);
  await assert.rejects(()=>env.api.materializeScroll(env.session,'Token.actor',env.scrollResult));assert.deepEqual(env.events,[]);
});
test('no matching spell after class/school filtering leaves the result pending',async()=>{
  const env=runtime();env.session.finalOverrides={'Token.actor':{spellClass:'cleric'}};env.session.results['Token.actor']=env.scrollResult;
  await assert.rejects(()=>env.api.finalizeTemplateResult(env.session,'Token.actor'));assert.equal(env.scrollResult.pendingFinal,true);assert.equal(env.created.length,0);
});
for(const kind of ['scroll','template'])test(`${kind}: automatic delivery off produces a preview without Actor changes`,async()=>{
  const env=runtime({autoGrant:false});const result=kind==='scroll'?env.scrollResult:env.result;
  env.session.results['Token.actor']=result;await env.api.finalizeTemplateResult(env.session,'Token.actor');
  assert.equal(env.created.length,0);assert.equal(result.pendingFinal,false);assert.equal(result.grantedUuid,null);assert.equal(result.grantFailed,false);
});
test('enchantment uses the reserved profile, validates compatibility and stamps the finished Item',async()=>{
  const env=runtime();let validated=false;env.activity.canEnchant=()=>{validated=true;return [];};
  const final=await env.api.materializeMagicItem(env.session,'Token.actor',env.result);
  assert.equal(validated,true);assert.equal(env.context.enchantArgs.profileId,'profile');assert.equal(env.context.enchantArgs.options.strict,false);
  assert.equal(final.grantedUuid,env.created[0].uuid);assert.equal(env.created[0].flags['easy-magic-items'].resolution.complete,true);
  assert.equal(env.created[0].flags['easy-magic-items'].stagingResolution,false);
});
test('invalid reserved enchantment profile fails before creating a base Item',async()=>{
  const env=runtime();env.result.selectedProfileId='missing';
  await assert.rejects(()=>env.api.materializeMagicItem(env.session,'Token.actor',env.result));assert.equal(env.created.length,0);assert.ok(!env.events.includes('create-item'));
});
for(const reason of ['incompatible','apply-error','cancelled','wrong-profile','semantic-mismatch'])test(`${reason}: partial enchantment is removed and finalization stays pending`,async()=>{
  const env=runtime();env.session.results['Token.actor']=env.result;
  if(reason==='incompatible')env.context.validationErrors=[{message:'synthetic incompatibility'}];
  if(reason==='apply-error')env.context.enchantFailure=true;
  if(reason==='cancelled')env.context.enchantCancelled=true;
  if(reason==='wrong-profile')env.context.appliedProfile='other-profile';
  if(reason==='semantic-mismatch')env.result.selectedProfileSemantics=['damage:fire'];
  await assert.rejects(()=>env.api.finalizeTemplateResult(env.session,'Token.actor'));
  assert.equal(env.created.length,0);assert.ok(env.events.includes('delete-item'));assert.equal(env.result.pendingFinal,true);
});
test('native riders are collected with exact profile/activity context and applied once',async()=>{
  const env=runtime({riders:{activity:['rider'],effect:[],item:[]}});
  env.context.batch=[{action:'update',documentName:'Item',updates:[{_id:'synthetic','system.activities':{rider:{type:'utility'}}}]}];
  await env.api.materializeMagicItem(env.session,'Token.actor',env.result);
  assert.equal(env.context.riderOptions.dnd5e.enchantmentProfile,'profile');assert.equal(env.context.riderOptions.dnd5e.activityId,'setup');
  assert.equal(env.events.filter(event=>event==='modify-batch').length,1);assert.equal(env.context.appliedBatch,env.context.batch);
  assert.equal(env.created[0].flags['easy-magic-items'].resolution.complete,true);
});
for(const kind of ['activity','effect','item'])test(`required ${kind} riders with an empty native batch block delivery`,async()=>{
  const env=runtime({riders:{activity:[],effect:[],item:[],[kind]:['missing-rider']}});
  await assert.rejects(()=>env.api.materializeMagicItem(env.session,'Token.actor',env.result));assert.equal(env.created.length,0);
});
test('malformed rider batch is not treated as completed materialization',async()=>{
  const env=runtime();env.context.batch={};
  await assert.rejects(()=>env.api.materializeMagicItem(env.session,'Token.actor',env.result));assert.equal(env.created.length,0);
});
test('native rider batch failure rolls back the staging Item',async()=>{
  const env=runtime({riders:{activity:['rider'],effect:[],item:[]}});env.context.batch=[{action:'update'}];env.context.batchFailure=true;
  await assert.rejects(()=>env.api.materializeMagicItem(env.session,'Token.actor',env.result),/native batch failure/);assert.equal(env.created.length,0);
});
test('older rider helper remains supported when modern batch APIs are absent',async()=>{
  const env=runtime({riders:{activity:['rider'],effect:[],item:[]}});env.context.noRiderAPI=true;env.context.legacyRiderAPI=true;
  await env.api.materializeMagicItem(env.session,'Token.actor',env.result);assert.equal(env.events.filter(event=>event==='legacy-riders').length,1);assert.equal(env.created.length,1);
});
test('rider failure is retryable without leaving duplicate base Items',async()=>{
  const env=runtime({riders:{activity:['rider'],effect:[],item:[]}});env.session.results['Token.actor']=env.result;
  await assert.rejects(()=>env.api.finalizeTemplateResult(env.session,'Token.actor'));
  env.context.batch=[{action:'update'}];await env.api.finalizeTemplateResult(env.session,'Token.actor');
  assert.equal(env.created.length,1);assert.equal(env.result.pendingFinal,false);
});
test('delivery copies source data, strips document identity and preserves mechanics',async()=>{
  const env=runtime();const before=structuredClone(env.baseData);
  await env.api.materializeMagicItem(env.session,'Token.actor',env.result);
  assert.deepEqual(env.baseData,before);const created=env.created[0];
  assert.equal(created._id,undefined);assert.equal(created.folder,undefined);assert.equal(created.ownership,undefined);assert.equal(created._stats,undefined);
  assert.equal(created.system.type.baseItem,before.system.type.baseItem);assert.equal(created.flags['easy-magic-items'].sourceUuid,env.template.uuid);
});
test('a profile with no riders does not require an extra rider helper',async()=>{
  const env=runtime();env.context.noRiderAPI=true;
  await env.api.materializeMagicItem(env.session,'Token.actor',env.result);assert.equal(env.created.length,1);
});
test('failed enchantment cleanup preserves pre-existing actor items',async()=>{
  const env=runtime();const existing={id:'original',name:'Existing personal item'};env.created.push(existing);env.context.enchantFailure=true;
  await assert.rejects(()=>env.api.materializeMagicItem(env.session,'Token.actor',env.result));
  assert.equal(env.created.length,1);assert.equal(env.created[0],existing);
});
test('an incompatible explicitly selected base fails before inventory mutation',async()=>{
  const env=runtime();env.api.setCatalog({items:[],spells:[],baseItems:[{uuid:'Compendium.test.base.Item.other',name:'Synthetic sword',documentType:'weapon',category:'weapon'}]});
  env.session.finalOverrides={'Token.actor':{itemBase:'Compendium.test.base.Item.other'}};
  await assert.rejects(()=>env.api.materializeMagicItem(env.session,'Token.actor',env.result));assert.equal(env.created.length,0);assert.ok(!env.events.includes('create-item'));
});
for(const count of [1,3,6])test(`${count} participants: scroll delivery targets each selected Actor exactly once`,async()=>{
  const env=runtime();const deliveries=[];
  env.session.participants=Array.from({length:count},(_,index)=>({tokenUuid:`Token.${index}`,actorUuid:`Actor.${index}`}));
  for(const participant of env.session.participants)env.docs.set(participant.actorUuid,{documentName:'Actor',async createEmbeddedDocuments(type,rows){
    assert.equal(type,'Item');deliveries.push({actorUuid:participant.actorUuid,rows});return rows.map(row=>({...row,uuid:`${participant.actorUuid}.Item.scroll`}));
  }});
  const results=await Promise.all(env.session.participants.map(participant=>env.api.materializeScroll(env.session,participant.tokenUuid,{...env.scrollResult})));
  assert.equal(deliveries.length,count);
  for(const participant of env.session.participants){const delivery=deliveries.find(row=>row.actorUuid===participant.actorUuid);assert.equal(delivery.rows.length,1);assert.equal(delivery.rows[0].flags['easy-magic-items'].participantTokenUuid,participant.tokenUuid);}
  assert.equal(new Set(results.map(result=>result.grantedUuid)).size,count);
});
test('read-only native 6.x source exposes cancellation and rider batch contracts used here',async()=>{
  const root=process.env.DND5E_REFERENCE_ROOT??'C:/Users/VICTOR/AppData/Local/FoundryVTT/Data/systems/dnd5e';
  const source=await readFile(`${root}/dnd5e.mjs`,'utf8');
  assert.ok(source.includes('static async createScrollFromCompendiumSpell(uuid, config={})'));
  assert.ok(source.includes('Hooks.call("dnd5e.preCreateScrollFromCompendiumSpell", spell, config) === false ) return;'));
  assert.ok(source.includes('async applyEnchantment(profileId, item, { chatMessage, concentration, strict=true }={})'));
  assert.ok(
    source.includes('const { enchantmentProfile, activityId } = options.dnd5e ?? {};')
    || source.includes('const { activity: activityUuid, profile: enchantmentProfile } = this.origin;')
  );
});
