import type { ImageCharacterPrompt } from '@/autoTag/protocol';
import type { CharTagEntry, CharTagField } from '@/state/charTags';
import { comicCosplayPrefix, comicCosplaySource, inheritComicCostume, inheritComicCosplay, withComicCostume, withComicCosplay, type ComicCostumes } from './costume';
import type { OutfitLocks, TimedVisualChange } from '@/autoTag/visualArchive';
import { conflictingAppearance, conflictingClothing, conflictsWithOwnClothing, isBareColor, standaloneGarment } from './clothingExclusions';
import { applyComicCharacterExclusions, type ComicExclusionSubject } from './characterExclusions';
import { comicPanelKey } from './sections';
import { activeWardrobeWear, garmentRecords, isInnerwear, matchWardrobeWear, mergeWardrobeWear, NORMAL_WEAR, patchWardrobe, renderWardrobeWear, selectWardrobe, wardrobeDescription, wardrobeParts, withoutWearRemovals, type ComicOutfits, type ComicWear, type GarmentCategory, type WardrobeWear } from './wardrobe';
import { applyVisualTranslations } from '@/state/tagVocabulary';

const apparel = /\b(?:coat|jacket|blazer|cardigan|hoodie|sweater|shirt|blouse|vest|uniform|dress|skirt|pants|trousers|jeans|shorts|robe|kimono|yukata|suit|apron|scarf|gloves|hat|cap|boots|shoes|socks|stockings|tights|leggings|swimsuit|leotard|bodysuit|armor|armour|cape|costume|clothes|clothing|outfit|bra|bralette|brassiere|panties|underpants|underwear|briefs|boxers)\b/i;
const cosplay = /\b(?:cosplay(?:ing)?|dressed as)\b/i;
const parts=(value:string)=>value.split(/[,;\n]/).map(v=>v.trim()).filter(Boolean);
const key=(value:string)=>value.toLowerCase().replace(/\s+/g,' ').trim();
const garmentKey=(value:string)=>key(wardrobeDescription(value)).replace(/^(?:wearing|dressed in|clad in)\s+(?:(?:a|an|the)\s+)?/,'');
const head=(tag:string)=>tag.split(/\nText:/i)[0];
function withoutTemplateIdentity(tag:string):string {
  const at=tag.search(/\nText:/i),body=at<0?tag:tag.slice(0,at),tail=at<0?'':tag.slice(at);
  return parts(body).filter(value=>!/^character name\s*\((?:copyright|work) name\)$/i.test(value)).join(', ')+tail;
}
function append(tag:string,value:string):string {
  if(!value.trim())return tag;
  const at=tag.search(/\nText:/i),body=at<0?tag:tag.slice(0,at),tail=at<0?'':tag.slice(at);
  const seen=new Set(parts(body).map(key));
  return [body,...parts(value).filter(v=>!seen.has(key(v)))].filter(Boolean).join(', ')+tail;
}
function costumeTag(tag:string,prefix:string|null|undefined):string{
  if(prefix===undefined)return tag;
  const at=tag.search(/\nText:/i),body=at<0?tag:tag.slice(0,at),tail=at<0?'':tag.slice(at);
  if(prefix!==null&&comicCosplayPrefix(body)===prefix)return tag;
  return append(withComicCostume(body,null)+tail,prefix??'');
}
function without(tag:string,values:string[]):string {
  const at=tag.search(/\nText:/i),body=at<0?tag:tag.slice(0,at),tail=at<0?'':tag.slice(at);
  const excluded=new Set(values.flatMap(parts).filter(value=>apparel.test(value)||cosplay.test(value)).map(garmentKey));
  return parts(body).filter(v=>!excluded.has(garmentKey(v))).join(', ')+tail;
}
export function applyComicOutfitLock(character:ImageCharacterPrompt,locks:OutfitLocks):ImageCharacterPrompt {
  if(!Object.hasOwn(locks,character.name))return character;
  const pinned=locks[character.name];
  const {outfit,wardrobe,wardrobePatch,tag,...rest}=character;
  const removed=without(tag,[outfit??'',wardrobe??'',...Object.values(wardrobePatch??{}).filter(value=>typeof value==='string')]);
  const visual=head(removed);
  const own=parts(pinned).map(garmentKey);
  return {...rest,tag:parts(visual).filter(value=>{
    const garment=garmentKey(value);
    return !standaloneGarment(garment)||own.includes(garment);
  }).join(', ')+removed.slice(visual.length),cosplay:comicCosplaySource(pinned)??null};
}
export function userAppearanceField(entry:CharTagEntry,field:CharTagField):boolean {
  return entry.source!=='ai'||entry.history.some(h=>h.floor<0&&(h.field===field||h.field==='new'));
}
function confirmedAppearanceField(entry:CharTagEntry,field:CharTagField):boolean {
  return userAppearanceField(entry,field)||entry.history.some(h=>h.field===field);
}
/** Automatic fandom profiles identify the character without redesigning every
 * default trait. User/book fields and explicit current changes are preserved. */
export function comicFixedFields(entry:CharTagEntry,explicit:ReadonlySet<string>=new Set()):Partial<CharTagEntry['fields']> {
  return Object.fromEntries(Object.entries(entry.fields).filter(([field,value])=>value&&
    (!entry.fields.fandom||field==='fandom'||field==='sex'||confirmedAppearanceField(entry,field as CharTagField)||explicit.has(field))));
}
export function visibleClothing(tag:string):boolean {
  const body=head(tag);
  return !/\b(?:face|head|eyes?|mouth)\s+(?:close[- ]?up|only)|\bclose[- ]?up of (?:the )?(?:face|head|eyes?|mouth)|\b(?:headshot|portrait)\b/i.test(body)||
    /\b(?:upper body|medium shot|full body|wide shot|waist|torso)\b/i.test(body);
}
/** Filter only standalone garment tags for an unambiguous upper-body crop.
 * Keep the complete wardrobe for later panels. Free-form sentences, costume
 * names and mixed garment descriptions are left to the model, never rewritten. */
export function visibleComicOutfit(outfit:string,tag:string):string {
  if(!visibleClothing(tag))return '';
  if(!/\b(?:upper body|bust shot|waist[- ]up|chest close[- ]?up|(?:neck|chest|torso) and (?:chest|neck|torso) view)\b/i.test(head(tag))||
    /\b(?:full body|wide shot|lower body|cowboy shot)\b/i.test(head(tag)))return outfit;
  return parts(outfit).filter(part=>{
    // Only adjective + a single recognized lower garment, not a named costume
    // or a sentence which may also describe visible clothing or a held object.
    return !/^(?:(?:white|black|blue|red|green|yellow|pink|purple|brown|grey|gray|gold|golden|silver|navy|beige|sky[- ]blue|light|dark|matte|opaque|sheer|tight|seamless|pleated|long|short|knee[- ]high|over[- ]knee|thigh[- ]high|high[- ]heeled|heeled|leather|silk|cotton|high[- ]waisted|ultra[- ]thin|stretch|yoga)\s+)*(?:boots|shoes|socks|stockings|tights|leggings|pants|trousers|jeans|shorts|skirt|high heels|flats)$/i.test(part);
  }).join(', ');
}
function safeNegative(value:string,positive:string):string {
  const own=key(head(positive));
  return [...new Set(parts(value).filter(v=>{
    const needle=key(v);if(!needle||needle==='girl'||needle==='boy'||needle==='other'||isBareColor(v)||conflictsWithOwnClothing(v,positive))return false;
    return !(' '+own.replace(/[^\p{L}\p{N}_]+/gu,' ')+' ').includes(' '+needle.replace(/[^\p{L}\p{N}_]+/gu,' ')+' ');
  }))].join(', ');
}
export interface ComicCharacterContext {
  entries?: readonly CharTagEntry[];
  /** Mutable only within one source-ordered analysis result. Empty means no default garment. */
  outfits?: ComicOutfits;
  costumes?: ComicCostumes;
  protectKnownOutfit?: boolean;
  allowObservedSeed?: boolean;
  outfitLocks?: OutfitLocks;
  automaticV2Exclusions?: boolean;
  wear?: ComicWear;
  wearUpdates?: ComicWear;
  repairWardrobeView?: boolean;
  fastLook?: boolean;
  retiredWardrobes?: Record<string,string[]>;
}

type Exposure = 'upper' | 'torso' | 'full';
function panelExposure(tag: string): Exposure | undefined {
  const tags = new Set(parts(head(tag)).map(key));
  if (tags.has('completely nude')) return 'full';
  if (tags.has('nude')) return 'torso';
  if (['topless', 'topless female', 'topless male', 'topless other'].some(tag => tags.has(tag))) return 'upper';
}

function fitsExposure(category: GarmentCategory, exposure?: Exposure, selected = false): boolean {
  if (!exposure) return true;
  if (exposure === 'full' || ['上装', '外搭', '上身内衣'].includes(category)) return false;
  // A selected one-piece can still cover the lower body after its bodice is lowered.
  if (category === '连身') return exposure === 'upper' && selected;
  return exposure !== 'torso' || !['下装', '下身内裤'].includes(category);
}

function panelWardrobe(outfit: string, explicit: string | undefined, camera: string, wear?: WardrobeWear, exposure?: Exposure): string {
  const selected = new Set(wardrobeParts(explicit ?? '').map(key));
  const records = garmentRecords(outfit).filter(item => fitsExposure(item.category, exposure, selected.has(key(item.phrase))));
  const live = records.filter(item => !wear?.[key(item.phrase)]?.off);
  const outer = live.filter(item => !isInnerwear(item.category));
  const upper = /\b(?:upper body|bust shot|waist[- ]up|torso view|medium shot|medium close[- ]?up)\b/i.test(camera) &&
    !/\b(?:full body|wide shot|cowboy shot|lower body)\b/i.test(camera);
  const lower = /\blower body\b/i.test(camera);
  const upperClothes = outer.filter(item => ['上装','外搭','连身'].includes(item.category));
  const lowerClothes = outer.filter(item => ['下装','连身'].includes(item.category));
  const nearWaist = /\b(?:waist|hips?|from above|looking down)\b/i.test(camera);
  const defaultClothes = outer.filter(item => !upper || !['下装','袜品','鞋履'].includes(item.category) ||
    nearWaist && item.category === '下装').filter(item => !lower || !['上装','头饰','颈饰'].includes(item.category));
  const chosen = live.filter(item => selected.has(key(item.phrase)) && !/^no (?:bra|panties)$/i.test(item.phrase));
  const main = upper ? upperClothes : lower ? lowerClothes : [];
  if (!chosen.length) chosen.push(...defaultClothes);
  else if (main.length && !chosen.some(item => main.includes(item) || isInnerwear(item.category) &&
      (upper ? item.category === '上身内衣' : item.category === '下身内裤'))) chosen.push(...main);
  // If nothing in the known active outfit covers this in-frame region, keep
  // the previously recorded inner layer when the model left the view blank.
  if (!chosen.length && (upper || lower)) {
    const category = upper ? '上身内衣' : '下身内裤';
    const priorOuter = upper ? ['上装','连身','外搭'] : ['下装','连身'];
    if (records.some(item => priorOuter.includes(item.category) && wear?.[key(item.phrase)]?.off)) {
      chosen.push(...live.filter(item => item.category === category && !/^no (?:bra|panties)$/i.test(item.phrase)));
    }
  }
  // Explicit absence is scoped to its own part and is never inferred from a blank archive.
  for (const [category, absence, inFrame] of [
    ['上身内衣','no bra',!lower], ['下身内裤','no panties',!upper || nearWaist || chosen.some(item => item.category === '下装')],
  ] as const) {
    if (!inFrame) continue;
    const inner = records.filter(item => item.category === category);
    const hasWornItem = inner.some(item => key(item.phrase) !== absence && live.includes(item));
    if (!hasWornItem && inner.length) {
      const marker = inner.find(item => key(item.phrase) === absence);
      if (marker && !chosen.includes(marker)) chosen.push(marker);
    }
  }
  return records.filter(item => chosen.includes(item)).map(item => item.phrase).join(', ');
}
const frameOf=(character:ImageCharacterPrompt)=>character.framing?`${character.framing}, ${head(character.tag)}`:head(character.tag);
const detailClothes=(character:ImageCharacterPrompt)=>/\b(?:close[- ]?up|headshot|portrait|(?:face|head|hands?|neck|chest|torso) (?:only|view))\b/i.test(character.framing??head(character.tag))||
  character.outfit===''&&/\b(?:upper body|bust shot|waist[- ]up)\b/i.test(character.framing??head(character.tag));
function costumeTimeline(characters:readonly ImageCharacterPrompt[],known:ComicOutfits,costumes:ComicCostumes,protectKnown=false){
  const current:ComicCostumes={...Object.fromEntries(Object.entries(known).flatMap(([name,value])=>{const prefix=comicCosplayPrefix(value??'');return prefix?[[name,prefix]]:[];})),...costumes};
  const updates:ComicCostumes={};
  const values=characters.map(character=>{
    const {name}=character;
    const legacyOutfit=protectKnown&&Object.hasOwn(known,name)?undefined:character.outfit;
    const explicit=character.cosplay===null||character.wardrobe===''||legacyOutfit===''&&!detailClothes(character)&&character.clothingVisible!==false?null:
      character.cosplay?withComicCosplay('',inheritComicCosplay(character.cosplay,current[name])):
        inheritComicCostume(comicCosplayPrefix(character.wardrobe??'')??comicCosplayPrefix(legacyOutfit??'')??comicCosplayPrefix(head(character.tag)),current[name]);
    if(explicit!==undefined){current[name]=explicit;updates[name]=explicit;}
    return current[name];
  });
  return {updates,values};
}
export function comicCostumeUpdates(characters:readonly ImageCharacterPrompt[],known:ComicOutfits={},costumes:ComicCostumes={},protectKnown=false):ComicCostumes {
  return costumeTimeline(characters,known,costumes,protectKnown).updates;
}
export function needsComicClothingHistory(characters:readonly ImageCharacterPrompt[]):boolean {
  return characters.some(c=>c.clothingVisible!==false&&visibleClothing(frameOf(c))&&
    (c.outfit===undefined&&c.wardrobe===undefined||c.cosplay!=null&&(!c.cosplay.work||!c.cosplay.costume)||c.cosplay===undefined&&!comicCosplayPrefix(c.wardrobe??c.outfit??head(c.tag))));
}
/** A detail cut-in cannot replace a complete wardrobe. Trust ordered Base/V1
 * body views for later changes; without a reliable panel frame use the first
 * legacy body entry. A first detail may seed missing state. Explicit wardrobe wins. */
function wardrobeTimeline(characters:readonly ImageCharacterPrompt[],known:ComicOutfits={},costumes:ComicCostumes={},protectKnown=false,allowObservedSeed=true) {
  const updates:Record<string,string>={},explicit=new Set<string>(),bodySeen=new Set<string>();
  const provenance=costumeTimeline(characters,known,costumes,protectKnown).values,snapshots:ComicOutfits[]=[];
  const effective:(string|undefined)[]=[];
  for(const [index,character] of characters.entries()){
    const snapshot={...known,...updates};
    snapshots.push(snapshot);
    const {name,outfit,wardrobePatch}=character;
    const patched=wardrobePatch&&typeof snapshot[name]==='string'?patchWardrobe(snapshot[name]!,wardrobePatch):undefined;
    const wardrobe=character.wardrobe??patched;
    effective.push(wardrobe);
    if(wardrobe!==undefined){updates[name]=wardrobe?withComicCostume(wardrobe,provenance[index]):'';explicit.add(name);continue;}
    if(wardrobePatch||protectKnown&&(!allowObservedSeed||Object.hasOwn(snapshot,name)||!outfit))continue;
    if(outfit===undefined||explicit.has(name)||character.clothingVisible===false)continue;
    // Native outfit means complete current clothing. A main upper-body view can
    // therefore update it; a face/hand cut-in cannot. Base/V1 framing is trusted
    // for state ownership even if the actor accidentally says "full body".
    const detail=detailClothes(character);
    if(detail&&(Object.hasOwn(known,name)||Object.hasOwn(updates,name)))continue;
    if(!detail){if(bodySeen.has(name)&&!character.framing)continue;bodySeen.add(name);}
    updates[name]=outfit?withComicCostume(outfit,provenance[index]):'';
  }
  return {updates,snapshots,effective};
}
export function comicWardrobeUpdates(characters:readonly ImageCharacterPrompt[],known:ComicOutfits={},costumes:ComicCostumes={},archive=false,protectKnown=false,allowObservedSeed=true):Record<string,string> {
  const covered = archive ? characters.filter(c => c.wardrobe !== undefined || c.wardrobePatch || c.clothingVisible!==false && !detailClothes(c) && visibleClothing(frameOf(c))) : characters;
  return wardrobeTimeline(covered,known,costumes,protectKnown,allowObservedSeed).updates;
}
/** No model calls, no semantic clothing guesses, and no error/retry for optional
 * fields. Metadata is consumed into final tags, so manual tag edits stay final. */
export function finalizeComicCharacters(characters:readonly ImageCharacterPrompt[],context:ComicCharacterContext={}):ImageCharacterPrompt[] {
  const outfits=context.outfits??{},costumes=context.costumes??{},entries=new Map(context.entries?.map(e=>[e.name,e]));
  const protect=!!context.protectKnownOutfit;
  const locks=context.outfitLocks??{};
  const wear={...context.wear};
  const knownWardrobes:(string|undefined)[]=[];
  const exclusionSubjects: ComicExclusionSubject[] = [];
  const timeline=wardrobeTimeline(characters,outfits,costumes,protect,context.allowObservedSeed),provenance=costumeTimeline(characters,outfits,costumes,protect);
  Object.assign(outfits,timeline.updates);Object.assign(costumes,provenance.updates);
  const result=characters.map((character,index)=>{
    const entry=entries.get(character.name),old=timeline.snapshots[index][character.name],costume=provenance.values[index];
    const {outfit,wardrobe,wardrobePatch,outfitView,clothing:_,frameOutfit,wear:change,cosplay:_cosplay,panel,negative,clothingVisible:legacyVisible,clothingHidden,framing,visualTranslations,...plain}=character;
    const translate = (value: string) => context.fastLook ? applyVisualTranslations(value,visualTranslations) : value;
    const personView = head(character.tag);
    const crop = /\b(?:headshot|(?:face|hands?|fingers?|feet|head|eyes?|mouth) (?:only|close[- ]?up)|(?:only |close[- ]?up (?:of|on) )(?:the |her |his |their |a )?(?:face|hands?|fingers?|feet|head|eyes?|mouth|slender fingers))\b/i;
    const localCrop = context.repairWardrobeView && (crop.test(personView) || crop.test(framing ?? ''));
    const camera = localCrop ? personView : framing ?? personView;
    const frame = frameOf(character);
    const bodyView = !!context.repairWardrobeView && (/\b(?:full body|wide shot|medium shot|medium close[- ]?up|upper body|bust shot|waist[- ]up|torso view)\b/i.test(camera) ||
      context.fastLook && /\b(?:lower body|cowboy shot)\b/i.test(camera));
    const upperCrop = bodyView && !/\b(?:full body|wide shot|lower body|cowboy shot)\b/i.test(camera);
    const clothingVisible = clothingHidden === 'occluded' ? false : bodyView ? true : legacyVisible;
    const showClothes=clothingVisible!==false&&!localCrop&&visibleClothing(frame);
    const exposure = context.fastLook ? panelExposure(personView) : undefined;
    const outfitForFrame = (value:string) => context.fastLook ? panelWardrobe(value,undefined,frame,undefined,exposure) : upperCrop ?
      parts(visibleComicOutfit(value,'upper body')).filter(item => {
        const main = item.split(/\s+(?:with|featuring)\s+/i,1)[0];
        return !/\b(?:pants|trousers|leggings|jeans|shorts|skirt|tights|stockings|socks|boots|shoes|heels|flats)$/i.test(main);
      }).join(', ') : visibleComicOutfit(value,frame);
    let tag=without(withoutTemplateIdentity(character.tag),context.retiredWardrobes?.[character.name] ?? []);
    const fixed = entry && comicFixedFields(entry);
    if (context.fastLook && fixed?.eyeShape &&
      (/\b(?:face|portrait|eyes?|gazing|looking|eye contact)\b/i.test(frame) ||
       (/\b(?:full body|upper body|medium shot|cowboy shot)\b/i.test(frame) && !/\b(?:close[- ]?up|detail shot|only)\b/i.test(frame))) &&
      !/\b(?:lower body|from behind|rear view|back view|head out of frame|face hidden|eyes closed|closed eyes|eyes shut|blindfolded|(?:hands?|fingers?|feet|mouth) (?:only|close[- ]?up)|close[- ]?up (?:of|on) (?:the |her |his |their )?(?:hands?|fingers?|feet|mouth))\b/i.test(frame)) {
      const shape=translate(fixed.eyeShape);
      const present=parts(head(tag)).map(t=>' '+key(t).replace(/-?[\d.]+::|::/g,'')+' ');
      const missing=parts(shape).filter(t=>!present.some(v=>v.includes(' '+key(t)+' ')));
      if(missing.length)tag=append(tag,missing.join(', '));
    }
    const fallback=entry&&(!entry.fields.fandom||confirmedAppearanceField(entry,'outfit'))?entry.fields.outfit:undefined;
    const effective=timeline.effective[index]??old??fallback;
    const detail=!!localCrop||detailClothes(character);
    const picked=outfitView!==undefined&&effective!==undefined?selectWardrobe(effective,outfitView,detail):undefined;
    const scoped = picked !== undefined && exposure
      ? garmentRecords(picked).filter(item => fitsExposure(item.category, exposure, true)).map(item => item.phrase).join(', ')
      : picked;
    const selected=bodyView && scoped === '' ? undefined : scoped;
    const outfitLocked=Object.hasOwn(locks,character.name);
    let currentWear: WardrobeWear | undefined;
    if(context.wear && effective!==undefined){
      const prior=Object.hasOwn(wear,character.name)?wear[character.name]:undefined;
      const matched=matchWardrobeWear(effective,prior);
      const delta=matchWardrobeWear(effective,change && wardrobePatch && timeline.effective[index]===undefined ? withoutWearRemovals(change) : change,true);
      for(const item of Object.keys(activeWardrobeWear(prior))){
        if(!Object.hasOwn(matched,item))delta[item]=NORMAL_WEAR;
      }
      currentWear=mergeWardrobeWear(matched,delta);
      Object.defineProperty(wear,character.name,{value:currentWear,writable:true,enumerable:true,configurable:true});
      if(context.wearUpdates && Object.keys(delta).length){
        const updates=context.wearUpdates;
        updates[character.name]=mergeWardrobeWear(updates[character.name],delta);
      }
    }
    const repaired = frameOutfit === undefined && context.fastLook && context.repairWardrobeView && effective !== undefined && showClothes && (!detail || bodyView)
      ? panelWardrobe(effective, selected, frame, currentWear, exposure) : undefined;
    const visible=clothingVisible===false?'':repaired??selected??(showClothes&&(!detail||bodyView)&&effective!==undefined?outfitForFrame(effective):'');
    const worn=currentWear&&effective!==undefined&&Object.keys(activeWardrobeWear(currentWear)).length
      ?renderWardrobeWear(withComicCostume(effective,null),currentWear,withComicCostume(visible,null),!detail||bodyView):undefined;
    if(clothingVisible!==false&&(showClothes||selected)&&outfit!==''){
      knownWardrobes[index]=worn??(bodyView?visible:timeline.effective[index]??(protect||outfitLocked?old??undefined:undefined));
    }
    const reuse=repaired!==undefined||worn!==undefined||outfitLocked||wardrobe!==undefined||outfitView!==undefined||!!wardrobePatch||
      protect&&Object.hasOwn(timeline.snapshots[index],character.name);
    if(frameOutfit !== undefined) {
      knownWardrobes[index]=frameOutfit||parts(head(tag)).filter(standaloneGarment).join(', ');
      if (frameOutfit) tag=append(tag,frameOutfit);
    }else if(reuse){
      tag=without(tag,[fallback??'',old??'',outfit??'',effective??'']);
      if(clothingVisible!==false&&outfit!==''&&effective!==undefined){
        if(worn!==undefined)tag=append(tag,wardrobeDescription(worn));
        else if(repaired!==undefined)tag=append(tag,wardrobeDescription(repaired));
        else if(selected!==undefined)tag=append(tag,wardrobeDescription(selected));
        else if(showClothes&&(!detail||bodyView))tag=append(tag,wardrobeDescription(outfitForFrame(withComicCostume(effective,costume))));
      }
    }else if(outfit!==undefined){
      tag=without(tag,[entry?.fields.outfit??'',old??'',outfit]);
      if(showClothes&&outfit)tag=append(tag,outfitForFrame(withComicCostume(outfit,costume)));
    }else if(showClothes&&!apparel.test(head(tag))&&!cosplay.test(head(tag))){
      if(effective!==undefined||costume)tag=append(tag,outfitForFrame(withComicCostume(effective??'',costume)));
    }
    const costumeVisible=frameOutfit !== undefined ? !!knownWardrobes[index] : outfit!==''&&(worn!==undefined?clothingVisible!==false&&!!worn:
      selected===undefined?showClothes:clothingVisible!==false&&!!selected);
    if (knownWardrobes[index]) knownWardrobes[index] = translate(knownWardrobes[index]!);
    if (context.automaticV2Exclusions) exclusionSubjects.push({ panel, visibleClothing: costumeVisible, wardrobe: knownWardrobes[index] });
    tag=costumeTag(translate(tag),costumeVisible?costume:null);
    if(panel?.trim()&&!head(tag).includes(panel.trim()))tag=panel.trim()+' '+tag;
    return {...plain,tag,...(negative?.trim()?{negative:translate(negative.trim())}: {})};
  });
  if (context.automaticV2Exclusions) return applyComicCharacterExclusions(result, exclusionSubjects);
  return result.map((character,index)=>{
    const panel=comicPanelKey(characters[index].panel??'');
    const ownWardrobe=knownWardrobes[index];
    const inferred=result.flatMap((other,i)=>{
      if(i===index||other.name===character.name||!panel||panel!==comicPanelKey(characters[i].panel??''))return [];
      const otherWardrobe=knownWardrobes[i];
      return [...conflictingClothing(character.tag,other.tag,ownWardrobe&&otherWardrobe?{own:ownWardrobe,other:otherWardrobe}:undefined),
        ...conflictingAppearance(character.tag,other.tag)];
    }).slice(0,4);
    const negative=safeNegative([character.negative??'',...inferred].join(', '),
      [head(character.tag),ownWardrobe].filter(Boolean).join(', '));
    const {negative:_,...rest}=character;return {...rest,...(negative?{negative}: {})};
  });
}

/** Requests completing out of order never restore an older wardrobe or send
 * later facts to an earlier picture. Original source positions own the records. */
export class ComicWardrobeLedger {
  readonly timed = new Map<string,{ point: TimedVisualChange; name: string; retired: string[]; item?: string }>();
  private records=new Map<number,ComicOutfits>();
  private costumes=new Map<number,ComicCostumes>();
  private wear=new Map<number,ComicWear>();
  before(line:number):ComicOutfits{return Object.assign({},...([...this.records].filter(([at])=>at<line).sort(([a],[b])=>a-b).map(([,value])=>value)));}
  hasTimedAt(line:number):boolean { return [...this.timed.values()].some(({point}) => point.sourceLine === line); }
  retiredThrough(line:number,outfits:ComicOutfits):Record<string,string[]> {
    const result: Record<string,string[]> = Object.create(null);
    for (const {point,name,retired} of this.timed.values()) {
      if (point.sourceLine > line || !retired.length) continue;
      const active = parts(outfits[name] ?? '').map(garmentKey);
      (result[name] ??= []).push(...retired.filter(item => !active.includes(garmentKey(item))));
    }
    return result;
  }
  costumesBefore(line:number):ComicCostumes{return Object.assign({},...([...this.costumes].filter(([at])=>at<line).sort(([a],[b])=>a-b).map(([,value])=>value)));}
  wearBefore(line:number,base:ComicWear):ComicWear {
    const result=Object.assign(Object.create(null) as ComicWear,base);
    const lines=[...new Set([...this.records.keys(),...this.wear.keys()])].filter(at=>at<line).sort((a,b)=>a-b);
    for(const at of lines){
      for(const [name,outfit] of Object.entries(this.records.get(at)??{})){
        const prior=result[name], matched=matchWardrobeWear(outfit??'',prior);
        result[name]=matched;
      }
      for(const [name,changes] of Object.entries(this.wear.get(at)??{}))result[name]=mergeWardrobeWear(result[name],changes);
    }
    return result;
  }
  accept(line:number,outfits:ComicOutfits,costumes:ComicCostumes={},wear?:ComicWear):void{
    if(!Number.isFinite(line))return;
    this.records.set(line,{...this.records.get(line),...outfits});
    this.costumes.set(line,{...this.costumes.get(line),...costumes});
    if(wear){
      const updates=Object.assign(Object.create(null) as ComicWear,this.wear.get(line));
      for(const [name,changes] of Object.entries(wear))updates[name]=mergeWardrobeWear(updates[name],changes);
      this.wear.set(line,updates);
    }
  }
}
