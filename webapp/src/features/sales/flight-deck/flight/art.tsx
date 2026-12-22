// Copyright (c) 2026 WSO2 LLC. (https://www.wso2.com).
//
// WSO2 LLC. licenses this file to you under the Apache License,
// Version 2.0 (the "License"); you may not use this file except
// in compliance with the License.
// You may obtain a copy of the License at
//
// http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing,
// software distributed under the License is distributed on an
// "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
// KIND, either express or implied.  See the License for the
// specific language governing permissions and limitations
// under the License.


import { useId, useState } from "react";
import { Box, keyframes } from "@wso2/oxygen-ui";
import { SCENE_PHOTOS } from "./scenePhotos";

// Scenes are decorative (aria-hidden) and their motion is off for reduced motion.
// A scene with a photo in public/flight-deck/scenes/ shows it instead; the SVG stays the fallback.

const REDUCED = "@media (prefers-reduced-motion: reduce)";

export const FLIGHT = {
  night: "#070D1C",
  navy: "#0D1A33",
  steel: "#1C2C4A",
  dusk: "#3B2A5C",
  burner: "#FF7300",
  flare: "#FF4D00",
  sun: "#FFB547",
  hud: "#38BDF8",
  hudSoft: "#7DD3FC",
  deck: "#2A3242",
} as const;

export type Accent = "orange" | "indigo" | "teal" | "violet" | "rose" | "sky";
export const ACCENT: Record<Accent, [string, string]> = {
  orange: [FLIGHT.burner, FLIGHT.sun],
  indigo: ["#6366F1", "#A5B4FC"],
  teal: ["#14B8A6", "#5EEAD4"],
  violet: ["#8B5CF6", "#C4B5FD"],
  rose: ["#F43F5E", "#FDA4AF"],
  sky: ["#0EA5E9", "#7DD3FC"],
};

const SCENE_VARS = {
  "--sky-top": "light-dark(#BFDDF7, #070D1C)",
  "--sky-mid": "light-dark(#8CC3EE, #0D1A33)",
  "--sky-low": "light-dark(#DCEBF7, #1C2C4A)",
  "--dusk-mid": "light-dark(#A9B8E6, #3B2A5C)",
  "--sea-top": "light-dark(#4F96C6, #1C2C4A)",
  "--sea-bot": "light-dark(#235F8A, #070D1C)",
  "--ink": "light-dark(#243447, #0A1222)",
  "--jet": "light-dark(#4B5563, #F8FAFC)",
  "--jet-shade": "light-dark(#334155, #CBD5E1)",
  "--jet-far": "light-dark(#6B7280, #CBD5E1)",
  "--canopy": "light-dark(#0F172A, #0B1220)",
  "--star": "light-dark(transparent, #ffffff)",
  "--cloud": "light-dark(rgba(255,255,255,.75), rgba(255,255,255,.09))",
  "--deck": "light-dark(#6B7280, #2A3242)",
  "--deck-bg": "light-dark(#CBD5E1, #070D1C)",
  "--scope": "light-dark(#DCEFFB, #070D1C)",
  "--scope-line": "light-dark(#0284C7, #38BDF8)",
  "--trail": "light-dark(#ffffff, #ffffff)",
} as const;

export const JET_PATH =
  "M50 3 L53.2 17 L54.4 33 L59 39 L91 57 L91 63.5 L58.6 59.5 L57.6 73 L70.5 85 L70.5 90.5 L55.4 88 L52.4 95 L47.6 95 L44.6 88 L29.5 90.5 L29.5 85 L42.4 73 L41.4 59.5 L9 63.5 L9 57 L41 39 L45.6 33 L46.8 17 Z";

export type Airframe = "twin" | "delta";

/** A fighter from above, nose up, in a 100×100 box. `burner` lights the nozzles; `vapour` adds the cone over the wings in a hard pull. */
export function Jet({ x, y, size, angle = 0, fill = "var(--jet)", shade = "var(--jet-shade)", opacity = 1, burner, vapour, frame = "twin" }: { x: number; y: number; size: number; angle?: number; fill?: string; shade?: string; opacity?: number; burner?: string; vapour?: boolean; frame?: Airframe }) {
  const s = size / 100;
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle}) scale(${s}) translate(-50 -50)`} opacity={opacity}>
      {burner && (
        <g className="jet-burner" style={{ transformBox: "fill-box", transformOrigin: "center top" }}>
          <ellipse cx="46" cy="100" rx="3.2" ry="9" fill={burner} opacity="0.95" />
          <ellipse cx="54" cy="100" rx="3.2" ry="9" fill={burner} opacity="0.95" />
          <ellipse cx="46" cy="104" rx="1.6" ry="12" fill="#fff" opacity="0.5" />
          <ellipse cx="54" cy="104" rx="1.6" ry="12" fill="#fff" opacity="0.5" />
        </g>
      )}
      {frame === "twin" ? (
        <>
          <path d="M44 40 L10 64 L10 70 L43 63 Z" fill={shade} />
          <path d="M56 40 L90 64 L90 70 L57 63 Z" fill={fill} />
          <path d="M45 76 L28 88 L28 92 L45 86 Z" fill={shade} />
          <path d="M55 76 L72 88 L72 92 L55 86 Z" fill={fill} />
          <path d="M42 70 L39 90 L41.5 90 L44.5 70 Z" fill={shade} />
          <path d="M58 70 L61 90 L58.5 90 L55.5 70 Z" fill={shade} />
          <path d="M41 36 L41 56 L45 56 L45 36 Z" fill={shade} />
          <path d="M55 36 L55 56 L59 56 L59 36 Z" fill={shade} />
          <path d="M50 2 C53 10 54.5 20 55 32 L56 60 L55 92 L50 96 L45 92 L44 60 L45 32 C45.5 20 47 10 50 2 Z" fill={fill} />
          <path d="M50 2 C53 10 54.5 20 55 32 L56 60 L55 92 L50 96 L50 2 Z" fill={shade} opacity="0.55" />
          <ellipse cx="50" cy="26" rx="3" ry="8" fill="var(--canopy)" />
          <ellipse cx="49" cy="23" rx="0.9" ry="3.5" fill="#fff" opacity="0.55" />
          <circle cx="46.5" cy="93" r="1.8" fill="var(--canopy)" />
          <circle cx="53.5" cy="93" r="1.8" fill="var(--canopy)" />
        </>
      ) : (
        <>
          <path d="M47 30 L8 78 L8 84 L46 72 Z" fill={shade} />
          <path d="M53 30 L92 78 L92 84 L54 72 Z" fill={fill} />
          <path d="M45 34 L34 40 L34 43 L45 41 Z" fill={shade} />
          <path d="M55 34 L66 40 L66 43 L55 41 Z" fill={fill} />
          <path d="M50 66 L47.5 90 L52.5 90 Z" fill={shade} />
          <path d="M50 2 C53.5 12 55 24 55 36 L56 62 L54 94 L50 97 L46 94 L44 62 L45 36 C45 24 46.5 12 50 2 Z" fill={fill} />
          <path d="M50 2 C53.5 12 55 24 55 36 L56 62 L54 94 L50 97 L50 2 Z" fill={shade} opacity="0.55" />
          <ellipse cx="50" cy="24" rx="2.8" ry="7.5" fill="var(--canopy)" />
          <ellipse cx="49" cy="21" rx="0.9" ry="3" fill="#fff" opacity="0.55" />
          <circle cx="50" cy="94" r="2.2" fill="var(--canopy)" />
        </>
      )}
      {vapour && (
        <g opacity="0.35" fill="#fff">
          <ellipse cx="30" cy="54" rx="16" ry="6" />
          <ellipse cx="70" cy="54" rx="16" ry="6" />
        </g>
      )}
    </g>
  );
}

function Carrier({ x, y, width, fill = "var(--ink)" }: { x: number; y: number; width: number; fill?: string }) {
  const s = width / 200;
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} fill={fill}>
      <path d="M0 0 L200 0 L197 4 L188 18 L16 18 L5 6 Z" />
      <path d="M0 0 h200 v1.5 H0 Z" fill="#fff" opacity="0.18" />
      <rect x="126" y="-16" width="18" height="16" rx="1" />
      <rect x="129" y="-24" width="11" height="8" />
      <rect x="131" y="-27" width="7" height="3" />
      <rect x="134.2" y="-38" width="1.6" height="14" />
      <rect x="129" y="-33" width="12" height="1.4" />
      <rect x="131" y="-36" width="8" height="1.2" />
      <path d="M135 -41 l-4 2 h8 Z" />
      {[20, 50, 80, 110, 160, 185].map((px) => <circle key={px} cx={px} cy="-1.5" r="0.9" fill={FLIGHT.sun} opacity="0.8" />)}
      <Jet x={58} y={-4} size={10} angle={90} fill={fill} shade={fill} />
      <Jet x={82} y={-4} size={10} angle={90} fill={fill} shade={fill} />
      <Jet x={104} y={-4} size={10} angle={95} fill={fill} shade={fill} />
    </g>
  );
}

function Clouds({ id, y = 120, drift }: { id: string; y?: number; drift?: boolean }) {
  return (
    <g filter={`url(#${id}-blur)`} style={{ fill: "var(--cloud)" }} className={drift ? "drift-slow" : undefined}>
      <ellipse cx="80" cy={y} rx="70" ry="12" />
      <ellipse cx="120" cy={y - 8} rx="40" ry="10" />
      <ellipse cx="330" cy={y + 24} rx="90" ry="12" />
      <ellipse cx="290" cy={y + 16} rx="45" ry="9" />
    </g>
  );
}

const drift = keyframes`
  from { transform: translate(0, 0); }
  to   { transform: translate(-14px, 6px); }
`;
const driftSlow = keyframes`
  from { transform: translate(0, 0); }
  to   { transform: translate(18px, 0); }
`;
const sweep = keyframes`
  from { transform: rotate(0deg); }
  to   { transform: rotate(360deg); }
`;
const draw = keyframes`
  from { stroke-dashoffset: 600; }
  to   { stroke-dashoffset: 0; }
`;
const flicker = keyframes`
  0%, 100% { opacity: .85; }
  50%      { opacity: 1; }
`;

export type Scene = "sunset" | "formation" | "radar" | "deck" | "hud" | "climb" | "launch" | "break" | "choreo";
/** The flight pictures a card or page is given automatically. The Choreo Labs picture is never one of them; an admin chooses it. */
export const SCENES: Scene[] = ["sunset", "formation", "radar", "deck", "hud", "climb", "launch", "break"];
/** Every picture an admin can choose from the image library. */
export const PICKABLE_SCENES: Scene[] = [...SCENES, "choreo"];
export const SCENE_NAME: Record<Scene, string> = { sunset: "Carrier at sunset", formation: "Formation", radar: "Night approach", deck: "Flight deck", hud: "Heads-up display", climb: "Deck crew", launch: "Launch signal", break: "Team celebration", choreo: "Choreo Labs" };

function hash(key: string) {
  let h = 0;
  for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

export function sceneFor(key: string): Scene {
  return SCENES[hash(key) % SCENES.length];
}

/**
 * A full-bleed scene. `motion` lets jets drift, clouds pass and the radar sweep (off with reduced motion);
 * `burnerHot` brightens the afterburner; `pick` chooses between a scene's photo variants.
 */
/** The Choreo Labs logo and the Flight Deck label on a black background. Any size: it is drawn, not a photo. */
function ChoreoScene({ height }: { height: number | string }) {
  return (
    <Box aria-hidden sx={{ position: "absolute", inset: 0, height, bgcolor: "#000", containerType: "size", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
      {/* The spacing is on the children: a container unit on the scene itself would be measured against its parent, not the scene. */}
      <Box component="img" src={`${import.meta.env.BASE_URL}flight-deck/wingman/choreo-labs-logo.png`} alt="" sx={{ width: "52cqw", maxWidth: 260, height: "auto", display: "block", mb: "2cqh" }} />
      <Box component="span" sx={{ color: "#fff", fontWeight: 600, fontSize: "clamp(7px, 7cqw, 20px)", lineHeight: 1, mt: "2cqh" }}>Flight Deck</Box>
    </Box>
  );
}

export function FlightScene({ scene, accent = "orange", motion = false, height = "100%", pick }: { scene: Scene; accent?: Accent; motion?: boolean; height?: number | string; pick?: string }) {
  const id = useId().replace(/:/g, "");
  if (scene === "choreo") return <ChoreoScene height={height} />;
  const [a, b] = ACCENT[accent];
  const photos = SCENE_PHOTOS[scene];
  // Keyed by the photo, so a card shown another picture starts again from the blurred copy.
  if (photos?.length) return <ScenePhoto key={photos[pick ? hash(pick) % photos.length : 0]} name={photos[pick ? hash(pick) % photos.length : 0]} tint={accent === "orange" ? undefined : a} motion={motion} height={height} />;
  const moving = motion
    ? {
        "& .drift": { animation: `${drift} 6s ease-in-out infinite alternate` },
        "& .drift-slow": { animation: `${driftSlow} 24s ease-in-out infinite alternate` },
        "& .sweep": { transformOrigin: "200px 130px", animation: `${sweep} 5s linear infinite` },
        "& .trail": { strokeDasharray: 600, animation: `${draw} 1.6s cubic-bezier(.2,.7,.2,1) both` },
        "& .burner": { animation: `${flicker} 1.1s ease-in-out infinite` },
        [REDUCED]: { "& .drift, & .drift-slow, & .sweep, & .burner": { animation: "none" }, "& .trail": { animation: "none", strokeDasharray: "none" } },
      }
    : {};
  return (
    <Box aria-hidden sx={{ position: "absolute", inset: 0, height, overflow: "hidden", ...SCENE_VARS, ...moving }}>
      <svg viewBox="0 0 400 240" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" style={{ display: "block" }}>
        <defs>
          <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: "var(--sky-top)" }} />
            <stop offset="0.55" style={{ stopColor: scene === "sunset" ? "var(--dusk-mid)" : "var(--sky-mid)" }} />
            <stop offset="1" style={{ stopColor: scene === "sunset" ? a : "var(--sky-low)" }} />
          </linearGradient>
          <radialGradient id={`${id}-sun`}>
            <stop offset="0" stopColor={b} />
            <stop offset="0.35" stopColor={a} stopOpacity="0.85" />
            <stop offset="1" stopColor={a} stopOpacity="0" />
          </radialGradient>
          <linearGradient id={`${id}-trail`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" style={{ stopColor: "var(--trail)" }} stopOpacity="0" />
            <stop offset="1" style={{ stopColor: "var(--trail)" }} stopOpacity="0.6" />
          </linearGradient>
          <linearGradient id={`${id}-sea`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: "var(--sea-top)" }} />
            <stop offset="1" style={{ stopColor: "var(--sea-bot)" }} />
          </linearGradient>
          <radialGradient id={`${id}-glow`}>
            <stop offset="0" stopColor={a} stopOpacity="0.55" />
            <stop offset="1" stopColor={a} stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`${id}-deckglow`}>
            <stop offset="0" stopColor={a} stopOpacity="0.8" />
            <stop offset="1" stopColor={a} stopOpacity="0" />
          </radialGradient>
          <filter id={`${id}-blur`} x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="6" /></filter>
          <filter id={`${id}-soft`} x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2" /></filter>
        </defs>

        {scene === "deck" ? (
          <>
            <rect width="400" height="240" style={{ fill: "var(--deck-bg)" }} />
            <path d="M-20 240 L120 -10 L420 -10 L420 240 Z" style={{ fill: "var(--deck)" }} />
            <path d="M40 240 L190 -10" stroke="#fff" strokeOpacity="0.5" strokeWidth="2" strokeDasharray="14 10" />
            <path d="M120 240 L260 -10" stroke={FLIGHT.sun} strokeOpacity="0.85" strokeWidth="2.5" />
            <path d="M200 240 L330 -10" stroke="#fff" strokeOpacity="0.35" strokeWidth="1.5" strokeDasharray="6 8" />
            <path d="M300 240 L300 -10" stroke={a} strokeOpacity="0.9" strokeWidth="3" />
            <text x="150" y="200" fontFamily="B612 Mono, monospace" fontSize="34" fill="#fff" opacity="0.22" transform="rotate(-60 150 200)">06</text>
            {[0, 1, 2, 3, 4, 5].map((k) => <circle key={k} cx={352 + (k % 2) * 30} cy={30 + k * 36} r="1.4" fill="#fff" opacity="0.5" />)}
            {[0, 1, 2, 3, 4, 5, 6, 7].map((k) => <circle key={k} cx={400 - 4} cy={10 + k * 30} r="1.6" fill={FLIGHT.sun} opacity="0.9" />)}
            <g filter={`url(#${id}-blur)`} fill="#fff" opacity="0.35">
              <ellipse cx="300" cy="190" rx="22" ry="40" />
              <ellipse cx="302" cy="225" rx="30" ry="24" />
            </g>
            <circle cx="300" cy="120" r="70" fill={`url(#${id}-deckglow)`} />
            <g className="drift">
              <Jet x={300} y={118} size={74} angle={0} burner={a} />
            </g>
            <Jet x={168} y={66} size={42} angle={-30} fill="var(--jet-far)" shade="var(--jet-shade)" opacity={0.8} frame="delta" />
          </>
        ) : scene === "radar" ? (
          <>
            <rect width="400" height="240" style={{ fill: "var(--scope)" }} />
            <g style={{ stroke: "var(--scope-line)" }} strokeOpacity="0.35" fill="none">
              {[30, 60, 90, 120, 150].map((r) => <circle key={r} cx="200" cy="130" r={r} />)}
              <path d="M200 -20 V280 M30 130 H370" />
              <path d="M80 10 L320 250 M320 10 L80 250" strokeOpacity="0.15" />
            </g>
            <g className="sweep">
              <path d="M200 130 L200 -20 A150 150 0 0 1 330 55 Z" style={{ fill: "var(--scope-line)" }} opacity="0.16" />
              <path d="M200 130 L330 55" style={{ stroke: "var(--scope-line)" }} strokeWidth="2" opacity="0.8" />
            </g>
            <circle cx="262" cy="84" r="4" fill={a} />
            <circle cx="262" cy="84" r="10" fill="none" stroke={a} strokeOpacity="0.6" />
            <text x="276" y="80" fontFamily="B612 Mono, monospace" fontSize="9" fill={a}>TGT 01</text>
            <circle cx="150" cy="170" r="3" style={{ fill: "var(--scope-line)" }} />
            <circle cx="236" cy="190" r="3" style={{ fill: "var(--scope-line)" }} opacity="0.7" />
            <Jet x={262} y={84} size={22} angle={45} />
          </>
        ) : scene === "hud" ? (
          <>
            <rect width="400" height="240" fill={`url(#${id}-sky)`} />
            <Clouds id={id} y={118} drift={motion} />
            <rect y="150" width="400" height="90" fill={`url(#${id}-sea)`} />
            <circle cx="290" cy="150" r="90" fill={`url(#${id}-sun)`} opacity="0.7" />
            <g style={{ stroke: "var(--scope-line)" }} strokeWidth="1.6" fill="none" opacity="0.9">
              <path d="M150 150 H250" strokeWidth="2" />
              {[-40, -20, 20, 40].map((d) => <path key={d} d={`M165 ${150 + d} h25 M210 ${150 + d} h25`} strokeDasharray={d > 0 ? "4 4" : undefined} />)}
              <circle cx="200" cy="150" r="7" />
              <path d="M200 130 v10 M200 160 v10 M180 150 h10 M210 150 h10" />
              <rect x="262" y="78" width="34" height="34" />
            </g>
            <g className="drift">
              <Jet x={279} y={95} size={24} angle={70} frame="delta" />
            </g>
          </>
        ) : scene === "launch" ? (
          <>
            <rect width="400" height="240" fill={`url(#${id}-sky)`} />
            {[[40, 30], [120, 18], [210, 40], [360, 22], [80, 70], [280, 64], [330, 100]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1" style={{ fill: "var(--star)" }} opacity="0.6" />)}
            <rect y="176" width="400" height="64" fill={`url(#${id}-sea)`} />
            <Carrier x={-30} y={176} width={360} />
            <ellipse cx="236" cy="172" rx="120" ry="26" fill={`url(#${id}-deckglow)`} />
            <g filter={`url(#${id}-blur)`} fill="#fff" opacity="0.3">
              <ellipse cx="190" cy="178" rx="60" ry="10" />
            </g>
            <g className="drift">
              <path className="trail" d="M120 190 C 180 182, 240 160, 300 120" stroke={a} strokeWidth="3" fill="none" opacity="0.7" filter={`url(#${id}-soft)`} />
              <Jet x={306} y={112} size={66} angle={58} burner={a} />
            </g>
            <ellipse className="burner" cx="266" cy="140" rx="30" ry="16" fill={`url(#${id}-deckglow)`} />
          </>
        ) : scene === "break" ? (
          <>
            <rect width="400" height="240" fill={`url(#${id}-sky)`} />
            <Clouds id={id} y={96} drift={motion} />
            <rect y="168" width="400" height="72" fill={`url(#${id}-sea)`} />
            {[176, 186, 198, 212, 228].map((y, i) => <path key={y} d={`M${20 + i * 30} ${y} h${140 + i * 20}`} stroke="#fff" strokeOpacity={0.18 - i * 0.03} strokeWidth="1.5" />)}
            <circle cx="330" cy="40" r="110" fill={`url(#${id}-glow)`} />
            <g className="drift">
              <path className="trail" d="M60 200 C 140 150, 190 130, 236 104" stroke={`url(#${id}-trail)`} strokeWidth="4" fill="none" />
              <path className="trail" d="M70 212 C 150 162, 200 142, 246 116" stroke={`url(#${id}-trail)`} strokeWidth="4" fill="none" />
              <g transform="translate(250 100) skewX(-18) scale(1 .78)">
                <Jet x={0} y={0} size={96} angle={62} vapour burner={a} />
              </g>
            </g>
          </>
        ) : (
          <>
            <rect width="400" height="240" fill={`url(#${id}-sky)`} />
            {scene === "sunset" && (
              <>
                <circle cx="300" cy="182" r="120" fill={`url(#${id}-sun)`} />
                <circle cx="300" cy="182" r="26" fill={b} opacity="0.9" />
                <Clouds id={id} y={110} drift={motion} />
                <rect y="182" width="400" height="58" fill={`url(#${id}-sea)`} />
                {[192, 202, 214, 228].map((y, i) => <path key={y} d={`M${250 - i * 18} ${y} h${100 + i * 36}`} stroke={b} strokeOpacity={0.45 - i * 0.08} strokeWidth="2" />)}
                <Carrier x={70} y={180} width={150} />
              </>
            )}
            {scene !== "sunset" && <circle cx="330" cy="40" r="110" fill={`url(#${id}-glow)`} />}
            {scene !== "sunset" && <Clouds id={id} y={scene === "climb" ? 190 : 150} drift={motion} />}
            {[[40, 30], [120, 18], [210, 40], [360, 22], [80, 70], [280, 64]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1" style={{ fill: "var(--star)" }} opacity="0.5" />)}
            <g className="drift">
              {scene === "formation" ? (
                <>
                  {[[250, 90], [212, 122], [288, 122], [174, 154]].map(([x, y], i) => (
                    <g key={i}>
                      <path className="trail" d={`M${x - 3} ${y + 14} L${x - 140} ${y + 120}`} stroke={`url(#${id}-trail)`} strokeWidth="2.5" opacity="0.7" />
                      <Jet x={x} y={y} size={36} angle={40} burner={a} frame={i % 2 ? "delta" : "twin"} />
                    </g>
                  ))}
                </>
              ) : scene === "climb" ? (
                <>
                  <path className="trail" d="M120 240 C 180 200, 230 140, 268 76" stroke={`url(#${id}-trail)`} strokeWidth="6" fill="none" opacity="0.5" />
                  <path className="trail" d="M136 240 C 192 204, 238 146, 276 82" stroke={a} strokeWidth="2.5" fill="none" opacity="0.6" />
                  <Jet x={282} y={66} size={68} angle={35} burner={a} />
                </>
              ) : (
                <>
                  <path className="trail" d="M40 120 L238 66" stroke={`url(#${id}-trail)`} strokeWidth="2.5" />
                  <path className="trail" d="M40 132 L248 78" stroke={`url(#${id}-trail)`} strokeWidth="2.5" />
                  <Jet x={252} y={70} size={40} angle={75} burner={a} />
                </>
              )}
            </g>
          </>
        )}
      </svg>
    </Box>
  );
}

const PHOTO_WIDTHS = [640, 1280, 1920];
const SCENE_DIR = `${import.meta.env.BASE_URL}flight-deck/scenes/`;
const photoSet = (name: string, ext: string) => PHOTO_WIDTHS.map((w) => `${SCENE_DIR}${name}-${w}.${ext} ${w}w`).join(", ");
const kenBurns = keyframes`
  from { transform: scale(1.02); }
  to   { transform: scale(1.08) translate(-1%, 0); }
`;

export const hasPhoto = (scene: Scene) => Boolean(SCENE_PHOTOS[scene]?.length);

/** A scene's photo, lazily loaded, with a blurred copy until it loads. `motion` adds a slow push-in (off for reduced motion). */
function ScenePhoto({ name, tint, motion, height }: { name: string; tint?: string; motion: boolean; height: number | string }) {
  const sizes = "(max-width: 900px) 100vw, 60vw";
  const [loaded, setLoaded] = useState(false);
  return (
    <Box aria-hidden sx={{ position: "absolute", inset: 0, height, overflow: "hidden", bgcolor: FLIGHT.night }}>
      <Box sx={{ position: "absolute", inset: 0, backgroundImage: `url(${SCENE_DIR}${name}-blur.webp)`, backgroundSize: "cover", backgroundPosition: "70% 50%", filter: "blur(14px)", transform: "scale(1.15)" }} />
      <picture>
        <source type="image/avif" srcSet={photoSet(name, "avif")} sizes={sizes} />
        <source type="image/webp" srcSet={photoSet(name, "webp")} sizes={sizes} />
        <Box
          component="img"
          ref={(el: unknown) => {
            // A photo already in the cache can finish before React listens for "load".
            const image = el as HTMLImageElement | null;
            if (image?.complete && image.naturalWidth > 0) setLoaded(true);
          }}
          src={`${SCENE_DIR}${name}-1280.webp`}
          alt=""
          loading="lazy"
          decoding="async"
          onLoad={() => setLoaded(true)}
          sx={{
            position: "relative",
            display: "block",
            width: "100%",
            height: "100%",
            objectFit: "cover",
            objectPosition: "70% 50%",
            opacity: loaded ? 1 : 0,
            transition: "opacity 450ms ease",
            ...(motion && { animation: `${kenBurns} 30s ease-out both alternate infinite` }),
            [REDUCED]: { animation: "none", transition: "none" },
          }}
        />
      </picture>
      {tint && <Box sx={{ position: "absolute", inset: 0, bgcolor: tint, opacity: 0.16, mixBlendMode: "soft-light" }} />}
    </Box>
  );
}

export function DeckStripe({ width = 64 }: { width?: number }) {
  return (
    <Box aria-hidden sx={{ display: "flex", gap: "3px", mt: 0.75 }}>
      <Box sx={{ width: width * 0.55, height: 4, borderRadius: 2, bgcolor: "var(--fd-accent)" }} />
      <Box sx={{ width: width * 0.15, height: 4, borderRadius: 2, bgcolor: "var(--fd-accent)", opacity: 0.55 }} />
      <Box sx={{ width: width * 0.3, height: 4, borderRadius: 2, bgcolor: "text.disabled", opacity: 0.4 }} />
    </Box>
  );
}
