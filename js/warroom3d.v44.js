/* =====================================================================
           V44.25: HEART 浮島 3D 三車戰情世界 (支援 defer 非阻塞載入 + 僅在 3D 模式啟動)
           ===================================================================== */
        (function bootWarRoom3DWhenReady() {
            function initWarRoom3D() {
            if (typeof THREE === 'undefined') { setTimeout(initWarRoom3D, 150); return; }
            if (window.__wr3dInited) return;
            window.__wr3dInited = true;
            if (THREE.ColorManagement) THREE.ColorManagement.legacyMode = false;
            const wrap = document.getElementById('warroom3dWrap');
            const canvas = document.getElementById('warroom3dCanvas');
            const labelsEl = document.getElementById('wr3dLabels');
            if (!wrap || !canvas || !labelsEl) return;

            const renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: 'high-performance' });
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
            renderer.shadowMap.enabled = true;
            renderer.shadowMap.type = THREE.PCFSoftShadowMap;
            renderer.toneMapping = THREE.ACESFilmicToneMapping;
            renderer.toneMappingExposure = 1.05;
            renderer.outputEncoding = THREE.sRGBEncoding;

            const scene = new THREE.Scene();
            scene.background = new THREE.Color(0x4ca9b8);
            scene.fog = new THREE.FogExp2(0x5eb4c2, 0.0026);

            const camera = new THREE.PerspectiveCamera(38, 1.6, 0.5, 340);

            const hemiLight = new THREE.HemisphereLight(0xfff6e5, 0x3b8696, 0.88);
            scene.add(hemiLight);

            const sunLight = new THREE.DirectionalLight(0xfff0d4, 1.55);
            sunLight.position.set(28, 44, 24);
            sunLight.castShadow = true;
            sunLight.shadow.mapSize.set(2048, 2048);
            sunLight.shadow.camera.near = 8;
            sunLight.shadow.camera.far = 150;
            const sd = 48;
            sunLight.shadow.camera.left = -sd; sunLight.shadow.camera.right = sd;
            sunLight.shadow.camera.top = sd; sunLight.shadow.camera.bottom = -sd;
            sunLight.shadow.bias = -0.0005;
            scene.add(sunLight);

            const rimLight = new THREE.DirectionalLight(0x88dce8, 0.35);
            rimLight.position.set(-28, 18, -24);
            scene.add(rimLight);

            function clay(hex, rough) {
                return new THREE.MeshStandardMaterial({ color: hex, roughness: rough || 0.82, metalness: 0.03 });
            }
            const M = {
                sandTop: clay(0xeddcc2, 0.86),
                sandDone: clay(0xdbe8e4, 0.90),
                sandShelf: clay(0x5bb8c2, 0.8),
                grass: clay(0x63a854, 0.86),
                grassLight: clay(0x7cc068, 0.86),
                grassDone: clay(0xa8cbb9, 0.90),
                snow: clay(0xf0f6fc, 0.82),
                trunk: clay(0x7a563b, 0.92),
                wood: clay(0xb88958, 0.86),
                road: clay(0x4b5563, 0.88),
                roadDone: clay(0x7d9398, 0.90),
                roadEdge: clay(0xe6d7be, 0.85),
                white: clay(0xfdf9f0, 0.8),
                creamWall: clay(0xf4e8d4, 0.84),
                coral: clay(0xd95632, 0.74),
                ochre: clay(0xe5962c, 0.74),
                teal: clay(0x1f828d, 0.76),
                sky: clay(0x3b95d1, 0.76),
                sage: clay(0x4ca674, 0.78),
                dark: clay(0x232c35, 0.72),
                glass: new THREE.MeshStandardMaterial({ color: 0x8cd9e8, roughness: 0.22, metalness: 0.18, emissive: 0x164454, emissiveIntensity: 0.18 }),
                warmGlow: new THREE.MeshStandardMaterial({ color: 0xffe498, roughness: 0.35, emissive: 0xffb038, emissiveIntensity: 0.25 }),
                lampGlow: new THREE.MeshStandardMaterial({ color: 0xfff0b3, roughness: 0.3, emissive: 0xffc145, emissiveIntensity: 0.0 })
            };

            const seaMat = new THREE.MeshStandardMaterial({ color: 0x2f98ab, roughness: 0.52, metalness: 0.08 });
            const sea = new THREE.Mesh(new THREE.CircleGeometry(210, 72), seaMat);
            sea.rotation.x = -Math.PI / 2;
            sea.position.y = -0.18;
            sea.receiveShadow = true;
            scene.add(sea);

            // Night Starfield (visible in sunset/night!)
            const starGeo = new THREE.BufferGeometry();
            const starPos = [];
            for (let i = 0; i < 240; i++) {
                const a = Math.random() * Math.PI * 2;
                const r = 60 + Math.random() * 110;
                starPos.push(Math.cos(a) * r, 24 + Math.random() * 48, Math.sin(a) * r);
            }
            starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
            const starMat = new THREE.PointsMaterial({ color: 0xfff8dc, size: 0.85, transparent: true, opacity: 0.0 });
            const stars = new THREE.Points(starGeo, starMat);
            scene.add(stars);

            const anim = {
                cruisers: [], turtles: [], birds: [], plane: null,
                windmills: [], clouds: [], foam: [], villagers: [],
                cranes: [], beacons: [], balloons: [], flowDots: [],
                beam: null, truckBeams: []
            };

            function makeFoam(r, seg) {
                const ring = new THREE.Mesh(
                    new THREE.RingGeometry(r * 1.03, r * 1.15, seg || 6),
                    new THREE.MeshBasicMaterial({ color: 0xe6fbff, transparent: true, opacity: 0.5, side: THREE.DoubleSide })
                );
                ring.rotation.x = -Math.PI / 2; ring.position.y = -0.1;
                anim.foam.push({ mesh: ring, phase: Math.random() * 6.28 });
                return ring;
            }
            function makeTree(sc, col) {
                const g = new THREE.Group();
                const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.1 * sc, 0.15 * sc, 0.7 * sc, 7), M.trunk);
                tr.position.y = 0.35 * sc; tr.castShadow = true; g.add(tr);
                const cm = clay(col || 0x4ea34b, 0.84);
                [[0, 0.92, 0, 0.44], [-0.22, 0.8, 0.15, 0.3], [0.22, 0.82, -0.12, 0.32]].forEach(p => {
                    const s = new THREE.Mesh(new THREE.DodecahedronGeometry(p[3] * sc, 1), cm);
                    s.position.set(p[0] * sc, p[1] * sc, p[2] * sc); s.castShadow = true; g.add(s);
                });
                return g;
            }
            function makePine(sc, col) {
                const g = new THREE.Group();
                const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.08 * sc, 0.12 * sc, 0.45 * sc, 6), M.trunk);
                tr.position.y = 0.22 * sc; g.add(tr);
                const pm = clay(col || 0x3b7d42, 0.84);
                [0.52, 0.86, 1.18].forEach((py, idx) => {
                    const c = new THREE.Mesh(new THREE.ConeGeometry((0.44 - idx * 0.1) * sc, 0.56 * sc, 7), pm);
                    c.position.y = py * sc; c.castShadow = true; g.add(c);
                });
                return g;
            }
            function makeHouse(w, h, d, roofHex) {
                const g = new THREE.Group();
                const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), M.creamWall);
                b.position.y = h / 2; b.castShadow = true; b.receiveShadow = true;
                const r = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.78, h * 0.62, 4), clay(roofHex, 0.76));
                r.position.y = h + h * 0.31; r.rotation.y = Math.PI / 4; r.castShadow = true;
                const win = new THREE.Mesh(new THREE.BoxGeometry(w * 0.3, h * 0.28, 0.06), M.warmGlow);
                win.position.set(0, h * 0.52, d / 2 + 0.02);
                g.add(b, r, win);
                return g;
            }
            function makeVillager(hex) {
                const g = new THREE.Group();
                const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.2, 4, 8), clay(hex, 0.78));
                b.position.y = 0.22; b.castShadow = true;
                const h = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), clay(0xf7d7bd, 0.8));
                h.position.y = 0.48; g.add(b, h);
                return g;
            }

            // Distant rich hillside ring
            (function buildBackdrop() {
                const hm1 = clay(0x88b36d, 0.9), hm2 = clay(0x729e5a, 0.9);
                const rCols = [0xd95632, 0xe5962c, 0x3b95d1, 0x4ca674];
                for (let i = 0; i < 28; i++) {
                    const a = (i / 28) * Math.PI * 2;
                    const dist = 76 + (i % 3) * 9;
                    const r = 13 + (i % 4) * 3.5;
                    const h = 7.5 + (i % 3) * 3.5;
                    const hill = new THREE.Mesh(new THREE.ConeGeometry(r, h, 8), i % 2 === 0 ? hm1 : hm2);
                    hill.position.set(Math.cos(a) * dist, h * 0.42 - 0.6, Math.sin(a) * dist);
                    scene.add(hill);
                    if (i % 2 === 0) {
                        const hh = makeHouse(1.2, 1.0, 1.2, rCols[i % 4]);
                        const td = dist - r * 0.36;
                        hh.position.set(Math.cos(a) * td, 2.2, Math.sin(a) * td);
                        scene.add(hh);
                    }
                }
            })();

            // Ambient islets + Lively Airplane + Cruising Boats + Swimming Turtles + Seagulls!
            (function buildLivingWorld() {
                // Lighthouse
                const lh = new THREE.Group(); lh.position.set(30, 0, 14);
                const lb = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 3.2, 0.65, 16), M.sandTop); lb.position.y = 0.12; lb.receiveShadow = true;
                const lg = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.45, 0.22, 16), M.grassLight); lg.position.y = 0.5;
                lh.add(lb, lg, makeFoam(3.1, 18));
                for (let i = 0; i < 5; i++) {
                    const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.45 - i * 0.04, 0.52 - i * 0.04, 0.58, 10), i % 2 === 0 ? M.white : M.coral);
                    seg.position.y = 0.9 + i * 0.55; seg.castShadow = true; lh.add(seg);
                }
                const lan = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.4, 10), M.warmGlow); lan.position.y = 3.85;
                const cap = new THREE.Mesh(new THREE.ConeGeometry(0.44, 0.48, 10), M.coral); cap.position.y = 4.25;
                const beamMat = new THREE.MeshBasicMaterial({ color: 0xffe699, transparent: true, opacity: 0.0, side: THREE.DoubleSide, depthWrite: false });
                const beam = new THREE.Mesh(new THREE.ConeGeometry(2.0, 12, 12, 1, true), beamMat);
                beam.rotation.z = Math.PI / 2; beam.position.set(6.0, 3.85, 0);
                const bp = new THREE.Group(); bp.add(beam); anim.beam = { pivot: bp, mat: beamMat };
                lh.add(lan, cap, bp); scene.add(lh);

                // Windmill islet
                const wm = new THREE.Group(); wm.position.set(-28, 0, -16);
                const wb = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.5, 0.6, 16), M.sandTop); wb.position.y = 0.1;
                const wg = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.7, 0.2, 16), M.grass); wg.position.y = 0.45;
                wm.add(wb, wg, makeFoam(3.4, 18));
                [[-0.95, 0.4], [1.05, -0.4]].forEach((p, idx) => {
                    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.15, 3.2, 8), M.white);
                    pole.position.set(p[0], 2.1, p[1]); pole.castShadow = true;
                    const hub = new THREE.Group(); hub.position.set(p[0], 3.65, p[1] + 0.15);
                    for (let b = 0; b < 3; b++) {
                        const bl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.3, 0.04), M.white); bl.position.y = 0.62;
                        const pv = new THREE.Group(); pv.rotation.z = (b * Math.PI * 2) / 3; pv.add(bl); hub.add(pv);
                    }
                    anim.windmills.push({ hub: hub, speed: 1.5 + idx * 0.35 }); wm.add(pole, hub);
                });
                scene.add(wm);

                // Beach islet
                const bi = new THREE.Group(); bi.position.set(24, 0, -24);
                const bb = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.9, 0.55, 16), M.sandTop); bb.position.y = 0.1;
                bi.add(bb, makeFoam(2.8, 16));
                [[-0.7, 0.2, 0xd95632], [0.7, -0.3, 0xe5962c]].forEach(u => {
                    const po = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.1, 6), M.white); po.position.set(u[0], 0.85, u[1]);
                    const ca = new THREE.Mesh(new THREE.ConeGeometry(0.72, 0.38, 8), clay(u[2], 0.76)); ca.position.set(u[0], 1.4, u[1]); ca.castShadow = true;
                    bi.add(po, ca);
                });
                scene.add(bi);

                // 1) Red-and-White Propeller Airplane circling overhead with contrail puffs!
                const plane = new THREE.Group();
                const fuse = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 1.45, 6, 10), M.white);
                fuse.rotation.x = Math.PI / 2; fuse.castShadow = true;
                const wing = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.09, 0.62), M.coral);
                wing.position.set(0, 0.12, 0.1); wing.castShadow = true;
                const tailV = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.65, 0.45), M.coral);
                tailV.position.set(0, 0.32, -0.82);
                const tailH = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.07, 0.32), M.white);
                tailH.position.set(0, 0.08, -0.82);
                const nose = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.35, 8), M.ochre);
                nose.rotation.x = Math.PI / 2; nose.position.set(0, 0, 1.0);
                const prop = new THREE.Group(); prop.position.set(0, 0, 1.18);
                const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.08, 0.04), M.dark);
                const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.82, 0.04), M.dark);
                prop.add(b1, b2);
                plane.add(fuse, wing, tailV, tailH, nose, prop);
                scene.add(plane);
                const trailPuffs = [];
                for (let p = 0; p < 8; p++) {
                    const pf = new THREE.Mesh(new THREE.SphereGeometry(0.18, 7, 7), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45 }));
                    scene.add(pf); trailPuffs.push(pf);
                }
                anim.plane = { group: plane, prop: prop, puffs: trailPuffs, history: [] };

                // 2) Cruising Boats (actually sailing along circular sea lanes with trailing wakes!)
                [
                    { r: 21, speed: 0.16, phase: 0.4, col: 0xd95632 },
                    { r: 29, speed: -0.12, phase: 2.3, col: 0xe5962c },
                    { r: 35, speed: 0.11, phase: 4.1, col: 0x3b95d1 }
                ].forEach(cfg => {
                    const b = new THREE.Group();
                    const hull = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.24, 1.35), clay(cfg.col, 0.74)); hull.position.y = 0.08; hull.castShadow = true;
                    const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.26, 0.45), M.white); cabin.position.set(0, 0.28, -0.12);
                    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.3, 6), M.wood); mast.position.set(0, 0.72, 0.12);
                    const sail = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.1, 3), M.white); sail.position.set(0, 0.82, 0.3); sail.scale.set(0.18, 1, 1); sail.castShadow = true;
                    const wake = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.65, 10), new THREE.MeshBasicMaterial({ color: 0xe8fbff, transparent: true, opacity: 0.5, side: THREE.DoubleSide }));
                    wake.rotation.x = -Math.PI / 2; wake.position.set(0, -0.06, -0.95);
                    b.add(hull, cabin, mast, sail, wake);
                    scene.add(b);
                    anim.cruisers.push({ mesh: b, wake: wake, r: cfg.r, speed: cfg.speed, phase: cfg.phase });
                });

                // 3) 3 Swimming Sea Turtles gliding in the turquoise water!
                const shellMat = clay(0x2a7a56, 0.72);
                const skinMat = clay(0x52a675, 0.8);
                [[14, 12, 5.2, 0.38], [-16, 15, 4.8, -0.34], [12, -16, 5.5, 0.32]].forEach((tc, idx) => {
                    const tur = new THREE.Group();
                    const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.58, 0.28, 6), shellMat); shell.position.y = 0.05; shell.castShadow = true;
                    const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 8), skinMat); head.position.set(0, 0.04, 0.68);
                    const fins = [];
                    [[-0.56, 0.25], [0.56, 0.25], [-0.45, -0.38], [0.45, -0.38]].forEach(fp => {
                        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.06, 0.2), skinMat);
                        fin.position.set(fp[0], 0.0, fp[1]); tur.add(fin); fins.push(fin);
                    });
                    tur.add(shell, head);
                    scene.add(tur);
                    anim.turtles.push({ mesh: tur, fins: fins, cx: tc[0], cz: tc[1], rad: tc[2], speed: tc[3], phase: idx * 2.1 });
                });

                // 4) Flapping White Seagulls circling above!
                for (let i = 0; i < 5; i++) {
                    const bird = new THREE.Group();
                    const wL = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.04, 0.16), M.white); wL.position.x = -0.24;
                    const wR = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.04, 0.16), M.white); wR.position.x = 0.24;
                    const pL = new THREE.Group(); pL.add(wL);
                    const pR = new THREE.Group(); pR.add(wR);
                    bird.add(pL, pR); scene.add(bird);
                    anim.birds.push({ group: bird, pL: pL, pR: pR, rad: 12 + i * 4.5, y: 7.5 + (i % 3) * 1.8, speed: 0.42 + i * 0.06, phase: i * 1.3 });
                }

                // Fluffy clouds
                for (let c = 0; c < 5; c++) {
                    const cl = new THREE.Group();
                    const cm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, transparent: true, opacity: 0.78 });
                    [[0,0,0,1.4],[-1.1,-0.15,0.1,1.0],[1.1,-0.1,0.05,1.05]].forEach(p => {
                        const s = new THREE.Mesh(new THREE.SphereGeometry(p[3], 8, 8), cm); s.position.set(p[0], p[1], p[2]); cl.add(s);
                    });
                    cl.position.set(-40 + c * 18, 17 + (c % 3) * 2.5, -32 + (c % 4) * 16);
                    scene.add(cl); anim.clouds.push({ mesh: cl, speed: 0.4 + (c % 3) * 0.12 });
                }
            })();

            const fleetGroup = new THREE.Group();
            scene.add(fleetGroup);

            const DRIVER_PALETTE = [
                { color: '#e11d48', hex: 0xe11d48, trim: [0xe11d48, 0xf59e0b, 0xf4ede0], angleDeg: -145 },
                { color: '#0284c7', hex: 0x0284c7, trim: [0x0284c7, 0x10b981, 0xf4ede0], angleDeg: -22 },
                { color: '#d97706', hex: 0xd97706, trim: [0xd97706, 0xec4899, 0xf4ede0], angleDeg: 98 }
            ];
            const BRANCH_STYLE = {
                '安帝嘉': { letter: '安', bg: '#22c55e', tx: '#fff', hex: 0x22c55e },
                '喜悅納': { letter: '喜', bg: '#3b82f6', tx: '#fff', hex: 0x3b82f6 },
                '高雅瓷': { letter: '高', bg: '#f472b6', tx: '#fff', hex: 0xf472b6 },
                '漢樺':   { letter: '漢', bg: '#fbbf24', tx: '#111827', hex: 0xfbbf24 }
            };
            const BIOMES = ['avenue', 'lake', 'autumn', 'showroom', 'site', 'snow'];

            let activeTrucks = [];
            let labelNodes = [];
            let focusedDriverIdx = -1;
            let lockedView = false;

            function makeTruckTexture(labelText, colorHex) {
                const c = document.createElement('canvas'); c.width = 512; c.height = 256;
                const ctx = c.getContext('2d');
                ctx.fillStyle = '#fdf9f0'; ctx.fillRect(0, 0, 512, 256);
                ctx.fillStyle = colorHex; ctx.fillRect(0, 0, 512, 54); ctx.fillRect(0, 212, 512, 44);
                ctx.fillStyle = '#f59e0b'; ctx.fillRect(0, 54, 512, 10);
                ctx.fillStyle = '#ffffff'; ctx.font = '800 22px -apple-system, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.fillText('TITAN EXPRESS', 256, 28);
                ctx.fillStyle = '#0f172a'; ctx.font = '900 92px -apple-system, "PingFang TC", sans-serif';
                ctx.fillText(labelText, 256, 138);
                ctx.fillStyle = '#ffffff'; ctx.font = '700 20px -apple-system, sans-serif';
                ctx.fillText('即時配送中', 256, 234);
                const tex = new THREE.CanvasTexture(c);
                tex.encoding = THREE.sRGBEncoding;
                return tex;
            }

            function buildTruckMesh(driverName, pal) {
                const g = new THREE.Group();
                const tex = makeTruckTexture(driverName, pal.color);
                const sideM = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 });
                const cargo = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.08, 1.98), [sideM, sideM, M.white, M.dark, M.white, M.white]);
                cargo.position.set(0, 0.9, -0.35); cargo.castShadow = true; g.add(cargo);
                const cab = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.88, 0.86), clay(pal.hex, 0.6));
                cab.position.set(0, 0.76, 1.06); cab.castShadow = true; g.add(cab);
                const wind = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.38, 0.08), M.glass);
                wind.position.set(0, 0.9, 1.48); g.add(wind);
                // Night headlight cone
                const hlBeamMat = new THREE.MeshBasicMaterial({ color: 0xfff0a8, transparent: true, opacity: 0.0, side: THREE.DoubleSide, depthWrite: false });
                const hlBeam = new THREE.Mesh(new THREE.ConeGeometry(1.0, 4.2, 10, 1, true), hlBeamMat);
                hlBeam.rotation.x = -Math.PI / 2; hlBeam.position.set(0, 0.48, 3.5);
                g.add(hlBeam);
                anim.truckBeams.push(hlBeamMat);

                const wheels = [];
                [[-0.58, 0.28, 1.04], [0.58, 0.28, 1.04], [-0.58, 0.28, -0.82], [0.58, 0.28, -0.82]].forEach(w => {
                    const wg = new THREE.Group();
                    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.22, 12), M.dark); t.rotation.z = Math.PI / 2; t.castShadow = true;
                    const h = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.24, 8), M.white); h.rotation.z = Math.PI / 2;
                    wg.add(t, h); wg.position.set(w[0], w[1], w[2]); g.add(wg); wheels.push(wg);
                });
                return { group: g, wheels: wheels };
            }

            function buildHexStop(x, z, r, biome, trimCols, isDone, isNext, isHub, branchHex) {
                const g = new THREE.Group(); g.position.set(x, 0, z);
                g.add(makeFoam(r * 1.04, 6));
                const shelf = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.06, r * 1.12, 0.35, 6), M.sandShelf); shelf.position.y = -0.14; g.add(shelf);
                const deck = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.04, 0.72, 6), isDone ? M.sandDone : M.sandTop);
                deck.position.y = 0.26; deck.castShadow = true; deck.receiveShadow = true; g.add(deck);

                // Branch-colored harbor trim blocks!
                const activeTrim = branchHex ? [branchHex, trimCols[1], 0xfdf9f0] : trimCols;
                for (let s = 0; s < 6; s++) {
                    const a = (s * Math.PI) / 3 + Math.PI / 6;
                    const col = isDone ? 0x86c9a8 : activeTrim[s % activeTrim.length];
                    const blk = new THREE.Mesh(new THREE.BoxGeometry(r * 0.54, 0.24, 0.25), clay(col, 0.76));
                    blk.position.set(Math.cos(a) * r * 0.9, 0.68, Math.sin(a) * r * 0.9); blk.rotation.y = -a + Math.PI / 2; blk.castShadow = true; g.add(blk);
                }

                const padMat = isHub || biome === 'site' ? M.roadEdge : (isDone ? M.grassDone : (biome === 'snow' ? M.snow : M.grassLight));
                const pad = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.84, r * 0.86, 0.14, 6), padMat); pad.position.y = 0.66; pad.receiveShadow = true; g.add(pad);
                const y0 = 0.72;

                if (isHub) {
                    const wh = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.5, 2.2), M.creamWall); wh.position.set(-0.4, y0 + 0.75, -0.4); wh.castShadow = true;
                    const rf = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 3.25, 12, 1, false, 0, Math.PI), M.coral);
                    rf.rotation.z = Math.PI / 2; rf.position.set(-0.4, y0 + 1.5, -0.4); rf.castShadow = true;
                    g.add(wh, rf, makePine(1.1));
                } else if (biome === 'avenue') {
                    const h1 = makeHouse(1.15, 0.95, 1.0, branchHex || 0xd95632); h1.position.set(-0.8, y0, -0.6);
                    const h2 = makeHouse(0.95, 0.8, 0.9, 0x3b95d1); h2.position.set(0.8, y0, -0.5);
                    const t1 = makeTree(0.95, 0x4ea34b); t1.position.set(-1.1, y0, 0.8);
                    const t2 = makeTree(0.85, 0x6ab85e); t2.position.set(1.1, y0, 0.75);
                    g.add(h1, h2, t1, t2);
                } else if (biome === 'lake') {
                    const pond = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.15, 0.08, 14), clay(0x30b2c4, 0.3)); pond.position.set(-0.4, y0 + 0.02, -0.2);
                    const h1 = makeHouse(1.05, 0.8, 0.95, branchHex || 0xe5962c); h1.position.set(0.95, y0, -0.7);
                    const t1 = makeTree(0.95, 0x4ca674); t1.position.set(-1.3, y0, 0.7);
                    g.add(pond, h1, t1);
                } else if (biome === 'autumn') {
                    const h1 = makeHouse(1.1, 0.9, 1.0, branchHex || 0xd95632); h1.position.set(-0.8, y0, -0.8);
                    const a1 = makeTree(1.0, 0xe86f38); a1.position.set(1.1, y0, -0.5);
                    const a2 = makeTree(0.88, 0xf2a93b); a2.position.set(-1.15, y0, 0.65);
                    const v = makeVillager(0x1f828d); v.position.set(0.2, y0, 0.5); anim.villagers.push({ mesh: v, baseY: y0, phase: Math.random() * 5 });
                    g.add(h1, a1, a2, v);
                } else if (biome === 'showroom') {
                    const b1 = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.95, 1.5), M.white); b1.position.set(-0.2, y0 + 0.48, -0.45); b1.castShadow = true;
                    const gl = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.55, 0.1), M.glass); gl.position.set(-0.2, y0 + 0.45, 0.32);
                    const rt = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.18, 1.6), clay(branchHex || 0xd95632, 0.72)); rt.position.set(-0.2, y0 + 1.0, -0.45);
                    const sk = makeTree(1.0, 0xf472b6); sk.position.set(1.3, y0, -0.6);
                    g.add(b1, gl, rt, sk);
                } else if (biome === 'site') {
                    const cb = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.78, 0.95), clay(branchHex || 0x1f828d, 0.76)); cb.position.set(-0.9, y0 + 0.39, -0.65); cb.castShadow = true;
                    const ms = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.2, 0.22), M.ochre); ms.position.set(0.85, y0 + 1.1, -0.55); ms.castShadow = true;
                    const jp = new THREE.Group(); jp.position.set(0.85, y0 + 2.15, -0.55);
                    const jb = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.16, 0.16), M.ochre); jb.position.x = -0.4; jp.add(jb);
                    anim.cranes.push({ pivot: jp });
                    g.add(cb, ms, jp);
                } else {
                    const h1 = makeHouse(1.1, 0.9, 1.0, branchHex || 0x3b95d1); h1.position.set(-0.7, y0, -0.6);
                    const p1 = makePine(1.0, 0xdbeafe); p1.position.set(1.1, y0, -0.4);
                    const p2 = makePine(0.85, 0x4ea34b); p2.position.set(-1.1, y0, 0.7);
                    g.add(h1, p1, p2);
                }

                // DELIVERED EFFECT: Floating celebratory balloons instead of plain checkmark!
                if (isDone && !isHub) {
                    const balCols = [branchHex || 0x10b981, 0xfbbf24];
                    balCols.forEach((bc, bi) => {
                        const bg = new THREE.Group();
                        const st = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.35, 5), M.white); st.position.y = 0.68;
                        const bl = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 10), new THREE.MeshStandardMaterial({ color: bc, roughness: 0.3, emissive: bc, emissiveIntensity: 0.18 }));
                        bl.scale.set(0.9, 1.15, 0.9); bl.position.y = 1.48;
                        bg.add(st, bl);
                        bg.position.set(bi === 0 ? -0.35 : 0.35, y0 + 0.5, bi === 0 ? 0.3 : -0.2);
                        g.add(bg);
                        anim.balloons.push({ mesh: bg, baseY: y0 + 0.5, phase: Math.random() * 6.28 });
                    });
                }

                // NEXT ACTIVE TARGET EFFECT: Pulsing ring + rising light beam + spinning diamond!
                if (isNext) {
                    const ring = new THREE.Mesh(
                        new THREE.RingGeometry(r * 0.98, r * 1.24, 6),
                        new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
                    );
                    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.78;
                    const pillar = new THREE.Mesh(
                        new THREE.CylinderGeometry(0.18, 0.55, 4.2, 12, 1, true),
                        new THREE.MeshBasicMaterial({ color: 0xffb84d, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false })
                    );
                    pillar.position.y = 2.8;
                    const gem = new THREE.Mesh(
                        new THREE.OctahedronGeometry(0.55, 0),
                        new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xf97316, emissiveIntensity: 0.7, roughness: 0.2 })
                    );
                    gem.position.set(0, 3.6, 0);
                    g.add(ring, pillar, gem);
                    anim.beacons.push({ ring: ring, gem: gem, baseY: 3.6, phase: Math.random() * 5 });
                }
                return g;
            }

            function buildSceneFromData(tasks, vehs, positions) {
                while (fleetGroup.children.length > 0) fleetGroup.remove(fleetGroup.children[0]);
                labelsEl.innerHTML = '';
                activeTrucks = [];
                labelNodes = [];
                anim.villagers = [];
                anim.cranes = [];
                anim.beacons = [];
                anim.balloons = [];
                anim.flowDots = [];
                anim.truckBeams = [];

                // Hub island (總部 — 不顯示鶯歌)
                fleetGroup.add(buildHexStop(0, 0, 4.6, 'warehouse', [0xd95632, 0xe5962c, 0x1f828d], false, false, true, 0xf59e0b));
                const hubEl = document.createElement('button');
                hubEl.className = 'wr3d-pill is-hub';
                hubEl.innerHTML = '<span class="wr3d-num">總</span><span>總部</span>';
                hubEl.onclick = function () { camTargetGoal.set(0, 0.8, 0); camDistGoal = 22; };
                labelsEl.appendChild(hubEl);
                labelNodes.push({ el: hubEl, pos: new THREE.Vector3(0, 3.0, 0) });

                // Map license plate (v.name) -> Driver Name (v.driver)!
                const now = new Date();
                const isEveningOff = (now.getHours() >= 20);
                const isPreDispatchMorning = (now.getHours() < 8);
                const todayYmd = now.getFullYear() + '/' + String(now.getMonth() + 1).padStart(2, '0') + '/' + String(now.getDate()).padStart(2, '0');

                function shortCustName(raw) {
                    let s = String(raw || '').replace(/\(.*?\)|（.*?）/g, '').trim();
                    s = s.replace(/(室內裝修|室內設計|裝修|設計|工程|建材|磁磚|陶瓷|企業|實業|股份|有限|公司|國際|開發|貿易|精品|衛浴|廚具|門市|展示中心|商行|行號|收退貨|收貨|退貨|倉庫|加工廠|材料行|行)$/g, '').trim();
                    // Repeat once in case of stacked suffixes like 室內裝修工程有限公司
                    s = s.replace(/(室內裝修|室內設計|裝修|設計|工程|建材|磁磚|陶瓷|企業|實業|股份|有限|公司|國際|開發|貿易|精品|衛浴|廚具|門市|展示中心|商行|行號|收退貨|收貨|退貨|倉庫|加工廠|材料行)$/g, '').trim();
                    return s.length > 4 ? s.slice(0, 3) : s;
                }
                const todayDash = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
                const vehMap = {};
                (vehs || []).forEach(v => {
                    if (v && v.name) vehMap[String(v.name).trim()] = String(v.driver || v.name).trim();
                    if (v && v.plate) vehMap[String(v.plate).trim()] = String(v.driver || v.plate).trim();
                });
                const etaLookup = window._latestVehicleETAs || {};

                const driverBuckets = {};
                (tasks || []).forEach(t => {
                    const dStr = String(t.date || '').trim();
                    if (dStr && dStr !== todayYmd && dStr !== todayDash) return;
                    const rawV = String(t.vehicle || '').trim();
                    const drv = String(t.driver || vehMap[rawV] || rawV || '').trim();
                    if (!drv || drv === '待排車' || drv === '未指派') return;
                    if (!driverBuckets[drv]) driverBuckets[drv] = [];
                    driverBuckets[drv].push(t);
                });

                let driverEntries = Object.keys(driverBuckets).map(name => ({ name: name, tasks: driverBuckets[name] }));
                driverEntries.sort((a, b) => b.tasks.length - a.tasks.length);
                driverEntries = driverEntries.slice(0, 3);

                if (driverEntries.length === 0) {
                    driverEntries = [
                        { name: '李易璋', tasks: [{ id: 'd1', branch: '安帝嘉', customer: '盛麟', address: '鶯歌德昌二街', status: '已送達', finishTime: '14:39' }, { id: 'd2', branch: '高雅瓷', customer: '大永', address: '鶯歌文化路', status: '配送中' }] },
                        { name: '唐業霖', tasks: [{ id: 'd3', branch: '喜悅納', customer: '金磚', address: '中和員山路', status: '已送達', finishTime: '09:45' }, { id: 'd4', branch: '安帝嘉', customer: '東昇', address: '中和景新街', status: '配送中' }] },
                        { name: '許宗榮', tasks: [{ id: 'd5', branch: '喜悅納', customer: '利得', address: '北投明德路', status: '配送中' }, { id: 'd6', branch: '漢樺', customer: '百磚', address: '中壢同慶路', status: '待配送' }] }
                    ];
                }

                // Update top driver quick-focus tabs with real DRIVER NAMES!
                const tabsEl = document.getElementById('wr3dDriverTabs');
                if (tabsEl) {
                    let html = '<button class="wr3d-btn ' + (focusedDriverIdx === -1 ? 'active' : '') + '" data-drv="-1">三車全景</button>';
                    driverEntries.forEach((d, idx) => {
                        const pal = DRIVER_PALETTE[idx % DRIVER_PALETTE.length];
                        html += '<button class="wr3d-btn ' + (focusedDriverIdx === idx ? 'active' : '') + '" data-drv="' + idx + '"><span class="wr3d-driver-dot" style="background:' + pal.color + '"></span>' + d.name + ' (' + d.tasks.length + ')</button>';
                    });
                    tabsEl.innerHTML = html;
                    tabsEl.querySelectorAll('button').forEach(b => {
                        b.onclick = function () {
                            const idx = Number(b.getAttribute('data-drv'));
                            if (idx === -1) window.WarRoom3D.focusAll();
                            else window.WarRoom3D.focusDriver(idx);
                        };
                    });
                }

                driverEntries.forEach((entry, dIdx) => {
                    const pal = DRIVER_PALETTE[dIdx % DRIVER_PALETTE.length];
                    const baseAngle = (pal.angleDeg * Math.PI) / 180;

                    const stops = [];
                    const stopByKey = {};
                    const sorted = entry.tasks.slice().sort((a, b) => (Number(a.seq) || 999) - (Number(b.seq) || 999));
                    sorted.forEach(t => {
                        const road = (typeof formatRoad === 'function' ? formatRoad(t.address) : '') || String(t.address || '').slice(0, 8);
                        const cust = shortCustName(t.customer);
                        const key = (road || cust || t.id);
                        // 嚴格依真實資料庫狀態判定是否已送達，絕不在早上或下班時誤標成已送達！
                        const isDone = String(t.status || '').indexOf('送達') !== -1 || String(t.status || '').indexOf('完成') !== -1;
                        if (stopByKey[key]) {
                            stopByKey[key].rawTasks.push(t);
                            if (!isDone) stopByKey[key].isDone = false;
                            return;
                        }
                        const rawEta = etaLookup[t.id] || '';
                        const etaLabel = isDone
                            ? (t.finishTime ? ('已達 ' + String(t.finishTime).slice(0, 5)) : '已送達')
                            : (rawEta ? ((/^\d/.test(rawEta) ? '約 ' : '') + rawEta) : '');
                        const br = BRANCH_STYLE[t.branch] || { letter: String(t.branch || '').slice(0, 1) || '專', bg: pal.color, tx: '#fff', hex: pal.hex };
                        const stObj = {
                            custOnly: cust || road || '配送點',
                            label: cust ? (cust + '・' + road) : (road || '配送點'),
                            road: road || '',
                            fullAddress: String(t.address || ''),
                            driverName: entry.name,
                            branchName: String(t.branch || '專屬'),
                            isDone: isDone,
                            etaLabel: etaLabel,
                            br: br,
                            rawTasks: [t]
                        };
                        stopByKey[key] = stObj;
                        stops.push(stObj);
                    });
                    const visStops = stops.slice(0, 6);
                    if (visStops.length === 0) return;

                    let doneCount = 0;
                    visStops.forEach(s => { if (s.isDone) doneCount++; });
                    const nextIdx = visStops.findIndex(s => !s.isDone);

                    function _esc3d(s) {
                        return String(s === null || s === undefined ? '' : s)
                            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
                    }

                    function showStopDetailCard(st, sIdx, isNext) {
                        const card = document.getElementById('wr3dDetailCard');
                        if (!card) return;
                        const totalWeight = st.rawTasks.reduce((acc, x) => acc + (Number(x.weight) || 0), 0);
                        const totalBoxes = st.rawTasks.map(x => String(x.boxes || '').trim()).filter(Boolean).join(' + ') || '—';
                        const notes = st.rawTasks.map(x => String(x.note || x.notes || '').trim()).filter(Boolean).join(' / ');
                        const custList = Array.from(new Set(st.rawTasks.map(x => String(x.customer || '').trim()).filter(Boolean))).join('、') || st.custOnly;
                        const stCls = st.isDone ? '' : (isNext ? 'is-next' : 'is-wait');
                        const stTxt = st.isDone ? '已送達' : (isNext ? '下一站前往中' : '待配送');
                        card.innerHTML =
                            '<div class="wr3d-dc-hdr">' +
                              '<div class="wr3d-dc-badges">' +
                                '<span class="wr3d-dc-br" style="background:' + _esc3d(st.br.bg) + ';color:' + _esc3d(st.br.tx) + ';">' + _esc3d(st.branchName) + '</span>' +
                                '<span class="wr3d-dc-st ' + stCls + '">' + stTxt + '</span>' +
                              '</div>' +
                              '<button class="wr3d-dc-close" onclick="document.getElementById(\'wr3dDetailCard\').style.display=\'none\'">✕</button>' +
                            '</div>' +
                            '<div class="wr3d-dc-title">' + _esc3d(custList) + '</div>' +
                            '<div class="wr3d-dc-addr">' + _esc3d(st.fullAddress || st.road || '—') + '</div>' +
                            '<div class="wr3d-dc-meta">' +
                              '<div class="wr3d-dc-box"><label>司機</label><span>' + _esc3d(st.driverName) + '</span></div>' +
                              '<div class="wr3d-dc-box"><label>' + (st.isDone ? '完工時間' : '預定抵達') + '</label><span>' + _esc3d(st.etaLabel || '—') + '</span></div>' +
                              '<div class="wr3d-dc-box"><label>箱數 / 單數</label><span>' + _esc3d(totalBoxes !== '—' ? totalBoxes : (st.rawTasks.length + ' 單')) + '</span></div>' +
                              '<div class="wr3d-dc-box"><label>總重量</label><span>' + (totalWeight > 0 ? (totalWeight + ' kg') : '—') + '</span></div>' +
                            '</div>' +
                            (notes ? '<div class="wr3d-dc-note">備註：' + _esc3d(notes) + '</div>' : '');
                        card.style.display = 'block';
                    }

                    const curvePts = [new THREE.Vector3(0, 0.76, 0)];
                    visStops.forEach((st, sIdx) => {
                        const dist = 9.5 + sIdx * 7.0;
                        const wiggle = Math.sin(sIdx * 1.35 + dIdx) * 0.24;
                        const a = baseAngle + wiggle;
                        const ix = Math.cos(a) * dist;
                        const iz = Math.sin(a) * dist;
                        curvePts.push(new THREE.Vector3(ix, 0.76, iz));

                        const isNext = (sIdx === nextIdx);
                        const biome = BIOMES[(sIdx + dIdx * 2) % BIOMES.length];
                        fleetGroup.add(buildHexStop(ix, iz, isNext ? 3.8 : 3.3, biome, pal.trim, st.isDone, isNext, false, st.br.hex));

                        const pill = document.createElement('button');
                        pill.className = 'wr3d-pill ' + (st.isDone ? 'is-done' : (isNext ? 'is-next' : ''));
                        pill.style.setProperty('--br-col', st.br.bg);
                        pill.style.setProperty('--br-tx', st.br.tx);
                        if (st.isDone) {
                            pill.innerHTML =
                                '<span class="wr3d-num">' + _esc3d(st.br.letter) + '</span>' +
                                '<span>' + _esc3d(st.custOnly) + '</span>';
                        } else {
                            pill.innerHTML =
                                '<span class="wr3d-num">' + _esc3d(st.br.letter) + (sIdx + 1) + '</span>' +
                                (isNext ? '<span class="wr3d-next-tag">下一站</span>' : '') +
                                '<span>' + _esc3d(st.label) + '</span>' +
                                (st.etaLabel ? '<span class="wr3d-eta">' + _esc3d(st.etaLabel) + '</span>' : '');
                        }
                        pill.onclick = function () {
                            focusedDriverIdx = -1;
                            camTargetGoal.set(ix, 0.8, iz);
                            camDistGoal = 17;
                            showStopDetailCard(st, sIdx, isNext);
                        };
                        labelsEl.appendChild(pill);
                        labelNodes.push({ el: pill, pos: new THREE.Vector3(ix, isNext ? 3.1 : 2.5, iz) });
                    });

                    // Elevated causeway bridge + night streetlamps + glowing flow dots toward upcoming stops!
                    const curve = new THREE.CatmullRomCurve3(curvePts, false, 'catmullrom', 0.4);
                    const totalSegs = visStops.length * 14;
                    const pts = curve.getPoints(totalSegs);
                    const doneRatio = doneCount / visStops.length;
                    for (let i = 0; i < pts.length - 1; i++) {
                        const p1 = pts[i], p2 = pts[i + 1];
                        const mid = p1.clone().add(p2).multiplyScalar(0.5);
                        const len = p1.distanceTo(p2);
                        const ang = Math.atan2(p2.x - p1.x, p2.z - p1.z);
                        const isSegDone = (i / pts.length) < doneRatio;
                        const seg = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.14, len + 0.08), M.roadEdge);
                        seg.position.set(mid.x, 0.72, mid.z); seg.rotation.y = ang; seg.receiveShadow = true;
                        const inr = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.15, len + 0.08), isSegDone ? M.roadDone : M.road);
                        inr.position.set(mid.x, 0.73, mid.z); inr.rotation.y = ang;
                        fleetGroup.add(seg, inr);
                        if (i % 7 === 3) {
                            const pL = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.0, 6), M.wood);
                            pL.position.set(mid.x + Math.cos(ang) * 0.48, 0.18, mid.z - Math.sin(ang) * 0.48);
                            const pR = pL.clone();
                            pR.position.set(mid.x - Math.cos(ang) * 0.48, 0.18, mid.z + Math.sin(ang) * 0.48);
                            // Bridge warm streetlamp post (glows at sunset/night!)
                            const lampPole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.85, 5), M.dark);
                            lampPole.position.set(mid.x + Math.cos(ang) * 0.56, 1.15, mid.z - Math.sin(ang) * 0.56);
                            const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 7, 7), M.lampGlow);
                            bulb.position.set(mid.x + Math.cos(ang) * 0.56, 1.6, mid.z - Math.sin(ang) * 0.56);
                            fleetGroup.add(pL, pR, lampPole, bulb);
                        }
                    }

                    // Animated glowing navigation pearls moving along remaining route!
                    if (nextIdx !== -1) {
                        for (let f = 0; f < 5; f++) {
                            const dot = new THREE.Mesh(
                                new THREE.SphereGeometry(0.16, 8, 8),
                                new THREE.MeshBasicMaterial({ color: 0xffd166 })
                            );
                            fleetGroup.add(dot);
                            anim.flowDots.push({ mesh: dot, curve: curve, minU: Math.max(0.05, doneRatio), phase: f / 5 });
                        }
                    }

                    const tObj = buildTruckMesh(entry.name, pal);
                    fleetGroup.add(tObj.group);
                    const allDone = (nextIdx === -1);
                    const standbyAtHQ = allDone || isEveningOff || (isPreDispatchMorning && doneCount === 0);
                    const baseProg = standbyAtHQ ? 0.04 : Math.max(0.1, Math.min(0.92, (doneCount + 0.5) / (visStops.length + 0.15)));

                    const tTag = document.createElement('button');
                    tTag.className = 'wr3d-truck-tag';
                    tTag.style.background = allDone ? '#0f766e' : (standbyAtHQ ? '#475569' : pal.color);
                    const stateSuffix = allDone ? '・已回總部' : (standbyAtHQ ? '・待發車' : '');
                    tTag.innerHTML = '<i></i><span>' + entry.name + stateSuffix + '</span>';
                    tTag.onclick = function () { window.WarRoom3D.focusDriver(dIdx); };
                    labelsEl.appendChild(tTag);

                    activeTrucks.push({
                        name: entry.name, curve: curve, group: tObj.group,
                        wheels: tObj.wheels, baseProg: baseProg, allDone: standbyAtHQ,
                        parkAngle: baseAngle, tagEl: tTag, phase: dIdx * 2.1
                    });
                });
                applyTimeMode(currentTimeMode);
            }

            // Camera controls: Left-click = Pan, Right-click = 360° Rotate, Wheel / 2-finger Pinch = Zoom
            let camYaw = 0.52, camPitch = 0.62, camDist = 34, camDistGoal = 34;
            const camTarget = new THREE.Vector3(0, 0.6, 0);
            const camTargetGoal = new THREE.Vector3(0, 0.6, 0);
            let dragMode = null, px = 0, py = 0;
            const wrPtrs = new Map();
            let wrPinchDist = 0;

            wrap.addEventListener('contextmenu', e => e.preventDefault());
            wrap.addEventListener('pointerdown', e => {
                if (e.target.closest('button') || lockedView) return;
                wrPtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
                px = e.clientX; py = e.clientY;
                if (wrPtrs.size === 2) {
                    const pts = Array.from(wrPtrs.values());
                    wrPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
                    dragMode = 'pinch';
                } else if (e.pointerType === 'touch') {
                    dragMode = 'rotate';
                } else {
                    dragMode = (e.button === 2) ? 'rotate' : 'pan';
                }
                wrap.setPointerCapture && wrap.setPointerCapture(e.pointerId);
            });
            wrap.addEventListener('pointermove', e => {
                if (!dragMode || lockedView) return;
                if (wrPtrs.has(e.pointerId)) wrPtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
                if (wrPtrs.size === 2) {
                    const pts = Array.from(wrPtrs.values());
                    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
                    if (wrPinchDist > 0) {
                        camDistGoal = Math.max(12, Math.min(72, camDistGoal + (wrPinchDist - dist) * 0.1));
                    }
                    wrPinchDist = dist;
                    return;
                }
                const dx = e.clientX - px, dy = e.clientY - py;
                px = e.clientX; py = e.clientY;
                if (dragMode === 'rotate') {
                    camYaw -= dx * 0.007;
                    camPitch = Math.max(0.28, Math.min(1.22, camPitch + dy * 0.006));
                } else if (dragMode === 'pan') {
                    focusedDriverIdx = -1;
                    const spd = camDist * 0.0018;
                    const cosY = Math.cos(camYaw), sinY = Math.sin(camYaw);
                    camTargetGoal.x += (-dx * cosY - dy * sinY) * spd;
                    camTargetGoal.z += (dx * sinY - dy * cosY) * spd;
                    camTargetGoal.x = Math.max(-42, Math.min(42, camTargetGoal.x));
                    camTargetGoal.z = Math.max(-42, Math.min(42, camTargetGoal.z));
                }
            });
            function releaseWrPtr(e) {
                wrPtrs.delete(e.pointerId);
                if (wrPtrs.size < 2) wrPinchDist = 0;
                if (wrPtrs.size === 0) dragMode = null;
            }
            wrap.addEventListener('pointerup', releaseWrPtr);
            wrap.addEventListener('pointercancel', releaseWrPtr);
            window.addEventListener('pointerup', releaseWrPtr);
            wrap.addEventListener('wheel', e => {
                if (lockedView) return;
                e.preventDefault();
                camDistGoal = Math.max(12, Math.min(72, camDistGoal + e.deltaY * 0.035));
            }, { passive: false });

            // Dramatic, High-Contrast Time-of-Day Presets (晨 / 午 / 昏 / 夜)
            const TIME_MODES = {
                morning: {
                    bg: 0xf4b698, fog: 0xf0be9f, fogD: 0.0028, sea: 0x2c8da6,
                    sun: 0xffd199, sunI: 1.55, sunPos: [38, 18, 22],
                    hemiSky: 0xffe4cc, hemiGnd: 0x4b7c8a, hemiI: 0.78, rim: 0xffc6a8,
                    exp: 1.04, glow: 0.45, lamp: 0.25, beam: 0.06, truckBeam: 0.0, stars: 0.0
                },
                noon: {
                    bg: 0x4ca9b8, fog: 0x5eb4c2, fogD: 0.0024, sea: 0x248ea3,
                    sun: 0xfff2d6, sunI: 1.62, sunPos: [28, 44, 24],
                    hemiSky: 0xfff8eb, hemiGnd: 0x367d8c, hemiI: 0.85, rim: 0x88dce8,
                    exp: 1.05, glow: 0.2, lamp: 0.0, beam: 0.0, truckBeam: 0.0, stars: 0.0
                },
                sunset: {
                    bg: 0xc25438, fog: 0xc96242, fogD: 0.0032, sea: 0x294d66,
                    sun: 0xff7b3b, sunI: 1.75, sunPos: [-34, 12, 18],
                    hemiSky: 0xffa87a, hemiGnd: 0x2f3b52, hemiI: 0.62, rim: 0xff9d66,
                    exp: 1.0, glow: 1.35, lamp: 1.25, beam: 0.24, truckBeam: 0.22, stars: 0.35
                },
                night: {
                    bg: 0x091526, fog: 0x0d1f36, fogD: 0.0035, sea: 0x0b2238,
                    sun: 0x6ea4e8, sunI: 0.45, sunPos: [-20, 30, -16],
                    hemiSky: 0x203b63, hemiGnd: 0x0b1a2e, hemiI: 0.36, rim: 0x3b6ea5,
                    exp: 0.92, glow: 2.4, lamp: 2.3, beam: 0.38, truckBeam: 0.32, stars: 0.95
                }
            };
            function getAutoTimeMode() {
                const h = new Date().getHours();
                if (h < 11) return 'morning';
                if (h < 14) return 'noon';
                if (h < 16) return 'sunset';
                return 'night';
            }
            let currentTimeMode = getAutoTimeMode();

            function applyTimeMode(mode) {
                currentTimeMode = mode;
                const p = TIME_MODES[mode] || TIME_MODES.noon;
                scene.background.setHex(p.bg);
                scene.fog.color.setHex(p.fog);
                scene.fog.density = p.fogD;
                seaMat.color.setHex(p.sea);
                sunLight.color.setHex(p.sun);
                sunLight.intensity = p.sunI;
                sunLight.position.set(p.sunPos[0], p.sunPos[1], p.sunPos[2]);
                hemiLight.color.setHex(p.hemiSky);
                hemiLight.groundColor.setHex(p.hemiGnd);
                hemiLight.intensity = p.hemiI;
                rimLight.color.setHex(p.rim);
                renderer.toneMappingExposure = p.exp;
                M.warmGlow.emissiveIntensity = p.glow;
                M.lampGlow.emissiveIntensity = p.lamp;
                starMat.opacity = p.stars;
                if (anim.beam) anim.beam.mat.opacity = p.beam;
                anim.truckBeams.forEach(m => { m.opacity = p.truckBeam; });
                document.querySelectorAll('[data-wrtime]').forEach(b => b.classList.toggle('active', b.getAttribute('data-wrtime') === mode));
            }

            function resize() {
                const w = wrap.clientWidth, h = wrap.clientHeight;
                if (!w || !h) return;
                renderer.setSize(w, h, false);
                camera.aspect = w / h;
                camera.updateProjectionMatrix();
            }
            window.addEventListener('resize', resize);

            window.WarRoom3D = {
                sync: function (tasks, vehs, positions) { buildSceneFromData(tasks, vehs, positions); resize(); },
                resize: resize,
                focusAll: function () {
                    focusedDriverIdx = -1;
                    camTargetGoal.set(0, 0.6, 0);
                    camDistGoal = 36;
                    camPitch = 0.62;
                    document.querySelectorAll('#wr3dDriverTabs button').forEach(b => b.classList.toggle('active', b.getAttribute('data-drv') === '-1'));
                },
                focusDriver: function (idx) {
                    focusedDriverIdx = idx;
                    camDistGoal = 19;
                    document.querySelectorAll('#wr3dDriverTabs button').forEach(b => b.classList.toggle('active', Number(b.getAttribute('data-drv')) === idx));
                },
                toggleLock: function () {
                    lockedView = !lockedView;
                    const lb = document.getElementById('wr3dLockBtn');
                    if (lb) {
                        lb.classList.toggle('teal-active', lockedView);
                        lb.textContent = lockedView ? '已鎖定' : '鎖定視角';
                    }
                },
                setTime: applyTimeMode
            };

            buildSceneFromData([], [], []);
            resize();

            const clock = new THREE.Clock();
            const tmpV = new THREE.Vector3();
            function loop() {
                requestAnimationFrame(loop);
                if (wrap.style.display === 'none' || wrap.clientWidth === 0) return;
                const dt = Math.min(clock.getDelta(), 0.05);
                const t = clock.elapsedTime;

                activeTrucks.forEach((tr, idx) => {
                    if (tr.allDone) {
                        // 全數送達後，乖乖停回總部港灣！
                        const px = Math.cos(tr.parkAngle) * 2.55;
                        const pz = Math.sin(tr.parkAngle) * 2.55;
                        tr.group.position.set(px, 0.80, pz);
                        tr.group.rotation.y = Math.atan2(px, pz);
                        if (focusedDriverIdx === idx) camTargetGoal.set(px, 1.0, pz);
                    } else {
                        const u = Math.max(0.06, Math.min(0.95, tr.baseProg + Math.sin(t * 0.22 + tr.phase) * 0.04));
                        const pos = tr.curve.getPointAt(u);
                        const tan = tr.curve.getTangentAt(u);
                        tr.group.position.set(pos.x, pos.y + 0.06 + Math.abs(Math.sin(t * 8 + tr.phase)) * 0.025, pos.z);
                        tr.group.rotation.y = Math.atan2(tan.x, tan.z);
                        tr.wheels.forEach(w => { w.rotation.x += dt * 6.5; });
                        if (focusedDriverIdx === idx) camTargetGoal.set(pos.x, 1.0, pos.z);
                    }
                });

                // Airplane circling overhead + spinning propeller + contrail
                if (anim.plane) {
                    const pa = t * 0.34;
                    const pr = 22;
                    const px0 = Math.cos(pa) * pr, pz0 = Math.sin(pa) * pr;
                    const py0 = 10.5 + Math.sin(t * 1.1) * 0.8;
                    anim.plane.group.position.set(px0, py0, pz0);
                    anim.plane.group.rotation.y = -pa;
                    anim.plane.group.rotation.z = 0.24;
                    anim.plane.prop.rotation.z += dt * 28;
                    anim.plane.puffs.forEach((pf, pi) => {
                        const la = pa - (pi + 1) * 0.085;
                        pf.position.set(Math.cos(la) * pr, 10.5 + Math.sin(t * 1.1 - pi * 0.2) * 0.8, Math.sin(la) * pr);
                        pf.scale.setScalar(0.45 + pi * 0.14);
                        pf.material.opacity = Math.max(0.05, 0.42 - pi * 0.05);
                    });
                }

                // Cruising boats sailing forward!
                anim.cruisers.forEach(c => {
                    const a = t * c.speed + c.phase;
                    const x = Math.cos(a) * c.r, z = Math.sin(a) * c.r;
                    c.mesh.position.set(x, Math.sin(t * 2.2 + c.phase) * 0.06, z);
                    c.mesh.rotation.y = (c.speed > 0 ? -a : -a + Math.PI);
                    c.mesh.rotation.z = Math.sin(t * 1.6 + c.phase) * 0.06;
                    const ws = 0.85 + Math.sin(t * 4 + c.phase) * 0.25;
                    c.wake.scale.set(ws, ws, 1);
                });

                // Swimming sea turtles!
                anim.turtles.forEach(tu => {
                    const a = t * tu.speed + tu.phase;
                    tu.mesh.position.set(tu.cx + Math.cos(a) * tu.rad, -0.06 + Math.sin(t * 1.5 + tu.phase) * 0.05, tu.cz + Math.sin(a) * tu.rad);
                    tu.mesh.rotation.y = (tu.speed > 0 ? -a : -a + Math.PI);
                    tu.fins.forEach((f, fi) => { f.rotation.y = Math.sin(t * 5.2 + tu.phase + fi) * 0.4; });
                });

                // Flapping seagulls!
                anim.birds.forEach(bd => {
                    const a = t * bd.speed + bd.phase;
                    bd.group.position.set(Math.cos(a) * bd.rad, bd.y + Math.sin(t * 2 + bd.phase) * 0.4, Math.sin(a) * bd.rad);
                    bd.group.rotation.y = -a;
                    const flap = Math.sin(t * 9 + bd.phase) * 0.45;
                    bd.pL.rotation.z = flap; bd.pR.rotation.z = -flap;
                });

                // Flowing navigation pearls toward next stops
                anim.flowDots.forEach(fd => {
                    const u = fd.minU + ((t * 0.22 + fd.phase) % 1) * (1 - fd.minU);
                    const p = fd.curve.getPointAt(Math.min(0.99, u));
                    fd.mesh.position.set(p.x, 0.92, p.z);
                });

                // Celebratory balloons on delivered islands
                anim.balloons.forEach(b => {
                    b.mesh.position.y = b.baseY + Math.sin(t * 2.2 + b.phase) * 0.16;
                    b.mesh.rotation.z = Math.sin(t * 1.7 + b.phase) * 0.08;
                });

                anim.windmills.forEach(w => { w.hub.rotation.z -= dt * w.speed; });
                anim.cranes.forEach(c => { c.pivot.rotation.y = Math.sin(t * 0.45) * 0.65; });
                if (anim.beam) anim.beam.pivot.rotation.y += dt * 0.9;
                anim.clouds.forEach(c => { c.mesh.position.x += dt * c.speed; if (c.mesh.position.x > 52) c.mesh.position.x = -52; });
                anim.foam.forEach(f => { const s = 1 + Math.sin(t * 1.8 + f.phase) * 0.035; f.mesh.scale.set(s, s, 1); });
                anim.villagers.forEach(v => { v.mesh.position.y = v.baseY + Math.abs(Math.sin(t * 3.8 + v.phase)) * 0.14; });
                anim.beacons.forEach(b => {
                    b.gem.position.y = b.baseY + Math.sin(t * 2.8 + b.phase) * 0.28;
                    b.gem.rotation.y += dt * 2.2;
                    if (b.ring) { const rs = 1 + Math.sin(t * 3.5 + b.phase) * 0.1; b.ring.scale.set(rs, rs, 1); }
                });

                camTarget.lerp(camTargetGoal, 0.09);
                camDist += (camDistGoal - camDist) * 0.09;
                camera.position.set(
                    camTarget.x + Math.sin(camYaw) * Math.cos(camPitch) * camDist,
                    camTarget.y + Math.sin(camPitch) * camDist,
                    camTarget.z + Math.cos(camYaw) * Math.cos(camPitch) * camDist
                );
                camera.lookAt(camTarget);
                renderer.render(scene, camera);

                const w = wrap.clientWidth, h = wrap.clientHeight;
                labelNodes.forEach(n => {
                    tmpV.copy(n.pos).project(camera);
                    const vis = tmpV.z < 1 && tmpV.x > -1.08 && tmpV.x < 1.08 && tmpV.y > -1.08 && tmpV.y < 1.08;
                    n.el.style.opacity = vis ? '1' : '0';
                    n.el.style.pointerEvents = vis ? 'auto' : 'none';
                    if (vis) { n.el.style.left = ((tmpV.x * 0.5 + 0.5) * w) + 'px'; n.el.style.top = ((-tmpV.y * 0.5 + 0.5) * h) + 'px'; }
                });
                activeTrucks.forEach(tr => {
                    tmpV.copy(tr.group.position).add(new THREE.Vector3(0, 1.95, 0)).project(camera);
                    const vis = tmpV.z < 1;
                    tr.tagEl.style.opacity = vis ? '1' : '0';
                    if (vis) { tr.tagEl.style.left = ((tmpV.x * 0.5 + 0.5) * w) + 'px'; tr.tagEl.style.top = ((-tmpV.y * 0.5 + 0.5) * h) + 'px'; }
                });
            }
            if (typeof allTasks !== 'undefined' && allTasks.length) {
                try { buildSceneFromData(allTasks, vehicles, carPositions); resize(); } catch (e) { }
            }
            loop();
            } // end initWarRoom3D

            window.__startWarRoom3DIfNeeded = function () {
                if (window.__wr3dInited) return;
                initWarRoom3D();
            };
            if (window._warRoomMapMode === '3d') {
                if (typeof requestIdleCallback === 'function') requestIdleCallback(() => initWarRoom3D(), { timeout: 400 });
                else setTimeout(initWarRoom3D, 80);
            }
        })();
