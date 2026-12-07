import test from 'node:test';
import assert from 'node:assert/strict';
import {miniLabels,osmLink,MINI} from '../src/minimap.js';
const road=(name,points,extra={})=>({name,points,width:8,highway:'residential',...extra});
test('the overview names each street once, along its run, upright, clear of the arrow and of other names',()=>{
 const roads=[road('South Spring Street',[[-300,-20],[300,-20]],{width:14}),road('West 2nd Street',[[40,-300],[40,300]]),road('West 2nd Street',[[40,300],[40,600]]),road('',[[-100,50],[100,50]]),road('Alley Walk',[[-100,80],[100,80]],{highway:'footway'}),road('Far Road',[[500,500],[900,500]]),road('Stub',[[0,100],[10,100]])];
 const labels=miniLabels(roads,{x:0,y:0});
 assert.deepEqual(labels.map(l=>l.text),['S Spring St','W 2nd St'],'abbreviated like the street signs; unnamed, footways, far and tiny runs are left out');
 const [spring,second]=labels;assert.ok(Math.abs(spring.angle)<1e-9,'an east–west street reads left to right');assert.ok(Math.abs(Math.abs(second.angle)-Math.PI/2)<1e-9,'a north–south street reads along itself');
 // South Spring Street runs 20 m south of the viewer: 13 px below the centre of a 240 px canvas at 0.65 px per metre.
 assert.ok(Math.abs(spring.y-(120+20*MINI.scale))<1e-9);assert.ok(labels.every(l=>Math.hypot(l.x-120,l.y-120)>=MINI.clearCentre&&Math.hypot(l.x-120,l.y-120)<=MINI.radius));
 assert.ok(Math.hypot(spring.x-second.x,spring.y-second.y)>20,'the two names do not sit on each other');
 // Text never reads upside down, whichever way the way was drawn.
 assert.ok(Math.abs(miniLabels([road('Oak Lane',[[300,-20],[-300,-20]])],{x:0,y:0})[0].angle)<1e-9);
 // A name longer than its run inside the circle is dropped rather than squeezed.
 assert.equal(miniLabels([road('Martin Luther King Junior Boulevard',[[-30,150],[30,150]])],{x:0,y:0}).length,0);
 // Never more than MINI.labels.
 const grid=Array.from({length:20},(_,k)=>road(`Row ${k} St`,[[-300,-150+k*16],[300,-150+k*16]]));assert.ok(miniLabels(grid,{x:0,y:0}).length<=MINI.labels);
 assert.deepEqual(miniLabels([],{x:0,y:0}),[]);
});
test('the overview links to the same spot on OpenStreetMap',()=>{
 assert.equal(osmLink([-79.34836,36.09971]),'https://www.openstreetmap.org/?mlat=36.09971&mlon=-79.34836#map=18/36.09971/-79.34836');
 assert.equal(osmLink([151.155,-33.911],16),'https://www.openstreetmap.org/?mlat=-33.91100&mlon=151.15500#map=16/-33.91100/151.15500');
});
