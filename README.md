# 灰燼聖殿：FatChong 之魂（Ashen Sanctum: Soul of FatChong）

Dark Souls 3-inspired 3D Web Action RPG starring real pet chinchilla **FatChong** wielding the **Ironbound Applewood Greatsword**, built with **Three.js**, **TypeScript**, **Vite**, and **Blender 4.0.2**.

## Phase 1 Vertical Slice Features

- **Custom Blender 3D Models (`public/models/*.glb`)**:
  - `fatchong.glb`: Unclothed real pet chinchilla FatChong modeled from the 6-view reference sheet (charcoal-silver brindle coat, white chest collar & belly, large rounded ears, glossy eyes, whiskers, plush upward-curling tail, two tiny paws gripping the Ironbound Applewood Greatsword).
  - `boss_gundyr.glb`: Towering 4.1m mossy iron stag-antlered **Ash Judge Gundyr** with battle halberd.
  - `hollow_soldier.glb`: Patrolling Withered Hollow Soldiers.
  - `bonfire.glb`: Ashen Dust-Bath Bonfire (carved stone dust basin + coiled sword).
- **Dark Souls 3 Combat Mechanics**:
  - Third-person orbit camera + Lock-On (`Q` / Middle Mouse)
  - 220ms Input Buffering & `45ms` Hitstop + Camera Shake
  - **Dust-Bath Roll (`Space`)** with true i-frames & volcanic bath-ash particles
  - 3-hit Light Combo (`LMB`), High-Stagger Heavy Attack (`RMB`), Ember Groundslam Weapon Art (`V` / `Shift+RMB`), Guard Block (`F`), Golden Timothy Estus Flask (`R`)
  - **2-Phase Boss Fight** with Phase 2 Ember Awakening (`< 55% HP`), ground shockwaves, 360° whirlwind, poise break, and ceremonial banners (`BONFIRE LIT`, `YOU DIED`, `HEIR OF ASH DESTROYED`)
- **Procedural Web Audio Synthesizer**: Ambient wind, sword swings, metallic hits, guard clang, dust-bath roll, estus chime, and cathedral bells.

## Development

```bash
npm install
npm run dev
```

Build production bundle:

```bash
npm run build
```

Rebuild 3D `.glb` assets from Blender Python scripts:

```bash
python assets-src/generate_textures.py
npm run build:assets
```
