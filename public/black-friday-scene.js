import {BLACK_FRIDAY_BUILDINGS} from './black-friday-layout.js';
import {blackFridayRect} from './black-friday-data.js';
// Real source texture maps from the film, loaded once and shared across the district.
export function createBlackFridayDistrict(THREE,{onLoad}={}){
 const root=new THREE.Group();root.name='Black Friday · Philadelphia department store district';root.visible=false;
 const loader=new THREE.TextureLoader();const texture=(name,repeat=1,color=false)=>{const t=loader.load(`/assets/black-friday/${name}.webp`,()=>onLoad?.());t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(repeat,repeat);t.anisotropy=4;if(color)t.colorSpace=THREE.SRGBColorSpace;return t;};
 const surface=(base,repeat=1)=>new THREE.MeshStandardMaterial({map:texture(base+'_diff',repeat,true),normalMap:texture(base+'_nor',repeat),roughnessMap:texture(base+'_rough',repeat),normalScale:new THREE.Vector2(.4,.4),roughness:.9});
 const asphalt=surface('asphalt_02',8),paving=surface('concrete_pavement',8),brick=surface('red_brick_03',2),darkBrick=surface('brick_wall_02',2),plaster=surface('plastered_wall_04',2);
 const plain=c=>new THREE.MeshStandardMaterial({color:c,roughness:.8});const curb=plain(0xb7b2a3),trim=plain(0xd9c9aa),red=plain(0x7b171c),metal=plain(0x3d3931),glass=new THREE.MeshStandardMaterial({color:0x263f50,metalness:.6,roughness:.22});
 const box=(x,y,z,w,h,d,m)=>{const o=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);o.position.set(x,y,z);o.castShadow=h>.5;o.receiveShadow=true;root.add(o);return o;};
 box(48,-.1,24,100,.15,52,paving);box(48,-.005,24,96,.035,4.8,asphalt);box(24,-.004,24,4.8,.035,48,asphalt);
 for(const z of [21.5,26.5])box(48,.045,z,96,.09,.16,curb);for(const x of [21.5,26.5])box(x,.045,24,.16,.09,48,curb);
 for(const [x,z,turn] of [[24,.7,0],[24,47.3,0],[.7,24,1],[95.3,24,1]]){box(x,.45,z,turn?.2:3.8,.3,turn?3.8:.2,red);for(const d of [-1.3,1.3])box(x+(turn?0:d),.2,z+(turn?d:0),.12,.5,.12,metal);}
 // Visible sealed perimeter matches the physical boundary cells.
 for(const [x,z,w,d] of [[48,.5,96,1],[48,47.5,96,1],[.5,24,1,48],[95.5,24,1,48]])box(x,1.5,z,w,3,d,curb);
 // Open outer loop and broad connecting boulevards for sustained driving.
 for(const z of [5,42])box(48,.014,z,92,.035,5,asphalt);
 for(const x of [3.5,44.5,72,92.5])box(x,.014,24,4,.035,41,asphalt);
 const line=plain(0xe4c87c);for(let a=2;a<47;a+=2.8){if(Math.abs(a-24)<3)continue;box(a,.022,24,1.5,.015,.055,line);box(24,.023,a,.055,.015,1.5,line);}
 const panePoints=[];let i=0;
 for(const o of BLACK_FRIDAY_BUILDINGS){const r=blackFridayRect(o);if(r.x+r.w/2<0||r.x-r.w/2>96||r.y+r.d/2<0||r.y-r.d/2>48)continue;
  const store=o.name==='Store';box(r.x,r.h/2,r.y,r.w,r.h,r.d,store?plaster:(i++%2?brick:darkBrick));box(r.x,r.h+.08,r.y,r.w+.15,.16,r.d+.15,trim);
  for(let x=r.x-r.w/2+.5;x<r.x+r.w/2-.3;x+=.9)for(let h=store?2.8:1.4;h<r.h-.4;h+=1.1){panePoints.push([x,h,r.y+r.d/2+.018,0]);panePoints.push([x,h,r.y-r.d/2-.018,Math.PI]);}
  for(let z=r.y-r.d/2+.5;z<r.y+r.d/2-.3;z+=.9)for(let h=1.4;h<r.h-.4;h+=1.1){panePoints.push([r.x-r.w/2-.018,h,z,-Math.PI/2]);panePoints.push([r.x+r.w/2+.018,h,z,Math.PI/2]);}
 }
 const panes=new THREE.InstancedMesh(new THREE.PlaneGeometry(.38,.58),glass,panePoints.length),dummy=new THREE.Object3D();panePoints.forEach(([x,y,z,turn],i)=>{dummy.position.set(x,y,z);dummy.rotation.set(0,turn,0);dummy.updateMatrix();panes.setMatrixAt(i,dummy.matrix);});root.add(panes);
 const sx=33.5,front=20;const warm=new THREE.MeshStandardMaterial({color:0xeac48b,emissive:0xffab48,emissiveIntensity:.55,roughness:.32});box(sx,.8,front+.02,8.4,1.25,.08,warm);for(let a=-4.1;a<=4.2;a+=.84)box(sx+a,.8,front+.09,.045,1.4,.12,metal);box(sx,1.5,front+.58,9.1,.12,1.25,red);box(sx,2.1,front+.07,6,.85,.12,metal);
 const c=document.createElement('canvas');c.width=1024;c.height=160;const ctx=c.getContext('2d');ctx.fillStyle='#211e1a';ctx.fillRect(0,0,1024,160);ctx.fillStyle='#f3d886';ctx.font='bold 76px sans-serif';ctx.textAlign='center';ctx.fillText('DEPARTMENT STORE',512,108);const sign=new THREE.Mesh(new THREE.PlaneGeometry(5.8,.8),new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(c)}));sign.position.set(sx,2.1,front+.145);root.add(sign);
 const pole=plain(0x313b35),bulb=new THREE.MeshStandardMaterial({color:0xffdc9a,emissive:0xffb65c,emissiveIntensity:2});for(let a=5;a<47;a+=7)for(const z of [21.3,26.7]){box(a,.9,z,.045,1.8,.045,pole);const lamp=new THREE.Mesh(new THREE.SphereGeometry(.11,8,6),bulb);lamp.position.set(a,1.84,z);root.add(lamp);}
 for(const z of [20.7,27.3])for(let k=0;k<8;k++)box(22.4+k*.45,.025,z,.22,.02,1.25,trim);
 root.userData.source='BlackFriday-3D Blender district and original PBR maps';root.userData.buildings=BLACK_FRIDAY_BUILDINGS.length;return root;
}
