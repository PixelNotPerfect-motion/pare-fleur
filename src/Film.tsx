import React from 'react';
import { AbsoluteFill, Audio, staticFile, useVideoConfig } from 'remotion';
import { ThreeCanvas } from '@remotion/three';
import * as THREE from 'three';
import { Scene } from './Scene';
import { Captions } from './Captions';

export const Film: React.FC = () => {
  const { width, height } = useVideoConfig();
  return (
    <AbsoluteFill style={{ backgroundColor: '#2a1d1a' }}>
      <ThreeCanvas
        width={width}
        height={height}
        shadows="soft"
        dpr={1}
        gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05, preserveDrawingBuffer: true }}
        camera={{ fov: 30, near: 0.05, far: 80, position: [0, 1.2, 6] }}
      >
        <Scene />
      </ThreeCanvas>
      <Captions />
      <Audio src={staticFile('cactus_audio.wav')} />
    </AbsoluteFill>
  );
};
