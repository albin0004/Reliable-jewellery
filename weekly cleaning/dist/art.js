'use strict';
function art(a){
const idx=Number.isInteger(a)&&a>=0&&a<4?a:0
let [bg,line,fill,light]=[['#eeeaff','#58449a','#a99afa','#d3c9ff'],['#e0f3ff','#296690','#76baf2','#bde5ff'],['#dcf6ee','#206e62','#63c7ae','#adedd8'],['#ffefdd','#95532b','#ffa962','#ffdbad']][idx]
let r=(x,y,w,h,c='white',b=3)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+c+'" rx="'+b+'"/>',p=(d,c='none')=>'<path d="'+d+'" fill="'+c+'"/>',o=(x,y,t,c='white')=>'<circle cx="'+x+'" cy="'+y+'" r="'+t+'" fill="'+c+'"/>'
let star=(x,y,s)=>'<g transform="translate('+x+' '+y+') scale('+s+')">'+p('M0 -9 Q1 -1 7 0 Q1 1 0 9 Q-1 1 -7 0 Q-1 -1 0 -9Z','white')+'</g>'
let plant=(x,y)=>'<g transform="translate('+x+' '+y+')">'+p('M0 0 Q-18 -5 -17 -21 Q-4 -19 0 0 Q1 -22 14 -25 Q17 -9 0 0 M0 -5 Q-12 -25 -3 -34 Q6 -27 0 -5',fill)+p('M-12 0 H12 L9 17 H-9Z','white')+r(-13,-2,26,5,light)+'</g>'
return '<svg viewBox="0 0 240 126" style="background:'+bg+'" aria-hidden="true"><ellipse cx="120" cy="107" rx="94" ry="6" fill="'+light+'"/><g stroke="'+line+'" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'+star(37,60,.76)+star(198,39,1)+star(181,23,.51)+[
plant(188,87)+p('M61 94V105H68L71 94M150 94L153 105H160V94',line)+r(57,37,108,48,fill,11)+r(63,43,46,35,light,7)+r(112,43,46,35,light,7)+p('M71 69L77 49L96 55L91 73Z','white')+r(52,70,118,27,fill,6)+r(64,69,94,15,light,6)+r(49,60,16,36,fill,6)+r(157,60,16,36,fill,6)+p('M73 110L81 101H142L151 110Z','white')+p('M84 106H140'),
r(69,23,76,82,fill,6)+r(69,23,76,16,light,4)+r(76,28,19,6)+o(131,31,4)+o(119,31,2,line)+o(107,71,26)+o(107,71,20,light)+p('M88 73Q96 65 107 73T126 73A19 19 0 0 1 88 73',fill)+p('M95 65L101 59M102 66L108 60','none')+r(144,64,31,13,fill)+r(139,71,39,10)+p('M134 80H184L179 105H139Z',light)+r(132,78,54,6)+p('M145 90L146 99 M155 90V99 M164 90V99 M173 90L172 99'),
r(79,14,64,50,light,19)+r(84,19,54,40,'white',16)+p('M94 42L107 29 M101 45L110 36')+r(71,80,80,25,fill)+p('M111 82V104M101 91H104M118 91H121')+r(62,74,98,8,'white')+p('M80 65H142Q142 74 132 74H90Q80 74 80 65Z',light)+p('M106 65V55Q106 48 113 48Q120 48 120 56H115Q115 53 112 54V65Z',fill)+r(66,58,10,16,fill)+p('M71 58V53H77M150 49H187')+r(157,48,24,30,light)+p('M158 72H180'),
r(87,14,76,55,'white')+r(92,19,66,45,light)+p('M125 19V64M92 41H158M98 34L108 24M106 35L112 29M139 55L147 47')+plant(73,56)+r(58,77,124,28,fill)+r(55,70,130,8,'white')+p('M96 79V104M141 79V104M97 91H140M72 85H81M155 85H164M114 85H123M114 97H123')+r(147,55,26,15,light,6)+r(144,52,32,5,'white')+p('M156 52V48H164V52')
][idx]+'</g></svg>'}
