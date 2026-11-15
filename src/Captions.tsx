import React from 'react';
import { AbsoluteFill, continueRender, delayRender, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import '@fontsource/outfit/300.css';
import '@fontsource/outfit/400.css';
import T from './timeline.json';

type Cap = { from: number; to: number; text: string; tone?: 'sad' | 'love' | 'end' };

const CAPS: Cap[] = [
  ...T.petals.map((p, i) => {
    const next = T.petals[i + 1];
    const to = i === T.petals.length - 1 ? 434 : Math.min(p.plant + 4, next ? next.pick + 6 : p.plant + 4);
    return {
      from: p.pick + 7,
      to,
      text: p.word,
      tone: p.word === 'pas du tout' ? ('sad' as const) : p.word.startsWith('à la folie') ? ('love' as const) : undefined,
    };
  }),
  { from: T.p4.oups, to: T.duration, text: 'That’s life', tone: 'end' as const },
];

export const Captions: React.FC = () => {
  const f = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const [handle] = React.useState(() => delayRender('police'));
  React.useEffect(() => {
    document.fonts
      .load('300 40px "Outfit"', 'àé’')
      .then(() => continueRender(handle))
      .catch(() => continueRender(handle));
  }, [handle]);
  const base = Math.min(width, height);
  const cap = CAPS.find((c) => f >= c.from && f < c.to);
  if (!cap) return null;
  const t = f - cap.from;
  const life = cap.to - cap.from;
  const opacity = interpolate(t, [0, 4, life - 4, life], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const rise = interpolate(t, [0, 6], [12, 0], { extrapolateRight: 'clamp' });
  const shake = cap.tone === 'sad' ? Math.sin(f * 2.4) * base * 0.003 : 0;
  const scale = cap.tone === 'love' ? 1 + 0.06 * Math.sin(t * 0.5) : 1;
  const color = cap.tone === 'sad' ? '#34405e' : cap.tone === 'love' ? '#b3124f' : '#4a2219';
  return (
    <AbsoluteFill
      style={{
        justifyContent: 'flex-start',
        alignItems: 'center',
        paddingTop: height * 0.06,
        paddingBottom: height * 0.09,
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          fontFamily: '"Outfit", "Helvetica Neue", Arial, sans-serif',
          fontWeight: cap.tone === 'end' ? 400 : 300,
          fontSize: base * (cap.tone === 'end' ? 0.07 : 0.06),
          letterSpacing: '0.03em',
          color,
          opacity,
          transform: `translate(${shake}px, ${rise}px) scale(${scale})`,
          textShadow: '0 0 14px rgba(255,246,232,0.95), 0 0 4px rgba(255,246,232,0.9)',
          whiteSpace: 'nowrap',
        }}
      >
        {cap.text}
        {cap.tone === 'love' ? ' ♥' : ''}
      </div>
    </AbsoluteFill>
  );
};
