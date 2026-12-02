import {renderWeaponCards} from './weapon-cards.js';
import {shouldAutoReload,reloadRounds} from './ammo-rules.js';
import {recordBadgeRun,renderBadge,mergeBadges} from './player-progression.js';
import { fetchJson, startCommunity, publishResult, resultUrl, downloadScorecard } from './community.js';
import {accountUser,isGuest,initializeAccounts,showAccountGate} from './accounts.js';
import {drawCombatRadar,selectConnectedGamepad} from './combat-interface.js';
import { MAP_W, MAP_H, GROUND_HEIGHT, WALL_HEIGHTS, DIFFICULTIES, ENEMY_TYPES, WEAPONS, PERKS,
  vehicleRoofHeight, cellWallHeight, CAR_SPAWNS, WAVE_TABLE, MISSIONS, OPERATIONS, MISSION_CONDITIONS, spawns, map, STAIR_ZONES,
  OP_RULES, MEDAL_DEFS, dailyModifier, evaluateMedals, applyOperationLayout, collectSupply, missionInstruction, missionTactic, CAMPAIGN_ARENAS, onFogBridge, WORLD_COVERS, ARENA_COVERS, coverAt, resetKnockedCovers, supportHeight, vehicleDistance, vehicleBounds, arenaOperation, DISTRICT_SPAWNS, separatedSpawn } from '/data.js';
import { AudioSystem } from '/audio.js';
import { requestLandscape, initializeInterface } from '/mobile-controls.js';
import {LIVE_STATIONS,VehicleRadio,discoverStations,cachedStations} from '/vehicle-radio.js';
import {gradeRun,rayVehicleDistance,blastDamage,encounterExtras,MAX_LIVE_ENEMIES,vehicleIntegrity,vehicleBallisticDamage,vehicleImpactDamage,enemyPerception,tacticalShotSpread,perceptionDue,shareObservation,reinforcementEntry} from '/combat-rules.js';
import {captureCheckpoint,restoreCheckpoint} from '/checkpoint.js';
import {readWallet,buyGun,mergeWallets,GUN_PRICES,createCityLife,updateCityLife} from '/city-life.js';
import {updateVehicleHandling} from '/vehicle-handling.js';
let accountCheckPending=true;

'use strict';

    const TEX = 64;

    const $ = (id) => document.getElementById(id);
    let interfaceStorage;try{interfaceStorage=localStorage;}catch{}
    initializeInterface(document,interfaceStorage);
    const canvas = $('game');
    const ctx = canvas.getContext('2d', { alpha: false });
    const radar = $('radar');
    const rctx = radar.getContext('2d');
    // iPads with a trackpad can report a fine primary pointer while still
    // needing the on-screen controls, including JET, for finger input.
    const coarsePointer = matchMedia('(any-pointer: coarse)').matches || navigator.maxTouchPoints > 0;
    const compatibilityMode = new URLSearchParams(location.search).get('renderer') === 'compat';
    const lowRenderPreset = compatibilityMode || new URLSearchParams(location.search).get('quality') === 'low' || (()=>{try{return localStorage.getItem('neon-breach-quality')==='low';}catch{return false;}})();
    const TAU = Math.PI * 2;
    const FOV = Math.PI / 3;

    const state = {
      mode: 'menu', difficulty: 'operative', arenaId:'city-gate',layoutVersion:0,wave: 0, wavePhase: 'idle', waveTimer: 0,
      pending: [], spawnTimer: 0, initialWaveCount: 0, enemies: [], projectiles: [], pickups: [], particles: [], tracers: [], cars: [],
      lastTime: 0, totalTime: 0, announcementTimer: 0, messageTimer: 0, screenShake: 0, muzzle: 0, melee: 0,
      musicTimer: 0, musicStep: 0, muted: false, touch: coarsePointer, qaInvulnerable: false,
      slowMo:0, eliteSpawned:false, objective:'HOLD THE ARES GRID', threatPulse:0, takedowns:0, roadkills:0, shieldFlash:0, armorFlash:0,
      timeOfDay:'day',nightVision:false,viewMode:'first',civilians:[],gunShop:null, camera:null, squadAlert:0, autoLock:true, lockTarget:null, corpses:[], bloodDecals:[], brokenGlass:new Set(), threeReady:false,gore:true,
      missionStage:0,missionHold:22,missionSpawnStep:0,missionProgress:0,objectiveTarget:[5.5,9.3],commsTimer:0,commander:null,extractionArmed:false,tutorialStep:0,operation:0,
      destroyNodes:[],hitStop:0,finisherCam:null,comboPeak:1,damageTaken:0,daily:null,lastMedals:[],
      familyMode:false,lookSens:1,invertY:false,lastPartyRank:null
    };
    // Shared prefs (sensitivity / family) — loaded once, saved on change.
    const prefs = { familyMode:false, lookSens:1, invertY:false, welcomeDone:false };
    try{
      prefs.familyMode=localStorage.getItem('neon-breach-family')==='on';
      prefs.invertY=localStorage.getItem('neon-breach-invert-y')==='on';
      prefs.welcomeDone=localStorage.getItem('neon-breach-welcome')==='1';
      const s=Number(localStorage.getItem('neon-breach-sens'));
      if(Number.isFinite(s)&&s>=.4&&s<=1.8)prefs.lookSens=s;
    }catch{}
    state.familyMode=prefs.familyMode;state.lookSens=prefs.lookSens;state.invertY=prefs.invertY;

    const player = {
      x: 11.5, y: 18.5, z: GROUND_HEIGHT, vz: 0, dir: -Math.PI/2, pitch: 0, health: 100, maxHealth: 100, shield: 50, maxShield: 50, armor:100, maxArmor:100, shieldDelay:0,
      ammo: 30, magSize: 30, reserve: 120, fireCooldown: 0, reloading: false, reloadTime: 1.45, reloadTimer: 0,
      spread: 0, recoil: 0, recoilKick: 0, recoilYaw: 0, swayX: 0, swayY: 0, breath: 0, sprintLock: 0, lookVx: 0, lookVy: 0,
      bob: 0, bobAmount: 0, score: 0, kills: 0, combo: 1, comboTimer: 0,
      hurtTimer: 0, alive: true, shots: 0, hits: 0, grounded: true, jetFuel: 100, jetting: false, ads: 0, stepTimer: 0, jetSoundTimer: 0, heartTimer: 0,
      weaponIndex:0,weaponSlots:[],carIndex:-1,gamepadAimValue:0,moveVx:0,moveVy:0,strafe:0,
      crouch:0,crouchToggle:false,wasCrouch:false,wasSliding:false,slideTimer:0,slideCooldown:0,wasJetting:false,jetIgnite:0,jetFov:0,jetEmpty:false
    };
    const renderCamera = { x: 0, y: 0, z: 0, dir: 0, pitch: 0, roll: 0 };
    const threeFrame = {};

    const input = { forward:false, back:false, left:false, right:false, sprint:false, fire:false, shiftFire:false, pointerFire:false, aim:false, jump:false,gamepadFire:false,gamepadAim:false,gamepadAimValue:0,gamepadJump:false,gamepadSprint:false,crouchHold:false };
    let moveAxis = {x:0,y:0};
    let controllerAxis = {x:0,y:0};
    let gamepadPrevious = [];
    let activeGamepad = null;
    let menuFocusIndex = 0;
    let menuNavCooldown = 0;
    let depthBuffer = new Float32Array(1);
    let wallTopBuffer = new Float32Array(1);
    let wallBottomBuffer = new Float32Array(1);
    let textures = [];
    let sprites = {};
    let resizeTimer = 0;
    let resetTouchInputs=()=>{};
    let audio = null;
    try{const savedArena=localStorage.getItem('neon-breach-arena');if(CAMPAIGN_ARENAS.some(a=>a.id===savedArena))state.arenaId=savedArena;}catch{}
    let selectedLoadout=0, radioStation=LIVE_STATIONS[0]?.id||'off', radioVolume=.5;
    try{selectedLoadout=Math.max(0,Math.min(WEAPONS.length-1,Number(localStorage.getItem('neon-breach-loadout'))||0));if(!localStorage.getItem('neon-breach-radio-pref-v2')){localStorage.setItem('neon-breach-radio-pref-v2','1');}radioStation=localStorage.getItem('neon-breach-live-radio')||LIVE_STATIONS[0]?.id||'off';radioVolume=Math.max(0,Math.min(1,Number(localStorage.getItem('neon-breach-radio-volume')??.5)));}catch{}
    // Directory-backed selections are restored after explicit tuning.
    selectedLoadout=Number.isFinite(selectedLoadout)?Math.floor(selectedLoadout):0;
    if(!Number.isFinite(radioVolume))radioVolume=.5;
    const campaignCloud = { id:null, active:null, records:[], syncing:false, saveTimer:12, remoteBest:0, pendingStatus:null, offline:false };
    const LOCAL_CAMPAIGN_KEY = 'neon-breach-campaign-v1';
    let badgeRunId='';
    function refreshBadges(){for(const el of document.querySelectorAll('[data-player-badge]'))renderBadge(el,interfaceStorage,accountUser()?.id);}
    addEventListener('neon-account-changed',refreshBadges);
    addEventListener('storage',event=>{if(event.key?.startsWith('neon-badge:'))refreshBadges();});
    function localCampaignState(){try{const value=JSON.parse(localStorage.getItem(LOCAL_CAMPAIGN_KEY)||'null');return value&&typeof value==='object'&&(!value.owner||value.owner===accountUser()?.id)?value:null;}catch{return null;}}
    function writeLocalCampaign(status,payload){
      const local=localCampaignState()||{active:null,records:[],career:{kills:0,takedowns:0,roadkills:0,victories:0},best_score:0};
      local.owner=accountUser()?.id;
      const record={...payload,id:Number(payload.id||Date.now()),updated_at:new Date().toISOString()};
      if(status==='active'){record.checkpoint=captureCheckpoint(state,player,accountUser()?.id);local.active=record;}
      else{local.active=null;local.records=[record,...(Array.isArray(local.records)?local.records:[])].slice(0,8);}
      local.best_score=Math.max(Number(local.best_score||0),Number(record.score||0));
      local.career={kills:local.records.reduce((sum,row)=>sum+Number(row.kills||0),0),takedowns:local.records.reduce((sum,row)=>sum+Number(row.takedowns||0),0),roadkills:local.records.reduce((sum,row)=>sum+Number(row.roadkills||0),0),victories:local.records.reduce((sum,row)=>sum+(row.status==='victory'?1:0),0)};
      try{localStorage.setItem(LOCAL_CAMPAIGN_KEY,JSON.stringify(local));record.persisted=true;}catch{record.persisted=false;}
      return record;
    }
    function useLocalCampaign(){
      const local=localCampaignState();if(!local){campaignCloud.active=null;campaignCloud.records=[];campaignCloud.remoteBest=0;for(const key of Object.keys(career))career[key]=0;return false;}
      campaignCloud.active=local.active||null;campaignCloud.records=Array.isArray(local.records)?local.records:[];campaignCloud.remoteBest=Number(local.best_score||0);campaignCloud.offline=true;
      if(local.career)for(const key of Object.keys(career))career[key]=Number(local.career[key]||0);
      renderCampaignRecords();renderArsenal();return true;
    }
    // Career totals across all campaign records (served by GET /api/campaigns);
    // unlocks for weapons and perks are evaluated against these.
    const career = { kills:0, takedowns:0, roadkills:0, victories:0 };
    function meetsUnlock(unlock){return !unlock||Object.entries(unlock).every(([key,value])=>key==='label'||(career[key]||0)>=value);}
    function weaponUnlocked(index){return Number.isInteger(index)&&index>=0&&index<WEAPONS.length&&(readWallet(interfaceStorage,accountUser()?.id).owned.includes(index)||meetsUnlock(WEAPONS[index].unlock));}
    function saveWallet(wallet){try{interfaceStorage?.setItem(`neon-wallet:${accountUser()?.id}`,JSON.stringify(wallet));return !!interfaceStorage;}catch{return false;}}
    function toggleNightVision(){state.nightVision=!state.nightVision;updateNightVision();$('nightVisionButton').textContent=state.nightVision?'NVG ON':'NVG OFF';$('nightVisionButton').setAttribute('aria-pressed',String(state.nightVision));showMessage(state.nightVision?'NIGHT VISION ON':'NIGHT VISION OFF');}
    function nearGunShop(){return state.gunShop&&player.carIndex<0&&Math.hypot(player.x-state.gunShop.x,player.y-state.gunShop.y)<2;}
    function weaponCardState(index,selected=false){const locked=!weaponUnlocked(index),unlock=locked&&weaponUnlockProgress(index);return {selected,locked,label:selected?'Selected':locked?(unlock?.target>1?`Locked · ${unlock.current}/${unlock.target}`:'Locked'):'Available'};}
    const UNLOCK_NOUNS={kills:'eliminations',takedowns:'finishers',roadkills:'roadkills',victories:'wins'};
    // Locked cards show real career progress and the armory price, never a vague "earn it".
    function weaponUnlockProgress(index){
      if(weaponUnlocked(index))return null;const unlock=WEAPONS[index].unlock||{};const key=Object.keys(unlock).find(k=>k!=='label'&&Number.isFinite(unlock[k]));
      const price=GUN_PRICES[index],buy=price?` · or ${price} credits at the district armory`:'';
      if(!key)return {current:0,target:1,text:`Unlock in campaign${buy}`};
      const current=Math.min(career[key]||0,unlock[key]);return {current,target:unlock[key],text:`${current} / ${unlock[key]} career ${UNLOCK_NOUNS[key]||key}${buy}`};
    }
    function selectStartingWeapon(index){
      if(!weaponUnlocked(index)){$('loadoutHint').textContent=WEAPONS[index].unlock?.label||'This weapon is locked.';return;}
      const focusContainer=document.activeElement?.closest('.weapon-card-grid')?.id;
      selectedLoadout=index;$('loadoutWeapon').value=String(index);try{localStorage.setItem('neon-breach-loadout',String(index));}catch{}
      $('loadoutHint').textContent=`${WEAPONS[index].name} selected. Switch available weapons with 1–6 or weapon cycling. Daily challenges may fix the weapon.`;renderVisualWeapons();
      if(focusContainer)$(focusContainer)?.querySelector(`[data-weapon-index="${index}"] .weapon-picture`)?.focus({preventScroll:true});
    }
    function renderVisualWeapons(){
      const choices={state:i=>weaponCardState(i,i===selectedLoadout),action:i=>({label:i===selectedLoadout?'Selected':weaponUnlocked(i)?'Select loadout':'Locked',disabled:i===selectedLoadout||!weaponUnlocked(i)}),onAction:selectStartingWeapon};
      const detailed={...choices,progress:weaponUnlockProgress};
      renderWeaponCards($('loadoutCards'),WEAPONS,{...detailed,compact:true,simple:true});renderWeaponCards($('arsenalCards'),WEAPONS,{...detailed,compact:true,simple:true});renderWeaponCards($('homeLoadoutCards'),WEAPONS,{...detailed,simple:true});
      const wallet=$('loadoutWallet');if(wallet){const credits=readWallet(interfaceStorage,accountUser()?.id).credits;wallet.innerHTML='';const a=document.createElement('span'),b=document.createElement('span');a.append('Earned credits ',Object.assign(document.createElement('b'),{textContent:credits.toLocaleString()}));b.textContent=`${career.kills.toLocaleString()} career elimination${career.kills===1?'':'s'}`;wallet.append(a,b);}
    }
    function renderGunShop(){const wallet=readWallet(interfaceStorage,accountUser()?.id);$('shopBalance').textContent=`${wallet.credits} earned credits · 20 per hostile eliminated · saved on this device`;
      renderWeaponCards($('shopWeapons'),WEAPONS,{state:i=>weaponCardState(i,i===player.weaponIndex),action:i=>({label:weaponUnlocked(i)?`Equip ${WEAPONS[i].short}`:`Buy ${WEAPONS[i].short} · ${GUN_PRICES[i]} credits`,disabled:!weaponUnlocked(i)&&wallet.credits<GUN_PRICES[i]}),onAction:index=>{
        if(!weaponUnlocked(index)){const next=readWallet(interfaceStorage,accountUser()?.id);if(!buyGun(next,index)||!saveWallet(next)){$('shopStatus').textContent='Purchase could not be saved. No gun was unlocked.';return;}}
        equipWeapon(index,true);$('shopStatus').textContent=`${WEAPONS[index].name} equipped`;renderGunShop();renderArsenal();
      }});
    }
    function openGunShop(){if(!nearGunShop())return;pauseGame();$('gunShopPanel').hidden=false;$('modalTitle').textContent='District Armory';$('modalText').textContent='Campaign paused while shopping. Earn credits by completing combat, not by paying money.';renderGunShop();requestAnimationFrame(()=>refreshMenuFocus(true));}
    function perkUnlocked(id){const perk=PERKS.find(p=>p.id===id);return !!perk&&meetsUnlock(perk.unlock);}
    function perkApply(id){return PERKS.find(p=>p.id===id)?.apply||{};}
    function applyPerks(fresh){
      player.maxArmor=perkUnlocked('plating')?perkApply('plating').maxArmor:100;
      player.maxShield=perkUnlocked('aegis')?perkApply('aegis').maxShield:50;
      player.jetRecharge=perkUnlocked('jets')?perkApply('jets').jetRecharge:1;
      player.takedownHeal=perkUnlocked('vampire')?perkApply('vampire').takedownHeal:0;
      player.vehicleHp=perkUnlocked('hull')?perkApply('hull').vehicleHp:100;
      if(fresh){player.armor=player.maxArmor;player.shield=player.maxShield;}
      else{player.armor=Math.min(player.armor,player.maxArmor);player.shield=Math.min(player.shield,player.maxShield);}
      if(perkUnlocked('mags')){const mult=perkApply('mags').reserveMult;for(const [index,slot] of player.weaponSlots.entries())slot.reserve=Math.ceil(WEAPONS[index].reserve*mult);player.reserve=player.weaponSlots[player.weaponIndex].reserve;}
    }


    function makeTexture(type) {
      const c=document.createElement('canvas'); c.width=c.height=TEX; const g=c.getContext('2d');
      const palettes = {
        1:['#10232a','#173640','#2c7072','#31f5db'],
        2:['#1a1530','#2f2252','#704cab','#a66cff'],
        3:['#2b1817','#54302b','#af5a3e','#ffbb55'],
        4:['#071820','#123642','#5fc7dc','#d8fbff']
      };
      const p=palettes[type];
      const grad=g.createLinearGradient(0,0,64,64); grad.addColorStop(0,p[0]); grad.addColorStop(.5,p[1]); grad.addColorStop(1,p[0]); g.fillStyle=grad; g.fillRect(0,0,64,64);
      g.strokeStyle=p[2]; g.lineWidth=1; g.globalAlpha=.7;
      for(let y=0;y<=64;y+=16){ g.beginPath();g.moveTo(0,y+.5);g.lineTo(64,y+.5);g.stroke(); }
      for(let x=0;x<=64;x+=32){ g.beginPath();g.moveTo(x+.5,0);g.lineTo(x+.5,64);g.stroke(); }
      g.globalAlpha=.25; g.fillStyle=p[3];
      for(let y=3;y<64;y+=16){ g.fillRect(3,y,25,1); g.fillRect(36,y+8,24,1); }
      g.globalAlpha=1; g.fillStyle=p[3]; g.shadowColor=p[3]; g.shadowBlur=6;
      if(type===3){ for(let y=4;y<64;y+=16){ g.save();g.translate(0,y);g.rotate(-.3);g.fillRect(-4,0,25,3);g.fillRect(32,0,25,3);g.restore(); } }
      else if(type===4){g.globalAlpha=.55;g.strokeStyle='#d8fbff';g.beginPath();g.moveTo(0,0);g.lineTo(64,64);g.moveTo(64,0);g.lineTo(0,64);g.stroke();g.globalAlpha=1;}
      else { for(let y=7;y<64;y+=16){ g.fillRect(4,y,2,2); g.fillRect(58,y,2,2); } }
      return c;
    }

    function makeEnemySprite(type,variant=0) {
      // Procedural fallback sprite; palettes keyed by body silhouette so any
      // archetype renders even before its webp asset loads.
      const spec=ENEMY_TYPES[type],body=spec.body||'trooper';
      const skinSets={scout:['#6e402c','#c1835f','#e0b18c'],trooper:['#9b6545','#4a2a20','#d39a72'],heavy:['#543024','#8a553c','#bc7857']},skin=skinSets[body][variant%3];
      const uniforms={scout:['#1c3134','#283b36','#222b39'],trooper:['#302945','#252b3c','#3b293d'],heavy:['#3a2b29','#30343a','#453027']},cloth=uniforms[body][variant%3];
      const c=document.createElement('canvas');c.width=160;c.height=240;const g=c.getContext('2d'),cx=80,bulk=body==='heavy'?1.16:body==='scout'?.92:1;

      g.save();g.globalAlpha=.2;g.fillStyle=spec.color;g.shadowColor=spec.color;g.shadowBlur=28;g.beginPath();g.ellipse(cx,131,49*bulk,91,0,0,TAU);g.fill();g.restore();
      g.fillStyle='rgba(0,0,0,.45)';g.beginPath();g.ellipse(cx,226,39*bulk,7,0,0,TAU);g.fill();

      // Human legs, knees and boots.
      g.strokeStyle='rgba(255,255,255,.13)';g.lineWidth=1.5;g.fillStyle='#11181c';
      g.beginPath();g.moveTo(51,154);g.lineTo(73,153);g.lineTo(72,200);g.lineTo(64,226);g.lineTo(39,226);g.lineTo(48,198);g.closePath();g.fill();g.stroke();
      g.beginPath();g.moveTo(87,153);g.lineTo(109,154);g.lineTo(112,198);g.lineTo(121,226);g.lineTo(96,226);g.lineTo(88,200);g.closePath();g.fill();g.stroke();
      g.fillStyle='#070b0e';g.fillRect(37,218,29,10);g.fillRect(96,218,29,10);g.fillStyle=spec.color;g.globalAlpha=.35;g.fillRect(48,184,23,4);g.fillRect(90,184,23,4);g.globalAlpha=1;

      // Tactical torso with believable shoulder/waist proportions.
      const torso=g.createLinearGradient(42,77,116,171);torso.addColorStop(0,cloth);torso.addColorStop(.58,'#11191e');torso.addColorStop(1,'#080d11');g.fillStyle=torso;g.strokeStyle=spec.color;g.lineWidth=1.5;
      g.beginPath();g.moveTo(52,79);g.quadraticCurveTo(34,84,31,103);g.lineTo(43,151);g.quadraticCurveTo(49,164,61,169);g.lineTo(99,169);g.quadraticCurveTo(111,164,117,151);g.lineTo(129,103);g.quadraticCurveTo(126,84,108,79);g.lineTo(94,73);g.lineTo(66,73);g.closePath();g.fill();g.stroke();

      // Neck and clearly visible human face.
      g.fillStyle=skin;g.fillRect(68,62,24,21);g.beginPath();g.ellipse(cx,45,25*bulk,31,0,0,TAU);g.fill();
      g.beginPath();g.ellipse(55,47,4,7,0,0,TAU);g.ellipse(105,47,4,7,0,0,TAU);g.fill();
      const shade=g.createLinearGradient(58,30,103,64);shade.addColorStop(0,'rgba(255,255,255,.14)');shade.addColorStop(.58,'rgba(0,0,0,0)');shade.addColorStop(1,'rgba(0,0,0,.23)');g.fillStyle=shade;g.beginPath();g.ellipse(cx,45,25*bulk,31,0,0,TAU);g.fill();
      g.strokeStyle='#1c1513';g.lineWidth=2;g.beginPath();g.moveTo(65,40);g.quadraticCurveTo(70,36,76,40);g.moveTo(84,40);g.quadraticCurveTo(91,36,97,40);g.stroke();
      g.fillStyle='#f4f0e8';g.beginPath();g.ellipse(71,44,4.8,2.7,0,0,TAU);g.ellipse(90,44,4.8,2.7,0,0,TAU);g.fill();g.fillStyle=variant===1?'#6f4b2c':'#24201a';g.beginPath();g.arc(72,44,1.8,0,TAU);g.arc(89,44,1.8,0,TAU);g.fill();
      g.strokeStyle='rgba(38,18,13,.55)';g.lineWidth=1.4;g.beginPath();g.moveTo(80,45);g.lineTo(77,56);g.quadraticCurveTo(80,59,84,56);g.moveTo(69,64);g.quadraticCurveTo(80,70,92,63);g.stroke();

      // Distinct hair silhouettes produce three recognizable people per class.
      g.fillStyle=variant===2?'#2b1711':'#090b0c';
      if(variant===0){g.beginPath();g.arc(cx,30,25*bulk,18,Math.PI,TAU);g.lineTo(104,42);g.quadraticCurveTo(93,26,60,34);g.closePath();g.fill();}
      else if(variant===1){g.beginPath();for(let i=0;i<9;i++){const x=58+i*5.5,y=21+(i%2)*3;g.arc(x,y,7,0,TAU);}g.fill();}
      else {g.beginPath();g.arc(cx,28,25*bulk,17,Math.PI,TAU);g.fill();for(let i=0;i<6;i++)g.fillRect(56+i*9,27+(i%2)*2,4,39+i%3*4);}

      // Arms, exposed hands and a compact rifle held across the chest.
      g.fillStyle=cloth;g.strokeStyle='rgba(255,255,255,.13)';
      g.beginPath();g.moveTo(45,88);g.lineTo(25,101);g.lineTo(34,143);g.lineTo(49,136);g.lineTo(54,103);g.closePath();g.fill();g.stroke();
      g.beginPath();g.moveTo(115,88);g.lineTo(135,101);g.lineTo(126,143);g.lineTo(111,136);g.lineTo(106,103);g.closePath();g.fill();g.stroke();
      g.fillStyle=skin;g.beginPath();g.ellipse(48,133,8,9,-.5,0,TAU);g.ellipse(113,132,8,9,.5,0,TAU);g.fill();
      g.save();g.translate(80,123);g.rotate(-.09);g.fillStyle='#070b0e';g.strokeStyle='rgba(255,255,255,.25)';g.lineWidth=1;g.beginPath();g.roundRect(-39,-9,68,18,3);g.fill();g.stroke();g.fillRect(24,-5,38,8);g.fillStyle=spec.color;g.shadowColor=spec.color;g.shadowBlur=9;g.fillRect(-29,-5,21,3);g.shadowBlur=0;g.fillStyle='#11181e';g.beginPath();g.moveTo(-5,8);g.lineTo(7,8);g.lineTo(12,25);g.lineTo(0,25);g.closePath();g.fill();g.restore();

      // Vest panels, pouches and faction light.
      g.fillStyle='rgba(5,9,12,.72)';g.fillRect(55,87,50,29);g.strokeStyle='rgba(255,255,255,.16)';g.strokeRect(55,87,50,29);g.fillRect(50,145,25,14);g.fillRect(85,145,25,14);g.fillStyle=spec.color;g.shadowColor=spec.color;g.shadowBlur=10;g.fillRect(75,91,10,4);g.shadowBlur=0;
      if(body==='heavy'){g.strokeStyle=spec.color;g.lineWidth=4;g.beginPath();g.moveTo(42,84);g.lineTo(25,96);g.moveTo(118,84);g.lineTo(135,96);g.stroke();}
      return c;
    }

    function makeCarSprite(color,kind='taxi') {
      const c=document.createElement('canvas');c.width=240;c.height=140;const g=c.getContext('2d');
      if(kind==='bus'){g.fillStyle=color;g.fillRect(15,27,210,87);g.fillStyle='#e9eee9';g.fillRect(15,70,210,22);g.fillStyle='#152c39';for(let x=25;x<211;x+=31)g.fillRect(x,34,25,31);g.fillStyle='#101714';for(const x of [49,189]){g.beginPath();g.arc(x,113,17,0,TAU);g.fill();}g.fillStyle='#fff';g.font='bold 12px sans-serif';g.fillText('CAPITAL CITY',65,86);return c;}
      if(kind==='tricycle'){g.fillStyle='#141a18';g.fillRect(61,29,118,14);g.fillRect(67,43,7,66);g.fillRect(166,43,7,66);g.fillStyle=color;g.fillRect(65,78,110,38);g.fillRect(106,53,28,61);g.fillStyle='#edf4dd';g.fillRect(108,78,24,12);g.fillStyle='#090d0b';for(const [x,y] of [[61,115],[179,115],[120,122]]){g.beginPath();g.ellipse(x,y,12,16,0,0,TAU);g.fill();}return c;}
      g.fillStyle='rgba(0,0,0,.5)';g.beginPath();g.ellipse(120,126,92,10,0,0,TAU);g.fill();
      g.shadowColor=color;g.shadowBlur=28;g.fillStyle=color;g.globalAlpha=.16;g.beginPath();g.ellipse(120,78,104,48,0,0,TAU);g.fill();g.globalAlpha=1;g.shadowBlur=0;
      const body=g.createLinearGradient(34,50,199,118);body.addColorStop(0,'#f4f4e9');body.addColorStop(.42,color);body.addColorStop(1,'#14422a');g.fillStyle=body;g.strokeStyle=color;g.lineWidth=3;
      g.beginPath();g.moveTo(25,83);g.lineTo(51,55);g.lineTo(83,37);g.lineTo(157,37);g.lineTo(191,56);g.lineTo(216,83);g.lineTo(207,117);g.lineTo(33,117);g.closePath();g.fill();g.stroke();
      g.fillStyle='#07141c';g.beginPath();g.moveTo(66,57);g.lineTo(89,43);g.lineTo(115,43);g.lineTo(115,68);g.lineTo(57,68);g.closePath();g.fill();g.beginPath();g.moveTo(124,43);g.lineTo(152,43);g.lineTo(177,68);g.lineTo(124,68);g.closePath();g.fill();
      g.strokeStyle='rgba(143,235,255,.38)';g.lineWidth=1;g.strokeRect(78,76,84,27);g.fillStyle='#020507';g.fillRect(83,80,74,18);
      g.fillStyle='#dffeff';g.shadowColor='#fff';g.shadowBlur=16;g.fillRect(39,86,27,12);g.fillRect(174,86,27,12);g.shadowBlur=0;g.fillStyle=color;g.fillRect(94,109,52,4);
      g.fillStyle='#030507';g.beginPath();g.arc(54,116,17,0,TAU);g.arc(186,116,17,0,TAU);g.fill();g.strokeStyle='rgba(255,255,255,.22)';g.beginPath();g.arc(54,116,9,0,TAU);g.arc(186,116,9,0,TAU);g.stroke();
      return c;
    }

    function makePickupSprite(kind) {
      const c=document.createElement('canvas'); c.width=c.height=80; const g=c.getContext('2d');
      const color=kind==='health'?'#ff536d':kind==='ammo'?'#ffbb55':kind==='armor'?'#d8e7e9':'#31f5db';
      g.shadowColor=color;g.shadowBlur=22;g.fillStyle=color;g.globalAlpha=.2;g.beginPath();g.arc(40,40,27,0,TAU);g.fill();g.globalAlpha=1;
      g.strokeStyle=color;g.lineWidth=3;g.beginPath();g.moveTo(40,8);g.lineTo(66,23);g.lineTo(66,55);g.lineTo(40,72);g.lineTo(14,55);g.lineTo(14,23);g.closePath();g.stroke();
      g.fillStyle=color;g.shadowBlur=10;
      if(kind==='health'){g.fillRect(34,23,12,34);g.fillRect(23,34,34,12);}
      else if(kind==='ammo'){g.fillRect(27,25,8,31);g.fillRect(38,21,8,35);g.fillRect(49,25,8,31);}
      else if(kind==='weapon'){g.fillRect(17,29,47,11);g.fillRect(34,39,9,19);g.fillRect(59,31,14,5);}
      else if(kind==='armor'){g.beginPath();g.moveTo(25,22);g.lineTo(55,22);g.lineTo(62,34);g.lineTo(55,59);g.lineTo(40,68);g.lineTo(25,59);g.lineTo(18,34);g.closePath();g.fill();g.fillStyle='#26343a';g.fillRect(31,29,18,30);}
      else {g.beginPath();g.moveTo(40,20);g.lineTo(57,29);g.lineTo(53,51);g.lineTo(40,61);g.lineTo(27,51);g.lineTo(23,29);g.closePath();g.fill();}
      return c;
    }

    function makeAssetVariant(image,type,variant,baseTint=0) {
      const maxH=720,ratio=Math.min(1,maxH/image.height),c=document.createElement('canvas');c.width=Math.max(1,Math.round(image.width*ratio));c.height=Math.max(1,Math.round(image.height*ratio));const g=c.getContext('2d');
      g.save();if(variant===1){g.translate(c.width,0);g.scale(-1,1);}g.drawImage(image,0,0,c.width,c.height);g.restore();
      const tint=Math.max(baseTint,variant===2?.1:0);
      if(tint>0){g.globalCompositeOperation='source-atop';g.fillStyle=ENEMY_TYPES[type].color;g.globalAlpha=tint;g.fillRect(0,0,c.width,c.height);g.globalAlpha=1;g.globalCompositeOperation='source-over';}
      return c;
    }

    function loadHumanEnemyAssets() {
      // Each archetype maps onto one of three body silhouettes; non-classic
      // archetypes get a stronger identity tint so they read at a glance.
      const bodies={scout:'/assets/scout.webp',trooper:'/assets/trooper.webp',heavy:'/assets/heavy.webp'};
      const classic=new Set(['wraith','specter','titan']);
      for(const [type,spec] of Object.entries(ENEMY_TYPES)){
        const image=new Image();image.decoding='async';
        image.onload=()=>{sprites[type]=[0,1,2].map(variant=>makeAssetVariant(image,type,variant,classic.has(type)?0:.16));};
        image.src=bodies[spec.body]||bodies.trooper;
      }
    }

    function makeTintedAsset(image,color,amount=0,flip=false){const c=document.createElement('canvas');c.width=image.width;c.height=image.height;const g=c.getContext('2d');g.save();if(flip){g.translate(c.width,0);g.scale(-1,1);}g.drawImage(image,0,0);g.restore();if(amount>0){g.globalCompositeOperation='source-atop';g.globalAlpha=amount;g.fillStyle=color;g.fillRect(0,0,c.width,c.height);g.globalAlpha=1;g.globalCompositeOperation='source-over';}return c;}

    function loadEquipmentAssets(){
      sprites.weapons={};for(const id of ['rifle','shotgun','pistol']){const image=new Image();image.decoding='async';image.onload=()=>{sprites.weapons[id]=image;};image.src=`/assets/fp-${id}.webp`;}
      // Compatibility mode keeps the same taxi/keke identity as the 3D models.
      sprites.carViews={};
    }

    function loadWorldMaterials(){const image=new Image();image.decoding='async';image.onload=()=>{const crops=[[0,96,512,300,'#29464a'],[0,0,512,260,'#30284d'],[0,164,512,260,'#59402e']];textures=[null,...crops.map(([sx,sy,sw,sh,tint],index)=>{const c=document.createElement('canvas');c.width=c.height=TEX;const g=c.getContext('2d');g.drawImage(image,sx,sy,sw,sh,0,0,TEX,TEX);g.globalCompositeOperation='source-atop';g.globalAlpha=index===0 ? .08 : .13;g.fillStyle=tint;g.fillRect(0,0,TEX,TEX);g.globalAlpha=1;g.globalCompositeOperation='source-over';const grad=g.createLinearGradient(0,0,TEX,0);grad.addColorStop(0,'rgba(255,255,255,.06)');grad.addColorStop(.48,'rgba(255,255,255,0)');grad.addColorStop(1,'rgba(0,0,0,.16)');g.fillStyle=grad;g.fillRect(0,0,TEX,TEX);return c;}),makeTexture(4)];};image.src='/assets/facility-wall.webp';}

    function initAssets() {
      textures=[null,makeTexture(1),makeTexture(2),makeTexture(3),makeTexture(4)];
      for(const type of Object.keys(ENEMY_TYPES))sprites[type]=[0,1,2].map(variant=>makeEnemySprite(type,variant));
      sprites.cars=CAR_SPAWNS.map(car=>makeCarSprite(car.color,car.kind));
      sprites.health=makePickupSprite('health'); sprites.ammo=makePickupSprite('ammo'); sprites.shield=makePickupSprite('shield'); sprites.armor=makePickupSprite('armor');sprites.weapon=makePickupSprite('weapon');
      loadHumanEnemyAssets();loadEquipmentAssets();loadWorldMaterials();
    }

    function resize() {
      const pitchRatio=canvas.height?player.pitch/canvas.height:0;
      const maxW=coarsePointer?820:(lowRenderPreset?640:1080), scale=coarsePointer?.9:(lowRenderPreset?.52:.82);
      canvas.width=Math.max(480,Math.min(maxW,Math.round(innerWidth*scale)));
      canvas.height=Math.max(270,Math.round(canvas.width*(innerHeight/innerWidth)));
      depthBuffer=new Float32Array(canvas.width);
      wallTopBuffer=new Float32Array(canvas.width);
      wallBottomBuffer=new Float32Array(canvas.width);
      player.pitch=Math.max(-canvas.height*.2,Math.min(canvas.height*.2,pitchRatio*canvas.height));
    }

    const glassKey=(x,y)=>`${x},${y}`;
    function solidCell(ix,iy){if(ix<0||iy<0||ix>=MAP_W||iy>=MAP_H)return true;const type=map[iy][ix];return type>0&&!(type===4&&state.brokenGlass.has(glassKey(ix,iy)));}
    function isWall(x,y) { return solidCell(Math.floor(x),Math.floor(y))||!!coverAt(x,y); }
    function canMove(x,y,r=.22) { return !isWall(x-r,y-r)&&!isWall(x+r,y-r)&&!isWall(x-r,y+r)&&!isWall(x+r,y+r); }
    function carBlocked(x,y,r=.24,ignore=-1){return state.cars.some((car,index)=>index!==ignore&&vehicleDistance(car,x,y)<r);}
    function blocksAt(x,y,z){const ix=Math.floor(x),iy=Math.floor(y);if(ix<=0||iy<=0||ix>=MAP_W-1||iy>=MAP_H-1)return true;const cover=coverAt(x,y);if(cover&&z-GROUND_HEIGHT<cover.height-.025)return true;const type=map[iy][ix];if(!solidCell(ix,iy))return false;return z-GROUND_HEIGHT<(cellWallHeight(ix,iy)||1)-.025;}
    function canMovePlayer(x,y,r=.24) { return !blocksAt(x-r,y-r,player.z)&&!blocksAt(x+r,y-r,player.z)&&!blocksAt(x-r,y+r,player.z)&&!blocksAt(x+r,y+r,player.z)&&!state.cars.some(car=>vehicleDistance(car,x,y)<r&&player.z-GROUND_HEIGHT<vehicleBounds(car).height-.025); }
    function canMoveEnemy(e,x,y,r){return !blocksAt(x-r,y-r,e.z)&&!blocksAt(x+r,y-r,e.z)&&!blocksAt(x-r,y+r,e.z)&&!blocksAt(x+r,y+r,e.z)&&!state.cars.some(car=>vehicleDistance(car,x,y)<r&&e.z-GROUND_HEIGHT<vehicleBounds(car).height-.025);}
    // Ramming: at driving speed, light cover (barriers, crates) in the vehicle's footprint is knocked aside
    // instead of acting as a wall. Creeping into it still stops you, so cover stays useful on foot.
    const RAM_SPEED=1.6;
    function ramCovers(car,x,y){
      if(Math.abs(car.speed)<RAM_SPEED)return;const {halfLength:length,halfWidth:width}=vehicleBounds(car),c=Math.cos(car.dir),s=Math.sin(car.dir);
      for(const a of [-length,0,length])for(const b of [-width,0,width]){const cover=coverAt(x+a*c-b*s,y+a*s+b*c);if(cover)knockCover(cover,car);}
    }
    function knockCover(cover,car){
      const sign=Math.sign(car.speed||1);cover.knocked={t:state.totalTime,dx:Math.cos(car.dir)*sign,dy:Math.sin(car.dir)*sign};
      const heavy=cover.kind==='crate';car.speed*=heavy?.8:.9;damageVehicle(car,heavy?5:2.5);
      state.screenShake=Math.max(state.screenShake,heavy?.45:.28);rumble(heavy?.5:.3,heavy?.7:.45,heavy?110:70);audio?.impact?.('metal');
      for(let n=0;n<(heavy?14:9);n++)pushParticle({x:cover.x+(Math.random()-.5)*cover.w,y:cover.y+(Math.random()-.5)*cover.d,z:GROUND_HEIGHT+Math.random()*cover.height,vx:cover.knocked.dx*(1.5+Math.random()*2)+(Math.random()-.5)*1.6,vy:cover.knocked.dy*(1.5+Math.random()*2)+(Math.random()-.5)*1.6,vz:.8+Math.random()*1.8,gravity:6,life:.45+Math.random()*.35,max:.8,size:1.6,color:heavy?(n%2?'#28363a':'#55534e'):(n%3?'#c9c4b8':'#ffbb55')});
    }
    function vehicleBlockCount(x,y,index){const car=state.cars[index],{halfLength:length,halfWidth:width}=vehicleBounds(car),c=Math.cos(car.dir),s=Math.sin(car.dir);let count=0;for(const a of [-length,0,length])for(const b of [-width,0,width]){const px=x+a*c-b*s,py=y+a*s+b*c;if(isWall(px,py)||coverAt(px,py)||carBlocked(px,py,.1,index))count++;}return count;}
    // A vehicle already overlapping something (bad spawn, knocked into cover) may still move as long as the move
    // does not make the overlap worse, so it can always drive itself free.
    function canMoveVehicle(x,y,index){if(isWall(x,y))return false;const blocked=vehicleBlockCount(x,y,index);if(!blocked)return true;const car=state.cars[index],here=vehicleBlockCount(car.x,car.y,index);return here>0&&blocked<=here&&(x!==car.x||y!==car.y);}
    function stairHeight(x,y){if(currentOp()?.environment)return null;for(const stair of STAIR_ZONES)if(x>=stair.x1&&x<=stair.x2&&y>=stair.y1&&y<=stair.y2){let t=(y-stair.y1)/(stair.y2-stair.y1);if(stair.reverse)t=1-t;return GROUND_HEIGHT+t*.82;}return null;}
    function surfaceHeight(x,y) { const stair=stairHeight(x,y);let height=stair??supportHeight(x,y,state.brokenGlass);for(const car of state.cars){const roof=vehicleRoofHeight(car,x,y);if(roof!==null)height=Math.max(height,roof);}return height; }
    function normAngle(a) { while(a>Math.PI)a-=TAU; while(a<-Math.PI)a+=TAU; return a; }

    function castRay(angle, ox=player.x, oy=player.y, maxDistance=40, rayHeight=GROUND_HEIGHT) {
      const dx=Math.cos(angle),dy=Math.sin(angle); let mx=Math.floor(ox),my=Math.floor(oy);
      const ddx=Math.abs(1/(Math.abs(dx)<1e-8?1e-8:dx)), ddy=Math.abs(1/(Math.abs(dy)<1e-8?1e-8:dy));
      const sx=dx<0?-1:1, sy=dy<0?-1:1;
      let sdx=dx<0?(ox-mx)*ddx:(mx+1-ox)*ddx, sdy=dy<0?(oy-my)*ddy:(my+1-oy)*ddy, side=0;
      let hitHeight=1;
      while(true){
        if(sdx<sdy){sdx+=ddx;mx+=sx;side=0;}else{sdy+=ddy;my+=sy;side=1;}
        if(mx<0||my<0||mx>=MAP_W||my>=MAP_H) return {dist:maxDistance,type:1,texX:0,side};
        const cell=map[my][mx],boundary=mx===0||my===0||mx===MAP_W-1||my===MAP_H-1;hitHeight=boundary?2.55:(cellWallHeight(mx,my)||1);if(solidCell(mx,my)&&rayHeight<=hitHeight) break;
        const approx=Math.min(sdx,sdy); if(approx>maxDistance)return {dist:maxDistance,type:0,texX:0,side};
      }
      let dist=side===0?(mx-ox+(1-sx)/2)/dx:(my-oy+(1-sy)/2)/dy; dist=Math.abs(dist);
      let wx=side===0?oy+dist*dy:ox+dist*dx; wx-=Math.floor(wx);
      let tx=Math.floor(wx*TEX); if((side===0&&dx>0)||(side===1&&dy<0))tx=TEX-tx-1;
      return {dist,type:map[my][mx],texX:tx,side,height:hitHeight,cellX:mx,cellY:my};
    }

    function shatterGlass(ix,iy){
      const key=glassKey(ix,iy);if(map[iy]?.[ix]!==4||state.brokenGlass.has(key))return false;
      state.brokenGlass.add(key);for(let i=0;i<16;i++)pushParticle({x:ix+.5,y:iy+.5,z:.35+Math.random()*1.3,vx:(Math.random()-.5)*3.2,vy:(Math.random()-.5)*3.2,vz:.5+Math.random()*2.4,gravity:5.8,life:.45+Math.random()*.35,max:.8,color:i%3?'#bcefff':'#ffffff'});audio?.glass?.();showMessage('GLASS SHATTERED');return true;
    }
    function breakGlassInDirection(angle,maxDistance=40){
      const ray=castRay(angle,player.x,player.y,maxDistance,player.z);
      return ray.type===4&&ray.dist<=maxDistance&&shatterGlass(ray.cellX,ray.cellY);
    }
    function vehicleShot(angle,maxDistance,horizon){
      let hit=null;
      for(const car of state.cars){const dist=rayVehicleDistance(player.x,player.y,angle,car,maxDistance);if(dist===null||hit&&dist>=hit.dist)continue;const height=player.z+(canvas.height/2-horizon)*dist/canvas.height;if(height<0||height>vehicleBounds(car).height)continue;hit={car,dist};}
      return hit;
    }

    function lineOfSight(ax,ay,bx,by,rayHeight=GROUND_HEIGHT) {
      const dx=bx-ax,dy=by-ay,dist=Math.hypot(dx,dy); return castRay(Math.atan2(dy,dx),ax,ay,dist+.2,rayHeight).dist>dist-.22;
    }

    function findPath(sx,sy,tx,ty) {
      sx=Math.floor(sx);sy=Math.floor(sy);tx=Math.floor(tx);ty=Math.floor(ty);
      const key=(x,y)=>y*MAP_W+x, start=key(sx,sy), goal=key(tx,ty), q=[start], came=new Int16Array(MAP_W*MAP_H); came.fill(-1); came[start]=start;
      const dirs=[[1,0],[-1,0],[0,1],[0,-1]];
      for(let qi=0;qi<q.length;qi++){
        const cur=q[qi]; if(cur===goal)break; const x=cur%MAP_W,y=(cur/MAP_W)|0;
        for(const [dx,dy] of dirs){const nx=x+dx,ny=y+dy,nk=key(nx,ny);if(nx>0&&ny>0&&nx<MAP_W-1&&ny<MAP_H-1&&map[ny][nx]===0&&came[nk]===-1){came[nk]=cur;q.push(nk);}}
      }
      if(came[goal]===-1)return [];
      const path=[];let cur=goal;while(cur!==start&&path.length<MAP_W*MAP_H){path.push([cur%MAP_W+.5,((cur/MAP_W)|0)+.5]);cur=came[cur];}path.reverse();return path;
    }

    function weaponConfig(){return WEAPONS[player.weaponIndex]||WEAPONS[0];}
    function equipWeapon(index,silent=false){
      if(state.mode==='playing'&&state.daily?.rules?.weaponLock!=null&&index!==state.daily.rules.weaponLock){if(!silent)showMessage('DAILY LOCK // WEAPON FIXED');return;}
      if(!silent&&state.mode!=='playing')return;
      index=Number.isFinite(Number(index))?Math.trunc(Number(index)):0;
      const wrapped=((index%WEAPONS.length)+WEAPONS.length)%WEAPONS.length;
      if(!weaponUnlocked(wrapped)){if(!silent)showMessage(`${WEAPONS[wrapped].short} LOCKED // ${WEAPONS[wrapped].unlock?.label||'CAREER MILESTONE'}`);return;}
      if(state.mode==='playing'&&player.weaponSlots[player.weaponIndex])Object.assign(player.weaponSlots[player.weaponIndex],{ammo:player.ammo,reserve:player.reserve});
      player.weaponIndex=wrapped;const cfg=weaponConfig(),slot=player.weaponSlots[player.weaponIndex];
      player.ammo=slot.ammo;player.reserve=slot.reserve;player.magSize=cfg.mag;player.reloadTime=cfg.reload;player.reloading=false;player.reloadTimer=0;player.fireCooldown=Math.max(player.fireCooldown,.16);player.spread=0;
      if(!silent){audio?.weaponSwitch();rumble(.08,.12,35);showMessage(`${cfg.name} // ${cfg.mode}`);}
    }
    function cycleWeapon(direction=1){
      if(state.mode!=='playing')return;
      for(let step=1;step<=WEAPONS.length;step++){const index=(player.weaponIndex+direction*step+WEAPONS.length*step)%WEAPONS.length;if(weaponUnlocked(index)){equipWeapon(index);return;}}
    }

    function resetPlayer() {
      Object.assign(player,{x:11.5,y:18.5,z:GROUND_HEIGHT,vz:0,dir:-Math.PI/2,pitch:0,health:100,shield:50,armor:100,shieldDelay:0,ammo:30,reserve:120,fireCooldown:0,reloading:false,reloadTimer:0,spread:0,recoil:0,recoilKick:0,recoilYaw:0,swayX:0,swayY:0,breath:0,sprintLock:0,lookVx:0,lookVy:0,bob:0,bobAmount:0,score:0,kills:0,combo:1,comboTimer:0,hurtTimer:0,alive:true,shots:0,hits:0,grounded:true,jetFuel:100,jetting:false,ads:0,stepTimer:0,jetSoundTimer:0,heartTimer:0,weaponIndex:0,weaponSlots:WEAPONS.map(cfg=>({ammo:cfg.mag,reserve:cfg.reserve})),carIndex:-1,gamepadAimValue:0,moveVx:0,moveVy:0,strafe:0,crouch:0,crouchToggle:false,wasCrouch:false,wasSliding:false,slideTimer:0,slideCooldown:0,wasJetting:false,jetIgnite:0,jetFov:0,jetEmpty:false});
      equipWeapon(0,true);
    }

    function opRules(){return OP_RULES[currentOp()?.id]||OP_RULES['first-strike']||{};}

    function setOperation(index,persist=true){
      const selected=OPERATIONS[index]?index:0,op=OPERATIONS[selected];state.operation=selected;state.activeOperation=null;
      const blackFriday=op.id==='black-friday',dedicated=!!op.environment;
      if($('arenaSelect'))$('arenaSelect').value=dedicated?op.id:state.arenaId;
      if($('arenaDescription'))$('arenaDescription').textContent=op.arenaDescription|| (blackFriday?'Black Friday · Philadelphia department-store district. Twice the original arena footprint, with an eastern district and a connected driving loop.':CAMPAIGN_ARENAS.find(a=>a.id===state.arenaId)?.description||'');
      const story=arenaOperation(op,state.arenaId);
      $('fogBonus').hidden=op.environment||state.arenaId!=='freezing-fog';
      const deploy=$('deployButton');if(deploy)deploy.textContent=`Start ${story.name}`;
      const brief=$('operationTagline');if(brief)brief.textContent=story.purpose;
      const deployName=$('deployOpName');if(deployName)deployName.textContent=`${op.arenaName||(op.id==='black-friday'?'Department Store District':CAMPAIGN_ARENAS.find(a=>a.id===state.arenaId)?.name)} · ${story.name}`;
      const plan=$('missionPlan');if(plan){plan.replaceChildren();for(const [index,stage] of story.stages.entries()){const step=document.createElement('li'),title=document.createElement('strong'),advice=document.createElement('p');title.textContent=`${index+1}. ${stage.objective.toLowerCase()}${stage.type==='defend'?` · hold ${stage.hold}s`:''}`;advice.textContent=missionTactic(stage);step.append(title,advice);plan.append(step);}}
      if($('missionPurpose'))$('missionPurpose').textContent=story.purpose;
      const rules=OP_RULES[op.id];
      if(rules?.forceTime){setMissionTime(rules.forceTime,false);document.querySelectorAll('[data-time]').forEach(btn=>{btn.disabled=true;btn.classList.toggle('active',btn.dataset.time===rules.forceTime);});}
      else document.querySelectorAll('[data-time]').forEach(btn=>{btn.disabled=false;});
      if(persist){try{localStorage.setItem('neon-breach-operation',String(selected));}catch{}}
      renderDailyPanel();
      refreshArenaPreview();
    }

    let arenaPreview=null,arenaPreviewToken=0;
    async function refreshArenaPreview(){
      const token=++arenaPreviewToken,container=$('arenaPreview');
      if(!$('screenOps').classList.contains('active')||$('menuRoot').classList.contains('hidden')){arenaPreview?.dispose();arenaPreview=null;return;}
      try{const {createArenaPreview}=await import('./arena-preview.js');if(token!==arenaPreviewToken)return;arenaPreview||=createArenaPreview(container);arenaPreview.setArena(currentOp().environment?currentOp().id:state.arenaId);arenaPreview.setTime(state.timeOfDay);$('arenaPreviewNote').textContent='Keyboard: focus the map and use the left and right arrow keys.';}
      catch{container.replaceChildren();$('arenaPreviewNote').textContent='3D preview unavailable. You can still select an arena and lighting.';}
    }
    function showMenuScreen(id){
      pending3DStart=false;if($('deployButton'))$('deployButton').disabled=false;
      document.querySelectorAll('.menu-screen').forEach(el=>el.classList.toggle('active',el.id===id));
      void refreshArenaPreview();
      if(id==='screenMain')document.querySelectorAll('#screenMain details').forEach(el=>el.open=false);
      updateMissionOptionsSummary();
      menuFocusIndex=0;
      // Guests may browse the world board; only posting scores needs an account.
      if(id==='screenRanks'){$('guestBoardNote')?.classList.toggle('hidden',!isGuest());loadLeaderboard();}
      requestAnimationFrame(()=>refreshMenuFocus(true));
    }

    // Gamepad / keyboard focus list for the active menu panel or pause modal.
    function menuUiRoot(){
      const preview=$('weaponPreviewDialog');if(preview?.open)return preview;
      if(state.mode==='menu')return document.querySelector('#menuRoot .menu-screen.active');
      const modal=$('modalScreen');
      if(modal&&!modal.classList.contains('hidden'))return modal;
      return null;
    }
    function menuFocusables(){
      const root=menuUiRoot();
      if(!root)return[];
      return Array.from(root.querySelectorAll('button, input, select, summary, a[href]')).filter(el=>{
        if(el.disabled||el.classList.contains('hidden'))return false;
        if(el.getAttribute('aria-hidden')==='true')return false;
        // Skip display:none / zero-size (hidden continue, etc.)
        const r=el.getBoundingClientRect();
        return r.width>0&&r.height>0;
      });
    }
    function applyMenuFocus(index){
      const items=menuFocusables();
      if(!items.length){menuFocusIndex=0;return null;}
      menuFocusIndex=((index%items.length)+items.length)%items.length;
      const prev=document.querySelector('.menu-focus');
      items.forEach((el,i)=>{
        const on=i===menuFocusIndex;
        el.classList.toggle('menu-focus',on);
        if(on){try{el.focus({preventScroll:true});}catch{try{el.focus();}catch{}}}
      });
      // Soft focus tick when pad/keyboard moves selection (not on first paint).
      if(prev&&prev!==items[menuFocusIndex]&&(state.mode==='menu'||state.mode==='paused'||state.mode==='victory'||state.mode==='gameover')){
        ensureAudio();audio?.uiFocus?.();
      }
      items[menuFocusIndex]?.scrollIntoView?.({block:'nearest',behavior:'smooth'});
      return items[menuFocusIndex];
    }
    function refreshMenuFocus(preferPrimary=false){
      const items=menuFocusables();
      if(!items.length){menuFocusIndex=0;return;}
      if(preferPrimary){
        const p=items.findIndex(el=>el.classList.contains('primary')&&!el.classList.contains('hidden'));
        menuFocusIndex=p>=0?p:0;
      }else if(menuFocusIndex>=items.length)menuFocusIndex=0;
      applyMenuFocus(menuFocusIndex);
    }
    function clearMenuFocus(){
      document.querySelectorAll('.menu-focus').forEach(el=>el.classList.remove('menu-focus'));
    }
    function nudgeMenuControl(dx){
      const el=menuFocusables()[menuFocusIndex];
      if(!el||!dx)return false;
      if(el.type==='range'){
        const min=Number(el.min||0),max=Number(el.max||100),step=Number(el.step)||1;
        const next=Math.max(min,Math.min(max,Number(el.value)+dx*step*Math.max(1,Math.round((max-min)/20))));
        if(next===Number(el.value))return true;
        el.value=String(next);
        el.dispatchEvent(new Event('input',{bubbles:true}));
        return true;
      }
      if(el.tagName==='SELECT'){
        const next=Math.max(0,Math.min(el.options.length-1,el.selectedIndex+dx));
        if(next===el.selectedIndex)return true;
        el.selectedIndex=next;
        el.dispatchEvent(new Event('change',{bubbles:true}));
        return true;
      }
      // Horizontal groups (day/night, difficulty): move among sibling controls.
      const group=el.closest('.time-select, .difficulty, .nav-row, .setting-row');
      if(group){
        const peers=Array.from(group.querySelectorAll('button, input, select')).filter(n=>{
          if(n.disabled||n.classList.contains('hidden'))return false;
          const r=n.getBoundingClientRect();return r.width>0&&r.height>0;
        });
        const at=peers.indexOf(el);
        if(at>=0&&peers.length>1){
          const all=menuFocusables();
          const target=peers[Math.max(0,Math.min(peers.length-1,at+dx))];
          const idx=all.indexOf(target);
          if(idx>=0){applyMenuFocus(idx);return true;}
        }
      }
      return false;
    }
    function uiSoundKind(el){
      if(!el)return 'default';
      if(el.classList.contains('primary')||el.id==='deployButton'||el.id==='resumeButton'||el.id==='continueButton')return 'confirm';
      if(el.id==='quitButton')return 'back';
      const goto=el.dataset?.goto||'';
      if(goto==='screenMain'||goto==='screenOps'||/back/i.test(el.textContent||''))return 'back';
      if(el.id==='autoLockButton'||el.id==='goreButton'||el.dataset?.difficulty!=null||el.dataset?.time!=null||el.dataset?.operation!=null||el.id==='dailyButton')return 'toggle';
      if(el.tagName==='SELECT'||el.type==='range')return el.type==='range'?'slider':'toggle';
      return 'default';
    }
    function playUiClick(elOrKind){
      ensureAudio();
      const kind=typeof elOrKind==='string'?elOrKind:uiSoundKind(elOrKind);
      audio?.uiClick?.(kind);
    }
    function activateMenuFocus(){
      const el=menuFocusables()[menuFocusIndex];
      if(!el)return;
      if(el.tagName==='SELECT'){
        el.selectedIndex=(el.selectedIndex+1)%el.options.length;
        el.dispatchEvent(new Event('change',{bubbles:true}));
        playUiClick('toggle');
        rumble(.08,.12,40);
        return;
      }
      if(el.type==='range')return;
      // Click will also fire delegated ui sound; mark so we don't double-play.
      el.dataset.uiPadClick='1';
      playUiClick(el);
      rumble(.1,.16,45);
      el.click();
      delete el.dataset.uiPadClick;
      // Screens / modal state may change after click.
      requestAnimationFrame(()=>refreshMenuFocus(true));
    }
    function menuGoBack(){
      if($('weaponPreviewDialog')?.open){$('weaponPreviewDialog').close();return;}
      playUiClick('back');
      if(state.mode==='paused'){resumeGame();return;}
      if(state.mode!=='menu'){
        // Result / game-over modal → main menu.
        if($('modalScreen')&&!$('modalScreen').classList.contains('hidden')){returnToTitle();return;}
        return;
      }
      const active=document.querySelector('#menuRoot .menu-screen.active');
      const backMap={screenLoadout:'screenMain',screenOps:'screenMain',screenDeploy:'screenOps',screenSettings:'screenMain',screenRecords:'screenMain',screenRanks:'screenMain',screenHow:'screenMain',screenControls:'screenMain'};
      const dest=backMap[active?.id];
      if(!dest)return;
      showMenuScreen(dest);
      rumble(.06,.1,35);
    }
    function updateMenuGamepad(pad,down,pressed,dt){
      menuNavCooldown=Math.max(0,menuNavCooldown-(dt||1/60));
      // Any pad activity can unlock browser audio for menu music.
      if(state.mode==='menu'){
        const any=down.some((v,i)=>v&&!gamepadPrevious[i]);
        if(any){ensureAudio();audio?.startMenuMusic?.();}
      }
      const items=menuFocusables();
      if(!items.length)return;
      if(!items[menuFocusIndex]?.classList.contains('menu-focus'))applyMenuFocus(menuFocusIndex);

      const ax=deadzone(pad.axes[0]||0,.38),ay=deadzone(pad.axes[1]||0,.38);
      let moveY=0,moveX=0;
      if(pressed(12))moveY=-1;else if(pressed(13))moveY=1;
      if(pressed(14))moveX=-1;else if(pressed(15))moveX=1;
      if(menuNavCooldown<=0){
        if(ay<-.55)moveY=-1;else if(ay>.55)moveY=1;
        if(ax<-.55)moveX=-1;else if(ax>.55)moveX=1;
      }
      if(moveX){
        if(!nudgeMenuControl(moveX))applyMenuFocus(menuFocusIndex+moveX);
        menuNavCooldown=.16;rumble(.04,.07,28);
      }
      if(moveY){
        applyMenuFocus(menuFocusIndex+moveY);
        menuNavCooldown=.16;rumble(.04,.07,28);
      }
      // Cross / A = confirm · Circle / B = back
      if(pressed(0))activateMenuFocus();
      if(pressed(1))menuGoBack();
    }

    function readSavedVolumePercent(){
      // Slider stores 0–100. Older builds may have written a 0–1 fraction by mistake.
      let raw=null;
      try{raw=localStorage.getItem('neon-breach-volume');}catch{}
      if(raw==null||raw==='')return 28;
      let n=Number(raw);
      if(!Number.isFinite(n))return 28;
      if(n>0&&n<=1)n=Math.round(n*100); // fraction → percent
      n=Math.round(Math.max(0,Math.min(100,n)));
      // Volume 0 silences everything and feels "broken" — restore a usable default.
      if(n<=0)return 28;
      return n;
    }
    function applyMasterVolume(percent,{persist=true,fromUser=false}={}){
      let p=Number(percent);
      if(!Number.isFinite(p))p=28;
      p=Math.max(0,Math.min(100,Math.round(p)));
      const vol=$('settingVolume');
      if(vol)vol.value=String(p);
      // Keep 0 if user deliberately dragged to mute-via-slider; otherwise never start silent.
      if(!fromUser&&p<=0)p=28;
      if(vol&&Number(vol.value)!==p)vol.value=String(p);
      const linear=Math.max(0,Math.min(1,p/100));
      state.masterVolume=linear;
      window.__NEON_VOLUME__=linear;
      if(persist){try{localStorage.setItem('neon-breach-volume',String(p));}catch{}}
      if(audio?.master)audio.master.gain.value=state.muted?0:linear;
      liveRadio.setVolume(radioVolume*linear,state.muted);
      const label=$('volumeValue');
      if(label)label.textContent=`${p}%`;
      return linear;
    }
    function bindMenuNav(){
      // Keep all sound controls together rather than duplicated across sections.
      $('audioSettings').append($('settingVolume').closest('.setting-row'));
      $('landscapeButton')?.addEventListener('click',switchScreenMode);
      $('screenModeButton')?.addEventListener('click',switchScreenMode);
      $('portraitButton')?.addEventListener('click',()=>{$('rotatePrompt').classList.add('hidden');});
      $('touchMoreButton')?.addEventListener('click',()=>{const panel=$('touchExtras'),open=panel.hidden;panel.hidden=!open;$('touchMoreButton').setAttribute('aria-expanded',String(open));input.pointerFire=input.fire=input.shiftFire=false;});
      const arena=$('arenaSelect');if(arena){for(const value of [...CAMPAIGN_ARENAS,{id:'black-friday',name:'Black Friday · Department Store District'},{id:'stadium',name:'Memorial Stadium · Stadium Lockdown'}]){const option=document.createElement('option');option.value=value.id;option.textContent=value.name;arena.append(option);}arena.value=state.arenaId;arena.addEventListener('change',()=>{if(['black-friday','stadium'].includes(arena.value)){setOperation(OPERATIONS.findIndex(op=>op.id===arena.value));return;}state.arenaId=arena.value;try{localStorage.setItem('neon-breach-arena',state.arenaId);}catch{}setOperation(state.arenaId==='freezing-fog'?0:Math.max(0,CAMPAIGN_ARENAS.findIndex(item=>item.id===state.arenaId)));});$('arenaDescription').textContent=CAMPAIGN_ARENAS.find(a=>a.id===state.arenaId).description;}

      // Board on touchdown before movement can hide the proximity button.
      $('vehicleButton')?.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();toggleVehicle();});
      $('vehicleButton')?.addEventListener('click',e=>{if(e.detail===0)toggleVehicle();});
      $('nightVisionButton').onclick=toggleNightVision;
      $('pausedNvg').onclick=toggleNightVision;$('campaignTime').onchange=()=>setMissionTime($('campaignTime').value);
      $('arenaSelect')?.addEventListener('change',()=>void refreshArenaPreview());
      const loadout=$('loadoutWeapon');
      if(loadout){loadout.replaceChildren();WEAPONS.forEach((weapon,index)=>{const option=document.createElement('option');option.value=String(index);option.textContent=`${weapon.name} · ${weapon.mag} rounds`;loadout.append(option);});loadout.value=String(selectedLoadout);loadout.addEventListener('change',()=>{selectStartingWeapon(Number(loadout.value));loadout.value=String(selectedLoadout);});}
      const station=$('radioStation'),musicVolume=$('radioVolume');
      if(station){station.replaceChildren();for(const id of radioStations){const option=document.createElement('option');option.value=id;option.textContent=radioNames[id];station.append(option);}station.value=radioStation;station.addEventListener('change',()=>selectRadioStation(station.value,{settings:true}));}
      updateRadioLabel();
      $('radioPrevious')?.addEventListener('click',()=>cycleRadioStation(-1));
      $('radioNext')?.addEventListener('click',()=>cycleRadioStation(1));
      $('radioPlay')?.addEventListener('click',tuneLiveRadio);
      if(musicVolume){musicVolume.value=String(radioVolume*100);musicVolume.addEventListener('input',()=>{radioVolume=Number(musicVolume.value)/100;try{localStorage.setItem('neon-breach-radio-volume',String(radioVolume));}catch{}liveRadio.setVolume(radioVolume*(state.masterVolume??.28),state.muted);updateRadioLabel();});}
      document.querySelectorAll('[data-goto]').forEach(btn=>{
        btn.addEventListener('click',()=>showMenuScreen(btn.dataset.goto));
      });
      const vol=$('settingVolume');
      if(vol){
        applyMasterVolume(readSavedVolumePercent(),{persist:true,fromUser:false});
        vol.addEventListener('input',()=>{
          applyMasterVolume(vol.value,{persist:true,fromUser:true});
          ensureAudio();
          // Don't play a click when at 0 — would be silent anyway.
          if(Number(vol.value)>0)audio?.uiClick?.('slider');
        });
      }else{
        applyMasterVolume(28,{persist:false});
      }
      const quality=$('settingQuality');
      if(quality){
        try{quality.value=localStorage.getItem('neon-breach-quality')==='low'?'low':'auto';}catch{}
        quality.addEventListener('change',()=>{
          const low=quality.value==='low';
          try{if(low)localStorage.setItem('neon-breach-quality','low');else localStorage.removeItem('neon-breach-quality');}catch{}
          if(window.__NEON_FX__?.force)window.__NEON_FX__.force(low?0:null);
          playUiClick('toggle');
        });
      }
      const callsign=$('settingCallsign');
      if(callsign){
        callsign.value=getCallsign();
        callsign.addEventListener('change',()=>{setCallsign(callsign.value);playUiClick('toggle');showMessage(`Callsign // ${getCallsign()}`);});
        callsign.addEventListener('blur',()=>setCallsign(callsign.value));
      }
      const syncInput=$('settingSyncCode');
      if(syncInput){
        syncInput.value=getSyncCode();
        $('copySyncCode')?.addEventListener('click',async()=>{
          try{await navigator.clipboard.writeText(getSyncCode());showMessage('Transfer code copied');playUiClick('confirm');}
          catch{showMessage(getSyncCode());}
        });
        $('applySyncCode')?.addEventListener('click',()=>{
          const code=setSyncCode(syncInput.value);
          campaignCloud.offline=false;
          playUiClick('confirm');
          showMessage(`Sync code // ${code}`);
          loadCampaignRecords();
        });
      }
      const partyInput=$('settingPartyCode');
      if(partyInput){
        partyInput.value=getPartyCode();
        partyInput.addEventListener('change',()=>{setPartyCode(partyInput.value);loadLeaderboard();playUiClick('toggle');});
        $('createPartyCode')?.addEventListener('click',()=>{
          const code=createPartyCode();
          if(partyInput)partyInput.value=code;
          playUiClick('confirm');
          showMessage(`Party ${code} — share invite link`);
          loadLeaderboard();
        });
        $('leavePartyCode')?.addEventListener('click',()=>{
          setPartyCode('');
          if(partyInput)partyInput.value='';
          playUiClick('back');
          showMessage('Back on world board');
          loadLeaderboard();
        });
      }
      // Operation filter chips on ranks screen
      const filterHost=$('rankOpFilter');
      if(filterHost&&!filterHost.dataset.ready){
        filterHost.dataset.ready='1';
        const makeChip=(label,op)=>{
          const btn=document.createElement('button');
          btn.type='button';btn.textContent=label;btn.dataset.op=op===null?'all':String(op);
          if(op===null)btn.classList.add('active');
          btn.addEventListener('click',()=>{
            leaderboardOpFilter=op;
            filterHost.querySelectorAll('button').forEach(b=>b.classList.toggle('active',b===btn));
            playUiClick('toggle');
            loadLeaderboard();
          });
          filterHost.append(btn);
        };
        makeChip('ALL',null);
        OPERATIONS.forEach((op,i)=>makeChip(op.short||`OP${i+1}`,i));
      }
      const sens=$('settingSens');
      if(sens){
        sens.value=String(Math.round(prefs.lookSens*100));
        const sensLabel=$('sensValue');if(sensLabel)sensLabel.textContent=`${sens.value}%`;
        sens.addEventListener('input',()=>{
          prefs.lookSens=Math.max(.4,Math.min(1.8,Number(sens.value)/100));
          state.lookSens=prefs.lookSens;
          if(sensLabel)sensLabel.textContent=`${sens.value}%`;
          try{localStorage.setItem('neon-breach-sens',String(prefs.lookSens));}catch{}
        });
      }
      const syncToggle=(btn,on,labelOn='On',labelOff='Off')=>{
        if(!btn)return;
        btn.classList.toggle('active',on);
        btn.setAttribute('aria-pressed',String(on));
        btn.textContent=on?labelOn:labelOff;
      };
      const familyBtn=$('familyModeButton');
      syncToggle(familyBtn,prefs.familyMode);
      familyBtn?.addEventListener('click',()=>{
        prefs.familyMode=!prefs.familyMode;state.familyMode=prefs.familyMode;
        try{localStorage.setItem('neon-breach-family',prefs.familyMode?'on':'off');}catch{}
        syncToggle(familyBtn,prefs.familyMode);
        playUiClick('toggle');
        showMessage(prefs.familyMode?'Family mode on — gentler combat':'Family mode off');
      });
      const invertBtn=$('invertYButton');
      syncToggle(invertBtn,prefs.invertY);
      invertBtn?.addEventListener('click',()=>{
        prefs.invertY=!prefs.invertY;state.invertY=prefs.invertY;
        try{localStorage.setItem('neon-breach-invert-y',prefs.invertY?'on':'off');}catch{}
        syncToggle(invertBtn,prefs.invertY);
        playUiClick('toggle');
      });
      bindUiSounds();
      armMenuMotion();
      armClickAndWelcomeGates();
    }

    function armClickAndWelcomeGates(){
      const skip=new URLSearchParams(location.search).has('qa')||new URLSearchParams(location.search).has('nologo');
      const clickGate=$('clickGate'), welcome=$('welcomeGate');
      if(skip){
        clickGate?.classList.add('hidden');
        welcome?.classList.add('hidden');
        prefs.welcomeDone=true;
        return;
      }
      // Always show click gate so browsers unlock audio.
      clickGate?.classList.remove('hidden');
      const enter=()=>{
        ensureAudio();
        audio?.startMenuMusic?.();
        clickGate?.classList.add('hidden');
        clickGate?.removeEventListener('click',enter);
        if(!prefs.welcomeDone)openWelcome();
      };
      clickGate?.addEventListener('click',enter);
      // Keyboard also unlocks
      const keyEnter=e=>{if(clickGate&&!clickGate.classList.contains('hidden')){e.preventDefault();enter();removeEventListener('keydown',keyEnter);}};
      addEventListener('keydown',keyEnter);
    }
    function openWelcome(){
      const welcome=$('welcomeGate');
      if(!welcome){prefs.welcomeDone=true;return;}
      welcome.classList.remove('hidden');
      const input=$('welcomeCallsign');
      if(input){input.value=getCallsign()==='OPERATIVE'?'':getCallsign();if(!input.readOnly)setTimeout(()=>input.focus(),80);}
      let family=prefs.familyMode;
      const fam=$('welcomeFamily'),std=$('welcomeStandard');
      const paint=()=>{fam?.classList.toggle('on',family);std?.classList.toggle('on',!family);};
      paint();
      fam?.addEventListener('click',()=>{family=true;paint();playUiClick('toggle');});
      std?.addEventListener('click',()=>{family=false;paint();playUiClick('toggle');});
      const finish=()=>{
        if(input?.value?.trim())setCallsign(input.value);
        else if(getCallsign()==='OPERATIVE')setCallsign('UNIT07');
        prefs.familyMode=family;state.familyMode=family;
        try{
          localStorage.setItem('neon-breach-family',family?'on':'off');
          localStorage.setItem('neon-breach-welcome','1');
        }catch{}
        prefs.welcomeDone=true;
        const familyBtn=$('familyModeButton');
        if(familyBtn){familyBtn.classList.toggle('active',family);familyBtn.setAttribute('aria-pressed',String(family));familyBtn.textContent=family?'On':'Off';}
        if(family){
          state.difficulty='recruit';
          document.querySelectorAll('[data-difficulty]').forEach(b=>b.classList.toggle('active',b.dataset.difficulty==='recruit'));
        }
        welcome.classList.add('hidden');
        ensureAudio();audio?.startMenuMusic?.();
        playUiClick('confirm');
        showMessage(family?`Welcome ${getCallsign()} · Family mode`:`Welcome ${getCallsign()}`);
      };
      $('welcomeGo')?.addEventListener('click',finish);
      input?.addEventListener('keydown',e=>{if(e.key==='Enter')finish();});
    }

    // Light parallax on menu motion layer (disabled if reduced-motion).
    function armMenuMotion(){
      if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
      const layer=$('menuMotion');
      if(!layer)return;
      let mx=0,my=0,tx=0,ty=0,raf=0;
      const tick=()=>{
        mx+=(tx-mx)*.06;my+=(ty-my)*.06;
        layer.style.transform=`translate3d(${mx*12}px,${my*10}px,0)`;
        raf=requestAnimationFrame(tick);
      };
      raf=requestAnimationFrame(tick);
      addEventListener('pointermove',e=>{
        if(state.mode!=='menu')return;
        tx=(e.clientX/Math.max(1,innerWidth)-.5)*2;
        ty=(e.clientY/Math.max(1,innerHeight)-.5)*2;
      },{passive:true});
      // Pause parallax off-menu to save a few cycles.
      const stop=()=>{if(state.mode!=='menu'){tx=0;ty=0;}};
      setInterval(stop,800);
    }

    // Click / hover SFX for menu + pause / results buttons.
    function bindUiSounds(){
      let lastHover=null,hoverCooldown=0;
      document.addEventListener('click',e=>{
        const el=e.target.closest?.('button, .op-card, select');
        if(!el)return;
        // Menu, pause/results modal, and in-HUD mute only — not touch combat pads.
        if(!el.closest('#menuRoot, #modalScreen, #webglErrorScreen'))return;
        if(el.dataset.uiPadClick==='1')return; // already played from pad confirm
        playUiClick(el);
      },true);
      document.addEventListener('pointerover',e=>{
        if(state.mode!=='menu'&&state.mode!=='paused'&&state.mode!=='victory'&&state.mode!=='gameover')return;
        const el=e.target.closest?.('button, .op-card, select, input[type=range]');
        if(!el||!el.closest('#menuRoot, #modalScreen'))return;
        if(el===lastHover)return;
        const now=performance.now();
        if(now-hoverCooldown<40)return;
        hoverCooldown=now;lastHover=el;
        ensureAudio();audio?.uiHover?.();
      },true);
      document.addEventListener('pointerout',e=>{
        const el=e.target.closest?.('button, .op-card, select, input[type=range]');
        if(el&&el===lastHover)lastHover=null;
      },true);
    }
    function runBootSplash(){
      const splash=$('bootSplash'),menu=$('menuRoot');
      // Skip splash in automated QA so smoke tests stay fast.
      const skip=new URLSearchParams(location.search).has('qa')||new URLSearchParams(location.search).has('nologo');
      const openMenu=()=>{
        splash?.classList.add('hide');
        menu?.classList.remove('hidden');
        showMenuScreen('screenMain');
        setTimeout(()=>splash?.remove(),600);
      };
      if(!splash||skip){splash?.remove();menu?.classList.remove('hidden');showMenuScreen('screenMain');return;}
      setTimeout(openMenu,1800);
    }

    // Browsers block audio until a gesture — unlock + start menu music on first input.
    function armMenuMusicOnGesture(){
      const start=()=>{
        if(state.mode!=='menu'&&state.mode!=='paused'&&state.mode!=='victory'&&state.mode!=='gameover')return;
        // Un-mute if the only problem was a suspended context / zeroed gain.
        ensureAudio();
        if(state.muted){
          // Don't auto-unmute deliberate mute (◉/○ button) — only heal gain.
        }else if((state.masterVolume??0)<=0){
          applyMasterVolume(28,{persist:true,fromUser:false});
        }
        if(state.mode==='menu')audio?.startMenuMusic?.();
        removeEventListener('pointerdown',start);
        removeEventListener('keydown',start);
      };
      addEventListener('pointerdown',start,{once:false});
      addEventListener('keydown',start,{once:false});
    }

    function clearDaily(){state.daily=null;renderDailyPanel();}
    function engageDaily(){
      const mod=dailyModifier();
      state.daily=mod;
      if(mod.rules?.forceNight||mod.rules?.stalkerBoost)setMissionTime('night',false);
      if(mod.rules?.stalkerBoost)setOperation(1,false);
      showMessage(`DAILY // ${mod.label}`);
      renderDailyPanel();
    }
    function renderDailyPanel(){
      const mod=state.daily||dailyModifier();
      const title=$('dailyTitle'),desc=$('dailyDesc');
      if(title)title.textContent=state.daily?`ACTIVE // ${mod.label}`:`TODAY // ${mod.label}`;
      if(desc)desc.textContent=`${mod.desc} · seed ${mod.seed}`;
      const btn=$('dailyButton');if(btn){btn.textContent=state.daily?'CLEAR DAILY':'RUN DAILY CHALLENGE';btn.classList.toggle('active',!!state.daily);}
    }

    function setMissionTime(time,persist=true){
      const selected=MISSION_CONDITIONS[time]?time:'day',condition=MISSION_CONDITIONS[selected];state.timeOfDay=selected;const menuRoot=$('menuRoot');if(menuRoot)menuRoot.dataset.time=selected;
      document.querySelectorAll('[data-time]').forEach(button=>button.classList.toggle('active',button.dataset.time===selected));$('missionClock').textContent=condition.clock;$('missionCondition').textContent=condition.condition;$('missionBriefText').textContent=condition.brief;
      if(persist){try{localStorage.setItem('neon-breach-time',selected);}catch{}}
      updateMissionOptionsSummary();
      arenaPreview?.setTime(selected);
    }
    function updateMissionOptionsSummary(){const summary=$('missionOptionsSummary');if(summary)summary.textContent='Daily challenge · Optional modifiers';}

    function setAutoLock(enabled,persist=true,announce=true){
      state.autoLock=!!enabled;if(!state.autoLock)state.lockTarget=null;const menuButton=$('autoLockButton'),touchButton=$('lockButton'),badge=$('lockModeBadge');
      if(menuButton){menuButton.classList.toggle('active',state.autoLock);menuButton.setAttribute('aria-pressed',String(state.autoLock));menuButton.textContent=state.autoLock?'On':'Off';}
      if(touchButton){touchButton.classList.toggle('active',state.autoLock);touchButton.setAttribute('aria-pressed',String(state.autoLock));touchButton.innerHTML=`AIM<br>${state.autoLock?'ON':'OFF'}`;}
      if(badge){badge.classList.toggle('active',state.autoLock);badge.textContent=state.autoLock?'AIM ASSIST ON':'AIM ASSIST OFF';}
      if(persist){try{localStorage.setItem('neon-breach-auto-lock',state.autoLock?'on':'off');}catch{}}
      if(announce&&state.mode==='playing'){showMessage(state.autoLock?'Aim assist on':'Aim assist off');rumble(.12,.2,55);}
    }
    function toggleAutoLock(){setAutoLock(!state.autoLock);}

    function setGore(enabled,persist=true){
      state.gore=!!enabled;const button=$('goreButton');if(button){button.classList.toggle('active',state.gore);button.setAttribute('aria-pressed',String(state.gore));button.textContent=state.gore?'On':'Off';}
      if(!state.gore){state.bloodDecals=[];state.particles=state.particles.filter(p=>p.color!=='#6f0711'&&p.color!=='#d62936');}
      if(persist){try{localStorage.setItem('neon-breach-gore',state.gore?'on':'off');}catch{}}
    }
    function toggleGore(){setGore(!state.gore);if(state.mode==='playing')showMessage(state.gore?'Combat effects on':'Combat effects off');}

    function ensureAudio(){
      if(!audio) audio=new AudioSystem(()=>state.muted);
      audio?.preloadVoices?.(['breach-inbound','sector-clear','mission-complete','hvt-down','vehicle-lost','game-over','victory']);
      // Browsers suspend AudioContext until a user gesture — always try to wake it.
      try{audio.resume?.();}catch{}
      let base=state.masterVolume;
      if(base==null||!Number.isFinite(base))base=window.__NEON_VOLUME__;
      if(base==null||!Number.isFinite(base)||base<0)base=.28;
      // If gain was accidentally zeroed without mute, heal it.
      if(!state.muted&&base<=0){
        base=applyMasterVolume(28,{persist:true,fromUser:false});
      }
      state.masterVolume=base;
      window.__NEON_VOLUME__=base;
      if(audio.master)audio.master.gain.value=state.muted?0:Math.max(0.0001,Math.min(1,base));
      if(audio.musicGain){audio.musicGain.gain.cancelScheduledValues(audio.ctx.currentTime);audio.musicGain.gain.value=0;}
      return audio;
    }

    let pending3DStart=false,resolveWorldReady;
    const worldReadyPromise=new Promise(resolve=>{resolveWorldReady=resolve;});
    function startGame(saved=null) {
      if(accountCheckPending){accountInitialization.then(()=>startGame(saved));return;}
      if(!accountUser()){showAccountGate();return;}
      if(!compatibilityMode&&!state.threeReady){
        ensureAudio();$('deployButton').disabled=true;
        if(!pending3DStart){pending3DStart=true;worldReadyPromise.then(()=>{if(!pending3DStart)return;pending3DStart=false;$('deployButton').disabled=false;startGame(saved);});}
        return;
      }
      $('guestPostScore')?.classList.add('hidden');
      ensureAudio();
      audio?.stopMenuMusic?.();
      audio?.startHum?.();
      if(saved){state.difficulty=DIFFICULTIES[saved.difficulty]?saved.difficulty:state.difficulty;setMissionTime(saved.time_of_day||state.timeOfDay,false);document.querySelectorAll('[data-difficulty]').forEach(button=>button.classList.toggle('active',button.dataset.difficulty===state.difficulty));setOperation(Math.max(0,Math.min(OPERATIONS.length-1,Number(saved.operation||0))),false);}
      const rules=opRules();
      if(!saved&&rules.forceTime)setMissionTime(rules.forceTime,false);
      if(!saved&&state.daily?.rules?.forceNight)setMissionTime('night',false);
      if(saved){const id=saved.arena||'city-gate';state.arenaId=CAMPAIGN_ARENAS.some(a=>a.id===id)?id:'city-gate';if($('arenaSelect'))$('arenaSelect').value=state.arenaId;}
      applyOperationLayout(currentOp().id,state.arenaId);resetKnockedCovers();state.layoutVersion++;
      const city=createCityLife(state.arenaId,(x,y)=>canMove(x,y,.25)&&!coverAt(x,y),CAR_SPAWNS);state.civilians=city.civilians;state.gunShop=city.shop;
      state.nightVision=false;$('nightVisionButton').textContent='NVG OFF';$('nightVisionButton').setAttribute('aria-pressed','false');
      state.activeOperation=arenaOperation(OPERATIONS[state.operation],state.arenaId);
      document.querySelector('.brand-lockup span').textContent=currentOp().location||(currentOp().id==='black-friday'?'PHILADELPHIA · DEPARTMENT STORE DISTRICT':`ABUJA · ${CAMPAIGN_ARENAS.find(a=>a.id===state.arenaId).name.toUpperCase()}`);
      const stages=missionStages();
      const resumeStage=saved?Math.max(0,Math.min(stages.length-1,Number(saved.wave||1)-1)):0;
      resetPlayer();
      if(currentOp().spawn){[player.x,player.y]=currentOp().spawn;player.dir=-Math.PI/2;}
      if(!saved&&weaponUnlocked(selectedLoadout))equipWeapon(selectedLoadout,true);
      // Family mode: thicker vitals so younger / casual players get a fairer run.
      if(state.familyMode&&!saved){
        player.maxHealth=130;player.health=130;
        player.maxShield=70;player.shield=70;
        player.maxArmor=120;player.armor=120;
        if(!state.autoLock)setAutoLock(true,false,false);
      }
      if(!saved&&state.daily?.rules?.weaponLock!=null)equipWeapon(state.daily.rules.weaponLock,true);
      const vehicleHp=perkUnlocked('hull')?perkApply('hull').vehicleHp:100;Object.assign(state,{mode:'playing',wave:resumeStage+1,wavePhase:'mission',waveTimer:0,pending:[],spawnTimer:0,initialWaveCount:1,enemies:[],projectiles:[],pickups:[],particles:[],tracers:[],corpses:[],bloodDecals:[],brokenGlass:new Set(),cars:(currentOp().vehicles||(currentOp().id==='black-friday'?[{x:24,y:33,dir:-Math.PI/2,color:'#263a48',kind:'taxi',name:'DISTRICT SEDAN'},{x:20,y:24,dir:0,color:'#8c2924',kind:'taxi',name:'PARKED SEDAN'},{x:40,y:24,dir:Math.PI,color:'#c2aa7a',kind:'taxi',name:'DISTRICT SEDAN'},{x:24,y:6,dir:Math.PI/2,color:'#374e62',kind:'bus',name:'CITY BUS'}]:CAR_SPAWNS)).map((car,index)=>({...car,index,occupied:false,speed:0,hp:vehicleIntegrity(car.kind,vehicleHp),maxHp:vehicleIntegrity(car.kind,vehicleHp),boost:100,engineTimer:0,steer:0,groundOffset:0})),totalTime:saved?Number(saved.elapsed_seconds||0):0,announcementTimer:0,messageTimer:0,screenShake:0,muzzle:0,melee:0,musicTimer:.2,musicStep:0,slowMo:0,hitStop:0,eliteSpawned:false,objective:stages[resumeStage].objective,objectiveTarget:[...stages[resumeStage].target],missionStage:resumeStage,missionHold:stages[resumeStage].hold||22,missionSpawnStep:0,missionProgress:0,commsTimer:0,commander:null,extractionArmed:false,tutorialStep:saved?99:0,threatPulse:0,takedowns:saved?Number(saved.takedowns||0):0,roadkills:saved?Number(saved.roadkills||0):0,shieldFlash:0,armorFlash:0,squadAlert:0,lockTarget:null,destroyNodes:[],finisherCam:null,comboPeak:1,damageTaken:0,lastMedals:[]});
      if(saved){player.health=Math.max(1,Number(saved.health||100));player.shield=Math.max(0,Number(saved.shield??50));player.armor=Math.max(0,Number(saved.armor??100));player.score=Number(saved.score||0);player.kills=Number(saved.kills||0);player.shots=Number(saved.shots||0);player.hits=Number(saved.hits||0);equipWeapon(Number(saved.weapon_index||0),true);campaignCloud.id=Number(saved.id);}else campaignCloud.id=null;
      applyPerks(!saved);
      clearMenuFocus();
      $('menuRoot')?.classList.add('hidden'); $('modalScreen').classList.add('hidden'); $('hud').classList.remove('hidden');
      if(coarsePointer)$('touchControls').classList.remove('hidden'); else{pointerWanted=true;requestLock();showMessage('WASD move · click to look');}
      badgeRunId=`campaign:${Date.now().toString(36)}:${Math.random().toString(36).slice(2)}`;
      const restored=saved?.checkpoint?.world?.objective===stages[resumeStage].objective&&restoreCheckpoint(saved.checkpoint,state,player,{owner:accountUser()?.id,width:MAP_W,height:MAP_H,enemyTypes:ENEMY_TYPES,weaponCount:WEAPONS.length,stageCount:stages.length});
      if(window.__NEON_QA__)state.qaResumeInfo={hasCheckpoint:!!saved?.checkpoint,restored:!!restored,stage:saved?.checkpoint?.world?.missionStage??null};
      if(restored){updateNightVision();showMessage('EXACT LOCAL RESUME · POSITION AND WORLD RESTORED');}
      else{beginOperation(resumeStage,!!saved);maybeStageVehicle(resumeStage);if(saved)showMessage('OLDER SAVE · RESUMED AT PHASE CHECKPOINT');}
      startGameplayRadio();updateHUD();campaignCloud.saveTimer=12;saveCampaign('active',true);
      if(!saved)sendTelemetry('op_start',{operation:state.operation});
    }

    function maybeStageVehicle(stage){
      const rules=opRules();
      if(missionStages()[stage]?.type!=='extract'||rules.vehicleStage!==stage)return;
      const car=state.cars.find(c=>!c.destroyed&&!c.occupied)||state.cars[0];
      if(!car)return;
        const target=state.objectiveTarget||[11.5,6.5];
      car.x=target[0]+1.2;car.y=target[1];car.dir=Math.PI/2;car.hp=car.maxHp;car.destroyed=false;
      showComms('ARES COMMAND','Interceptor staged for this phase. Board with E or hold □ — armor denser on the ground.',4.5);
      showMessage('ARES INTERCEPTOR STAGED // VEHICLE PHASE');
    }

    // Pointer lock is for mouse-look only. Losing lock must NOT pause the sim —
    // that made WASD feel broken when the browser denied lock or the user hit Esc.
    let pointerWanted=false,pointerHeld=false,freeLook=false,primaryLook=false,freeLookLast=null;
    function releaseDragLook(){primaryLook=false;freeLook=false;freeLookLast=null;input.aim=false;}
    function pointerCaptureFailed(){pointerWanted=false;if(state.mode==='playing')showMessage('DRAG VIEW TO LOOK · SHIFT TO FIRE · CLICK TO RETRY MOUSE CAPTURE');}
    function requestLock(){
      if(coarsePointer||document.pointerLockElement===canvas)return;
      pointerWanted=true;
      try{if(!canvas.requestPointerLock){pointerCaptureFailed();return;}const req=canvas.requestPointerLock();req?.catch?.(pointerCaptureFailed);}catch{pointerCaptureFailed();}
    }
    let storedRadioStations=[];try{storedRadioStations=cachedStations(localStorage);}catch{}
    const liveRadio=new VehicleRadio({stations:storedRadioStations,onChange:()=>updateRadioLabel()});
    // Retain the same HTMLAudioElement across stations/vehicles. Browser media
    // permission is per element (not inherited from the game's AudioContext).
    const primeRadio=event=>{if(!event.isTrusted)return;if(liveRadio.state==='blocked'&&player.carIndex>=0&&state.mode==='playing')startGameplayRadio();else liveRadio.prime();};
    // Phones grant media permission on finger lift (pointerup/touchend/click), not on press.
    for(const type of ['pointerdown','pointerup','touchend','click','keydown'])addEventListener(type,primeRadio,{capture:true});
    let radioStations=['off',...liveRadio.stations.map(station=>station.id)];
    let radioNames=Object.fromEntries([['off','Radio off'],...liveRadio.stations.map(station=>[station.id,station.name])]);
    let radioDiscovering=false,radioSessionOff=false;
    async function tuneLiveRadio(){
      if(player.carIndex<0||state.mode!=='playing'||radioDiscovering)return;
      radioSessionOff=false; // An explicit Tune gesture can restart radio after Off.
      if(!liveRadio.stations.length){
        radioDiscovering=true;updateRadioLabel();let storage;try{storage=localStorage;}catch{}
        const stations=await discoverStations({storage});radioDiscovering=false;
        if(radioSessionOff||player.carIndex<0||state.mode!=='playing'){updateRadioLabel();return;}
        liveRadio.stations=stations;radioStations=['off',...stations.map(s=>s.id)];radioNames=Object.fromEntries([['off','Radio off'],...stations.map(s=>[s.id,s.name])]);
        const picker=$('radioStation');picker.replaceChildren();for(const id of radioStations){const option=document.createElement('option');option.value=id;option.textContent=radioNames[id];picker.append(option);}
        if(stations.length&&!stations.some(s=>s.id===radioStation))radioStation=stations[0].id;
        if(!stations.length){updateRadioLabel();showMessage('RADIO DIRECTORY UNAVAILABLE · TAP TUNE TO RETRY');return;}
      }
      if(radioStation==='off'&&liveRadio.stations.length)radioStation=liveRadio.stations[0].id;
      // Playback gate is rechecked after metadata loading: never play on foot.
      selectRadioStation(radioStation);updateRadioLabel();
    }
    // First drive with no saved stations: discover and start one, unless the player chose Off.
    function autoTuneRadio(){let choice=null;try{choice=localStorage.getItem('neon-breach-live-radio');}catch{}if(choice!=='off'&&!radioSessionOff&&(!liveRadio.stations.length||radioStation==='off')&&!radioDiscovering)void tuneLiveRadio();}
    function updateRadioLabel(){
      const car=state.cars?.[player.carIndex],visible=!!car&&state.mode==='playing',status=liveRadio.status();
      $('gameRadio').hidden=!visible;document.body.classList.toggle('in-vehicle',!!car);
      $('gameRadioContext').textContent=activeGamepad?'RADIO · ↑ PLAY · ← → STATION · ↓ OFF · L1/R1 VOLUME':coarsePointer?'LIVE VEHICLE RADIO':'LIVE RADIO · N: TUNE / NEXT';
      $('jetButton').textContent=car?'BOOST':'JET';$('jetButton').setAttribute('aria-label',car?'Hold for vehicle boost':'Hold to jump and fly');
      const labels={unconfigured:'Tune Nigerian radio',connecting:'Connecting…',buffering:'Buffering…',blocked:activeGamepad?'Press Enter once to enable audio · ↑ retry':'Press play to enable audio',unavailable:'Stream unavailable'};
      $('gameRadioStation').textContent=radioDiscovering?'Finding stations…':state.muted?'Sound muted':radioVolume===0?'Radio volume 0':labels[status.state]||radioNames[radioStation]||'Tune Nigerian radio';
      const credit=$('radioCredit'),station=liveRadio.stations.find(s=>s.id===radioStation);credit.hidden=!station?.homepage;credit.href=station?.homepage||'https://www.radio-browser.info/';credit.textContent=station?'Station website':'Station website';
      if($('radioStation'))$('radioStation').value=radioStation;
      $('radioPrevious').disabled=$('radioNext').disabled=liveRadio.stations.length===0;
      $('radioPrevious').hidden=$('radioNext').hidden=liveRadio.stations.length===0;
      $('radioPlay').disabled=radioDiscovering;$('radioPlay').hidden=status.configured&&!['off','blocked','unavailable'].includes(status.state);$('radioPlay').textContent=status.configured?'▶':'Tune';$('radioPlay').setAttribute('aria-label',status.configured?'Play selected live station':'Discover Nigerian live radio stations');
      $('gameRadio').setAttribute('aria-label',car?`${car.name} live radio controls`:'Vehicle live radio controls');
    }
    // Off from in-car controls lasts for this session; only the Settings picker remembers Off across visits.
    function selectRadioStation(station,{settings=false}={}){if(!radioStations.includes(station))return;radioStation=station;radioSessionOff=station==='off'&&!settings;try{if(station!=='off'||settings)localStorage.setItem('neon-breach-live-radio',station);}catch{}startGameplayRadio();}
    function changeRadioVolume(delta){radioVolume=Math.round(Math.max(0,Math.min(1,radioVolume+delta))*100)/100;try{localStorage.setItem('neon-breach-radio-volume',String(radioVolume));}catch{}$('radioVolume').value=String(radioVolume*100);liveRadio.setVolume(radioVolume*(state.masterVolume??.28),state.muted);updateRadioLabel();showMessage(`RADIO VOLUME ${Math.round(radioVolume*100)}%`);}
    function cycleRadioStation(direction){if(player.carIndex<0||state.mode!=='playing')return;if(!liveRadio.stations.length){void tuneLiveRadio();return;}selectRadioStation(radioStations[(radioStations.indexOf(radioStation)+direction+radioStations.length)%radioStations.length]);}
    async function switchScreenMode(){
      if(document.fullscreenElement){try{screen.orientation?.unlock?.();await document.exitFullscreen();}catch{}return;}
      const result=await requestLandscape(document,screen.orientation);
      if($('screenModeStatus'))$('screenModeStatus').textContent=result.message;
      if(state.mode==='playing')showMessage(result.locked?'LANDSCAPE FULLSCREEN · SCREEN TO EXIT':'ROTATE PHONE SIDEWAYS · DISABLE DEVICE ROTATION LOCK IF NEEDED');
    }
    function startGameplayRadio(){audio?.stopRadio();liveRadio.start({inVehicle:player.carIndex>=0,playing:state.mode==='playing',station:radioStation,volume:radioVolume*(state.masterVolume??.28),muted:state.muted});updateRadioLabel();}
    function pauseGame(){
      audio?.jetThrust?.(false);player.wasJetting=false;
      if(state.mode!=='playing')return;
      $('gunShopPanel').hidden=true;
      $('campaignTime').value=state.timeOfDay;$('campaignViewOptions').open=false;
      pointerWanted=false;saveCampaign('active',true);state.mode='paused';audio?.stopRadio();liveRadio.stop();updateRadioLabel();$('touchExtras').hidden=true;$('touchMoreButton').setAttribute('aria-expanded','false');
      resetTouchInputs();for(const key of Object.keys(input))input[key]=typeof input[key]==='number'?0:false;moveAxis.x=moveAxis.y=controllerAxis.x=controllerAxis.y=0;
      input.fire=input.shiftFire=input.pointerFire=input.aim=input.jump=false;
      releaseDragLook();document.exitPointerLock?.();
      $('modalScreen').classList.remove('debrief','mission-won');$('campaignViewOptions').hidden=false;$('quitButton').textContent='Main menu';
      $('modalEyebrow').textContent='PAUSED';$('modalTitle').textContent='Paused';
      $('modalText').textContent=campaignCloud.active?.persisted?'Position and world saved on this device. Resume here or choose Continue after returning.':'Local saving is unavailable. Keep this tab open to preserve this run.';
      const stage=missionStages()[state.missionStage];$('pausedMission').hidden=!stage;$('pausedMission').open=false;
      if(stage){$('pausedObjective').textContent=state.objective;$('pausedTactic').textContent=missionTactic(stage);}
      $('resultGrid').classList.add('hidden');$('resultRank')?.classList.remove('show');
      for(const id of ['shareScoreButton','downloadScoreButton','resultPublishStatus'])$(id)?.classList.add('hidden');
      $('resumeButton').textContent='Resume';$('quitButton').classList.remove('hidden');
      $('modalScreen').classList.remove('hidden');$('touchControls').classList.add('hidden');
      menuFocusIndex=0;requestAnimationFrame(()=>{$('menuRoot').scrollTop=0;refreshMenuFocus(false);});
    }
    function resumeGame(){ if(state.mode!=='paused')return;state.mode='playing';startGameplayRadio();$('modalScreen').classList.add('hidden');clearMenuFocus();if(coarsePointer)$('touchControls').classList.remove('hidden');else{pointerWanted=true;requestLock();showMessage('WASD move · click to look');}state.lastTime=performance.now(); }
    function returnToTitle(){
      if(state.mode==='playing'||state.mode==='paused')saveCampaign('active',true);
      state.mode='menu';audio?.stopRadio();liveRadio.stop();updateRadioLabel();document.exitPointerLock?.();
      $('modalScreen').classList.add('hidden');$('hud').classList.add('hidden');$('touchControls').classList.add('hidden');
      $('menuRoot')?.classList.remove('hidden');showMenuScreen('screenMain');
      $('shieldFx').style.opacity='0';$('armorFx').style.opacity='0';$('damageFlash').style.opacity='0';
      input.fire=input.shiftFire=input.pointerFire=input.aim=input.jump=false;
      updateNightVision();loadCampaignRecords();
      ensureAudio();audio?.stopHum?.();audio?.startMenuMusic?.();
    }

    function nextCampaignChapter(){
      if(currentOp().id==='black-friday')return {operation:4,arena:state.arenaId};
      if(currentOp().environment||state.arenaId==='freezing-fog')return null;
      if(state.arenaId==='city-gate')return {operation:1,arena:'millennium-park'};
      if(state.arenaId==='millennium-park')return {operation:2,arena:'jabi-lake'};
      return null;
    }

    function endGame(victory=false){
      if(state.mode==='victory'||state.mode==='gameover')return;
      audio?.jetThrust?.(false);player.wasJetting=false;
      $('pausedMission').hidden=true;
      audio?.stopRadio();liveRadio.stop();$('gameRadio').hidden=true;
      audio?.say(victory?'victory':'game-over',true);
      state.mode=victory?'victory':'gameover';player.alive=false;state.finisherCam=null;input.fire=input.shiftFire=input.pointerFire=input.aim=input.jump=false;document.exitPointerLock?.();$('touchControls').classList.add('hidden');updateNightVision();
      const op=currentOp();
      $('modalScreen').classList.add('debrief');$('modalScreen').classList.toggle('mission-won',victory);$('campaignViewOptions').hidden=true;$('quitButton').textContent='Choose mission';
      $('modalEyebrow').textContent=victory?'MISSION COMPLETE':'KIA';$('modalTitle').textContent=victory?`${op.name}`:'Failed';
      const accuracyRatio=player.shots?player.hits/player.shots:0,accuracy=Math.round(accuracyRatio*100),minutes=Math.floor(state.totalTime/60),seconds=Math.floor(state.totalTime%60);
      let finalScore=player.score;
      if(victory&&state.daily?.rules?.speedBonus&&state.totalTime<420){const bonus=Math.round(finalScore*.12);finalScore+=bonus;player.score=finalScore;}
      const isBest=saveBestScore(finalScore);
      const badge=recordBadgeRun(interfaceStorage,accountUser()?.id,{id:badgeRunId,seconds:state.totalTime,kills:player.kills,score:finalScore,shots:player.shots,hits:player.hits,victory});
      renderBadge($('resultBadge'),interfaceStorage,accountUser()?.id,badge);refreshBadges();
      const medals=evaluateMedals({
        victory, healthPct:player.health/player.maxHealth, accuracy:accuracyRatio, comboPeak:state.comboPeak,
        roadkills:state.roadkills, totalTime:state.totalTime, takedowns:state.takedowns, damageTaken:state.damageTaken
      });
      state.lastMedals=medals;
      try{
        const key='neon-breach-medals';
        const prev=JSON.parse(localStorage.getItem(key)||'{}');
        for(const m of medals)prev[m.id]=(prev[m.id]||0)+1;
        localStorage.setItem(key,JSON.stringify(prev));
        if(state.daily)localStorage.setItem(`neon-breach-daily-${state.daily.seed}`,JSON.stringify({score:finalScore,victory,medals:medals.map(m=>m.id)}));
      }catch{}
      const medalText=medals.length?` Medals: ${medals.map(m=>m.name).join(', ')}.`:'';
      const failNudge=!victory?(state.familyMode?' Try again — Family mode keeps you in the fight.':' Tip: switch to Recruit or turn on Family mode in Settings.'):'';
      $('modalText').textContent=victory?`${op.debriefVictory}${isBest?' New personal best!':''}`:`${getCallsign()} was lost during ${missionStages()[state.missionStage]?.title||op.name}.${isBest?' Still a new personal best on the board.':''}${medalText}${failNudge}`;
      const grade=gradeRun({victory,accuracy,shots:player.shots,health:player.health,totalTime:state.totalTime,kills:player.kills,medals:medals.length});$('resultScore').textContent=finalScore.toLocaleString();$('resultKills').textContent=player.kills;$('resultAccuracy').textContent=player.shots?`${accuracy}%`:'—';$('resultTime').textContent=`${minutes}:${String(seconds).padStart(2,'0')}`;$('resultGrade').textContent=grade;
      const medalRow=$('resultMedals');if(medalRow){medalRow.textContent=medals.length?medals.map(m=>m.name).join(' · '):'NO MEDALS';medalRow.parentElement?.classList.toggle('hidden',false);}
      $('resultGrid').classList.remove('hidden');$('resumeButton').textContent=victory&&nextCampaignChapter()?'Next chapter':'Play again';$('quitButton').classList.remove('hidden');
      const shareBtn=$('shareScoreButton');
      if(shareBtn){shareBtn.classList.remove('hidden');shareBtn.dataset.score=String(finalScore);shareBtn.dataset.grade=grade;shareBtn.dataset.victory=victory?'1':'0';shareBtn.dataset.kills=String(player.kills);}
      const rankEl=$('resultRank');if(rankEl){rankEl.classList.remove('show');rankEl.innerHTML='';}
      $('modalScreen').classList.remove('hidden');saveCampaign(victory?'victory':'failed',true);
      renderMedalCollection();
      // Party board — local + LAN host, no login required. Then celebrate rank.
      sendTelemetry(victory?'op_victory':'op_failed',{operation:state.operation});
      submitPartyScore({
        score:finalScore,kills:player.kills,grade,victory,
        operation:state.operation,difficulty:state.difficulty,time_of_day:state.timeOfDay,
        elapsed_seconds:Math.floor(state.totalTime)
      }).then(rank=>{
        if(!rank||!rankEl)return;
        state.lastPartyRank=rank;
        const medal=rank===1?'🥇':rank===2?'🥈':rank===3?'🥉':'◆';
        rankEl.replaceChildren();
        rankEl.append(document.createTextNode(`${state.lastScoreSource||'DEVICE'} BOARD${rank<=3?' PODIUM':''}`));
        const rankTitle=document.createElement('b');rankTitle.textContent=`${medal} RANK #${rank}`;
        rankEl.append(rankTitle,document.createTextNode(getCallsign()));
        rankEl.classList.add('show');
        if(shareBtn)shareBtn.dataset.rank=String(rank);
        if(rank<=3)showMessage(`Podium! ${state.lastScoreSource||'Device'} rank #${rank}`);
      });
      menuFocusIndex=0;requestAnimationFrame(()=>refreshMenuFocus(true));
    }

    function showComms(speaker,text,duration=4.4){const panel=$('missionComms');panel.querySelector('b').textContent=speaker;panel.querySelector('span').textContent=text;panel.classList.add('show');state.commsTimer=duration;}

    function spawnStorySquad(entries,incoming=false){
      let live=state.enemies.filter(e=>!e.dead).length;
      for(const [type,x,y,options] of entries){
        if(live>=MAX_LIVE_ENEMIES&&!options?.commander)continue;
        const point=incoming?reinforcementEntry([[x,y],...DISTRICT_SPAWNS,...spawns],player,state.enemies,(px,py)=>canMove(px,py,.34)&&!carBlocked(px,py,.34),(px,py)=>lineOfSight(player.x,player.y,px,py,player.z)):separatedSpawn([x,y],state.enemies.filter(e=>!e.dead));
        if(!point)continue;
        spawnEnemy(type,point,{...options,incoming});live++;
        if(state.daily?.rules?.stalkerBoost&&type!=='stalker'&&live<MAX_LIVE_ENEMIES){const extra=incoming?reinforcementEntry([[point[0]+3,point[1]-3],...DISTRICT_SPAWNS,...spawns],player,state.enemies,(px,py)=>canMove(px,py,.34)&&!carBlocked(px,py,.34),(px,py)=>lineOfSight(player.x,player.y,px,py,player.z)):separatedSpawn([point[0]+3,point[1]-3],state.enemies.filter(e=>!e.dead));if(extra){spawnEnemy('stalker',extra,{incoming});live++;}}
      }
      state.initialWaveCount=Math.max(1,state.enemies.length);
    }

    function currentOp(){return state.activeOperation||OPERATIONS[state.operation]||OPERATIONS[0];}
    function missionStages(){return currentOp().stages;}

    function spawnMissionSquad(def){
      if(!def.squad?.length)return;
      const first=state.enemies.length;
      spawnStorySquad([...def.squad,...encounterExtras(def.squad)]);
      if(def.clearBeforeUse){
        for(const enemy of state.enemies.slice(first))enemy.objectiveGuard=def.objective;
      }
      if(def.type==='hvt')state.commander=state.enemies.find(e=>e.commander)||null;
    }

    function armDestroyNodes(def){
      state.destroyNodes=(def.nodes||[]).map((node,index)=>({
        id:index,x:node.x,y:node.y,hp:node.hp||90,maxHp:node.hp||90,dead:false
      }));
    }

    function nearestLiveNode(){
      let best=null,bestDist=Infinity;
      for(const node of state.destroyNodes){if(node.dead)continue;const dist=Math.hypot(node.x-player.x,node.y-player.y);if(dist<bestDist){best=node;bestDist=dist;}}
      return best;
    }

    function damageDestroyNode(node,amount){
      if(!node||node.dead)return false;
      node.hp=Math.max(0,node.hp-amount);
      spawnHitParticles(node.x,node.y,'#7fd0ff');
      state.screenShake=Math.max(state.screenShake,.35);
      if(node.hp>0){showMessage(`RELAY ${node.id+1} // ${Math.ceil(node.hp)}% INTEGRITY`);return false;}
      node.dead=true;spawnDeathParticles(node.x,node.y,'#31f5db');audio?.elite();rumble(.45,.7,120);
      const remaining=state.destroyNodes.filter(n=>!n.dead).length;
      showAnnouncement('RELAY DOWN',remaining?`${remaining} RELAY${remaining===1?'':'S'} REMAINING`:'ALL RELAYS OFFLINE',1.4);
      return true;
    }

    function fireBossAbility(boss,ability){
      if(!boss||!ability)return;
      boss.activeAbility=ability;
      if(ability==='shockwave'){
        const dist=Math.hypot(player.x-boss.x,player.y-boss.y);
        if(dist<4.2&&player.carIndex<0){
          const angle=Math.atan2(player.y-boss.y,player.x-boss.x),push=Math.min(1.15,4.2-dist)*.55;
          const nx=player.x+Math.cos(angle)*push,ny=player.y+Math.sin(angle)*push;
          if(canMovePlayer(nx,ny,.24)){player.x=nx;player.y=ny;}
          damagePlayer(12+Math.max(0,3.2-dist)*4);state.screenShake=1;showMessage('VOSS SHOCKWAVE // BREAK DISTANCE');
        }else showMessage('VOSS SHOCKWAVE // RANGE CLEAR');
        audio?.elite();rumble(.7,.9,160);for(let i=0;i<14;i++)state.particles.push({x:boss.x,y:boss.y,vx:(Math.random()-.5)*4,vy:(Math.random()-.5)*4,life:.45,max:.45,color:'#ff8c57'});
      }else if(ability==='cloak'){
        boss.cloakTimer=4.2;boss.hitFlash=0;showMessage('RAPTOR CLOAKED // TRACK MUZZLE FLASH');audio?.elite();
        for(let i=0;i<10;i++)state.particles.push({x:boss.x,y:boss.y,vx:(Math.random()-.5)*2,vy:(Math.random()-.5)*2,life:.55,max:.55,color:'#a66cff'});
      }else if(ability==='slam'){
        const dist=Math.hypot(player.x-boss.x,player.y-boss.y);
        if(dist<3.6){damagePlayer(18);state.screenShake=1.1;showMessage('WARDEN SLAM // MOVE');}
        else showMessage('WARDEN SLAM // FELT IT');
        audio?.roadkill();rumble(.85,1,200);for(let i=0;i<18;i++)state.particles.push({x:boss.x,y:boss.y,vx:(Math.random()-.5)*3.5,vy:(Math.random()-.5)*3.5,life:.5,max:.5,color:'#489bff'});
      }
    }

    function beginOperation(stage=0,resumed=false){
      const op=currentOp(),def=op.stages[stage];
      state.missionStage=stage;state.wave=stage+1;state.wavePhase='mission';state.objective=def.objective;state.objectiveTarget=[...def.target];
      if(def.type==='defend'){state.missionHold=def.hold;state.missionSpawnStep=0;}
      if(def.type==='destroy')armDestroyNodes(def);else state.destroyNodes=[];
      showAnnouncement(resumed?'MISSION RESTORED':`OPERATION ${op.name}`,`${MISSION_CONDITIONS[state.timeOfDay].label} // ${def.title}`,2.4);
      const nvgIntro=state.timeOfDay==='night'?' Night vision is optional: use B or MORE → NVG.':'';
      showComms(op.story?'Ada':'Command',(resumed?`Resume phase ${stage+1}: ${def.objective.toLowerCase()}.`:def.comms)+nvgIntro,5.4);
      if(state.timeOfDay==='night'&&!resumed)showMessage('NIGHT · NVG OFF · B / MORE → NVG');
      spawnMissionSquad(def);
      if(def.squad?.length){audio?.wave();audio?.say('breach-inbound');}
      seedSupplies(def);
      updateNightVision();
    }

    function setMissionStage(stage){
      const stages=missionStages();
      if(stage<0||stage>=stages.length||stage===state.missionStage)return;const def=stages[stage];
      state.missionStage=stage;state.wave=stage+1;state.missionProgress=0;state.objective=def.objective;state.objectiveTarget=[...def.target];
      if(def.type==='defend'){state.missionHold=def.hold;state.missionSpawnStep=0;}
      if(def.type==='destroy')armDestroyNodes(def);else state.destroyNodes=[];
      showAnnouncement(def.title,def.objective,2.2);showComms(currentOp().story?'Ada':'Command',def.comms,5.2);player.shield=Math.min(player.maxShield,player.shield+12);player.armor=Math.min(player.maxArmor,player.armor+8);player.reserve=Math.min(Math.ceil(weaponConfig().reserve*1.5),player.reserve+Math.ceil(weaponConfig().mag*.6));
      spawnMissionSquad(def);
      if(def.squad?.length){audio?.wave();audio?.say('breach-inbound');}
      seedSupplies(def);
      maybeStageVehicle(stage);
      saveCampaign('active',true);
    }

    function advanceMission(){
      if(state.missionStage+1<missionStages().length){
        setMissionStage(state.missionStage+1);
        return;
      }
      state.wavePhase='complete';
      state.waveTimer=2.5;
      state.missionProgress=1;
      showAnnouncement('MISSION COMPLETE',currentOp().name,2.4);
      showComms('Ada',currentOp().debriefComms,4.5);
    }

    function missionGuards(stage){
      return stage?.clearBeforeUse?state.enemies.filter(enemy=>!enemy.dead&&enemy.objectiveGuard===stage.objective).length:0;
    }

    function nearbyMissionAction(){
      const stage=missionStages()[state.missionStage];
      if(state.wavePhase!=='mission'||player.carIndex>=0||stage?.type!=='interact'||missionGuards(stage))return null;
      return Math.hypot(player.x-stage.target[0],player.y-stage.target[1])<stage.radius?stage:null;
    }

    function updateMission(dt){
      const def=missionStages()[state.missionStage];if(!def)return;
      const target=state.objectiveTarget||def.target,dist=Math.hypot(target[0]-player.x,target[1]-player.y);
      if(def.type==='interact'){
        state.missionProgress=Math.min(.85,Math.max(0,1-dist/16));
      }else if(def.type==='reach'){
        state.missionProgress=Math.max(0,1-dist/(def.range||16));
        if(dist<(def.radius||1.45))advanceMission();
        else if(def.tutorial&&state.tutorialStep<4){
          if(state.tutorialStep===0&&state.totalTime>3){state.tutorialStep=1;showComms('Hint',state.touch?'Left thumb moves · push it fully forward to run · right thumb looks. Scout the marker and use cover.':'WASD move · mouse look. Scout the marker and use cover.',4.5);}
          else if(state.tutorialStep===1&&(player.shots>0||state.totalTime>12)){state.tutorialStep=2;showComms('Hint',state.touch?'Aim before firing. Tap AIM and stop moving for tighter shots; Reload behind cover.':'RMB aim · R reload. Stop moving for tighter shots; reload behind cover.',4.5);}
          else if(state.tutorialStep===2&&state.enemies.some(e=>e.dead)){state.tutorialStep=3;showComms('Hint','F for close finishers. Chains raise score.',4);}
          else if(state.tutorialStep===3&&state.takedowns>0){state.tutorialStep=4;showComms('Hint','E enters vehicles near extraction.',4);}
        }
      }else if(def.type==='defend'){
        const holding=dist<(def.radius||2.25);if(holding)state.missionHold=Math.max(0,state.missionHold-dt);state.missionProgress=1-state.missionHold/def.hold;
        const reinforcements=def.reinforcements||[];
        if(state.missionSpawnStep<reinforcements.length&&state.missionHold<=reinforcements[state.missionSpawnStep].at){const squad=reinforcements[state.missionSpawnStep].squad;spawnStorySquad([...squad,...encounterExtras(squad)],true);state.missionSpawnStep++;audio?.wave();audio?.say('breach-inbound');showComms('Ada',def.transport?'More patrols are closing on the bus. Keep the crossing clear.':'More patrols are approaching. Stay close to the objective.',3.6);}
        if(!holding&&state.missionHold<def.hold-.5&&state.messageTimer<=0)showMessage('Return to the objective zone');if(state.missionHold<=0)advanceMission();
      }else if(def.type==='destroy'){
        const nodes=state.destroyNodes;const live=nodes.filter(n=>!n.dead);const total=Math.max(1,nodes.length);
        state.missionProgress=(total-live.length)/total;
        const focus=nearestLiveNode();if(focus){state.objectiveTarget[0]=focus.x;state.objectiveTarget[1]=focus.y;}
        if(live.length===0&&nodes.length)advanceMission();
        else if(state.messageTimer<=0&&focus&&Math.hypot(focus.x-player.x,focus.y-player.y)>8)showMessage('FOLLOW THE MARKER TO THE NEXT RELAY');
      }else if(def.type==='hvt'){
        const boss=state.commander&&!state.commander.dead?state.commander:state.enemies.find(e=>e.commander&&!e.dead);
        if(boss){
          state.commander=boss;state.objectiveTarget[0]=boss.x;state.objectiveTarget[1]=boss.y;state.missionProgress=1-boss.hp/boss.maxHp;
          if(boss.cloakTimer>0)boss.cloakTimer=Math.max(0,boss.cloakTimer-dt);
          boss.abilityCooldown=(boss.abilityCooldown||0)-dt;
          // Mid-phase ability pulses after the first escalation.
          if(boss.activeAbility&&boss.phase>0&&boss.abilityCooldown<=0){
            fireBossAbility(boss,boss.activeAbility);
            boss.abilityCooldown=5.8;
          }
          // Multi-phase escalation: each phase fires once as the boss's health
          // crosses its threshold — announcement, ability verb, summons, rage.
          const phases=def.boss?.phases||[];boss.phase=boss.phase||0;
          while(boss.phase<phases.length&&boss.hp/boss.maxHp<=phases[boss.phase].at){
            const phase=phases[boss.phase];boss.phase++;
            boss.rage=phase.speedMult||boss.rage||1;boss.rageFire=phase.fireMult||boss.rageFire||1;
            boss.suppression=0;boss.reactionTimer=0;if(boss.grounded&&ENEMY_TYPES[boss.type].charge){boss.chargeTimer=.8;boss.chargeCooldown=3;}
            if(phase.summon?.length)spawnStorySquad(phase.summon,true);
            fireBossAbility(boss,phase.ability);
            boss.abilityCooldown=4.5;
            showAnnouncement(phase.announce||'HVT ESCALATION',phase.sub||'HOSTILE REINFORCEMENTS INBOUND',2);
            if(phase.comms)showComms('ARES COMMAND',phase.comms,4);
            audio?.elite();state.screenShake=Math.max(state.screenShake,.85);rumble(.6,.85,180);
          }
        }
        else if(!state.enemies.some(e=>e.commander&&!e.dead))advanceMission();
      }else if(def.type==='extract'){
        if(state.cars.every(car=>car.destroyed)){showAnnouncement('EXTRACTION FAILED','ALL VEHICLES DESTROYED · RETRY THE OPERATION',2);endGame(false);return;}
        if(player.carIndex>=0&&!state.extractionArmed){state.extractionArmed=true;state.objective=def.armObjective;state.objectiveTarget=[...def.beacon];showAnnouncement('EXTRACTION ROUTE',def.armAnnounce||'FOLLOW THE BEACON // BOOST AUTHORIZED',1.7);showComms('ARES COMMAND',def.armComms,4.2);}
        const extractionDist=Math.hypot(state.objectiveTarget[0]-player.x,state.objectiveTarget[1]-player.y);state.missionProgress=state.extractionArmed?Math.max(.35,1-extractionDist/15):.18;
        if(state.extractionArmed&&player.carIndex>=0&&extractionDist<1.55){state.wavePhase='complete';state.waveTimer=2.5;state.missionProgress=1;audio?.say('mission-complete');showAnnouncement('MISSION COMPLETE','UNIT 07 // EXTRACTION CONFIRMED',2.4);showComms('ARES COMMAND',currentOp().debriefComms,4.5);}
      }
    }

    function startWave(){
      state.wave++;state.wavePhase='active';state.pending=[...WAVE_TABLE[state.wave-1]];state.initialWaveCount=state.pending.length;state.spawnTimer=.25;state.eliteSpawned=false;state.objective=MISSIONS[state.wave-1].objective;
      audio?.wave();audio?.say('breach-inbound');showAnnouncement(MISSIONS[state.wave-1].title,state.objective,2.4);
    }

    function completeWave(){
      if(state.wave>=5){state.wavePhase='complete';state.waveTimer=2.6;showAnnouncement('GRID CLEAR','HOSTILE SIGNAL COLLAPSING',2.3);return;}
      state.wavePhase='between';state.waveTimer=4;player.shield=Math.min(player.maxShield,player.shield+18);player.armor=Math.min(player.maxArmor,player.armor+14);player.reserve=Math.min(Math.ceil(weaponConfig().reserve*1.5),player.reserve+Math.max(8,weaponConfig().mag));
      audio?.say('sector-clear');showAnnouncement('SECTOR CLEAR',`BREACH 0${state.wave+1} INBOUND // PROGRESS SAVED`,2.4);saveCampaign('active',true);
    }

    function spawnEnemy(type,forcedPos=null,options={}){
      if(!options.commander&&state.enemies.filter(enemy=>!enemy.dead).length>=MAX_LIVE_ENEMIES)return;
      let choices=spawns.map(p=>({p,d:Math.hypot(p[0]-player.x,p[1]-player.y)})).filter(o=>o.d>6).sort((a,b)=>b.d-a.d);
      const pool=choices.slice(0,Math.max(2,Math.ceil(choices.length*.65))); const pos=forcedPos||(pool[(Math.random()*pool.length)|0]||{p:spawns[0]}).p, spec=ENEMY_TYPES[type], diff=DIFFICULTIES[state.difficulty];
      const elite=options.elite??(state.wavePhase!=='mission'&&!state.eliteSpawned&&type===MISSIONS[state.wave-1]?.elite);if(elite){state.eliteSpawned=true;audio?.elite();showMessage(options.commander?'COMMANDER VOSS ENTERED THE GRID':`ELITE ${spec.name} ENTERED THE GRID`);}
      const maxHp=spec.hp*diff.enemyHealth*(elite?1.62:1),x=pos[0]+(forcedPos?0:(Math.random()-.5)*.35),y=pos[1]+(forcedPos?0:(Math.random()-.5)*.35),magazineSize=spec.magazine??12;state.enemies.push({type,variant:(Math.random()*3)|0,x,y,z:GROUND_HEIGHT,vz:0,grounded:true,jumpCooldown:.7+Math.random()*1.4,landingSquash:0,hp:maxHp,maxHp,fireCooldown:1+Math.random(),meleeCooldown:0,path:[],pathTimer:0,anim:Math.random()*TAU,hitFlash:0,dead:false,spawn:1,elite,commander:!!options.commander,dodgeTimer:0,dashCooldown:1.5+Math.random()*2,chargeTimer:0,chargeCooldown:2+Math.random()*2,flank:Math.random()<.5?-1:1,vx:0,vy:0,facing:Math.random()*TAU,awareness:options.commander?1:0,hadSight:false,reactionTimer:options.commander?.18:.45+Math.random()*.45,decisionTimer:.2+Math.random()*.35,combatState:options.commander?'hold':'patrol',lastSeenX:player.x,lastSeenY:player.y,tacticalTarget:null,patrolTarget:null,suppression:0,burstShots:2+((Math.random()*3)|0),magazineSize,rounds:magazineSize,reloadTimer:0,coverTimer:-1,peekTimer:0,searchTimer:.8,searchAngle:Math.random()*TAU,stuckTimer:0,lastMoveX:x,lastMoveY:y,role:options.commander?'assault':spec.role||'assault',phase:0,cloakTimer:0,activeAbility:null,rage:1,rageFire:1});
      const recruit=state.enemies.at(-1);
      recruit.perceptionTimer=Math.random()*.1;recruit.canSee=false;
      recruit.lastSeenX=options.incoming?state.objectiveTarget[0]:x;
      recruit.lastSeenY=options.incoming?state.objectiveTarget[1]:y;
      if(options.incoming){recruit.awareness=.42;recruit.combatState='investigate';recruit.tacticalTarget=[recruit.lastSeenX,recruit.lastSeenY];}
    }

    function toggleVehicle(){
      if(state.mode!=='playing')return;
      const action=nearbyMissionAction();
      if(action){audio?.pickup?.();advanceMission();return;}
      input.aim=false;$('adsButton').setAttribute('aria-pressed','false');
      if(nearGunShop()&&nearbyVehicle()<0){openGunShop();return;}
      if(player.carIndex>=0){
        const car=state.cars[player.carIndex],offsets=[Math.PI/2,-Math.PI/2,Math.PI,0];let exit=null;
        for(const distance of [1.2,1.6,2]){for(const angle of offsets){const x=car.x+Math.cos(car.dir+angle)*distance,y=car.y+Math.sin(car.dir+angle)*distance;if(canMove(x,y,.25)&&!carBlocked(x,y,.25,player.carIndex)){exit={x,y};break;}}if(exit)break;}
        if(!exit){showMessage('EXIT BLOCKED · MOVE THE VEHICLE INTO OPEN SPACE');return;}player.x=exit.x;player.y=exit.y;player.z=GROUND_HEIGHT;player.carIndex=-1;car.occupied=false;car.speed=0;startGameplayRadio();audio?.vehicle();showMessage(`EXITED ${car.name}`);rumble(.12,.18,60);return;
      }
      const nearest=nearbyVehicle();
      if(nearest<0){showMessage(state.touch&&!activeGamepad?'MOVE BESIDE A VEHICLE · THEN TAP DRIVE':'MOVE BESIDE A VEHICLE · E / HOLD □ / DRIVE BUTTON');return;}const car=state.cars[nearest];car.occupied=true;player.carIndex=nearest;input.sprint=input.touchSprint=false;player.crouchToggle=false;player.x=car.x;player.y=car.y;player.z=.62;player.vz=0;player.grounded=true;player.dir=car.dir;liveRadio.prime();startGameplayRadio();autoTuneRadio();$('touchExtras').hidden=true;$('touchMoreButton').setAttribute('aria-expanded','false');audio?.vehicle();showMessage(`${car.name} · ${state.touch&&!activeGamepad?'TAP EXIT TO GET OUT':'E / ○ EXIT'}`);rumble(.16,.25,90);
    }
    function nearbyVehicle(){let nearest=-1,best=1.6;if(Math.abs(player.z-GROUND_HEIGHT)>.85)return -1;for(let i=0;i<state.cars.length;i++){const car=state.cars[i],distance=vehicleDistance(car,player.x,player.y);if(car.destroyed||car.occupied||distance>=best)continue;if(!lineOfSight(player.x,player.y,car.x,car.y,player.z))continue;const mx=(player.x+car.x)/2,my=(player.y+car.y)/2;if(coverAt(mx,my))continue;best=distance;nearest=i;}return nearest;}

    function meleeTakedown(){
      if(state.mode!=='playing'||player.carIndex>=0||state.melee>0)return;let target=null,best=1.58;
      for(const enemy of state.enemies){if(enemy.dead||enemy.spawn>0)continue;const dx=enemy.x-player.x,dy=enemy.y-player.y,dist=Math.hypot(dx,dy),angle=Math.abs(normAngle(Math.atan2(dy,dx)-player.dir));if(dist<best&&angle<.76&&lineOfSight(player.x,player.y,enemy.x,enemy.y,player.z)){target=enemy;best=dist;}}
      if(!target){state.melee=.55;audio?.melee();showMessage('NO TARGET IN FINISHER RANGE');return;}
      const angle=Math.atan2(target.y-player.y,target.x-player.x);player.dir=angle;if(best>1.02){const lunge=Math.min(.42,best-.86),nx=player.x+Math.cos(angle)*lunge,ny=player.y+Math.sin(angle)*lunge;if(canMovePlayer(nx,ny,.24)){player.x=nx;player.y=ny;}}
      state.melee=1;state.slowMo=.55;state.hitStop=.08;state.screenShake=1;state.takedowns++;target.hp=0;audio?.melee();rumble(1,1,210);
      // Cinematic finisher orbit — longer for commanders.
      const camDuration=target.commander?.95:.72;
      state.finisherCam={active:true,timer:camDuration,duration:camDuration,x:target.x,y:target.y,z:target.z||GROUND_HEIGHT,angle:player.dir+Math.PI*.65};
      document.getElementById('letterboxTop')?.classList.add('show');
      document.getElementById('letterboxBottom')?.classList.add('show');
      killEnemy(target,true,'takedown');player.score+=175;if(player.takedownHeal){player.health=Math.min(player.maxHealth,player.health+player.takedownHeal);showMessage(`FINISHER PROTOCOL // +${player.takedownHeal} VITALS`);}$('takedownFlash').style.opacity='.95';setTimeout(()=>$('takedownFlash').style.opacity='0',180);showAnnouncement(target.commander?'COMMANDER FINISHER':'FINISHER',`${ENEMY_TYPES[target.type].name} NEUTRALIZED // +175`,.9);
    }

    function deadzone(value,zone=.16){const magnitude=Math.abs(value);return magnitude<=zone?0:Math.sign(value)*(magnitude-zone)/(1-zone);}
    function rumble(strong=.25,weak=.35,duration=55){
      const actuator=activeGamepad?.vibrationActuator;if(!actuator?.playEffect)return;
      try{actuator.playEffect('dual-rumble',{duration,strongMagnitude:strong,weakMagnitude:weak});}catch{}
    }
    const SQUARE_HOLD=.3;let squareHold=0,squareUsed=false;
    function updateGamepad(dt){
      const pads=navigator.getGamepads?.()||[],pad=selectConnectedGamepad(pads,activeGamepad?.index),status=$('controllerStatus');if(pad?.index!==activeGamepad?.index)gamepadPrevious=[];activeGamepad=pad;
      status?.classList.toggle('connected',!!pad);if(status)status.textContent=pad?`${/dualsense|wireless controller/i.test(pad.id)?'DUALSENSE':'GAMEPAD'} // ONLINE`:'DUALSENSE // SCANNING';
      if(!pad){controllerAxis={x:0,y:0};input.gamepadFire=input.gamepadAim=input.gamepadJump=input.gamepadSprint=false;input.gamepadAimValue=0;gamepadPrevious=[];return;}
      const down=pad.buttons.map(button=>button.pressed||button.value>.5),pressed=index=>down[index]&&!gamepadPrevious[index];
      // Options: pause / resume only — never skip the menu into a deploy.
      if(pressed(9)){if($('weaponPreviewDialog')?.open)$('weaponPreviewDialog').close();else if(state.mode==='playing')pauseGame();else if(state.mode==='paused')resumeGame();}
      if(pressed(4)&&state.mode==='playing'&&player.carIndex<0)toggleAutoLock();if(pressed(8)&&state.mode==='playing')toggleNightVision();
      if(state.mode!=='playing'){
        controllerAxis={x:0,y:0};input.gamepadFire=input.gamepadAim=input.gamepadJump=input.gamepadSprint=false;input.gamepadAimValue=0;
        updateMenuGamepad(pad,down,pressed,dt);
        gamepadPrevious=down;return;
      }
      // COD-style layout. On foot: D-pad up/down also moves. Driving: left stick steers and drives, R2 is the
      // throttle, L2 brakes, X boosts, and the D-pad belongs to the radio.
      const inCar=player.carIndex>=0;
      controllerAxis=inCar?{x:deadzone(pad.axes[0]||0),y:Math.max(-1,deadzone(pad.axes[1]||0)-(pad.buttons[7]?.value||0))}:{x:deadzone(pad.axes[0]||0),y:deadzone(pad.axes[1]||0)+(down[13]?1:0)-(down[12]?1:0)};
      const sens=lookScale(),lookX=deadzone(pad.axes[2]||0,.12)*sens,lookY=deadzone(pad.axes[3]||0,.12)*sens*pitchSign();turnLook(lookX*2.65*dt);player.pitch=Math.max(-canvas.height*.2,Math.min(canvas.height*.2,player.pitch-lookY*canvas.height*.75*dt));
      input.gamepadFire=!inCar&&!!down[7];input.gamepadAimValue=pad.buttons[6]?.value||0;input.gamepadAim=input.gamepadAimValue>.08;input.gamepadJump=!!down[0];input.gamepadSprint=!!down[10];
      // Square (COD): away from vehicles it reloads at once; beside a vehicle or the armory, tap reloads and a short
      // hold enters/uses. Circle: exit while driving, crouch on foot.
      if(pressed(0)&&!inCar)startJump();
      if(pressed(1)){if(inCar)toggleVehicle();else toggleCrouch();}
      if(!inCar){
        const usable=nearbyVehicle()>=0||nearGunShop()||nearbyMissionAction();
        if(pressed(2)){squareHold=0;squareUsed=!usable||!!nearbyMissionAction();if(nearbyMissionAction())toggleVehicle();else if(!usable)reload();}
        else if(down[2]&&usable&&!squareUsed){squareHold+=dt;if(squareHold>=SQUARE_HOLD){squareUsed=true;toggleVehicle();}}
        else if(!down[2]&&gamepadPrevious[2]&&usable&&!squareUsed)reload();
      }
      if(pressed(3)&&!inCar)cycleWeapon(1);
      if(pressed(11))meleeTakedown();if(pressed(5)&&!inCar)cycleWeapon(1);
      if(inCar){if(pressed(14))cycleRadioStation(-1);if(pressed(15))cycleRadioStation(1);if(pressed(12))void tuneLiveRadio();if(pressed(13)&&radioStations.includes('off'))selectRadioStation('off');if(pressed(4))changeRadioVolume(-.1);if(pressed(5))changeRadioVolume(.1);}
      else{if(pressed(14))cycleWeapon(-1);if(pressed(15))cycleWeapon(1);}
      gamepadPrevious=down;
    }

    // Icon-first interaction button: what you can do (drive / exit / shop) plus the key that does it.
    const VEHICLE_ICONS={
      use:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="m8 12 3 3 5-6" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
      drive:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="12" cy="12" r="2.4" fill="currentColor"/><path d="M3.6 10.6h6.1M14.3 10.6h6.1M12 14.4v6.2" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
      exit:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 4H6v16h7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M11 12h9m-3.5-3.5L20 12l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      shop:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1.2 12H6.2z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>',
      wreck:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M8 8l8 8M16 8l-8 8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>'
    };
    let vehicleButtonKey='';
    function renderVehicleButton(kind,label,key){
      const button=$('vehicleButton'),next=`${kind}|${label}|${key}`;if(vehicleButtonKey===next)return;vehicleButtonKey=next;
      button.dataset.kind=kind;button.setAttribute('aria-label',label);button.title=label;
      button.innerHTML=`${VEHICLE_ICONS[kind]||''}${key?`<span class="vehicle-key">${key}</span>`:''}`;
    }
    let hudRefreshTimer=0,cityTimer=0,cityElapsed=0;
    function update(dt,uiDt=dt){
      if(state.mode!=='playing')return;
      const realDt=dt;state.totalTime+=realDt;state.slowMo=Math.max(0,state.slowMo-realDt);state.hitStop=Math.max(0,state.hitStop-realDt);
      if(state.finisherCam?.active){state.finisherCam.timer-=realDt;if(state.finisherCam.timer<=0){state.finisherCam=null;document.getElementById('letterboxTop')?.classList.remove('show');document.getElementById('letterboxBottom')?.classList.remove('show');}}
      dt*=state.hitStop>0?.08:state.slowMo>0?.28:1;state.muzzle=Math.max(0,state.muzzle-dt*9);state.melee=Math.max(0,state.melee-dt*3.5);state.screenShake=Math.max(0,state.screenShake-dt*12);state.threatPulse=Math.max(0,state.threatPulse-dt);state.shieldFlash=Math.max(0,state.shieldFlash-dt*4.8);state.armorFlash=Math.max(0,state.armorFlash-dt*3.5);player.hurtTimer=Math.max(0,player.hurtTimer-dt);
      campaignCloud.saveTimer-=realDt;if(campaignCloud.saveTimer<=0){campaignCloud.saveTimer=15;saveCampaign('active');}
      if(state.announcementTimer>0){state.announcementTimer-=uiDt;if(state.announcementTimer<=0)$('announcement').classList.remove('show');}
      if(state.messageTimer>0){state.messageTimer-=uiDt;if(state.messageTimer<=0)$('message').classList.remove('show');}
      if(state.commsTimer>0){state.commsTimer-=uiDt;if(state.commsTimer<=0)$('missionComms').classList.remove('show');}
      if(state.wavePhase==='mission')updateMission(dt);
      else if(state.wavePhase==='complete'){state.waveTimer-=dt;if(state.waveTimer<=0)endGame(true);}
      else if(state.wavePhase==='active'){
        if(state.pending.length){state.spawnTimer-=dt;if(state.spawnTimer<=0){spawnEnemy(state.pending.shift());state.spawnTimer=.62;}}
        else if(state.enemies.length===0)completeWave();
      }
      updatePlayer(dt);updateEnemies(dt);updateProjectiles(dt);updatePickups(dt);updateParticles(dt);updateCorpses(dt);
      cityTimer-=dt;if(cityTimer<=0){updateCityLife(state.civilians,Math.min(.2,cityElapsed+dt),player,state.muzzle>0,(x,y)=>canMove(x,y,.2)&&!carBlocked(x,y,.2));cityTimer=.1;cityElapsed=0;}else cityElapsed+=dt;
      hudRefreshTimer-=realDt;
      if(hudRefreshTimer<=0){hudRefreshTimer=1/20;updateHUD();updateNightVision();}
    }

    function updateNightVision(){
      const active=state.mode==='playing'&&state.nightVision;
      document.body.classList.toggle('nvg-active',active);
      const badge=$('nvgBadge');if(badge)badge.classList.toggle('show',active);
      const overlay=$('nvgOverlay');if(overlay)overlay.classList.toggle('show',active);
    }

    function selectAutoLockTarget(firing=false){
      const existing=state.lockTarget;if(existing&&!existing.dead&&existing.spawn<=0){const dist=Math.hypot(existing.x-player.x,existing.y-player.y),angle=Math.abs(normAngle(Math.atan2(existing.y-player.y,existing.x-player.x)-player.dir));if(dist<19&&angle<.4&&lineOfSight(player.x,player.y,existing.x,existing.y,player.z))return existing;}
      const cone=firing?.38:(player.ads>.25?.3:.24);let target=null,best=cone;for(const enemy of state.enemies){if(enemy.dead||enemy.spawn>0)continue;const dist=Math.hypot(enemy.x-player.x,enemy.y-player.y);if(dist>22)continue;const angle=Math.abs(normAngle(Math.atan2(enemy.y-player.y,enemy.x-player.x)-player.dir)),score=angle*(1+dist*.012)+dist*.0007;if(score<best&&lineOfSight(player.x,player.y,enemy.x,enemy.y,player.z)){best=score;target=enemy;}}return target;
    }
    function updateAutoLock(dt){
      const firing=input.fire||input.gamepadFire,engaging=player.carIndex<0&&(input.aim||input.gamepadAim||firing);if(!state.autoLock||!engaging){state.lockTarget=null;return;}const target=selectAutoLockTarget(firing);state.lockTarget=target;if(!target)return;
      const desired=Math.atan2(target.y-player.y,target.x-player.x),delta=normAngle(desired-player.dir),turnRate=firing?11.5:6.8,maxTurn=turnRate*dt;player.dir=normAngle(player.dir+Math.max(-maxTurn,Math.min(maxTurn,delta)));
    }

    function updatePlayer(dt){
      const previousX=player.x,previousY=player.y;
      player.fireCooldown=Math.max(0,player.fireCooldown-dt);
      // Recoil recovery — weapon recover mult keeps autos snappy, DMR/shotgun heavier.
      const wcfg=weaponConfig();
      const recoverBase=(player.ads>.5?11.5:8)*(wcfg.recover||1);
      player.recoil=Math.max(0,player.recoil-dt*recoverBase);
      player.recoilKick=Math.max(0,player.recoilKick-dt*(recoverBase*.9));
      player.recoilYaw+=(0-player.recoilYaw)*Math.min(1,dt*(5.5+(wcfg.recover||1)*2));
      player.spread=Math.max(0,player.spread-dt*(player.ads>.5?2.6:1.8));
      player.sprintLock=Math.max(0,player.sprintLock-dt);
      player.breath+=dt*(player.ads>.4?1.35:player.health<35?1.8:1);
      const shieldBefore=player.shield;player.shieldDelay=Math.max(0,player.shieldDelay-dt);if(player.shieldDelay<=0&&player.shield<player.maxShield)player.shield=Math.min(player.maxShield,player.shield+dt*7.5);if(shieldBefore<player.maxShield&&player.shield===player.maxShield)audio?.shieldReady();
      const aimTarget=player.carIndex>=0||player.reloading||player.sprintLock>.12?0:input.aim?1:input.gamepadAim?Math.max(.18,input.gamepadAimValue):0;player.ads+=(aimTarget-player.ads)*(1-Math.exp(-dt*(player.sprintLock>0?5:10)));updateAutoLock(dt);
      // Aim sway / breathing — stronger when hurt or free-looking.
      const swayAmp=(player.ads>.2?.012:.006)*(player.health<40?1.45:1)*(1+player.spread*2);
      const targetSwayX=Math.sin(player.breath*1.7)*swayAmp+Math.sin(player.breath*.61)*swayAmp*.35;
      const targetSwayY=Math.cos(player.breath*1.35)*swayAmp*.75+Math.sin(player.breath*.9)*swayAmp*.4;
      player.swayX+=(targetSwayX-player.swayX)*Math.min(1,dt*6);
      player.swayY+=(targetSwayY-player.swayY)*Math.min(1,dt*6);
      let f=(input.forward?1:0)-(input.back?1:0)-moveAxis.y-controllerAxis.y, s=(input.right?1:0)-(input.left?1:0)+moveAxis.x+controllerAxis.x;
      const len=Math.hypot(f,s);if(len>1&&player.carIndex<0){f/=len;s/=len;}
      player.strafe+=(s-player.strafe)*Math.min(1,dt*8);
      // Stance: crouch toggles (C / Circle / touch) or holds (Ctrl). Crouching from a sprint starts a slide.
      player.slideCooldown=Math.max(0,player.slideCooldown-dt);
      const sprintHeld=input.sprint||input.gamepadSprint||input.touchSprint;
      if(player.carIndex>=0){player.crouchToggle=false;player.slideTimer=0;}
      // Sprinting stands a settled crouch back up (not a fresh press, and not mid-slide).
      if(sprintHeld&&player.crouchToggle&&player.wasCrouch&&player.slideTimer<=0&&!player.wasSliding)player.crouchToggle=false;
      const wantCrouch=player.carIndex<0&&(player.crouchToggle||input.crouchHold);
      if(wantCrouch&&!player.wasCrouch&&player.grounded&&player.slideCooldown<=0&&Math.hypot(player.moveVx,player.moveVy)>3.3){
        player.slideTimer=.62;player.slideCooldown=1.15;const boost=1.32;player.moveVx*=boost;player.moveVy*=boost;audio?.land?.();rumble(.18,.3,70);
      }
      player.wasCrouch=wantCrouch;player.wasSliding=player.slideTimer>0;
      if(player.slideTimer>0){player.slideTimer-=dt;if(Math.hypot(player.moveVx,player.moveVy)<1.25||!player.grounded)player.slideTimer=0;}
      const sliding=player.slideTimer>0;
      player.crouch+=((wantCrouch||sliding?1:0)-player.crouch)*Math.min(1,dt*12);
      const sprinting=player.carIndex<0&&sprintHeld&&!wantCrouch&&f>.25&&!player.reloading&&player.ads<.15;
      if(sprinting)player.sprintLock=.16;
      if(player.carIndex>=0){
        const car=state.cars[player.carIndex],previousDir=car.dir,boosting=updateVehicleHandling(car,f,s,input.jump||input.gamepadJump,input.aim||input.gamepadAim,dt,onFogBridge(state.arenaId,car.x,car.y)&&!currentOp().environment? .57:1);
        const previousX=car.x,previousY=car.y,nx=car.x+Math.cos(car.dir)*car.speed*dt,ny=car.y+Math.sin(car.dir)*car.speed*dt;ramCovers(car,nx,ny);if(canMoveVehicle(nx,ny,player.carIndex)){car.x=nx;car.y=ny;}
        // Glancing contact scrapes along the wall instead of stopping dead; a head-on hit bounces back so
        // the driver can steer away (vehicles cannot turn at zero speed, which used to wedge buses).
        else if(canMoveVehicle(nx,car.y,player.carIndex)){car.x=nx;car.speed*=Math.exp(-dt*7);state.screenShake=Math.max(state.screenShake,.2);}
        else if(canMoveVehicle(car.x,ny,player.carIndex)){car.y=ny;car.speed*=Math.exp(-dt*7);state.screenShake=Math.max(state.screenShake,.2);}
        // Head-on: a real impact bounces back; gently pushing into a wall just stops, so the driver can pivot out.
        else{const impact=Math.abs(car.speed);if(impact<1.2){const pushSign=Math.sign(car.speed||1);car.speed=0;if(!canMoveVehicle(car.x,car.y,player.carIndex)){
          // A nose flush against the wall would swing a corner into it while pivoting: ease back a few cm first.
          const bx=car.x-Math.cos(previousDir)*.09*pushSign,by=car.y-Math.sin(previousDir)*.09*pushSign;if(canMoveVehicle(bx,by,player.carIndex)){car.x=bx;car.y=by;}else car.dir=previousDir;}}else{car.dir=previousDir;car.speed=-Math.sign(car.speed)*Math.min(1.6,.6+impact*.22);state.screenShake=.65;rumble(.4,.6,85);}if(impact>3.8)damageVehicle(car,impact*2.3);}
        for(const enemy of state.enemies){const damage=vehicleImpactDamage(car,previousX,previousY,enemy);if(!damage)continue;enemy.vehicleHitCooldown=.65;enemy.hp-=damage;if(enemy.hp<=0){state.roadkills++;audio?.roadkill();killEnemy(enemy,false,'roadkill');player.score+=200;showMessage('VEHICLE TAKEDOWN // +200');rumble(.72,.9,130);}else{enemy.hitFlash=.18;enemy.dodgeTimer=.4;}car.speed*=.88;}
        car.engineTimer-=dt;if(car.engineTimer<=0&&Math.abs(car.speed)>.35){audio?.engine(car.speed,boosting);car.engineTimer=boosting?.1:.18;}
        player.x=car.x;player.y=car.y;player.dir=car.dir;player.z=.62;player.vz=0;player.grounded=true;player.jetting=false;player.wasJetting=false;audio?.jetThrust?.(false);player.jetFuel=Math.min(100,player.jetFuel+dt*18);
      }else{
        // Slight acceleration feel instead of instant max speed.
        const maxSpeed=(sprinting?4.35:2.9)*(player.hurtTimer>0?.9:1)*(1-player.ads*.28)*(player.grounded?1:1.08)*(player.health<30?.92:1)*(1-player.crouch*.45);
        const targetVx=(Math.cos(player.dir)*f+Math.cos(player.dir+Math.PI/2)*s)*maxSpeed;
        const targetVy=(Math.sin(player.dir)*f+Math.sin(player.dir+Math.PI/2)*s)*maxSpeed;
        const accel=player.grounded?(sprinting?16:13):player.jetting?10.5:7.5;
        if(sliding){const keep=Math.max(0,1-dt*1.7);player.moveVx*=keep;player.moveVy*=keep;}
        else{player.moveVx+=(targetVx-player.moveVx)*(1-Math.exp(-dt*accel));player.moveVy+=(targetVy-player.moveVy)*(1-Math.exp(-dt*accel));}
        const dx=player.moveVx*dt,dy=player.moveVy*dt;
        if(canMovePlayer(player.x+dx,player.y,.24))player.x+=dx;else player.moveVx*=.15;
        if(canMovePlayer(player.x,player.y+dy,.24))player.y+=dy;else player.moveVy*=.15;
        const jetBlocked=!!state.daily?.rules?.noJet;
        // No hard altitude cut-off: thrust eases toward a hover near the ceiling (on/off switching juddered).
        const JET_CEILING=3.8,jetHeadroom=Math.max(-.35,Math.min(1,(JET_CEILING-player.z)/1.3));
        // Flameout: an emptied pack stays off until you land, so you drop instead of stuttering on regen trickle.
        player.jetting=!jetBlocked&&!player.jetEmpty&&(input.jump||input.gamepadJump)&&!player.grounded&&player.jetFuel>0;
        if(player.jetting&&!player.wasJetting){player.jetIgnite=.35;for(let n=0;n<12;n++){const a=n/12*Math.PI*2;pushParticle({x:player.x+Math.cos(a)*.12,y:player.y+Math.sin(a)*.12,z:player.z-.05,vx:Math.cos(a)*1.9,vy:Math.sin(a)*1.9,vz:-.2,gravity:.5,life:.32,max:.32,size:1.8,color:n%2?'#9ff7ff':'#e8fdff'});}}
        player.wasJetting=player.jetting;player.jetIgnite=Math.max(0,(player.jetIgnite||0)-dt);player.jetFov=(player.jetFov||0)+((player.jetting?.055:0)-(player.jetFov||0))*Math.min(1,dt*5);
        audio?.jetThrust?.(player.jetting,Math.min(1,.45+player.jetFuel/180+Math.max(0,player.vz)/8));
        if(player.jetting){const climbTarget=3.25*jetHeadroom;player.vz+=(climbTarget-player.vz)*Math.min(1,dt*(player.vz<climbTarget?5.5:9));player.jetFuel=Math.max(0,player.jetFuel-29*dt*(.55+.45*Math.max(0,jetHeadroom)));if(player.jetFuel<=0&&!player.jetEmpty){player.jetEmpty=true;showMessage('JET FUEL EMPTY');}player.jetSoundTimer-=dt;
          // Twin exhaust plumes under the pack; read from first person when looking down and in third person.
          if(player.jetSoundTimer<=0){player.jetSoundTimer=.035;const back=player.dir+Math.PI;for(const side of [-1,1]){const ox=Math.cos(back)*.14+Math.cos(player.dir+Math.PI/2)*side*.09,oy=Math.sin(back)*.14+Math.sin(player.dir+Math.PI/2)*side*.09;pushParticle({x:player.x+ox,y:player.y+oy,z:player.z-.02,vx:ox*1.5+(Math.random()-.5)*.3,vy:oy*1.5+(Math.random()-.5)*.3,vz:-2.6-Math.random()*1.2,gravity:-.6,life:.22+Math.random()*.1,max:.3,size:2.2+Math.random(),color:Math.random()<.35?'#ffffff':Math.random()<.5?'#9ff7ff':'#31f5db'});}}
          if(player.jetIgnite>0)state.screenShake=Math.max(state.screenShake,.12);}
        else {player.vz-=8.7*dt;const jetMult=player.jetRecharge||1;player.jetFuel=Math.min(100,player.jetFuel+dt*(player.grounded?22:4)*jetMult);}
        player.z+=player.vz*dt;const floorZ=surfaceHeight(player.x,player.y);
        if(player.z<=floorZ){
          if(!player.grounded&&player.vz<-1.6){
            const impact=Math.abs(player.vz);
            audio?.land();rumble(.14+impact*.04,.28+impact*.05,60+impact*12);
            state.screenShake=Math.min(1,impact*.16);
            // Hard landings open the reticle and kick the camera.
            player.spread=Math.min(.16,player.spread+.04+impact*.02);
            player.recoilKick=Math.min(1.1,player.recoilKick+impact*.06);
          }
          player.z=floorZ;player.vz=0;player.grounded=true;player.jetEmpty=false;
        }else player.grounded=false;
      }

      player.bobAmount+=(Math.min(1,len)*(sprinting?1.35:1)*(player.grounded?1:0)*(sliding?0:1-player.crouch*.5)-player.bobAmount)*Math.min(1,dt*8);player.bob+=dt*(sprinting?13.5:9.5)*Math.max(.12,len);
      if(len>.08)player.spread=Math.min(.14,player.spread+dt*(sprinting?.26:.09)*(1-player.ads*.7)*(player.grounded?1:1.35));
      if(player.sprintLock>0)player.spread=Math.min(.16,player.spread+dt*.18);
      if(player.carIndex<0&&player.grounded&&len>.18){player.stepTimer-=dt;if(player.stepTimer<=0){audio?.footstep(sprinting,state.timeOfDay==='night');player.stepTimer=sprinting?.26:.4+(Math.random()*.04);}}else player.stepTimer=0;
      // Low-health heartbeat + peripheral pulse.
      if(player.health<38&&player.carIndex<0){
        player.heartTimer-=dt;
        if(player.heartTimer<=0){
          audio?.heartbeat?.(1-player.health/38);
          player.heartTimer=.55+player.health*.012;
          const pulse=$('damageFlash');
          if(pulse&&player.health<28){pulse.style.opacity=String(.12+(.28-player.health)*.01);setTimeout(()=>{if(player.health>0)pulse.style.opacity='0';},90);}
        }
      }
      if(player.comboTimer>0){player.comboTimer-=dt;if(player.comboTimer<=0){player.combo=1;$('combo').classList.remove('show');}}
      if(player.reloading){player.reloadTimer-=dt;if(player.reloadTimer<=0){Object.assign(player,reloadRounds(player.ammo,player.reserve,player.magSize));player.reloading=false;player.spread=Math.min(.1,player.spread+.02);audio?.reloadComplete?.();showMessage('MAGAZINE SYNCHRONIZED');}}
      if(player.carIndex<0&&shouldAutoReload(player.ammo,player.reserve,player.reloading))reload(true);
      syncMovementButtons();
      if(player.carIndex>=0){const instantVx=(player.x-previousX)/Math.max(.001,dt),instantVy=(player.y-previousY)/Math.max(.001,dt);player.moveVx+=(instantVx-player.moveVx)*Math.min(1,dt*9);player.moveVy+=(instantVy-player.moveVy)*Math.min(1,dt*9);}
      if(player.carIndex<0&&(input.fire||input.gamepadFire)&&!player.reloading&&player.fireCooldown<=0)shoot();
    }

    // Touch RUN cue / CROUCH mirror keyboard, pad, stick and auto-cancel state; write the DOM only on change.
    let movementButtonKey='';
    function syncMovementButtons(){const run=!!(input.sprint||input.touchSprint)&&player.carIndex<0,crouch=!!(player.crouchToggle||input.crouchHold)&&player.carIndex<0,key=`${run}${crouch}`;if(key===movementButtonKey)return;movementButtonKey=key;$('sprintCue')?.classList.toggle('on',run);$('crouchButton')?.setAttribute('aria-pressed',String(crouch));}
    function toggleCrouch(){if(state.mode!=='playing'||player.carIndex>=0)return;input.sprint=false;player.crouchToggle=!player.crouchToggle;syncMovementButtons();}
    function startJump(){
      if(state.mode!=='playing')return;
      if(state.daily?.rules?.noJet){if(player.carIndex<0&&player.grounded){player.vz=2.55;player.grounded=false;showMessage('DEAD THRUSTERS // JUMP ONLY');}return;}
      if(player.carIndex<0&&player.grounded){player.vz=4.8;player.grounded=false;audio?.footstep(true);showMessage('JET ASSIST ONLINE // HOLD SPACE TO CLIMB');}
    }

    function reload(automatic=false){
      if(state.mode!=='playing'||player.reloading||player.ammo===player.magSize||player.reserve<=0)return;
      player.reloading=true;player.reloadTimer=player.reloadTime;if(!automatic)input.fire=input.shiftFire=input.pointerFire=false;player.ads=Math.min(player.ads,.15);audio?.reload(weaponConfig().id);showMessage('RELOADING');
    }

    function weaponRangeFalloff(cfg,dist){
      // Realistic energy drop: shotgun falls hard, DMR holds, rifle mid, pistol soft mid-range.
      if(cfg.id==='shotgun')return Math.max(.32,1-dist/14.5);
      if(cfg.id==='pistol')return Math.max(.55,1-dist/26);
      if(cfg.id==='dmr')return Math.max(.78,1-dist/48);
      return Math.max(.62,1-dist/34);
    }

    function shoot(){
      const cfg=weaponConfig();if(player.ammo<=0){if(player.reserve>0){reload(true);return;}player.fireCooldown=.3;audio?.empty();showMessage('OUT OF AMMO · FIND AMMO SUPPLIES');return;}
      const lockEligible=state.autoLock&&(state.familyMode||player.ads>.55);
      if(lockEligible&&player.carIndex<0){const directional=selectAutoLockTarget(true);if(directional){state.lockTarget=directional;player.dir=Math.atan2(directional.y-player.y,directional.x-player.x);}}
      if(state.daily?.rules?.weaponLock!=null&&player.weaponIndex!==state.daily.rules.weaponLock){equipWeapon(state.daily.rules.weaponLock,true);return;}
      player.ammo--;player.shots++;
      // Patterned recoil: first-shot tight, then climb/yaw per weapon profile.
      const firstShot=player.recoil<.07;
      const adsFactor=player.ads>.55?.52:player.ads>.25?.72:1;
      const sprintPenalty=player.sprintLock>0?1.4:1;
      const movePenalty=1+Math.min(.45,Math.hypot(player.moveVx,player.moveVy)*.07);
      player.fireCooldown=cfg.cooldown*(player.sprintLock>0?1.05:1);
      // Auto rifle heat: spread climbs mid-mag, then plateaus.
      const heat=cfg.id==='rifle'?1+Math.min(.55,player.recoil*1.1):1;
      player.spread=Math.min(.22,player.spread+cfg.spread*(1-player.ads*.7)*sprintPenalty*(firstShot?.48:1)*movePenalty*heat);
      const climb=cfg.recoilClimb??cfg.recoil*.07;
      const yawBase=cfg.recoilYaw??cfg.recoil*.04;
      const kick=cfg.recoil*adsFactor*(firstShot?.78:1.05);
      player.recoil=Math.min(1.2,player.recoil+kick);
      player.recoilKick=Math.min(1.4,player.recoilKick+kick*(cfg.id==='shotgun'?1.35:cfg.id==='dmr'?1.15:1));
      // Vertical climb (always up) + horizontal pattern (rifle drifts right under sustained fire).
      const pitchKick=climb*adsFactor*(firstShot?.7:1)*(cfg.id==='shotgun'?1.4:1);
      player.pitch=Math.max(-canvas.height*.2,Math.min(canvas.height*.2,player.pitch-pitchKick*canvas.height*(.9+Math.random()*.25)));
      let yawKick=0;
      if(cfg.id==='rifle'){
        // Classic AR: slight right bias that grows with heat, tiny left jitter.
        yawKick=(.55+player.recoil*.8)*yawBase*adsFactor+(Math.random()-.55)*yawBase*.6;
      }else if(cfg.id==='shotgun'){
        yawKick=(Math.random()-.5)*yawBase*2.2*adsFactor;
      }else if(cfg.id==='pistol'){
        yawKick=(Math.random()-.48)*yawBase*1.6*adsFactor;
      }else{
        // DMR — mostly vertical, minimal side
        yawKick=(Math.random()-.5)*yawBase*.7*adsFactor;
      }
      player.recoilYaw=Math.max(-.14,Math.min(.14,player.recoilYaw+yawKick));
      player.dir=normAngle(player.dir+yawKick);
      state.muzzle=1;
      // Keep shake short/snappy — no mushy camera lag.
      const noise=opRules().noiseMult||1;state.squadAlert=(state.timeOfDay==='night'?4.2:2.8)*noise;
      state.screenShake=Math.min(.85,state.screenShake+(player.ads>.5?cfg.recoil*.28:cfg.recoil*.5)+(cfg.id==='shotgun'?.14:0));
      audio?.shoot(cfg.id);audio?.brass?.(cfg.id);rumble(cfg.id==='shotgun'?.55:.18,cfg.id==='shotgun'?.75:.35,cfg.id==='shotgun'?90:42);
      const horizon=canvas.height/2+player.pitch-player.recoilKick*canvas.height*.02,diff=DIFFICULTIES[state.difficulty];let registeredHit=false;const shotHits=new Map();
      for(let pellet=0;pellet<cfg.pellets;pellet++){
        const baseSpread=((player.spread+cfg.spread*(firstShot?.28:.42))*(1-player.ads*.76)+.0012+Math.abs(player.swayX)*.4)*(player.slideTimer>0?1.3:1-player.crouch*.25);
        const shotSpread=tacticalShotSpread(baseSpread,Math.hypot(player.moveVx,player.moveVy),player.grounded,player.sprintLock>0);
        const locked=lockEligible&&state.lockTarget&&!state.lockTarget.dead;
        const baseAngle=locked?Math.atan2(state.lockTarget.y-player.y,state.lockTarget.x-player.x):player.dir;
        const angle=baseAngle+(Math.random()-.5)*shotSpread*(locked?.26:1)+player.swayX*.35;
        const obstruction=castRay(angle,player.x,player.y,40,player.z);
        const firstCar=vehicleShot(angle,obstruction.dist,horizon);
        breakGlassInDirection(angle,firstCar?.dist??40);
        const ray=castRay(angle,player.x,player.y,40,player.z),carHit=vehicleShot(angle,ray.dist,horizon);let target=null,best=Infinity,critical=false,hitZone='body';
        for(const e of state.enemies){
          if(e.dead)continue;const spec=ENEMY_TYPES[e.type],dx=e.x-player.x,dy=e.y-player.y,dist=Math.hypot(dx,dy),a=Math.abs(normAngle(Math.atan2(dy,dx)-angle));if(dist>ray.dist+.25||dist>(carHit?.dist??Infinity)||a>Math.atan2(spec.radius*(locked&&e===state.lockTarget?1.45:.92),dist))continue;
          const size=canvas.height/dist*spec.scale,centerY=horizon+(player.z-(e.z||GROUND_HEIGHT))*canvas.height/dist+Math.sin(e.anim)*size*.015,headY=centerY-size*.28,chestY=centerY-size*.08;
          const verticalJitter=(Math.random()-.5)*shotSpread*canvas.height+player.swayY*canvas.height*.5,aimY=canvas.height/2+verticalJitter;
          const bodyHit=locked&&e===state.lockTarget?true:Math.abs(aimY-centerY)<size*.5;
          if(bodyHit&&dist<best&&lineOfSight(player.x,player.y,e.x,e.y,player.z)){
            target=e;best=dist;
            if(Math.abs(aimY-headY)<size*.13){critical=true;hitZone='head';}
            else if(Math.abs(aimY-chestY)<size*.18)hitZone='chest';
            else hitZone='body';
          }
        }
        if(target){
          if(!registeredHit){player.hits++;registeredHit=true;}
          const rangeFalloff=weaponRangeFalloff(cfg,best);
          const nightPistol=(state.timeOfDay==='night'&&cfg.id==='pistol')?(opRules().pistolNightBonus||1):1;
          const dailyDmg=state.daily?.rules?.playerDamage||1;
          const zoneMult=hitZone==='head'?1.85:hitZone==='chest'?1.12:.95;
          let damage=cfg.damage*zoneMult*rangeFalloff*diff.playerDamage*nightPistol*dailyDmg*(.94+Math.random()*.12);
          const targetSpec=ENEMY_TYPES[target.type];
          if(target.cloakTimer>0){damage*=.35;spawnHitParticles(target.x,target.y,'#a66cff');if(state.messageTimer<=0)showMessage('CLOAKED // WEAK CONTACT');}
          if(targetSpec.shieldBlock&&Math.abs(normAngle(target.facing-Math.atan2(player.y-target.y,player.x-target.x)))<(targetSpec.shieldArc??1.1)){damage*=1-targetSpec.shieldBlock;spawnHitParticles(target.x,target.y,'#7fd0ff');if(state.messageTimer<=0)showMessage('KINETIC BARRIER // FLANK OR FINISH THE WARDEN');}
          target.hp-=damage;target.hitFlash=.12;target.suppression=1;target.awareness=1;target.dodgeTimer=Math.max(target.dodgeTimer,.18);audio?.hit(critical);spawnBlood(target.x,target.y,critical?1.5:1);
          const tally=shotHits.get(target)||{damage:0,critical:false,kill:false};tally.damage+=damage;tally.critical||=critical;shotHits.set(target,tally);
          // Short hit-stop only — keeps pace crisp.
          state.hitStop=Math.max(state.hitStop,critical?.045:.02);
          if(target.hp<=0&&!target.dead){state.hitStop=Math.max(state.hitStop,.055);killEnemy(target,critical,critical?'headshot':'shot');tally.kill=true;}
        }else if(carHit){
          if(!carHit.car.destroyed){damageVehicle(carHit.car,vehicleBallisticDamage(cfg.damage*weaponRangeFalloff(cfg,carHit.dist)*diff.playerDamage),true);spawnHitParticles(player.x+Math.cos(angle)*carHit.dist,player.y+Math.sin(angle)*carHit.dist,'#ffbb55');}
          if(pellet===0)audio?.impact?.('metal');
        }else if(pellet===0){
          let nodeHit=null,nodeBest=Infinity;
          for(const node of state.destroyNodes){if(node.dead)continue;const dx=node.x-player.x,dy=node.y-player.y,nd=Math.hypot(dx,dy),a=Math.abs(normAngle(Math.atan2(dy,dx)-angle));if(nd<ray.dist+.3&&a<Math.atan2(.55,nd)&&nd<nodeBest){nodeHit=node;nodeBest=nd;}}
          if(nodeHit){const rangeFalloff=weaponRangeFalloff(cfg,nodeBest);damageDestroyNode(nodeHit,cfg.damage*rangeFalloff*diff.playerDamage);if(!registeredHit){player.hits++;registeredHit=true;}audio?.impact?.('metal');}
          else{
            const impactDist=Math.min(ray.dist,24);
            const ix=player.x+Math.cos(angle)*impactDist*.98,iy=player.y+Math.sin(angle)*impactDist*.98;
            spawnImpactSparks(ix,iy,angle);
            if(Math.random()<.55)audio?.ricochet?.(Math.min(1,impactDist/18));
            else audio?.impact?.(ray.type===4?'glass':'concrete');
          }
        }
        for(const e of state.enemies){if(e.dead)continue;const ex=e.x-player.x,ey=e.y-player.y,along=ex*Math.cos(angle)+ey*Math.sin(angle),near=Math.abs(ex*Math.sin(angle)-ey*Math.cos(angle));if(along>0&&along<ray.dist+.4&&near<.7)e.suppression=Math.min(1,e.suppression+.32);}
        if(pellet<3){const end=target?best:carHit?carHit.dist:Math.min(ray.dist,30);pushTracer(angle,end,target?(target.z||GROUND_HEIGHT)+.5:player.z+.62);}
      }
      let anyCritical=false,anyKill=false;
      for(const tally of shotHits.values()){spawnDamageNumber(tally.damage,tally.critical,tally.kill);anyCritical||=tally.critical;anyKill||=tally.kill;}
      if(shotHits.size)showHit(anyCritical,anyKill);
      if(shouldAutoReload(player.ammo,player.reserve,player.reloading))reload(true);
    }

    function killEnemy(e,critical,method='shot'){
      if(e.dead)return;e.dead=true;const spec=ENEMY_TYPES[e.type];pushKillFeed(e,method);player.kills++;player.combo=Math.min(8,player.combo+1);player.comboTimer=3.2;state.comboPeak=Math.max(state.comboPeak,player.combo);
      const wallet=readWallet(interfaceStorage,accountUser()?.id);wallet.credits=Math.min(1000000,wallet.credits+20);saveWallet(wallet);
      const methodBonus=method==='takedown'?1.4:method==='roadkill'?1.3:method==='headshot'?1.2:1,eliteBonus=e.elite?1.75:1,gain=Math.round(spec.score*player.combo*(critical?1.25:1)*methodBonus*eliteBonus);player.score+=gain;audio?.kill();$('combo').innerHTML=`<b>x${player.combo} CHAIN</b><small>${e.elite?'ELITE // ':''}${method.toUpperCase()} +${gain}</small>`;$('combo').classList.add('show');
      if(e.objectiveGuard===state.objective&&!missionGuards(missionStages()[state.missionStage])){
        audio?.say('sector-clear',true);
        showMessage('AREA CLEAR · USE THE OBJECTIVE');
      }
      if(e.commander){const hvt=missionStages().find(s=>s.type==='hvt');audio?.say('hvt-down');showAnnouncement('HVT NEUTRALIZED',`${hvt?.title||'TARGET'} // CONFIRMED`,1.5);showComms('ARES COMMAND',hvt?.confirmComms||'Target confirmed down. Move to your next objective immediately.',4.6);state.screenShake=1;}
      else if(e.elite){showMessage(`ELITE ${spec.name} ELIMINATED`);state.screenShake=Math.max(state.screenShake,.7);}
      if(state.gore){spawnBlood(e.x,e.y,e.elite?2.2:1.55);state.bloodDecals.push({x:e.x+(Math.random()-.5)*.16,y:e.y+(Math.random()-.5)*.16,z:e.z||GROUND_HEIGHT,size:(e.elite?.5:.34)+Math.random()*.18,alpha:.72});if(state.bloodDecals.length>36)state.bloodDecals.shift();}
      // Corpses linger briefly then despawn so the district doesn't fill with bodies.
      state.corpses.push({x:e.x,y:e.y,z:e.z||GROUND_HEIGHT,type:e.type,variant:e.variant||0,elite:e.elite,commander:e.commander,dir:e.facing,fall:Math.atan2(e.y-player.y,e.x-player.x),age:0,life:CORPSE_LIFETIME});
      if(state.corpses.length>24)state.corpses.shift();
      spawnDeathParticles(e.x,e.y,e.elite?'#fff6b7':state.gore?'#8f101d':'#617176');
      if(Math.random()<(e.elite ? .86 : .36))dropPickup(e.x,e.y);
    }

    const CORPSE_LIFETIME = 4.5;
    function updateCorpses(dt){
      if(!state.corpses.length)return;
      const kept=[];
      for(const corpse of state.corpses){
        corpse.age=(corpse.age||0)+dt;
        const life=corpse.life??CORPSE_LIFETIME;
        // Fade flag for the 3D layer in the last second.
        corpse.fade=Math.max(0,Math.min(1,1-(corpse.age-(life-1.1))/1.1));
        if(corpse.age>=life){
          spawnDeathParticles(corpse.x,corpse.y,corpse.elite?'#fff6b7':'#4a5a60');
          for(let i=0;i<6;i++)state.particles.push({x:corpse.x,y:corpse.y,z:(corpse.z||GROUND_HEIGHT)+.2,vx:(Math.random()-.5)*1.4,vy:(Math.random()-.5)*1.4,vz:.4+Math.random()*1.2,gravity:5,life:.35+Math.random()*.25,max:.6,color:'#31f5db'});
          continue;
        }
        kept.push(corpse);
      }
      state.corpses=kept;
      // Blood decals also decay so the floor doesn't stay permanently stained.
      for(const decal of state.bloodDecals){decal.age=(decal.age||0)+dt;if(decal.age>12)decal.alpha=Math.max(0,(decal.alpha||.5)*(1-dt*.35));}
      state.bloodDecals=state.bloodDecals.filter(d=>(d.alpha??.5)>0.04&&(d.age||0)<18);
    }

    function openTacticalCell(x,y){return x>1&&y>1&&x<MAP_W-2&&y<MAP_H-2&&map[y][x]===0&&canMove(x+.5,y+.5,.34);}
    function findCoverPoint(e){
      let best=null,bestScore=Infinity;const radius=e.type==='wraith'?5:4,threatX=e.canSee?player.x:e.lastSeenX,threatY=e.canSee?player.y:e.lastSeenY;
      for(let y=Math.max(1,Math.floor(e.y-radius));y<=Math.min(MAP_H-2,Math.ceil(e.y+radius));y++)for(let x=Math.max(1,Math.floor(e.x-radius));x<=Math.min(MAP_W-2,Math.ceil(e.x+radius));x++){
        if(!openTacticalCell(x,y))continue;const px=x+.5,py=y+.5,hidden=!lineOfSight(threatX,threatY,px,py,GROUND_HEIGHT),wallNear=isWall(px+.7,py)||isWall(px-.7,py)||isWall(px,py+.7)||isWall(px,py-.7);if(!hidden||!wallNear)continue;
        const occupied=state.enemies.some(other=>other!==e&&!other.dead&&(Math.hypot(other.x-px,other.y-py)<1.1||other.tacticalTarget&&Math.hypot(other.tacticalTarget[0]-px,other.tacticalTarget[1]-py)<1.1));if(occupied)continue;const score=Math.hypot(px-e.x,py-e.y)+Math.abs(Math.hypot(px-threatX,py-threatY)-5)*.18;if(score<bestScore){bestScore=score;best=[px,py];}
      }
      return best;
    }
    function findFlankPoint(e){
      const tx=e.canSee?player.x:e.lastSeenX,ty=e.canSee?player.y:e.lastSeenY,base=Math.atan2(ty-e.y,tx-e.x);let best=null,score=Infinity;
      for(const side of [e.flank,-e.flank])for(const range of [3.8,5.2,2.8]){const angle=base+side*Math.PI/2,x=Math.floor(tx+Math.cos(angle)*range),y=Math.floor(ty+Math.sin(angle)*range);for(const [ox,oy] of [[0,0],[1,0],[-1,0],[0,1],[0,-1]]){if(!openTacticalCell(x+ox,y+oy))continue;const p=[x+ox+.5,y+oy+.5];const crowd=state.enemies.filter(other=>other!==e&&!other.dead&&(Math.hypot(other.x-p[0],other.y-p[1])<1.4||other.tacticalTarget&&Math.hypot(other.tacticalTarget[0]-p[0],other.tacticalTarget[1]-p[1])<1.4)).length;const cost=Math.hypot(p[0]-e.x,p[1]-e.y)+crowd*7+(side===e.flank?0:1.2);if(cost<score){score=cost;best=p;}}}return best||[tx,ty];
    }
    function findPeekPoint(e){
      const tx=e.canSee?player.x:e.lastSeenX,ty=e.canSee?player.y:e.lastSeenY,toward=Math.atan2(ty-e.y,tx-e.x);for(const direction of [e.flank,-e.flank])for(const distance of [.72,1.02,1.28]){const angle=toward+direction*Math.PI/2,px=e.x+Math.cos(angle)*distance,py=e.y+Math.sin(angle)*distance,ix=Math.floor(px),iy=Math.floor(py);if(openTacticalCell(ix,iy)&&lineOfSight(px,py,tx,ty,GROUND_HEIGHT)){e.flank=direction;return[ix+.5,iy+.5];}}return[e.x,e.y];
    }
    function findSearchPoint(e){
      e.searchAngle+=e.flank*(.75+Math.random()*.65);for(const radius of [1.2,1.8,2.4]){const x=Math.floor(e.lastSeenX+Math.cos(e.searchAngle)*radius),y=Math.floor(e.lastSeenY+Math.sin(e.searchAngle)*radius);if(openTacticalCell(x,y))return[x+.5,y+.5];}return[e.lastSeenX,e.lastSeenY];
    }
    function choosePatrolPoint(e){e.homeX??=e.x;e.homeY??=e.y;const choices=[...spawns,...DISTRICT_SPAWNS].filter(point=>Math.hypot(point[0]-e.homeX,point[1]-e.homeY)<12&&Math.hypot(point[0]-e.x,point[1]-e.y)>2.5&&canMove(point[0],point[1],.3));return choices[(Math.random()*choices.length)|0]||[e.homeX,e.homeY];}
    function moveEnemyAlongPath(e,target,dt,speedScale=1){
      const spec=ENEMY_TYPES[e.type];if(e.pathTimer<=0||!e.path.length){e.path=findPath(e.x,e.y,target[0],target[1]);e.pathTimer=.48+Math.random()*.24;}let mx=0,my=0,p=e.path[0];if(p){const dx=p[0]-e.x,dy=p[1]-e.y,d=Math.hypot(dx,dy);if(d<.22){e.path.shift();p=e.path[0];if(p){const distance=Math.hypot(p[0]-e.x,p[1]-e.y);if(distance>0){mx=(p[0]-e.x)/distance;my=(p[1]-e.y)/distance;}}}else{mx=dx/d;my=dy/d;}}
      return[mx,my,spec.speed*DIFFICULTIES[state.difficulty].enemySpeed*speedScale];
    }

    function updateEnemies(dt){
      const diff=DIFFICULTIES[state.difficulty],rules=opRules(),sprinting=input.sprint||input.gamepadSprint||input.touchSprint,quiet=(state.timeOfDay==='night'||rules.stealth)&&!sprinting&&state.muzzle<=0&&player.carIndex<0;
      const baseSight=state.timeOfDay==='day'?(rules.sightDay||12.5):(quiet?(rules.sightNight||6.4)*.85:(rules.sightNight||9.2));
      const crouched=player.carIndex<0&&player.crouch>.6&&player.slideTimer<=0,sightRange=baseSight*(crouched?.78:1);state.squadAlert=Math.max(0,state.squadAlert-dt*(quiet?1.4:1));
      for(const e of state.enemies){
        if(e.dead)continue;const spec=ENEMY_TYPES[e.type],wasReloading=e.reloadTimer>0;e.hitFlash=Math.max(0,e.hitFlash-dt);e.muzzleFlash=Math.max(0,(e.muzzleFlash||0)-dt*10);e.spawn=Math.max(0,e.spawn-dt*2.2);e.fireCooldown-=dt;e.meleeCooldown-=dt;e.pathTimer-=dt;e.dodgeTimer=Math.max(0,e.dodgeTimer-dt);e.dashCooldown-=dt;e.chargeCooldown-=dt;e.chargeTimer=Math.max(0,e.chargeTimer-dt);e.jumpCooldown=Math.max(0,e.jumpCooldown-dt);e.landingSquash=Math.max(0,e.landingSquash-dt*4);e.reactionTimer=Math.max(0,e.reactionTimer-dt);e.decisionTimer-=dt;e.suppression=Math.max(0,e.suppression-dt*.24);e.reloadTimer=Math.max(0,e.reloadTimer-dt);if(wasReloading&&e.reloadTimer<=0){e.rounds=e.magazineSize;e.combatState='engage';e.decisionTimer=0;}
        e.vehicleHitCooldown=Math.max(0,(e.vehicleHitCooldown||0)-dt);
        const dx=player.x-e.x,dy=player.y-e.y,dist=Math.max(.01,Math.hypot(dx,dy)),observing=perceptionDue(e,dt);
        if(observing)e.canSee=dist<sightRange&&enemyPerception(e,dx,dy,dist,!quiet&&(state.muzzle>0||player.carIndex>=0))&&lineOfSight(e.x,e.y,player.x,player.y,Math.max(GROUND_HEIGHT,player.z));
        const canSee=!!e.canSee;
        if(canSee){
          if(!e.hadSight){e.reactionTimer=.24+Math.random()*(state.timeOfDay==='night'?.5:.32);if(dist<11&&!e.alertSfx){audio?.enemyAlert?.(dist);e.alertSfx=true;}}
          e.awareness=Math.min(1,e.awareness+dt*(quiet?1.35:2.5));e.hadSight=true;
          if(observing){e.lastSeenX=player.x;e.lastSeenY=player.y;for(const ally of state.enemies)if(ally!==e)shareObservation(e,ally);}
        }else{
          e.hadSight=false;e.alertSfx=false;
          e.awareness=Math.max(0,e.awareness-dt*(state.squadAlert>0?.025:(quiet?.12:.08)));
          if(observing&&(state.muzzle>0||player.carIndex>=0)&&dist<10){e.lastSeenX=Math.round(player.x*2)/2;e.lastSeenY=Math.round(player.y*2)/2;e.awareness=Math.max(e.awareness,.42);}
          if(state.squadAlert>0&&dist<(quiet?7:10))e.awareness=Math.max(e.awareness,.42);
          if(dist<5.5&&e.awareness>.2){e.proxTimer=(e.proxTimer||0)-dt;if(e.proxTimer<=0){audio?.enemyNear?.(dist);e.proxTimer=.55+Math.random()*.45;}}
        }
        const targetDistance=e.tacticalTarget?Math.hypot(e.tacticalTarget[0]-e.x,e.tacticalTarget[1]-e.y):Infinity;
        if(!canSee&&['advance','flank','engage','hold'].includes(e.combatState)){e.combatState='investigate';e.tacticalTarget=[e.lastSeenX,e.lastSeenY];e.path=[];e.pathTimer=0;}
        if(e.combatState==='cover'&&targetDistance<.48){if(e.coverTimer<0)e.coverTimer=.65+Math.random()*.7;else e.coverTimer-=dt;if(e.coverTimer<=0){e.combatState='peek';e.tacticalTarget=findPeekPoint(e);e.peekTimer=.8+Math.random()*.55;e.path=[];e.pathTimer=0;}}
        else if(e.combatState==='peek'){e.peekTimer-=dt;if(e.peekTimer<=0){e.tacticalTarget=findCoverPoint(e);e.combatState=e.tacticalTarget?'cover':'retreat';e.coverTimer=-1;e.path=[];e.pathTimer=0;}}
        if(e.combatState==='investigate'&&targetDistance<.55){e.searchTimer-=dt;if(e.searchTimer<=0){e.tacticalTarget=findSearchPoint(e);e.searchTimer=.7+Math.random()*.65;e.path=[];e.pathTimer=0;}}
        const stateLocked=e.reloadTimer>0||(e.combatState==='cover'&&targetDistance<.48)||(e.combatState==='peek'&&e.peekTimer>0);
        if(e.decisionTimer<=0&&!stateLocked){
          e.decisionTimer=.52+Math.random()*.48;e.path=[];const health=e.hp/e.maxHp;
          if((health<.42||e.suppression>.58)&&!spec.noCover){e.tacticalTarget=e.combatState==='cover'&&e.tacticalTarget?e.tacticalTarget:findCoverPoint(e);e.combatState=e.tacticalTarget?'cover':'retreat';e.coverTimer=-1;}
          else if(canSee&&e.role==='rusher')e.combatState='advance';
          else if(canSee&&e.role==='sniper')e.combatState=dist<spec.preferred*.7?'retreat':dist>spec.preferred*1.35?'advance':'engage';
          else if(canSee&&e.role==='flanker'&&dist>2.2){if(e.combatState!=='flank'||targetDistance<.7){if(Math.random()<.38)e.flank*=-1;e.tacticalTarget=findFlankPoint(e);}e.combatState='flank';}
          else if(canSee&&e.role==='assault')e.combatState=dist>3.2?'advance':'hold';
          else if(canSee&&e.role==='support')e.combatState=dist>spec.preferred*1.18?'advance':dist<spec.preferred*.66?'retreat':'engage';
          else if(canSee)e.combatState=dist>spec.preferred*1.2?'advance':dist<spec.preferred*.58?'retreat':'engage';
          else if(e.awareness>.18){if(e.combatState!=='investigate')e.tacticalTarget=[e.lastSeenX,e.lastSeenY];else if(targetDistance<.55)e.tacticalTarget=findSearchPoint(e);e.combatState='investigate';}
          else{if(!e.patrolTarget||Math.hypot(e.patrolTarget[0]-e.x,e.patrolTarget[1]-e.y)<.5)e.patrolTarget=choosePatrolPoint(e);e.tacticalTarget=e.patrolTarget;e.combatState='patrol';}
        }
        let mx=0,my=0;const rage=e.rage||1,threatDx=canSee?dx:e.lastSeenX-e.x,threatDy=canSee?dy:e.lastSeenY-e.y,threatDistance=Math.max(.01,Math.hypot(threatDx,threatDy));let targetSpeed=spec.speed*diff.enemySpeed*.45;
        if(e.reloadTimer<=0&&spec.charge&&canSee&&dist>3.8&&e.chargeCooldown<=0){e.chargeTimer=.68;e.chargeCooldown=4.8+Math.random()*2;audio?.elite();}
        if(e.reloadTimer<=0&&spec.dash&&canSee&&dist>1.7&&dist<7&&e.dashCooldown<=0&&e.suppression<.5){e.dodgeTimer=.42;e.dashCooldown=2.4+Math.random()*2;}
        if(e.chargeTimer>0){mx=threatDx/threatDistance;my=threatDy/threatDistance;targetSpeed=spec.speed*diff.enemySpeed*2.15;}
        else if(e.dodgeTimer>0){mx=-threatDy/threatDistance*e.flank;my=threatDx/threatDistance*e.flank;targetSpeed=spec.speed*diff.enemySpeed*1.6;}
        else if(e.combatState==='reload'){const target=e.tacticalTarget||findCoverPoint(e);if(target)[mx,my,targetSpeed]=moveEnemyAlongPath(e,target,dt,.72);else{mx=-threatDx/threatDistance;my=-threatDy/threatDistance;targetSpeed=spec.speed*diff.enemySpeed*.65;}}
        else if(e.combatState==='retreat'){const rx=(canSee?player.x:e.lastSeenX)-e.x,ry=(canSee?player.y:e.lastSeenY)-e.y,rd=Math.max(.01,Math.hypot(rx,ry));mx=-rx/rd;my=-ry/rd;targetSpeed=spec.speed*diff.enemySpeed*.82;}
        else if(['cover','peek','flank','investigate','patrol','advance'].includes(e.combatState)){const target=e.combatState==='advance'?[player.x,player.y]:(e.tacticalTarget||[e.lastSeenX,e.lastSeenY]);[mx,my,targetSpeed]=moveEnemyAlongPath(e,target,dt,e.combatState==='patrol'?.48:e.combatState==='cover'?1.05:e.combatState==='peek'?.66:e.combatState==='flank'?.9:.76);if(e.combatState==='cover'&&targetDistance<.48){mx=0;my=0;targetSpeed=0;}}
        else if(e.combatState==='engage'){const strafe=spec.strafe??.38;mx=-dy/dist*e.flank*strafe;my=dx/dist*e.flank*strafe;targetSpeed=spec.speed*diff.enemySpeed*.72;}
        targetSpeed*=rage;
        for(const other of state.enemies){if(other===e||other.dead)continue;const sx=e.x-other.x,sy=e.y-other.y,sd=Math.hypot(sx,sy);if(sd>0&&sd<spec.radius+ENEMY_TYPES[other.type].radius+.22){mx+=sx/sd*.72;my+=sy/sd*.72;}}
        const intentLength=Math.hypot(mx,my);if(intentLength>1){mx/=intentLength;my/=intentLength;}const desiredVx=mx*targetSpeed,desiredVy=my*targetSpeed,accel=spec.accel??5.4;e.vx+=(desiredVx-e.vx)*(1-Math.exp(-dt*accel));e.vy+=(desiredVy-e.vy)*(1-Math.exp(-dt*accel));const nx=e.x+e.vx*dt,ny=e.y+e.vy*dt,blockedX=!canMoveEnemy(e,nx,e.y,spec.radius),blockedY=!canMoveEnemy(e,e.x,ny,spec.radius);
        if(e.grounded&&e.jumpCooldown<=0&&targetSpeed>1.1&&((blockedX||blockedY)||((e.combatState==='flank'||e.dodgeTimer>0)&&Math.random()<dt*.28))){e.vz=spec.body==='heavy'?3.75:4.35;e.grounded=false;e.jumpCooldown=1.8+Math.random()*2.2;}
        if(!blockedX)e.x=nx;else e.vx*=e.grounded?-.18:.72;if(!blockedY)e.y=ny;else e.vy*=e.grounded?-.18:.72;
        const enemyFloor=surfaceHeight(e.x,e.y);if(!e.grounded){e.vz-=8.9*dt;e.z+=e.vz*dt;if(e.z<=enemyFloor){e.z=enemyFloor;e.vz=0;e.grounded=true;e.landingSquash=1;}}else e.z+=(enemyFloor-e.z)*Math.min(1,dt*12);
        const movement=Math.hypot(e.vx,e.vy),moved=Math.hypot(e.x-e.lastMoveX,e.y-e.lastMoveY);if(targetSpeed>.25&&moved<.004)e.stuckTimer+=dt;else e.stuckTimer=Math.max(0,e.stuckTimer-dt*2);e.lastMoveX=e.x;e.lastMoveY=e.y;if(e.stuckTimer>.6){if(e.grounded&&e.jumpCooldown<=0){e.vz=4.35;e.grounded=false;e.jumpCooldown=2;}e.stuckTimer=0;e.flank*=-1;e.path=[];e.pathTimer=0;e.decisionTimer=0;e.vx*=.2;e.vy*=.2;}
        const desiredFacing=canSee&&e.combatState!=='retreat'?Math.atan2(dy,dx):movement>.08?Math.atan2(e.vy,e.vx):e.facing,turnDelta=normAngle(desiredFacing-e.facing),turnRate=(spec.turn??4.6)*(e.suppression>.5?.72:1);e.facing=normAngle(e.facing+Math.max(-turnRate*dt,Math.min(turnRate*dt,turnDelta)));e.anim+=dt*(1.4+movement*5.8);
        if(dist<(spec.meleeRange??.76)&&e.meleeCooldown<=0&&lineOfSight(e.x,e.y,player.x,player.y,player.z)){damagePlayer(spec.damage*(spec.meleeMult??.7)*diff.enemyDamage);e.meleeCooldown=spec.meleeRate??1.15;state.threatPulse=.35;}
        else if(canSee&&dist<11&&!state.enemies.some(other=>{if(other===e||other.dead)return false;const along=((other.x-e.x)*dx+(other.y-e.y)*dy)/(dist*dist);return along>.08&&along<.92&&Math.abs((other.x-e.x)*dy-(other.y-e.y)*dx)/dist<ENEMY_TYPES[other.type].radius+.12;})&&e.grounded&&e.reactionTimer<=0&&e.reloadTimer<=0&&e.fireCooldown<=0&&e.combatState!=='cover'&&Math.abs(normAngle(Math.atan2(dy,dx)-e.facing))<.18&&lineOfSight(e.x,e.y,player.x,player.y,Math.max(GROUND_HEIGHT,player.z))){
          const reloadTime=(spec.reloadTime??1.45)+Math.random()*.4;
          if(e.rounds<=0){e.reloadTimer=reloadTime;e.combatState='reload';e.tacticalTarget=findCoverPoint(e);e.path=[];}
          else{enemyShoot(e,dist);e.rounds--;e.burstShots--;if(e.burstShots<=0){e.burstShots=spec.burstFixed||2+((Math.random()*3)|0);e.fireCooldown=.55+Math.random()*.72;}else e.fireCooldown=1/(spec.fireRate*(e.elite?1.25:1)*(e.rageFire||1))*(.64+Math.random()*.22);if(e.rounds<=0){e.reloadTimer=reloadTime;e.combatState='reload';e.tacticalTarget=findCoverPoint(e);e.path=[];}}
        }
      }
      state.enemies=state.enemies.filter(e=>!e.dead);
    }

    function enemyShoot(e,dist){
      const spec=ENEMY_TYPES[e.type],speed=spec.projectileSpeed??5.4,travel=Math.max(.2,dist/speed),movement=Math.hypot(e.vx,e.vy),lead=spec.lead??.18,targetX=player.x+player.moveVx*travel*lead,targetY=player.y+player.moveVy*travel*lead,error=(.022+dist*.004+movement*.01+e.suppression*.075+(state.timeOfDay==='night'?.018:0))*(spec.precision??1),angle=Math.atan2(targetY-e.y,targetX-e.x)+(Math.random()-.5)*error;
      // Spawn from held-weapon height (~chest/shoulder), slightly forward of body along facing.
      const muzzleZ=(e.z||GROUND_HEIGHT)+.95;
      const fwdX=Math.cos(e.facing||angle)*.42,fwdY=Math.sin(e.facing||angle)*.42;
      const sx=e.x+fwdX,sy=e.y+fwdY;
      e.muzzleFlash=1;
      e.combatState='engage';
      state.projectiles.push({x:sx,y:sy,z:muzzleZ,dx:Math.cos(angle)*speed,dy:Math.sin(angle)*speed,dz:(player.z+.15-muzzleZ)/travel,life:2.3,damage:spec.damage*DIFFICULTIES[state.difficulty].enemyDamage,type:e.type,fromX:sx,fromY:sy});
      // Visible sparks at the muzzle so return fire is unmistakable.
      for(let i=0;i<3;i++)pushParticle({x:sx+(Math.random()-.5)*.08,y:sy+(Math.random()-.5)*.08,z:muzzleZ+(Math.random()-.3)*.1,vx:Math.cos(angle)*(1.2+Math.random())+(Math.random()-.5)*.4,vy:Math.sin(angle)*(1.2+Math.random())+(Math.random()-.5)*.4,vz:(Math.random()-.3)*.5,gravity:3,life:.08+Math.random()*.06,max:.16,color:i%2?'#ffbb55':'#ffe0a0'});
      audio?.enemyShot?.(dist);
    }

    function updateProjectiles(dt){
      for(const p of state.projectiles){
        p.life-=dt;const steps=Math.max(1,Math.ceil(Math.hypot(p.dx,p.dy)*dt/.15));
        for(let i=0;i<steps&&p.life>0;i++){
          p.x+=p.dx*dt/steps;p.y+=p.dy*dt/steps;p.z+=p.dz*dt/steps;
          const outside=p.x<0||p.y<0||p.x>=MAP_W||p.y>=MAP_H;
          const ix=Math.floor(p.x),iy=Math.floor(p.y);
          if(!outside&&map[iy]?.[ix]===4&&p.z<=WALL_HEIGHTS[4]&&!state.brokenGlass.has(glassKey(ix,iy))){shatterGlass(ix,iy);p.life=0;break;}
          if(outside||(p.z<=1&&isWall(p.x,p.y))){
            spawnImpactSparks(p.x,p.y,Math.atan2(p.dy,p.dx));
            if(Math.random()<.4)audio?.ricochet?.(.5);
            p.life=0;break;
          }
          const car=state.cars.find(vehicle=>!vehicle.destroyed&&vehicleDistance(vehicle,p.x,p.y)<.06&&p.z>0&&p.z<vehicleBounds(vehicle).height);if(car){damageVehicle(car,vehicleBallisticDamage(p.damage*(car.occupied ? .68 : .9)*extractionArmor()));spawnHitParticles(p.x,p.y,'#ffbb55');p.life=0;break;}
          const toPlayer=Math.hypot(p.x-player.x,p.y-player.y);
          // Supersonic crack when a round passes close.
          if(!p.flyby&&toPlayer<.55&&toPlayer>.32){p.flyby=true;audio?.flyby?.(toPlayer);}
          // Body volume ~ ankles to head (rounds spawn at gun height, not floor).
          if(toPlayer<.32&&p.z>player.z-.05&&p.z<player.z+1.15){damagePlayer(p.damage);p.life=0;break;}
        }
      }
      state.projectiles=state.projectiles.filter(p=>p.life>0);
    }

    function damagePlayer(amount){
      if(state.qaInvulnerable||player.hurtTimer>.06||state.finisherCam?.active)return;
      const dailyTaken=state.daily?.rules?.enemyDamage||1;
      // Family mode softens incoming damage without removing challenge.
      const familyTaken=state.familyMode?.62:1;
      let left=amount*dailyTaken*familyTaken,shieldUsed=0,armorBlocked=0;const shieldBefore=player.shield;player.shieldDelay=state.familyMode?3.4:4.25;
      if(player.shield>0){shieldUsed=Math.min(player.shield,left);player.shield-=shieldUsed;left-=shieldUsed;state.shieldFlash=1;audio?.shieldHit(shieldBefore>0&&player.shield<=0);}
      if(left>0&&player.armor>0){const ratio=player.armor/player.maxArmor;armorBlocked=Math.min(left*.5*ratio,left*.52);player.armor=Math.max(0,player.armor-left*.72);left-=armorBlocked;state.armorFlash=1;audio?.armorHit();}
      if(left>0){
        player.health=Math.max(0,player.health-left);state.damageTaken+=left;audio?.hurt();
        // Directional pain kick + reticle bloom.
        player.spread=Math.min(.18,player.spread+.05+left*.002);
        player.recoilKick=Math.min(1.2,player.recoilKick+.08+left*.004);
        player.pitch=Math.min(canvas.height*.2,player.pitch+left*.35);
        $('damageFlash').style.opacity=armorBlocked?'.48':'.78';setTimeout(()=>$('damageFlash').style.opacity='0',110);
      }
      player.hurtTimer=.2;state.screenShake=shieldUsed&&!left ? .5 : 1;rumble(shieldUsed&&!left ? .38 : .78,shieldUsed&&!left ? .55 : .92,shieldUsed&&!left?80:120);if(player.health<=0)endGame(state.wavePhase==='complete');
    }

    // Extraction vehicles are reinforced against enemy fire: losing every ride to a swarm made the
    // final phase a coin flip. Ramming, blasts and the player's own shots are unaffected.
    function extractionArmor(){return missionStages()[state.missionStage]?.type==='extract'?.4:1;}
    function damageVehicle(car,amount,playerCredit=false){
      if(car.destroyed)return;car.hp=Math.max(0,car.hp-amount);state.screenShake=Math.max(state.screenShake,.35);if(car.hp>0)return;
      car.destroyed=true;car.speed=0;spawnDeathParticles(car.x,car.y,'#ff8c57');audio?.explosion();rumble(1,1,240);
      for(let n=0;n<18;n++)pushParticle({x:car.x+(Math.random()-.5),y:car.y+(Math.random()-.5)*.7,z:.35,vx:(Math.random()-.5)*4,vy:(Math.random()-.5)*4,vz:1+Math.random()*2.2,gravity:2.5,life:.6+Math.random()*.8,max:1.4,color:n%3===0?'#55534e':n%2?'#ff9a32':'#ffdf87'});
      if(car.occupied){audio?.say('vehicle-lost',true);car.occupied=false;player.carIndex=-1;startGameplayRadio();for(let n=0;n<16;n++){const a=car.dir+n*TAU/16,ex=car.x+Math.cos(a)*1.6,ey=car.y+Math.sin(a)*1.6;if(canMove(ex,ey,.24)&&!carBlocked(ex,ey,.24,car.index)){player.x=ex;player.y=ey;break;}}player.z=GROUND_HEIGHT;}
      // Mark the wreck first: chain reactions terminate, even with overlapping cars.
      for(const enemy of state.enemies){if(enemy.dead)continue;const damage=blastDamage(Math.hypot(enemy.x-car.x,enemy.y-car.y));if(damage&&lineOfSight(car.x,car.y,enemy.x,enemy.y)){enemy.hp-=damage;enemy.hitFlash=.2;if(enemy.hp<=0)killEnemy(enemy,false,'explosion');}}
      for(const other of state.cars){if(other===car||other.destroyed)continue;const damage=blastDamage(Math.hypot(other.x-car.x,other.y-car.y));if(damage&&lineOfSight(car.x,car.y,other.x,other.y))damageVehicle(other,damage,playerCredit);}
      for(let y=Math.max(0,Math.floor(car.y-4));y<Math.min(MAP_H,car.y+4);y++)for(let x=Math.max(0,Math.floor(car.x-4));x<Math.min(MAP_W,car.x+4);x++){if(map[y][x]!==4||!blastDamage(Math.hypot(x+.5-car.x,y+.5-car.y)))continue;const ray=castRay(Math.atan2(y+.5-car.y,x+.5-car.x),car.x,car.y,4,GROUND_HEIGHT);if(ray.cellX===x&&ray.cellY===y)shatterGlass(x,y);}
      if(lineOfSight(car.x,car.y,player.x,player.y))damagePlayer(blastDamage(Math.hypot(player.x-car.x,player.y-car.y),3.8,50));
      showAnnouncement('VEHICLE DESTROYED','KEEP CLEAR OF THE BLAST',1.2);
    }

    function seedSupplies(stage){
      for(const [kind,dx,dy,weaponIndex] of [['health',-1,0],['ammo',1,0],['weapon',0,1,state.missionStage%2?5:4]]){
        const [tx,ty]=stage.target;let spot=null;
        for(let radius=0;radius<3&&!spot;radius++)for(let oy=-radius;oy<=radius&&!spot;oy++)for(let ox=-radius;ox<=radius;ox++){
          const x=Math.floor(tx+dx+ox)+.5,y=Math.floor(ty+dy+oy)+.5;
          if(canMove(x,y,.24)&&Math.hypot(x-player.x,y-player.y)>.9&&!state.pickups.some(p=>Math.hypot(p.x-x,p.y-y)<.5)){spot={x,y};break;}
        }
        if(spot&&state.pickups.length<24)state.pickups.push({kind,...spot,weaponIndex,life:3600,phase:0});
      }
    }
    function dropPickup(x,y){const needs=player.health<58?'health':player.armor<38?'armor':player.ammo<Math.max(2,weaponConfig().mag*.3)?'ammo':Math.random()<.5?'shield':'ammo';if(state.pickups.length<24)state.pickups.push({kind:needs,x,y,life:45,phase:Math.random()*TAU});}
    function updatePickups(dt){
      for(const p of state.pickups){p.life-=dt;p.phase+=dt*2.5;if(player.carIndex<0&&player.z<GROUND_HEIGHT+.65&&Math.hypot(p.x-player.x,p.y-player.y)<.62&&lineOfSight(player.x,player.y,p.x,p.y)){
        let message;
        if(p.kind==='weapon'){
          if(state.daily?.rules?.weaponLock!=null)continue;
          const cfg=WEAPONS[p.weaponIndex];if(!cfg||!weaponUnlocked(p.weaponIndex))continue;
          equipWeapon(p.weaponIndex,true);player.ammo=cfg.mag;player.reserve=Math.min(Math.ceil(cfg.reserve*1.5),player.reserve+cfg.mag);
          message=`PICKED UP ${cfg.name} · EQUIPPED`;
        }else message=collectSupply(player,p.kind,weaponConfig());
        if(!message)continue;
        showMessage(message);
        p.life=0;audio?.pickup();$('pickupFlash').style.opacity='.7';setTimeout(()=>$('pickupFlash').style.opacity='0',130);
      }}let count=0;for(const p of state.pickups)if(p.life>0)state.pickups[count++]=p;state.pickups.length=count;
    }

    const MAX_PARTICLES=72;
    function pushParticle(p){
      state.particles.push(p);
      if(state.particles.length>MAX_PARTICLES)state.particles.splice(0,state.particles.length-MAX_PARTICLES);
    }
    // Short-lived player tracers; the 3D layer draws them from a pooled set of streaks.
    function pushTracer(angle,dist,endZ){
      if(dist<.6)return;const sx=player.x+Math.cos(angle)*.35+Math.cos(angle+Math.PI/2)*.12,sy=player.y+Math.sin(angle)*.35+Math.sin(angle+Math.PI/2)*.12;
      state.tracers.push({x:sx,y:sy,z:player.z+.58,ex:player.x+Math.cos(angle)*dist,ey:player.y+Math.sin(angle)*dist,ez:endZ,life:.07,max:.07});
      if(state.tracers.length>12)state.tracers.shift();
    }
    function spawnHitParticles(x,y,color){for(let i=0;i<4;i++)pushParticle({x,y,z:.5+Math.random()*.35,vx:(Math.random()-.5)*1.6,vy:(Math.random()-.5)*1.6,vz:.2+Math.random()*1,gravity:5,life:.18+Math.random()*.1,max:.28,color});}
    function spawnImpactSparks(x,y,angle){
      const nx=-Math.cos(angle),ny=-Math.sin(angle);
      for(let i=0;i<5;i++){
        const spread=(Math.random()-.5)*.85,spd=.9+Math.random()*2;
        pushParticle({
          x,y,z:.35+Math.random()*.45,
          vx:nx*spd+Math.cos(angle+Math.PI/2)*spread,
          vy:ny*spd+Math.sin(angle+Math.PI/2)*spread,
          vz:.35+Math.random()*1.8,gravity:7.5,
          life:.14+Math.random()*.16,max:.32,
          color:i%2?'#ffbb55':'#fff2c4'
        });
      }
      for(let i=0;i<2;i++)pushParticle({x,y,z:.2+Math.random()*.15,vx:(Math.random()-.5)*.5,vy:(Math.random()-.5)*.5,vz:.12+Math.random()*.3,gravity:2,life:.22+Math.random()*.15,max:.4,color:'#8a9a9e'});
    }
    function spawnBlood(x,y,intensity=1){if(!state.gore)return;const count=Math.round(7*intensity),impact=Math.atan2(y-player.y,x-player.x),fx=Math.cos(impact),fy=Math.sin(impact),px=-fy,py=fx;for(let i=0;i<count;i++){const forward=.45+Math.random()*1.35*intensity,lateral=(Math.random()-.5)*1*intensity;pushParticle({x:x+(Math.random()-.5)*.05,y:y+(Math.random()-.5)*.05,z:.55+Math.random()*.45,vx:fx*forward+px*lateral,vy:fy*forward+py*lateral,vz:.5+Math.random()*2*intensity,gravity:7,life:.35+Math.random()*.4,max:.8,color:i%3===0?'#d62936':'#6f0711'});}}
    function spawnDeathParticles(x,y,color){for(let i=0;i<12;i++)pushParticle({x,y,z:.4+Math.random()*.4,vx:(Math.random()-.5)*2.4,vy:(Math.random()-.5)*2.4,vz:.25+Math.random()*1.2,gravity:4,life:.55+Math.random()*.35,max:1,color});}
    function updateParticles(dt){
      for(const tracer of state.tracers)tracer.life-=dt;state.tracers=state.tracers.filter(tracer=>tracer.life>0);
      for(const p of state.particles){
        p.life-=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;
        if(Number.isFinite(p.z)){
          p.vz=(p.vz||0)-(p.gravity||0)*dt;p.z=Math.max(.025,p.z+p.vz*dt);
          if(p.z<=.026){p.vz=0;if(!p.settled&&(p.color==='#6f0711'||p.color==='#d62936')){p.settled=true;if(Math.random()<.22){state.bloodDecals.push({x:p.x,y:p.y,size:.03+Math.random()*.06,alpha:.4+Math.random()*.2});if(state.bloodDecals.length>36)state.bloodDecals.shift();}}}
        }
        p.vx*=.97;p.vy*=.97;
      }
      state.particles=state.particles.filter(p=>p.life>0);
    }

    function render(){
      const w=canvas.width,h=canvas.height, shake=state.mode==='playing'?state.screenShake*4:0, sx=(Math.random()-.5)*shake,sy=(Math.random()-.5)*shake;state.camera=getRenderCamera();
      if(state.threeReady){drawRadar();return;}
      ctx.save();ctx.translate(sx,sy);renderWorld(w,h);renderSprites(w,h);renderWeapon(w,h);ctx.restore();drawRadar();
    }

    function getRenderCamera(){
      if(state.finisherCam?.active){
        const f=state.finisherCam,t=1-Math.max(0,f.timer)/Math.max(.01,f.duration),orbit=f.angle+t*1.35,dist=1.55-t*.25;
        renderCamera.x=f.x+Math.cos(orbit)*dist;renderCamera.y=f.y+Math.sin(orbit)*dist;renderCamera.z=(f.z||GROUND_HEIGHT)+.35;renderCamera.dir=Math.atan2(f.y-renderCamera.y,f.x-renderCamera.x);renderCamera.pitch=-18;return renderCamera;
      }
      if(player.carIndex<0){
        // Head bob + recoil kick + aim sway feed the real camera (2D + 3D).
        const bobLift=player.grounded?Math.abs(Math.sin(player.bob))*player.bobAmount*.018:0;
        const kick=player.recoilKick||0;
        renderCamera.x=player.x;renderCamera.y=player.y;
        renderCamera.z=player.z+bobLift-player.crouch*.22-(player.slideTimer>0?.05:0);
        renderCamera.dir=player.dir+(player.recoilYaw||0)*.35+(player.swayX||0);
        renderCamera.pitch=player.pitch-kick*canvas.height*.022+(player.swayY||0)*canvas.height*.55;
        renderCamera.roll=(player.strafe||0)*.035+(player.recoilYaw||0)*.08+(player.slideTimer>0?.05:0);
        return renderCamera;
      }
      const car=state.cars[player.carIndex],bounds=vehicleBounds(car),height=car.kind==='bus'?2:car.kind==='tricycle'?1.25:.96,minDistance=bounds.halfLength+.45;
      // Keep the whole car→camera line clear of walls (not just the end point). With no room behind
      // (e.g. a keke parked against a building), pull in and rise over the roof instead of sitting in the wall.
      const back=car.dir+Math.PI,lineClear=d=>{for(let s=.25;s<=d;s+=.15)if(blocksAt(car.x+Math.cos(back)*s,car.y+Math.sin(back)*s,height+.72))return false;return true;};
      let distance=car.kind==='bus'?4.2:2.55;
      while(distance>0&&!lineClear(distance))distance=Math.max(0,distance-.15);
      const tucked=Math.max(0,minDistance-distance),cx=car.x+Math.cos(back)*distance,cy=car.y+Math.sin(back)*distance;
      renderCamera.x=cx;renderCamera.y=cy;renderCamera.z=height+tucked*.85+(tucked>0?.35:0);renderCamera.dir=car.dir+(car.lookYaw||0);renderCamera.pitch=player.pitch*.28-(car.kind==='bus'?canvas.height*.1:24);renderCamera.roll=0;return renderCamera;
    }

    function viewFov(){return player.carIndex>=0?FOV*(1.12+Math.min(.09,Math.abs(state.cars[player.carIndex].speed)*.008)):FOV*(1-player.ads*weaponConfig().zoom)*(1+(player.jetFov||0));}

    function renderSkyline(w,h,horizon){
      ctx.save();ctx.beginPath();ctx.rect(0,0,w,Math.max(0,horizon+2));ctx.clip();
      const day=state.timeOfDay==='day',layers=day?[{count:9,base:horizon+4,color:'#42565c',alpha:.55,scale:.54},{count:11,base:horizon+7,color:'#25383e',alpha:.78,scale:.76}]:[{count:9,base:horizon+4,color:'#071018',alpha:.72,scale:.54},{count:11,base:horizon+7,color:'#09151c',alpha:.88,scale:.76}],cam=state.camera||player;
      for(let layer=0;layer<layers.length;layer++){const spec=layers[layer],span=w*1.65,pan=(cam.dir/TAU*span*(layer?1.22:.82)+state.totalTime*(layer?-.18:.1));ctx.globalAlpha=spec.alpha;
        for(let i=0;i<spec.count;i++){const bw=w*(.065+((i*29)%37)/620)*spec.scale,bh=h*(.13+((i*47+layer*23)%83)/260)*spec.scale,x=((i*span/spec.count-pan)%span+span)%span-w*.28,y=spec.base-bh;ctx.fillStyle=spec.color;ctx.fillRect(x,y,bw,bh);
          const roof=(i+layer)%3;ctx.fillStyle=layer?'#101f27':'#0a161c';if(roof===0)ctx.fillRect(x+bw*.18,y-bh*.09,bw*.64,bh*.09);else if(roof===1){ctx.beginPath();ctx.moveTo(x+bw*.18,y);ctx.lineTo(x+bw*.34,y-bh*.12);ctx.lineTo(x+bw*.76,y);ctx.fill();}else{ctx.fillRect(x+bw*.46,y-bh*.16,Math.max(1,bw*.055),bh*.16);}
          if(layer){const cols=Math.max(2,Math.floor(bw/22)),rows=Math.max(2,Math.floor(bh/24));for(let yy=1;yy<rows;yy++)for(let xx=1;xx<cols;xx++){if((xx*11+yy*7+i*3)%5>1)continue;ctx.fillStyle=day?'rgba(205,230,232,.18)':(xx+yy+i)%4===0?'rgba(255,187,85,.34)':'rgba(85,226,233,.22)';ctx.fillRect(x+xx*bw/cols,y+yy*bh/rows,Math.max(1,bw/cols*.18),Math.max(1,bh/rows*.1));}}
        }
      }
      const haze=ctx.createLinearGradient(0,horizon-h*.2,0,horizon+3);haze.addColorStop(0,day?'rgba(172,213,220,0)':'rgba(31,67,79,0)');haze.addColorStop(1,day?'rgba(178,211,215,.38)':'rgba(48,94,106,.28)');ctx.globalAlpha=1;ctx.fillStyle=haze;ctx.fillRect(0,horizon-h*.24,w,h*.25);ctx.restore();
    }

    function renderWorldLow(w,h){
      const cam=state.camera||player,day=state.timeOfDay==='day',horizon=h/2+cam.pitch-player.recoil*h*.018;
      ctx.fillStyle=day?'#6f9eac':'#07131b';ctx.fillRect(0,0,w,horizon);
      ctx.fillStyle=day?'#1b2427':'#05090c';ctx.fillRect(0,horizon,w,h-horizon);
      const fov=viewFov();
      for(let x=0;x<w;x+=5){const cameraX=2*x/w-1,angle=cam.dir+Math.atan(cameraX*Math.tan(fov/2)),hit=castRay(angle,cam.x,cam.y,40,cam.z),dist=Math.max(.001,hit.dist*Math.cos(angle-cam.dir));const line=Math.min(h*4,h/dist),wallHeight=hit.height||WALL_HEIGHTS[hit.type]||1.35,top=horizon-line*(wallHeight-cam.z),bottom=horizon+line*cam.z;depthBuffer[x]=dist;wallTopBuffer[x]=top;wallBottomBuffer[x]=bottom;ctx.drawImage(textures[hit.type]||textures[1],hit.texX,0,1,TEX,x,top,6,bottom-top);}
    }

    function renderWorld(w,h){
      if(lowRenderPreset){renderWorldLow(w,h);return;}
      const cam=state.camera||player,day=state.timeOfDay==='day',horizon=h/2+cam.pitch-player.recoil*h*.018+(player.carIndex<0?Math.sin(player.bob*2)*player.bobAmount*1.2:0);
      const sky=ctx.createLinearGradient(0,0,0,horizon);if(day){sky.addColorStop(0,'#4e87a2');sky.addColorStop(.48,'#78acbd');sky.addColorStop(.82,'#b3ced1');sky.addColorStop(1,'#dfc6a4');}else{sky.addColorStop(0,'#010307');sky.addColorStop(.52,'#07111a');sky.addColorStop(.84,'#132933');sky.addColorStop(1,'#34505a');}ctx.fillStyle=sky;ctx.fillRect(0,0,w,Math.max(0,horizon));
      ctx.save();if(!day){ctx.globalAlpha=.7;for(let i=0;i<26;i++){const px=((i*173+state.totalTime*.4-cam.dir*90)%w+w)%w,py=(i*97%(Math.max(1,horizon*.66)));ctx.fillStyle=i%7===0?'#b4dbe4':'#7699a3';ctx.fillRect(px,py,1+(i%5===0),1+(i%5===0));}}const orbX=day?((.2-cam.dir/TAU)*w*1.35%w+w)%w:((.72-cam.dir/TAU)*w*1.4%w+w)%w,orbY=Math.max(34,horizon*(day?.23:.2));ctx.fillStyle=day?'rgba(255,236,186,.96)':'rgba(214,239,242,.82)';ctx.shadowColor=day?'#ffd789':'#a6e7eb';ctx.shadowBlur=day?48:26;ctx.beginPath();ctx.arc(orbX,orbY,Math.max(day?13:7,h*(day?.028:.018)),0,TAU);ctx.fill();ctx.restore();
      renderSkyline(w,h,horizon);
      const floor=ctx.createLinearGradient(0,horizon,0,h);if(day){floor.addColorStop(0,'#526166');floor.addColorStop(.16,'#303b3f');floor.addColorStop(.6,'#171d20');floor.addColorStop(1,'#090d0f');}else{floor.addColorStop(0,'#17282d');floor.addColorStop(.16,'#0b1519');floor.addColorStop(.6,'#05090b');floor.addColorStop(1,'#020405');}ctx.fillStyle=floor;ctx.fillRect(0,horizon,w,h-horizon);
      const wet=ctx.createLinearGradient(0,horizon,0,h);wet.addColorStop(0,day?'rgba(255,219,164,.13)':'rgba(118,220,225,.12)');wet.addColorStop(.36,day?'rgba(141,178,184,.045)':'rgba(48,110,119,.025)');wet.addColorStop(1,'rgba(0,0,0,0)');ctx.fillStyle=wet;ctx.fillRect(0,horizon,w,h-horizon);
      ctx.strokeStyle=day?'rgba(210,228,226,.08)':'rgba(122,202,204,.075)';ctx.lineWidth=1;
      for(let i=1;i<12;i++){const y=horizon+(h-horizon)*(1-Math.pow(.76,i));ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();}
      for(let x=-w;x<w*2;x+=w/10){ctx.beginPath();ctx.moveTo(w/2,horizon);ctx.lineTo(x,h);ctx.stroke();}
      const rayStep=lowRenderPreset?5:w>900?2:1,fov=viewFov();
      for(let x=0;x<w;x+=rayStep){
        const cameraX=2*x/w-1,angle=cam.dir+Math.atan(cameraX*Math.tan(fov/2)),hit=castRay(angle,cam.x,cam.y,40,cam.z),dist=Math.max(.001,hit.dist*Math.cos(angle-cam.dir));
        const line=Math.min(h*4,h/dist),wallHeight=hit.height||WALL_HEIGHTS[hit.type]||1.35,top=horizon-line*(wallHeight-cam.z),bottom=horizon+line*cam.z,wallH=bottom-top;
        for(let q=0;q<rayStep&&x+q<w;q++){depthBuffer[x+q]=dist;wallTopBuffer[x+q]=top;wallBottomBuffer[x+q]=bottom;}
        ctx.drawImage(textures[hit.type]||textures[1],hit.texX,0,1,TEX,x,top,rayStep+1,wallH);
        const shade=Math.min(day?.54:.78,dist/(day?30:20)+(hit.side?.1:0));if(shade>0){ctx.fillStyle=day?`rgba(19,28,30,${shade})`:`rgba(2,8,11,${shade})`;ctx.fillRect(x,top,rayStep+1,wallH+1);}const fog=Math.max(0,Math.min(day?.34:.46,(dist-7)/(day?28:22)));if(fog>0){ctx.fillStyle=day?`rgba(174,199,201,${fog})`:`rgba(44,72,78,${fog})`;ctx.fillRect(x,top,rayStep+1,wallH+1);}
        if(dist<4.2){ctx.fillStyle=`rgba(95,216,210,${Math.max(0,.055-dist*.011)})`;ctx.fillRect(x,top,rayStep+1,wallH);}
      }
      ctx.save();ctx.globalCompositeOperation='screen';for(let i=0;i<5;i++){const px=((i*223-player.dir*w*.35)%w+w)%w,py=h*(.64+i*.07);ctx.fillStyle=`rgba(${i%2?80:255},${i%2?210:178},${i%2?215:92},${.025-i*.003})`;ctx.beginPath();ctx.ellipse(px,py,w*.09,h*.012,0,0,TAU);ctx.fill();}ctx.restore();
    }

    function renderSprites(w,h){
      const cam=state.camera||player;
      const items=[];
      for(const e of state.enemies)items.push({kind:'enemy',obj:e,dist:Math.hypot(e.x-cam.x,e.y-cam.y)});
      for(const p of state.projectiles)items.push({kind:'projectile',obj:p,dist:Math.hypot(p.x-cam.x,p.y-cam.y)});
      for(const p of state.pickups)items.push({kind:'pickup',obj:p,dist:Math.hypot(p.x-cam.x,p.y-cam.y)});
      for(const p of state.particles)items.push({kind:'particle',obj:p,dist:Math.hypot(p.x-cam.x,p.y-cam.y)});
      for(const body of state.corpses)items.push({kind:'corpse',obj:body,dist:Math.hypot(body.x-cam.x,body.y-cam.y)});
      for(const blood of state.bloodDecals)items.push({kind:'blood',obj:blood,dist:Math.hypot(blood.x-cam.x,blood.y-cam.y)});
      for(const car of state.cars)if(!car.occupied&&!car.destroyed)items.push({kind:'car',obj:car,dist:Math.hypot(car.x-cam.x,car.y-cam.y)});
      items.sort((a,b)=>b.dist-a.dist);
      const horizon=h/2+cam.pitch-player.recoil*h*.018+(player.carIndex<0?Math.sin(player.bob*2)*player.bobAmount*1.2:0),fov=viewFov();
      for(const it of items){
        const o=it.obj,dx=o.x-cam.x,dy=o.y-cam.y,dist=it.dist,angle=normAngle(Math.atan2(dy,dx)-cam.dir);if(Math.abs(angle)>fov*.7||dist<.12)continue;
        const screenX=w*(.5+Math.tan(angle)/Math.tan(fov/2)*.5),groundShift=(cam.z-GROUND_HEIGHT)*h/dist;
        if(it.kind==='enemy'){
          const spec=ENEMY_TYPES[o.type],img=sprites[o.type][o.variant||0],movement=Math.hypot(o.vx||0,o.vy||0),stride=Math.sin(o.anim),airborne=!o.grounded,runLean=Math.min(.1,movement*.025),size=h/dist*spec.scale*(o.elite?1.12:1)*(1-o.spawn*.35)*(1+Math.abs(stride)*movement*.009)*(1-(o.landingSquash||0)*.08),aspect=Math.min(.9,Math.max(.54,img.width/img.height)),sw=size*aspect*(1+(o.landingSquash||0)*.11),enemyX=screenX+stride*movement*Math.min(4,size*.016),verticalShift=(cam.z-(o.z||GROUND_HEIGHT))*h/dist,top=horizon+verticalShift-size*.52+Math.abs(stride)*size*.018*movement+(airborne?Math.abs(stride)*size*.008:0),screenLateral=(o.vx||0)*-Math.sin(cam.dir)+(o.vy||0)*Math.cos(cam.dir),flip=screenLateral<-.04;
          if(pointVisible(enemyX,top+size,dist)){ctx.fillStyle=`rgba(0,0,0,${Math.max(.08,.4-dist*.022)})`;ctx.beginPath();ctx.ellipse(enemyX,top+size*.96,sw*.43*(1-Math.min(.18,movement*.035)),size*.045,0,0,TAU);ctx.fill();}
          ctx.save();ctx.translate(enemyX,top+size*.55);ctx.rotate(screenLateral<0?-runLean:runLean);ctx.translate(-enemyX,-top-size*.55);drawBillboard(img,enemyX-sw/2,top,sw,size,dist,o.hitFlash>0?'rgba(255,255,255,.55)':null,flip);ctx.restore();
          if(dist<10&&o.spawn<=0){const bw=Math.min(o.elite?92:70,sw*.84),bx=enemyX-bw/2,by=top-9;ctx.fillStyle='rgba(0,0,0,.72)';ctx.fillRect(bx,by,bw,4);ctx.fillStyle=o.elite?'#fff0a6':spec.color;ctx.fillRect(bx,by,bw*Math.max(0,o.hp/o.maxHp),4);if(o.elite){ctx.fillStyle='#fff0a6';ctx.font='800 7px ui-monospace,monospace';ctx.textAlign='center';ctx.fillText(`ELITE ${spec.name}`,enemyX,by-4);}}
        } else if(it.kind==='car'){
          const viewAngle=normAngle(Math.atan2(player.y-o.y,player.x-o.x)-o.dir),absView=Math.abs(viewAngle),view=absView<.82?'front':absView>2.3?'rear':'side',key=viewAngle<0?`${view}Flip`:view,img=sprites.carViews?.[key]?.[o.index]||sprites.cars[o.index],ch=Math.min(h*.72,h/dist*.72),aspect=Math.max(1.45,Math.min(2.12,img.width/img.height)),cw=ch*aspect,top=horizon+groundShift-ch*.88;if(pointVisible(screenX,top+ch,dist)){ctx.fillStyle=`rgba(0,0,0,${Math.max(.12,.5-dist*.025)})`;ctx.beginPath();ctx.ellipse(screenX,top+ch*.91,cw*.42,ch*.065,0,0,TAU);ctx.fill();}drawBillboard(img,screenX-cw/2,top,cw,ch,dist);
        } else if(it.kind==='corpse'){
          const spec=ENEMY_TYPES[o.type],img=sprites[o.type][o.variant||0],bodyW=Math.min(w*.48,h/dist*spec.scale*1.05),bodyH=bodyW*.24,top=horizon+groundShift-bodyH*.28;if(pointVisible(screenX,top+bodyH,dist)){ctx.save();ctx.globalAlpha=.9;drawBillboard(img,screenX-bodyW/2,top,bodyW,bodyH,dist,o.elite?'rgba(255,228,150,.08)':null,Math.sin(o.dir||0)<0);ctx.restore();}
        } else if(it.kind==='blood'){
          const size=Math.min(h*.11,h/dist*o.size);if(pointVisible(screenX,horizon+groundShift,dist)){ctx.save();ctx.globalAlpha=o.alpha;ctx.fillStyle='#5d0710';ctx.beginPath();ctx.ellipse(screenX,horizon+groundShift,size,size*.16,normAngle(Math.atan2(dy,dx)-cam.dir),0,TAU);ctx.fill();ctx.restore();}
        } else if(it.kind==='pickup'){
          const size=Math.min(h*.19,h/dist*.42),top=horizon+groundShift-size*.12+Math.sin(o.phase)*5;drawBillboard(sprites[o.kind],screenX-size/2,top,size,size,dist);
        } else if(it.kind==='projectile'){
          const size=Math.max(4,Math.min(28,h/dist*.1)),screenY=horizon+(player.z-o.z)*h/dist;if(pointVisible(screenX,screenY,dist)){ctx.save();ctx.globalCompositeOperation='lighter';const gr=ctx.createRadialGradient(screenX,screenY,0,screenX,screenY,size);gr.addColorStop(0,'#fff');gr.addColorStop(.2,o.type==='titan'?'#ffbb55':'#ff536d');gr.addColorStop(1,'rgba(255,40,80,0)');ctx.fillStyle=gr;ctx.beginPath();ctx.arc(screenX,screenY,size,0,TAU);ctx.fill();ctx.restore();}
        } else {
          const size=Math.max(1,Math.min(8,h/dist*.025)),alpha=Math.max(0,o.life/o.max),screenY=horizon+groundShift;if(pointVisible(screenX,screenY,dist)){ctx.save();ctx.globalAlpha=alpha;ctx.fillStyle=o.color;ctx.shadowColor=o.color;ctx.shadowBlur=8;ctx.fillRect(screenX-size/2,screenY-size/2,size,size);ctx.restore();}
        }
      }
    }

    function depthAt(x){x=Math.max(0,Math.min(canvas.width-1,x|0));return depthBuffer[x]||999;}
    function pointVisible(x,y,dist){x=Math.max(0,Math.min(canvas.width-1,x|0));return dist<=depthAt(x)+.2||y<wallTopBuffer[x];}
    function drawBillboard(img,x,y,w,h,dist,flash=null,flip=false){
      const start=Math.max(0,Math.floor(x)),end=Math.min(canvas.width,Math.ceil(x+w));if(end<=start)return;
      const slice=(img,u,sx,from,to)=>{if(to<=from)return;const srcY=Math.max(0,(from-y)/h*img.height),srcH=Math.min(img.height-srcY,(to-from)/h*img.height);ctx.drawImage(img,u,srcY,1,srcH,sx,from,2,to-from);if(flash){ctx.fillStyle=flash;ctx.fillRect(sx,from,2,to-from);}};
      for(let sx=start;sx<end;sx+=2){const baseU=Math.max(0,Math.min(img.width-1,Math.floor((sx-x)/w*img.width))),u=flip?img.width-1-baseU:baseU;if(dist<=depthAt(sx)+.2)slice(img,u,sx,y,y+h);else slice(img,u,sx,y,Math.min(y+h,wallTopBuffer[sx]));}
    }

    function renderVehicleChase(w,h){
      const car=state.cars[player.carIndex],img=sprites.carViews?.rear?.[car.index]||sprites.cars?.[car.index];if(!img)return;const speed=Math.abs(car.speed),boosting=(input.jump||input.gamepadJump)&&speed>.4&&car.boost>0;
      ctx.save();if(speed>4){ctx.globalCompositeOperation='screen';ctx.strokeStyle=boosting?'rgba(255,187,85,.24)':'rgba(185,229,232,.12)';ctx.lineWidth=2;for(let i=0;i<12;i++){const x=(i*83+state.totalTime*160)%w,y=h*(.42+(i%6)*.085),length=12+speed*3;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+(x<w/2?-length:length),y+length*.18);ctx.stroke();}ctx.globalCompositeOperation='source-over';}
      const drawW=Math.min(w*.5,h*1.05),drawH=drawW*(img.height/img.width),bounce=Math.sin(state.totalTime*18)*Math.min(3,speed*.28);ctx.translate(w/2+(car.steer||0)*w*.016,h*.79+bounce);ctx.rotate(-(car.steer||0)*.035);ctx.fillStyle=`rgba(0,0,0,${.48+Math.min(.2,speed*.018)})`;ctx.beginPath();ctx.ellipse(0,drawH*.22,drawW*.39,drawH*.14,0,0,TAU);ctx.fill();ctx.shadowColor='rgba(0,0,0,.72)';ctx.shadowBlur=24;ctx.drawImage(img,-drawW/2,-drawH*.55,drawW,drawH);ctx.shadowBlur=0;if(boosting){ctx.globalCompositeOperation='lighter';ctx.fillStyle='rgba(255,171,74,.42)';ctx.shadowColor='#ff8c57';ctx.shadowBlur=28;ctx.beginPath();ctx.ellipse(0,drawH*.28,drawW*.11,drawH*.08,0,0,TAU);ctx.fill();}ctx.restore();
      ctx.save();ctx.textAlign='center';ctx.fillStyle=car.color;ctx.font=`1000 ${Math.max(17,w*.022)}px ui-monospace,monospace`;ctx.shadowColor='rgba(0,0,0,.8)';ctx.shadowBlur=8;ctx.fillText(`${String(Math.round(speed*18)).padStart(3,'0')}`,w/2,h*.91);ctx.fillStyle='rgba(222,239,239,.72)';ctx.font=`800 ${Math.max(7,w*.008)}px ui-monospace,monospace`;ctx.fillText(`KM/H  ·  HULL ${Math.ceil(car.hp)}  ·  BOOST ${Math.ceil(car.boost)}  ·  CHASE CAM`,w/2,h*.94);ctx.restore();
    }

    function renderWeapon(w,h){
      if(state.mode==='menu')return;
      if(weaponConfig().id==='dmr'&&player.ads>.6&&player.carIndex<0)return;
      const cfg=weaponConfig(),bobX=Math.sin(player.bob)*7*player.bobAmount,bobY=Math.abs(Math.cos(player.bob))*5*player.bobAmount,reloadP=player.reloading?1-player.reloadTimer/player.reloadTime:0,ads=player.ads,meleeSwing=Math.sin((1-state.melee)*Math.PI);
      if(player.carIndex>=0){renderVehicleChase(w,h);return;}
      const weaponImage=sprites.weapons?.[cfg.id];if(weaponImage?.complete&&weaponImage.naturalWidth){const drawW=Math.min(w*(player.carIndex>=0 ? .72 : 1.03),h*(player.carIndex>=0?1.18:1.72)),drawH=drawW*weaponImage.height/weaponImage.width,carShift=player.carIndex>=0?w*.18:0;ctx.save();ctx.translate(w/2+carShift+bobX*(1-ads)+meleeSwing*w*.18,h-drawH*.66+bobY*(1-ads)-ads*h*.16+player.recoil*(25-ads*9)+meleeSwing*h*.08);if(player.reloading)ctx.rotate(Math.sin(reloadP*Math.PI)*-.19);if(state.melee>0)ctx.rotate(meleeSwing*.68);ctx.shadowColor='rgba(0,0,0,.72)';ctx.shadowBlur=18;ctx.drawImage(weaponImage,-drawW/2,0,drawW,drawH);ctx.shadowBlur=0;if(state.muzzle>0){const flashY=drawH*(cfg.id==='pistol' ? .255 : .3);ctx.save();ctx.globalCompositeOperation='lighter';ctx.translate(0,flashY);ctx.fillStyle=`rgba(255,222,140,${state.muzzle})`;ctx.shadowColor='#ffb25c';ctx.shadowBlur=34;ctx.beginPath();for(let i=0;i<14;i++){const a=i/14*TAU,r=i%2?8:34*state.muzzle;ctx.lineTo(Math.cos(a)*r,Math.sin(a)*r);}ctx.closePath();ctx.fill();ctx.restore();}ctx.restore();return;}
      ctx.save();ctx.translate(w/2+bobX*(1-ads)+meleeSwing*w*.18,h+bobY*(1-ads)-ads*h*.23+player.recoil*(22-ads*8)+meleeSwing*h*.07);if(player.reloading)ctx.rotate(Math.sin(reloadP*Math.PI)*-.24);if(state.melee>0)ctx.rotate(meleeSwing*.72);
      const weaponScale=cfg.id==='pistol'?.82:cfg.id==='shotgun'?1.08:1,scale=Math.max(.72,Math.min(1.15,w/900))*(1+ads*.12)*weaponScale;ctx.scale(scale,scale);
      ctx.fillStyle='#b77862';ctx.beginPath();ctx.ellipse(-115,-16,50,24,-.25,0,TAU);ctx.ellipse(115,-16,50,24,.25,0,TAU);ctx.fill();
      const top=cfg.id==='pistol'?-126:cfg.id==='shotgun'?-172:-158;ctx.shadowColor=cfg.color;ctx.shadowBlur=16;const body=ctx.createLinearGradient(-90,top,110,-10);body.addColorStop(0,'#263b43');body.addColorStop(.5,'#111a21');body.addColorStop(1,'#05090d');ctx.fillStyle=body;ctx.strokeStyle=cfg.color;ctx.lineWidth=2;
      ctx.beginPath();ctx.moveTo(-74,-6);ctx.lineTo(-51,top+34);ctx.lineTo(-29,top);ctx.lineTo(29,top);ctx.lineTo(55,top+41);ctx.lineTo(79,-6);ctx.closePath();ctx.fill();ctx.stroke();
      ctx.shadowBlur=0;ctx.fillStyle=cfg.color;ctx.fillRect(-24,top+29,48,4);ctx.fillStyle='#091116';ctx.fillRect(-35,top+47,70,34);ctx.strokeStyle='rgba(255,255,255,.16)';ctx.strokeRect(-35,top+47,70,34);
      if(cfg.id==='shotgun'){ctx.fillStyle='#05090c';ctx.fillRect(-22,top-27,19,43);ctx.fillRect(3,top-27,19,43);ctx.strokeStyle=cfg.color;ctx.strokeRect(-22,top-27,19,43);ctx.strokeRect(3,top-27,19,43);}else{ctx.fillStyle='#a66cff';ctx.globalAlpha=.62;ctx.fillRect(-4,top+10,8,50);ctx.globalAlpha=1;ctx.fillStyle='#090d11';ctx.fillRect(-20,top-18,40,40);ctx.strokeStyle=cfg.color;ctx.strokeRect(-20,top-18,40,40);}
      if(state.muzzle>0){ctx.save();ctx.globalCompositeOperation='lighter';ctx.translate(0,top-22);ctx.fillStyle=`rgba(255,230,145,${state.muzzle})`;ctx.shadowColor='#ffbb55';ctx.shadowBlur=28;ctx.beginPath();for(let i=0;i<12;i++){const a=i/12*TAU,r=i%2?12:44*state.muzzle;ctx.lineTo(Math.cos(a)*r,Math.sin(a)*r);}ctx.closePath();ctx.fill();ctx.restore();}
      ctx.restore();
    }

    let radarUpdated=0;
    function drawRadar(){
      if(state.mode==='menu')return;const now=performance.now();if(now-radarUpdated<100)return;radarUpdated=now;
      const count=String(drawCombatRadar(rctx,map,player,state.enemies));if(radar.dataset.enemies!==count)radar.dataset.enemies=count;
      if(state.gunShop){rctx.fillStyle='#70e6f0';rctx.fillRect(5+state.gunShop.x*(radar.width-10)/MAP_W-2,5+state.gunShop.y*(radar.height-10)/MAP_H-2,4,4);}
    }

    function getAimTarget(limit=.06){let target=null,best=Infinity;for(const enemy of state.enemies){if(enemy.dead||enemy.spawn>0)continue;const dist=Math.hypot(enemy.x-player.x,enemy.y-player.y),angle=Math.abs(normAngle(Math.atan2(enemy.y-player.y,enemy.x-player.x)-player.dir)),score=angle+dist*.0008;if(angle<limit&&score<best&&lineOfSight(player.x,player.y,enemy.x,enemy.y,player.z)){best=score;target={enemy,dist};}}return target;}

    function updateHUD(){
      const cfg=weaponConfig();
      const car=player.carIndex>=0?state.cars[player.carIndex]:null,energy=car?car.boost:player.jetFuel;$('healthBar').style.width=`${player.health}%`;$('shieldBar').style.width=`${player.shield/player.maxShield*100}%`;$('armorBar').style.width=`${player.armor/player.maxArmor*100}%`;$('jetBar').style.width=`${energy}%`;$('healthValue').textContent=String(Math.ceil(player.health)).padStart(3,'0');$('shieldValue').textContent=String(Math.ceil(player.shield)).padStart(3,'0');$('armorValue').textContent=String(Math.ceil(player.armor)).padStart(3,'0');$('energyLabel').textContent=car?'BOOST':'JET';$('jetValue').textContent=String(Math.ceil(energy)).padStart(3,'0');$('shieldFx').style.opacity=String(state.shieldFlash*.9+(player.shield>0 ? .018 : 0));$('armorFx').style.opacity=String(Math.max(state.armorFlash*.42,(1-player.armor/player.maxArmor)*.28));
      document.body.classList.toggle('low-vitals',state.mode==='playing'&&player.health>0&&player.health<35);
      $('ammo').textContent=String(player.ammo).padStart(2,'0');$('reserve').textContent=`/ ${player.reserve}`;$('scoreValue').textContent=String(player.score).padStart(6,'0');$('killCount').textContent=`${String(player.kills).padStart(2,'0')} ELIMINATIONS`;
      const weaponText=car?car.name:cfg.name;
      if($('weaponName').textContent!==weaponText)$('weaponName').textContent=weaponText;
      const statusText=car?`${Math.round(Math.abs(car.speed)*3.6)} km/h · ${car.braking?'BRAKING':car.speed<-.1?'REVERSE':'DRIVE'} · Hull ${Math.ceil(Math.max(0,car.hp)/car.maxHp*100)}%`:player.reloading?'Reloading…':player.ammo===0?(player.reserve>0?'Empty · reload':'No ammunition · find supplies'):player.health<35?'Low health · find cover':player.ammo<Math.max(2,cfg.mag*.23)?'Low ammunition':cfg.mode;
      const combatStatus=$('combatStatus');if(combatStatus.textContent!==statusText)combatStatus.textContent=statusText;
      combatStatus.classList.toggle('warning',!car&&!player.reloading&&(player.ammo===0||player.health<35));
      $('ammoLine').style.opacity=car?'0':'1';$('weaponSlots').style.opacity=car?'0':'1';
      document.querySelectorAll('.weapon-slot').forEach((slot,index)=>{slot.classList.toggle('active',index===player.weaponIndex);slot.classList.toggle('locked',!weaponUnlocked(index));slot.textContent=`${index+1} ${WEAPONS[index].short}`;});
      const remaining=state.enemies.length+state.pending.length,stages=missionStages(),stage=stages[state.missionStage]||stages[0],objectiveTarget=state.objectiveTarget||stage.target,objectiveDistance=Math.hypot(objectiveTarget[0]-player.x,objectiveTarget[1]-player.y);$('waveLabel').textContent=`PHASE ${String(state.missionStage+1).padStart(2,'0')} / ${String(stages.length).padStart(2,'0')} · ${stage.code}`;$('enemyLabel').textContent=`HOSTILES ${String(remaining).padStart(2,'0')}`;$('missionLabel').textContent=`OBJECTIVE // ${state.objective}`;$('waveFill').style.width=`${Math.max(0,Math.min(100,state.missionProgress*100))}%`;$('objectiveDistance').textContent=stage.type==='defend'?`UPLINK // ${Math.round(state.missionProgress*100)}%`:stage.type==='hvt'&&state.commander?`TARGET // ${Math.ceil(Math.max(0,state.commander.hp))} ARMOR`:`OBJECTIVE // ${Math.ceil(objectiveDistance)}M`;$('objectiveDistance').style.opacity=state.wavePhase==='complete'?'0':'.88';
      const guards=missionGuards(stage);
      const directive=guards?`Clear the guard squad · ${guards} left`:missionInstruction(stage,objectiveDistance,state.missionHold,state.destroyNodes.reduce((n,node)=>n+!node.dead,0),!!car);
      let angle=normAngle(Math.atan2(objectiveTarget[1]-player.y,objectiveTarget[0]-player.x)-player.dir);
      const direction=Math.abs(angle)<.35?'Ahead':Math.abs(angle)>2.5?'Behind you':angle>0?'Right':'Left';
      const instruction=$('missionInstruction'),instructionText=`${state.missionStage+1}/${stages.length} · ${directive} · ${direction} · ${Math.ceil(objectiveDistance)}m`;
      if(instruction.textContent!==instructionText)instruction.textContent=instructionText;
      let nearby=null,nearDistance=2.5;for(const p of state.pickups){const distance=Math.hypot(p.x-player.x,p.y-player.y);if(distance<nearDistance&&lineOfSight(player.x,player.y,p.x,p.y)){nearby=p;nearDistance=distance;}}
      const hint=$('supplyHint');hint.hidden=!nearby;
      if(nearby){const name=nearby.kind==='weapon'?`${WEAPONS[nearby.weaponIndex]?.name} · walk over to equip`:nearby.kind==='health'?(player.health>=player.maxHealth?'Health full · medkit stays here':'Medkit · walk over to restore health'):nearby.kind==='ammo'?'Ammo box · walk over to refill reserve':`${nearby.kind} · walk over to collect`;if(hint.textContent!==name)hint.textContent=name;}
      const spread=(38+player.spread*170)*tacticalShotSpread(1,Math.hypot(player.moveVx,player.moveVy),player.grounded,player.sprintLock>0)*(1-player.ads*.65);$('crosshair').style.width=`${spread}px`;$('crosshair').style.height=`${spread}px`;$('crosshair').style.opacity=car?'0':String(cfg.id==='dmr'?1-Math.min(1,player.ads/.55):1-player.ads*.82);
      const precision=cfg.id==='dmr',scope=$('scopeOverlay');scope.dataset.optic=precision?'precision':'standard';scope.style.opacity=car?'0':String(Math.min(1,Math.max(0,(player.ads-.38)*1.62)));document.body.classList.toggle('precision-aim',precision&&!car&&player.ads>.55);$('zoomReadout').textContent=precision?`${(1/(1-player.ads*cfg.zoom)).toFixed(1)}×  /  NX–7`:`${(1/(1-player.ads*cfg.zoom)).toFixed(1)}X ${cfg.short} SMART OPTIC`;
      const assisted=!car&&state.autoLock&&state.lockTarget&&!state.lockTarget.dead,lock=assisted?{enemy:state.lockTarget,dist:Math.hypot(state.lockTarget.x-player.x,state.lockTarget.y-player.y)}:(!car&&player.ads>.35?getAimTarget(.065):null),targetText=lock?`${assisted?'AUTO LOCK // ':''}${lock.enemy.commander?'COMMANDER VOSS':`${lock.enemy.elite?'ELITE ':''}${ENEMY_TYPES[lock.enemy.type].name}`} // ${lock.dist.toFixed(1)}M // ${String(lock.enemy.combatState||'engage').toUpperCase()}`:'NO TARGET LOCK';$('targetReadout').textContent=targetText;$('targetReadout').style.opacity=String(!car&&lock&&(assisted||player.ads>.48) ? .94 : 0);$('targetReadout').style.color=lock?(lock.enemy.elite?'#fff0a6':'var(--cyan)'):'var(--muted)';$('crosshair').classList.toggle('locked',!!assisted);$('lockModeBadge').classList.toggle('active',state.autoLock);$('lockModeBadge').textContent=`AUTO LOCK // ${state.autoLock?'ON':'OFF'} · L1 / T`;$('lockModeBadge').style.opacity=car?'0':'1';
      const nearCar=player.carIndex<0&&state.cars.some(vehicle=>!vehicle.destroyed&&Math.hypot(vehicle.x-player.x,vehicle.y-player.y)<1.5),nearEnemy=player.carIndex<0&&state.enemies.some(enemy=>!enemy.dead&&Math.hypot(enemy.x-player.x,enemy.y-player.y)<1.58),context=car?`CHASE CAMERA // ${Math.ceil(car.hp)}% HULL // ${Math.ceil(car.boost)}% BOOST // ○ EXIT`:nearEnemy?'R3 // CINEMATIC FINISHER':nearCar?'HOLD □ // DRIVE':'';$('vehicleHud').textContent=context;$('vehicleHud').style.opacity=context?'1':'0';
      $('reloadTrack').style.opacity=player.reloading?'1':'0';$('reloadFill').style.width=player.reloading?`${(1-player.reloadTimer/player.reloadTime)*100}%`:'0%';
      const vehicleIndex=car?player.carIndex:nearbyVehicle(),vehicleButton=$('vehicleButton');
      const nearbyWreck=vehicleIndex<0&&player.carIndex<0&&state.cars.some(vehicle=>vehicle.destroyed&&vehicleDistance(vehicle,player.x,player.y)<1.6);
      vehicleButton.hidden=(vehicleIndex<0&&!nearbyWreck&&!nearGunShop())||state.mode!=='playing';vehicleButton.disabled=!!nearbyWreck&&!nearGunShop();
      const ps=!!activeGamepad&&/dualsense|wireless controller|054c/i.test(activeGamepad.id);
      if(nearbyWreck)renderVehicleButton('wreck','Destroyed · find another vehicle','');
      if(vehicleIndex>=0){const name=state.cars[vehicleIndex].name;renderVehicleButton(car?'exit':'drive',`${car?'Exit':'Drive'} ${name}`,activeGamepad?(car?(ps?'○':'B'):(ps?'□':'X')):coarsePointer?'':'E');
        $('vehicleHud').textContent=car?(activeGamepad?`LEFT STICK STEER · R2 GAS · L2 BRAKE · D-PAD RADIO · ${ps?'○':'B'} EXIT`:'WASD DRIVE · SPACE BOOST · N RADIO · E EXIT'):`${activeGamepad?`HOLD ${ps?'□':'X'}`:'E'} · DRIVE ${name}`;$('vehicleHud').style.opacity='1';}
      $('ammo').style.color=player.ammo<Math.max(2,cfg.mag*.23)?'var(--danger)':'var(--ink)';
      if(nearGunShop()&&vehicleIndex<0)renderVehicleButton('shop','Open the district armory',activeGamepad?(ps?'□':'X'):coarsePointer?'':'E');
      const missionAction=nearbyMissionAction();
      if(missionAction){
        const key=activeGamepad?(ps?'□':'X'):coarsePointer?'':'E';
        vehicleButton.hidden=false;
        vehicleButton.disabled=false;
        renderVehicleButton('use',missionAction.title,key);
        $('vehicleHud').textContent=key?`${key} · ${missionAction.title}`:missionAction.title;
        $('vehicleHud').style.opacity='1';
      }
      $('adsButton')?.classList.toggle('active',input.aim);$('jetButton')?.classList.toggle('active',player.jetting);
      $('adsButton').textContent=car?'BRAKE':'AIM';$('adsButton').setAttribute('aria-label',car?'Toggle vehicle brake':'Toggle aim down sights');
    }

    function showAnnouncement(title,sub,duration=1.8){const a=$('announcement');a.querySelector('strong').textContent=title;a.querySelector('span').textContent=sub;a.classList.add('show');state.announcementTimer=duration;}
    function showMessage(text){$('message').textContent=text;$('message').classList.add('show');state.messageTimer=1.55;}
    let hitMarkerTimer=0;
    function showHit(critical,kill=false){const m=$('hitMarker');clearTimeout(hitMarkerTimer);m.classList.toggle('critical',critical&&!kill);m.classList.toggle('kill',kill);const size=kill?44:critical?38:30;m.style.opacity='1';m.style.width=m.style.height=`${size}px`;hitMarkerTimer=setTimeout(()=>{m.style.opacity='0';m.style.width=m.style.height='30px';},kill?220:75);}
    // One number per target per shot (pellets are summed), drifting up from the reticle.
    function spawnDamageNumber(amount,critical,kill){
      const host=$('damageNumbers');if(!host||amount<1)return;
      while(host.childElementCount>=6)host.firstElementChild.remove();
      const el=document.createElement('span');el.className=`damage-number${kill?' kill':critical?' critical':''}`;el.textContent=String(Math.round(amount));
      el.style.left=`${18+Math.random()*26}px`;el.style.top=`${-12-Math.random()*16}px`;
      // A timer, not animationend: Reduce Motion disables the rise animation, so the event never fires.
      el.addEventListener('animationend',()=>el.remove(),{once:true});setTimeout(()=>el.remove(),760);host.append(el);
    }
    function pushKillFeed(e,method){
      const feed=$('killFeed');if(!feed)return;const spec=ENEMY_TYPES[e.type];
      const how=method==='roadkill'?(state.cars[player.carIndex]?.name||'VEHICLE'):method==='takedown'?'FINISHER':weaponConfig().short;
      const li=document.createElement('li');li.className=e.commander?'commander':e.elite?'elite':method==='headshot'?'headshot':'';
      const who=e.commander?'COMMANDER':`${e.elite?'ELITE ':''}${spec.name}`;
      li.append(Object.assign(document.createElement('b'),{textContent:how}),` ▸ ${who}${method==='headshot'?' · HEADSHOT':''}`);
      feed.prepend(li);while(feed.childElementCount>4)feed.lastElementChild.remove();
      setTimeout(()=>li.classList.add('fading'),3600);setTimeout(()=>li.remove(),4100);
    }

    function campaignPayload(status='active'){
      return {id:campaignCloud.id,status,arena:state.arenaId,operation:state.operation,difficulty:state.difficulty,time_of_day:state.timeOfDay,wave:Math.max(1,state.wave),score:player.score,kills:player.kills,shots:player.shots,hits:player.hits,takedowns:state.takedowns,roadkills:state.roadkills,health:Math.ceil(player.health),shield:Math.ceil(player.shield),armor:Math.ceil(player.armor),weapon_index:player.weaponIndex,elapsed_seconds:Math.floor(state.totalTime)};
    }

    const SYNC_KEY='neon-breach-sync';
    function getSyncCode(){
      try{
        const saved=localStorage.getItem(SYNC_KEY);
        if(saved&&/^[A-Z0-9]{6,24}$/.test(saved))return saved;
      }catch{}
      const bytes=new Uint8Array(10);
      (crypto.getRandomValues?crypto.getRandomValues(bytes):bytes.fill(7));
      const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let code='';
      for(let i=0;i<10;i++)code+=alphabet[bytes[i]%alphabet.length];
      try{localStorage.setItem(SYNC_KEY,code);}catch{}
      return code;
    }
    function setSyncCode(value){
      const clean=String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,24);
      if(!/^[A-Z0-9]{6,24}$/.test(clean))return getSyncCode();
      try{localStorage.setItem(SYNC_KEY,clean);}catch{}
      const input=$('settingSyncCode');if(input)input.value=clean;
      const label=$('syncCodeDisplay');if(label)label.textContent=clean;
      return clean;
    }
    function campaignHeaders(extra={}){
      return {'accept':'application/json','x-neon-profile':getSyncCode(),...extra};
    }

    async function saveCampaign(status='active',force=false){
      if(isGuest())campaignCloud.offline=true;
      if(!force&&state.mode!=='playing')return;
      const payload=campaignPayload(status),localRecord=writeLocalCampaign(status,payload);
      if(status==='active'){campaignCloud.active=localRecord;campaignCloud.id=localRecord.id;}
      else campaignCloud.active=null;
      if($('syncStatus'))$('syncStatus').textContent=localRecord.persisted?'LOCAL WORLD SAVED':'LOCAL SAVE FAILED';
      if(campaignCloud.syncing){if(force||status!=='active')campaignCloud.pendingStatus=status;return;}
      if(campaignCloud.offline){if(status!=='active')campaignCloud.records=[localRecord,...campaignCloud.records].slice(0,8);renderCampaignRecords();return;}
      campaignCloud.syncing=true;
      try{
        const response=await fetch('/api/campaigns',{method:'POST',signal:AbortSignal.timeout(8000),headers:campaignHeaders({'content-type':'application/json'}),body:JSON.stringify(payload)});
        if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))throw new Error(`save ${response.status}`);const data=await response.json();if(data.available===false)throw new Error('campaign storage unavailable');if(data.record?.id)campaignCloud.id=Number(data.record.id);if($('syncStatus'))$('syncStatus').textContent='CLOUD SAVED';
        if(status!=='active'){campaignCloud.id=null;await loadCampaignRecords();}
      }catch{campaignCloud.offline=true;useLocalCampaign();if($('syncStatus'))$('syncStatus').textContent=campaignCloud.active?'LOCAL WORLD SAVED':'LOCAL SAVE';}
      finally{campaignCloud.syncing=false;const pending=campaignCloud.pendingStatus;campaignCloud.pendingStatus=null;if(pending&&!campaignCloud.offline)saveCampaign(pending,true);}
    }

    async function loadCampaignRecords(){
      // Account-bound local checkpoints cannot be selected before session identity resolves.
      if(accountCheckPending)await accountInitialization;
      if(isGuest()){campaignCloud.offline=true;useLocalCampaign();if($('syncStatus'))$('syncStatus').textContent=campaignCloud.active||campaignCloud.records.length?'LOCAL SAVE':'DEVICE ONLY';return;}
      if($('syncStatus'))$('syncStatus').textContent='CONNECTING';
      try{
        const response=await fetch('/api/campaigns',{signal:AbortSignal.timeout(8000),headers:campaignHeaders()});if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))throw new Error(`load ${response.status}`);const data=await response.json();if(data.available===false)throw new Error('campaign storage unavailable');campaignCloud.offline=false;campaignCloud.records=Array.isArray(data.records)?data.records:[];const localActive=localCampaignState()?.active;campaignCloud.active=localActive?.checkpoint&&(!data.active||Date.parse(localActive.updated_at)>=Date.parse(data.active.updated_at||0)||localActive.elapsed_seconds===data.active.elapsed_seconds&&localActive.score===data.active.score)?localActive:data.active||null;campaignCloud.remoteBest=Number(data.best_score||0);if(data.career)for(const key of Object.keys(career))career[key]=Number(data.career[key]||0);renderCampaignRecords();renderArsenal();if($('syncStatus'))$('syncStatus').textContent='CLOUD READY';
      }catch{useLocalCampaign();if($('syncStatus'))$('syncStatus').textContent=campaignCloud.active||campaignCloud.records.length?'LOCAL SAVE':'SAVE UNAVAILABLE';}
      loadLeaderboard();
    }

    function renderArsenal(){
      renderVisualWeapons();
      const list=$('arsenalRows');if(!list)return;list.replaceChildren();
      if($('careerStatus'))$('careerStatus').textContent=`CAREER // ${career.kills} ELIMS · ${career.victories} WINS`;
      const rows=[
        ...PERKS.map(perk=>({name:perk.name,desc:`${perk.desc} · ${perk.unlock.label}`,done:meetsUnlock(perk.unlock)}))
      ];
      for(const row of rows){
        const el=document.createElement('div');el.className=`campaign-row${row.done?' victory':''}`;
        const detail=document.createElement('div'),title=document.createElement('b'),meta=document.createElement('span'),mark=document.createElement('strong');
        title.textContent=row.name;meta.textContent=row.desc;mark.textContent=row.done?'✓':'🔒';
        detail.append(title,meta);el.append(detail,mark);list.append(el);
      }
      const slots=$('weaponSlots');if(slots&&slots.childElementCount!==WEAPONS.length){slots.replaceChildren();WEAPONS.forEach((weapon,index)=>{const span=document.createElement('span');span.className='weapon-slot';span.textContent=`${index+1} ${weapon.short}`;slots.append(span);});}
      renderMedalCollection();
    }

    function renderMedalCollection(){
      const list=$('medalRows');if(!list)return;list.replaceChildren();
      let earned={};try{earned=JSON.parse(localStorage.getItem('neon-breach-medals')||'{}');}catch{}
      for(const medal of MEDAL_DEFS){
        const count=Number(earned[medal.id]||0);
        const el=document.createElement('div');el.className=`campaign-row${count?' victory':''}`;
        const detail=document.createElement('div'),title=document.createElement('b'),meta=document.createElement('span'),mark=document.createElement('strong');
        title.textContent=medal.name;meta.textContent=medal.desc;mark.textContent=count?`×${count}`:'—';
        detail.append(title,meta);el.append(detail,mark);list.append(el);
      }
    }

    const LOCAL_BOARD_KEY='neon-breach-board-v1';
    const CALLSIGN_KEY='neon-breach-callsign';
    const PARTY_KEY='neon-breach-party';
    let leaderboardOpFilter=null; // null = all operations
    let leaderboardLoading=false;
    let leaderboardRevision=0;
    let lastPublicResult=null;
    let lastLocalResult=null;
    let pendingGuestScore=null;

    function getCallsign(){
      if(accountUser())return accountUser().username.toUpperCase();
      try{
        const saved=localStorage.getItem(CALLSIGN_KEY);
        if(saved&&saved.trim().length>=2)return saved.trim().toUpperCase().slice(0,16);
      }catch{}
      return 'OPERATIVE';
    }
    function setCallsign(name){
      const clean=String(name||'').toUpperCase().replace(/[^A-Z0-9_\- ]/g,'').trim().slice(0,16);
      const final=clean.length>=2?clean:'OPERATIVE';
      try{localStorage.setItem(CALLSIGN_KEY,final);}catch{}
      const input=$('settingCallsign');if(input)input.value=final;
      return final;
    }
    function getPartyCode(){
      try{
        const saved=localStorage.getItem(PARTY_KEY);
        if(saved&&/^[A-Z0-9]{3,12}$/.test(saved))return saved;
      }catch{}
      return '';
    }
    function setPartyCode(value){
      const clean=String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,12);
      const final=clean.length>=3?clean:'';
      try{
        if(final)localStorage.setItem(PARTY_KEY,final);
        else localStorage.removeItem(PARTY_KEY);
      }catch{}
      const input=$('settingPartyCode');if(input)input.value=final;
      const badge=$('partyBadge');if(badge){badge.textContent=final?`PARTY ${final}`:'WORLD';badge.classList.toggle('active',!!final);}
      return final;
    }
    function createPartyCode(){
      const bytes=new Uint8Array(6);
      (crypto.getRandomValues?crypto.getRandomValues(bytes):bytes.fill(3));
      const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let code='';
      for(let i=0;i<6;i++)code+=alphabet[bytes[i]%alphabet.length];
      return setPartyCode(code);
    }
    function readLocalBoard(){
      try{const raw=JSON.parse(localStorage.getItem(LOCAL_BOARD_KEY)||'[]');return Array.isArray(raw)?raw:[];}catch{return [];}
    }
    function writeLocalBoard(entries){
      try{localStorage.setItem(LOCAL_BOARD_KEY,JSON.stringify(entries.slice(0,200)));}catch{}
    }
    function pushLocalBoard(entry){
      // Client-side best-per-callsign+op mirror of server upsert
      const board=readLocalBoard();
      const callsign=String(entry.callsign||'OPERATIVE').toUpperCase();
      const operation=Number(entry.operation||0);
      const day=new Date(entry.at).toISOString().slice(0,10);
      const idx=board.findIndex(r=>String(r.callsign||'').toUpperCase()===callsign&&Number(r.operation||0)===operation&&(r.difficulty||'operative')===(entry.difficulty||'operative')&&Number.isFinite(Number(r.at))&&new Date(Number(r.at)).toISOString().slice(0,10)===day);
      if(idx>=0){
        if(Number(entry.score)>Number(board[idx].score||0))board[idx]=entry;
      }else board.push(entry);
      board.sort((a,b)=>Number(b.score||0)-Number(a.score||0)||Number(b.at||0)-Number(a.at||0));
      writeLocalBoard(board);
      return board;
    }
    function boardToEntries(board,mineCallsign){
      const me=String(mineCallsign||getCallsign()).toUpperCase();
      // Best per callsign for display list
      const best=new Map();
      for(const e of board||[]){
        const key=String(e.callsign||'OPERATIVE').toUpperCase();
        const score=Number(e.score||e.best_score||0);
        const prev=best.get(key);
        if(!prev||score>Number(prev.score||0))best.set(key,e);
      }
      return [...best.values()]
        .sort((a,b)=>Number(b.score||b.best_score||0)-Number(a.score||a.best_score||0))
        .slice(0,50)
        .map((e,i)=>({
          rank:i+1,
          callsign:e.callsign||'OPERATIVE',
          best_score:Number(e.score||e.best_score||0),
          kills:Number(e.kills||0),
          grade:e.grade||'—',
          victory:!!e.victory,
          difficulty:e.difficulty||'operative',
          operation:e.operation??0,
          you:String(e.callsign||'').toUpperCase()===me,
          at:e.at||0
        }));
    }
    function mergeBoards(remote,local){
      const map=new Map();
      const key=e=>`${String(e.callsign||'').toUpperCase()}|${Number(e.operation||0)}`;
      for(const e of [...(remote||[]),...(local||[])]){
        const score=Number(e.score||e.best_score||0);
        if(score<=0)continue;
        const k=key(e);
        const prev=map.get(k);
        if(!prev||score>Number(prev.score||0)){
          map.set(k,{
            callsign:e.callsign||'OPERATIVE',
            score,
            kills:Number(e.kills||0),
            grade:e.grade||'—',
            victory:!!e.victory,
            difficulty:e.difficulty||'operative',
            operation:e.operation??0,
            at:e.at||0
          });
        }
      }
      return [...map.values()].sort((a,b)=>b.score-a.score||b.at-a.at);
    }

    async function loadLeaderboard(){
      const revision=++leaderboardRevision;
      if(leaderboardLoading)return;
      leaderboardLoading=true;
      const period=$('rankPeriod')?.value||'all';
      const difficulty=$('rankDifficulty')?.value||'all';
      const status=$('leaderboardStatus');if(status)status.textContent='LOADING…';
      const party=getPartyCode();
      let local=readLocalBoard();
      if(leaderboardOpFilter!=null)local=local.filter(e=>Number(e.operation||0)===leaderboardOpFilter);
      if(difficulty!=='all')local=local.filter(e=>e.difficulty===difficulty);
      if(period!=='all'){
        const now=new Date(),today=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate());
        local=local.filter(e=>Number(e.at)>=today-(period==='weekly'?6:0)*86400000);
      }
      let remote=[];
      let source='device';
      try{
        const qs=new URLSearchParams();
        if(party)qs.set('party',party);
        if(leaderboardOpFilter!=null)qs.set('operation',String(leaderboardOpFilter));
        qs.set('period',period);qs.set('difficulty',difficulty);
        {
          const data=await fetchJson(`/api/leaderboard?${qs}`);
          if(data.available!==false&&Array.isArray(data.entries)){
            remote=data.entries.map(e=>({
              callsign:e.callsign,
              score:Number(e.best_score||e.score||0),
              kills:Number(e.kills||0),
              grade:e.grade||'—',
              victory:!!e.victory||Number(e.victories||0)>0,
              difficulty:e.difficulty,
              operation:e.operation,
              at:e.at||0
            }));
            source=party?'PARTY'
              :data.source==='netlify'?'WORLD BOARD'
              :data.source==='party'?'PARTY LAN'
              :'CLOUD';
          }
        }
      }catch{}
      leaderboardLoading=false;
      if(revision!==leaderboardRevision){loadLeaderboard();return;}
      // Never mix unsubmitted device scores into a cloud rank.
      const merged=source==='device'?local:remote;
      renderLeaderboard(boardToEntries(merged));
      if(status){
        const partyBit=party?`PARTY ${party} · `:'';
        if(!merged.length)status.textContent=partyBit+(source==='device'?'DEVICE ONLY · NO SCORES':'NO SCORES IN THIS FILTER');
        else if(source==='PARTY')status.textContent=`PARTY ${party} · LIVE`;
        else if(source==='WORLD BOARD')status.textContent='WORLD BOARD · UPDATES EVERY 30s';
        else if(source==='PARTY LAN')status.textContent='PARTY LAN · LIVE';
        else if(source==='CLOUD')status.textContent='CLOUD RANKS';
        else status.textContent=`${partyBit}DEVICE · ${merged.length} RUNS`;
      }
    }

    async function submitPartyScore(payload){
      const callsign=getCallsign();
      const party=getPartyCode();
      const entry={
        callsign,
        score:Math.max(0,Math.floor(Number(payload.score)||0)),
        kills:Math.max(0,Math.floor(Number(payload.kills)||0)),
        grade:String(payload.grade||'—').slice(0,2),
        victory:!!payload.victory,
        operation:Number(payload.operation||0),
        difficulty:payload.difficulty||'operative',
        time_of_day:payload.time_of_day||'day',
        elapsed_seconds:Math.floor(Number(payload.elapsed_seconds??state.totalTime)||0),
        party:party||undefined,
        at:Date.now()
      };
      lastPublicResult=null;lastLocalResult=entry;
      const share=$('shareScoreButton');if(share){delete share.dataset.rank;delete share.dataset.resultUrl;share.textContent='Share local score';}
      const publishStatus=$('resultPublishStatus');
      if(publishStatus){publishStatus.classList.remove('hidden');publishStatus.textContent='Saved on this device. Publishing public result…';}
      $('downloadScoreButton')?.classList.remove('hidden');
      pushLocalBoard(entry);
      if(entry.score<=0){if(publishStatus)publishStatus.textContent='Saved on this device. Zero-score runs are not submitted to the leaderboard.';return null;}
      let rank=null;
      $('guestPostScore')?.classList.toggle('hidden',!isGuest());
      if(isGuest()){
        // Guest scores stay local; signing up from the debrief posts this exact run.
        pendingGuestScore=payload;
        if(publishStatus)publishStatus.textContent='Saved on this device. Create an account to post this score to the world leaderboard.';
      }else{
      try { lastPublicResult=await publishResult(entry); } catch {}
      if(share&&lastPublicResult)share.textContent='Share public result';
      if(publishStatus)publishStatus.textContent=lastPublicResult?'Public result available. Anyone with the link can view it. Updating leaderboard…':'Saved on this device. Public result unavailable; you can still share score text or download a scoreboard.';
      try{
        const data=await fetchJson('/api/leaderboard',{
          method:'POST',
          headers:{'content-type':'application/json',accept:'application/json'},
          body:JSON.stringify(entry)
        });
        {
          if(Array.isArray(data.entries))renderLeaderboard(boardToEntries(data.entries.map(e=>({
            callsign:e.callsign,score:e.best_score||e.score,kills:e.kills,grade:e.grade,victory:e.victory,difficulty:e.difficulty,operation:e.operation,at:e.at
          }))));
          rank=data.rank||null;
          state.lastScoreSource=party?'PARTY':data.source==='party'?'LAN':'WORLD';
          if(publishStatus)publishStatus.textContent=lastPublicResult?'Result published and leaderboard updated. Anyone with the result link can view it.':'Leaderboard updated. Public result link unavailable; share score text or download your scoreboard.';
          if(rank)showMessage(`${party?'PARTY':'BOARD'} RANK #${rank} // ${callsign}`);
          return rank;
        }
      }catch{}
      }
      const local=boardToEntries(readLocalBoard().filter(e=>leaderboardOpFilter==null||Number(e.operation||0)===leaderboardOpFilter));
      state.lastScoreSource='DEVICE';
      if(publishStatus&&!isGuest())publishStatus.textContent=lastPublicResult?'Public result available. Leaderboard unavailable; the rank below is device-only.':'Saved on this device. Leaderboard and public result unavailable; share score text or download your scoreboard.';
      renderLeaderboard(local);
      const hit=local.find(e=>e.you&&Number(e.best_score)===entry.score);
      rank=hit?.rank||null;
      if(rank)showMessage(`DEVICE RANK #${rank} // ${callsign}`);
      return rank||null;
    }

    function sendTelemetry(event,extra={}){
      try{
        const body=JSON.stringify({event,difficulty:state.difficulty,...extra});
        if(navigator.sendBeacon){
          const blob=new Blob([body],{type:'application/json'});
          if(navigator.sendBeacon('/api/telemetry',blob))return;
        }
        fetch('/api/telemetry',{method:'POST',headers:{'content-type':'application/json'},body,keepalive:true}).catch(()=>{});
      }catch{}
    }

    function renderLeaderboard(entries){
      const list=$('leaderboardRows');if(!list)return;list.replaceChildren();
      if(!entries.length){
        const row=document.createElement('div');row.className='campaign-row';
        row.innerHTML='<div><b>NO SCORES FOR THESE FILTERS</b><span>Change the mission, period, or difficulty filters, or finish a mission. Device-only scores are not public ranks.</span></div><strong>—</strong>';
        list.append(row);return;
      }
      for(const entry of entries.slice(0,15)){
        const row=document.createElement('div');
        const rank=entry.rank||1;
        row.className=`lb-row${entry.you?' you':''}${rank===1?' top1':rank===2?' top2':rank===3?' top3':''}`;
        const op=OPERATIONS[Number(entry.operation)||0];
        const rankEl=document.createElement('div');rankEl.className='lb-rank';rankEl.textContent=rank<=3?['🥇','🥈','🥉'][rank-1]:String(rank).padStart(2,'0');
        const mid=document.createElement('div');
        const name=document.createElement('div');name.className='lb-name';name.textContent=entry.you?`${entry.callsign} · YOU`:entry.callsign;
        const meta=document.createElement('span');meta.className='lb-meta';
        meta.textContent=`${entry.victory?'WIN':'RUN'} · ${entry.grade||'—'} · ${entry.kills||0} ELIMS · ${(op?.short||'OP').toUpperCase()} · ${String(entry.difficulty||'operative').toUpperCase()}`;
        mid.append(name,meta);
        const score=document.createElement('div');score.className='lb-score';score.textContent=Number(entry.best_score||entry.score||0).toLocaleString();
        row.append(rankEl,mid,score);list.append(row);
      }
    }

    async function shareText(text,title='NEON BREACH',url=location.href){
      try{
        if(navigator.share){await navigator.share({title,text,url});return true;}
      }catch{}
      try{
        await navigator.clipboard.writeText(text);
        showMessage('Copied to clipboard');
        return true;
      }catch{
        showMessage('Could not share — copy the link from the address bar');
        return false;
      }
    }
    function shareInvite(){
      const party=getPartyCode();
      let url=location.href.split('?')[0].split('#')[0];
      if(party)url+=`?party=${encodeURIComponent(party)}`;
      shareText(`Play NEON BREACH with me — tactical FPS from Lummy Labs.\n${url}\n${party?`Join party ${party} and beat my score!`:'Beat my score on the party board!'}`,'NEON BREACH');
    }
    function shareLastScore(){
      const btn=$('shareScoreButton');
      const score=btn?.dataset.score||readBestScore();
      const grade=btn?.dataset.grade||'—';
      const kills=btn?.dataset.kills||0;
      const rank=btn?.dataset.rank;
      const callsign=getCallsign();
      const url=lastPublicResult?resultUrl(lastPublicResult):new URL('/',location.origin).href;
      const label=lastPublicResult?'Public result (client-reported)':'Device-only result';
      shareText(`${callsign} scored ${Number(score).toLocaleString()} on NEON BREACH (grade ${grade}, ${kills} elims).\n${label}\nCan you beat that?\n${url}`,'NEON BREACH',url);
    }

    function lookScale(){return Math.max(.4,Math.min(1.8,state.lookSens||prefs.lookSens||1));}
    function turnLook(delta){if(player.carIndex>=0){const car=state.cars[player.carIndex];car.lookYaw=Math.max(-1.1,Math.min(1.1,(car.lookYaw||0)+delta));}else player.dir=normAngle(player.dir+delta);}
    function pitchSign(){return state.invertY||prefs.invertY?-1:1;}

    function renderCampaignRecords(){
      const history=$('campaignHistory');if(!history)return;history.replaceChildren();const active=campaignCloud.active,records=campaignCloud.records.filter(record=>record.status!=='active').slice(0,3);$('continueButton').classList.toggle('hidden',!active);$('continueButton').textContent='Continue';
      const play=document.querySelector('#screenMain [data-goto="screenOps"]');if(play){play.textContent=active?'New campaign':'Play';play.classList.toggle('primary',!active);play.classList.toggle('secondary',!!active);}
      const visible=active?[active,...records]:records;if(!visible.length){const row=document.createElement('div');row.className='campaign-row';row.innerHTML='<div><b>NO OPERATIONS RECORDED</b><span>Your campaign outcomes will appear here.</span></div><strong>—</strong>';history.append(row);updateBestScore();return;}
      for(const record of visible){const row=document.createElement('div'),status=record.status==='active'?'IN PROGRESS':record.status==='victory'?'MISSION WON':record.status==='failed'?'MISSION FAILED':'CAMPAIGN CLOSED';row.className=`campaign-row ${record.status}`;const detail=document.createElement('div'),title=document.createElement('b'),meta=document.createElement('span'),score=document.createElement('strong');title.textContent=`${status} // ${OPERATIONS[Number(record.operation)||0]?.short||'FS'} PHASE ${String(Math.max(1,Number(record.wave||1))).padStart(2,'0')}`;meta.textContent=`${String(record.time_of_day||'day').toUpperCase()} · ${String(record.difficulty||'operative').toUpperCase()} · ${Number(record.kills||0)} ELIMS`;score.textContent=Number(record.score||0).toLocaleString();detail.append(title,meta);row.append(detail,score);history.append(row);}updateBestScore();
    }

    function readBestScore(){try{return Number(localStorage.getItem('neon-breach-best')||0);}catch{return 0;}}
    function saveBestScore(score){const previous=readBestScore(),isBest=score>previous;if(isBest){try{localStorage.setItem('neon-breach-best',String(score));}catch{}}updateBestScore();return isBest;}
    function updateBestScore(){const best=Math.max(readBestScore(),campaignCloud.remoteBest||0);$('bestScoreTitle').textContent=`BEST RUN // ${String(best).padStart(6,'0')}`;}

    function frame(t){
      if(document.body.classList.contains('multiplayer-active')){if(!frame.multiplayerSuspended){audio?.stopMenuMusic?.();frame.multiplayerSuspended=true;}state.lastTime=t;requestAnimationFrame(frame);return;}
      if(frame.multiplayerSuspended){frame.multiplayerSuspended=false;if(state.mode==='menu')audio?.startMenuMusic?.();}
      const elapsed=Math.max(0,(t-state.lastTime)/1000||0),dt=Math.min(.033,elapsed);state.lastTime=t;
      updateGamepad(dt);update(dt,Math.min(.5,elapsed));
      // Always refresh the shared camera from the live player — when Three.js is
      // active, render() no longer runs every frame, and a stale state.camera
      // freezes the view so the player looks "stuck" even though x/y advance.
      state.camera=getRenderCamera();
      if(!state.threeReady)render();
      else drawRadar();
      requestAnimationFrame(frame);
    }

    function syncFire(){input.fire=input.shiftFire||input.pointerFire;}
    document.addEventListener('pointerdown',()=>{if(state.mode==='playing'&&audio?.ctx?.state!=='running')audio?.resume();},{capture:true});
    function setKey(code,value){if(code==='KeyW'||code==='ArrowUp')input.forward=value;if(code==='KeyS'||code==='ArrowDown')input.back=value;if(code==='KeyA'||code==='ArrowLeft')input.left=value;if(code==='KeyD'||code==='ArrowRight')input.right=value;if(code==='ShiftLeft'||code==='ShiftRight'){input.shiftFire=value;syncFire();}if(code==='KeyQ')input.sprint=value;if(code==='Space')input.jump=value;if(code==='ControlLeft'||code==='ControlRight')input.crouchHold=value;}
    addEventListener('keydown',e=>{
      if(state.mode==='playing'&&audio?.ctx?.state!=='running')audio?.resume();
      if(state.mode==='paused'&&(e.code==='Escape'||e.code==='KeyP')){e.preventDefault();resumeGame();return;}
      if(state.mode==='playing'&&(e.code==='Escape'||e.code==='KeyP')&&!e.repeat){e.preventDefault();pauseGame();return;}
      if(state.mode!=='playing')return;
      if(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code))e.preventDefault();
      setKey(e.code,true);
      if(e.code==='Space'&&!e.repeat)startJump();
      if(e.code==='KeyC'&&!e.repeat)toggleCrouch();
      if(e.code==='KeyR'&&!e.repeat)reload();
      if(e.code==='KeyF'&&!e.repeat)meleeTakedown();
      if(e.code==='KeyE'&&!e.repeat)toggleVehicle();
      if(e.code==='KeyT'&&!e.repeat)toggleAutoLock();
      if(e.code==='KeyB'&&!e.repeat)toggleNightVision();
      if(/^Digit[1-6]$/.test(e.code)&&!e.repeat)equipWeapon(Number(e.code.slice(-1))-1);
      if(e.code==='KeyM'&&!e.repeat)toggleAudio();
      if(e.code==='KeyN'&&!e.repeat&&!e.target.closest?.('input,select,textarea'))cycleRadioStation(1);
    });
    addEventListener('keyup',e=>setKey(e.code,false));
    // Only clear keys on real window blur — never auto-pause (that trapped players).
    addEventListener('blur',()=>{releaseDragLook();Object.keys(input).forEach(k=>{if(typeof input[k]==='boolean')input[k]=false;});input.gamepadAimValue=0;moveAxis={x:0,y:0};});
    addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(resize,80);});
    matchMedia('(orientation:portrait)').addEventListener('change',()=>{resetTouchInputs();resize();});
    document.addEventListener('fullscreenchange',()=>{resetTouchInputs();resize();const button=$('screenModeButton');if(button){button.textContent=document.fullscreenElement?'EXIT':'SCREEN';button.setAttribute('aria-label',document.fullscreenElement?'Exit fullscreen and unlock orientation':'Try landscape fullscreen');}});
    document.addEventListener('mousemove',e=>{
      if(state.mode!=='playing'||coarsePointer)return;
      if(document.pointerLockElement===canvas){
        const sens=lookScale(),inv=pitchSign();
        turnLook(e.movementX*.00225*sens);
        player.pitch=Math.max(-canvas.height*.2,Math.min(canvas.height*.2,player.pitch-e.movementY*.32*sens*inv));
        return;
      }
      // Primary drag works with a trackpad when an embedded browser denies lock.
      if(primaryLook||freeLook||input.aim){
        const mx=e.movementX||(freeLookLast?e.clientX-freeLookLast.x:0),my=e.movementY||(freeLookLast?e.clientY-freeLookLast.y:0);
        freeLookLast={x:e.clientX,y:e.clientY};
        const sens=lookScale(),inv=pitchSign();
        turnLook(mx*.0045*sens);
        player.pitch=Math.max(-canvas.height*.2,Math.min(canvas.height*.2,player.pitch-my*.65*sens*inv));
      }
    });
    document.addEventListener('mousedown',e=>{
      if(state.mode!=='playing')return;
      audio?.resume();
      if(e.target.closest?.('button,select,input,a'))return;
      if(e.button===0){
        if(!coarsePointer&&document.pointerLockElement!==canvas){primaryLook=true;freeLookLast={x:e.clientX,y:e.clientY};e.preventDefault();requestLock();}
        else{input.pointerFire=true;syncFire();}
      }
      if(e.button===2){input.aim=true;freeLook=true;freeLookLast={x:e.clientX,y:e.clientY};}
    });
    document.addEventListener('mouseup',e=>{if(e.button===0){primaryLook=false;freeLookLast=null;input.pointerFire=false;syncFire();}if(e.button===2){input.aim=false;freeLook=false;freeLookLast=null;}});
    document.addEventListener('pointercancel',releaseDragLook);
    document.addEventListener('pointerlockerror',pointerCaptureFailed);
    document.addEventListener('wheel',e=>{if(state.mode==='playing'){e.preventDefault();cycleWeapon(e.deltaY>0?1:-1);}},{passive:false});
    document.addEventListener('pointerlockchange',()=>{
      pointerHeld=document.pointerLockElement===canvas;
      if(pointerHeld){primaryLook=false;freeLookLast=null;pointerWanted=true;if(state.mode==='playing')showMessage('MOUSE LOOK CAPTURED // ESC RELEASES LOOK');return;}
      // Esc / focus loss: release look, keep simulation running so movement still works.
      if(!coarsePointer&&state.mode==='playing'&&pointerWanted){
        pointerWanted=false;
        showMessage('MOUSE LOOK RELEASED // CLICK VIEW TO RECAPTURE · WASD STILL MOVES');
      }
    });
    document.addEventListener('visibilitychange',()=>{if(document.hidden&&state.mode==='playing')pauseGame();});
    addEventListener('pagehide',()=>{if(state.mode==='playing'||state.mode==='paused')saveCampaign('active',true);});
    canvas.addEventListener('contextmenu',e=>e.preventDefault());
    // Invisible hit target stays above the Three canvas so clicks always recapture look.
    canvas.style.pointerEvents='auto';
    canvas.style.zIndex='2';

    document.querySelectorAll('[data-difficulty]').forEach(btn=>btn.addEventListener('click',()=>{document.querySelectorAll('[data-difficulty]').forEach(b=>b.classList.remove('active'));btn.classList.add('active');state.difficulty=btn.dataset.difficulty;updateMissionOptionsSummary();}));
    document.querySelectorAll('[data-time]').forEach(btn=>btn.addEventListener('click',()=>setMissionTime(btn.dataset.time)));
    bindMenuNav();
    $('autoLockButton')?.addEventListener('click',toggleAutoLock);
    $('goreButton')?.addEventListener('click',toggleGore);
    $('deployButton')?.addEventListener('click',()=>startGame());
    $('continueButton')?.addEventListener('click',()=>campaignCloud.active&&startGame(campaignCloud.active));
    $('resumeButton')?.addEventListener('click',()=>{
      if(state.mode==='paused'){resumeGame();return;}
      const next=state.mode==='victory'?nextCampaignChapter():null;
      if(!next){startGame();return;}
      returnToTitle();
      state.arenaId=next.arena;
      try{localStorage.setItem('neon-breach-arena',next.arena);}catch{}
      setOperation(next.operation);
      showMenuScreen('screenDeploy');
    });
    $('quitButton')?.addEventListener('click',()=>{const debrief=state.mode==='victory'||state.mode==='gameover';returnToTitle();if(debrief)showMenuScreen('screenOps');});
    $('dailyButton')?.addEventListener('click',()=>{if(state.daily)clearDaily();else engageDaily();});
    $('inviteButton')?.addEventListener('click',()=>{playUiClick('confirm');shareInvite();});
    $('shareInviteButton')?.addEventListener('click',()=>{playUiClick('confirm');shareInvite();});
    $('shareScoreButton')?.addEventListener('click',()=>{playUiClick('confirm');shareLastScore();});
    $('refreshRanksButton')?.addEventListener('click',()=>{playUiClick('toggle');loadLeaderboard();});
    function toggleAudio(){
      ensureAudio();
      state.muted=!state.muted;
      $('audioButton').textContent=state.muted?'○':'◉';
      $('audioButton')?.setAttribute('aria-label',state.muted?'Unmute audio':'Mute audio');
      // If unmuting into a zero volume, restore a working level.
      if(!state.muted&&(state.masterVolume??0)<=0)applyMasterVolume(28,{persist:true,fromUser:false});
      const base=Math.max(0.0001,state.masterVolume??window.__NEON_VOLUME__??.28);
      if(audio?.setMuted)audio.setMuted(state.muted);
      else if(audio?.master)audio.master.gain.value=state.muted?0:base;
      liveRadio.setVolume(radioVolume*(state.masterVolume??.28),state.muted);updateRadioLabel();
      if(!state.muted){
        if(state.mode==='menu')audio?.startMenuMusic?.();
        showMessage?.(state.mode==='menu'||state.mode==='paused'?`Audio on · ${Math.round((state.masterVolume||.28)*100)}%`:'Audio on');
      }else showMessage?.('Audio muted');
    }
    $('audioButton')?.addEventListener('click',toggleAudio);

    function setupTouch(){
      if(!coarsePointer)return;const joy=$('joystickZone'),knob=$('joystickKnob'),look=$('lookZone');let joyId=null,lookId=null,lastLook={x:0,y:0};
      $('objectiveBox').appendChild($('missionComms'));
      resetTouchInputs=()=>{joyId=lookId=null;lastLook={x:0,y:0};moveAxis={x:0,y:0};input.pointerFire=input.sprint=input.touchSprint=input.jump=false;syncFire();knob.style.transform='translate(0,0)';};
      joy.addEventListener('pointerdown',e=>{joyId=e.pointerId;joy.setPointerCapture(e.pointerId);updateJoy(e);});
      joy.addEventListener('pointermove',e=>{if(e.pointerId===joyId)updateJoy(e);});
      const endJoy=e=>{if(e.pointerId===joyId){joyId=null;moveAxis={x:0,y:0};input.touchSprint=false;knob.style.transform='translate(0,0)';}};joy.addEventListener('pointerup',endJoy);joy.addEventListener('pointercancel',endJoy);
      function updateJoy(e){const r=joy.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2,dx=e.clientX-cx,dy=e.clientY-cy,len=Math.hypot(dx,dy),max=42,k=Math.min(1,max/Math.max(max,len));moveAxis={x:dx/max*k,y:dy/max*k};knob.style.transform=`translate(${dx*k}px,${dy*k}px)`;const forward=-dy/max,run=player.carIndex<0&&forward>=.9&&Math.abs(dx)<-dy*.7;if(run&&!input.touchSprint)player.crouchToggle=false;input.touchSprint=run;}
      look.addEventListener('pointerdown',e=>{lookId=e.pointerId;lastLook={x:e.clientX,y:e.clientY};look.setPointerCapture(e.pointerId);});
      look.addEventListener('pointermove',e=>{if(e.pointerId!==lookId||state.mode!=='playing')return;const dx=e.clientX-lastLook.x,dy=e.clientY-lastLook.y;lastLook={x:e.clientX,y:e.clientY};const sens=lookScale(),inv=pitchSign();turnLook(dx*.006*sens);player.pitch=Math.max(-canvas.height*.2,Math.min(canvas.height*.2,player.pitch-dy*.85*sens*inv));});
      const endLook=e=>{if(e.pointerId===lookId)lookId=null;};look.addEventListener('pointerup',endLook);look.addEventListener('pointercancel',endLook);
      const fire=$('fireButton');fire.addEventListener('pointerdown',e=>{e.preventDefault();input.pointerFire=true;syncFire();fire.setPointerCapture(e.pointerId);});fire.addEventListener('pointerup',()=>{input.pointerFire=false;syncFire();});fire.addEventListener('pointercancel',()=>{input.pointerFire=false;syncFire();});
      $('reloadButton').addEventListener('pointerdown',e=>{e.preventDefault();reload();});
      $('weaponButton').addEventListener('pointerdown',e=>{e.preventDefault();cycleWeapon(1);});
      const readout=document.querySelector('#hud .bottom-right');readout.setAttribute('role','button');readout.setAttribute('aria-label','Switch weapon');readout.addEventListener('pointerdown',e=>{if(player.carIndex>=0)return;e.preventDefault();cycleWeapon(1);});
      $('meleeButton').addEventListener('pointerdown',e=>{e.preventDefault();meleeTakedown();});
      $('crouchButton')?.addEventListener('pointerdown',e=>{e.preventDefault();toggleCrouch();});
      const jet=$('jetButton');jet.addEventListener('pointerdown',e=>{e.preventDefault();input.jump=true;startJump();jet.setPointerCapture(e.pointerId);});jet.addEventListener('pointerup',()=>input.jump=false);jet.addEventListener('pointercancel',()=>input.jump=false);
      const ads=$('adsButton');ads.addEventListener('pointerdown',e=>{e.preventDefault();input.aim=!input.aim;ads.setAttribute('aria-pressed',String(input.aim));});
      $('lockButton').addEventListener('pointerdown',e=>{e.preventDefault();toggleAutoLock();});
      $('pauseButton').addEventListener('pointerdown',e=>{e.preventDefault();pauseGame();});
    }

    if(new URLSearchParams(location.search).has('qa')){
      window.__NEON_QA__={
        snapshot:()=>({mode:state.mode,operation:state.operation,wave:state.wave,wavePhase:state.wavePhase,missionStage:state.missionStage,missionProgress:state.missionProgress,missionHold:state.missionHold,objective:state.objective,pending:state.pending.length,enemies:state.enemies.length,corpses:state.corpses.length,bloodDecals:state.bloodDecals.length,brokenGlass:state.brokenGlass.size,airborneEnemies:state.enemies.filter(enemy=>!enemy.grounded).length,score:player.score,kills:player.kills,shots:player.shots,hits:player.hits,z:player.z,vz:player.vz,grounded:player.grounded,jetFuel:player.jetFuel,health:player.health,shield:player.shield,armor:player.armor,shieldDelay:player.shieldDelay,ads:player.ads,autoLock:state.autoLock,lockTarget:state.lockTarget?.type||null,gore:state.gore,ammo:player.ammo,weapon:weaponConfig().id,carIndex:player.carIndex,melee:state.melee,destroyLive:state.destroyNodes.filter(n=>!n.dead).length,destroyTotal:state.destroyNodes.length,commanderAbility:state.commander?.activeAbility||null,cloakTimer:state.commander?.cloakTimer||0,tutorialStep:state.tutorialStep,timeOfDay:state.timeOfDay,finisherCam:!!state.finisherCam?.active,comboPeak:state.comboPeak,damageTaken:state.damageTaken,daily:state.daily?.id||null,opId:currentOp()?.id||null,crouch:player.crouch,sliding:player.slideTimer>0,speed:Math.hypot(player.moveVx,player.moveVy),tracers:state.tracers.length}),
        completePhase:()=>{state.qaInvulnerable=true;const def=missionStages()[state.missionStage];if(def?.type==='defend'){state.missionHold=0;}else if(def?.type==='destroy'){for(const node of state.destroyNodes){node.hp=0;node.dead=true;}advanceMission();}else if(def?.type==='hvt'){const boss=state.enemies.find(enemy=>enemy.commander&&!enemy.dead);if(boss)killEnemy(boss,false);else advanceMission();}else if(def?.type==='extract')window.__NEON_QA__.completeExtraction();else if(state.missionStage<missionStages().length-1)advanceMission();},
        // Board a live vehicle and park it on the beacon; the extract tick arms and confirms it.
        completeExtraction:()=>{const def=missionStages()[state.missionStage];if(state.mode!=='playing'||def?.type!=='extract')return false;if(player.carIndex<0){const index=state.cars.findIndex(car=>!car.destroyed&&!car.occupied);if(index<0)return false;state.cars[index].occupied=true;player.carIndex=index;}const car=state.cars[player.carIndex];[car.x,car.y]=def.beacon;car.speed=0;Object.assign(player,{x:car.x,y:car.y,z:.62,vz:0,grounded:true});return true;},
        teleport:(x=player.x,y=player.y)=>{player.x=Number(x);player.y=Number(y);player.z=surfaceHeight(player.x,player.y);player.vz=0;player.grounded=true;},
        skipWait:()=>{state.waveTimer=0;state.spawnTimer=0},
        setInvulnerable:(value=true)=>{state.qaInvulnerable=!!value;},
        // Park the occupied vehicle with a clear run-up toward a cover; returns that cover's index.
        ramSetup:()=>{
          const car=state.cars[player.carIndex];if(!car)return -1;const covers=ARENA_COVERS[state.arenaId];
          for(let i=0;i<covers.length;i++){const c=covers[i];if(c.knocked)continue;for(const dir of [0,Math.PI/2,Math.PI,-Math.PI/2]){const sx=c.x-Math.cos(dir)*3.4,sy=c.y-Math.sin(dir)*3.4,old={x:car.x,y:car.y,dir:car.dir};Object.assign(car,{x:sx,y:sy,dir});
            let clear=true;for(let d=0;d<=2.2;d+=.2)if(!canMoveVehicle(sx+Math.cos(dir)*d,sy+Math.sin(dir)*d,player.carIndex)){clear=false;break;}
            if(clear){car.speed=0;player.x=car.x;player.y=car.y;player.dir=dir;return i;}Object.assign(car,old);}}
          return -1;
        },
        vehicleProbe:()=>{const index=player.carIndex,car=state.cars[index];if(!car)return null;const {halfLength:L,halfWidth:W}=vehicleBounds(car),c=Math.cos(car.dir),s=Math.sin(car.dir),hits=[];for(const a of [-L,0,L])for(const b of [-W,0,W]){const px=car.x+a*c-b*s,py=car.y+a*s+b*c;const why=isWall(px,py)?(coverAt(px,py)?'cover':'wall'):carBlocked(px,py,.1,index)?'car':null;if(why)hits.push(`${a>0?'front':a<0?'rear':'mid'}/${b>0?'L':b<0?'R':'C'}:${why}`);}return {x:+car.x.toFixed(2),y:+car.y.toFixed(2),dir:+car.dir.toFixed(2),speed:+car.speed.toFixed(2),fits:canMoveVehicle(car.x,car.y,index),hits};},
        coverState:i=>({knocked:!!ARENA_COVERS[state.arenaId][i]?.knocked,count:ARENA_COVERS[state.arenaId].filter(c=>c.knocked).length}),
        combatFeedbackTest:()=>{
          state.enemies=[];state.projectiles=[];state.tracers=[];$('killFeed').replaceChildren();$('damageNumbers').replaceChildren();
          // Find a clear 5m lane from the player's current spot so the test works in every arena layout.
          let lane=0;for(let a=0;a<Math.PI*2;a+=Math.PI/8){const ex=player.x+Math.cos(a)*3.5,ey=player.y+Math.sin(a)*3.5;if(castRay(a,player.x,player.y,8,GROUND_HEIGHT).dist>=5&&canMove(ex,ey,.3)){lane=a;break;}}
          Object.assign(player,{z:GROUND_HEIGHT,carIndex:-1,dir:lane,pitch:0,ads:1,fireCooldown:0,reloading:false,ammo:Math.max(5,player.ammo),recoil:0,recoilKick:0,recoilYaw:0,swayX:0,swayY:0,spread:0});
          setAutoLock(true,false,false);spawnEnemy('wraith',[player.x+Math.cos(lane)*3.5,player.y+Math.sin(lane)*3.5]);const e=state.enemies[state.enemies.length-1];e.hp=1;state.lockTarget=e;shoot();
          return {dead:!!e.dead,tracers:state.tracers.length,feed:[...document.querySelectorAll('#killFeed li')].map(li=>li.textContent),numbers:document.querySelectorAll('#damageNumbers .damage-number.kill').length,killMarker:$('hitMarker').classList.contains('kill'),corpseFall:state.corpses.at(-1)?.fall!=null};
        },
        tacticalProbe:()=>{
          const savedPlayer={...player},savedEnemies=state.enemies,savedProjectiles=state.projectiles,savedAlert=state.squadAlert,savedInitial=state.initialWaveCount;
          try{
            state.enemies=[];state.projectiles=[];state.squadAlert=0;
            Object.assign(player,{x:12,y:36,z:GROUND_HEIGHT,carIndex:-1,dir:0});
            spawnEnemy('wraith',[8,36]);const guard=state.enemies[0];
            Object.assign(guard,{facing:0,perceptionTimer:0,decisionTimer:99,fireCooldown:99,combatState:'advance'});
            updateEnemies(.1);const observed=guard.canSee&&guard.lastSeenX===12&&guard.lastSeenY===36;
            player.x=36;guard.combatState='advance';updateEnemies(.11);
            const searchesLastKnown=!guard.canSee&&guard.combatState==='investigate'&&guard.lastSeenX===12&&guard.tacticalTarget[0]===12;
            state.enemies=[];player.x=12;
            spawnStorySquad([['wraith',12,36],['specter',12,36]],true);
            const safeEntries=state.enemies.length>0&&state.enemies.every(e=>Math.hypot(e.x-player.x,e.y-player.y)>=8&&canMove(e.x,e.y,.34)&&(!lineOfSight(player.x,player.y,e.x,e.y,player.z)||Math.cos(player.dir)*(e.x-player.x)+Math.sin(player.dir)*(e.y-player.y)<=Math.hypot(e.x-player.x,e.y-player.y)*.5));
            return {observed,searchesLastKnown,safeEntries,count:state.enemies.length};
          }finally{Object.assign(player,savedPlayer);state.enemies=savedEnemies;state.projectiles=savedProjectiles;state.squadAlert=savedAlert;state.initialWaveCount=savedInitial;}
        },
        setAim:(value=true)=>{input.aim=!!value;},
        setAutoLock:(value=true)=>setAutoLock(!!value,false,false),
        setMissionStage:(stage=0)=>setMissionStage(Math.max(0,Math.min(missionStages().length-1,stage|0))),
        setOperation:(index=0)=>{if(state.mode==='menu')setOperation(index,false);},
        setLandingTest:(x,y)=>{player.x=x;player.y=y;player.z=surfaceHeight(x,y)+.7;player.vz=-1;player.grounded=false;input.jump=false;player.moveVx=player.moveVy=0;return surfaceHeight(x,y);},
        besideVehicle:(index=0)=>{const car=state.cars[index];for(const offset of [Math.PI/2,-Math.PI/2,0,Math.PI]){const x=car.x+Math.cos(car.dir+offset)*1.5,y=car.y+Math.sin(car.dir+offset)*1.5;if(canMove(x,y,.24)&&!carBlocked(x,y,.24)){player.x=x;player.y=y;player.z=GROUND_HEIGHT;player.grounded=true;player.vz=0;player.moveVx=player.moveVy=0;return true;}}return false;},
        radioStatus:()=>({...liveRadio.status(),station:radioStation,volume:radioVolume,muted:state.muted,vehicle:state.cars[player.carIndex]?.kind||null,synthSteps:audio?.radioStep||0}),
        vehicleCamera:()=>{const cam=getRenderCamera(),car=state.cars[player.carIndex];return car?{clearance:vehicleDistance(car,cam.x,cam.y),eyeHeight:cam.z+.72,roofHeight:vehicleBounds(car).height}:null;},
        touchInput:()=>({x:moveAxis.x,y:moveAxis.y,fire:input.pointerFire,aim:input.aim,sprint:input.sprint||input.touchSprint,jump:input.jump}),
        worldSnapshot:()=>({arena:state.arenaId,layoutVersion:state.layoutVersion,cells:map.map(row=>row.slice()),cars:state.cars.map(c=>({kind:c.kind,color:c.color,name:c.name,x:c.x,y:c.y,hp:c.hp,destroyed:!!c.destroyed}))}),
        prepareDestructionTest:()=>{state.enemies=[];state.projectiles=[];player.carIndex=-1;for(const car of state.cars)car.occupied=false;const car=state.cars[6];car.x=12;car.y=36;car.dir=0;car.hp=car.maxHp=vehicleIntegrity(car.kind);car.destroyed=false;Object.assign(player,{x:8,y:36,z:GROUND_HEIGHT,dir:0,pitch:0,recoil:0,recoilKick:0,recoilYaw:0,swayX:0,swayY:0,fireCooldown:0});setAutoLock(false,false,false);equipWeapon(0,true);},
        fireTestRound:()=>{player.ammo=Math.max(1,player.ammo);player.recoil=player.recoilKick=player.recoilYaw=player.pitch=player.swayX=player.swayY=0;player.dir=0;shoot();},
        checkpointInfo:()=>captureCheckpoint(state,player,accountUser()?.id),
        resumeInfo:()=>state.qaResumeInfo,
        prepareCheckpointTest:()=>{state.enemies=[];beginOperation(2);state.missionHold=13.25;state.missionSpawnStep=1;state.totalTime=41.5;player.ammo=7;player.reserve=66;player.health=63;for(const car of state.cars)car.occupied=false;player.carIndex=5;const car=state.cars[5];car.occupied=true;car.speed=0;car.hp=230;player.x=car.x;player.y=car.y;player.z=.62;state.brokenGlass.add(glassKey(5,3));if(state.enemies[0])state.enemies[0].hp=34;pauseGame();},
        prepareGlassTest:()=>{state.enemies=[];state.projectiles=[];for(const car of state.cars)car.occupied=false;Object.assign(player,{carIndex:-1,x:5.5,y:1.7,z:GROUND_HEIGHT,dir:Math.PI/2,pitch:0,recoil:0,recoilKick:0,recoilYaw:0,swayX:0,swayY:0,fireCooldown:0});setAutoLock(false,false,false);equipWeapon(0,true);player.ammo=weaponConfig().mag;player.reserve=weaponConfig().reserve;player.fireCooldown=0;player.reloading=false;player.reloadTimer=0;},
        damageCommander:(fraction=.4)=>{const boss=state.enemies.find(e=>e.commander&&!e.dead);if(boss)boss.hp=Math.max(1,boss.hp-boss.maxHp*fraction);},
        setFlight:(value=true)=>{if(value)startJump();input.jump=!!value;},
        equipWeapon:(index=0)=>equipWeapon(index),
        setAmmo:(ammo,reserve)=>{player.ammo=ammo;player.reserve=reserve;player.reloading=false;player.reloadTimer=0;},
        ammoState:()=>({ammo:player.ammo,reserve:player.reserve,magSize:player.magSize,reloading:player.reloading,reloadTime:player.reloadTime,weaponReload:weaponConfig().reload,weapon:weaponConfig().id,shots:player.shots}),
        supplyTest:(kind='health')=>{player.health=50;player.reserve=0;state.pickups.push({kind,x:player.x,y:player.y,weaponIndex:5,life:30,phase:0});updatePickups(.01);return {health:player.health,reserve:player.reserve,weapon:weaponConfig().id};},
        melee:()=>meleeTakedown(),
        damageNearestRelay:(amount=40)=>{const node=nearestLiveNode();if(node)damageDestroyNode(node,amount);return !!node;},
        triggerBossPhase:()=>{const boss=state.enemies.find(e=>e.commander&&!e.dead);if(!boss)return false;const def=missionStages()[state.missionStage];const phases=def?.boss?.phases||[];if(boss.phase>=phases.length)return false;boss.hp=Math.max(1,boss.maxHp*phases[boss.phase].at-1);return true;}
      };
    }
    window.__NEON_3D__={
      world:{map,WALL_HEIGHTS,GROUND_HEIGHT,MAP_W,MAP_H,STAIR_ZONES,covers:WORLD_COVERS,coverLayouts:ARENA_COVERS,arenas:CAMPAIGN_ARENAS,enemyTypes:ENEMY_TYPES,weapons:WEAPONS},
      frame:()=>{
        // Never reuse a stale camera snapshot — always recompute from player.
        threeFrame.mode=state.mode;threeFrame.timeOfDay=state.timeOfDay;threeFrame.totalTime=state.totalTime;
        threeFrame.camera=getRenderCamera();state.camera=threeFrame.camera;
        threeFrame.player=player;threeFrame.enemies=state.enemies;threeFrame.cars=state.cars;threeFrame.corpses=state.corpses;threeFrame.bloodDecals=state.bloodDecals;threeFrame.brokenGlass=state.brokenGlass;threeFrame.projectiles=state.projectiles;threeFrame.pickups=state.pickups;threeFrame.particles=state.particles;threeFrame.tracers=state.tracers;threeFrame.muzzle=state.muzzle;threeFrame.melee=state.melee;threeFrame.screenShake=state.screenShake;threeFrame.fov=viewFov();threeFrame.missionStage=state.missionStage;threeFrame.stage=missionStages()[state.missionStage];threeFrame.missionProgress=state.missionProgress;threeFrame.objectiveTarget=state.objectiveTarget;threeFrame.wavePhase=state.wavePhase;threeFrame.gore=state.gore;threeFrame.commander=state.commander;threeFrame.destroyNodes=state.destroyNodes;threeFrame.finisherCam=state.finisherCam;
        threeFrame.opId=currentOp()?.id||null;
        window.__NEON_3D__.world.MAP_W=MAP_W;window.__NEON_3D__.world.MAP_H=MAP_H;threeFrame.arenaId=state.arenaId;threeFrame.layoutVersion=state.layoutVersion;
        threeFrame.nightVision=state.mode==='playing'&&state.nightVision;threeFrame.viewMode=state.viewMode;threeFrame.civilians=state.civilians;threeFrame.gunShop=state.gunShop;
        return threeFrame;
      },
      ready:(options={})=>{state.threeReady=!options.fallback;if(state.threeReady){document.body.classList.add('three-ready');resolveWorldReady?.();}else document.body.classList.add('three-fallback');},
      fail:(error)=>{state.threeReady=false;$('deployButton').disabled=false;const screen=$('webglErrorScreen'),text=$('webglErrorText');if(text&&error)text.textContent=`The 3D renderer could not start (${String(error.message||error).slice(0,140)}). Update your browser or enable hardware acceleration to continue.`;screen?.classList.remove('hidden');}
    };
    const webglProbe=document.createElement('canvas');
    let webgl2Available=false;try{webgl2Available=!!webglProbe.getContext('webgl2');}catch{}
    if(compatibilityMode)window.__NEON_3D__.ready({fallback:true});
    else if(webgl2Available)import('/scene3d.js').catch(error=>window.__NEON_3D__.fail(error));
    else window.__NEON_3D__.fail(new Error('WebGL2 context unavailable'));
    if('serviceWorker' in navigator)addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}));
    let preferredTime='day',preferredAutoLock=true,preferredGore=true,preferredOperation=0;try{preferredTime=localStorage.getItem('neon-breach-time')||'day';preferredAutoLock=localStorage.getItem('neon-breach-auto-lock')!=='off';preferredGore=localStorage.getItem('neon-breach-gore')!=='off';preferredOperation=Number(localStorage.getItem('neon-breach-operation')||0);}catch{}
    {const requested=new URLSearchParams(location.search).get('operation');const index=OPERATIONS.findIndex(op=>op.id===requested);if(index>=0)preferredOperation=index;}
    // Join party via shared link ?party=CODE
    try{
      const partyParam=new URLSearchParams(location.search).get('party');
      if(partyParam)setPartyCode(partyParam);
      else setPartyCode(getPartyCode());
    }catch{setPartyCode(getPartyCode());}
    getSyncCode();
    for(const id of ['rankPeriod','rankDifficulty'])$(id)?.addEventListener('change',()=>loadLeaderboard());
    $('downloadScoreButton')?.addEventListener('click',()=>{if(lastPublicResult||lastLocalResult)downloadScorecard(lastPublicResult||lastLocalResult);});
    // Guest progress on this device belongs to the account the guest creates or signs in to.
    addEventListener('neon-guest-upgraded',({detail:{from,to}})=>{
      mergeWallets(interfaceStorage,from,to);
      mergeBadges(interfaceStorage,from,to);
      try{const local=JSON.parse(localStorage.getItem(LOCAL_CAMPAIGN_KEY)||'null');if(local?.owner===from){local.owner=to;if(local.active?.checkpoint?.owner===from)local.active.checkpoint.owner=to;localStorage.setItem(LOCAL_CAMPAIGN_KEY,JSON.stringify(local));}}catch{}
    });
    $('guestBoardSignup')?.addEventListener('click',()=>showAccountGate('Create an account or sign in to post your scores to the world leaderboard. Your guest campaign stays saved on this device.'));
    $('guestPostScore')?.addEventListener('click',()=>showAccountGate('Create an account or sign in to post this run to the world leaderboard. Your guest progress on this device comes with you.'));
    const accountInitialization=initializeAccounts(user=>{if(user&&!user.guest&&pendingGuestScore){const run=pendingGuestScore;pendingGuestScore=null;$('guestPostScore')?.classList.add('hidden');submitPartyScore(run);}if(user){$('settingCallsign').value=user.username;startCommunity(loadLeaderboard);if(!accountCheckPending)loadCampaignRecords();}else if(state.mode==='playing')pauseGame();}).finally(()=>{accountCheckPending=false;});
    setMissionTime(preferredTime,false);setAutoLock(preferredAutoLock,false,false);setGore(preferredGore,false);setOperation(preferredOperation,false);renderArsenal();renderDailyPanel();updateBestScore();loadCampaignRecords();initAssets();resize();setupTouch();render();runBootSplash();armMenuMusicOnGesture();sendTelemetry('loaded');requestAnimationFrame(frame);
