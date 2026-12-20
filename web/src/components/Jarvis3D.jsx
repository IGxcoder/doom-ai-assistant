// DOOM 3D hologram — Doctor Doom inspired iron mask built procedurally with three.js.
// Pulses / glows / speaks when `speaking` is true, listens when `listening` is true.
import React, { useRef, useMemo } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing';

const GREEN = new THREE.Color('#3dff8f');
const GREEN_HOT = new THREE.Color('#b8ffd6');
const STEEL = new THREE.Color('#5c8f79');
const STEEL_DARK = new THREE.Color('#163026');

function Mask({ audioRef, speakingRef, listeningRef }) {
  const group = useRef();
  const eyeMatL = useRef(); const eyeMatR = useRef();
  const coreMat = useRef(); const bodyMat = useRef();
  const ringRef = useRef(); const ring2Ref = useRef();
  const haloMat = useRef();

  const mats = useMemo(() => ({
    steel: new THREE.MeshStandardMaterial({ color: STEEL, metalness: 0.92, roughness: 0.28, flatShading: false, emissive: new THREE.Color('#0a2416'), emissiveIntensity: 0.55 }),
    dark: new THREE.MeshStandardMaterial({ color: STEEL_DARK, metalness: 0.85, roughness: 0.4 }),
    green: new THREE.MeshStandardMaterial({ color: GREEN, emissive: GREEN, emissiveIntensity: 2.2, toneMapped: false }),
    eye: new THREE.MeshStandardMaterial({ color: '#c9ffe0', emissive: '#3dff8f', emissiveIntensity: 4, toneMapped: false }),
    halo: new THREE.MeshBasicMaterial({ color: GREEN, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
  }), []);

  // geometry pieces
  const geo = useMemo(() => ({
    head: new THREE.SphereGeometry(1.05, 48, 48),
    jaw: new THREE.CylinderGeometry(0.62, 0.52, 0.62, 40),
    chin: new THREE.SphereGeometry(0.42, 32, 24),
    brow: new THREE.BoxGeometry(1.28, 0.16, 0.5),
    browPlateL: new THREE.BoxGeometry(0.62, 0.2, 0.42),
    eyeSocket: new THREE.BoxGeometry(0.36, 0.11, 0.12),
    eye: new THREE.BoxGeometry(0.27, 0.048, 0.06),
    cheek: new THREE.BoxGeometry(0.34, 0.62, 0.5),
    nose: new THREE.BoxGeometry(0.14, 0.52, 0.34),
    vent: new THREE.BoxGeometry(0.075, 0.22, 0.1),
    rivet: new THREE.SphereGeometry(0.045, 12, 12),
    hood: new THREE.TorusGeometry(1.5, 0.11, 24, 96),
    ring: new THREE.TorusGeometry(1.75, 0.025, 16, 128),
    ring2: new THREE.TorusGeometry(2.05, 0.018, 16, 160),
    core: new THREE.IcosahedronGeometry(0.12, 1),
    halo: new THREE.RingGeometry(1.6, 2.5, 64),
    plate: new THREE.CylinderGeometry(0.6, 0.68, 0.06, 48),
    antenna: new THREE.CylinderGeometry(0.03, 0.03, 0.5, 12)
  }), []);

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    const sp = speakingRef.current ? 1 : 0; const li = listeningRef.current ? 1 : 0;
    const lvl = Math.min(1, (audioRef.current || 0) * 1.6);

    if (group.current) {
      // gentle idle float + slow sway; more energetic when speaking
      group.current.position.y = Math.sin(t * 0.9) * 0.06;
      group.current.rotation.y = Math.sin(t * 0.35) * (0.32 + li * 0.12) + (sp ? Math.sin(t * 4.2) * 0.03 * lvl : 0);
      group.current.rotation.x = Math.sin(t * 0.5) * 0.05;
      const s = 1 + sp * (0.025 * lvl + 0.01 * Math.sin(t * 14)) + li * 0.01 * Math.sin(t * 3);
      group.current.scale.setScalar(s);
    }
    const pulse = 1 + Math.sin(t * 2.4) * 0.12 + sp * (lvl * 0.9 + 0.15 * Math.sin(t * 18)) + li * 0.25;
    if (eyeMatL.current) { eyeMatL.current.emissiveIntensity = 3 + pulse * 1.6; }
    if (eyeMatR.current) { eyeMatR.current.emissiveIntensity = 3 + pulse * 1.6; }
    if (haloMat.current) { haloMat.current.opacity = 0.08 + sp * lvl * 0.2 + li * 0.08; }
    if (ringRef.current) { ringRef.current.rotation.z += dt * (0.25 + sp * lvl * 1.6 + li * 0.6); ringRef.current.rotation.x = Math.PI / 2 + Math.sin(t * 0.6) * 0.25; }
    if (ring2Ref.current) { ring2Ref.current.rotation.z -= dt * (0.15 + sp * 0.5); ring2Ref.current.rotation.y = t * 0.3; }
    if (coreMat.current) { coreMat.current.emissiveIntensity = 1.5 + pulse * 1.5 + sp * lvl * 3; }
  });

  const rivets = [[0.56, 0.38, 0.75], [-0.56, 0.38, 0.75], [0.62, 0.02, 0.72], [-0.62, 0.02, 0.72], [0.34, 0.66, 0.68], [-0.34, 0.66, 0.68], [0, 0.55, 0.86]];

  return (
    <group ref={group} position={[0, -0.05, 0]}>
      {/* head */}
      <mesh geometry={geo.head} material={mats.steel} position={[0, 0.05, -0.12]} scale={[0.92, 1.08, 0.9]} />
      {/* jaw */}
      <mesh geometry={geo.jaw} material={mats.steel} position={[0, -0.62, 0.02]} />
      <mesh geometry={geo.chin} material={mats.steel} position={[0, -0.95, 0.12]} scale={[1, 0.85, 0.9]} />
      {/* brow */}
      <mesh geometry={geo.brow} material={mats.dark} position={[0, 0.33, 0.62]} rotation={[0.12, 0, 0]} />
      <mesh geometry={geo.browPlateL} material={mats.steel} position={[0.34, 0.45, 0.58]} rotation={[0.1, 0, -0.26]} />
      <mesh geometry={geo.browPlateL} material={mats.steel} position={[-0.34, 0.45, 0.58]} rotation={[0.1, 0, 0.26]} />
      {/* eye sockets + glowing eyes */}
      <mesh geometry={geo.eyeSocket} material={mats.dark} position={[0.33, 0.19, 0.84]} rotation={[0, -0.12, -0.32]} scale={[1, 1.15, 1]} />
      <mesh geometry={geo.eyeSocket} material={mats.dark} position={[-0.33, 0.19, 0.84]} rotation={[0, 0.12, 0.32]} scale={[1, 1.15, 1]} />
      <mesh geometry={geo.eye} material={mats.eye} position={[0.33, 0.2, 0.9]} rotation={[0, -0.12, -0.32]}>
        <meshStandardMaterial ref={eyeMatL} color="#d9ffe8" emissive="#3dff8f" emissiveIntensity={4} toneMapped={false} />
      </mesh>
      <mesh geometry={geo.eye} material={mats.eye} position={[-0.33, 0.2, 0.9]} rotation={[0, 0.12, 0.32]}>
        <meshStandardMaterial ref={eyeMatR} color="#d9ffe8" emissive="#3dff8f" emissiveIntensity={4} toneMapped={false} />
      </mesh>
      {/* cheeks */}
      <mesh geometry={geo.cheek} material={mats.steel} position={[0.52, -0.28, 0.5]} rotation={[0, -0.35, 0.05]} />
      <mesh geometry={geo.cheek} material={mats.steel} position={[-0.52, -0.28, 0.5]} rotation={[0, 0.35, -0.05]} />
      {/* nose bridge */}
      <mesh geometry={geo.nose} material={mats.steel} position={[0, -0.06, 0.9]} rotation={[0.12, 0, 0]} />
      {/* mouth grille vents */}
      {[0, 0.14, -0.14, 0.28, -0.28].map((x, i) => (
        <mesh key={i} geometry={geo.vent} material={mats.dark} position={[x, -0.72, 0.76 + Math.abs(x) * -0.18]} rotation={[0.25, 0, x * 0.4]} />
      ))}
      {/* rivets */}
      {rivets.map(([x, y, z], i) => <mesh key={i} geometry={geo.rivet} material={mats.steel} position={[x, y, z - Math.abs(x) * 0.25]} />)}
      {/* hood / collar */}
      <mesh geometry={geo.hood} material={mats.dark} position={[0, 0.15, -0.55]} rotation={[0.35, 0, 0]} />
      {/* energy core below */}
      <mesh geometry={geo.core} position={[0, -1.55, 0.25]}>
        <meshStandardMaterial ref={coreMat} color={GREEN} emissive={GREEN} emissiveIntensity={2} toneMapped={false} />
      </mesh>
      {/* floating tech plates */}
      <mesh geometry={geo.plate} material={mats.dark} position={[1.5, -0.4, -0.3]} rotation={[0.6, 0.2, 0.3]} />
      <mesh geometry={geo.plate} material={mats.dark} position={[-1.5, 0.5, -0.3]} rotation={[0.5, -0.2, -0.3]} />
      {/* orbit rings */}
      <mesh ref={ringRef} geometry={geo.ring} position={[0, 0.1, 0]}>
        <meshBasicMaterial color={GREEN} transparent opacity={0.7} toneMapped={false} blending={THREE.AdditiveBlending} />
      </mesh>
      <mesh ref={ring2Ref} geometry={geo.ring2} position={[0, 0.1, 0]}>
        <meshBasicMaterial color="#1d8a52" transparent opacity={0.5} toneMapped={false} blending={THREE.AdditiveBlending} />
      </mesh>
      {/* halo glow plane behind */}
      <mesh geometry={geo.halo} position={[0, 0.1, -1.1]}>
        <meshBasicMaterial ref={haloMat} color={GREEN} transparent opacity={0.12} side={THREE.DoubleSide} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
    </group>
  );
}

function Particles({ speakingRef }) {
  const ref = useRef();
  const count = 220;
  const positions = useMemo(() => { const a = new Float32Array(count * 3); for (let i = 0; i < count; i++) { const r = 2.2 + Math.random() * 3.2; const th = Math.random() * Math.PI * 2; const ph = Math.acos(2 * Math.random() - 1); a[i * 3] = r * Math.sin(ph) * Math.cos(th); a[i * 3 + 1] = r * Math.cos(ph) * 0.8; a[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th) - 1; } return a; }, []);
  useFrame((state, dt) => { if (ref.current) { ref.current.rotation.y += dt * 0.04; ref.current.rotation.x = Math.sin(state.clock.elapsedTime * 0.2) * 0.1; } });
  return (
    <points ref={ref}>
      <bufferGeometry><bufferAttribute attach="attributes-position" count={count} array={positions} itemSize={3} /></bufferGeometry>
      <pointsMaterial color={GREEN} size={0.035} transparent opacity={0.75} blending={THREE.AdditiveBlending} depthWrite={false} sizeAttenuation />
    </points>
  );
}

function Scene({ audioRef, speakingRef, listeningRef }) {
  return (
    <>
      <ambientLight intensity={0.35} color="#6fffae" />
      <directionalLight position={[3, 5, 6]} intensity={2.2} color="#eafff2" />
      <pointLight position={[-4, -1, 3]} intensity={30} color={GREEN} distance={12} />
      <pointLight position={[4, 3, -2]} intensity={18} color="#0dff7a" distance={12} />
      <Mask audioRef={audioRef} speakingRef={speakingRef} listeningRef={listeningRef} />
      <Particles speakingRef={speakingRef} />
      <EffectComposer multisampling={0}>
        <Bloom intensity={1.15} luminanceThreshold={0.28} luminanceSmoothing={0.5} mipmapBlur />
        <Vignette eskil={false} offset={0.18} darkness={0.82} />
      </EffectComposer>
    </>
  );
}

export default function Jarvis3D({ speaking = false, listening = false, audioLevelRef, className = '', style }) {
  const speakingRef = useRef(speaking); speakingRef.current = speaking;
  const listeningRef = useRef(listening); listeningRef.current = listening;
  const level = audioLevelRef || useRef(0);
  return (
    <div className={className} style={{ position: 'absolute', inset: 0, ...style }}>
      <Canvas camera={{ position: [0, 0.15, 5.3], fov: 42 }} dpr={[1, 1.75]} gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }} onCreated={({ gl }) => { gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.1; }}>
        <Scene audioRef={level} speakingRef={speakingRef} listeningRef={listeningRef} />
      </Canvas>
    </div>
  );
}
