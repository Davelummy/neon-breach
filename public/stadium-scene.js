import {STADIUM,stadiumCellHeight} from './stadium-data.js';
export function createStadium(THREE,{onLoad}={}){
 const s=STADIUM,root=new THREE.Group();root.name='Memorial Stadium · open bowl';root.visible=false;
 const loader=new THREE.TextureLoader();const texture=(name,n,color=false)=>{const t=loader.load(`/assets/black-friday/${name}.webp`,()=>onLoad?.());t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(n,n);if(color)t.colorSpace=THREE.SRGBColorSpace;return t;};
 const surface=(base,n)=>new THREE.MeshStandardMaterial({map:texture(base+'_diff',n,true),normalMap:texture(base+'_nor',n),roughnessMap:texture(base+'_rough',n),roughness:.92});
 const concrete=surface('concrete_pavement',2),road=surface('asphalt_02',12),metal=new THREE.MeshStandardMaterial({color:0x333e43,metalness:.7,roughness:.4});
 const material=(color,roughness=.9)=>new THREE.MeshStandardMaterial({color,roughness});const turf=material(0x315c35),turfLight=material(0x396a3c),white=material(0xdcdac7),red=material(0x7c3030),blue=material(0x344b62);
 function box(x,h,z,w,height,d,m){const o=new THREE.Mesh(new THREE.BoxGeometry(w,height,d),m);o.position.set(x,h,z);o.castShadow=height>.2;o.receiveShadow=true;root.add(o);return o;}
 box(48,-.12,36,96,.2,72,concrete);
 for(const [x,z,w,d]of [[48,6,92,8],[48,66,92,8],[6,36,8,60],[90,36,8,60]])box(x,-.012,z,w,.025,d,road);
 // Physical terrace blocks share the exact collision sampler, preventing invisible overhangs.
 const cells=[];for(let y=0;y<s.height;y++)for(let x=0;x<s.width;x++){const h=stadiumCellHeight(x+.5,y+.5);if(h)cells.push([x+.5,y+.5,h]);}
 const stands=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),concrete,cells.length),dummy=new THREE.Object3D();
 cells.forEach(([x,z,h],i)=>{dummy.position.set(x,h/2,z);dummy.scale.set(1,h,1);dummy.updateMatrix();stands.setMatrixAt(i,dummy.matrix);});stands.castShadow=true;stands.receiveShadow=true;stands.computeBoundingSphere();root.add(stands);
 const field=new THREE.Mesh(new THREE.CircleGeometry(1,128),turf);field.rotation.x=-Math.PI/2;field.scale.set(s.innerX,s.innerY,1);field.position.set(48,.006,36);field.receiveShadow=true;root.add(field);
 for(let i=0;i<10;i++)box(30+i*3.6,.012,36,3.6,.012,18,i%2?turf:turfLight);
 // American-football field runs along the bowl's long axis, with two end zones.
 for(const x of [28,68])box(x,.02,36,4,.015,18,x<48?red:blue);
 for(let i=0;i<=10;i++){const x=30+i*3.6;box(x,.03,36,.065,.015,18,white);for(const z of [32.5,39.5])for(let k=1;k<5;k++)if(i<10)box(x+k*.72,.03,z,.045,.015,.35,white);}
 for(const z of [27,45])box(48,.03,z,44,.015,.065,white);
 const seatPoints=[[],[]];for(let t=2;t<=14;t++){const rx=25+(t-.5)*12/14,rz=15+(t-.5)*12/14;for(let a=0;a<192;a++){const theta=a*Math.PI/96,x=48+rx*Math.cos(theta),z=36+rz*Math.sin(theta);if(Math.abs(x-48)<3.6||Math.abs(z-36)<3.6)continue;seatPoints[t%2].push([x,z,stadiumCellHeight(x,z)]);}}
 for(const [i,points]of seatPoints.entries()){const seats=new THREE.InstancedMesh(new THREE.BoxGeometry(.42,.08,.3),i?red:blue,points.length);points.forEach(([x,z,h],j)=>{dummy.position.set(x,h+.07,z);dummy.scale.set(1,1,1);dummy.rotation.y=-Math.atan2(x-48,z-36);dummy.updateMatrix();seats.setMatrixAt(j,dummy.matrix);});seats.computeBoundingSphere();root.add(seats);}
 // Elevated tower bases lie inside the sealed perimeter, away from drive lanes.
 const glow=new THREE.MeshStandardMaterial({color:0xffecc1,emissive:0xffd398,emissiveIntensity:2.8});
 for(const [x,z]of [[1.5,1.5],[94.5,1.5],[1.5,70.5],[94.5,70.5]]){box(x,7,z,.22,14,.22,metal);box(x,14,z,3,.9,.35,metal);for(let k=0;k<5;k++)box(x-1.1+k*.55,14,z+.2,.4,.55,.05,glow);}
 // Goalposts remain visual overhead fixtures; supports sit beyond the marked playing rectangle.
 for(const x of [25,71]){box(x,1.3,36,.12,2.6,.12,white);box(x,2.6,36,.12,.12,5,white);for(const z of [33.5,38.5])box(x,3.6,z,.12,2,.12,white);}
 const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=256;const ctx=canvas.getContext('2d');ctx.fillStyle='#152328';ctx.fillRect(0,0,1024,256);ctx.textAlign='center';ctx.fillStyle='#f3d886';ctx.font='bold 66px sans-serif';ctx.fillText('MEMORIAL STADIUM',512,100);ctx.font='48px monospace';ctx.fillText('HOME  00     00  AWAY',512,190);
 box(48,5,5.5,14,3,.35,metal);const sign=new THREE.Mesh(new THREE.PlaneGeometry(13.7,3),new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(canvas)}));sign.position.set(48,5,5.7);root.add(sign);
 const paint=material(0xd4bd80);for(let x=12;x<85;x+=4)for(const z of [6,66])box(x,.02,z,2,.01,.08,paint);for(let z=12;z<61;z+=4)for(const x of [6,90])box(x,.02,z,.08,.01,2,paint);
 root.userData.source='BlackFriday-3D open bowl stadium; shared collision terraces';return root;
}
