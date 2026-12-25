(function(root){
const tokenRE=/[A-Za-z]+(?:['’‐‑–-][A-Za-z]+)*/g;
function tokens(s){return [...String(s).matchAll(tokenRE)].map(m=>({word:m[0],start:m.index,end:m.index+m[0].length}));}
function chosen(s,selected){const arr=tokens(s), ids=[...new Set(selected)].sort((a,b)=>a-b);if(!ids.length||!arr[ids[0]]||!arr[ids.at(-1)]||ids.at(-1)-ids[0]+1!==ids.length)return '';return s.slice(arr[ids[0]].start,arr[ids.at(-1)].end);}
function stamp(s){let m=/^(?:(\d{1,3}):)?(\d{2}):(\d{2})[.,](\d{3})$/.exec(s);if(!m||+m[2]>59||+m[3]>59)return NaN;return +(m[1]||0)*3600+ +m[2]*60+ +m[3]+ +m[4]/1000;}
function cues(data){let out=[];for(let b of String(data).replace(/^\uFEFF/,'').replace(/\r/g,'').split(/\n[ \t]*\n/)){let lines=b.split('\n');if(/^(NOTE|STYLE|REGION)( |$)/.test(lines[0]))continue;let i=lines.findIndex(l=>l.includes('-->'));if(i<0)continue;let m=/^\s*(\S+)\s+-->\s+(\S+)/.exec(lines[i]);if(!m)continue;let start=stamp(m[1]),end=stamp(m[2]);let text=lines.slice(i+1).join(' ').replace(/<[^>]*>/g,'').replace(/&(amp|lt|gt|nbsp|quot|#39);/g,(_,q)=>({amp:'&',lt:'<',gt:'>',nbsp:' ',quot:'"','#39':"'"}[q])).replace(/\s+/g,' ').trim();if(Number.isFinite(start)&&end>start&&text)out.push({start,end,text});}return out.sort((a,b)=>a.start-b.start);}
function active(q,t){let l=0,r=q.length;while(l<r){let m=(l+r)>>1;if(q[m].start<=t)l=m+1;else r=m;}for(let i=l-1;i>=0&&i>=l-12;i--)if(t<q[i].end)return q[i];return null;}

const api={tokens,chosen,cues,active};if(typeof module==='object'&&module.exports)module.exports=api;else root.StudyShared=api;})(globalThis);