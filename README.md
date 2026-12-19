# Peent3D

**Peent3D** is an early-stage, GPU-based texture authoring application for **Windows**, designed for **texture authoring on imported meshes**. It runs as a Tauri 2 desktop application with a WebGL2 GPU backend, Three.js PBR preview, reusable UV-space mesh data, and a layer-based material editor.

> **Status: v0.18.0 experimental preview.** This repository is a substantial initial implementation, **not** feature-parity with Adobe Substance 3D Painter. Test the baker on your own meshes before depending on exported data. No commercial licensing or compatibility with Adobe is implied.

## What's new in v0.6.0 — Modern component workspace

- Web Awesome (MIT) standard buttons, tooltips, collapsible advanced settings and accessible split panels; Lit light-DOM components for fast scrub controls and a keyed layer tree. Lucide line icons are bundled locally. No remote fonts, CDN or runtime UI service is required.
- Resizable inspector width and independent Layers/Properties heights, saved locally. Drag a grip to reorder layers or use the up/down buttons. Each pane scrolls independently.
- One selected-layer blend/opacity strip and one expandable layer/mask tree; generator editing and procedural options are shown only in their applicable property context. UV seam correction and texture projection are collapsible.
- Integrated scrub fields combine a drag-adjusted value and exact numeric entry, with keyboard arrows and reset. The same component powers brush size, hardness, flow and grayscale value.
- Layer rows use keyed rendering and thumbnail updates are cached on the actual canvas, avoiding reconstruction of the entire layer list on every selection. The GPU and mesh worker architecture is unchanged. Library dialogs use the same compact dark design system.

## What's new in v0.5.0 — Compact painting workspace

- Compact workspace with a larger viewport, smaller layer rows, and context-aware **Material**, **Generators**, and **Paint** properties. Selecting a material, its painted mask, or a generator shows the relevant controls. Bake settings remain in their own dialog.
- **Color wheel:** HSV hue ring, saturation/value square, hexadecimal input, recent colors, native color picker and an eyedropper (**I**) that samples the composited unlit base color from the model or UV view into the independent next-paint color (or the selected material when opened from its color picker).
- **Paint color:** pick the next paint color and use **+ Paint color** to create a new material layer at the top of the stack with an empty black mask. Paint to reveal its color and PBR values, erase to conceal. Changing that layer's color recolors all its strokes non-destructively; create a new color layer for another hue. This is not a per-pixel RGB brush or a flattened color texture.
- Brush preset, size, hardness, flow, grayscale mask value and undo/redo stay immediately above the viewport when painting. Spacing, grain and jitter appear in the Paint inspector. The 3D brush circle is an approximate projected size guide, not a per-surface projection.
- **Alt + drag** temporarily orbits without leaving the brush. **[ / ]** resize, **X** swaps brush/eraser, **B / E / R** paint/erase/restore, **V** view, **I** sample, **C** color wheel, **N** new color layer; **Alt-click** a layer mask or generator row to toggle isolated mask preview. GPU brush dabs interpolate between frame-paced pointer samples.
- The background dense-import and mesh-map baking improvements remain unchanged.

## What's new in v0.4.2 — Dense mesh imports

- OBJ files now use a typed-array, indexed geometry reader instead of an expanded triangle object graph. The importer supports polygons, relative indices, independent UV/normal indices and material/mesh groups while retaining all input triangles.
- GLB and embedded GLTF keep their shared vertices; only position, authored normal, UV and index buffers are uploaded to display the mesh. Material IDs, per-triangle UV centroids, flat normals when absent, and fallback UVs are generated in a worker only when **Mesh maps → Rebake** is requested.
- The 3D viewport redraws on camera, size, material or preview changes rather than constantly submitting a static dense mesh. The import status reports elapsed seconds, triangle and vertex counts.
- Compact meshes are saved in .peent version 2 (version 1 files still open). An unbaked project reopens without forcing a bake.
- Synthetic 2-million-triangle OBJ with UVs/normals: local parser/preparation benchmark 4.69 s → 1.37 s, viewport buffers 312 MB → 56 MB. Actual times depend on file structure, hardware, and disk speed. No mesh decimation was used.
- **Dense viewing and baking:** import remains indexed; baking expands the complete original triangle geometry in a worker. Device-sized sparse atlases and compact BVH storage remove the former fixed per-triangle atlas limit. Practical mesh size depends on available RAM, VRAM and texture dimensions.

## What's new in v0.4.1 — Responsive importing and baking

- OBJ/GLB/embedded GLTF parsing, UV preparation, and project decoding run in a background worker; the viewport receives GPU-ready typed arrays and bounding volumes.
- Curvature/topology, feature-edge detection, gravity-flow atlas generation, UV seam analysis and BVH construction run as independent CPU jobs on up to three workers. Workers reserve a CPU core and reduce concurrency for high-triangle-count meshes or low-memory devices. The live mesh is never detached, and cached analysis is reused for rebakes.
- GPU UV maps are baked map-by-map; the ray maps are rendered in scissored tiles with non-blocking WebGL2 fences. Material composition yields between GPU batches. Samples, UVs and map resolution are unchanged.
- The operation status bar shows completed stages, the current background job(s) or ray tile count, and elapsed time. Its activity animation and clock run independently of worker messages. Editing is temporarily locked during import/bake to prevent concurrent changes to the mesh and maps. Individual driver uploads or shader compilation may still cause brief stalls; there is no fake time-based completion percentage.
- Imported meshes are displayed immediately and can be baked explicitly via **Mesh maps**. The default cube and opened .peent projects still bake automatically.

## What's new in v0.4.0 — Layers, masks & painting

- **Hierarchical material layers:** expandable material cards show the painted layer mask and each separately selectable smart mask. Adjust blend mode, opacity, visibility, mask order, opacity and combining directly from the layers/inspector UI. Duplicate a complete material layer, including its painted masks.
- **Non-destructive painted smart masks:** each procedural generator retains its calculated mask and exposes an RGBA paint-override texture. Painting white reveals or black conceals parts of that generator; **Restore generated** erases the override instead of changing generator parameters. Layer-wide painted masks remain independent and editable.
- **Six paint brushes:** Soft round, Hard round, Chipped/chalk, Spattered dirt, Linear scratch and Fine detail. Control radius, hardness, strength, spacing, grain and jitter. Pen pressure is supported, as are evenly spaced interpolated strokes.
- **Direct 3D and UV painting:** paint on the model or the UV Map view. UV triangles are indexed in a spatial grid for fast barycentric brush picking. Brush strokes are grouped into 16-dab shader batches, with compact 8-bit GPU mask textures and up to six undo/redo snapshots.
- **Live material blending:** Normal, Multiply, Screen, Overlay, Add, Subtract, Darken and Lighten on material layers. Procedural mask effects also support Screen, Overlay, Difference, Darken and Lighten on top of Multiply/Add/Subtract/Replace/Max/Min.
- **Persistent project painting:** smart-mask brush corrections are written to existing .peent project paint-mask slots by independent mask ID and restored on load; materials and procedural smart-mask presets remain reusable.
- **Keyboard shortcuts:** B white paint, E black paint, R restore procedural detail, V orbit; Ctrl+Z undo stroke and Ctrl+Shift+Z redo.

## What is implemented

- Desktop project built for Windows x64 (Tauri 2 / WebView2).
- **Material browser and saved material library**: access via **Materials** in the top bar. Search built-in material starters and your own saved reusable materials, with sphere preview thumbnails and layer/mask details. **Save selected layer** or **Save entire stack** (including all procedural mask settings, PBR values and embedded image fills). **Use material** replaces the active material stack; **Add material layers** appends. Custom materials persist in Tauri's application-data directory across restarts and portable EXE updates; browser builds fall back to localStorage. Mesh-specific paint strokes remain in project files.
- **Default cube and 2048 px**: opens a clean cube with a non-overlapping 3×2 UV atlas, with full-resolution mesh maps baked at 2048 px by default (Windows GUI smoke test uses 256 px for speed). Existing project files keep their stored resolution.
- **Mesh map bake dialog**: click **Mesh maps** in the top bar to view/edit resolution, ray samples, ray distance and rebake; the inspector now focuses on materials and mask layers. The default cube and projects are baked on load; imported meshes can be baked explicitly. Mesh maps remain reusable through all material changes without further rebaking.
- Import OBJ, GLB and embedded-resource GLTF. Multiple meshes are merged into one editable texture set.
- Interactive PBR viewport with orbit, zoom, model framing, 3D painting, and 2D texture-map inspection.
- GPU raster baking of **object-space position**, **world/object-space normals**, **curvature estimate**, **mesh/material ID**, **elevation**, **flat tangent normals**, and **surface coverage**.
- GPU fragment-shader BVH ray tracing for ambient occlusion, approximate thickness and bent normals; ray samples and distance configurable.
- Procedural PBR **fill layers** (base color, roughness, metallic, relief height) with visibility, opacity, reordering and per-channel GPU compositing.
- UV and **triplanar projection** for image-based color Fill Layers and procedural noise using baked 3D position/normal data.
- **Smart-mask preset browser** with 21 built-in single-mask and multi-mask recipes: categorized tabs (Wear, Weathering, Dirt, Surface, Curvature, My presets), searchable names/tags, illustrative grayscale previews and recipe details. **Add to stack** preserves existing masks; **Replace stack** replaces only the procedural mask effects without changing the material or painted mask. Every generated effect stays individually editable.
- **Custom presets**: save the selected smart mask or the entire active stack, including opacity, combine modes, generator parameters and effect order. Custom presets live in local app storage across restarts, can be deleted in the browser and are scoped to this application installation.
- **Multiple smart masks per material layer**: add, remove, enable, select and reorder masks independently. Blend via Replace, Multiply, Add, Subtract, Max or Min, with individual opacity, generator scale, noise seed and mask controls. Existing single-mask `.peent` projects are migrated when opened.
- **Angle Threshold on every mask**: edge-aware generators use minimum real mesh dihedral angle, while orientation-based generators use maximum angle from object-space up (180° means no filtering). A full-surface mask also supports angular restriction.
- **UV-seam-safe edge distances**: feature edges are identified in welded *3D geometry* (not UV borders). A spatial index selects nearby true feature segments, and GPU baking evaluates exact finite-segment distance at each surface texel. Shared corners and UV-island splits no longer truncate the distance field. Nearby disconnected meshes are excluded, and angle-specific maps are cached.
- **Topology-based hard-edge baker**: identifies signed convex and concave dihedral angles across shared mesh edges, unaffected by UV seams. Stores **physical edge distance** in normalized model-space units; independent of texture resolution.
- **Standalone Signed Mean Curvature smart mask** (generator 13): welded 3D cotangent-weighted Laplace–Beltrami estimate, robust per-vertex area normalization, signed convex/concave detection and three edge-aware smoothing scales. Smoothing/cutoff/intensity/region are independently editable per mask. This is **separate from** the legacy curvature and topology-driven edge distance maps.
- **UV vertex-gap / AO-source fix (v0.3.3)**: Mesh-map baking now expands UV triangle coverage by 0.72 texel and fills remaining invalid texels with alpha-aware nearest-valid padding. The position, normal, curvature, edges and triangle-ID maps are padded BEFORE AO ray tracing. Half-resolution AO, bent-normal and thickness maps are subsequently padded. AO is seam-stitched directly in the baked map, rather than only after the smart-mask generator; AO sampling divides by the interpolated validity alpha so the black transparent atlas gutter cannot appear as false concavity. Seam stitching preserves alpha outside UV islands and brings both seam sides to an actual shared midpoint.
- **Smart-mask UV seam correction**: a separate topology-aware GPU post-process runs after the procedural smart-mask stack has been blended. The CPU baker welds 3D shared edges per mesh, detects discontinuous UV coordinates (including mirrored islands and split normals), and maps both sides into each other's triangle interiors. The GPU symmetrically blends sampled coverage near true shared edges without joining unrelated or touching mesh objects. Enabled by default; editable **Fix UV island seams** toggle and **Seam blend width (px)** numeric control (default 3.5 px, 1–12 px).
- **Geometry-seeded runoff for leaks and streaks**: emitters exist only on actual upper/open mesh edges and ledges. Deterministic particles descend along gravity projected into mesh triangles, crossing welded triangle adjacency without starting afresh at UV seams, with mild capillary drift, source beads, width variation and distance-dependent taper. Angle, Density, Length, Width, Gravity, and Cavity controls influence the finished mask. The flow field is generated during mesh-map baking, then sampled on the GPU during mask editing. This is a lightweight *surface-flow approximation*, not a fluid-dynamics simulation with pressure, free-surface effects or splashing.
- **13 GPU procedural smart-mask generators**: convex edge wear, concave crevices, AO dirt, height gradients, thin parts, grunge, gravity streaks, leaks/drips, oxidation, deposited dust, and directional natural scratches.
- **Edge wear controls**: Edge Distance, Angle Threshold, softness, AO protection, **Breakup intensity**, **Breakup hardness**, **Breakup position** (0–1), and **Breakup band width** (0.01–2). The baker now evaluates **soft edge-distance falloff and soft procedural grunge first, combines them in the selected breakup band, then applies Contrast to the combined result** (rather than contrasting the edge mask before breakup). The breakup band extends beyond the [0,1] coverage limits when positioned at an edge, allowing noise to erode **100% worn edge cores**. Defaults retain clean solid edge cores. Move Position to 1 to allow breakup all the way to the physical edge.
- Other generators expose density, line width, length, gravity, top bias, and cavity influence as appropriate.
- A dedicated **smart-mask render target per layer** caches procedural effects once, reused for all four PBR channels. No more recomputing expensive multi-octave scratches four times.
- **Preset library** for base iron, paint, fine edge wear, cavity grime, rust, dust, streaks, leaks and scratches.
- All sliders also provide **direct numeric entry** and a **per-parameter ↺ reset button**. Bake ray-distance supports numeric entry and reset. The inspector fully scrolls.
- **Charcoal/grey UI with orange accent**, including tool and selection highlights, plus a selected Smart Mask preview.
- Per-layer editable **GPU paint/erase masks** using 3D position and normal maps; strokes can cross UV seams. Clear/Fill mask actions allow painted reveals and removals.
- Basic height-to-normal conversion, roughness and metallic maps.
- PNG exports of material and baked maps **and every enabled layer smart mask** in one ZIP archive.
- Editable **.peent** project saving including embedded mesh attributes, material layer configuration and painted masks. Projects are gzip-compressed JSON.
- GitHub Actions Windows workflow that creates NSIS installer and portable EXE as downloadable workflow artifacts.

### Not implemented (yet)

- No high-to-low poly projection, cages or skew correction (intentionally excluded).
- No high-poly-derived tangent-space normal or displacement details. **The geometry normal baker returns flat tangent normals**; painted height generates an approximate tangent-space normal texture.
- No UDIM/multiple texture sets, complete multichannel PBR texture imports (color image only), layer folders, shader graphs, clone/stencil/decals, symmetry, sophisticated brush dynamics, layer undo, per-pixel RGB paint layers, or layer-to-layer anchor references.
- Curvature is a **vertex-neighborhood approximation**, not a high-resolution multi-scale curvature baker. Accurate convex/concave hard-edge masks now use **topology-based angle/distance baking**, not this approximate curvature field.
- AO/bent normal and thickness are GPU mesh-ray queries calculated at half map resolution, then sampled smoothly. The limited sample count and ray distance make them **local approximations**.
- Weathering, scratches and leaking are **procedural approximations** informed by normal, edge and AO maps, rather than a physical exposure/erosion simulation. Review real-world assets and tune parameters for each model.
- Overlapping UV layouts are detected during baking and flagged because shared UVs cannot store distinct geometric maps for multiple surfaces. Missing UVs use a unique triangle atlas fallback. **Use properly authored UVs** for real assets; triangle-atlas padding and texel density are poor.
- Final PBR channels now receive four GPU padding/dilation passes along UV island borders. Dedicated seam adjacency and mipmap generation are still future work.
- Project files embed mesh arrays; compact imports preserve vertex indices in version 2, but large scenes may still produce large save files.

## Run it

Requirements: Windows 10/11 x64, recent GPU and drivers with WebGL2 support, and Node.js 22+ for development.

\`\`\`powershell
git clone https://github.com/joramvanloenen/Peent3D.git
cd Peent3D
npm install
npm run dev
\`\`\`

To build a Windows installer and standalone portable build on a Windows PC:

\`\`\`powershell
npm run dist:win
\`\`\`

Generated executables appear under \`release/\`. For normal Windows downloads use the [Peent3D Releases page](https://github.com/joramvanloenen/Peent3D/releases), with separate portable and setup EXEs. The GitHub Actions artifacts are intended primarily for automated build testing.

For quick browser testing:

\`\`\`powershell
npm run web
\`\`\`

The browser build can download ZIP/project files. The Tauri build opens a native Save dialog.

## Quick start

1. Import a model with sensible non-overlapping UVs (OBJ or GLB), or start with the built-in torus knot.
2. Choose a 256–2048 map resolution and AO sample count, then click **Bake mesh maps**.
3. Choose a material preset using the **New layer preset** selector, then press **＋**. You can also select, reorder or edit existing layers. Drag any slider, type an exact number, or press **↺** to reset one value.
4. On one material layer press **▦ Presets** to browse built-in looks, preview the recipe and **Add to stack** or **Replace stack**. Use **＋ Save current masks** to save either the selected mask or the entire editable stack as a custom preset. Alternatively use **＋ Mask** to stack multiple geometry-driven generators (edge wear + grunge + leaks, for example). Select a mask to adjust its unique Angle Threshold, scale, seed, opacity and blending. For edge wear, **Edge Distance** sets width in model-space units, unaffected by UV seams. Use **Paint (B)** / **Erase (E)** for edits. **V** orbits; **F** frames.
5. Switch to **UV / Map view**, inspect individual channels, including **Signed mean curvature (RGB scales)**, or select **Selected smart mask** to see the mask stack. For the new **Signed mean curvature** generator, choose Convex, Concave, Both or Signed and adjust smoothing, cutoff and intensity.
6. **Export maps** saves a ZIP of PNG textures. **Save project** keeps your layers, embedded mesh and paint-mask edits.

**Important:** Changing bake resolution regenerates all masks and clears previous paint strokes. Save a project before changing resolution if you need to preserve them. Reimporting a mesh also resets paint mask textures.

## Architecture

\`\`\`text
src/geometry.js                 UV/geometry preparation, vertex curvature, BVH
src/edge.js                     Welded 3D topology, signed dihedral features and local segment spatial index
src/curvature.js                Cotangent discrete signed mean curvature, robust normalization and edge-aware multi-scale smoothing
src/runoff.js                   Topology-seeded surface particle advection, upper-ledge emitters and continuous downhill paths
src/mask-presets.js             21 curated procedural mask recipes plus validated custom preset storage
src/material-library.js         Versioned saved materials, editable stack serialization and validation
src/material-browser.js         Persistent material gallery, sphere previews, filtering and apply/save/delete
src/mask-preset-browser.js      Searchable preview gallery, category filters and apply/save/delete interactions
src/gpu.js                      GPU raster passes, ray baking, layer cache, painting, export
src/shaders/uv.*                UV-space raster maps
src/shaders/ray.frag.glsl       GPU BVH traversal for AO, bent normals, thickness
src/shaders/smart.frag.glsl     Per-effect GPU procedural masks: edge wear, drips, leaks, rust, dust, scratches
src/shaders/mask-blend.frag.glsl Composites multiple mask effects with independent blending
src/shaders/layer.frag.glsl     Cached-mask PBR channel compositor
src/shaders/brush.frag.glsl     Seam-aware 3D-position mask painting
src/shaders/normal.frag.glsl    Height-to-tangent-normal approximation
src/shaders/copy.frag.glsl      Linear-to-sRGB export / channel conversion
src/main.js                     UI, layer editing, import, save/load, ZIP export
src-tauri/                      Native Tauri shell / scoped save dialogs
\`\`\`

The model is converted to an **object-space, centered/scaled preview mesh** for consistent local ray distances. Its UV geometry is rasterized into floating-point position/normal buffers. A CPU-built BVH is uploaded as packed floating-point textures; GPU ray shaders traverse it. Layers are composed into render targets and changed layers invalidate downstream caches. Brush stamps are evaluated against the 3D position buffer, not just planar UV distance.

### Performance decisions

- BVH reduces triangle traversal work compared with testing all triangles per ray.
- AO, bent normal and thickness share the same packed BVH and position/normal buffers.
- Expensive geometric maps are computed on demand, not every frame.
- Surface data and layer material results use GPU render targets.
- Final materials are padded in a reusable GPU scratch target to reduce UV-seam bleeding.
- Live parameter editing skips full-resolution UV dilation and normal-map regeneration until the slider is released (or numeric entry settles).
- Material channels are invalidated independently; editing roughness will not regenerate edge masks, color, or metallic.
- A changed smart mask renders at at most 512px during interaction, then returns to the full selected bake resolution.
- Compiled shader programs are reused instead of reconstructed for every slider event.
- Incremental layer composition caches previously evaluated lower layers.
- Geometry-aware smart masks are evaluated **once per dirty layer** instead of redundantly on each material channel.
- Device-pixel-ratio is capped at 2 for viewport performance.
- Model data is non-indexed deliberately; for extremely large assets, indexed/interleaved geometry and sparse texture tiling would be better.

## Map interpretation

| Exported map | Meaning |
| --- | --- |
| BaseColor | Procedural layered color, converted to sRGB for PNG |
| Roughness / Metallic | Layer-composited scalar channels |
| Normal | Tangent-space height-derived **approximation** |
| Height | Layer-composited painted relief field (neutral 0.5) |
| AO | Local, distance-limited ray visibility |
| Curvature | Vertex-neighborhood convexity estimate (0.5 neutral) |
| Position | Object-space position; raw authoring buffer uses float. The exported PNG is normalized to the preview mesh bounding box (0–1 per axis). |
| WorldNormal | Object-space normal direction encoded 0..1 |
| Thickness | Approximate inward hit distance |
| BentNormal | Averaged unoccluded ray direction |
| ID | Stable per-mesh/per-material-group colors for visualization |
| Elevation | Normalized Y-position |
| Opacity | Mesh coverage |

## Technical references

- [Three.js WebGLRenderTarget](https://threejs.org/docs/pages/WebGLRenderTarget.html)
- [Tauri security](https://v2.tauri.app/security/)
- [Substance 3D Bakers documentation](https://experienceleague.adobe.com/en/docs/substance-3d/bakers/home)
- [MikkTSpace](https://github.com/mmikk/MikkTSpace)
- [Ben Golus: Triplanar normal mapping](https://bgolus.medium.com/normal-mapping-for-a-triplanar-shader-10bf39dca05a)
- [Intel Embree](https://www.embree.org/) (option for an additional native CPU backend)

## License

No license has been selected; reuse permissions are not granted by this README.

## Signed mean curvature (independent smart mask)

Choose **＋ Mask → Signed mean curvature** on any material layer. This generator uses signed discrete mean curvature, not edge-wear distance or the older curvature heuristic. For a consistently outward-oriented mesh, positive values are convex and negative values concave. **Curvature region** chooses Convex, Concave, Both or Signed (50% grey is flat). **Curvature smoothing** blends the raw, two-iteration and six-iteration edge-aware fields without recalculating geometry when the slider moves. **Curvature cutoff** suppresses weak convex/concave curvature; **Curvature intensity** scales the response. Existing mask-specific Angle Threshold (object-space surface tilt for this generator), Contrast and optional Grunge remain available.

The geometry is welded by 3D position within each submesh before computing cotangent weights, regardless of UV seams and rendering-normal splits. Vertex areas use barycentric area weights; boundary, degenerate and highly obtuse triangles are handled defensively. Values are normalized by a robust 95th percentile and encoded symmetrically into the GPU map (0=concave, 0.5=flat, 1=convex). The baked signed map uses **R/G/B for fine/medium/broad curvature**. The old curvature map is retained for backward compatibility.

## Mask preset browser

Select any material layer, then click **▦ Presets** beside the smart-mask add controls. Filter by Wear, Weathering, Dirt, Surface, Curvature or My presets, or search by a preset name, effect or tag. Click a preview card to see its mask stack and description. Double-click a card to add, or use **＋ Add to stack** to preserve your current mask stack, or **Replace stack** to replace just the procedural masks. Every effect remains fully adjustable after applying a recipe.

To save your own preset, open the browser, choose **＋ Save current masks**, enter a name, and choose **Save selected mask** or **Save entire stack**. Saved recipes remain available in **My presets** across app restarts (within the same local application profile) and can be deleted. The small grayscale previews are illustrative rather than a GPU bake of your particular model; the real result appears in the viewport after application. Custom presets are local to the app and are not synced to GitHub or other devices.

## Edge-anchored leaks and gravity streaks

The **Leaks / drips** and **Gravity streaks** generators no longer scatter independent drip rows down the middle of arbitrary faces. Peent3D detects upper boundary edges or geometric ledges on the imported, welded 3D mesh (without treating UV island boundaries or internal coplanar triangulation edges as sources). It seeds deterministic particles along those sources and transports them across adjacent surface triangles in the projected-gravity direction. Surface-flow segments are packed into a compact GPU atlas indexed by source triangle and reused across editable mask parameters.

**Density** selects how many precomputed source particles are active. **Length** limits the travel distance from the top source and produces varied trail endings. **Line Width** changes the width of the core and its surrounding moisture halo. **Gravity** controls limited lateral capillary drift. **Angle Threshold** filters source creases (180° is treated as unrestricted for compatibility with older streak presets). **Cavity influence** adjusts how strongly sheltered areas retain leaking material. Since paths are attached to the actual mesh, open upper rims, overhangs and roof-to-wall transitions can emit stains, while smooth coplanar seams and the middle of a wall cannot. Non-manifold edges are excluded as ambiguous sources.

This approximates particle advection and surface adhesion for static texture authoring. It does not simulate full Navier–Stokes dynamics, droplets detaching into free space, or rivulets merging. Some very complex imported meshes can reach the per-triangle flow-candidate budget; the most prominent traces are retained.

## UV island seam correction in smart masks

Peent3D v0.3.1 automatically stitches procedural smart masks along UV splits that represent the **same connected geometric edge**. This is not simple UV-space blur: the CPU builds a correspondence atlas between triangles welded by their 3D coordinates, within each mesh, and uses the opposite island's UV edge direction and inward offset to sample valid texels on both sides. After all the selected layer's smart masks are combined, a GPU pass blends the two corresponding mask values near the seam; the mask result is copied back to its per-layer cache. The corrected coverage is then used for the material channels and smart-mask preview, with the correction following whichever generator, angle threshold, breakup, and blend mode you selected.

The pass is on by default. Within the material's Smart mask stack inspector, **Fix UV island seams** toggles it; **Seam blend width (px)** sets the narrow transition band, with an individual reset button and default of 3.5 px. Adjustments only recomposite affected cached smart masks, not the geometry-based generators. Ordinary continuous UV edges are ignored. Physically separate meshes remain separate even when they occupy the same location; non-manifold 3D edges are excluded. Limitations: this does not repair overlapping/stacked UV islands or missing UV topology, nor does it replace padding of final exported texture channels.

## Reusable materials and mesh-map setup

The new **Materials** button opens a searchable gallery with built-in starters and saved recipes. Save a single edited material layer or an entire multi-layer material stack. Both options retain PBR parameters, individual smart-mask settings, blending, order and embedded image fills. Applied materials create **new editable layer and mask IDs**, so adjusting a reused material never alters the saved recipe. The Tauri version stores these recipes atomically in its persistent app-data folder, independent of the executable's location; no login or cloud sync is required. Use **Delete saved material** to remove a custom entry. Paint-mask strokes are UV/mesh dependent and are intentionally kept only in project files.

New documents open on an **unwrapped cube**, and the texture resolution defaults to **2048 × 2048**. The ray and resolution controls live in the **Mesh maps** popup, accessible from the top toolbar. Initial mesh import and project load still perform the necessary bake once. Click **Rebake mesh maps** only when you change geometric bake settings; switching, saving, or loading material recipes does not rebake. Opening old projects still respects their previously saved resolution and mesh geometry.

### v0.3.3: Baked-map holes near vertices and AO seam continuity

Some imported meshes have very narrow UV triangles or split UV islands, so a traditional GPU triangle rasterizer can leave uncovered pixels near triangle tips. Peent3D now expands UV raster coverage only for baking (0.72 texture pixels outward from each triangle's UV centroid); the actual 3D geometry and authored UV coordinates are unchanged. Remaining uncovered pixels near an island are filled using validity-aware nearest-neighbor padding before later bakes and sampling. This is distinct from PBR output padding and prevents zero-valued position, normal or AO samples at UV boundaries. Full-resolution raw geometry maps and half-resolution ray maps are both repaired before smart-mask evaluation.

**Ambient occlusion** has its own additional topology-aware seam-stitch pass after ray baking. Smart-mask generators sample its corrected AO texture, using validity-aware bilinear filtering to avoid black fringes where texture filtering overlaps an invalid atlas gutter. The final combined smart-mask seam fix remains enabled and still handles seam boundaries and flipped UV islands. This reduces the visible dark lines and missing mask wedges at connected edges/vertices; it does not magically resolve invalid UV unwraps, overlapping UV islands or entirely degenerate triangles.

## Working with editable smart masks

Select a material and expand it in **Layers & Masks**. Click **Paint mask** to paint the visibility of the entire material, or select an individual smart-mask generator and switch to **Paint** to paint corrections only into that generator. Choose B/paint (white), E/erase (black), or R/Restore Generated. The underlying procedural generator remains live: sliders, angle thresholds, blend modes and baked geometry maps are independent of brush strokes. **Clear corrections** discards your painting and returns to the pure procedural mask; **Mask black** and **Mask white** override it with a solid painted mask. **Undo brush** / **Redo** or Ctrl+Z/Ctrl+Shift+Z step through recent strokes.

Brush sliders affect stamping and interpolation without forcing geometry-map rebakes. UV painting uses a triangle spatial grid; multi-dab brush passes reuse shader materials and 8-bit paint render targets, and all four PBR channels share the cached per-layer smart mask. Effects still recomposite on paint changes but baked AO, signed curvature, edge-distance, and runoff fields remain cached.

## v0.7.0 — Tauri and dense meshes

- Windows desktop uses Tauri 2 and the system WebView2 runtime; no bundled Electron/Chromium distribution. Download the NSIS installer if WebView2 is absent. The standalone EXE needs the installed runtime.
- Build requirements: Node.js 24, stable Rust, Windows MSVC build tools, WebView2 and the prerequisites in the [Tauri installation guide](https://v2.tauri.app/start/prerequisites/). Run `npm ci`, `npm run dev`, or `npm run dist:win`. The latter produces the executable and NSIS installer under `src-tauri/target/release/`.
- Bake the full geometry without a fixed 342,392-triangle cap. Sparse, device-sized atlases store only populated data, shared feature segments, and compact ray-tracing BVH nodes. Real VRAM/RAM and data texture size still limit the maximum practical mesh. High-density meshes can take longer and benefit from lower map resolution/ray sample count for preview bakes; this does not change the mesh.
- Material recipes from the Electron app-data directory are copied on first use when no Tauri material library exists. Projects are unchanged.
- `npm test` includes dense mesh regressions; `npm run build && npx playwright-core install chromium && npm run test:ui` exercises the browser renderer. Windows CI compiles and packages the native shell.


## v0.8.0 — Auto UV and organic masks

- On mesh import, choose **Keep existing UVs**, **Auto unwrap**, or **Cancel**. For a mesh without usable UVs, auto unwrap is recommended; it can also be done later using **Auto UV** in the top toolbar.
- xatlas runs offline in a cancellable dedicated worker, retains triangle order, object/material IDs and normals, and packs charts into one square UV tile with configurable padding. The 2D UV layout can be inspected before baking. Replacing UVs on a painted mesh clears UV-dependent baked maps, masks and undo history after confirmation; material settings survive.
- New 3D noise generators: Warped clouds, Organic cells, Crackle veins, Pitted speckles, Fibrous marble, Ridged turbulence. They are also options for procedural grunge. Noise types have editable scale, seed, detail and warp; Min/Max thresholds remap grayscale to 0–1.
- Add a **Levels** effect in the generator stack to remap the accumulated results above it, without modifying their settings. Min is the black point, Max the white point, with modifier opacity and reordering.
- Direct delete controls on layers, paint masks, generators, Levels and painted corrections. Deleted paint resources and their undo entries are released; even the final layer can be removed. Add a new material or paint layer to start over.
- The xatlas and xatlas-wasm MIT license notices are distributed in `THIRD_PARTY_NOTICES.txt`.
- Tests: `npm test`, `npm run test:ui`, `npm run test:features` (after build and Playwright Chromium installation).


## v0.8.1 — geometry-only edges and cavity

The feature baker now uses the same canonical padded 3D position and triangle ID for every angle-dependent lookup. The four internal channels hold convex distance, concave distance, convex dihedral angle and concave dihedral angle; none of those channels is texture coverage. This fixes a padding bug that could overwrite legitimate edge values at island boundaries.

- Convex and concave features are found on correctly wound, two-face manifold edges welded within a mesh. Coplanar triangulation, UV cuts, rendering-normal splits, open/degenerate/non-manifold edges, and nearby disconnected shells are not treated as creases.
- Exact UV raster samples take priority over conservative tip coverage. Both curvature maps are geometry-derived; AO and thickness use geometric face normals with an object-space ray sampling phase.
- **Edge angles** (red convex, green concave) visualizes the measured angle in a narrow physical band; **Geometric cavity** shows concave features only. Both are exportable. For editable widths and thresholds use the edge-wear or cavity smart generators.
- Optional seam correction is restricted to matched smooth geometric edges and ray-derived maps; exact 3D edge and curvature fields are never blurred merely because a UV island ends.
- Existing projects automatically bake with the improved geometry pipeline when opened. UVs must still be non-overlapping and have sufficient resolution and padding for distinct surfaces.
- `npm run test:geometry-ui` checks actual GPU texels on split and continuous UV fixtures, in addition to the CPU topology and dense mesh regression tests.


## v0.9.0 — Region fills

Press **G** or click the fill bucket, select a region mode in the viewport toolbar, then click the model or the UV view. Use **Value** for grayscale, **X** or **B/W** to switch between black and white, and Ctrl+Z/Ctrl+Shift+Z to undo and redo. All modes apply to the selected layer paint mask or individual smart-mask correction. Choose a foreground color and **Paint layer** to create a new editable color layer with an empty mask.

| Mode | Region |
| --- | --- |
| Triangle | One actual mesh triangle |
| Polygon | All triangles of the original OBJ face, including quads and n-gons; already-triangulated inputs (including glTF/GLB and older project meshes without polygon IDs) behave like Triangle |
| Mesh | All polygons connected by shared welded 3D edges within the same imported mesh, including across UV seams |
| UV chunk | Connected surface triangles sharing matching UV edges, stopping at UV borders |

Original OBJ polygon IDs survive Auto UV and compact project saves. Mesh and UV regions are prepared once in a background worker on the first connected fill; later fills use cached GPU lookup data. The fill is a single GPU mask pass over the baked triangle IDs rather than a CPU per-pixel flood fill. Existing UVs must not overlap if their surfaces need independently painted textures. Bake mesh maps first. Run `npm run test:fill-ui` after building to exercise actual GPU fill pixels, undo/redo and smart-mask overrides.


## v0.10.0 — Screen projection brush

- **Screen projection** is the default when painting, erasing or restoring in the 3D viewport. The circular brush projects along the view rays instead of filtering by the picked face's normal. Paint continuously over visible creases and UV seams; the GPU depth pass rejects hidden surfaces.
- Select **Surface brush** in the compact projection selector to use the original object-space brush. The UV view retains its existing surface brush, and region fills are unchanged. Screen projection requires renderable WebGL2 float32 textures; unsupported GPUs retain the original surface brush.
- The screen brush size is its diameter in logical viewport pixels, independent of camera zoom and texture resolution. The cursor matches the footprint; **[ / ]** resize either mode. Presets, pressure, spacing, grain, jitter, flow, grayscale value, color layers, mask corrections and undo/redo continue to work.
- The visibility buffer holds exact visible triangle IDs and reciprocal-depth planes, and is rebuilt only after camera, viewport size or mesh changes. Screen-space strokes interpolate without CPU raycasts. Only the visible side can be projected; rotate around the model to paint obscured areas. UV overlap and insufficient texture resolution or island padding still limit independent/seamless results.
- Run `npm run test:projection-ui` after building to exercise GPU pixel readbacks on two steeply folded faces with split UVs and a hidden rear plane, erase/undo, continuous strokes, camera changes and smart-mask restoration.


## v0.11.0 — Brush workshop

Open **Brushes** in the top toolbar or the compact brush settings button next to the preset selector. The workshop has a searchable gallery, tip and stroke previews and an interactive test pad. Choose a starter or edit the current working brush, then **Use brush** to apply it or **Save new** to create a named preset. Custom presets can be updated and deleted; built-ins are read-only. The gallery is stored locally (up to 80 custom brushes) and can be exported/imported as a Peent3D JSON brush library.

- **Tip:** procedural round, chalk, scratch, square, speckle and bristle tips; import PNG/JPEG/WebP as an alpha/grayscale tip. Images are converted to 128×128 coverage masks, using transparency for transparent images and luminance for opaque images. Invert coverage if needed. Set screen diameter, surface radius, hardness, spacing, roundness and angle.
- **Dynamics:** size, angle and roundness jitter, minimum size/roundness, optional pressure size/roundness, stroke-direction rotation and X/Y flip jitter.
- **Scatter:** 0–1000% of the brush diameter, along one or both axes, up to 8 stamps per dab with count jitter.
- **Texture:** grain, clouds, cells and fibers with amount and scale. **Dual tip:** second procedural tip with count, spacing, size, scatter and multiply/maximum/subtract combine.
- **Transfer:** flow, flow jitter, optional pen-pressure flow and stroke smoothing. Use the same authored tip on screen-projected and surface brushes, color layers and smart-mask corrections.
- Settings are for grayscale mask coverage driving editable material layers, not per-pixel RGB painting. Photoshop ABR files and Photoshop-specific wet-paint/color-dynamics simulations are not implemented. Share custom brushes with the JSON library instead.
- Run `npm run test:brush-ui` after building to exercise gallery persistence, preview, test pad, import/export, and pixel-readback of an imported asymmetric tip on the GPU.

## v0.12.0 — HDRI environment lighting

Use **Lighting** in the 3D Material viewport to select Studio softboxes, Overcast sky, Warm sunset, Classic lamps, or import your own **2:1 .hdr / .exr** equirectangular dome. Original custom files and current lighting settings are stored locally; remove domes via the picker.

HDR/EXR decoding and linear-light downsampling run in a worker. Input is limited to 256 MiB and 40 million pixels (8K panoramas supported); runtime filtering uses up to a 2048px panorama and a GPU-prefiltered environment map. The model receives diffuse sky irradiance and roughness-dependent specular reflections, with adjustable skylight intensity, rotation, exposure, background visibility and blur. This is image-based PBR lighting, not ray-traced interreflection or a lightmap bake. Viewport lighting never modifies mesh maps, painted channels or exports.

## v0.13.0 — PBR texture sets

Click **Textures** beside Add in the Layers panel to create a texture layer, or **Assign/Edit texture set** under a selected layer's material properties. Assign any of base color/diffuse, tangent-space normal, roughness, metallic, height and material ambient occlusion. Multiple named PNG/JPEG/WebP files can be auto-assigned (16 MiB per file); manual assignment and R/G/B/A/grayscale selection are available, including roughness from inverted gloss and conventional ORM/MR packed textures.

Choose Mesh UVs or Triplanar and adjust tiling. Base color is decoded from sRGB; all data maps remain linear. Normal strength and DirectX green-channel inversion are available. Triplanar normals are converted to the authored UV tangent frame before compositing with height relief, using a lazily rasterized tangent frame rather than treating the RGB image as a world normal. Enable **Only affect assigned channels** to leave other channels of underlying layers intact. Ordinary layer and generator masks, region fill, paint, opacity and reordering apply to texture layers. Texture sets are saved inside projects and material recipes. MaterialAO.png is exported separately from geometry AO.png.

### Cached project snapshots (version 3)

Saving a project now writes a compressed binary archive containing the exact source UVs and positions, expanded paint geometry (including any fallback UV layout), lossless raw half-float/byte mesh maps, edge threshold caches, feature/runoff/seam atlases, and authored paint masks. Imported image files are embedded once even when reused by packed channels. Compression and archive decoding run in the background worker; GPU map transfer reports progress. Opening a new-format baked project restores all stored data directly, **without running Auto UV, CPU bake analysis, BVH construction, UV rasterization or ray baking**. Material layer composition uses the restored maps, so generators and painting remain editable. A manually requested rebake still works; it builds a BVH if needed. Legacy v1/v2 projects do not contain bake results and require a one-time bake before saving in the new format. Unbaked projects stay unbaked on reopen. Files may be larger than older projects because the bake is actually stored. The archive has a 1 GiB compressed / 2 GiB uncompressed snapshot limit.

## v0.18.0 — Rust stains and weathering detail

**Size** scales object-space weather noise from 0.25× to 4×. Larger values make coarser patches. Surface shading updates immediately. New aging steps use the new scale, preserving recorded damage, brush radius and projectile size.

**Paint over steel** develops sparse corrosion spots at microscopic flaws. Nearby damp paint absorbs iron pigment and downhill runoff leaves fading streaks. The Rust mask stores attached oxide and the Stains mask records discoloration. Rinsing preserves both and can extend existing stains.

## v0.17.1 — Weathering precision

Weathering uses a shared full-precision position cache on GPUs with float render targets (64 MiB at 2K). Finished material maps use filtered mipmaps in the viewport. Previously saved simulation results remain intact. To replace patterns already in a weather mask, duplicate the layer, reset weather on the copy and age it again.

## v0.17.0 — Weather

After baking, select a layer and choose **Weather**. Layer masks, opacity and higher layers still apply. Expand the layer to edit, bypass or remove its Weather entry. Choose **Weather visible stack** to add a transparent layer at the top with the Aging brush selected. It uses the chosen material profile for the whole surface.

**Aging brush** works in 3D and UV views. Hold or drag to advance exposure only under the brush. Set the brush radius and speed (1 to 60 exposure steps per second). The viewport updates during the stroke. Local time advances separately at each sample. **Age × 10** and **Age + impacts × 10** still affect the entire unmasked area of the layer.

Adjust **Rust saturation** to recolor existing corrosion. The default is 46%. The build-up controls set future deposition rates. Dust settles on upward faces, wet pockets retain mud, and small sand grains and leaf fragments collect in creases. Debris is procedural texture detail, so its appearance depends on texel density.

For painted metal, place a paint layer above a steel layer. Choose each layer’s profile explicitly if the name and metallic-value guess is wrong. Alt-drag orbits. Click on the mesh or UV view to apply impacts, directional scratches, water or splatter. Adjust force and radius and strike the same spot repeatedly to accumulate fatigue. Bypass compares against the original. Reset discards that layer’s state.

**Age × 10** advances gravity-driven moisture exchange, ledge runoff, evaporation, erosion, dirt and oxidation. **Age + impacts × 10** also fires eight fragments per step. Impacts use normalized object space. Local water exchange is bounded by geometric proximity, with precomputed runoff paths crossing UV seams. Recesses shelter moisture and accelerate corrosion on iron/steel. Paint chips reveal lower layers. Choose **Paint over steel** to age chips on the paint layer. Fresh chips expose the nearest visible unmasked metallic layer below the coating, with a steel fallback. The surviving coat covers the oxide. Rust stains from runoff can still cross intact paint. Each layer stores its own damage. Choose **Paint over non-rusting base** or **Non-rusting metal** to suppress oxide.

**Impact** dents the surface and builds coating fatigue. The viewing direction influences force in 3D. **Scratch** creates tapered cuts around the selected angle. **Hit variation** controls spread in shape, force and direction for new contacts. **Rust rate** controls future growth. Add a water drop to a chipped area and age it to bring out ochre stains, reddish scale and deep brown pits. **Surface relief** adjusts existing height and normal detail. These are artistic approximations. The damage affects PBR channels and height-derived normals without deforming vertices. Enabling weather on texture-only layers adds the damage to the existing material even where a texture channel was omitted.

**Rinse × 10** applies clean water without introducing fresh deposits, wear or corrosion. Adjust **Wash strength** to change how readily deposits detach. A GPU drainage map routes water, dirt, iron pigment and mud along the steepest local 3D descent. Neighbouring samples exchange moisture. Flow slows in pockets and exits at exposed drops. Transport is area-weighted and bounded by texture capacity. Sand and leaves shed locally. Fresh bakes include drainage links across hard UV splits, while old cached maps only link smooth splits. Re-bake older projects if those extra links are needed. This is a shallow surface approximation with one downhill receiver per texel. It does not trace airborne drips to other surfaces.

**Bombard** fires a random mix of metal blocks, slivers and shards, or the selected shape. Set the count, relative launch speed and size. A worker sweeps each randomly oriented convex fragment against mesh triangles and selects the first contact. The normal energy drives indentation and the remaining tangential velocity after friction drives a tapered scrape. Velocities and dimensions use normalized artist controls. The model omits spin during travel, deformation of the projectile and secondary bounces.

State is allocated on demand at the bake resolution up to 2048 × 2048 per layer in two RGBA16F targets plus a third for deposits and local time when aging, with one shared scratch target and two shared drainage targets. At 2048 px each target costs 32 MiB. Older 1024 px simulations are resampled on the next weather operation, preserving old marks at their original detail. New events use the full resolution. The Damage and Climate views show the first three channels of each. Export writes separate fatigue, scratch, dent, material loss, moisture, rust, dirt and stain masks. Aged layers also export mud, sand and organic coverage masks. Simulation state is included in project archives. UV replacement and mesh replacement clear surface state. Weather events have independent reset and bypass controls and do not enter the paint undo stack.
