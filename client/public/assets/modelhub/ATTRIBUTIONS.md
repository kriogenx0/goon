# Attributions and licenses

Every model in this repository may be used, changed and redistributed in commercial projects. Most third-party packs are CC0 (public domain); credit is given anyway as good practice. The Golden Night models and the cars in `vehicles/cars/` are CC BY 4.0, which requires credit: any game that ships one must show its credit (title, author, link, license) somewhere players can see it, such as a credits screen.

## characters/survivor/
Original Blood Night survivor (v5), built for this project in Blender from MakeHuman anatomical base assets (CC0, notice in `characters/survivor/MakeHuman-LICENSE.md`) and re-textured dark, grimy and bloodied. Rigged on the **Mesh2Motion** human skeleton (65 bones with fingers; `hand_l`/`hand_r`, `head`, `spine_03` etc.) with Mesh2Motion animation clips: Idle (wounded), Calm, Walk (cautious), Limp, Jog, Run (sprint), Jump, Crouch, CrouchMove, RifleReady, RifleFire, RifleReload, PistolReady, Hit, Death. Mesh2Motion art assets are CC0, https://github.com/Mesh2Motion/mesh2motion-assets. Source `.blend` and build scripts are in the Blood Night repository under `Art/Survivor/v5/`.

## vehicles/abandoned/
Original Blood Night vehicles, generated in code by `Art/Vehicles/build_vehicles.mjs` in the Blood Night repository (no third-party geometry or textures). Each file is one static mesh with embedded paint, roughness/metal and glass textures baked from 3D noise: dust, road grime, rust, scratches, panel seams, blood, bullet holes and fire damage. Rebuild with `node Art/Vehicles/build_vehicles.mjs <path to this repo>/vehicles/abandoned`.

## characters/golden-night/, weapons/golden-night/, environment/golden-night/
Original **Golden Night** models by kriogenx0, built in code in `kriogenx0/golden_night-mac` and exported to glTF with `make share-models`. CC BY 4.0, https://creativecommons.org/licenses/by/4.0/. Credit: "Golden Night models by kriogenx0, CC BY 4.0". Textures are embedded and use nearest filtering.

## characters/jade/
Original Jade Fox heroine, built in code for that game from MakeHuman anatomical base assets (CC0, same notice as `characters/survivor/MakeHuman-LICENSE.md`). `Jade.glb` is exported from the game's own figure with three.js GLTFExporter: body, hair, default outfit, bow and quiver, with painted skin and eye textures embedded. The game's strand-shaded eyelashes are left out because glTF cannot carry that shader. The build script (`tools/build-human.mjs`) and outfit code live in the Jade Fox repository.

## zombies/blood-night/
Original Blood Night infected (`Walker`, `Runner`, `Crawler`, `Brute`), built in code by `Art/Zombies/build_zombies.py` in the Blood Night repository. Bodies are the **MakeHuman** base mesh with MakeHuman macro and body targets (CC0, released September 2020; notice in `characters/survivor/MakeHuman-LICENSE.md`). Rigged on the **Mesh2Motion** human skeleton with Mesh2Motion animation clips (CC0, https://github.com/Mesh2Motion/mesh2motion-assets): zombie idle, idle 2, walk, walk 2, walk 3, run, scratch, yell and rise, plus crawl, two-handed overhead slam, ground pound, hit-chest and death-A. Clothing, rot, wound and blood textures are painted procedurally for this project (no third-party textures).

## zombies/
**Zombie Apocalypse Kit** by Quaternius, https://quaternius.com/packs/zombieapocalypsekit.html. CC0.
`Zombie_Basic.gltf`, `Zombie_Chubby.gltf`, `Zombie_Ribcage.gltf` share one rig with these clips: Idle, Walk, Run, Crawl, Death, HitReact, Punch, Idle_Attack, Jump, Jump_Idle, Jump_Land, Run_Arms, Run_Attack, Wave, Yes, No.

## weapons/kenney/
**Starter Kit FPS** by Kenney, https://github.com/KenneyNL/Starter-Kit-FPS. CC0 ("Sprites and 3D Models (CC0 licensed)"). `blaster.glb`, `blaster-repeater.glb`. The kit's shared `colormap.png` palette texture is embedded in both files so they load on their own.

## weapons/quaternius/
**Ultimate Guns Pack** by Quaternius, via Poly Pizza, https://poly.pizza/bundle/Ultimate-Guns-Pack-cpgUfI4t2F. CC0. 21 realistic firearms: pistols, revolvers, submachine guns, assault rifles, shotguns, sniper rifles and a bullpup.

## environment/post-apocalypse/
**Zombie Apocalypse Kit** environment set by Quaternius, via Poly Pizza ("Post Apocolypse Pack"), https://poly.pizza/bundle/Post-Apocolypse-Pack-jg0We8Clu0. CC0. Urban debris in the same style and texture atlas as the zombies.

## environment/nature/
**Stylized Nature MegaKit** by Quaternius, via Poly Pizza, https://poly.pizza/bundle/Stylized-Nature-MegaKit-T34GZFA0fm. CC0. Dead, twisted and regular trees, pines, rocks, ferns and wispy grass.

## environment/polyhaven/
Photo-scanned models from **Poly Haven**, https://polyhaven.com/models. CC0. `boulder_01.glb`, `fern_02.glb`, `namaqualand_cliff_02.glb`, `rock_moss_set_01.glb`, packed from the 1k glTF downloads with their textures embedded. The fern's separate alpha mask is baked into its base colour (alpha mode MASK, double sided). The scans are dense; Jade Fox thins the boulder and cliff at load time.

## environment/polyhaven/ (added for Goon, December 2026)
More photo-scanned props from **Poly Haven**, https://polyhaven.com/models, CC0, packed from the 1k glTF downloads with textures embedded (crates, jerrycan and medical box resized to 512 px): `ammo_box`, `medical_box`, `wooden_military_crate`, `old_military_crate` (crate "a" of the pair only), `metal_jerrycan_green`, `wooden_crate_02`, `barrel_01` (Poly Haven `Barrel_01`), `old_tyre`, `metal_trash_can` (the rusty can of the pair only), `utility_box_02`, `tree_stump_01`, `rock_moss_set_02`. Also `concrete_road_barrier` (simplified from 61k to 4.9k triangles) and `steel_frame_shelves_01`, both with 512 px textures.

## weapons/polyhaven/
Photo-scanned weapons from **Poly Haven**, https://polyhaven.com/models, CC0, 1k textures resized to 512 px and embedded: `machete`, `stick_grenade`, `service_pistol` (pistol "a" with its slide, hammer and trigger; spare magazines, bullet and pistol "b" removed) and `bolt_action_rifle` (Poly Haven `bolt_action_rifle_7_62` without the scope, cloth wrap and loose bullet). The guns' muzzles point along +X; the machete and grenade stand along +Y.

## environment/trees/
Realistic trees generated with **EZ-Tree** by Daniel Greenheck, https://github.com/dgreenheck/ez-tree (MIT, including its bark and leaf textures). Built from the library's presets in a headless browser and exported with three.js GLTFExporter, then textures resized to 512 px WebP: `pine_medium` (preset "Pine Medium", seed 101), `pine_large` ("Pine Large", 202), `oak_medium` ("Oak Medium", 303), `ash_large` ("Ash Large", 404). About 14k to 22k triangles each; leaves are alpha-masked, double-sided cards. Trunk base at the origin. `unreal/` holds copies of `oak_medium`, `ash_large` and `pine_medium` with the WebP textures re-encoded as JPEG (bark) and PNG (alpha leaves), because Unreal's glTF importer cannot read WebP; made with blood_night `Art/Tools/glb_webp_to_png.py`, otherwise identical.

## vehicles/abandoned-real/
Blood Night wrecks made from the CC BY 4.0 cars in `vehicles/cars/lod/` (credits below; **credit required**). **Changed further**: unpacked to plain glTF with PNG textures, merged into one mesh, resized to real length, turned to face +Z, repainted, dirtied, given rust, soot and blood in vertex colours, nose-crumpled, burned (glass removed) and, for the police car, a light bar added. Built by `Art/Vehicles/prep_real_cars.mjs` in the Blood Night repository. Sources: civic → Honda Civic Type R FK8 by Nieve5677; lancer → Mitsubishi Lancer Evolution IX by Benit Kibabu; m3 → BMW M3 E46 by MMC Works; wrx → Subaru Impreza WRX STi 2004 Custom by MAC ULT ARTS; ae86 → Toyota AE86 Sprinter Trueno Zenki by Martin Trafas; mustang → 2017 Ford Mustang GT by IsaacOldton; challenger → ( FREE ) Dodge Challenger SRT by SDC PERFORMANCE™️.

## vehicles/cars/
Real-car models from Sketchfab, each under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Prepared for Redline (`kriogenx0/redline-web`, `tools/prep-model.mjs` and `tools/make-lods.mjs`): **changed from the originals** by simplifying the meshes, resizing and compressing textures, converting spec-gloss materials to metal-rough, separating the wheels and meshopt-compressing the geometry. `lod/` holds a lighter copy of each (about 30k to 140k triangles) for distant cars and low graphics settings. Same file names in both folders.

- `ae86-trueno-1986.glb`: [Toyota AE86 Sprinter Trueno Zenki](https://sketchfab.com/3d-models/toyota-ae86-sprinter-trueno-zenki-a5737bf3cc9b4179a6e5ebe173ff70d9) by Martin Trafas, CC BY 4.0.
- `mx5-nd-2022.glb`: [Mazda MX-5 (ND) 2014](https://sketchfab.com/3d-models/mazda-mx-5-nd-2014-a5ae85f3abad4fc9b8cf357972cce503) by Nieve5677, CC BY 4.0.
- `s2000-ap2-2006.glb`: [Honda S2000](https://sketchfab.com/3d-models/honda-s2000-c8f87ba8790d4154929103e4012d1e66) by DRIVER-FIRE, CC BY 4.0.
- `silvia-s15-2000.glb`: [Nissan silvia S15](https://sketchfab.com/3d-models/nissan-silvia-s15-484b546f73774673b78fb6376e4956bf) by Mfdoom, CC BY 4.0. Faces the opposite way to the others (turn 180°).
- `civic-type-r-fk8-2019.glb`: [Honda Civic Type R FK8](https://sketchfab.com/3d-models/honda-civic-type-r-fk8-280996c1edbf4347a7d8b4bb69a0129f) by Nieve5677, CC BY 4.0.
- `wrx-sti-gd-2004.glb`: [Subaru Impreza WRX STi 2004 Custom](https://sketchfab.com/3d-models/subaru-impreza-wrx-sti-2004-custom-08296bc950364621b6174a3078bb19e0) by MAC ULT ARTS, CC BY 4.0.
- `lancer-evo-ix-2006.glb`: [Mitsubishi Lancer Evolution IX](https://sketchfab.com/3d-models/mitsubishi-lancer-evolution-ix-ee88ad9414884bdabaf0658943ac339b) by Benit Kibabu, CC BY 4.0.
- `rx7-fd-1993.glb`: [1999 Mazda RX-7 FD](https://sketchfab.com/3d-models/1999-mazda-rx-7-fd-ff9c8b4fd8124cb1b54211baff7d6444) by Res1n, CC BY 4.0. Faces the opposite way to the others (turn 180°).
- `supra-mk4-1994.glb`: [Toyota Supra MK IV (1994)](https://sketchfab.com/3d-models/toyota-supra-mk-iv-1994-eb9bb1eb41db431cb078088ae1ce45f8) by Martin Trafas, CC BY 4.0.
- `gr-supra-2021.glb`: [Toyota GR Supra](https://sketchfab.com/3d-models/toyota-gr-supra-9231f2d5e71a43dd87603dc0b339d99d) by thelightning, CC BY 4.0.
- `skyline-r34-1999.glb`: [Nissan GTR R34 Skyline \| GT-R Skyline](https://sketchfab.com/3d-models/nissan-gtr-r34-skyline-gt-r-skyline-5eed440cfd094c5a8fdc9929eb43ab02) by Pooya_dh, CC BY 4.0.
- `gtr-r35-2017.glb`: [Nissan GT-R (R35) Facelift](https://sketchfab.com/3d-models/nissan-gt-r-r35-facelift-a90de78e5d0e41c8975b284773254a0e) by Mona x Supercars, CC BY 4.0.
- `mustang-gt-2017.glb`: [2017 Ford Mustang GT](https://sketchfab.com/3d-models/2017-ford-mustang-gt-7dfe5e8c4198432385f596a780c043a3) by IsaacOldton, CC BY 4.0. Faces the opposite way to the others (turn 180°).
- `challenger-srt-2015.glb`: [( FREE ) Dodge Challenger SRT](https://sketchfab.com/3d-models/free-dodge-challenger-srt-38a1fd572beb433fa2d26d8c1070c8fa) by SDC PERFORMANCE™️, CC BY 4.0.
- `m3-e46-2003.glb`: [BMW M3 E46](https://sketchfab.com/3d-models/bmw-m3-e46-f1b00ff37d504629b10031da32bc7497) by MMC Works, CC BY 4.0.
- `corvette-c7-2014.glb`: [Chevrolet Corvette (C7)](https://sketchfab.com/3d-models/chevrolet-corvette-c7-2b509d1bce104224b147c81757f6f43a) by Martin Trafas, CC BY 4.0.
- `porsche-911-gt3-2018.glb`: [Porsche 911 GT3](https://sketchfab.com/3d-models/porsche-911-gt3-78d5c47ab2554c2592b7e499179a0792) by ChevroletSS, CC BY 4.0.

