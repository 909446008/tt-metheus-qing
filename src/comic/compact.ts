import type { ImageCharacterPrompt, ImageInsertion } from '@/autoTag/protocol';
import { comicPanelKey, panelLocation } from './sections';

// Rendering metadata lives only as long as the assembled character. Never serialize it into chat.
type Frame = { panel:string; actions:Set<string>; clothes:Set<string> };
const frames = new WeakMap<ImageCharacterPrompt,Frame>();
const key=(s:string)=>s.trim().toLowerCase().replace(/\s+/g,' ');
const parts=(s='')=>s.split(',').map(key).filter(Boolean);

export function rememberFrame(c:ImageCharacterPrompt, draft:ImageCharacterPrompt, page:ImageInsertion) {
  const panel=draft.panel?.trim()||panelLocation(c.tag);
  const actions=new Set<string>();
  for(const pair of page.interactions??[]) {
    if(comicPanelKey(pair.panel)!==comicPanelKey(panel))continue;
    const pose=pair.source===draft.name?pair.sourcePose:pair.target===draft.name?pair.targetPose:'';
    for(const word of parts(pose)) actions.add(word);
  }
  const clothes=new Set([draft.outfit,draft.frameOutfit,...(draft.clothing??[]).map(g=>'text' in g?g.text:g.state)].flatMap(parts));
  frames.set(c,{panel,actions,clothes});
}

export function describeFrames(page:ImageInsertion) {
  const rows=page.characters.map(c=>{
    const frame=frames.get(c);
    const panel=frame?.panel || (c.panel && page.tag.includes(c.panel.trim()) ? c.panel.trim() : panelLocation(c.tag));
    const prefix=panel && c.tag.startsWith(panel+' ')?panel:panelLocation(c.tag);
    return {panel,prefix,actions:frame?.actions,clothes:frame?.clothes};
  });
  const labels=[...new Set(rows.map(r=>r.panel).filter(Boolean))];
  // Don't assume first/last means main. Equal grids have no subordinate panels.
  const main=labels.filter(s=>/\b(?:main|large|dominant|largest)\b/i.test(s.split('.')[0])&&!/\b(?:small|inset|cut-in)\b/i.test(s.split('.')[0]));
  return rows.map(row=>{
    const at=page.tag.indexOf(row.panel);
    let focus='';
    if(row.panel&&at>=0) {
      const start=at+row.panel.length;
      const next=labels.map(s=>page.tag.indexOf(s,start)).filter(i=>i>=0);
      focus=page.tag.slice(start,Math.min(page.tag.length,...next));
    }
    const role=main.length===1&&row.panel===main[0]?'main':
      main.length===1&&focus&&/\b(?:small|inset|cut[- ]in|detail)\b/i.test(row.panel)?'inset':'other';
    return {...row,focus,role};
  });
}
// Only remove an inset when its Base span and every linked character are unambiguous.
export function limitCrowdedPage(page: ImageInsertion) {
  const count = /\b([3-9]|\d{2,}) panels\b/i.exec(page.tag);
  if (!count || page.characters.length < 6) return;
  const rows = describeFrames(page);
  const people = new Set(rows.flatMap((r,i) => r.role === 'main' ? [page.characters[i].name.trim()] : []).filter(Boolean));
  if (people.size < 4 || rows.some(r => r.role === 'other')) return;
  const labels = [...new Set(rows.map(r => r.panel))].sort((a,b) => page.tag.indexOf(a)-page.tag.indexOf(b));
  if (labels.length !== Number(count[1]) || labels.some(p => page.tag.indexOf(p) < 0 || page.tag.indexOf(p) !== page.tag.lastIndexOf(p))) return;
  const main = rows.find(r => r.role === 'main')!.panel;
  const remove = new Set(labels.filter(p => p !== main).slice(1));
  let tag = page.tag;
  for (let i = labels.length - 1; i >= 0; --i) {
    const label = labels[i];
    if (!remove.has(label)) continue;
    const start = page.tag.indexOf(label);
    let end = page.tag.indexOf(labels[i+1] ?? '', start + label.length);
    if (i === labels.length - 1) {
      // Keep shared border, lighting and quality tags following the final shot.
      const tail = page.tag.slice(start + label.length);
      const boundary = tail.search(/(?:[.!?]\s*,?\s*|,\s*)(?=(?:white borders?|black borders?|full color|no (?:white |top )?borders?|edge-to-edge|narrow gutters?|wide gutters?|high complexity)\b)/i);
      if (boundary < 0 && !/^[^.!?]*[.!?]?\s*$/.test(tail)) return;
      end = boundary < 0 ? tag.length : start + label.length + boundary + tail.slice(boundary).match(/^[.!?,\s]+/)![0].length;
    }
    tag = tag.slice(0,start) + tag.slice(end);
  }
  page.tag = tag.replace(count[0],'2 panels').replace(/[,\s]+$/, '');
  page.characters = page.characters.filter((_,i) => !remove.has(rows[i].panel));
  if (page.interactions) page.interactions = page.interactions.filter(a => !remove.has(a.panel.trim()));
}

export type CaptionFrame=ReturnType<typeof describeFrames>[number];

export function splitText(s:string){
  const at=s.search(/(?:\r?\n|,)\s*Text:/i);
  return at<0?[s,'']:[s.slice(0,at),s.slice(at)];
}

// Only shorten known equivalents. Keep custom layouts, directions, lighting and dialogue intact.
export function shortLayout(s:string) {
  return s.split(/(-?[\d.]+::[^:]*::|"[^"]*")/g).map((run,index)=>index%2?run:run

    .replace(/The main panel fills most of the (left|right) and center of the page\./g,'Large $1-center main panel.')
    .replace(/The panel border follows the curve of the body\. The key panel bleeds off the (left|right|top|bottom) edge of the page\./g,'Curved border, $1 bleed.')
    .replace(/A small cut-in panel sits in the (upper|lower) (left|right) corner tucked against the main panel\./g,'Small $1 $2 inset panel.')
    .replace(/Close-up, cut-in, (?:(?:tight )?focus on )?/g,'Close-up, ')
    .replace(/no top or bottom white borders, ultra-narrow gutters between same-row panels, wide gutters between rows/gi,'no top or bottom margins, narrow column gutters, wide row gutters')
    .replace(/warm spring morning sunlight slanting diagonally through east-side Venetian blinds/gi,'warm morning sun through eastern Venetian blinds')
    .replace(/(?:blended|combined) with bright warm-white overhead LED lights/gi,'and warm overhead LEDs')
    .replace(/bright warm-white overhead LED lights combined with warm morning sun through eastern Venetian blinds/gi,'warm overhead LEDs and morning sun through eastern Venetian blinds')
    .replace(/\b(?:wide |large )?(black|white|brown|dark grey) genuine leather\b/gi,'$1 leather')
    .replace(/\b(?:thick )?dark charcoal (rubber|wood|stone|marble) flooring\b/gi,'charcoal $1 floor')
    .replace(/\bluxury VIP (?:private )?/gi,'VIP ')
    .replace(/\b(slightly|deeply|extremely|very|softly|gently|lightly|tightly|heavily|dreamily|firmly|weakly|violently) +\1\b/gi,'$1')
    .replace(/\b(?:very|extremely|deeply|heavily|thoroughly|intensely|slightly|softly) +(?=(?:flushed|blushing|wet|damp|glistening|glossy|shiny|glowing|misty|beautiful|bright)\b)/gi,'')
    .replace(/\b(?:stunningly|strikingly) +(?=contrasting\b)/gi,'')
    .replace(/\b(?:softly|gently|firmly|heavily|weakly|dreamily|effortlessly) +(?=(?:holding|resting|leaning|gazing|looking|smiling|gripping|pressing)\b)/gi,'')
    .replace(/\b(?:shiny|glistening|glossy|shimmering) +(?=(?:wet|shiny|glistening|glossy|shimmering)\b)/gi,'')
    .replace(/\bClose-up, (?:close-up|extreme close view|intimate close focus) (?:of|on) /gi,'Close-up, ')).join('');
}

// Update the page and the matching label together; action matching has already finished.
export function shortenLayout(page:ImageInsertion) {
  const [base,dialogue]=splitText(page.tag);
  const shorter=shortLayout(base);
  if(shorter===base)return;
  page.tag=shorter+dialogue;
  for(const c of page.characters) {
    const frame=frames.get(c);
    const panel=frame?.panel||c.panel||panelLocation(c.tag);
    if(!panel||!base.includes(panel))continue;
    const next=shortLayout(panel);
    if(!shorter.includes(next))continue;
    if(frame)frame.panel=next;
    if(c.tag.startsWith(panel+' '))c.tag=next+c.tag.slice(panel.length);
  }
}

const modifiers=/[#:()[\]{}|"<>]|\b(?:artist|cosplay|text)\b/i;
export function dedupCaption(body:string,frame:CaptionFrame) {
  if(/::[^,:]+,[^:]*::|[{}[\]()"|]/.test(body))return body;
  const seen=new Set<string>();
  const fields=body.split(',');
  const keep=fields.filter(field=>{
    const id=key(field);
    if(!id||modifiers.test(field)||frame.actions?.has(id))return true;
    if(seen.has(id))return false;
    if(/^(?:close[- ]up|medium shot|wide shot|full body|upper body|lower body)$/.test(id)&&
        key(frame.focus).startsWith(id) && fields.length>2)return false;
    seen.add(id);
    return true;
  });
  return keep.length===fields.length?body:keep.join(',').trim();
}

// Cross-panel removal is intentionally narrow. Keep identity, poses, expressions, garment
// state, weights, anything named by this shot, and a usable subject in every caption.
const trait=/\b(?:skin|figure|build|waist|hips|legs|height|body type|shoulders|chest size|breasts|tall|slim|petite|curvy|athletic|muscular)$/i;
const clothing=/\b(?:shirt|blouse|sweater|coat|jacket|dress|skirt|shorts|trousers|pants|jeans|stockings|tights|pantyhose|boots|shoes|heels|sandals|gloves|belt|suit|bodysuit|socks)$/i;
const state=/\b(?:torn|wet|damp|open|loose|unbuttoned|rolled|pulled|raised|lifted|stained|off|down|up|removed|slipped|tucked|holding|wearing|no|without|bare)\b/i;
export function insetCaption(body:string,main:string,frame:CaptionFrame){
  if(/::[^,:]+,[^:]*::|[{}[\]()"|]/.test(body))return body;
  const existing=new Set(parts(main)),fields=body.split(',');
  const focus=new Set(key(frame.focus).match(/[a-z]{3,}/g)??[]);
  const kept=fields.filter(field=>{
    const id=key(field);
    if(!existing.has(id)||frame.actions?.has(id)||modifiers.test(id)||state.test(id))return true;
    if(/\b(?:kneeling|standing|walking|sitting|touching|looking|facing|leaning|pressing|seated|lifting|against|between|around|under|above|behind|over|across|holding|raising|gripping|right|left|his|her|their)\b/.test(id))return true;
    if(!trait.test(id)&&!clothing.test(id)&&!frame.clothes?.has(id))return true;
    if(/\b(?:hair|eyes|face|headband|choker|necklace|earrings|veil|tiara)\b/.test(id))return true;
    if((id.match(/[a-z]{3,}/g)??[]).some(w=>focus.has(w)))return true;
    return false;
  });
  return kept.length>=3&&kept.length<fields.length?kept.join(',').trim():body;
}
