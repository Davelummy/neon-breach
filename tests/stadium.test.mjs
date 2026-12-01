import test from 'node:test';
import assert from 'node:assert/strict';
import * as data from '../public/data.js';
import {STADIUM_OPERATION,STADIUM_VEHICLES,stadiumCellHeight} from '../public/stadium-data.js';
test('Stadium is an independent fifth mission without changing saved operation indexes',()=>{
 assert.deepEqual(data.OPERATIONS.map(o=>o.id),['first-strike','night-raptor','iron-harvest','black-friday','stadium']);
 assert.deepEqual(STADIUM_OPERATION.stages.map(s=>s.type),['reach','defend','destroy','hvt','extract']);
 assert.equal(data.arenaOperation(STADIUM_OPERATION,'city-gate').stages[1].target[0],48);
});
test('Stadium objectives, all enemy waves and vehicles connect through four open tunnels',()=>{
 try{
 data.applyOperationLayout('stadium');assert.equal(data.MAP_W,96);assert.equal(data.MAP_H,72);
 const q=[[48,64]],seen=new Set(['48,64']);for(let i=0;i<q.length;i++){const [x,y]=q[i];for(const [dx,dy]of [[1,0],[-1,0],[0,1],[0,-1]]){const a=x+dx,b=y+dy,k=`${a},${b}`;if(data.map[b]?.[a]===0&&!seen.has(k)){seen.add(k);q.push([a,b]);}}}
 const reachable=p=>assert.ok(seen.has(`${Math.floor(p[0])},${Math.floor(p[1])}`),`unreachable ${p}`);
 for(const stage of STADIUM_OPERATION.stages){for(const p of [stage.target,stage.beacon,...(stage.nodes||[]).map(n=>[n.x,n.y]),...(stage.squad||[]).map(e=>e.slice(1,3)),...(stage.reinforcements||[]).flatMap(w=>w.squad.map(e=>e.slice(1,3))),...(stage.boss?.phases||[]).flatMap(p=>(p.summon||[]).map(e=>e.slice(1,3)))].filter(Boolean))reachable(p);}
 for(const p of [[48,10],[48,60],[10,36],[86,36],[48,36]])reachable(p);
 for(const car of STADIUM_VEHICLES){const {halfLength:l,halfWidth:w}=data.vehicleBounds(car),c=Math.cos(car.dir),s=Math.sin(car.dir);for(const a of [-l,l])for(const b of [-w,w])reachable([car.x+a*c-b*s,car.y+a*s+b*c]);}
 for(const y of [6,66])for(let x=3;x<93;x++)assert.equal(data.map[y][x],0);
 for(const x of [6,90])for(let y=3;y<69;y++)assert.equal(data.map[y][x],0);
 assert.ok(data.map[0].every(Boolean));assert.ok(data.map[71].every(Boolean));for(const row of data.map){assert.ok(row[0]);assert.ok(row[95]);}
 assert.equal(data.coverAt(10.2,8.8),undefined);
 for(let y=1;y<71;y++)for(let x=1;x<95;x++)if(data.map[y][x])assert.equal(data.cellWallHeight(x,y),stadiumCellHeight(x+.5,y+.5));
 const saved=data.map.map(r=>r.slice());data.snapshotArena('jabi-lake');assert.deepEqual(data.map,saved);assert.equal(data.MAP_H,72);
 }finally{data.restoreMapBase();assert.equal(data.MAP_W,48);assert.deepEqual(data.map,data.MAP_BASE);}
});
