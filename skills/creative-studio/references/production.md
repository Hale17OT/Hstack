# Production guidance

Use the sections relevant to this commission.

## Source and inspect

Record each candidate's creator, source URL or supplied path, license evidence, permitted use, attribution, modifications and decision. Flag unknown terms and keep uncleared assets out of release bundles. File possession alone does not establish reuse rights. Separate generated concepts from sourced production files. Do not purchase, upload private assets or publish without authorization.

For a visual catalogue, render comparable previews in an isolated scene with consistent camera, scale reference and neutral light. Label missing textures, broken imports and uninspected files. Keep supplied scripts disabled. For asset-heavy work use one ledger row per stable ID.

```csv
id,name,creator,source,license_evidence,usage,credit,source_file,preview,units,dimensions,pivot,materials,rig,collision,lod,export_file,status
```

Use unknown for missing evidence and N/A for irrelevant fields. Tie layout annotations, filenames and exports to these IDs.

## Spatial composition

Mark foreground, subject, background, paths, sightlines, interaction zones and camera cones on the floor plan. Compose desktop and portrait independently around the same landmarks. Test the first read at thumbnail size with motion and labels absent. Show where the eye lands, what can be reached, and which objects overlap. Preserve negative space for reading and controls.

For an authorized Blender blockout, work on a copy. Set units, use named collections and simple volumes, save camera transforms and render at target aspect ratios. Compare value separation and occlusion before adding detail. Vary lighting with cameras and geometry held fixed. Save the editable scene with a dependency manifest. Concept imagery cannot establish a working scene.

## Assets and delivery

For hero props or characters show scale, distinguishing silhouette, material callouts and views needed by the modeler. Include pivot, articulation or movement envelope when relevant. For a sequence maintain screen direction and identify what changes between shots.

For web delivery record measured triangles, texture sizes, file weights and materials where available. Identify candidates for instancing, baking or lower detail. Label estimates and keep runtime performance unverified until measured on target hardware. When export is requested, reopen the export separately and check scale, orientation, material links and required animation if permitted. Report gaps without silently changing the intended format.
