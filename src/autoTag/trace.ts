// In-memory only. Never collect request bodies, connection settings or model reasoning.
export type CapacityTrace={limit:number;original:number;baseOriginal:number;baseFinal:number;local?:number;insets?:number;rewritten?:number;final:number;rejected?:number};
export type Trace={at:number;floor:number;task:string;ms:number;status:string;chars:number;capacity?:CapacityTrace;reply?:string};
export type Profile={key:string;card:string;chat:string;events:Trace[]};
const sessions=new Map<string,Profile>();
export function redact(text:string){
  return text.replace(/(?:data:[^,\s]+,|https?:\/\/)[^\s"'<>]+/gi,'[链接已隐藏]')
    .replace(/\b(?:sk-|nai-)[\w.-]{8,}|Bearer\s+[^\s"]+/gi,'[凭据已隐藏]')
    .replace(/(["']?(?:authorization|api[_-]?key|access[_-]?token|password|cookie|secret)["']?\s*[:=]\s*["']?)[^"',\s}]+/gi,'$1[隐藏]');
}
export function profile(card:string,chat:string){
  const key=JSON.stringify([card,chat]);
  const entry=sessions.get(key)??{key,card,chat,events:[]};
  sessions.delete(key);sessions.set(key,entry);
  if(sessions.size>12)sessions.delete(sessions.keys().next().value!);
  return entry;
}
export function profiles(){return [...sessions.values()].reverse()}
export function startTrace(card:string,chat:string,floor:number,task:string){
  const group=profile(card,chat),at=Date.now();
  return (status:string,reply='',capacity?:CapacityTrace)=>{
    group.events.push({at,floor,task,ms:Date.now()-at,status,chars:reply.length,...(capacity?{capacity}:{}),
      ...(reply?{reply:redact(reply.replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi,'')).slice(0,24000)}:{})});
    if(group.events.length>150)group.events.shift();
    let remaining=400000;
    for(let i=group.events.length-1;i>=0;i--){
      const event=group.events[i];
      remaining-=event.reply?.length??0;
      if(remaining<0)delete event.reply;
    }
  }
}
