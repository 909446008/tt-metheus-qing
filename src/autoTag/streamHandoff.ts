import {maskStreamStorySource} from './clean';
import {IMAGE_TAG_FIND_REGEX} from '@/st/imageTagRegex';
import {findMarkers} from './markers';

/** Raw-source projection, ignoring whitespace and narrative image markers only.
 * No fuzzy story matching, HTML rewriting, or guessing a deleted scene. */
function project(text:string,stripTags:string[]){
  const markers=findMarkers(text,stripTags),points:Array<{at:number;raw:string;ordinal:number}>=[],ends:number[]=[];
  let body='',index=0;
  for(let i=0;i<text.length;i++){
    const marker=markers[index];
    if(marker?.index===i){points.push({at:body.length,raw:marker.raw,ordinal:index++});i=marker.end-1;continue;}
    if(!/\s/.test(text[i])){body+=text[i];ends.push(i+1);}
  }
  return {body,points,ends};
}

/** Final cleanup can remove img markers without changing the story. Recover
 * only already accepted source markers, at their exact original text boundary.
 * Rewritten prose, unknown ownership, a short/empty story, or a replacement
 * marker at that boundary are never overridden. */
export function restoreStreamMarkers(finalText:string,streamText:string,ordinals:ReadonlySet<number>,stripTags:string[]=[],continuing=false):string|null{
  if(!streamText||!ordinals.size)return null;
  const source=project(streamText,stripTags),target=project(finalText,stripTags);
  if(source.body.length<16)return null;
  const offset=continuing?target.body.length-source.body.length:0;
  if(offset<0||target.body.slice(offset)!==source.body)return null;
  const occupied=new Set(target.points.map(point=>point.at));
  const missing=source.points.filter(point=>ordinals.has(point.ordinal)&&!occupied.has(point.at+offset));
  if(!missing.length)return null;
  let next=finalText;
  for(const point of [...missing].reverse()){
    const at=point.at+offset,index=at?target.ends[at-1]:0;
    next=next.slice(0,index)+'\n'+point.raw+'\n'+next.slice(index);
  }
  return next;
}

/** TT builds the continued message from prompt-filtered prose. Put the saved
 * slots back only when the entire preceding story still matches in order. */
export function restoreContinuationSlots(previous:string, text:string, stripTags:string[]=[]):string {
  if (!previous || previous === text || text.startsWith(previous)) return text;
  const exact = insertSlots(previous,text,previous,text);
  if (exact || /<bbi_image>/i.test(text)) return exact ?? text;
  // Other prompt-only filters may remove planning or status blocks too.
  const tags = [...stripTags,'bbi_image'];
  const source = maskStreamStorySource(previous,tags);
  if (source.replace(/\s/g,'').length < 16) return text;
  return insertSlots(previous,text,source,maskStreamStorySource(text,tags)) ?? text;
}

function insertSlots(previous:string,text:string,source:string,target:string):string|null {
  const inserts: {at:number; tag:string}[] = [];
  let i=0, j=0, matched=false;
  const tags = previous.matchAll(IMAGE_TAG_FIND_REGEX);
  let next = tags.next().value;
  while (i < previous.length) {
    if (next && i === next.index) {
      const tag = next[0];
      if (text.startsWith(tag,j)) j += tag.length;
      else inserts.push({at:j,tag});
      i += tag.length;
      next = tags.next().value;
    } else if (source[i] === target[j]) {
      if (!/\s/.test(source[i])) matched=true;
      i++; j++;
    } else if (/\s/.test(source[i])) i++;
    else if (j < text.length && /\s/.test(target[j])) j++;
    else return null;
  }
  // A changed or moved live slot wins over the snapshot.
  if (!matched || !inserts.length || text.slice(j).match(/<bbi_image>/i)) return text;
  let result = text;
  for (const {at,tag} of inserts.reverse()) result = result.slice(0,at)+tag+result.slice(at);
  return result;
}
