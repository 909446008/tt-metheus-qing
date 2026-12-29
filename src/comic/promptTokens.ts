// Local V5 estimate. Only the first comic analysis loads the packed Qwen merge table.
// Count the actual wire captions, not the duplicate input, UI labels or JSON metadata.
import type { NaiSettings } from '@/state/settings';
import type { ImageInsertion } from '@/autoTag/protocol';
import { buildNaiParameters } from '@/backends/nai';

type Counter = (text: string) => number;
let cached: Promise<Counter> | undefined;
const piece = /'(?:[stmd]|ll|ve|re)|[^\r\n\p{L}\p{N}]?\p{L}+|\p{N}| ?[^\s\p{L}\p{N}]+[\r\n]*|\s*[\r\n]+|\s+(?!\S)|\s+/giu;
const stride = 262144;
async function loadCounter(): Promise<Counter> {
  const [{default: data},{gunzipSync}] = await Promise.all([import('./qwenPairs.json'),import('fflate')]);
  const bytes = gunzipSync(Uint8Array.from(atob(data.pairs),c=>c.charCodeAt(0)));
  const id=(i:number)=>bytes[i]+256*bytes[i+1]+65536*bytes[i+2];
  const rank=new Map<number,number>();
  for(let i=0;i<bytes.length;i+=6)rank.set(id(i)*stride+id(i+3),256+i/6);
  const encoder=new TextEncoder();
  function length(text:string) {
    const a=Array.from(encoder.encode(text));
    while(a.length>1){
      let best=Infinity,at=0;
      for(let i=1;i<a.length;i++){
        const value=rank.get(a[i-1]*stride+a[i]);
        if(value!==undefined&&value<best){best=value;at=i;}
      }
      if(!at)break;
      a.splice(at-1,2,best);
    }
    return a.length;
  }
  return text=>{
    const memo=new Map<string,number>();
    let count=0;
    for(const [part] of text.normalize('NFC').matchAll(piece)){
      // Guard against a malformed unbroken paste blocking the UI.
      if(part.length>256){count+=encoder.encode(part).length;continue;}
      let size=memo.get(part);
      if(size===undefined){size=length(part);memo.set(part,size);}
      count+=size;
    }
    return count;
  };
}
export function promptCounter() {
  return cached ??= loadCounter().catch(error=>{cached=undefined;throw error;});
}

type Caption={caption:{base_caption:string;char_captions:{char_caption:string}[]}};
export function comicUsage(nai:NaiSettings,page:Pick<ImageInsertion,'tag'|'characters'>,count:Counter){
  const params=buildNaiParameters(nai,{prompt:page.tag,characters:page.characters,seed:1});
  const sum=({caption}:Caption)=>caption.char_captions.reduce((n,c)=>n+count(c.char_caption),count(caption.base_caption));
  return {positive:sum(params.v4_prompt as unknown as Caption),negative:sum(params.v4_negative_prompt as unknown as Caption),
    limit:nai.model.includes('curated')?703:1471};
}
