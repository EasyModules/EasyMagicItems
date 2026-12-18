// Real entrypoint in a VM, with synthetic compendium documents and native API
// boundaries. No Foundry world, licensed content or real rules engine is loaded.
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import * as recommendations from '../../scripts/recommendation-utils.mjs';
const source=(await readFile(new URL('../../scripts/main.mjs',import.meta.url),'utf8')).replace(/^import\s*\{[\s\S]*?\}\s*from\s*["'][^"']+["'];\s*/,'');
const get=(object,path)=>path.split('.').reduce((value,key)=>value?.[key],object);
const set=(object,path,value)=>{const keys=path.split('.');const last=keys.pop();let target=object;for(const key of keys)target=target[key]??={};target[last]=value;};
function merge(a,b){for(const [key,value]of Object.entries(b)){if(key.includes('.'))set(a,key,value);else if(value&&typeof value==='object'&&!Array.isArray(value)&&!(value instanceof Set))a[key]=merge(a[key]??{},value);else a[key]=value;}return a;}
export function runtime({autoGrant=true,version='6.0.6',riders={activity:[],effect:[],item:[]}}={}){
  const events=[],docs=new Map(),messages=[],created=[];let serial=0;
  class App {render(){return this;}async close(){}}
  const baseUuid='Compendium.test.base.Item.base',templateUuid='Compendium.test.magic.Item.template',spellUuid='Compendium.test.spells.Item.spell',scrollUuid='Compendium.test.magic.Item.scroll';
  const baseData={_id:'base',name:'Synthetic Ring',type:'equipment',system:{type:{value:'ring',baseItem:'ring'},activities:{},description:{value:'Synthetic base'}},effects:[],flags:{},folder:'original',ownership:{default:1},_stats:{compendiumSource:baseUuid}};
  const actor={documentName:'Actor',uuid:'Actor.actor',items:created,async createEmbeddedDocuments(type,rows,options){
    if(type!=='Item')throw Error('unexpected document type');events.push('create-item');
    return rows.map(row=>{const data=structuredClone(row);const item={...data,id:`created${++serial}`,uuid:`Actor.actor.Item.created${serial}`,actor,
      async update(updates){events.push('update-item');for(const [path,value]of Object.entries(updates))set(this,path,structuredClone(value));},
      async delete(){events.push('delete-item');const index=created.indexOf(this);if(index>=0)created.splice(index,1);},
      async createEmbeddedDocuments(_type,rows){events.push('legacy-enchant');return rows.map(row=>({...row,flags:{dnd5e:{enchantmentProfile:'profile'}}}));}};created.push(item);context.lastCreate={data,options};return item;});
  }};
  const effect={_id:'profile',name:'Synthetic Profile',system:{changes:[{key:'name',value:'{} Enchanted',type:'override'},{key:'system.properties',value:'mgc',type:'add'}]}};
  const activity={_id:'setup',id:'setup',type:'enchant',enchant:{self:false},visibility:{},effects:[{_id:'profile',riders}],
    canEnchant:()=>context.validationErrors??[],async applyEnchantment(profileId,item,options){
      events.push('apply-enchant');context.enchantArgs={profileId,item,options};
      if(context.enchantFailure)throw Error('native enchant failure');if(context.enchantCancelled)return null;
      const enchantment={flags:{dnd5e:{enchantmentProfile:context.appliedProfile??profileId}},system:{}};
      if(!context.noRiderAPI)enchantment.system.collectRiders=async options=>{events.push('collect-riders');context.riderOptions=options;return context.batch;};
      if(context.legacyRiderAPI)enchantment.createRiderEnchantments=async options=>{events.push('legacy-riders');context.riderOptions=options;};
      return enchantment;
    }};
  const template={uuid:templateUuid,name:'Synthetic Template',img:'synthetic.webp',type:'equipment',system:{type:{value:'ring',baseItem:'ring'},description:{value:'Synthetic template'},activities:new Map([['setup',activity]])},effects:[effect]};
  const spell={uuid:spellUuid,name:'Synthetic Spell',img:'spell.webp',pack:'test.spells',system:{level:2,description:{value:'Synthetic description'}},toObject:()=>({type:'spell',name:'Synthetic Spell',system:{level:2}})};
  const scrollData={name:'Synthetic Native Scroll',type:'consumable',img:'scroll.webp',system:{type:{value:'scroll'},activities:{cast:{type:'cast',spell:{uuid:spellUuid,level:2}}}}};
  const Item5e={
    async createScrollFromCompendiumSpell(uuid,options){events.push('modern-scroll');context.scrollArgs={uuid,options};if(context.scrollFailure)throw Error('native scroll failure');return context.scrollCancelled?undefined:{toObject:()=>structuredClone(scrollData)};},
    async createScrollFromSpell(...args){events.push('legacy-scroll');context.legacyArgs=args;return context.scrollCancelled?undefined:structuredClone(scrollData);}
  };
  const context={...recommendations,Application:App,console:{...console,warn:()=>{},debug:()=>{}},
    game:{user:{id:'gm',isGM:true},system:{id:'dnd5e',version},i18n:{localize:key=>key,format:key=>key},settings:{get:()=>false},modules:new Map(),socket:{emit:(_channel,data)=>messages.push(data)}},
    CONFIG:{DND5E:{}},dnd5e:{documents:{Item5e}},foundry:{utils:{getProperty:get,setProperty:set,deepClone:structuredClone,mergeObject:merge,randomID:()=>`random${++serial}`},documents:{modifyBatch:async batch=>{events.push('modify-batch');context.appliedBatch=batch;if(context.batchFailure)throw Error('native batch failure');}}},
    Hooks:{on:()=>{},once:()=>{}},fromUuid:async uuid=>docs.get(uuid),ui:{notifications:{warn:()=>{},error:()=>{}}},
    document:{addEventListener:()=>{},createElement:()=>({innerHTML:'',get textContent(){return this.innerHTML.replace(/<[^>]*>/g,'');}})},
    batch:[],window:{setTimeout,clearTimeout},setTimeout,clearTimeout
  };
  vm.createContext(context);
  vm.runInContext(source+'\n globalThis.api={materializeScroll,materializeMagicItem,materializeEnchantmentRiders,createItemForParticipant,finalizeTemplateResult,buildEnchantmentProfiles, getRawActivities, setCatalog(value){catalogCache=value;}};',context);
  const base={uuid:baseUuid,name:'Synthetic Ring',category:'ring',type:'equipment',documentType:'equipment',subtype:'ring',baseItem:'ring'};
  context.api.setCatalog({baseItems:[base],items:[],spells:[{uuid:spellUuid,name:spell.name,level:2,school:'evo',classes:['wizard']}]});
  docs.set(baseUuid,{uuid:baseUuid,toObject:()=>structuredClone(baseData)});docs.set(templateUuid,template);docs.set(spellUuid,spell);docs.set(scrollUuid,{toObject:()=>({name:'Generic Scroll',type:'consumable',system:{activities:{}},flags:{}})});docs.set(actor.uuid,actor);
  const session={id:'session',createdBy:'gm',autoGrant,participants:[{tokenUuid:'Token.actor',actorUuid:actor.uuid}],participantFilters:{'Token.actor':{itemBase:baseUuid}},results:{}};
  const result={uuid:templateUuid,category:'ring',setupActivityId:'setup',selectedProfileId:'profile',selectedProfileSemantics:[],pendingFinal:true,finalKind:'template'};
  const scrollResult={uuid:scrollUuid,category:'scroll',scrollLevel:2,pendingFinal:true,finalKind:'scroll'};
  return {context,api:context.api,session,result,scrollResult,docs,events,messages,created,actor,activity,effect,template,baseData,spell,scrollData};
}
