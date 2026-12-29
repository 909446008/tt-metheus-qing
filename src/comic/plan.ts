import type { ImageInsertion, ImagePlan, ImageCharacterPrompt } from '@/autoTag/protocol';
import { archivedOutfits as outfitsFromChanges, archivedWear, isAppearanceFieldLocked, mergeVisualChanges, withoutLockedVisualChanges, type AppearanceLocks, type OutfitLocks, type VisualState } from '@/autoTag/visualArchive';
import { applyComicAppearanceLocks } from './appearanceLocks';
import { CHAR_TAG_FIELDS, type CharTagEntry, type CharTagField } from '@/state/charTags';
import { applyComicOutfitLock, comicFixedFields, comicWardrobeUpdates, comicCostumeUpdates, finalizeComicCharacters, ComicWardrobeLedger } from './characters';
import { comicCosplayPrefix, type ComicCostumes } from './costume';
import { garmentCategory, garmentRecords, matchWardrobeWear, mergeWardrobeWear, renderWardrobeWear, resolveWardrobeEdits, wardrobeDescription, wardrobeParts, withoutWearRemovals, type ComicOutfits, type ComicWear, type TimedWardrobeEdit, type WardrobeAliases } from './wardrobe';
import { comicPanelKey, parseComicSections, comicSectionCharacters, writeComicSections } from './sections';
import { applyVisualTranslations } from '@/state/tagVocabulary';
import { limitCrowdedPage, rememberFrame } from './compact';

// Only simplify generated wording. Preserve quoted text, weights, cosplay and manual locks.
export function compactVisualWording(tag:string):string {
  const offset=tag.search(/\n\s*Text:/i);
  const visual=offset<0?tag:tag.slice(0,offset);
  return visual.replace(/-?[\d.]+::[^:]*::|"[^"]*"|\b(?:(?:sparkling|glowing|glittering) +)?(?:jewel|gem|sapphire|ruby|emerald)[ -]like +(?=(?:[\d.]+::)?(?:(?:dark|deep|pale|light|bright) +)?(?:black|brown|red|amber|green|blue|violet|purple|grey|gray|gold|golden|pink|teal|aqua|turquoise|silver|white) +eyes\b)|\b(?:lightly|weakly|effortlessly|dreamily|gently)(?: +and +(?:lightly|weakly|effortlessly|dreamily|gently))? +(?=(?:on|onto|against|over|around)\b)/gi,
    part=>part.includes('::')||part.startsWith('"')?part:'')+(offset<0?'':tag.slice(offset));
}

/** Use an exact, already shared panel location to recover its Base camera.
 * No layout invention or semantic rewriting: ambiguous/missing anchors fall back. */
function nativeFraming(image:ImagePlan['images'][number]):ImagePlan['images'][number]['characters'] {
  const locations=[...new Set(image.characters.map(c=>c.panel?.trim()).filter((p):p is string=>!!p))];
  return image.characters.map(character=>{
    const panel=character.panel?.trim();if(!panel)return character;
    const at=image.tag.indexOf(panel);if(at<0||image.tag.indexOf(panel,at+panel.length)>=0)return character;
    const end=Math.min(image.tag.length,...locations.filter(p=>p!==panel).map(p=>image.tag.indexOf(p,at+panel.length)).filter(i=>i>=0));
    const scene=image.tag.slice(at+panel.length,end).trim();
    const camera=scene.match(/\b(?:medium close[- ]?up|close[- ]?up|upper body|lower body|cowboy shot|bust shot|waist[- ]?up|medium shot|full body(?: view)?|wide shot|headshot|portrait)\b/i)?.[0];
    if (!camera) return character;
    if (image.wardrobeSource === undefined) return {...character,framing:camera};
    const normalize = (value:string) => value.trim().toLowerCase().replace(/[-\s]+/g,' ').replace(/ view$/,'');
    const [visual, dialogue] = character.tag.split(/(?=\n\s*Text:)/i,2);
    const tag = visual.split(',').filter(value => normalize(value)!==normalize(camera)).join(',');
    return {...character,tag:tag+(dialogue??''),framing:image.fastLook ? scene : camera};
  });
}

function applyInteractions(characters: ImageCharacterPrompt[], interactions: ImageInsertion['interactions']) {
  const poses = new Map<ImageCharacterPrompt, Map<string,string>>();
  for (const interaction of interactions ?? []) {
    const panel = comicPanelKey(interaction.panel);
    const inPanel = (name: string) => characters.filter(c => {
      if (c.name !== name) return false;
      // A POV image has one shared scene; never invent or emit a panel label.
      if (!interaction.panel) return !c.panel?.trim();
      if (c.panel?.trim()) return comicPanelKey(c.panel) === panel;
      // Saved captions may carry the location at either end. Match only the
      // full existing location once; never guess a different panel or actor.
      const text = comicPanelKey(c.tag), at = text.indexOf(panel);
      return at >= 0 && text.indexOf(panel, at + panel.length) < 0 &&
        !/[\p{L}\p{N}]/u.test(text[at - 1] ?? '') &&
        !/[\p{L}\p{N}]/u.test(text[at + panel.length] ?? '');
    });
    const source = inPanel(interaction.source), target = inPanel(interaction.target);
    if (source.length !== 1 || target.length !== 1) continue;
    for (const [character, pose, role] of [
      [source[0], interaction.sourcePose, 'source'],
      [target[0], interaction.targetPose, 'target'],
    ] as const) {
      const ordered = poses.get(character) ?? new Map<string,string>();
      poses.set(character, ordered);
      const paired = interaction.action ? (interaction.mutual ? 'mutual' : role)+'#'+interaction.action : '';
      for (const part of [paired, ...pose.split(',')]) {
        const value = part.trim();
        if (value) ordered.set(value.toLowerCase(), value);
      }
    }
  }
  for (const [character, ordered] of poses) {
    const [visual, dialogue] = character.tag.split(/(?=\n\s*Text:)/i, 2);
    const panel = interactions?.find(i=>visual.toLowerCase().startsWith(i.panel.toLowerCase()+' '))?.panel;
    const prefix = panel ? visual.slice(0,panel.length+1) : '';
    const tags = visual.slice(prefix.length).split(',').map(t=>t.trim()).filter(Boolean);
    // Leave identity and the stock male face group intact, ahead of the interaction.
    let start = 0;
    while (start < tags.length && /^(?:\d*(?:girl|boy|man|woman|other)|(?:-?[\d.]+::)?(?:shaded face|dot nose|eyes)(?:::)?|no eyes|closed mouth|mob face|expressionless|[^#]+\([^()]+\))$/i.test(tags[start])) start++;
    const rest = tags.slice(start).filter(tag=>{
      const key = tag.toLowerCase();
      const action = key.match(/^(?:source|target|mutual)#(.+)$/)?.[1];
      return !ordered.has(key) && !(action && ['source','target','mutual'].some(role=>ordered.has(role+'#'+action)));
    });
    character.tag = prefix + [...tags.slice(0,start), ...ordered.values(), ...rest].join(', ') + (dialogue ?? '');
  }
}

function personAliases(aliases: WardrobeAliases, name: string): Map<string, string> {
  let refs = aliases.get(name);
  if (!refs) { refs = new Map(); aliases.set(name,refs); }
  return refs;
}

function resolvePanelWardrobe(
  characters: ImageCharacterPrompt[], source: string, initial: ComicOutfits,
  entries: readonly CharTagEntry[], previousWear: ComicWear, locks: OutfitLocks, aliases: WardrobeAliases, positions?: Record<string,string>, fastLook = false, allowSeed=true, reported?:VisualState, initialNames?:ReadonlySet<string>,
) {
  const outfits = { ...initial }, wear = { ...previousWear };
  let incomplete = false;
  const drafts = characters.map<ImageCharacterPrompt>(character => {
    const { name, wardrobeEdits, outfitRefs, clothing, wardrobePatch: _legacyPatch, ...draft } = character;
    delete draft.invalidWardrobe;
    const entry = entries.find(item => item.name === name);
    const current = outfits[name] ?? undefined;
    const legacy = entry && comicFixedFields(entry).outfit;
    const known = current ?? legacy;
    const locked = Object.hasOwn(locks,name);
    const resolved = resolveWardrobeEdits(known,wardrobeEdits,source,personAliases(aliases,name),locked,positions,wear[name],known===undefined || !!initialNames?.has(name));
    const missingNew = outfitRefs?.some(ref => ref.startsWith('new') && resolved.visible([ref]) === undefined);
    incomplete ||= !locked && (resolved.incomplete || missingNew === true);
    const delta = resolved.wear(missingNew && draft.wear ? withoutWearRemovals(draft.wear) : draft.wear,wear[name]);
    const visible = !missingNew && outfitRefs ? resolved.visible(outfitRefs) : undefined;
    if (known !== undefined) {
      delete draft.wardrobe;
      delete draft.outfit;
    }
    if (resolved.changed || fastLook && current === undefined && legacy) draft.wardrobe = resolved.outfit;
    // A first full outfit can be supplied only as frame text. Never overwrite an
    // existing outfit, rejected edits, explicit absence or a later full record.
    if (fastLook && allowSeed && !reported?.wardrobeEdits?.[name] && reported?.changes[name]?.outfit===undefined && !locked && !Object.hasOwn(initial,name) && !known && draft.wardrobe === undefined &&
        draft.outfit===undefined && !wardrobeEdits && !draft.wear && !draft.clothingHidden && draft.clothingVisible!==false && clothing?.length &&
        !/\b(?:close[- ]?up|detail shot|headshot|face only)\b/i.test(character.tag) &&
        !characters.some(other=>other.name===name && (other.wardrobe!==undefined || other.wardrobeEdits || other.invalidWardrobe))) {
      const pieces=clothing.flatMap(item=>'text' in item && !item.replaces?.length ? wardrobeParts(item.text) : []);
      const garments=[...new Set(pieces.filter(piece=>!/^no |^without /i.test(piece) && garmentCategory(piece)!=='其他配饰'))];
      if(garments.some(piece=>['上装','下装','外搭','连身'].includes(garmentCategory(piece))))draft.wardrobe=garments.join('; ');
    }
    if (draft.wardrobe !== undefined) outfits[name] = draft.wardrobe;
    if (visible !== undefined) draft.outfitView = visible;
    if (clothing !== undefined) {
      const wardrobeKey = (value: string) => value.trim().toLowerCase().replace(/\s+/g,' ');
      const caption = (value: string) => applyVisualTranslations(value, draft.visualTranslations);
      const pinned = new Map(garmentRecords(known ?? '',wear[name]).filter(item => locked || item.locked).map(item => [item.id,item.phrase]));
      const rendered = new Map<string,string>();
      for (const item of draft.clothingHidden === 'occluded' ? [] : clothing) {
        const blocked = 'replaces' in item ? item.replaces?.filter(id => pinned.has(id)) ?? [] : [];
        if (blocked.length) {
          for (const id of blocked) {
            const phrase = pinned.get(id)!;
            const key = wardrobeKey(phrase);
            if (!(delta[key]?.off ?? wear[name]?.[key]?.off)) rendered.set(id, caption(wardrobeDescription(phrase)));
          }
          continue;
        }
        if ('text' in item) {
          if (!locked) rendered.set(wardrobeKey(item.text), caption(item.text));
          continue;
        }
        const phrase = resolved.visible([item.id]);
        if (phrase) {
          const key = wardrobeKey(phrase);
          if (delta[key]?.off ?? wear[name]?.[key]?.off) continue;
          rendered.set(item.id, [caption(wardrobeDescription(phrase)), item.state && caption(item.state)].filter(Boolean).join(' '));
        }
      }
      draft.frameOutfit = [...rendered.values()].join(', ');
    }
    if (known !== undefined || resolved.changed) {
      wear[name] = mergeWardrobeWear(matchWardrobeWear(resolved.outfit ?? '',wear[name]),delta);
      draft.wear = delta;
    }
    return {name,...draft};
  });
  return {drafts,incomplete};
}

function applyTimedWardrobe(event: TimedWardrobeEdit, history: ComicWardrobeLedger, base: ComicOutfits,
  entries: readonly CharTagEntry[], locks: OutfitLocks, aliases: WardrobeAliases, wear: ComicWear,
  initialNames:Set<string>) {
  const { name,id,edit:{sourcePosition:_, ...edit},sourceLine } = event;
  if (Object.hasOwn(locks,name)) return;
  const refs = personAliases(aliases,name);
  const key = JSON.stringify([sourceLine,name,edit]);
  const recorded = history.timed.get(key);
  if (recorded) {
    if (recorded.item) refs.set(id,recorded.item);
    return recorded.point;
  }
  const available = {...base,...history.before(sourceLine+1)};
  const entry = entries.find(item => item.name === name);
  const prior = available[name] ?? (entry && comicFixedFields(entry).outfit);
  const previousWear = history.wearBefore(sourceLine+1,wear)[name];
  // A single introduction can be spread across several earlier paragraphs.
  // Decide once per person and source page, before applying the first item.
  if(prior===undefined)initialNames.add(name);
  const result = resolveWardrobeEdits(prior,{[id]:edit},edit.quote,refs,false,undefined,previousWear,initialNames.has(name));
  if (!result.changed || result.outfit === undefined) return;
  const wearDelta = result.wear(undefined,previousWear);
  const delta = Object.keys(wearDelta).length ? {[name]:wearDelta} : undefined;
  const next = result.outfit;
  history.accept(sourceLine,{[name]:next},{[name]:comicCosplayPrefix(next)??null},delta);
  const changes = {[name]:{outfit:next,...(delta ? {wear:wearDelta} : {})}};
  const point = {sourceLine,quote:edit.quote,changes,order:history.timed.size};
  const previousItems = edit.kind === 'replace' || edit.kind === 'remove'
    ? wardrobeParts(prior ?? '').filter(item => !wardrobeParts(next).includes(item)) : [];
  const retired = [...previousItems,...wardrobeParts(renderWardrobeWear(prior ?? '',previousWear,previousItems.join(', ')))];
  history.timed.set(key,{point,name,retired,item:refs.get(id)});
  return point;
}

export function checkedVisualState(
  state: VisualState, outfits: ComicOutfits, entries: readonly CharTagEntry[], locks: OutfitLocks,
  appearanceLocks: AppearanceLocks, aliases: WardrobeAliases = new Map(), previousWear: ComicWear = {},
): VisualState {
  const changes = withoutLockedVisualChanges(state.changes, locks, appearanceLocks);
  const { wardrobeSource, wardrobePositions, wardrobeEdits, facts } = state;
  let complete = state.complete !== false;
  const names = new Set([...Object.keys(changes),...Object.keys(wardrobeEdits ?? {})]);
  const checked = Object.fromEntries([...names].flatMap(name => {
    const { wear, ...fields } = changes[name] ?? {};
    const entry = entries.find(item => item.name === name);
    const fallback = entry && comicFixedFields(entry).outfit;
    const locked = Object.hasOwn(locks,name);
    if (wardrobeSource !== undefined) {
      const known = locked ? locks[name] : outfits[name] ?? fallback;
      if (known !== undefined && fields.outfit !== undefined) { delete fields.outfit; complete = false; }
      const resolved = resolveWardrobeEdits(known ?? fields.outfit ?? undefined,wardrobeEdits?.[name],wardrobeSource,personAliases(aliases,name),locked,wardrobePositions,previousWear[name]);
      if (resolved.changed) fields.outfit = resolved.outfit;
      const delta = resolved.wear(wear,previousWear[name]);
      if (resolved.incomplete || !resolved.recognizesWear(wear)) complete = false;
      return Object.keys(delta).length || Object.keys(fields).length ?
        [[name,{ ...fields,...(Object.keys(delta).length ? { wear:delta } : {}) }]] : [];
    }
    const configured = Object.hasOwn(locks,name) ? locks[name] : fields.outfit === undefined ? outfits[name] : fields.outfit;
    const valid = matchWardrobeWear(configured ?? fallback ?? '', wear,true);
    if(Object.keys(valid).length!==Object.keys(wear??{}).length)complete=false;
    return Object.keys(valid).length ? [[name, { ...fields, wear: valid }]] :
      Object.keys(fields).length ? [[name, fields]] : [];
  }));
  return complete ? { facts, changes: checked } : { facts:'', changes:checked, complete:false };
}

/** Applies the same local completion to standard/simple/fast results. Only
 * accepted wardrobe states are shared, keyed by original source order. */
export function finalizeComicPlan(plan:ImagePlan,entries:readonly CharTagEntry[],ledger?:ComicWardrobeLedger,locked:ReadonlySet<string>=new Set(),archivedOutfits:ComicOutfits={},recordVisual=false,allowObservedSeed=true,outfitLocks:OutfitLocks={},automaticV2Exclusions=false,wear?:ComicWear,appearanceLocks:AppearanceLocks={},aliases:WardrobeAliases=new Map(),allowTimedWardrobe=true):void {
  let outfits={...archivedOutfits};
  let costumes:ComicCostumes={};
  const history=ledger??new ComicWardrobeLedger();
  let previousLine=-Infinity;
  let currentEntries=entries;
  const timed = (allowTimedWardrobe ? plan.images : []).flatMap(image => (image.timedWardrobe ?? []).map(event => ({image,event})))
    .sort((a,b) => a.event.sourceLine-b.event.sourceLine);
  const rejected = new Map<ImageInsertion,Set<string>>();
  const initialByPage=new Map<ImageInsertion,Set<string>>();
  let timedIndex = 0;
  const applyThrough = (line:number, page:ImageInsertion) => {
    while (timedIndex < timed.length && timed[timedIndex].event.sourceLine <= line) {
      const {image:owner,event} = timed[timedIndex++];
      const initialNames=initialByPage.get(owner)??new Set<string>();
      initialByPage.set(owner,initialNames);
      const point = applyTimedWardrobe(event,history,archivedOutfits,currentEntries,outfitLocks,aliases,wear ?? {},initialNames);
      if (point && recordVisual) {
        const destination = event.sourceLine > owner.sourceLine ? page : owner;
        (destination.wardrobePoints ??= []).push(point);
      }
      if (!point && event.edit.kind === 'replace' && !Object.hasOwn(outfitLocks,event.name)) {
        const names = rejected.get(owner) ?? new Set<string>();
        names.add(event.name); rejected.set(owner,names);
      }
    }
  };
  const pages=[...plan.images].sort((a,b)=>a.sourceLine-b.sourceLine);
  for(const image of pages){
    applyThrough(image.sourceLine,image);
    const before = image.sourceLine + (history.hasTimedAt(image.sourceLine) ? 1 : 0);
    outfits={...outfits,...history.before(before),...outfitLocks};
    costumes={...costumes,...history.costumesBefore(before)};
    const current=entries.map(e=>({...e,fields:{...e.fields}}));
    for(const change of plan.changes){
      if(change.field==='new'&&!current.some(e=>e.name===change.name)){
        try{current.push({name:change.name,fields:JSON.parse(change.value),raw:'',nl:change.nl??'',source:'ai',desc:'',history:[]});}catch{/* Existing plan validation owns malformed introductions. */}
      }
    }
    for(const change of [...plan.changes].sort((a,b)=>a.sourceLine-b.sourceLine)){
      if(change.field==='new'||change.sourceLine>image.sourceLine||locked.has(change.name)||
        isAppearanceFieldLocked(appearanceLocks,change.name,change.field)||
        change.field==='outfit'&&Object.hasOwn(outfitLocks,change.name))continue;
      const entry=current.find(e=>e.name===change.name);
      if(entry&&CHAR_TAG_FIELDS.includes(change.field as CharTagField)){
        entry.fields[change.field as keyof typeof entry.fields]=change.value;
        if(change.field==='outfit'&&change.sourceLine>previousLine){
          outfits[change.name]=change.value;
          costumes[change.name]=null;
          history.accept(change.sourceLine,{[change.name]:change.value},{[change.name]:null});
        }
      }
    }
    currentEntries=current;
    const sections=parseComicSections(image.tag);
    const drafts=sections?comicSectionCharacters(sections):nativeFraming(image);
    applyInteractions(drafts, image.interactions);
    if(image.fastLook && !sections) {
      image.tag=compactVisualWording(image.tag);
      for(const person of drafts) {
        if(locked.has(person.name)||Object.hasOwn(appearanceLocks,person.name)||Object.hasOwn(outfitLocks,person.name)||
           Object.values(wear?.[person.name]??{}).some(item=>item.locked)||person.cosplay)continue;
        person.tag=compactVisualWording(person.tag);
        if(person.outfit)person.outfit=compactVisualWording(person.outfit);
      }
    }
    const pinned=drafts.map(character=>applyComicAppearanceLocks(applyComicOutfitLock(character,outfitLocks),
      appearanceLocks,current.find(entry=>entry.name===character.name)?.fields));
    for (const character of pinned) if (character.wear && (rejected.get(image)?.has(character.name) ||
      !allowTimedWardrobe && image.timedWardrobe?.some(event=>event.name===character.name && event.edit.kind==='replace'))) {
      character.wear = withoutWearRemovals(character.wear);
    }
    const currentWear = wear && history.wearBefore(before,wear);
    // Floor mode already gives the model the locked styles. Never restore an old layer over its frame.
    if(image.directClothing)for(const person of pinned)person.frameOutfit='';
    const numbered = image.directClothing || image.wardrobeSource === undefined ? undefined :
      resolvePanelWardrobe(pinned,image.wardrobeSource,outfits,current,currentWear ?? {},outfitLocks,aliases,image.wardrobePositions,!!image.fastLook,allowObservedSeed && !image.earlyFrame,image.visualState,initialByPage.get(image));
    const draft = numbered?.drafts ?? pinned;
    delete image.wardrobeSource;
    delete image.wardrobePositions;
    delete image.timedWardrobe;
    if(image.visualState)image.visualState={...image.visualState,changes:withoutLockedVisualChanges(image.visualState.changes,outfitLocks,appearanceLocks)};
    const protectKnownOutfit=recordVisual||Object.keys(archivedOutfits).length>0||
      draft.some(character=>character.outfitView!==undefined||character.wardrobePatch!==undefined);
    const previousEndOutfits=outfitsFromChanges(image.visualState?.changes);
    if(!wear&&!image.earlyFrame&&image.visualState?.wardrobeSource===undefined){
      for(const [name,outfit] of Object.entries(previousEndOutfits)){
        // A panel change already supplies its own effective moment. Do not
        // apply the final outfit to panels before that change.
        if(draft.some(character=>character.name===name&&(character.wardrobe!==undefined||character.wardrobePatch)))continue;
        outfits[name]=outfit;
        delete costumes[name];
      }
    }
    for(const character of draft){
      if(!character.wardrobePatch||outfits[character.name]!=null)continue;
      const entry=current.find(item=>item.name===character.name);
      const fixed=entry&&comicFixedFields(entry).outfit;
      if(fixed)outfits[character.name]=fixed;
    }
    const updates=comicWardrobeUpdates(draft,outfits,costumes,false,protectKnownOutfit,allowObservedSeed);
    const costumeUpdates=comicCostumeUpdates(draft,outfits,costumes,protectKnownOutfit);
    const observed=recordVisual&&!image.directClothing&&(!image.earlyFrame||wear)
      ?comicWardrobeUpdates(draft,outfits,costumes,true,protectKnownOutfit,allowObservedSeed):{};
    const wearUpdates: ComicWear | undefined=wear ? Object.create(null):undefined;
    const characters=finalizeComicCharacters(draft,{entries:current,outfits,costumes,protectKnownOutfit,allowObservedSeed,outfitLocks,automaticV2Exclusions:automaticV2Exclusions&&!sections,
      wear:currentWear,wearUpdates,repairWardrobeView:!!numbered&&!sections,fastLook:!!image.fastLook,retiredWardrobes:history.retiredThrough(image.sourceLine,outfits)});
    const endState=image.visualState && (wear || image.visualState.wardrobeSource !== undefined ?
      checkedVisualState(image.visualState,outfits,current,outfitLocks,appearanceLocks,aliases,
        archivedWear(mergeVisualChanges(
          Object.fromEntries(Object.entries(currentWear ?? {}).map(([name, wear]) => [name, {wear}])),
          Object.fromEntries(Object.entries(wearUpdates ?? {}).map(([name, wear]) => [name, {wear}])),
        ))) : image.visualState);
    const endOutfits=outfitsFromChanges(endState?.changes);
    if (recordVisual && (!image.earlyFrame||wear)) {
      const state = endState ?? { facts: '', changes: {}, complete: false as const };
      const clothes = Object.fromEntries(Object.entries(observed).map(([name, outfit]) => [name, { outfit }]));
      const worn = Object.fromEntries(Object.entries(wearUpdates ?? {}).map(([name, change]) => [name, { wear: change }]));
      if (endState || numbered?.incomplete || Object.keys(clothes).length || Object.keys(worn).length) {
        image.visualState = { ...state, ...(numbered?.incomplete ? {facts:'',complete:false as const} : {}),
          changes: mergeVisualChanges(clothes,worn,state.changes) };
      }
    }else if(endState)image.visualState=endState;
    if(sections){image.tag=writeComicSections(sections,characters);image.characters=[];}
    else {
      // Keep full panel identities until after interaction pairing, crop checks and exclusions.
      // Only consecutive characters in this panel can use its first caption as the label.
      if (image.fastLook) {
        let previous = '';
        characters.forEach((character,index) => {
          if (draft[index]) rememberFrame(character,draft[index],image);
          const panel = draft[index]?.panel?.trim() ?? '';
          if (panel && panel === previous && character.tag.startsWith(panel+' ')) {
            const body = character.tag.slice(panel.length).trim();
            if (body) character.tag = body;
          }
          if(panel!==previous) previous=panel && character.tag.startsWith(panel+' ') ? panel : '';
        });
      }
      image.characters=characters;
      if (image.fastLook) limitCrowdedPage(image);
    }
    history.accept(image.sourceLine,updates,costumeUpdates,wearUpdates);
    // Keep an end-of-segment change available to later pages, including when
    // this page depicted an earlier point or the character was off screen.
    const endCostumes:ComicCostumes={};
    const stateLine=image.stateSourceLine??image.sourceLine;
    for(const [name,outfit] of Object.entries(endOutfits)){
      if(stateLine===image.sourceLine){
        outfits[name]=outfit;
        delete costumes[name];
      }
      endCostumes[name]=comicCosplayPrefix(outfit??'')??null;
    }
    const endWear=wear && archivedWear(endState?.changes);
    if(Object.keys(endOutfits).length||endWear&&Object.keys(endWear).length){
      history.accept(stateLine,endOutfits,endCostumes,endWear);
    }
    previousLine=image.sourceLine;
  }
  if(recordVisual && pages.length) applyThrough(Infinity,pages[pages.length-1]);
  if(plan.visualState && (wear || plan.visualState.wardrobeSource !== undefined)){
    const introductions = plan.changes.filter(change => change.field === 'new' && !currentEntries.some(entry => entry.name === change.name));
    const finalEntries = [...currentEntries];
    for(const change of introductions){
      try{finalEntries.push({name:change.name,fields:JSON.parse(change.value),raw:'',nl:change.nl??'',source:'ai',desc:'',history:[]});}catch{/* Validated earlier. */}
    }
    plan.visualState=checkedVisualState(plan.visualState,{...outfits,...history.before(Infinity)},finalEntries,outfitLocks,appearanceLocks,
      aliases,wear && history.wearBefore(Infinity,wear));
  }
}
