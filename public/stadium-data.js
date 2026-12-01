// Independent mission arena inspired by the open bowl in BlackFriday-3D/bf_scene.py.
export const STADIUM={width:96,height:72,cx:48,cy:36,innerX:25,innerY:15,outerX:37,outerY:27,tiers:14};
export function stadiumCellHeight(x,y){
 const s=STADIUM;
 if(x<1||y<1||x>=s.width-1||y>=s.height-1)return 3;
 // Portable concrete barriers and goal supports have matching rendered collision.
 for(const [bx,by,w,d,h]of [[39,40,3,1,.7],[57,32,3,1,.7],[39,32,1,2,.7],[57,40,1,2,.7],[25,36,1,1,2.6],[71,36,1,1,2.6]])if(x>=bx-w/2&&x<bx+w/2&&y>=by-d/2&&y<by+d/2)return h;
 const dx=x-s.cx,dy=y-s.cy;
 // Four wide, level tunnel mouths connect the field to the outside driving loop.
 if(Math.abs(dx)<3||Math.abs(dy)<3)return 0;
 if((dx/s.innerX)**2+(dy/s.innerY)**2<=1||(dx/s.outerX)**2+(dy/s.outerY)**2>1)return 0;
 for(let tier=1;tier<=s.tiers;tier++)if((dx/(s.innerX+12*tier/s.tiers))**2+(dy/(s.innerY+12*tier/s.tiers))**2<=1)return tier*.24;
 return 0;
}
export const STADIUM_VEHICLES=[
 {x:48,y:63,dir:-Math.PI/2,color:'#263a48',kind:'taxi',name:'STADIUM SEDAN'},
 {x:8,y:36,dir:Math.PI/2,color:'#8c2924',kind:'taxi',name:'WEST GATE SEDAN'},
 {x:86,y:36,dir:Math.PI/2,color:'#c2aa7a',kind:'taxi',name:'EAST GATE SEDAN'},
 {x:60,y:64,dir:0,color:'#374e62',kind:'bus',name:'TEAM BUS'}
];
export const STADIUM_OPERATION={
 id:'stadium',name:'STADIUM LOCKDOWN',short:'SL',environment:'stadium',spawn:[48,64],
 arenaName:'Memorial Stadium',arenaDescription:'Open-bowl stadium · football field, fourteen tiers of stands, four entrance tunnels and a full outer driving circuit.',location:'PHILADELPHIA · MEMORIAL STADIUM',vehicles:STADIUM_VEHICLES,
 purpose:'A hostile cell has occupied the stadium and locked down the evacuation routes. Enter through the south tunnel, recover their broadcast codes, disable the relay network and extract by vehicle.',
 tagline:'Enter the bowl. Break the broadcast. Open the gates.',
 debriefVictory:'The stadium broadcast is offline, the commander is down, and the evacuation route is secure.',debriefComms:'Stadium secured. The evacuation convoy can move.',
 stages:[
 {code:'ENTRY',type:'reach',title:'SOUTH TUNNEL',objective:'REACH THE SOUTH FIELD ENTRANCE',target:[48,49],radius:2,range:35,comms:'Enter through the south tunnel. Patrols are holding the touchline. Use the tunnel sides before crossing the pitch.',squad:[['wraith',40,46],['specter',56,46],['wraith',48,42]]},
 {code:'BROADCAST',type:'defend',title:'MIDFIELD',objective:'HOLD MIDFIELD WHILE THE BROADCAST CODES DOWNLOAD',target:[48,36],radius:3,hold:25,comms:'Hold midfield. Enemy squads are entering from the four tunnels.',squad:[['specter',58,36],['wraith',38,36]],reinforcements:[{at:18,squad:[['stalker',48,47],['wraith',48,25]]},{at:8,squad:[['warden',28,36],['specter',68,36]]}]},
 {code:'RELAYS',type:'destroy',title:'BREAK THE SIGNAL',objective:'DESTROY THE THREE FIELD RELAYS',target:[48,36],range:40,nodes:[{x:32,y:36,hp:100},{x:64,y:36,hp:100},{x:48,y:25,hp:100}],comms:'Three field relays keep their lockdown active. Disable all three. The open pitch gives their marksmen long sightlines.',squad:[['warden',35,36],['raven',60,32],['specter',48,28]]},
 {code:'HVT',type:'hvt',title:'FINAL WHISTLE',objective:'ELIMINATE THE STADIUM COMMANDER',target:[48,25],comms:'The commander is at the north end of the field. Clear the escorts and keep moving between bursts.',confirmComms:'Commander down. Take a vehicle from the south gate and follow the outside circuit to extraction.',squad:[['titan',48,25,{elite:true,commander:true}],['warden',42,29],['specter',54,29]],boss:{phases:[{at:.66,announce:'COMMANDER // EXTRA TIME',sub:'TUNNEL REINFORCEMENTS',ability:'shockwave',speedMult:1.15,summon:[['wraith',28,36],['specter',68,36]]},{at:.33,announce:'COMMANDER // LAST STAND',sub:'KEEP MOVING',ability:'slam',speedMult:1.35,fireMult:1.25,summon:[['stalker',48,45]]}]}},
 {code:'EXTRACT',type:'extract',title:'AWAY GAME',objective:'TAKE A VEHICLE AND DRIVE TO THE NORTH EAST GATE',target:[48,63],beacon:[87,7],armObjective:'FOLLOW THE OUTER CIRCUIT TO EXTRACTION',armAnnounce:'STADIUM // EXTRACTION',armComms:'Drive around the stadium on the outside road. Extraction is at the north east gate.',comms:'The route is clear. Exit through the south tunnel and take an intact vehicle.',squad:[['wraith',48,55],['specter',48,60]]}
 ]};
