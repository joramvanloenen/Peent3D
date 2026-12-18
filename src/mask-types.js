// Existing IDs remain stable for legacy projects and saved material recipes.
export const LEVELS_MASK=20;
export const NOISE_FIRST=14;
export const NOISE_LAST=19;
export const MASK_TYPES=[
 ['Full surface',0],['Edge wear · convex',1],['Cavities · concave',2],
 ['Ambient occlusion',3],['Upper height',4],['Lower height',5],['Thin parts',6],
 ['Organic grunge',7],['Gravity streaks',8],['Leaks / drips',9],
 ['Rust / oxidation',10],['Settled dust',11],['Natural scratches',12],
 ['Signed mean curvature',13],['Warped clouds',14],['Organic cells',15],
 ['Crackle veins',16],['Pitted speckles',17],['Fibrous marble',18],
 ['Ridged turbulence',19],['Levels',20]
];
export const GRUNGE_TYPES=[['Classic grunge',0],...MASK_TYPES.filter(([,id])=>id>=NOISE_FIRST&&id<=NOISE_LAST).map(([name,id])=>[name,id-NOISE_FIRST+1])];
export const isOrganicNoise=mask=>mask>=NOISE_FIRST&&mask<=NOISE_LAST;
export const isNoiseMask=mask=>mask===7||isOrganicNoise(mask);
export const isModifier=mask=>mask===LEVELS_MASK;
export const validMaskType=mask=>Number.isInteger(mask)&&mask>=0&&mask<=LEVELS_MASK;
export const clamp01=v=>Math.min(1,Math.max(0,v));
// Min/Max are black/white INPUT thresholds, not output limits. Crossed
// handles are ordered, and an equal pair acts as a hard threshold.
export function remapLevels(value,min=0,max=1){
 const low=clamp01(Math.min(min,max)),high=clamp01(Math.max(min,max));
 return low===high?(value>=high?1:0):clamp01((value-low)/(high-low));
}
