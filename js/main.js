import './world-cut.js'; // first: it cuts the city data before anything reads it
import * as THREE from 'three/webgpu';
import { pass, mrt, output, normalView, positionView, metalness, roughness, vec2, vec4, smoothstep } from 'three/tsl';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { createPostProcessing } from './post-processing.js';
import { ClusteredLighting } from 'three/addons/lighting/ClusteredLighting.js';
import { CHAT_MAYOR, getLocationLabel, isTypingInField, ROADS, LANDMARKS, TELEPORT_LOCATIONS, URZAD } from './city-config.js';
import { buildCityGrid } from './city-grid.js';
import { buildCityBlocks } from './buildings.js';
import { buildLandmarks, landmarkBuildingIds } from './landmarks.js';
import { buildStreetDetails } from './street-details.js';
import { createTrafficSystem, createHighwayTraffic } from './traffic.js';
import { createTrams } from './trams.js';
import { buildRoadPaint } from './road-paint.js';
import { ThirdPersonControllerManager } from './controllers.js';
import { TouchControls } from './touch-controls.js';
import { GamepadControls } from './gamepad-controls.js';
import { CameraSystem, CAMERA_PRESETS } from './cameras.js';
import { LightingSystem } from './lighting.js';
import { CityMapSystem } from './city-map.js';
import { setupSceneCulling, updateSceneCulling, setCullScale, NEAR_SHADOW_LAYER } from './scene-culling.js';
import { CityAudioSystem } from './audio-system.js';
import { GEO } from './bielany-geodata.js';
import { loadTerrain, groundY } from './terrain.js';
import { buildForest } from './forest.js';
import { buildWildlife } from './wildlife.js';
import { buildWater } from './water.js';
import { buildBridges } from './bridges.js';
import { MissionEngine, ARRIVE_RADIUS } from './missions.js';
import { createMissionMarker } from './mission-marker.js';
import { findRoute, limitAt } from './gps-route.js';
import { Phone } from './phone.js';
import { ChatClient } from './chat.js';
import { Courier, COMPANY } from './courier.js';
import { Guide } from './guide.js';
import { Taxi, BRAND as TAXI_BRAND } from './taxi.js';
import { createPassenger } from './passenger.js';
import { Medic, DISPATCH, SERVICE as MEDIC_SERVICE } from './medic.js';
import { Dispatch } from './dispatch.js';
import { createAmbulance } from './ambulance.js';
import { Guard, DISPATCH as GUARD_DISPATCH, SERVICE as GUARD_SERVICE, MESSAGES as GUARD_MESSAGES } from './guard.js';
import { createPatrolCar as createGuardCar } from './guard-car.js';
import { Firefighter, DISPATCH as FIRE_DISPATCH, SERVICE as FIRE_SERVICE, NAMES as FIRE_NAMES } from './firefighter.js';
import { createFireEngine, createFireEffects, createFireHud } from './fire-engine.js';
import { Police, DISPATCH as POLICE_DISPATCH, SERVICE as POLICE_SERVICE } from './police.js';
import { createPatrolCar as createPoliceCar } from './patrol-car.js';
import { PhotoMode } from './photo-mode.js';
import { Postcards } from './postcards.js';
import { createFallingLeaves } from './falling-leaves.js';
import { nearestOnStreet } from './gps-route.js';
import { MultiplayerClient, describeStatus } from './multiplayer-net.js';
import { RemotePlayers } from './multiplayer.js';
import { GestureWheel } from './gestures.js';
import { SharedTaxi } from './shared-taxi.js';
import { SharedCalls } from './shared-calls.js';

import { GANG, LOW, SAVER, NIGHT, WORLD, pixelRatio, quality } from './quality.js';
import { watchPicture, rescue, freeCanvases } from './rescue.js';
import { Governor } from './governor.js';
import { chunkStatic, freeze, mergeStatic } from './static-chunks.js';
import { buildDressing } from './gang/dressing.js';
import { buildPlaces } from './gang/places.js';
import { Life } from './gang/life.js';
import { NightLights } from './gang/night.js';
import { Gang } from './gang/index.js';

// js/main.js
// Main entry point for Szczęśliwe Bielany (Warsaw, along the M1 metro line) in Three.js WebGPURenderer & TSL (three.js r187, pinned in index.html)

async function initApp() {
  const container = document.getElementById('canvas-container');
  const loadingOverlay = document.getElementById('loading-overlay');
  const loadingStatus = document.getElementById('loading-status');
  const loadingTrack = loadingOverlay ? loadingOverlay.querySelector('.loader-track') : null;
  const loadingFill = document.getElementById('loading-progress');
  // The loading bar sweeps while the city is being built (the main thread is busy) and fills as the shaders compile
  const setLoadingProgress = (p) => {
    if (!loadingFill) return;
    if (loadingTrack) loadingTrack.classList.remove('is-indeterminate');
    loadingFill.style.transform = `scaleX(${Math.min(1, Math.max(0, p))})`;
  };

  if (loadingStatus) {
    loadingStatus.textContent = `Uruchamianie three.js r${THREE.REVISION}, WebGPU i shaderów TSL...`;
  }

  const freePainted = GANG ? freeCanvases(THREE) : null; // before the first texture is painted
  // 1. Initialize Three.js WebGPURenderer with 32-bit float reversedDepthBuffer
  const renderer = new THREE.WebGPURenderer({
    antialias: true,
    powerPreference: 'high-performance',
    reversedDepthBuffer: true
  });
  renderer.setPixelRatio(pixelRatio(window.innerWidth, window.innerHeight));
  document.body.classList.toggle('gang', GANG);
  // ?film on localhost: the game records a showreel by itself at 1920×1080 (js/film.js)
  const FILM = new URLSearchParams(location.search).has('film') && ['localhost', '127.0.0.1'].includes(location.hostname);
  if (FILM) renderer.setSize(1920, 1080, false);
  else renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.lighting = new ClusteredLighting(256, 32, 28, 48);
  container.appendChild(renderer.domElement);

  // Start-up phase timings (logged once as "[init] ...") to keep load-time regressions traceable
  let initTimings = [];
  let initMark = performance.now();
  const markInit = (label) => {
    const now = performance.now();
    initTimings.push(`${label} ${Math.round(now - initMark)}ms`);
    initMark = now;
  };

  await renderer.init();
  let pictureUp = false; // the loading screen is gone
  if (GANG) watchPicture(renderer, rescue, { ready: () => pictureUp });
  markInit('renderer');

  // 2. Build Scene & Physical Atmospheric Sky / PMREM IBL / 4096x4096 Shadow Lighting
  const scene = new THREE.Scene();
  const lightingSystem = new LightingSystem(scene, renderer);
  markInit('lighting');

  if (loadingStatus) {
    loadingStatus.textContent = NIGHT ? 'Gasimy światła na klatkach...' : GANG ? 'Zdejmujemy tablice...' : 'Budowanie ulic Bielan...';
  }

  // 3. Build the ground & streets of Bielany, the LoD1 buildings, street details & traffic. First the terrain (the
  // escarpment and the Vistula valley below the plateau): everything below stands on it
  // (?plaski: the flat world of Faza 2, to compare)
  if (!new URLSearchParams(location.search).has('plaski')) await loadTerrain(new URL('./bielany-terrain.bin', import.meta.url));
  markInit('terrain');
  const cityGrid = buildCityGrid(scene);
  buildWater(scene); // the Vistula, the ponds, the beaches
  const bridges = buildBridges(scene); // the Skłodowska-Curie bridge and the viaducts
  markInit('cityGrid');
  const cityBlocks = buildCityBlocks(scene, { skip: landmarkBuildingIds() });
  markInit('buildings');
  const landmarks = buildLandmarks(scene);
  markInit('landmarks');
  const allColliders = [...cityBlocks.colliders, ...landmarks.colliders, ...(cityGrid.colliders || []), ...bridges.colliders];

  const streetDetails = buildStreetDetails(scene);
  const forest = buildForest(scene); // the undergrowth of the woods
  const wildlife = buildWildlife(scene); // boars, roe deer & squirrels in the woods (js/wildlife.js)
  // Mission goal pillar: in the scene (far below the ground) from the start, so the warm-up frame compiles it
  const missionMarker = createMissionMarker(ARRIVE_RADIUS);
  missionMarker.group.position.set(0, -500, 0);
  scene.add(missionMarker.group);
  const fallingLeaves = createFallingLeaves(scene);
  markInit('streetDetails');
  // Oriented colliders (buildings along the streets) reach past their footprints with their world bounds: they stay
  // inside the property line anyway, so the road network (lanes & sidewalks) doesn't need them.
  // Elevated sections that clear even a bus don't obstruct ground traffic.
  const trafficSystem = createTrafficSystem(scene, cityGrid.sidewalks, [
    ...cityGrid.footprints,
    ...streetDetails.footprints,
    ...allColliders.filter((c) => !c.obb && (c.minY ?? 0) - (c.base ?? 0) < 3.5)
  ]);
  markInit('traffic');
  const trams = createTrams(scene, { blockers: trafficSystem.blockers });
  markInit('trams');
  streetDetails.addSignals(trafficSystem.network); // the signal heads stand at the junctions the network signals
  let places = null, dressing = null; // what stands in the open: entrances, shops, kiosks, yards (js/gang/places.js)
  if (GANG) {
    dressing = buildDressing(scene, { network: trafficSystem.network, colliders: allColliders, low: LOW });
    places = buildPlaces(scene, { network: trafficSystem.network, colliders: allColliders, parked: dressing.parked, low: LOW });
  }
  const highwayTraffic = createHighwayTraffic(scene, cityGrid.highwayLanes);
  buildRoadPaint(scene, trafficSystem.network);
  markInit('roadPaint');

  // 4. Initialize Third-Person Controllers (Person, Car, Cyclist, Helicopter) & Multi-Camera System
  // Saved players (Bielany frame; the New York saves under 'nyc-player-state' are left alone)
  const PLAYER_STATE_KEY = 'bielany-player-state';
  const controllerManager = new ThirdPersonControllerManager(scene, allColliders);
  // Playing with others (Faza 5): the other players, drawn from the traffic's models; connects after the first frame
  const multiplayer = new MultiplayerClient({ urzad: URZAD });
  const beforeRemote = new Set(scene.children);
  const remotePlayers = new RemotePlayers(scene, { overlay: document.getElementById('player-names') });
  const remoteMeshes = GANG ? scene.children.filter((o) => !beforeRemote.has(o)) : []; // 2.0 plays alone: see the warm-up frame
  // "Nawiguj" to a player (the phone's Gracze app): the waypoint follows them while they move
  const followWaypoint = { x: 0, z: 0, name: '' };
  let followPlayer = null;
  let life = null; // the people and animals of the open ground (js/gang/life.js)
  let gang = null; // Szczęśliwe Bielany 2.0 (js/gang/), made after the first frame's compile
  let sharedTaxi = null; // made with the phone (it needs the missions), see below
  let sharedCalls = null; // shared fire-service calls (step 5.6), made with the firefighter, see below
  // Reuse teleport placement so saved players return at rest, close to their last positions.
  try {
    const saved = GANG ? null : JSON.parse(localStorage.getItem(PLAYER_STATE_KEY)); // 2.0 starts where the job starts
    if (saved?.version === 1) {
      for (const mode of Object.keys(controllerManager.entities)) {
        const p = saved.entities?.[mode];
        if (!p || ![p.x, p.y, p.z, p.heading].every(Number.isFinite)) continue;
        controllerManager.setMode(mode);
        controllerManager.teleportActiveTo(p.x, p.z, p.heading, p.y);
      }
      controllerManager.setMode(Object.hasOwn(controllerManager.entities, saved.activeMode) ? saved.activeMode : 'car');
    }
  } catch { /* Missing or unavailable storage does not prevent playing. */ }

  function savePlayerState() {
    if (FILM || GANG) return; // the showreel & 2.0 leave the saved player alone
    try {
      const entities = Object.fromEntries(Object.entries(controllerManager.entities).map(([mode, entity]) => [mode, {
        x: entity.position.x, y: entity.position.y, z: entity.position.z, heading: entity.heading
      }]));
      localStorage.setItem(PLAYER_STATE_KEY, JSON.stringify({ version: 1, activeMode: controllerManager.activeMode, entities }));
    } catch { /* Storage may be disabled or full. */ }
  }

  const cameraSystem = new CameraSystem(renderer.domElement, controllerManager);
  if (GANG) cameraSystem.camera.layers.enable(NEAR_SHADOW_LAYER); // small casters: view & near cascade only (scene-culling.js)
  if (FILM) cameraSystem.onResize(1920, 1080);
  const touchControls = new TouchControls(controllerManager);
  const soundButton = document.getElementById('btn-sound');
  const audioSystem = new CityAudioSystem({ controllerManager, trafficSystem, highwayTraffic, streetDetails }, {
    onStateChange: updateSoundButton
  });
  function updateSoundButton() {
    if (!soundButton) return;
    soundButton.disabled = !audioSystem.supported;
    soundButton.setAttribute('aria-pressed', String(audioSystem.enabled));
    soundButton.setAttribute('aria-label', audioSystem.enabled ? 'Mute sound' : 'Enable sound');
    soundButton.title = audioSystem.supported ? `${audioSystem.enabled ? 'Wycisz' : 'Włącz'} dźwięk [N]` : 'Dźwięk niedostępny w tej przeglądarce';
    soundButton.querySelector('use').setAttribute('href', audioSystem.enabled ? '#i-sound' : '#i-sound-off');
  }
  soundButton?.addEventListener('click', () => audioSystem.setEnabled(!audioSystem.enabled));
  updateSoundButton();
  // pagehide also covers navigation away on mobile; preserve the context across back-forward cache restores.
  window.addEventListener('pagehide', (event) => {
    savePlayerState();
    if (!event.persisted) audioSystem.dispose();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) savePlayerState(); });
  markInit('controllers');

  // Area-wide static geometry: chunk & distance-cull the small props, shadow stand-ins for the big casters
  // (scene-culling.js)
  const cullingRoots = ['BielanyCityGrid', 'BielanyBuildings', 'BielanyLandmarks', 'BielanyStreetDetails', 'BielanyDressing', 'BielanyPlaces']
    .map((name) => scene.getObjectByName(name))
    .filter(Boolean);
  const groundRoots = GANG ? [...cullingRoots, ...scene.children.filter((o) => o.isMesh || /Paint|Tram|Bridge|Forest/i.test(o.name))] : [];
  // 2.0: fewer, larger pieces (the processor pays per draw call, see static-chunks.js); phones get smaller ones
  if (GANG) mergeStatic(['BielanyBuildings', 'BielanyBridges'].map((n) => scene.getObjectByName(n)).filter(Boolean), LOW ? 640 : 1000);
  setupSceneCulling(scene, cullingRoots, lightingSystem.sunLight.shadow, [...chunkStatic([...new Set(groundRoots)], LOW ? 400 : GANG ? 640 : 320), ...(places?.chunks || [])]);
  if (GANG) scene.children.filter((o) => /^People(Near|Far)$/.test(o.name)).forEach((o) => o.layers.set(NEAR_SHADOW_LAYER)); // their shadows beyond 60 m are a few texels
  const still = new Set([...groundRoots.map((o) => o.name), 'ShadowProxies']);
  if (GANG) freeze(scene.children.filter((o) => o.isGroup && still.has(o.name)));
  markInit('culling');

  // On WebGPU, small InstancedMeshes (<= 1000 instances) keep their matrices in uniform buffers that three.js
  // re-uploads on every draw of every pass (~2.5 MB/frame with the shadow cascades, stalling the GPU queue).
  // Storage attributes only upload when needed; WebGL2 needs ordinary instanced attributes for correct transforms.
  if (renderer.backend.isWebGPUBackend) {
    scene.traverse((object) => {
      if (object.isInstancedMesh) {
        object.instanceMatrix = new THREE.StorageInstancedBufferAttribute(object.instanceMatrix.array, 16);
      }
    });
  }

  // 5. TSL RenderPipeline with Half-Res Screen Space Reflections (SSRNode), Bloom & Filmic Toning
  //    Fade out distant and matte surfaces so SSR spends its rays on visible glossy reflections.
  const scenePass = pass(scene, cameraSystem.camera);
  // The multisampled colour attachments (output, normal, metalRough) only need resolving, never storing: discarding
  // them spares the GPU writing 3 x 4 samples per pixel to memory every frame (transient, memoryless attachments where
  // the browser supports them). The multisampled depth stays stored: SSR reads it.
  // Not in Safari (every browser of an iPhone): there the first change of the picture's size after it (a turned phone, the
  // address bar sliding away, js/governor.js) ends in a GPU error, for which WebKit kills the process that draws: a black
  // screen under a game that runs on (27.2, 2026-12-22).
  const WEBKIT = /AppleWebKit/.test(navigator.userAgent) && !/Chrom(e|ium)\//.test(navigator.userAgent);
  if (!WEBKIT) scenePass.renderTarget.storeMultisampledColorBuffer = false;
  const ssrFade = smoothstep(360.0, 180.0, positionView.z.negate());
  const maxSSRRoughness = 0.75;
  const sceneMRT = mrt({
    output: output,
    normal: normalView,
    metalRough: vec2(roughness.lessThan(maxSSRRoughness).select(metalness.mul(ssrFade), 0), roughness)
  });
  sceneMRT.setBlendMode('normal', new THREE.BlendMode(THREE.MaterialBlending));
  sceneMRT.setBlendMode('metalRough', new THREE.BlendMode(THREE.MaterialBlending));
  if (!LOW) scenePass.setMRT(sceneMRT); // phones have no mirrors: one picture, not three

  const scenePassColor = scenePass.getTextureNode('output');
  const scenePassDepth = scenePass.getTextureNode('depth');
  const scenePassNormal = LOW ? null : scenePass.getTextureNode('normal');
  const scenePassMetalRough = LOW ? null : scenePass.getTextureNode('metalRough');

  let reflections = vec4(0);
  if (!LOW) {
    const ssrPass = ssr(scenePassColor, scenePassDepth, scenePassNormal, {
      metalnessNode: scenePassMetalRough.r,
      roughnessNode: scenePassMetalRough.g,
      camera: cameraSystem.camera
    });
    ssrPass.resolutionScale = 0.5;
    ssrPass.blurQuality = 1;
    ssrPass.maxDistance.value = 42;
    ssrPass.thickness.value = 0.85;
    // Fewer coarse steps, then refine detected hits to keep reflection edges precise.
    ssrPass.quality.value = 0.25;
    ssrPass.binaryRefine = true;
    ssrPass.intensity.value = 0.50;
    ssrPass.screenEdgeFadeBlack = true;

    // Roughness mip blur must not spread reflections back onto matte or nonreflective surfaces.
    const reflectionMask = scenePassMetalRough.r.greaterThan(0).select(smoothstep(maxSSRRoughness, 0.55, scenePassMetalRough.g), 0);
    reflections = ssrPass.mul(reflectionMask);
  }
  const colorGrade = createPostProcessing(renderer, scenePassColor, reflections);
  const renderPipeline = new THREE.RenderPipeline(renderer, colorGrade.outputNode);
  if (GANG) renderPipeline.outputColorTransform = false; // done inside its own output (post-processing.js)

  // 6. Wire UI Controls (Strictly using safe DOM APIs: textContent, classList, addEventListener)
  const modeButtons = document.querySelectorAll('[data-mode]');
  const cameraButtons = document.querySelectorAll('[data-camera]');
  const timeButtons = document.querySelectorAll('[data-time]');
  const teleportButtons = document.querySelectorAll('[data-teleport]');
  const hudToggleBtn = document.getElementById('btn-toggle-hud');
  const modeSwitch = document.getElementById('mode-switch');
  touchControls.onAvailabilityChange = placeModeIndicator;

  const elFps = document.getElementById('hud-fps');
  const elMode = document.getElementById('hud-active-mode');
  const elCamera = document.getElementById('hud-active-camera');
  const elSpeed = document.getElementById('hud-speed');
  const elSpeedMeter = document.getElementById('hud-speed-meter');
  const elAltitude = document.getElementById('hud-altitude');
  const elLocation = document.getElementById('hud-location');
  const elControlsHint = document.getElementById('hud-controls-hint');
  const gamepadControls = new GamepadControls(controllerManager, cameraSystem, {
    onCycleMode: (step) => {
      const modes = ['person', 'car', 'cyclist', 'helicopter'];
      selectMode(modes[(modes.indexOf(controllerManager.activeMode) + step + modes.length) % modes.length]);
    },
    onCycleCamera: cycleCamera,
    onToggleMap: () => mapSystem.toggleFullMap(!mapSystem.isFullMapOpen),
    onCloseMap: () => mapSystem.toggleFullMap(false)
  });

  // Keyboard guide for each mode: [keys, action]
  const controlHints = {
    person: [[['W', 'S'], 'Idź'], [['A', 'D'], 'Skręt'], [['Shift'], 'Bieg'], [['Space'], 'Skok'], [['T'], 'Gesty'], [['Drag'], 'Obrót kamery']],
    car: [[['W', 'S'], 'Jazda / wstecz'], [['A', 'D'], 'Skręt'], [['Shift'], 'Szybciej'], [['B'], 'Klakson'], [['T'], 'Gesty'], [['Drag'], 'Obrót kamery']],
    cyclist: [[['W', 'S'], 'Pedałuj / hamuj'], [['A', 'D'], 'Przechył i skręt'], [['Shift'], 'Sprint'], [['Drag'], 'Obrót kamery']],
    helicopter: [[['W', 'S'], 'Pochylenie'], [['A', 'D'], 'Obrót'], [['Space', 'E'], 'W górę'], [['Q', 'C'], 'W dół'], [['Shift'], 'Szybciej']]
  };
  // Boosted top speeds in km/h (controllers.js caps them at 8.2, 36, 19 & 52 m/s): full scale of the speed meter
  const topSpeedKmh = { person: 30, car: 130, cyclist: 68, helicopter: 187 };

  function renderControlHints(mode) {
    if (!elControlsHint) return;
    const items = (controlHints[mode] || []).map(([keys, action]) => {
      const item = document.createElement('span');
      item.className = 'hint';
      for (const key of keys) {
        const kbd = document.createElement('kbd');
        kbd.textContent = key;
        item.appendChild(kbd);
      }
      const label = document.createElement('span');
      label.className = 'hint-label';
      label.textContent = action;
      item.appendChild(label);
      return item;
    });
    elControlsHint.replaceChildren(...items);
  }

  // The taxi-yellow pill under the selected mode glides from button to button
  function placeModeIndicator() {
    const active = modeSwitch ? modeSwitch.querySelector('.mode-btn.active') : null;
    if (!active) return;
    modeSwitch.style.setProperty('--ind-x', `${active.offsetLeft}px`);
    modeSwitch.style.setProperty('--ind-w', `${active.offsetWidth}px`);
  }

  function selectMode(mode) {
    if (sharedTaxi?.riding) return; // in another player's cab: no getting out by switching modes (Wysiądź in the phone)
    // the new character or vehicle comes to where the player is (out of the cab onto the street, the cab to the
    // walker), at a safe spot nearby (never inside a building)
    const prevMode = controllerManager.activeMode;
    const prev = controllerManager.getActiveEntity();
    const from = prev ? { x: prev.position.x, z: prev.position.z, heading: prev.heading } : null;
    controllerManager.setMode(mode);
    if (from && prevMode !== controllerManager.activeMode) {
      controllerManager.teleportActiveTo(from.x, from.z, from.heading);
      cameraSystem.resetForTeleport();
    }
    touchControls.setMode(controllerManager.activeMode);
    gamepadControls.reset();
    modeButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-mode') === mode);
    });
    document.body.dataset.mode = mode;
    placeModeIndicator();
    const ent = controllerManager.getActiveEntity();
    if (elMode) elMode.textContent = ent.label;
    renderControlHints(mode);

    // If currently on a static scenic camera, switch to 3rd-Person Chase so user sees their selected character/vehicle
    const currentCam = cameraSystem.getActivePreset();
    if (currentCam.category !== 'follow') {
      selectCamera('chase', false);
    }
  }

  function selectCamera(camId, snap = false) {
    cameraSystem.setCameraPreset(camId, snap);
    cameraButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-camera') === camId);
    });
    const preset = cameraSystem.getActivePreset();
    if (elCamera) elCamera.textContent = preset.name;
  }

  // Steps through CAMERA_PRESETS (V / Shift+V, and the arrows either side of the camera name)
  function cycleCamera(step) {
    const n = CAMERA_PRESETS.length;
    const idx = CAMERA_PRESETS.findIndex((p) => p.id === cameraSystem.activePresetId);
    selectCamera(CAMERA_PRESETS[(idx + step + n) % n].id, true);
  }

  function selectTime(timeId) {
    lightingSystem.applyPreset(timeId);
    colorGrade.applyPreset(lightingSystem.activePresetId);
    timeButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-time') === timeId);
    });
  }

  // Popovers (native [popover]: light dismiss & Esc for free) open against the control that toggles them: data-anchor
  // names the element they sit above / below, data-align the one whose right edge they line up with
  const popovers = document.querySelectorAll('.popover[popover]');
  const supportsPopover = typeof HTMLElement.prototype.togglePopover === 'function';
  function closePopovers() {
    if (!supportsPopover) return;
    popovers.forEach((pop) => {
      if (pop.matches(':popover-open')) pop.hidePopover();
    });
  }
  popovers.forEach((pop) => {
    const invoker = document.querySelector(`[popovertarget="${pop.id}"]`);
    pop.addEventListener('beforetoggle', (e) => {
      const open = e.newState === 'open';
      if (invoker) invoker.classList.toggle('is-open', open);
      if (!open) return;
      const anchor = document.getElementById(pop.dataset.anchor) || invoker;
      const align = document.getElementById(pop.dataset.align) || invoker;
      if (!anchor || !align) return;
      const r = anchor.getBoundingClientRect();
      const spaceAbove = Math.max(0, r.top - 20);
      const spaceBelow = Math.max(0, window.innerHeight - r.bottom - 20);
      let above = pop.dataset.side === 'above';
      // The camera control moves to the top on touch screens; open toward the available space.
      if ((above ? spaceAbove : spaceBelow) < 160) above = spaceAbove > spaceBelow;
      pop.style.right = `${Math.max(8, window.innerWidth - align.getBoundingClientRect().right)}px`;
      if (above) {
        pop.style.top = 'auto';
        pop.style.bottom = `${window.innerHeight - r.top + 8}px`;
        pop.style.maxHeight = `${spaceAbove}px`;
      } else {
        pop.style.bottom = 'auto';
        pop.style.top = `${r.bottom + 8}px`;
        pop.style.maxHeight = `${spaceBelow}px`;
      }
    });
  });

  modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      selectMode(btn.getAttribute('data-mode'));
    });
  });

  cameraButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      selectCamera(btn.getAttribute('data-camera'), true);
      closePopovers();
    });
  });

  const camPrevBtn = document.getElementById('cam-prev');
  const camNextBtn = document.getElementById('cam-next');
  if (camPrevBtn) camPrevBtn.addEventListener('click', () => cycleCamera(-1));
  if (camNextBtn) camNextBtn.addEventListener('click', () => cycleCamera(1));

  timeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      selectTime(btn.getAttribute('data-time'));
    });
  });

  // A mouse click mustn't leave the focus on a HUD button, or Space (jump / ascend) and Enter would press it again
  document.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('button') : null;
    if (btn && e.detail > 0) btn.blur();
  });

  // Where you are: the place's name over its street corner, drawn as a pair of Warsaw (Miejski System Informacji) street-name plates
  const roadNames = new Set(ROADS.map((r) => r.name));
  const placeNames = new Set(LANDMARKS.map((l) => l.name));
  let locationText = '';
  // Warsaw plate: blue field, white lettering, type word (ulica, aleja...) small top-left, given names small above the
  // surname, red strip with the district underneath
  const SIGN_TYPES = { Aleja: 'aleja', Plac: 'plac', Rondo: 'rondo', Most: 'most', Pętla: 'pętla' };
  const SIGN_NOT_GIVEN = new Set(['Przy', 'Ku', 'Starej', 'Kalinowej', 'Zgrupowania', 'Bitwy', 'Obrońców', 'Żołnierzy', 'Piastów', 'Powstańców', 'Braci', 'Książąt', 'Rodziny', 'Księgarzy', 'Sady']);
  function makeStreetSign(name) {
    const words = name.split(' ');
    let type = 'ulica';
    if (SIGN_TYPES[words[0]] && words.length > 1) type = SIGN_TYPES[words.shift()];
    let given = '';
    if (words.length >= 2 && words.length <= 4 && !SIGN_NOT_GIVEN.has(words[0])) given = words.slice(0, -1).join(' ');
    const main = given ? words[words.length - 1] : words.join(' ');
    const sign = document.createElement('span');
    sign.className = 'street-sign';
    const add = (cls, text) => {
      const el = document.createElement('span');
      el.className = cls;
      el.textContent = text;
      sign.appendChild(el);
      return el;
    };
    add('street-sign-type', type);
    if (given) add('street-sign-given', given);
    const mainEl = add('street-sign-name', main);
    if (main.length > 12) mainEl.style.fontSize = `${Math.max(11, Math.round(19 * 12 / main.length))}px`;
    add('street-sign-district', 'Bielany');
    return sign;
  }

  function renderLocation(label) {
    if (!elLocation || label === locationText) return;
    locationText = label;
    let place = '';
    let streets = label;
    const split = label.indexOf(' · ');
    if (split >= 0) {
      place = label.slice(0, split);
      streets = label.slice(split + 3);
    } else if (placeNames.has(label) || (!label.includes(' & ') && !roadNames.has(label))) {
      place = label;
      streets = '';
    }
    const nodes = [];
    if (place) {
      const el = document.createElement('div');
      el.className = 'location-place';
      el.textContent = place;
      nodes.push(el);
    }
    if (streets) {
      const row = document.createElement('div');
      row.className = 'location-signs';
      if (streets.startsWith('near ')) {
        streets = streets.slice(5);
        const near = document.createElement('span');
        near.className = 'location-near';
        near.textContent = 'w pobliżu';
        row.appendChild(near);
      }
      for (const name of streets.split(' & ')) {
        row.appendChild(makeStreetSign(name));
      }
      nodes.push(row);
    }
    elLocation.replaceChildren(...nodes);
  }

  function teleportTo(x, z, heading = Math.PI) {
    const destination = controllerManager.teleportActiveTo(x, z, heading);
    touchControls.reset();
    gamepadControls.reset();
    cameraSystem.resetForTeleport();
    selectCamera('chase', true);
    // an active mission keeps its goal as the waypoint
    const goal = missions.goal();
    mapSystem.waypoint = goal ? { x: goal.x, z: goal.z, name: goal.name } : {
      x: destination.x,
      z: destination.z,
      name: getLocationLabel(destination.x, destination.z)
    };
    return destination;
  }

  const mapSystem = new CityMapSystem({
    controllerManager,
    cameraSystem,
    trafficSystem,
    allBlocks: cityBlocks.allBlocks,
    onToggle: (open) => {
      controllerManager.resetInput();
      touchControls.setEnabled(!open);
      gamepadControls.setEnabled(!open);
      const mapHint = document.getElementById('fullmap-hover-info');
      if (open && touchControls.available && mapHint) {
        mapHint.textContent = 'Stuknij, by się teleportować · przeciągnij, by przesunąć · + / − przybliża';
      }
    },
    onTeleport: teleportTo,
    getOthers: () => (gang ? gang.dots() : remotePlayers.dots(multiplayer, performance.now()))
  });

  teleportButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-teleport');
      const loc = TELEPORT_LOCATIONS[key];
      if (loc) {
        teleportTo(loc.x, loc.z, loc.heading);
      }
      closePopovers();
    });
  });

  const openMapBtn = document.getElementById('btn-open-map');
  if (openMapBtn) openMapBtn.addEventListener('click', () => mapSystem.toggleFullMap(true));

  if (hudToggleBtn) {
    hudToggleBtn.addEventListener('click', () => {
      document.body.classList.toggle('hud-minimized');
      const isMin = document.body.classList.contains('hud-minimized');
      hudToggleBtn.setAttribute('aria-pressed', String(isMin));
      hudToggleBtn.setAttribute('aria-label', isMin ? 'Show HUD' : 'Hide HUD');
      hudToggleBtn.title = isMin ? 'Pokaż interfejs [H]' : 'Czysty widok: ukryj interfejs [H]';
      if (isMin) closePopovers();
    });
  }

  // Global keyboard shortcuts for modes (1-4), cameras (V / 5-0), and HUD (H)
  window.addEventListener('keydown', (e) => {
    if (isTypingInField(e)) return;
    if (GANG && !['KeyN', 'KeyM', 'KeyB', 'Escape'].includes(e.code)) return; // 2.0 has keys of its own
    switch (e.code) {
      case 'Digit1':
        selectMode('person');
        break;
      case 'Digit2':
        selectMode('car');
        break;
      case 'Digit3':
        selectMode('cyclist');
        break;
      case 'Digit4':
        selectMode('helicopter');
        break;
      case 'Digit5':
        selectCamera('chase', true);
        break;
      case 'Digit6':
        selectCamera('action', true);
        break;
      case 'Digit7':
        selectCamera('pov', true);
        break;
      case 'Digit8':
        selectCamera('fifthAve', true);
        break;
      case 'Digit9':
        selectCamera('timesSquare', true);
        break;
      case 'Digit0':
        selectCamera('chryslerGCT', true);
        break;
      case 'KeyV':
        cycleCamera(e.shiftKey ? -1 : 1);
        break;
      case 'KeyH':
        if (hudToggleBtn) hudToggleBtn.click();
        break;
      case 'KeyF': { // the camera app (photo mode handles F itself while it is on)
        const ph = globalThis.bielany?.photo;
        if (!e.repeat && ph && !ph.active && !mapSystem.isFullMapOpen) ph.enter();
        break;
      }
      case 'KeyK': // the service vehicle's siren (js/dispatch.js, set up further down, after the missions)
        if (!e.repeat) globalThis.bielany?.dispatch?.toggleSiren();
        break;
      case 'KeyN':
        if (!e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) audioSystem.setEnabled(!audioSystem.enabled);
        break;
      case 'KeyB':
        if (!e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && !mapSystem.isFullMapOpen) {
          audioSystem.honk(controllerManager.getActiveEntity());
          if (controllerManager.activeMode === 'car') multiplayer.honk(); // the players nearby hear it too
        }
        break;
    }
  });

  window.addEventListener('resize', () => {
    if (FILM) return; // the recording keeps its 1920×1080
    cameraSystem.onResize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(pixelRatio(window.innerWidth, window.innerHeight));
    renderer.setSize(window.innerWidth, window.innerHeight);
    placeModeIndicator();
    if (mapSystem.isFullMapOpen) {
      mapSystem.resizeFullCanvas();
      mapSystem.renderFullMap();
    }
  });

  // 5c. Missions (js/missions.js): the goal as the GPS waypoint and the pillar of light, a panel with the clock, a card
  //     with the stars at the end. bielany.testDelivery() in the console offers & accepts a delivery near the player.
  const missions = new MissionEngine();
  const elMission = document.getElementById('mission-hud');
  const elMissionTitle = document.getElementById('mission-title');
  const elMissionClock = document.getElementById('mission-clock');
  const elMissionGoal = document.getElementById('mission-goal');
  const elMissionNote = document.getElementById('mission-note');
  const elMissionResult = document.getElementById('mission-result');
  const MODE_NAMES = { person: 'pieszo', cyclist: 'rowerem', car: 'autem', helicopter: 'helikopterem' };
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  let missionNote = null;
  let resultTimer = 0;
  missions.on('state', (m) => {
    const goal = missions.goal();
    if (goal) {
      missionMarker.show(goal.x, goal.z);
      mapSystem.waypoint = { x: goal.x, z: goal.z, name: goal.name };
    } else {
      missionMarker.hide();
    }
    if (elMission) elMission.classList.toggle('hidden', !missions.active);
    if (['delivered', 'late', 'abandoned'].includes(m.state) && elMissionResult) {
      const stars = '★'.repeat(m.stars) + '☆'.repeat(3 - m.stars);
      elMissionResult.innerHTML = m.state === 'abandoned'
        ? `Zlecenie przerwane: ${m.title}`
        : `${m.state === 'late' ? 'Spóźnione' : 'Dostarczone'} w ${clock(m.time)} · <span class="stars">${stars}</span> · ${m.paid} zł${m.shortcut ? ` · skrót +${m.shortcut} zł` : ''}${m.role === 'taxi' ? ` · komfort ${m.comfort}/100 · napiwek ${m.tip} zł` : ''}`;
      elMissionResult.classList.remove('hidden');
      clearTimeout(resultTimer);
      resultTimer = setTimeout(() => elMissionResult.classList.add('hidden'), 6000);
    }
  });
  function renderMission() {
    const m = missions.active;
    if (!m || !elMission) return;
    const goal = missions.goal();
    const route = mapSystem.route;
    const dist = route ? route.length : Math.hypot(goal.x - controllerManager.getActiveEntity().position.x, goal.z - controllerManager.getActiveEntity().position.z);
    elMissionTitle.textContent = m.title;
    elMissionClock.textContent = m.state === 'enRoute' ? `${clock(m.time)} / ${clock(m.par)}`
      : m.role === 'medic' ? `dojazd ${clock(medic.response)} / ${clock(m.responsePar || 0)}` : 'odbiór';
    elMissionClock.classList.toggle('is-late', m.time > m.limit);
    elMissionGoal.textContent = `${m.state === 'accepted' ? 'Odbierz' : 'Dostarcz'}: ${goal.name} · ${dist < 1000 ? `${Math.round(dist / 10) * 10} m` : `${(dist / 1000).toFixed(1)} km`}`;
    const comfort = m.role === 'taxi' && m.state === 'enRoute' && taxi.ride ? ` · komfort ${Math.max(0, Math.round(taxi.ride.comfort))}/100` : '';
    elMissionGoal.textContent += comfort;
    elMissionNote.textContent = taxiNote && performance.now() < taxiNoteUntil
      ? `Pasażer: ${COMFORT_NOTES[taxiNote]}!`
      : missionNote === 'wrong-vehicle'
      ? `Tu się nie da ${MODE_NAMES[controllerManager.activeMode]}: ${m.vehicles.map((v) => MODE_NAMES[v]).join(' lub ')}`
      : m.state === 'enRoute' || m.state === 'accepted' ? 'Zatrzymaj się w żółtym kręgu' : '';
  }
  // A delivery to a random address minDist-maxDist m (along the streets) from the player, picked up where it stands;
  // par time from the route at a steady pace of the current mode
  const PACE = { person: 1.6, cyclist: 5.5, car: 8, helicopter: 8 }; // m/s, junctions and lights included
  let deliveryCount = 0;
  function testDelivery(minDist = 300, maxDist = 900) {
    const p = controllerManager.getActiveEntity().position;
    const { streets, list } = GEO.addresses;
    const near = list.filter((a) => {
      const d = Math.hypot(a[4] - p.x, a[5] - p.z);
      return d >= minDist * 0.7 && d <= maxDist;
    });
    for (let tries = 0; tries < 20 && near.length; tries++) {
      const a = near[Math.floor(Math.random() * near.length)];
      const r = findRoute(p.x, p.z, a[4], a[5], { oneWay: controllerManager.activeMode === 'car' });
      if (!r || r.length < minDist || r.length > maxDist * 1.4) continue;
      const pace = PACE[controllerManager.activeMode] || PACE.cyclist;
      const id = `test-${++deliveryCount}`;
      missions.offer({
        id, role: 'courier', title: 'Paczka (test)', start: null,
        target: { x: a[4], z: a[5], name: `${streets[a[0]]} ${a[1]}` },
        vehicles: ['person', 'cyclist', 'car'], par: Math.round(r.length / pace + 15), reward: 30,
      });
      missions.accept(id);
      return missions.missions.get(id);
    }
    return null;
  }
  // 5d. The courier (js/courier.js) and the phone (js/phone.js): errands, the map, text messages
  const courier = new Courier(missions);
  courier.near = () => controllerManager.getActiveEntity().position;
  // 5d'. The taxi driver (js/taxi.js): fares from passengers waving nearby, rated for time and comfort
  const taxi = new Taxi(missions, trafficSystem.network);
  taxi.near = () => controllerManager.getActiveEntity().position;
  const passenger = createPassenger();
  scene.add(passenger.group);
  let taxiNote = null, taxiNoteUntil = 0;
  // 5d''. The paramedic (js/medic.js): calls from the dispatcher, the ambulance (js/ambulance.js) on the player's car
  const medic = new Medic(missions);
  medic.near = () => controllerManager.getActiveEntity().position;
  const ambulance = createAmbulance();
  // 5f. The camera app (js/photo-mode.js) and the postcards album (js/postcards.js)
  const postcards = new Postcards();
  const photo = new PhotoMode({
    canvas: renderer.domElement,
    camera: cameraSystem.camera,
    place: () => getLocationLabel(cameraSystem.camera.position.x, cameraSystem.camera.position.z),
    onShot: (blob, meta) => postcards.add(blob, meta).then((p) => phone.addSms({ id: `photo-${p.id}`, from: 'Aparat', text: `Zapisano pocztówkę: ${p.place} (${p.filter}). Zobacz w Pocztówkach.` })),
  });
  let dispatch = null; // the emergency services' dispatch (js/dispatch.js), right after the phone
  // Taxi rides between players (Faza 5, step 5.5): calls in the phone's Gracze app, rides in Zlecenia
  sharedTaxi = new SharedTaxi({
    client: multiplayer, missions, findRoute,
    sms: (m) => phone.addSms(m),
    player: () => ({ entity: controllerManager.getActiveEntity(), mode: controllerManager.activeMode, person: controllerManager.entities.person }),
    waypoint: (x, z, name) => { mapSystem.waypoint = { x, z, name }; missionMarker.show(x, z); },
    teleport: (x, z, heading) => teleportTo(x, z, heading),
  });
  const phone = new Phone({
    onCamera: () => photo.enter(),
    chat: { przewodnik: new ChatClient({ chat: 'przewodnik' }), burmistrz: new ChatClient({ chat: 'burmistrz' }) },
    chats: [{ id: 'przewodnik', name: 'Przewodnik' }, ...(CHAT_MAYOR ? [{ id: 'burmistrz', name: 'Burmistrz Bielan' }] : [])],
    postcards,
    root: document.getElementById('phone'),
    button: document.getElementById('btn-phone'),
    missions,
    jobs: () => [...sharedTaxi.jobs(), ...taxi.jobs(), ...courier.jobs()],
    services: () => (dispatch ? dispatch.services() : []),
    onOpenMap: () => mapSystem.toggleFullMap(true),
    landmarks: () => guide.landmarks(),
    onNavigate: (l) => { mapSystem.waypoint = { x: l.x, z: l.z, name: l.name }; },
    players: {
      status: () => describeStatus(multiplayer),
      available: () => !multiplayer.solo,
      enabled: () => multiplayer.enabled,
      setEnabled: (on) => multiplayer.setEnabled(on),
      me: () => (multiplayer.status === 'online' && multiplayer.me ? { name: multiplayer.me.name, color: multiplayer.colorOf(multiplayer.me) } : null),
      rename: () => multiplayer.rename(),
      list: () => {
        const me = controllerManager.getActiveEntity().position;
        const now = performance.now();
        return [...multiplayer.players.values()].map((p) => {
          const at = p.track.sample(now);
          return { id: p.id, name: p.name, color: multiplayer.colorOf(p), mode: at?.m, distance: at ? Math.hypot(at.x - me.x, at.z - me.z) : null };
        }).sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity));
      },
      navigate: (id) => {
        const at = multiplayer.players.get(id)?.track.sample(performance.now());
        if (!at) return;
        followPlayer = id;
        Object.assign(followWaypoint, { x: at.x, z: at.z, name: multiplayer.players.get(id).name });
        mapSystem.waypoint = followWaypoint;
      },
      navigating: () => (mapSystem.waypoint === followWaypoint ? followPlayer : null),
      gesture: (id) => multiplayer.gesture(id),
      gestureReady: () => multiplayer.gestureReady(),
      taxi: () => sharedTaxi.view(),
      destinations: () => guide.landmarks().map((l) => ({ id: l.id, name: l.name })),
      taxiCall: (id) => { const l = guide.landmarks().find((x) => x.id === id); if (l) sharedTaxi.request({ x: l.x, z: l.z, name: l.name }); },
      taxiCancel: () => sharedTaxi.cancel(),
      taxiComputer: () => sharedTaxi.computerCab(),
      talk: {
        available: () => !multiplayer.solo && multiplayer.status === 'online',
        status: () => describeStatus(multiplayer),
        log: () => multiplayer.talkLog,
        send: (text) => multiplayer.talk(text),
        mute: (id) => multiplayer.mute(id),
        report: (id) => multiplayer.report(id),
        unread: () => multiplayer.talkUnread,
        markRead: () => { multiplayer.talkUnread = 0; },
      },
    },
    status: () => (missions.active ? `W drodze: ${missions.goal().name}` : controllerManager.activeMode === 'car' ? taxi.statusLine() : courier.statusLine()),
  });
  phone.addSms({
    id: 'hello', from: COMPANY,
    text: 'Dzień dobry! Mamy paczki do rozwiezienia po Bielanach. Zlecenia w telefonie (P): odbierz paczkę przy stacji metra i dowieź rowerem lub autem. Szybciej niż GPS = premia za skrót.',
  });
  // 5e. The guide's messages at the landmarks, the mayor's at the start and after deliveries
  const guide = new Guide(phone);
  guide.start();
  // 5d'''. The dispatch: the paramedic now, the city guard, the firefighter and the police officer next (Faza 3)
  dispatch = new Dispatch({
    missions,
    phone,
    selectMode,
    vehicle: (mode) => controllerManager.entities[mode],
    mode: () => controllerManager.activeMode,
    soundOn: () => audioSystem.enabled,
    onLivery: () => { if (elMode) elMode.textContent = controllerManager.getActiveEntity().label; },
  });
  dispatch.register({
    role: 'medic', name: MEDIC_SERVICE, dispatcher: DISPATCH, glyph: '🚑', mode: 'car', livery: ambulance, siren: true, provider: medic,
    messages: {
      call: (m) => `Wezwanie: ${m.start.name.replace(/^pacjent, /, '')} — ${m.reason || 'pacjent potrzebuje pomocy'}. Jedź na sygnale (K włącza i wyłącza syrenę).`,
      picked: (m) => `Pacjent w karetce. Dojazd w ${clock(m.responseTime || 0)}. Teraz SOR Szpitala Bielańskiego.`,
      done: (m) => `Pacjent przekazany na SOR. Dojazd ${clock(m.responseTime || 0)} (${'★'.repeat(m.responseStars) || 'za długo'}), transport ${clock(m.time)} (${'★'.repeat(m.transportStars) || 'za długo'}). ${m.paid} zł. Dziękujemy.`,
    },
  });
  const guard = new Guard(missions, { choose: (q) => dispatch.choose(q) });
  guard.near = () => controllerManager.getActiveEntity().position;
  dispatch.register({ role: 'guard', name: GUARD_SERVICE, dispatcher: GUARD_DISPATCH, glyph: '🛡️', mode: 'car', livery: createGuardCar(), siren: true, provider: guard, messages: GUARD_MESSAGES });
  // The firefighter (js/firefighter.js): fire, flooded basement, cat up a tree; the fire engine and the effects
  // (js/fire-engine.js); G held on the spot: the water cannon, the pump, the ladder
  {
    const firefighter = new Firefighter(missions, { skip: landmarkBuildingIds(), ground: groundY });
    firefighter.near = () => controllerManager.getActiveEntity().position;
    firefighter.player = () => { const e = controllerManager.getActiveEntity(); return { x: e.position.x, z: e.position.z, speed: e.speed, mode: controllerManager.activeMode }; };
    const fireEngine = createFireEngine();
    const fireFx = createFireEffects(scene);
    const fireHud = createFireHud();
    firefighter.onFrame = (dt) => {
      fireFx.update(firefighter.scene(), dt, fireEngine, cameraSystem.camera, () => firefighter.clear());
      fireHud.update(firefighter.scene(), missions.active?.role === 'firefighter');
    };
    const holdG = (on) => (e) => { if (e.code === 'KeyG' && !isTypingInField(e)) firefighter.hold(on); };
    window.addEventListener('keydown', holdG(true));
    window.addEventListener('keyup', holdG(false));
    window.addEventListener('blur', () => firefighter.hold(false));
    // Shared calls with the other players (Faza 5, step 5.6): announced, joined, the work adds up in the room
    sharedCalls = new SharedCalls({
      client: multiplayer, firefighter, missions, from: FIRE_DISPATCH,
      sms: (m) => phone.addSms(m),
      player: () => { const e = controllerManager.getActiveEntity(); return { x: e.position.x, z: e.position.z, mode: controllerManager.activeMode }; },
    });
    const STEPS = { fire: 'Na miejscu: stań do 45 m od ognia i trzymaj G (działko wodne).', flood: 'Na miejscu: stań przy budynku i naciśnij G (pompa).', cat: 'Na miejscu: stań przy drzewie i trzymaj G (drabina).' };
    dispatch.register({
      role: 'firefighter', name: FIRE_SERVICE, dispatcher: FIRE_DISPATCH, glyph: '🚒', mode: 'car', livery: fireEngine, siren: true,
      provider: {
        jobs: () => [...sharedCalls.jobs(), ...firefighter.jobs()],
        statusLine: () => firefighter.statusLine(),
        update: (dt) => { firefighter.update(dt); sharedCalls.update(); },
      },
      messages: {
        call: (m) => `${FIRE_NAMES[m.kind]}: ${m.start.name.replace(/^[^,]*, /, '')} — ${m.reason}. Jedź na sygnale (K: syrena).`,
        picked: (m) => `Dojazd w ${clock(m.responseTime || 0)}. ${STEPS[m.kind]}`,
        done: (m) => `Akcja zakończona. Dojazd ${clock(m.responseTime || 0)} (${'★'.repeat(m.responseStars) || 'za długo'}), akcja ${clock(m.time)} (${'★'.repeat(m.actionStars) || 'za długo'}). ${m.paid} zł. Dziękujemy.`,
      },
    });
    globalThis.bielanyFire = { firefighter, fireEngine, fireFx };
  }
  // The police officer (js/police.js): speed checks with the radar and chases, in the patrol car (js/patrol-car.js)
  const police = new Police(missions, trafficSystem);
  {
    const note = document.createElement('div');
    note.className = 'mission-note';
    note.style.cssText = 'font-weight: 600; color: var(--taxi); margin-top: 4px;';
    elMission?.appendChild(note);
    Object.assign(police, {
      near: () => controllerManager.getActiveEntity().position,
      player: () => (controllerManager.activeMode === 'car' ? controllerManager.entities.car : null),
      siren: () => dispatch.siren,
      choose: (o) => dispatch.choose(o),
      sms: (id, text) => phone.addSms({ id, from: POLICE_DISPATCH, text }),
      mark: (x, z, refresh) => { missionMarker.show(x, z); if (refresh) mapSystem.waypoint = { x, z, name: 'zatrzymywane auto' }; },
      note: (text) => { note.textContent = text; },
    });
    trafficSystem.addCollisionWatcher((e) => police.onCollision(e)); // beside the audio system's listener
    const CHOICES = { none: 'bez uwag', warning: 'pouczenie', fine: 'mandat', court: 'wniosek do sądu' };
    const knocks = (m) => (m.hits ? ` Uderzenia: ${m.hits} (każde to gwiazdka mniej).` : '');
    dispatch.register({
      role: 'police', name: POLICE_SERVICE, dispatcher: POLICE_DISPATCH, glyph: '🚓', mode: 'car', livery: createPoliceCar(), siren: false, provider: police,
      messages: {
        call: (m) => (m.kind === 'chase'
          ? 'Kierowca nie zatrzymał się do kontroli i ucieka ulicami w twojej okolicy (słup światła nad autem). Włącz sygnał (K), dojedź tuż za niego i trzymaj się kilka sekund albo stań mu na drodze, a sam zjedzie. Bez taranowania: każde uderzenie to gwiazdka mniej.'
          : `Kontrola prędkości: ${m.start.name.replace(/^kontrola prędkości, /, 'ul. ')}. Dojedź do żółtego kręgu. Potem: 1) radar zmierzy auta wokół, 2) za szybkie auto dogoń i włącz sygnał (K), 3) zatrzymaj się za nim i zdecyduj: pouczenie czy mandat.`),
        picked: (m) => (m.kind === 'radar' ? 'Jesteś na miejscu, radar włączony. Podpowiedzi masz pod panelem zlecenia.' : ''),
        done: (m) => (m.lost
          ? `Uciekinier zgubiony. ${m.paid} zł.`
          : `${m.kind === 'chase' ? 'Pościg zakończony' : 'Kontrola zakończona'}: ${CHOICES[m.choice] || 'bez decyzji'}, ${'★'.repeat(m.stars) || 'bez gwiazdek'}.${knocks(m)} ${m.paid} zł.`),
      },
    });
  }
  const COMFORT_NOTES = { brake: 'ostre hamowanie', crash: 'stłuczka', red: 'czerwone światło' };
  missions.on('state', (m) => {
    if (m.role !== 'taxi') return;
    if (m.state === 'accepted') {
      // the passenger waits on the sidewalk, facing the street
      const s = nearestOnStreet(m.start.x, m.start.z);
      passenger.show(m.start.x, m.start.z, s ? s.x - m.start.x : 0, s ? s.z - m.start.z : 1);
      phone.addSms({ id: `${m.id}-call`, from: TAXI_BRAND, text: `Nowy kurs: pasażer czeka przy ${m.start.name.replace(/^pasażer, /, '')}. Cel: ${m.target.name}.` });
    } else {
      passenger.hide();
    }
    if (m.state === 'delivered' || m.state === 'late') {
      const n = m.rideNotes || {};
      const issues = [n.brakes && `${n.brakes}× ostre hamowanie`, n.crashes && `${n.crashes}× stłuczka`, n.reds && `${n.reds}× czerwone`].filter(Boolean).join(', ');
      phone.addSms({
        id: `${m.id}-done`, from: TAXI_BRAND,
        text: `Kurs zakończony w ${clock(m.time)}, ${'★'.repeat(m.stars) || 'po czasie'}. Komfort pasażera ${m.comfort}/100${issues ? ` (${issues})` : ''}. Napiwek ${m.tip} zł, razem ${m.paid} zł.`,
      });
      setTimeout(() => guide.delivered(courier.stats.deliveries + taxi.stats.rides), 5000);
    }
  });
  missions.on('state', (m) => {
    if (m.role !== 'courier' || !m.id.startsWith('poczt-')) return;
    if (m.state === 'delivered' || m.state === 'late') setTimeout(() => guide.delivered(courier.stats.deliveries), 5000);
    if (m.state === 'enRoute') phone.addSms({ id: `${m.id}-picked`, from: COMPANY, text: `Paczka odebrana. Adres: ${m.target.name}. Na trzy gwiazdki masz ${clock(m.par)}.` });
    if (m.state === 'delivered' || m.state === 'late') {
      phone.addSms({
        id: `${m.id}-done`, from: COMPANY,
        text: m.state === 'late'
          ? `Spóźnione o ${clock(m.time - m.limit)}, ale doręczone. Wypłata ${m.paid} zł. Następne zlecenia czekają w telefonie.`
          : `Doręczone w ${clock(m.time)}, ${'★'.repeat(m.stars)}. Wypłata ${m.paid} zł${m.shortcut ? ` (w tym ${m.shortcut} zł za skrót)` : ''}. Razem: ${courier.stats.earned} zł.`,
      });
    }
  });

  // Other players' horns (from their cars) and the gesture wheel (T)
  multiplayer.onChange = (event, data) => {
    if (event === 'horn') remotePlayers.honk(data, audioSystem);
    else if (event === 'welcome') {
      // The first time in a room: what the others see and where it all is (step 5.7)
      let told = false;
      try { told = localStorage.getItem('bielany-gracze-info') === '1'; localStorage.setItem('bielany-gracze-info', '1'); } catch { /* optional */ }
      if (!told) {
        phone.addSms({
          id: 'gracze-info', from: 'Gra z innymi',
          text: `Grasz z innymi: widzą Twoją postać, losowe imię (${data.name}) i miejsce w grze. Bez kont, nic nie zapisujemy. Telefon: Gracze (lista, taksówka, wyłącznik) i Rozmowy; T: zwroty.`,
        });
      }
    }
    else if (event === 'taxi') sharedTaxi.onMessage(data);
    else if (event === 'call') sharedCalls?.onMessage(data);
    else if (event === 'clear' || (event === 'status' && data.status !== 'online')) { sharedTaxi.reset(); sharedCalls?.reset(); }
  };
  const gestureWheel = new GestureWheel(multiplayer, { blocked: () => mapSystem.isFullMapOpen || photo.active });
  // The showreel's director (?film): its props join the scene before the shader warm-up; it plays alone
  const film = FILM ? new (await import('./film.js')).Film({
    renderer, scene, cameraSystem, controllerManager, trafficSystem, trams, dispatch, passenger, fire: globalThis.bielanyFire, search: location.search,
  }) : null;
  if (film) { multiplayer.solo = true; multiplayer.enabled = false; }
  globalThis.bielany = { film, missions, testDelivery, abandon: () => missions.abandon(), teleport: (x, z, heading) => teleportTo(x, z, heading), marker: missionMarker, phone, courier, guide, scene, renderer, lightingSystem, trams, taxi, medic, ambulance, dispatch, controllerManager, photo, postcards, fallingLeaves, trafficSystem, multiplayer, remotePlayers, gestureWheel, sharedTaxi, sharedCalls };

  // Initialize the UI and chase camera around the restored player, or the default taxi on a first visit.
  selectMode(controllerManager.activeMode);
  selectCamera('chase', true);
  selectTime(GANG ? WORLD.look : 'autumn');
  if (GANG) {
    gang = new Gang({ scene, controllers: controllerManager, cameras: cameraSystem, traffic: trafficSystem, audio: audioSystem, map: mapSystem, touch: touchControls, marker: missionMarker, trees: streetDetails.trees, poles: streetDetails.audioSignals, night: NIGHT ? new NightLights(scene, dressing.lamps) : null });
    globalThis.bielany.gang = gang;
    life = new Life(scene, { places, dressing, controllers: controllerManager, fx: gang.fx, low: LOW });
    globalThis.bielany.life = life;
    mapSystem.onTeleport = () => null; // no jumping about in 2.0
  }
  // 2.0: what the game shows only later, a patrol or a gun, is hidden at first and so was left out of the shader
  // compile: its first appearance in play stalled the frame while the pipelines were built. Shown for the compile and
  // the warm-up frame (underground, behind the loading screen), hidden again after.
  const cold = gang ? [...[...(gang.patrols?.list || []), ...(gang.tails?.list || [])].map((p) => p.mesh), gang.people?.playerGun, ...(gang.spares || []), ...(gang.people?.list || []).map((p) => p.gun)].filter((o) => o && !o.visible) : [];
  for (const o of cold) o.visible = true;
  // the web fonts change the buttons' widths once they arrive
  if (document.fonts) document.fonts.ready.then(placeModeIndicator);
  markInit('ui');

  // The loading screen stays up while the shaders compile (precompileShaders() & the warm-up frame, see the loop) and
  // until the first frame is on screen
  if (loadingStatus) {
    loadingStatus.textContent = 'Kompilowanie shaderów...';
  }

  // 6b. Shader pre-compilation behind the loading screen. compileAsync() builds the node graphs in slices and has the GPU
  //     process compile the pipelines in parallel, but after every 8 ms slice it waits for a rendered frame, which
  //     leaves the main thread idle about half the time while nothing else animates; several calls side by side keep
  //     it busy (warm cache: 2.1 s instead of 4.0 s). (Rendering straight away compiled ~500 pipelines one after
  //     another: ~25 s with a cold shader cache.)
  const COMPILE_POOL = 16;
  const nextTask = () => (globalThis.scheduler?.yield ? globalThis.scheduler.yield() : new Promise((resolve) => setTimeout(resolve, 0)));
  async function precompileShaders() {
    // An empty frame first: it sets up the post-processing chain, which configures the scene pass's render target
    // (MSAA samples, depth format), so the pipelines compiled below are the very ones the scene pass asks for
    scene.visible = false;
    renderPipeline.render();
    scene.visible = true;
    markInit('postFX');

    // Every visible object with frustum culling off (like the warm-up frame, see the loop). Plain meshes that share
    // a material share its shader, so one job compiles them in turn (the first build serves the rest); every
    // instanced mesh gets a build of its own unless its chunks share a pipeline
    const culled = [];
    const jobs = [];
    const jobByMaterial = new Map();
    const pipelines = new Set();
    scene.traverseVisible((o) => {
      if (o.frustumCulled) {
        culled.push(o);
        o.frustumCulled = false;
      }
      if (!o.isMesh && !o.isLine && !o.isPoints && !o.isSprite) return;
      // Use the first visible chunk: the original representative may be in an inactive tree cell. Shadow stand-ins
      // only draw in the shadow maps (the warm-up frame compiles those).
      if (o.userData.shadowProxy) return;
      const pipeline = o.userData.sharesPipelineWith || o;
      if (pipelines.has(pipeline)) return;
      pipelines.add(pipeline);
      if (o.isInstancedMesh || Array.isArray(o.material)) {
        jobs.push([o]);
        return;
      }
      let job = jobByMaterial.get(o.material);
      if (!job) {
        job = [];
        jobByMaterial.set(o.material, job);
        jobs.push(job);
      }
      job.push(o);
    });

    renderer.setRenderTarget(scenePass.renderTarget);
    if (!LOW) renderer.setMRT(sceneMRT);
    const compile = async (object) => {
      // Each compile starts in a task of its own: compileAsync() keeps one precompilation state on the renderer,
      // which must not be mid-step for two of them in the same microtask checkpoint
      await nextTask();
      try {
        await renderer.compileAsync(object, cameraSystem.camera, scene);
      } catch (e) {
        console.warn('[compile]', e); // the warm-up frame compiles it instead
      }
    };
    let next = 0;
    let done = 0;
    const worker = async () => {
      while (next < jobs.length) {
        const job = jobs[next++];
        for (const object of job) await compile(object);
        done++;
        if (loadingStatus) {
          loadingStatus.textContent = `${GANG ? 'Brudzimy blachy' : 'Kompilowanie shaderów'}... ${Math.round((done / jobs.length) * 100)}%`;
        }
        setLoadingProgress(done / jobs.length);
      }
    };
    await Promise.all(Array.from({ length: COMPILE_POOL }, worker));
    renderer.setMRT(null);
    renderer.setRenderTarget(null);
    for (const o of culled) o.frustumCulled = true;
  }

  await precompileShaders();
  markInit('compile');

  // 6. Animation Loop
  let lastTime = performance.now();
  let elapsed = 0;
  let frameCount = 0;
  let fpsTimer = 0;
  let nextPlayerSave = 0;
  let warmedUp = false; // see the first frame below

  if (elFps) elFps.textContent = '60';

  // 2.0: takes the quality down a step at a time when the frames come late, and back when there is room (js/governor.js).
  // ?gov=off: not at all; ?gov=3: that step held, for measuring
  const govQuery = new URLSearchParams(location.search).get('gov');
  const governor = GANG && govQuery !== 'off' && !FILM ? new Governor({
    fixed: govQuery !== null && govQuery !== '',
    startLevel: Number(govQuery) || (SAVER ? 4 : 0),
    apply: (step) => {
      quality.scale = step.pixels;
      lightingSystem.shadowReach = step.shadow;
      setCullScale(step.cull);
      renderer.setPixelRatio(pixelRatio(window.innerWidth, window.innerHeight));
      renderer.setSize(window.innerWidth, window.innerHeight);
    }
  }) : null;
  globalThis.bielany.governor = governor;

  let speedLimit = 50, limitTimer = 0; // km/h, the cab's limit where it is
  const elLimit = document.getElementById('hud-limit');
  renderer.setAnimationLoop((now) => {
    if (film) {
      if (!film.frameDue(now)) return; // the recording runs at a steady 60 frames a second
      now = film.clock(now); // frame by frame: exactly 1/60 s per frame
    }
    const rawDt = (now - lastTime) * 0.001;
    lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    elapsed += dt;
    if (governor && warmedUp && !document.hidden) governor.frame(rawDt * 1000);

    // Update 3rd-person controllers, camera, signals, traffic & vehicle collisions, building LODs, and dynamic shadow focus
    gamepadControls.update(dt);
    if (!photo.active) controllerManager.update(dt, elapsed); // photo mode freezes the player
    if (warmedUp) sharedTaxi.update(); // in another player's cab the passenger moves with it
    // the cab keeps to the street's speed limit (OpenStreetMap maxspeed, else the urban default), unless boosting
    if (!GANG && controllerManager.activeMode === 'car') {
      const car = controllerManager.getActiveEntity();
      limitTimer -= dt;
      if (limitTimer <= 0) {
        limitTimer = 0.25;
        const l = limitAt(car.position.x, car.position.z);
        if (l) speedLimit = l;
      }
      const cap = (dispatch.siren ? Math.min(90, speedLimit + 30) : speedLimit) / 3.6; // on lights: +30 km/h
      if (!GANG && car.speed > cap && !controllerManager.keys.boost) car.speed = cap; // Shift (boost) ignores the limit
    }
    if (film?.running) film.update(dt); // the showreel moves the player and the camera itself
    else if (!photo.active) cameraSystem.update(dt, elapsed);
    if (warmedUp && !GANG) {
      const me = controllerManager.getActiveEntity();
      multiplayer.update({ x: me.position.x, y: me.position.y, z: me.position.z, h: me.heading, m: sharedTaxi.riding ? 'passenger' : controllerManager.activeMode, v: me.speed });
      remotePlayers.update(dt, multiplayer, cameraSystem.camera, now, { x: me.position.x, y: me.position.y, z: me.position.z, m: controllerManager.activeMode });
      if (followPlayer !== null && mapSystem.waypoint === followWaypoint) {
        const at = multiplayer.players.get(followPlayer)?.track.sample(now);
        if (at) { followWaypoint.x = at.x; followWaypoint.z = at.z; }
      }
    }
    photo.update(dt);
    fallingLeaves.update(dt, elapsed, cameraSystem.camera.position);
    streetDetails.signalClock.value = elapsed;
    trafficSystem.update(
      dt,
      elapsed,
      cameraSystem.currentPos,
      controllerManager.getActiveEntity(),
      controllerManager.activeMode,
      cameraSystem.camera
    );
    highwayTraffic.update(dt, cameraSystem.camera, controllerManager.getActiveEntity(), controllerManager.activeMode);
    trams.update(dt, controllerManager.activeMode === 'helicopter' ? null : controllerManager.getActiveEntity().position);
    if (!document.hidden && now >= nextPlayerSave) {
      savePlayerState();
      nextPlayerSave = now + 5000;
    }
    if (streetDetails.update) streetDetails.update(cameraSystem.camera);
    forest.update(cameraSystem.camera);
    wildlife.update(dt, cameraSystem.camera, controllerManager.getActiveEntity().position);
    lightingSystem.update(cameraSystem.currentPos);
    mapSystem.update();
    {
      const ent = controllerManager.getActiveEntity();
      missionNote = missions.update(dt, { x: ent.position.x, z: ent.position.z, speed: ent.speed, mode: controllerManager.activeMode });
      if (warmedUp && !missions.active && !GANG) missionMarker.hide();
      if (warmedUp && !GANG) guide.update(dt, ent.position);
      if (warmedUp && gang) { gang.update(dt, elapsed); life.update(dt, gang); }
      const note = taxi.update(dt, { x: ent.position.x, z: ent.position.z, speed: ent.speed, mode: controllerManager.activeMode, heading: ent.heading }, elapsed);
      if (note) { taxiNote = note; taxiNoteUntil = performance.now() + 2500; }
      passenger.update(elapsed);
      dispatch.update(dt, elapsed);
      trafficSystem.yieldTo.active = dispatch.siren && controllerManager.activeMode === 'car';
      trafficSystem.yieldTo.heading = controllerManager.entities.car.heading;
      missionMarker.update(elapsed);
    }
    audioSystem.update(dt, elapsed, cameraSystem.camera, ['midnight', 'noc'].includes(lightingSystem.activePresetId));
    if (warmedUp) updateSceneCulling(cameraSystem.camera.position); // the warm-up frame draws every chunk

    // Render frame via TSL RenderPipeline (SSR + Bloom)
    if (!warmedUp) {
      // First frame = pipeline warm-up behind the loading screen, for what precompileShaders() can't reach (the shadow
      // map passes): with frustum culling off, every visible material's pipelines compile now instead of stalling the
      // first time the camera turns towards it (one chunk / shadow stand-in per shared pipeline is enough)
      const culled = [];
      const pipelines = new Set();
      scene.traverseVisible((o) => {
        const pipeline = o.userData.sharesPipelineWith || o;
        if (pipelines.has(pipeline)) return;
        pipelines.add(pipeline);
        if (o.frustumCulled) {
          culled.push(o);
          o.frustumCulled = false;
        }
      });
      renderPipeline.render();
      for (const o of culled) o.frustumCulled = true;
      markInit('warmup');
      for (const o of cold) o.visible = false;
      for (const o of remoteMeshes) o.visible = false; // drawn once to compile, then not: nobody else is in the game
    }
    renderPipeline.render();
    photo.afterRender();
    film?.afterRender(now);
    if (!warmedUp) {
      warmedUp = true;
      markInit('firstFrame');
      // The loading screen stays up until the GPU has got through the first frame (and the pipelines its warm-up
      // compiled), i.e. until the city is actually on screen
      const device = renderer.backend.device;
      Promise.resolve(device && device.queue.onSubmittedWorkDone()).catch(() => {}).then(() => {
        markInit('gpu');
        console.log(`[init] ${initTimings.join(', ')}`);
        initTimings = null;
        if (freePainted) console.log(`[painted] ${Math.round(freePainted(renderer.backend) / 1048576)} MB of canvases let go`);
        if (loadingOverlay) loadingOverlay.classList.add('hidden');
        audioSystem.ready = true;
        pictureUp = true;
        setLoadingProgress(1);
        if (gang) gang.begin();
        else multiplayer.start();
        film?.start();
      });
    }

    // Telemetry uses wall time, not the clamped simulation step, so slow frames and high-refresh displays report
    // their actual frame rate (updates DOM every 250ms).
    frameCount++;
    fpsTimer += Math.max(0, rawDt);
    if (fpsTimer >= 0.25) {
      const currentFps = Math.round(frameCount / fpsTimer);
      frameCount = 0;
      fpsTimer = 0;

      const activeEnt = controllerManager.getActiveEntity();
      const mode = controllerManager.activeMode;
      const kmh = Math.round(Math.abs(activeEnt.speed) * 3.6);
      const altM = Math.max(0, Math.round(activeEnt.position.y - groundY(activeEnt.position.x, activeEnt.position.z))); // above the ground

      if (elFps) {
        elFps.textContent = String(currentFps);
        elFps.className = currentFps >= 50 ? 'fps-ok' : currentFps >= 30 ? 'fps-warn' : 'fps-bad';
      }
      if (elSpeed) elSpeed.textContent = String(kmh);
      if (elLimit) {
        elLimit.hidden = mode !== 'car';
        elLimit.textContent = String(speedLimit);
      }
      if (elSpeedMeter) elSpeedMeter.style.transform = `scaleX(${Math.min(1, kmh / (topSpeedKmh[mode] || 130))})`;
      document.body.classList.toggle('is-boosting', controllerManager.keys.boost && kmh > 0);
      if (elAltitude) elAltitude.textContent = altM.toLocaleString('pl-PL');
      // The street corner of the player on the follow cameras, of the camera itself on the scenic ones
      const where = cameraSystem.getActivePreset().category === 'follow' ? activeEnt.position : cameraSystem.currentPos;
      renderLocation(getLocationLabel(where.x, where.z));
      renderMission();
    }
  });
}

initApp().catch((error) => {
  // say it on the screen: on a phone nobody sees the console
  console.error(error);
  const status = document.getElementById('loading-status');
  if (status) status.textContent = `Gra nie ruszyła na tym urządzeniu. Powód: ${String(error?.message || error).slice(0, 160)}`;
});
