import { emptyLayout, newObject } from './layout';
import type { Vec3 } from './layout';

// Editable asset placements from the factory; no simulation or generated geometry.
export function factoryReference() {
  const layout = emptyLayout();
  layout.name = 'Factory reference'; layout.floor = { width: 16.4, depth: 12.2, color: '#d4c8e5' };
  const add = (asset: string, x: number, y: number, z: number, yaw = 0, scale: number | Vec3 = 1) => {
    const object = newObject(asset, [x, y, z]); object.rotation[1] = yaw;
    object.scale = typeof scale === 'number' ? [scale, scale, scale] : scale;
    layout.objects.push(object); return object;
  };
  for (const x of [-7,-6,-5,-4,-1,0]) add(x % 3 === 0 ? 'structure-window' : 'structure-wall', x,.18,-5.55,0,[1,.8,.35]);
  add('structure-doorway-wide',-2.5,.18,-5.55,0,[1,.8,.35]);
  add('door-wide-closed',-2.5,.18,-5.55,0,[1,.8,.35]);
  add('structure-wall',.6,.18,-5.275,90,[.55,.8,.35]);
  for(let x=1.6;x<=6.6;x++) add(Math.round(x)%3===0?'structure-window':'structure-wall',x,.18,-5,0,[1,.8,.35]);
  for(const z of [-4.85,-3.85]) add('structure-wall',-7.6,.18,z,90,[1,.8,.35]);
  add('structure-wall',7.05,.18,-4.55,90,[.9,.8,.35]);
  for(const x of [-2.5,-.5]) add('conveyor-long-stripe-sides',x,.18,-2.3);
  add('conveyor-long-stripe-sides-part-middle',.75,.18,-2.3);
  add('conveyor-stripe-corner',1.5,.18,-2.3,-90);
  add('conveyor-long-stripe-sides-part-middle',1.5,.18,-3.05,90);
  add('conveyor-stripe-corner',1.5,.18,-3.8,90);
  add('conveyor-long-stripe-sides',3,.18,-3.8);
  add('conveyor-long-stripe-sides-part-middle',4.25,.18,-3.8);
  const boxer = add('machine-window-bar',-1.1,.18,-2.3,90,1.45); boxer.role = 'Boxing station';
  add('screen-panel-wide',-1.1,2.08,-2.3,0,.6);
  for(const x of [-2.5,-.5]) add('conveyor-long-stripe-sides',x,.18,.65);
  add('robot-arm-a',-3.15,.18,-.82,0,1.3).role = 'Robot arm';
  add('crane',2.25,.18,.65,0,.86).role = 'Crane';
  add('crane-magnet',.2,1.8,.65,0,.58);
  add('conveyor-long-stripe-sides',2.5,.18,2.65);
  add('conveyor-stripe-sides-junction-t',4,.18,2.65);
  add('conveyor-long-stripe-sides',5.5,.18,2.65);
  add('conveyor-long-stripe-sides',4,.18,4.15,90);
  add('scanner-low',3.1,.18,2.65,0,1.13).role = 'Sorter';
  add('piston-thin-square',4,.18,1.75,0,.75);
  for(const [x,z] of [[6.45,2.65],[4,5.15]]) {
    add('piston-thin-square',x,.18,z,0,.55).role = 'Launcher'; add('warning-traffic',x+.78,.18,z,0,.65);
  }
  for(let i=0;i<3;i++) add('box-small',-6.1+i*.65,.32,3.6,0,.8);
  add('machine-window',-5.6,.18,.5,0,.75); add('screen-small',-4.65,.18,1.1,-11.46,.68);
  add('hopper-square',-5.7,.18,-2.3,0,.78); add('lever-double',-4.45,.18,-3.7,0,.55);
  add('screen-panel-small',-5,.18,1.75,-8.59,.85);
  add('screen-hanging-small',5.7,1.95,-4.76,0,.8); add('screen-hanging-small',-5.5,1.95,-5.3,0,.8);
  for(const [x,z] of [[.2,-1.05],[4.95,-3.8],[-3.85,.75]]) add('warning-orange',x,.18,z,0,.64);
  for(const [x,z] of [[-6.9,4.2],[-4.4,4.2],[6.9,4.6],[-4.7,2.8],[-5.3,2.8],[.6,3.9],[7,1.25],[5.15,-2.9]]) add('cone',x,.18,z,0,.6);
  for(const [x,z] of [[-3.15,-2.3],[-2,.65],[.15,.65],[2.3,2.65],[5.15,2.65],[4,4.3]]) add('box-small',x,.635,z);
  for(const object of layout.objects) if(object.asset.startsWith('conveyor')) object.role='Conveyor';
  return layout;
}
