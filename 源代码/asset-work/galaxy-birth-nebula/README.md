# Galaxy birth nebula: isolated Blender asset source

These files do not overwrite the Paper03/Solar05 experiment. The runtime PNGs are
actual Blender Cycles CPU emission renders of reproducible shader-node density,
bright fiber, dark-lane, and alpha fields. They are **not** RGB screenshots of the
final nebula. Runtime blue/violet grading happens in the shared cloud material.

## Reproduce safely

Use Blender 5.2.1 LTS in background mode, `--threads 2 --python-exit-code 1`, and
`--python asset-work/galaxy-birth-nebula/bake_nebula_atlas.py`. Pass one profile:

- `-- --resolution 256 --atlases 1 --pilot`: low-load single-atlas probe.
- `-- --resolution 2048 --atlases 2 --final`: two sequential final atlases. Obtain
  the task's resource approval first, keep GPU disabled, and do not run alongside
  builds. Stop on available RAM below 2 GiB or graphics errors.

The script uses CPU, two threads and four Cycles samples. It saves inspectable
`.blend` shader sources here and final PNGs/manifest under
`src/visuals/galaxyBirthNebula/assets`. No existing star source is opened.

## Runtime contract

`createGalaxyBirthNebulaLayer()` creates one InstancedMesh, one shared plane and
one material, at most 24 sorted cloud instances. Call `.load()` explicitly only
inside the approved development sample, then call `.update(frame)` from the
host's existing animation loop using its capped/paused visual clock. Add its
`.object` to the existing scene. Never start another renderer or camera.

`sampleNebulaBirthPosition(paperId)` in the pure `nebulaDensityField.ts` module
samples the same eight continuous filaments. Values already use the display
world scale (roughly -1.5 to 1.5); do not multiply them by the V20 unit scale.
Clouds and positions are decorative presentation, not semantic coordinates.

Call `.fail(reason)` on shader initialization failure and keep the existing fine
dust visible. A later explicit `.load()` retries. Call `.dispose()` at Canvas
teardown; repeated disposal and completion after disposal are safe. Texture
memory estimate with mipmaps is 42.67 MiB, below the 64 MiB allowance.

Run the non-GPU audit:

`node --experimental-strip-types scripts/galaxy_birth_nebula_asset_audit.mjs`

Asset integrity and lifecycle PASS is not a visual or GPU performance PASS.
