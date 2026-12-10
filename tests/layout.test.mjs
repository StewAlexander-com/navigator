import test from 'node:test';
import assert from 'node:assert/strict';
import {LAYOUT,intersects,freeIntervals,place,placedRect,overlapCount} from '../src/layout.js';
const vp={width:400,height:800};const box=(x,y,w,h)=>({x,y,w,h});
test('a pill in free space keeps its designed position; obstacles outside its column do not count',()=>{
 const pill=box(100,300,200,40);
 assert.deepEqual(place(pill,[box(0,0,400,80),box(0,700,400,100)],vp),{y:300,scale:1,moved:false,shrunk:false});
 assert.deepEqual(place(pill,[box(320,290,60,60)],vp),{y:300,scale:1,moved:false,shrunk:false});
 assert.equal(intersects(box(0,0,10,10),box(10,10,5,5)),false);assert.equal(intersects(box(0,0,10,10),box(9,9,5,5)),true);
});
test('a blocked pill moves to the nearest free slot in its column, below or above, and stays inside the viewport',()=>{
 const pill=box(100,300,200,40),block=box(50,290,300,60);
 const down=place(pill,[block],vp);assert.equal(down.moved,true);assert.equal(down.scale,1);assert.equal(down.y,290+60+LAYOUT.gap);
 const up=place(box(100,330,200,40),[box(50,335,300,600),box(50,60,300,270)],vp);assert.equal(up.y,60-LAYOUT.gap-40);
 const tie=place(box(100,300,200,40),[block,box(50,50,300,10)],vp);assert.equal(tie.y,356,'ties move down');
 const stack=place(box(100,300,200,40),[block,box(50,356,300,40)],vp);assert.equal(stack.y,244,'the slot above is nearer than the one below two obstacles');
 assert.deepEqual(freeIntervals(pill,[block],vp),[[LAYOUT.edge,290-LAYOUT.gap],[350+LAYOUT.gap,800-LAYOUT.edge]]);
 const low=place(box(100,790,200,40),[],vp);assert.equal(low.y,800-LAYOUT.edge-40);assert.equal(low.moved,true);
});
test('with no slot tall enough the pill shrinks into the largest gap, centred, never below the minimum scale',()=>{
 const pill=box(100,300,200,40),tight=[box(0,0,400,280),box(0,310,400,490)];
 const p=place(pill,tight,vp);assert.equal(p.shrunk,true);assert.ok(p.scale<1&&p.scale>=LAYOUT.minScale);
 // The 30 px gap leaves 18 px between margins: the pill wants 45 % but the floor is 60 %, centred on the gap.
 assert.equal(p.scale,LAYOUT.minScale);const shown=placedRect(pill,p);assert.equal(shown.h,40*LAYOUT.minScale);assert.ok(Math.abs((shown.y+shown.h/2)-295)<1e-9);
 const roomy=place(pill,[box(0,0,400,200),box(0,240,400,560)],vp);assert.equal(roomy.shrunk,true);assert.ok(Math.abs(roomy.scale-28/40)<1e-9);assert.ok(Math.abs(placedRect(pill,roomy).y-(206+(28-28)/2))<1e-9);
 const hopeless=place(pill,[box(0,0,400,800)],vp);assert.equal(hopeless.scale,LAYOUT.minScale);assert.equal(hopeless.shrunk,true);
 const almost=place(pill,[box(0,0,400,280),box(0,350,400,450)],vp);assert.deepEqual(almost,{y:300,scale:1,moved:false,shrunk:false});
 const squeeze=place(pill,[box(0,0,400,296),box(0,350,400,450)],vp);assert.equal(squeeze.scale,1);assert.equal(squeeze.moved,true);assert.equal(squeeze.y,302);
});
test('overlap count sees every intersecting pair',()=>{
 assert.equal(overlapCount([box(0,0,10,10),box(20,20,10,10),box(40,40,10,10)]),0);
 assert.equal(overlapCount([box(0,0,10,10),box(5,5,10,10),box(8,8,10,10)]),3);
 assert.equal(overlapCount([]),0);
});
test('v0.1.49 a building pill stays whole on screen and on its wall, moving up or down the wall to the nearest free spot',async()=>{
 const {fitPill}=await import('../src/layout.js');const view={width:752,height:949},pill={w:200,h:39};
 // The live case: 17 m from a 20 m building the label projects at y = 242, onto a HUD button (215–257) under the
 // compass (105–205). The wall runs from above the window down to y = 640. The pill moves down the wall, not away.
 const hud=[{x:326,y:105,w:100,h:100},{x:306,y:215,w:139,h:42},{x:291,y:562,w:169,h:48}];
 const fit=fitPill({x:400,y:242,top:-900,base:640,...pill},hud,view);assert.equal(fit.on,true);assert.ok(fit.y-pill.h/2>=257&&fit.y<330,`just below the button: ${fit.y}`);assert.equal(fit.x,400);
 // The same label on a low wall (base 20 px below it) has nowhere on its wall to go.
 assert.deepEqual(fitPill({x:400,y:242,top:230,base:262,...pill},hud,view),{on:false,state:'no room on screen'});
 // Free space: it stays exactly where the label projects.
 assert.equal(fitPill({x:400,y:420,top:100,base:640,...pill},hud,view).y,420);
 // Near the window edge the centre slides in to keep the whole box visible; too far out and it is off screen.
 const edge=fitPill({x:720,y:420,...pill},[],view);assert.equal(edge.on,true);assert.equal(edge.rect.x+edge.rect.w,752-8);
 assert.equal(fitPill({x:900,y:420,...pill},[],view).state,'off screen');assert.equal(fitPill({x:400,y:5,...pill},[],view).state,'off screen');assert.equal(fitPill({x:NaN,y:5,...pill},[],view).state,'off screen');
 // A better label already placed is an obstacle like any other.
 const second=fitPill({x:400,y:420,top:100,base:640,...pill},[...hud,{x:300,y:400,w:200,h:39}],view);assert.ok(second.on&&Math.abs(second.y-420)>=39,`${second.y}`);
});

test('v0.1.93: a label whose own column is full moves half its width aside rather than vanish', async()=>{
 const {fitPill}=await import('../src/layout.js');const view={width:390,height:844},pill={w:160,h:36};
 // A panel fills the label's column from top to bottom of its allowed stretch; the column to its right is clear.
 const taken=[{x:0,y:200,w:95,h:300}];
 const fit=fitPill({x:110,y:350,top:300,base:400,...pill},taken,view);assert.equal(fit.on,true);assert.ok(fit.rect.x>=95,`moved clear of the panel (${fit.rect.x})`);assert.ok(Math.abs(fit.x-110)<=pill.w*.6,'still by its building');
 assert.equal(fit.shift,.5);
 // It keeps the side it stood on last time while that side has room, rather than hop back and forth.
 const open=[{x:0,y:0,w:10,h:10}],plain=fitPill({x:195,y:350,top:300,base:400,...pill},open,view),kept=fitPill({x:195,y:350,top:300,base:400,...pill},open,view,{prefer:.5});assert.equal(plain.shift,0);assert.equal(kept.shift,.5);assert.equal(kept.x,195+80);
 const both=[{x:150,y:200,w:90,h:300}],free=fitPill({x:195,y:350,top:300,base:400,...pill},both,view),kept=fitPill({x:195,y:350,top:300,base:400,...pill},both,view,{prefer:.5});assert.equal(free.shift,-.5);assert.equal(kept.shift,.5);
 // With both sides full too, it is still "no room"; and a label with room in its own column does not move sideways.
 assert.equal(fitPill({x:110,y:350,top:300,base:400,...pill},[{x:0,y:200,w:390,h:300}],view).state,'no room on screen');assert.equal(fitPill({x:300,y:350,...pill},taken,view).x,300);
});
