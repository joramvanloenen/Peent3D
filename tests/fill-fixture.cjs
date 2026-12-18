// Four quads in one mesh: A+B share a UV edge, C shares a 3D edge
// with B but has a separate UV island; D is disconnected.
module.exports={
 obj:[
 'o FillFixture',
 'v 0 0 0','v 1 0 0','v 2 0 0','v 3 0 0',
 'v 0 1 0','v 1 1 0','v 2 1 0','v 3 1 0',
 'v 4 0 0','v 5 0 0','v 5 1 0','v 4 1 0',
 'vt .05 .05','vt .25 .05','vt .45 .05','vt .05 .25','vt .25 .25','vt .45 .25',
 'vt .55 .05','vt .75 .05','vt .75 .25','vt .55 .25',
 'vt .05 .55','vt .25 .55','vt .25 .75','vt .05 .75',
 'f 1/1 2/2 6/5 5/4',
 'f 2/2 3/3 7/6 6/5',
 'f 3/7 4/8 8/9 7/10',
 'f 9/11 10/12 11/13 12/14'
 ].join('\n'),
 points:[[.20,.10],[.10,.20],[.40,.10],[.30,.20],[.70,.10],[.60,.20],[.20,.60],[.10,.70]]
};
